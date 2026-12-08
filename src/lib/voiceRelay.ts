// 100% Free Built-In WebSocket Live Video & Voice Relay (adaptive JPEG video + 16kHz Int16 PCM audio fallback when strict NAT/firewalls block WebRTC P2P)
import { getApiBaseUrl } from './firebase';

const FRAME_TAG_AUDIO = 0x01;
const FRAME_TAG_VIDEO = 0x02;
const TARGET_SAMPLE_RATE = 16000;
const VIDEO_MAX_DIM = 360;
const VIDEO_INTERVAL_MS = 85; // ~12 fps smooth adaptive relay

export interface VoiceRelaySession {
  setMuted: (muted: boolean) => void;
  setPaused: (paused: boolean) => void;
  setAudioPaused: (paused: boolean) => void;
  setVideoPaused: (paused: boolean) => void;
  setVideoEnabled: (enabled: boolean) => void;
  setLocalVideoStream: (stream: MediaStream | null) => void;
  setRemoteCanvas: (canvas: HTMLCanvasElement | null) => void;
  setSpeakerMode: (speakerOn: boolean) => void;
  sendHoldState: (onHold: boolean) => void;
  sendVideoState: (active: boolean) => void;
  resumePlayback: () => Promise<boolean>;
  stop: () => void;
}

export interface StartVoiceRelayParams {
  callId: string;
  uid: string;
  localStream: MediaStream;
  isVideoCall?: boolean;
  initiallyMuted?: boolean;
  initiallyVideoOff?: boolean;
  initiallyAudioPaused?: boolean;
  initiallyVideoPaused?: boolean;
  initiallySpeakerOn?: boolean;
  onPeerStateChange?: (peerJoined: boolean) => void;
  onPeerHoldChange?: (peerOnHold: boolean) => void;
  onPeerVideoStateChange?: (videoActive: boolean) => void;
  onReceivingAudio?: () => void;
  onReceivingVideo?: () => void;
  onAudioLevel?: (level: number) => void;
  onPlaybackBlocked?: (blocked: boolean) => void;
  onRelayLatency?: (latencyMs: number) => void;
  onRelayError?: () => void;
}

function downsampleToInt16(input: Float32Array, inputRate: number, outputRate: number): Int16Array {
  if (inputRate === outputRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 32768 : s * 32767;
    }
    return out;
  }

  const ratio = inputRate / outputRate;
  const newLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(newLength);

  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    const interpolated = s0 + (s1 - s0) * frac;
    const clamped = Math.max(-1, Math.min(1, interpolated));
    out[i] = clamped < 0 ? clamped * 32768 : clamped * 32767;
  }

  return out;
}

function buildWsCallUrl(callId: string, uid: string): string {
  const apiBase = getApiBaseUrl();
  if (apiBase) {
    try {
      const parsed = new URL(apiBase);
      const proto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${proto}//${parsed.host}/ws/call?callId=${encodeURIComponent(
        callId
      )}&uid=${encodeURIComponent(uid)}`;
    } catch {
      // Fallback to current window origin
    }
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/call?callId=${encodeURIComponent(
    callId
  )}&uid=${encodeURIComponent(uid)}`;
}

export function startVoiceRelay(params: StartVoiceRelayParams): VoiceRelaySession {
  let stopped = false;
  let muted = Boolean(params.initiallyMuted);
  let holdPaused = false;
  let audioPaused = Boolean(params.initiallyAudioPaused);
  let videoPaused = Boolean(params.initiallyVideoPaused);
  let videoEnabled = Boolean(params.isVideoCall) && !params.initiallyVideoOff;
  let speakerGainValue = params.initiallySpeakerOn === false ? 0.65 : 1.4;
  let peerJoined = false;
  let ws: WebSocket | null = null;
  let ctx: AudioContext | null = null;
  let processor: ScriptProcessorNode | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let silentGain: GainNode | null = null;
  let outputGain: GainNode | null = null;
  let nextPlayTime = 0;
  let activeSources: AudioBufferSourceNode[] = [];

  // Video capture & remote render state
  let currentLocalStream: MediaStream | null = params.localStream;
  let captureVideoEl: HTMLVideoElement | null = null;
  let captureCanvas: HTMLCanvasElement | null = null;
  let captureCtx: CanvasRenderingContext2D | null = null;
  let videoLoopTimer: number | null = null;
  let encodingFrame = false;
  let renderingFrame = false;
  let remoteCanvas: HTMLCanvasElement | null = null;
  let lastVideoHeartbeatAt = 0;
  let pingTimer: number | null = null;

  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  const sendJsonControl = (payload: Record<string, unknown>) => {
    if (stopped || !ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore transient control send failures
    }
  };

  const ensureAudioContext = async (): Promise<AudioContext | null> => {
    if (!Ctx || stopped) return null;
    if (!ctx) {
      try {
        ctx = new Ctx();
      } catch {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Autoplay restriction until user gesture
      }
    }
    if (ctx.state !== 'running') {
      params.onPlaybackBlocked?.(true);
    } else {
      params.onPlaybackBlocked?.(false);
    }
    return ctx;
  };

  const setupAudioCapturePipeline = async () => {
    const audioCtx = await ensureAudioContext();
    if (!audioCtx || stopped || !currentLocalStream) return;

    try {
      const audioTracks = currentLocalStream.getAudioTracks();
      if (audioTracks.length === 0) return;

      const micOnlyStream = new MediaStream(audioTracks);
      sourceNode = audioCtx.createMediaStreamSource(micOnlyStream);
      processor = audioCtx.createScriptProcessor(2048, 1, 1);
      silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      outputGain = audioCtx.createGain();
      outputGain.gain.value = speakerGainValue;
      outputGain.connect(audioCtx.destination);

      processor.onaudioprocess = (ev) => {
        if (stopped || holdPaused || audioPaused || muted || !peerJoined) return;
        if (!ws || ws.readyState !== WebSocket.OPEN) return;

        const input = ev.inputBuffer.getChannelData(0);
        let peak = 0;
        for (let i = 0; i < input.length; i += 4) {
          const abs = Math.abs(input[i]);
          if (abs > peak) peak = abs;
        }
        if (peak > 0.008) {
          params.onAudioLevel?.(Math.min(1, peak * 2.5));
        }

        // Skip sending pure digital silence to save mobile bandwidth
        if (peak < 0.0008) return;

        const pcm16 = downsampleToInt16(input, audioCtx.sampleRate, TARGET_SAMPLE_RATE);
        const packet = new Uint8Array(1 + pcm16.byteLength);
        packet[0] = FRAME_TAG_AUDIO;
        packet.set(new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength), 1);
        try {
          ws.send(packet.buffer);
        } catch {
          // Ignore transient send failures
        }
      };

      sourceNode.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);
    } catch {
      params.onRelayError?.();
    }
  };

  const syncCaptureVideoSource = (stream: MediaStream | null) => {
    currentLocalStream = stream;
    if (!params.isVideoCall || stopped) return;
    const videoTracks = stream ? stream.getVideoTracks() : [];
    if (!captureVideoEl) {
      captureVideoEl = document.createElement('video');
      captureVideoEl.muted = true;
      captureVideoEl.playsInline = true;
      captureVideoEl.autoplay = true;
    }
    if (videoTracks.length > 0) {
      captureVideoEl.srcObject = new MediaStream(videoTracks);
      captureVideoEl.play().catch(() => {});
    } else {
      captureVideoEl.srcObject = null;
    }
  };

  const pumpVideoFrame = () => {
    if (stopped || !params.isVideoCall) return;
    if (holdPaused || videoPaused || !videoEnabled || !peerJoined) return;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (encodingFrame) return;
    if (ws.bufferedAmount > 120_000) return;

    const vEl = captureVideoEl;
    if (!vEl || vEl.readyState < 2 || vEl.videoWidth <= 0 || vEl.videoHeight <= 0) return;

    const tracks = currentLocalStream?.getVideoTracks() || [];
    const activeTrack = tracks.find((tr) => tr.readyState === 'live' && tr.enabled);
    if (!activeTrack) return;

    const srcW = vEl.videoWidth;
    const srcH = vEl.videoHeight;
    const scale = Math.min(1, VIDEO_MAX_DIM / Math.max(srcW, srcH));
    const dstW = Math.max(2, Math.round(srcW * scale));
    const dstH = Math.max(2, Math.round(srcH * scale));

    if (!captureCanvas) {
      captureCanvas = document.createElement('canvas');
    }
    if (captureCanvas.width !== dstW || captureCanvas.height !== dstH) {
      captureCanvas.width = dstW;
      captureCanvas.height = dstH;
    }
    if (!captureCtx) {
      captureCtx = captureCanvas.getContext('2d', { alpha: false });
    }
    if (!captureCtx) return;

    captureCtx.drawImage(vEl, 0, 0, dstW, dstH);

    const quality = ws.bufferedAmount > 40_000 ? 0.42 : 0.58;
    encodingFrame = true;

    captureCanvas.toBlob(
      (blob) => {
        encodingFrame = false;
        if (stopped || !blob || holdPaused || videoPaused || !videoEnabled) return;
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        if (blob.size > 140_000) return;

        void blob
          .arrayBuffer()
          .then((buf) => {
            if (stopped || !ws || ws.readyState !== WebSocket.OPEN) return;
            const payload = new Uint8Array(1 + buf.byteLength);
            payload[0] = FRAME_TAG_VIDEO;
            payload.set(new Uint8Array(buf), 1);
            try {
              ws.send(payload.buffer);
              const now = Date.now();
              if (now - lastVideoHeartbeatAt > 3000) {
                lastVideoHeartbeatAt = now;
                sendJsonControl({ type: 'video_state', active: true });
              }
            } catch {
              // Ignore transient send failures
            }
          })
          .catch(() => {});
      },
      'image/jpeg',
      quality
    );
  };

  const setupVideoCaptureLoop = () => {
    if (!params.isVideoCall || stopped) return;
    syncCaptureVideoSource(currentLocalStream);
    if (videoLoopTimer !== null) {
      window.clearInterval(videoLoopTimer);
    }
    videoLoopTimer = window.setInterval(pumpVideoFrame, VIDEO_INTERVAL_MS);
  };

  const scheduleIncomingPcm = async (buffer: ArrayBuffer) => {
    if (stopped || holdPaused || audioPaused) return;
    const audioCtx = await ensureAudioContext();
    if (!audioCtx || stopped || holdPaused || audioPaused) return;

    if (!outputGain) {
      outputGain = audioCtx.createGain();
      outputGain.gain.value = speakerGainValue;
      outputGain.connect(audioCtx.destination);
    }

    const alignedByteLen = buffer.byteLength - (buffer.byteLength % 2);
    if (alignedByteLen <= 0) return;
    const int16 = new Int16Array(buffer, 0, alignedByteLen / 2);
    if (int16.length === 0) return;

    const float32 = new Float32Array(int16.length);
    let peak = 0;
    for (let i = 0; i < int16.length; i++) {
      const f = int16[i] / 32768;
      float32[i] = f;
      const abs = Math.abs(f);
      if (abs > peak) peak = abs;
    }

    if (peak > 0.008) {
      params.onAudioLevel?.(Math.min(1, peak * 2.6));
    }
    params.onReceivingAudio?.();

    const audioBuffer = audioCtx.createBuffer(1, float32.length, TARGET_SAMPLE_RATE);
    audioBuffer.copyToChannel(float32, 0);

    const src = audioCtx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(outputGain);

    const now = audioCtx.currentTime;
    if (nextPlayTime < now + 0.015) {
      nextPlayTime = now + 0.055; // 55ms jitter cushion
    } else if (nextPlayTime > now + 0.35) {
      nextPlayTime = now + 0.07; // Clamp latency drift
    }

    src.start(nextPlayTime);
    nextPlayTime += audioBuffer.duration;
    activeSources.push(src);
    src.onended = () => {
      activeSources = activeSources.filter((s) => s !== src);
    };
  };

  const renderIncomingVideoFrame = async (buffer: ArrayBuffer) => {
    if (stopped || holdPaused || videoPaused) return;
    const targetCanvas = remoteCanvas;
    if (!targetCanvas || renderingFrame) return;

    renderingFrame = true;
    const blob = new Blob([buffer], { type: 'image/jpeg' });
    try {
      if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(blob);
        try {
          if (!stopped && remoteCanvas === targetCanvas) {
            if (targetCanvas.width !== bitmap.width || targetCanvas.height !== bitmap.height) {
              targetCanvas.width = bitmap.width;
              targetCanvas.height = bitmap.height;
            }
            const rCtx = targetCanvas.getContext('2d');
            if (rCtx) {
              rCtx.drawImage(bitmap, 0, 0);
              params.onReceivingVideo?.();
            }
          }
        } finally {
          bitmap.close();
        }
      } else {
        await new Promise<void>((resolve) => {
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            if (!stopped && remoteCanvas === targetCanvas) {
              if (targetCanvas.width !== img.naturalWidth || targetCanvas.height !== img.naturalHeight) {
                targetCanvas.width = img.naturalWidth;
                targetCanvas.height = img.naturalHeight;
              }
              const rCtx = targetCanvas.getContext('2d');
              if (rCtx) {
                rCtx.drawImage(img, 0, 0);
                params.onReceivingVideo?.();
              }
            }
            URL.revokeObjectURL(url);
            resolve();
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve();
          };
          img.src = url;
        });
      }
    } catch {
      // Ignore corrupt/dropped transient video frame
    } finally {
      renderingFrame = false;
    }
  };

  const handleBinaryPayload = (raw: ArrayBuffer) => {
    if (stopped || raw.byteLength === 0) return;
    const view = new Uint8Array(raw);
    if (view[0] === FRAME_TAG_VIDEO && view.byteLength > 16) {
      void renderIncomingVideoFrame(raw.slice(1));
      return;
    }
    if (view[0] === FRAME_TAG_AUDIO && view.byteLength > 2) {
      void scheduleIncomingPcm(raw.slice(1));
      return;
    }
    // Backward-compatible untagged PCM16 audio
    if (view.byteLength % 2 === 0) {
      void scheduleIncomingPcm(raw);
    }
  };

  const connectWs = () => {
    if (stopped || typeof window === 'undefined') return;
    const wsUrl = buildWsCallUrl(params.callId, params.uid);

    try {
      ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
    } catch {
      params.onRelayError?.();
      return;
    }

    ws.onopen = () => {
      if (stopped) return;
      if (params.isVideoCall) {
        sendJsonControl({ type: 'video_state', active: videoEnabled });
      }
    };

    ws.onmessage = (event) => {
      if (stopped) return;
      if (typeof event.data === 'string') {
        try {
          const msg = JSON.parse(event.data) as {
            type?: string;
            count?: number;
            onHold?: boolean;
            active?: boolean;
            ts?: number;
          };
          if (msg.type === 'peers') {
            peerJoined = Number(msg.count || 0) >= 2;
            params.onPeerStateChange?.(peerJoined);
            if (peerJoined) {
              if (params.isVideoCall) {
                sendJsonControl({ type: 'video_state', active: videoEnabled });
              }
              sendJsonControl({ type: 'ping', ts: Date.now() });
            }
          } else if (msg.type === 'hold') {
            params.onPeerHoldChange?.(Boolean(msg.onHold));
          } else if (msg.type === 'video_state') {
            params.onPeerVideoStateChange?.(Boolean(msg.active));
          } else if (msg.type === 'ping' && typeof msg.ts === 'number') {
            sendJsonControl({ type: 'pong', ts: msg.ts });
          } else if (msg.type === 'pong' && typeof msg.ts === 'number') {
            const rtt = Math.max(1, Math.min(9999, Date.now() - msg.ts));
            params.onRelayLatency?.(rtt);
          }
        } catch {
          // Ignore invalid JSON control frame
        }
        return;
      }

      if (event.data instanceof ArrayBuffer) {
        handleBinaryPayload(event.data);
      } else if (event.data instanceof Blob) {
        void event.data.arrayBuffer().then((buf) => handleBinaryPayload(buf));
      }
    };

    ws.onerror = () => {
      params.onRelayError?.();
    };
  };

  void setupAudioCapturePipeline();
  setupVideoCaptureLoop();
  connectWs();
  pingTimer = window.setInterval(() => {
    if (!stopped && peerJoined) {
      sendJsonControl({ type: 'ping', ts: Date.now() });
    }
  }, 2500);

  return {
    setMuted: (nextMuted: boolean) => {
      muted = nextMuted;
    },
    setSpeakerMode: (speakerOn: boolean) => {
      speakerGainValue = speakerOn ? 1.4 : 0.65;
      if (outputGain) {
        outputGain.gain.value = speakerGainValue;
      }
    },
    sendHoldState: (onHold: boolean) => {
      sendJsonControl({ type: 'hold', onHold });
    },
    sendVideoState: (active: boolean) => {
      videoEnabled = active;
      sendJsonControl({ type: 'video_state', active });
    },
    setPaused: (nextPaused: boolean) => {
      holdPaused = nextPaused;
      if (holdPaused) {
        nextPlayTime = 0;
        activeSources.forEach((s) => {
          try {
            s.stop();
          } catch {
            // Ignore
          }
        });
        activeSources = [];
      }
    },
    setAudioPaused: (nextPaused: boolean) => {
      audioPaused = nextPaused;
      if (audioPaused) {
        nextPlayTime = 0;
        activeSources.forEach((s) => {
          try {
            s.stop();
          } catch {
            // Ignore
          }
        });
        activeSources = [];
      }
    },
    setVideoPaused: (nextPaused: boolean) => {
      videoPaused = nextPaused;
    },
    setVideoEnabled: (enabled: boolean) => {
      videoEnabled = enabled;
      sendJsonControl({ type: 'video_state', active: enabled });
    },
    setLocalVideoStream: (stream: MediaStream | null) => {
      syncCaptureVideoSource(stream);
    },
    setRemoteCanvas: (canvas: HTMLCanvasElement | null) => {
      remoteCanvas = canvas;
    },
    resumePlayback: async () => {
      const audioCtx = await ensureAudioContext();
      return Boolean(audioCtx && audioCtx.state === 'running');
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (videoLoopTimer !== null) {
        window.clearInterval(videoLoopTimer);
        videoLoopTimer = null;
      }
      if (captureVideoEl) {
        try {
          captureVideoEl.pause();
          captureVideoEl.srcObject = null;
        } catch {
          // Ignore
        }
        captureVideoEl = null;
      }
      captureCanvas = null;
      captureCtx = null;
      remoteCanvas = null;
      currentLocalStream = null;
      activeSources.forEach((s) => {
        try {
          s.stop();
        } catch {
          // Ignore
        }
      });
      activeSources = [];
      if (processor) {
        processor.onaudioprocess = null;
        try {
          processor.disconnect();
        } catch {
          // Ignore
        }
        processor = null;
      }
      if (sourceNode) {
        try {
          sourceNode.disconnect();
        } catch {
          // Ignore
        }
        sourceNode = null;
      }
      if (silentGain) {
        try {
          silentGain.disconnect();
        } catch {
          // Ignore
        }
        silentGain = null;
      }
      if (outputGain) {
        try {
          outputGain.disconnect();
        } catch {
          // Ignore
        }
        outputGain = null;
      }
      if (ws) {
        try {
          ws.close(1000, 'Call ended');
        } catch {
          // Ignore
        }
        ws = null;
      }
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}
