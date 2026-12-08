import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Pause,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Play,
  ShieldCheck,
  SwitchCamera,
  Video,
  VideoOff,
  Volume1,
  Volume2,
} from 'lucide-react';
import {
  acceptCallSession,
  createCallSession,
  fetchCallSessionById,
  getCallRtcConfig,
  recordCallLogMessage,
  sendCallCandidate,
  subscribeCallCandidates,
  subscribeCallSession,
  updateCallStatus,
  warmRtcConfig,
} from '../lib/callService';
import { CallLogOutcome, formatCallTimeRange } from '../lib/callLog';
import { t } from '../lib/i18n';
import {
  playCallHangupTone,
  startRingtone,
  stopRingtone,
  suspendAudioForCall,
  unlockAudioNow,
} from '../lib/sound';
import { startVoiceRelay, VoiceRelaySession } from '../lib/voiceRelay';
import { AppLanguage, CallMode, CallSession, LIMITS, UserPublicProfile } from '../types/chat';
import { UserAvatar } from './UserAvatar';

export interface ActiveCallSession {
  callId: string;
  direction: 'outgoing' | 'incoming';
  mode: CallMode;
  chatId: string;
  peerUid: string;
  peerName: string;
  peerPhoto: string;
  initialSession?: CallSession;
}

interface Props {
  lang: AppLanguage;
  currentUser: UserPublicProfile;
  activeCall: ActiveCallSession;
  onClose: () => void;
}

type CallPhase =
  | 'initializing'
  | 'ringing-outgoing'
  | 'ringing-incoming'
  | 'connecting'
  | 'connected'
  | 'ended';

type ConnectionQualityTier = 'excellent' | 'good' | 'fair' | 'poor' | 'connecting';
type ConnectionTransportMode =
  | 'p2p-direct'
  | 'p2p-stun'
  | 'turn-relayed'
  | 'ws-relayed'
  | 'connecting';

interface ConnectionMetrics {
  bars: 0 | 1 | 2 | 3 | 4;
  tier: ConnectionQualityTier;
  transport: ConnectionTransportMode;
  latencyMs: number | null;
  packetLossPct: number | null;
  jitterMs: number | null;
}

const DEFAULT_CONNECTION_METRICS: ConnectionMetrics = {
  bars: 0,
  tier: 'connecting',
  transport: 'connecting',
  latencyMs: null,
  packetLossPct: null,
  jitterMs: null,
};

function computeConnectionMetrics(params: {
  transport: ConnectionTransportMode;
  latencyMs: number | null;
  packetLossPct: number | null;
  jitterMs: number | null;
  isLive: boolean;
}): ConnectionMetrics {
  const { transport, latencyMs, packetLossPct, jitterMs, isLive } = params;
  if (transport === 'connecting' && !isLive) {
    return {
      bars: 0,
      tier: 'connecting',
      transport: 'connecting',
      latencyMs,
      packetLossPct,
      jitterMs,
    };
  }

  if (latencyMs === null) {
    const defaultBars: 0 | 1 | 2 | 3 | 4 =
      transport === 'ws-relayed' || transport === 'turn-relayed' ? 3 : isLive ? 4 : 0;
    const defaultTier: ConnectionQualityTier =
      defaultBars === 4 ? 'excellent' : defaultBars === 3 ? 'good' : 'connecting';
    return {
      bars: defaultBars,
      tier: defaultTier,
      transport,
      latencyMs: null,
      packetLossPct,
      jitterMs,
    };
  }

  const loss = packetLossPct ?? 0;
  let bars: 1 | 2 | 3 | 4 = 4;
  let tier: ConnectionQualityTier = 'excellent';

  if (latencyMs > 340 || loss >= 7) {
    bars = 1;
    tier = 'poor';
  } else if (latencyMs > 180 || loss >= 3.5) {
    bars = 2;
    tier = 'fair';
  } else if (latencyMs > 90 || loss >= 1.5) {
    bars = 3;
    tier = 'good';
  }

  return {
    bars,
    tier,
    transport,
    latencyMs,
    packetLossPct,
    jitterMs,
  };
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function waitForInitialIce(pc: RTCPeerConnection, timeoutMs = 420): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onGatherState);
      pc.removeEventListener('icecandidate', onCandidate);
      window.clearTimeout(timer);
      resolve();
    };
    const onGatherState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const onCandidate = (ev: RTCPeerConnectionIceEvent) => {
      if (!ev.candidate) {
        finish();
        return;
      }
      if (ev.candidate.type === 'srflx' || ev.candidate.type === 'relay') {
        window.setTimeout(finish, 90);
      }
    };
    const timer = window.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onGatherState);
    pc.addEventListener('icecandidate', onCandidate);
  });
}

function serializeBoundedSdp(
  preferred: RTCSessionDescription | null,
  fallback: RTCSessionDescriptionInit
): string {
  const candidateDesc = preferred
    ? { type: preferred.type, sdp: preferred.sdp }
    : { type: fallback.type, sdp: fallback.sdp || '' };
  const fullJson = JSON.stringify(candidateDesc);
  if (fullJson.length <= LIMITS.CALL_SDP_MAX) {
    return fullJson;
  }
  return JSON.stringify({ type: fallback.type, sdp: fallback.sdp || '' });
}

const outgoingCreateInFlight = new Map<string, Promise<void>>();
const outgoingCreatedCallIds = new Set<string>();

function createOutgoingCallOnce(
  callId: string,
  params: Parameters<typeof createCallSession>[0]
): Promise<void> {
  if (outgoingCreatedCallIds.has(callId)) {
    return Promise.resolve();
  }
  const existing = outgoingCreateInFlight.get(callId);
  if (existing) {
    return existing;
  }
  const p = createCallSession(params)
    .then(() => {
      outgoingCreatedCallIds.add(callId);
      window.setTimeout(() => {
        outgoingCreatedCallIds.delete(callId);
      }, 60_000);
    })
    .finally(() => {
      outgoingCreateInFlight.delete(callId);
    });
  outgoingCreateInFlight.set(callId, p);
  return p;
}

export const CallOverlay: React.FC<Props> = ({ lang, currentUser, activeCall, onClose }) => {
  const [phase, setPhase] = useState<CallPhase>(
    activeCall.direction === 'incoming' ? 'ringing-incoming' : 'initializing'
  );
  const [statusLabel, setStatusLabel] = useState<string>(
    activeCall.direction === 'incoming'
      ? t(lang, activeCall.mode === 'video' ? 'incomingVideoCall' : 'incomingVoiceCall')
      : t(lang, 'callingPeer')
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [mediaNotice, setMediaNotice] = useState('');
  const [micMuted, setMicMuted] = useState(false);
  const [onHold, setOnHold] = useState(false);
  const [peerOnHold, setPeerOnHold] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [camOff, setCamOff] = useState(activeCall.mode === 'audio');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [minimized, setMinimized] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [finalDurationSec, setFinalDurationSec] = useState(0);
  const [finalTimeRange, setFinalTimeRange] = useState('');
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [hasLocalVideo, setHasLocalVideo] = useState(false);
  const [remoteAudioFlowing, setRemoteAudioFlowing] = useState(false);
  const [remoteVideoFlowing, setRemoteVideoFlowing] = useState(false);
  const [relayVideoActive, setRelayVideoActive] = useState(false);
  const [peerCamOff, setPeerCamOff] = useState(false);
  const [videoFitCover, setVideoFitCover] = useState(true);
  const [relayPeerConnected, setRelayPeerConnected] = useState(false);
  const [iceConnected, setIceConnected] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [pickupBurstKey, setPickupBurstKey] = useState(0);
  const [voiceBars, setVoiceBars] = useState<number[]>([0.25, 0.45, 0.65, 0.45, 0.25]);
  const [callDocReady, setCallDocReady] = useState(activeCall.direction === 'incoming');
  const [connMetrics, setConnMetrics] = useState<ConnectionMetrics>(DEFAULT_CONNECTION_METRICS);
  const [qualityTooltipOpen, setQualityTooltipOpen] = useState(false);
  const [qualityTooltipHovered, setQualityTooltipHovered] = useState(false);
  const [flipSpinKey, setFlipSpinKey] = useState(0);
  const activeVideoDeviceIdRef = useRef<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const relaySessionRef = useRef<VoiceRelaySession | null>(null);
  const boundAudioTrackIdsRef = useRef<string>('');
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const miniRemoteVideoRef = useRef<HTMLVideoElement>(null);
  const relayCanvasRef = useRef<HTMLCanvasElement>(null);
  const miniRelayCanvasRef = useRef<HTMLCanvasElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

  const callDocCreatedRef = useRef(activeCall.direction === 'incoming');
  const outgoingIceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const remoteDescSetRef = useRef(false);
  const settingRemoteDescRef = useRef(false);
  const incomingIceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const latestOfferSdpRef = useRef<string>(activeCall.initialSession?.offerSdp || '');
  const cleanedUpRef = useRef(false);
  const closingRef = useRef(false);
  const userEndedRef = useRef(false);
  const connectedStartedRef = useRef(false);
  const callStartedAtMsRef = useRef<number>(
    activeCall.initialSession?.createdAt?.toMillis?.() || Date.now()
  );
  const connectedAtMsRef = useRef<number | null>(null);
  const callLogTriggeredRef = useRef(false);
  const elapsedSecRef = useRef(0);
  const iceConnectedRef = useRef(false);
  const remoteAudioFlowingRef = useRef(false);
  const remoteVideoFlowingRef = useRef(false);
  const camOffRef = useRef(activeCall.mode === 'audio');
  const peerCamOffRef = useRef(false);
  const micMutedRef = useRef(false);
  const lastInboundBytesRef = useRef(0);
  const lastInboundVideoBytesRef = useRef(0);
  const lastInboundVideoFramesRef = useRef(0);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const langRef = useRef(lang);
  langRef.current = lang;
  const activeCallRef = useRef(activeCall);
  activeCallRef.current = activeCall;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const onHoldRef = useRef(false);
  const peerOnHoldRef = useRef(false);
  const speakerOnRef = useRef(true);
  const minimizedRef = useRef(false);
  const qualityAnchorRef = useRef<HTMLDivElement>(null);
  const relayLatencyMsRef = useRef<number | null>(null);
  const relayPeerConnectedRef = useRef(false);
  const prevPacketsRef = useRef<{ lost: number; received: number } | null>(null);
  const lastMetricsUpdateAtRef = useRef<number>(0);
  iceConnectedRef.current = iceConnected;
  remoteAudioFlowingRef.current = remoteAudioFlowing;
  remoteVideoFlowingRef.current = remoteVideoFlowing;
  camOffRef.current = camOff;
  peerCamOffRef.current = peerCamOff;
  micMutedRef.current = micMuted;
  onHoldRef.current = onHold;
  peerOnHoldRef.current = peerOnHold;
  speakerOnRef.current = speakerOn;
  minimizedRef.current = minimized;
  relayPeerConnectedRef.current = relayPeerConnected;

  const ensureRemoteAudioPlaying = useCallback(() => {
    const audioEl = remoteAudioRef.current;
    const remoteStream = remoteStreamRef.current;
    if (!audioEl || !remoteStream) return;

    const audioTracks = remoteStream.getAudioTracks();
    if (audioTracks.length === 0) return;

    const trackKey = audioTracks.map((tr) => tr.id).sort().join(',');
    if (boundAudioTrackIdsRef.current !== trackKey || !audioEl.srcObject) {
      boundAudioTrackIdsRef.current = trackKey;
      audioEl.srcObject = new MediaStream(audioTracks);
    }

    audioEl.muted = micMutedRef.current;
    audioEl.volume = speakerOnRef.current ? 1 : 0.42;

    if (audioEl.paused) {
      const p = audioEl.play();
      if (p) {
        p.then(() => {
          setAudioPlaybackBlocked(false);
        }).catch(() => {
          setAudioPlaybackBlocked(true);
        });
      }
    } else {
      setAudioPlaybackBlocked(false);
    }
  }, []);

  const attachStreamsToElements = useCallback(() => {
    const localFrozen = onHoldRef.current;
    const remoteFrozen = onHoldRef.current || peerOnHoldRef.current;
    if (localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      localVideoRef.current.muted = true;
      if (localFrozen) {
        localVideoRef.current.pause();
      } else {
        localVideoRef.current.play().catch(() => {});
      }
    }
    if (remoteStreamRef.current) {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.muted = true;
        if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
          remoteVideoRef.current.srcObject = remoteStreamRef.current;
        }
        if (remoteStreamRef.current.getVideoTracks().length > 0) {
          if (remoteFrozen) {
            remoteVideoRef.current.pause();
          } else {
            remoteVideoRef.current.play().catch(() => {});
          }
        }
      }
      if (miniRemoteVideoRef.current) {
        miniRemoteVideoRef.current.muted = true;
        if (miniRemoteVideoRef.current.srcObject !== remoteStreamRef.current) {
          miniRemoteVideoRef.current.srcObject = remoteStreamRef.current;
        }
        if (remoteStreamRef.current.getVideoTracks().length > 0) {
          if (remoteFrozen) {
            miniRemoteVideoRef.current.pause();
          } else {
            miniRemoteVideoRef.current.play().catch(() => {});
          }
        }
      }
      ensureRemoteAudioPlaying();
    }
    if (relaySessionRef.current) {
      relaySessionRef.current.setRemoteCanvas(
        minimizedRef.current ? miniRelayCanvasRef.current : relayCanvasRef.current
      );
    }
  }, [ensureRemoteAudioPlaying]);

  useEffect(() => {
    attachStreamsToElements();
  }, [
    minimized,
    phase,
    hasRemoteVideo,
    hasLocalVideo,
    remoteAudioFlowing,
    remoteVideoFlowing,
    relayVideoActive,
    camOff,
    peerCamOff,
    onHold,
    peerOnHold,
    attachStreamsToElements,
  ]);

  const ensureRelaySessionConnected = useCallback(
    (forceMediaActive = false) => {
      if (closingRef.current || !localStreamRef.current) return;
      if (relaySessionRef.current) {
        relaySessionRef.current.setLocalVideoStream(localStreamRef.current);
        relaySessionRef.current.setRemoteCanvas(
          minimizedRef.current ? miniRelayCanvasRef.current : relayCanvasRef.current
        );
        if (forceMediaActive) {
          if (!iceConnectedRef.current && !remoteAudioFlowingRef.current && !micMutedRef.current) {
            relaySessionRef.current.setAudioPaused(false);
          }
          if (
            activeCallRef.current.mode === 'video' &&
            !remoteVideoFlowingRef.current &&
            !onHoldRef.current
          ) {
            relaySessionRef.current.setVideoPaused(false);
          }
        }
        return;
      }

      const audioInitiallyPaused =
        !forceMediaActive ||
        micMutedRef.current ||
        iceConnectedRef.current ||
        remoteAudioFlowingRef.current;
      const videoInitiallyPaused =
        activeCallRef.current.mode !== 'video' ||
        !forceMediaActive ||
        onHoldRef.current ||
        remoteVideoFlowingRef.current;

      const session = startVoiceRelay({
        callId: activeCallRef.current.callId,
        uid: currentUserRef.current.uid,
        localStream: localStreamRef.current,
        isVideoCall: activeCallRef.current.mode === 'video',
        initiallyMuted: micMutedRef.current,
        initiallyVideoOff: camOffRef.current || onHoldRef.current,
        initiallyAudioPaused: audioInitiallyPaused,
        initiallyVideoPaused: videoInitiallyPaused,
        initiallySpeakerOn: speakerOnRef.current,
        onPeerStateChange: (joined) => {
          setRelayPeerConnected(joined);
          if (joined) {
            setErrorMsg('');
            if (onHoldRef.current) {
              relaySessionRef.current?.sendHoldState(true);
            }
          }
        },
        onPeerHoldChange: (held) => {
          setPeerOnHold(held);
        },
        onPeerVideoStateChange: (active) => {
          setPeerCamOff(!active);
          if (!active) {
            setRelayVideoActive(false);
          }
        },
        onReceivingAudio: () => {
          setRemoteAudioFlowing(true);
        },
        onReceivingVideo: () => {
          if (!peerCamOffRef.current) {
            setRelayVideoActive(true);
          }
        },
        onAudioLevel: (lvl) => {
          if (onHoldRef.current) return;
          const scaled = Math.min(1, 0.24 + lvl * 0.9);
          setVoiceBars([
            Math.max(0.22, scaled * 0.65),
            Math.max(0.3, scaled * 0.9),
            scaled,
            Math.max(0.3, scaled * 0.85),
            Math.max(0.22, scaled * 0.6),
          ]);
        },
        onPlaybackBlocked: (blocked) => {
          setAudioPlaybackBlocked(blocked);
        },
        onRelayLatency: (latencyMs) => {
          relayLatencyMsRef.current = latencyMs;
        },
      });
      session.setRemoteCanvas(
        minimizedRef.current ? miniRelayCanvasRef.current : relayCanvasRef.current
      );
      relaySessionRef.current = session;
    },
    []
  );

  const markCallConnected = useCallback(() => {
    suspendAudioForCall();
    if (!connectedStartedRef.current) {
      connectedStartedRef.current = true;
      connectedAtMsRef.current = Date.now();
      setPickupBurstKey((k) => k + 1);
    }
    setPhase('connected');
    setStatusLabel(t(langRef.current, 'callConnected'));
    ensureRemoteAudioPlaying();
  }, [ensureRemoteAudioPlaying]);

  const teardownMediaAndPc = useCallback(() => {
    if (cleanedUpRef.current) return;
    cleanedUpRef.current = true;
    stopRingtone();

    if (relaySessionRef.current) {
      relaySessionRef.current.stop();
      relaySessionRef.current = null;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((tr) => tr.stop());
      localStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((tr) => tr.stop());
      remoteStreamRef.current = null;
    }
    boundAudioTrackIdsRef.current = '';
    if (remoteAudioRef.current) {
      try {
        remoteAudioRef.current.pause();
        remoteAudioRef.current.srcObject = null;
      } catch {
        // Ignore
      }
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    if (miniRemoteVideoRef.current) {
      miniRemoteVideoRef.current.srcObject = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    if (pcRef.current) {
      pcRef.current.ontrack = null;
      pcRef.current.onicecandidate = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
  }, []);

  const computeCurrentDuration = useCallback(
    (endMs: number, sessionSnapshot?: CallSession | null): number => {
      const connMs =
        connectedAtMsRef.current ??
        (sessionSnapshot?.connectedAtMs && sessionSnapshot.connectedAtMs > 0
          ? sessionSnapshot.connectedAtMs
          : null);
      if (connMs && endMs >= connMs) {
        return Math.max(elapsedSecRef.current, Math.floor((endMs - connMs) / 1000));
      }
      if (typeof sessionSnapshot?.durationSec === 'number' && sessionSnapshot.durationSec > 0) {
        return sessionSnapshot.durationSec;
      }
      return elapsedSecRef.current;
    },
    []
  );

  const persistCallLogOnce = useCallback(
    (outcome: CallLogOutcome, actorIsMe: boolean, sessionSnapshot?: CallSession | null) => {
      if (callLogTriggeredRef.current) return;
      callLogTriggeredRef.current = true;
      const call = activeCallRef.current;
      const me = currentUserRef.current;
      if (!call.chatId) return;

      const endMs =
        sessionSnapshot?.endedAtMs && sessionSnapshot.endedAtMs > 0
          ? sessionSnapshot.endedAtMs
          : Date.now();
      const connMs =
        connectedAtMsRef.current ??
        (sessionSnapshot?.connectedAtMs && sessionSnapshot.connectedAtMs > 0
          ? sessionSnapshot.connectedAtMs
          : null);
      const startMs =
        connMs ??
        sessionSnapshot?.createdAt?.toMillis?.() ??
        callStartedAtMsRef.current ??
        endMs;
      const durSec =
        outcome === 'ended' && connMs
          ? Math.max(elapsedSecRef.current, Math.floor((endMs - connMs) / 1000))
          : sessionSnapshot?.durationSec ?? 0;

      const isOutgoing = call.direction === 'outgoing';
      const callerUid = isOutgoing ? me.uid : call.peerUid;
      const callerName = isOutgoing ? me.displayName : call.peerName;
      const calleeUid = isOutgoing ? call.peerUid : me.uid;
      const calleeName = isOutgoing ? call.peerName : me.displayName;

      const writeLog = () =>
        recordCallLogMessage({
          chatId: call.chatId,
          callId: call.callId,
          senderUid: me.uid,
          senderName: me.displayName,
          lang: langRef.current,
          payload: {
            v: 1,
            callId: call.callId,
            mode: call.mode,
            outcome,
            callerUid,
            callerName,
            calleeUid,
            calleeName,
            startMs,
            endMs: Math.max(startMs, endMs),
            durationSec: outcome === 'ended' ? durSec : 0,
          },
        });

      if (actorIsMe) {
        void writeLog();
      } else {
        window.setTimeout(() => {
          void writeLog();
        }, 420);
      }
    },
    []
  );

  const finishAndClose = useCallback(
    (label: string, delayMs = 850, snapshot?: CallSession | null) => {
      if (closingRef.current) return;
      closingRef.current = true;
      const endMs =
        snapshot?.endedAtMs && snapshot.endedAtMs > 0 ? snapshot.endedAtMs : Date.now();
      const dur = computeCurrentDuration(endMs, snapshot);
      const startMs =
        connectedAtMsRef.current ??
        (snapshot?.connectedAtMs && snapshot.connectedAtMs > 0
          ? snapshot.connectedAtMs
          : snapshot?.createdAt?.toMillis?.() ?? callStartedAtMsRef.current ?? endMs);
      setFinalDurationSec(dur);
      setFinalTimeRange(formatCallTimeRange(startMs, Math.max(startMs, endMs), langRef.current));
      setPhase('ended');
      setStatusLabel(label);
      try {
        void playCallHangupTone();
      } catch {
        // Ignore audio tone failures
      }
      try {
        teardownMediaAndPc();
      } catch {
        // Ignore teardown failures
      }
      window.setTimeout(() => {
        onCloseRef.current();
      }, delayMs);
    },
    [computeCurrentDuration, teardownMediaAndPc]
  );

  const acquireLocalMedia = useCallback(
    async (
      mode: CallMode,
      facing: 'user' | 'environment',
      shouldAbort?: () => boolean
    ): Promise<MediaStream | null> => {
      cleanedUpRef.current = false;

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMediaNotice(t(langRef.current, 'mediaNoticeListenOnly'));
        const emptyStream = new MediaStream();
        if (shouldAbort?.()) return null;
        localStreamRef.current = emptyStream;
        setHasLocalVideo(false);
        setCamOff(true);
        setMicMuted(true);
        return emptyStream;
      }

      let stream: MediaStream | null = null;
      let fallbackNotice = '';

      // Tier 1: Requested audio + video (or audio only for audio calls)
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video:
              mode === 'video'
                ? {
                    facingMode: facing,
                    width: { ideal: 640, max: 1280 },
                    height: { ideal: 480, max: 720 },
                    frameRate: { ideal: 24, max: 30 },
                  }
                : false,
          });
        } catch (primaryErr) {
          const errName = (primaryErr as { name?: string })?.name || '';
          if (errName === 'OverconstrainedError' || errName === 'TypeError') {
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: mode === 'video' ? { facingMode: facing } : false,
              });
            } catch {
              stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: mode === 'video',
              });
            }
          } else {
            throw primaryErr;
          }
        }
      } catch {
        // Tier 2: Audio-only fallback (e.g. camera blocked, missing, or busy in another tab)
        if (mode === 'video') {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: false,
            });
            fallbackNotice = t(langRef.current, 'mediaNoticeAudioOnly');
          } catch {
            stream = null;
          }
        }
      }

      // Tier 3: Listen-only / receive-only fallback so call NEVER cuts off if mic & cam are blocked or absent
      if (!stream) {
        stream = new MediaStream();
        fallbackNotice = t(langRef.current, 'mediaNoticeListenOnly');
      }

      if (shouldAbort?.()) {
        stream.getTracks().forEach((tr) => tr.stop());
        return null;
      }

      stream.getAudioTracks().forEach((tr) => {
        tr.enabled = true;
      });
      stream.getVideoTracks().forEach((tr) => {
        tr.enabled = true;
      });
      localStreamRef.current = stream;
      const primaryVideoTrack = stream.getVideoTracks()[0];
      activeVideoDeviceIdRef.current = primaryVideoTrack?.getSettings?.().deviceId || null;
      setHasLocalVideo(stream.getVideoTracks().length > 0);
      setCamOff(stream.getVideoTracks().length === 0);
      if (stream.getAudioTracks().length === 0) {
        setMicMuted(true);
      }
      setMediaNotice(fallbackNotice);
      attachStreamsToElements();
      return stream;
    },
    [attachStreamsToElements]
  );

  const createPeerConnection = useCallback(
    (stream: MediaStream) => {
      cleanedUpRef.current = false;
      const pc = new RTCPeerConnection(getCallRtcConfig());
      pcRef.current = pc;

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;
      boundAudioTrackIdsRef.current = '';

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      if (stream.getAudioTracks().length === 0) {
        try {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        } catch {
          // Ignore unsupported transceiver fallback
        }
      }
      if (activeCallRef.current.mode === 'video' && stream.getVideoTracks().length === 0) {
        try {
          pc.addTransceiver('video', { direction: 'recvonly' });
        } catch {
          // Ignore unsupported transceiver fallback
        }
      }

      pc.ontrack = (event) => {
        const addRemoteTrack = (tr: MediaStreamTrack) => {
          tr.enabled = tr.kind === 'audio' ? !micMutedRef.current : !onHoldRef.current;
          tr.onunmute = () => {
            if (tr.kind === 'video') {
              setHasRemoteVideo(true);
              setPeerCamOff(false);
              attachStreamsToElements();
            } else {
              ensureRemoteAudioPlaying();
            }
          };
          if (tr.kind === 'video') {
            tr.onended = () => {
              if (remoteStream.getVideoTracks().every((v) => v.readyState !== 'live')) {
                setHasRemoteVideo(false);
              }
            };
          }
          if (!remoteStream.getTracks().some((existing) => existing.id === tr.id)) {
            remoteStream.addTrack(tr);
          }
        };

        if (event.track) {
          addRemoteTrack(event.track);
        }
        if (event.streams && event.streams[0]) {
          event.streams[0].getTracks().forEach(addRemoteTrack);
        }

        if (remoteStream.getVideoTracks().length > 0) {
          setHasRemoteVideo(true);
        }
        attachStreamsToElements();
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const json = event.candidate.toJSON();
        if (!callDocCreatedRef.current) {
          outgoingIceQueueRef.current.push(json);
        } else {
          void sendCallCandidate({
            callId: activeCallRef.current.callId,
            senderId: currentUserRef.current.uid,
            candidate: json,
          });
        }
      };

      const checkIceConnected = () => {
        const iceState = pc.iceConnectionState;
        const connState = pc.connectionState;
        if (
          iceState === 'connected' ||
          iceState === 'completed' ||
          connState === 'connected'
        ) {
          setIceConnected(true);
          setErrorMsg('');
          relaySessionRef.current?.setAudioPaused(true);
          ensureRemoteAudioPlaying();
          if (connectedStartedRef.current) {
            setPhase('connected');
            setStatusLabel(t(langRef.current, 'callConnected'));
          }
        } else if (iceState === 'disconnected' || iceState === 'failed' || connState === 'failed') {
          setIceConnected(false);
          setRemoteVideoFlowing(false);
          if (connectedStartedRef.current) {
            ensureRelaySessionConnected(true);
          }
        }
      };

      pc.oniceconnectionstatechange = checkIceConnected;
      pc.onconnectionstatechange = checkIceConnected;

      return pc;
    },
    [attachStreamsToElements, ensureRelaySessionConnected, ensureRemoteAudioPlaying]
  );

  const drainIncomingIce = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !remoteDescSetRef.current) return;
    while (incomingIceQueueRef.current.length > 0) {
      const cand = incomingIceQueueRef.current.shift();
      if (!cand) continue;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // Ignore stale/duplicate ICE candidates
      }
    }
  }, []);

  // Safety watchdog: whenever call enters 'ended' without a blocking error, ensure it returns to messages
  useEffect(() => {
    if (phase !== 'ended' || errorMsg) return;
    const timer = window.setTimeout(() => {
      try {
        teardownMediaAndPc();
      } catch {
        // Ignore
      }
      onCloseRef.current();
    }, 1050);
    return () => window.clearTimeout(timer);
  }, [phase, errorMsg, teardownMediaAndPc]);

  // Warm WebSocket signaling/relay room upon pickup; automatically unpause free audio & live video relay if WebRTC P2P is blocked or video fails to flow
  useEffect(() => {
    if (phase !== 'connected') return;
    ensureRelaySessionConnected(false);

    const audioTimer = window.setTimeout(() => {
      if (
        !iceConnectedRef.current &&
        !remoteAudioFlowingRef.current &&
        !closingRef.current &&
        !micMutedRef.current
      ) {
        ensureRelaySessionConnected(true);
        relaySessionRef.current?.setAudioPaused(false);
      }
    }, 1500);

    const videoTimer =
      activeCall.mode === 'video'
        ? window.setTimeout(() => {
            if (!remoteVideoFlowingRef.current && !closingRef.current && !onHoldRef.current) {
              ensureRelaySessionConnected(true);
              relaySessionRef.current?.setVideoPaused(false);
            }
          }, 2000)
        : null;

    return () => {
      window.clearTimeout(audioTimer);
      if (videoTimer !== null) window.clearTimeout(videoTimer);
    };
  }, [phase, activeCall.mode, ensureRelaySessionConnected]);

  const acquireLocalMediaRef = useRef(acquireLocalMedia);
  acquireLocalMediaRef.current = acquireLocalMedia;
  const createPeerConnectionRef = useRef(createPeerConnection);
  createPeerConnectionRef.current = createPeerConnection;
  const drainIncomingIceRef = useRef(drainIncomingIce);
  drainIncomingIceRef.current = drainIncomingIce;
  const ensureRelaySessionConnectedRef = useRef(ensureRelaySessionConnected);
  ensureRelaySessionConnectedRef.current = ensureRelaySessionConnected;
  const ensureRemoteAudioPlayingRef = useRef(ensureRemoteAudioPlaying);
  ensureRemoteAudioPlayingRef.current = ensureRemoteAudioPlaying;
  const markCallConnectedRef = useRef(markCallConnected);
  markCallConnectedRef.current = markCallConnected;
  const persistCallLogOnceRef = useRef(persistCallLogOnce);
  persistCallLogOnceRef.current = persistCallLogOnce;
  const finishAndCloseRef = useRef(finishAndClose);
  finishAndCloseRef.current = finishAndClose;
  const computeCurrentDurationRef = useRef(computeCurrentDuration);
  computeCurrentDurationRef.current = computeCurrentDuration;

  // Firestore signaling listener — ONLY attaches once calls/{callId} exists (callDocReady === true)
  useEffect(() => {
    if (!callDocReady) return;
    const callId = activeCall.callId;
    const myUid = currentUser.uid;
    const dir = activeCall.direction;

    const unsubSession = subscribeCallSession(callId, (session) => {
      if (!session) return;
      if (session.offerSdp) {
        latestOfferSdpRef.current = session.offerSdp;
      }
      if (typeof session.connectedAtMs === 'number' && session.connectedAtMs > 0 && !connectedAtMsRef.current) {
        connectedAtMsRef.current = session.connectedAtMs;
      }
      if (session.createdAt?.toMillis?.()) {
        callStartedAtMsRef.current = session.createdAt.toMillis();
      }

      if (session.status === 'declined') {
        persistCallLogOnceRef.current('declined', false, session);
        finishAndCloseRef.current(t(langRef.current, 'callDeclined'), 1150, session);
        return;
      }
      if (session.status === 'ended') {
        persistCallLogOnceRef.current('ended', false, session);
        finishAndCloseRef.current(t(langRef.current, 'callEnded'), 1100, session);
        return;
      }
      if (session.status === 'missed') {
        persistCallLogOnceRef.current('missed', false, session);
        finishAndCloseRef.current(t(langRef.current, 'callMissed'), 1150, session);
        return;
      }

      if (dir === 'outgoing' && session.status === 'connected') {
        markCallConnectedRef.current();

        const pc = pcRef.current;
        if (
          session.answerSdp &&
          pc &&
          !remoteDescSetRef.current &&
          !settingRemoteDescRef.current &&
          pc.signalingState === 'have-local-offer'
        ) {
          try {
            const answer = JSON.parse(session.answerSdp) as RTCSessionDescriptionInit;
            settingRemoteDescRef.current = true;
            pc.setRemoteDescription(new RTCSessionDescription(answer))
              .then(() => {
                remoteDescSetRef.current = true;
                settingRemoteDescRef.current = false;
                return drainIncomingIceRef.current();
              })
              .then(() => {
                ensureRemoteAudioPlayingRef.current();
                if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
                  setIceConnected(true);
                }
              })
              .catch(() => {
                settingRemoteDescRef.current = false;
                // Fallback free video+voice relay will carry media seamlessly
                ensureRelaySessionConnectedRef.current(true);
              });
          } catch {
            settingRemoteDescRef.current = false;
          }
        }
      }
    });

    const unsubCandidates = subscribeCallCandidates(callId, myUid, (cand) => {
      if (pcRef.current && remoteDescSetRef.current) {
        pcRef.current.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      } else {
        incomingIceQueueRef.current.push(cand);
      }
    });

    return () => {
      unsubSession();
      unsubCandidates();
    };
  }, [callDocReady, activeCall.callId, activeCall.direction, currentUser.uid]);

  // Outgoing call initializer (StrictMode-safe and keyed strictly by callId)
  useEffect(() => {
    const call = activeCallRef.current;
    const me = currentUserRef.current;

    if (call.direction !== 'outgoing') {
      startRingtone('incoming');
      return () => {
        stopRingtone();
      };
    }

    let cancelled = false;
    let missTimer: number | null = null;
    outgoingIceQueueRef.current = [];
    incomingIceQueueRef.current = [];
    remoteDescSetRef.current = false;
    settingRemoteDescRef.current = false;

    (async () => {
      try {
        await Promise.race([warmRtcConfig(), new Promise((r) => window.setTimeout(r, 250))]);
        if (cancelled || userEndedRef.current || closingRef.current) return;

        const stream = await acquireLocalMediaRef.current(
          call.mode,
          'user',
          () => cancelled || userEndedRef.current || closingRef.current
        );
        if (!stream || cancelled || userEndedRef.current || closingRef.current) {
          stream?.getTracks().forEach((tr) => tr.stop());
          return;
        }

        const pc = createPeerConnectionRef.current(stream);
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: call.mode === 'video',
        });
        await pc.setLocalDescription(offer);
        await waitForInitialIce(pc, 400);
        if (cancelled || userEndedRef.current || closingRef.current) {
          pc.close();
          if (pcRef.current === pc) pcRef.current = null;
          stream.getTracks().forEach((tr) => tr.stop());
          if (localStreamRef.current === stream) localStreamRef.current = null;
          return;
        }

        const offerSdpJson = serializeBoundedSdp(pc.localDescription, offer);

        await createOutgoingCallOnce(call.callId, {
          callId: call.callId,
          chatId: call.chatId,
          callerUid: me.uid,
          callerName: me.displayName,
          callerPhoto: me.photoUrl || '',
          calleeUid: call.peerUid,
          calleeName: call.peerName,
          calleePhoto: call.peerPhoto || '',
          mode: call.mode,
          offerSdp: offerSdpJson,
        });

        callDocCreatedRef.current = true;
        if (cancelled) return;
        setCallDocReady(true);

        if (userEndedRef.current) {
          const endMs = Date.now();
          const finalOutcome: CallLogOutcome = connectedStartedRef.current ? 'ended' : 'missed';
          const dur = computeCurrentDurationRef.current(endMs);
          void updateCallStatus({
            callId: call.callId,
            status: finalOutcome,
            connectedAtMs: connectedAtMsRef.current,
            endedAtMs: endMs,
            durationSec: finalOutcome === 'ended' ? dur : 0,
          });
          persistCallLogOnceRef.current(finalOutcome, true);
          return;
        }

        while (outgoingIceQueueRef.current.length > 0) {
          const cand = outgoingIceQueueRef.current.shift();
          if (cand) {
            void sendCallCandidate({
              callId: call.callId,
              senderId: me.uid,
              candidate: cand,
            });
          }
        }

        if (!cancelled && !connectedStartedRef.current && !userEndedRef.current && !closingRef.current) {
          setPhase('ringing-outgoing');
          setStatusLabel(t(langRef.current, 'ringingPeer'));
          startRingtone('ringback');
          missTimer = window.setTimeout(() => {
            if (!closingRef.current && !connectedStartedRef.current && !userEndedRef.current) {
              const endMs = Date.now();
              void updateCallStatus({
                callId: call.callId,
                status: 'missed',
                endedAtMs: endMs,
                durationSec: 0,
              });
              persistCallLogOnceRef.current('missed', true);
              finishAndCloseRef.current(t(langRef.current, 'callMissed'), 1150);
            }
          }, 45_000);
        }
      } catch (err) {
        if (!cancelled && !userEndedRef.current && !closingRef.current) {
          stopRingtone();
          setErrorMsg(err instanceof Error ? err.message : 'Unable to start call.');
          setPhase('ended');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (missTimer !== null) window.clearTimeout(missTimer);
    };
  }, [activeCall.callId]);

  // High-precision wall-clock call duration timer once connected
  useEffect(() => {
    if (phase !== 'connected') return;
    if (connectedAtMsRef.current === null) {
      connectedAtMsRef.current = Date.now();
    }
    const tick = () => {
      const secs = Math.max(
        0,
        Math.floor((Date.now() - (connectedAtMsRef.current ?? Date.now())) / 1000)
      );
      elapsedSecRef.current = secs;
      setElapsedSec(secs);
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [phase]);

  // Close connection quality tooltip when tapping outside or pressing Escape
  useEffect(() => {
    if (!qualityTooltipOpen) return;
    const handlePointerDown = (ev: PointerEvent) => {
      if (qualityAnchorRef.current && !qualityAnchorRef.current.contains(ev.target as Node)) {
        setQualityTooltipOpen(false);
        setQualityTooltipHovered(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setQualityTooltipOpen(false);
        setQualityTooltipHovered(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [qualityTooltipOpen]);

  // Passive WebRTC stats meter (checks real inbound audio & video bytes/frames + audioLevel + P2P signal quality)
  useEffect(() => {
    if (phase !== 'connected') {
      prevPacketsRef.current = null;
      lastMetricsUpdateAtRef.current = 0;
      return;
    }
    let disposed = false;

    const timerId = window.setInterval(async () => {
      if (disposed) return;
      let level = 0;
      let inboundAudioBytes = 0;
      let inboundVideoBytes = 0;
      let inboundVideoFrames = 0;
      let totalPacketsLost = 0;
      let totalPacketsReceived = 0;
      let hasPacketCounts = false;
      let maxJitterMs: number | null = null;
      let rtcRttMs: number | null = null;
      let rtcTransport: ConnectionTransportMode | null = null;

      const pc = pcRef.current;
      if (pc) {
        try {
          const stats = await pc.getStats();
          const candidateTypes = new Map<string, string>();
          let selectedPair: {
            state?: string;
            nominated?: boolean;
            currentRoundTripTime?: number;
            localCandidateId?: string;
            remoteCandidateId?: string;
          } | null = null;

          stats.forEach((report) => {
            const r = report as {
              id?: string;
              type?: string;
              kind?: string;
              mediaType?: string;
              audioLevel?: number;
              bytesReceived?: number;
              framesDecoded?: number;
              packetsLost?: number;
              packetsReceived?: number;
              jitter?: number;
              candidateType?: string;
              state?: string;
              nominated?: boolean;
              currentRoundTripTime?: number;
              localCandidateId?: string;
              remoteCandidateId?: string;
            };
            if (
              (r.type === 'local-candidate' || r.type === 'remote-candidate') &&
              r.id &&
              r.candidateType
            ) {
              candidateTypes.set(r.id, r.candidateType);
            } else if (r.type === 'candidate-pair') {
              if (r.nominated && r.state === 'succeeded') {
                selectedPair = r;
              } else if (!selectedPair && r.state === 'succeeded') {
                selectedPair = r;
              }
            } else if (
              r.type === 'inbound-rtp' &&
              (r.kind === 'audio' || r.mediaType === 'audio')
            ) {
              if (typeof r.bytesReceived === 'number') {
                inboundAudioBytes = Math.max(inboundAudioBytes, r.bytesReceived);
              }
              if (typeof r.audioLevel === 'number') {
                level = Math.max(level, r.audioLevel);
              }
              if (typeof r.packetsReceived === 'number') {
                hasPacketCounts = true;
                totalPacketsReceived += Math.max(0, r.packetsReceived);
                totalPacketsLost += Math.max(0, Number(r.packetsLost) || 0);
              }
              if (typeof r.jitter === 'number' && r.jitter >= 0) {
                const jMs = Math.round(r.jitter * 1000);
                maxJitterMs = maxJitterMs === null ? jMs : Math.max(maxJitterMs, jMs);
              }
            } else if (
              r.type === 'inbound-rtp' &&
              (r.kind === 'video' || r.mediaType === 'video')
            ) {
              if (typeof r.bytesReceived === 'number') {
                inboundVideoBytes = Math.max(inboundVideoBytes, r.bytesReceived);
              }
              if (typeof r.framesDecoded === 'number') {
                inboundVideoFrames = Math.max(inboundVideoFrames, r.framesDecoded);
              }
              if (typeof r.packetsReceived === 'number') {
                hasPacketCounts = true;
                totalPacketsReceived += Math.max(0, r.packetsReceived);
                totalPacketsLost += Math.max(0, Number(r.packetsLost) || 0);
              }
              if (typeof r.jitter === 'number' && r.jitter >= 0) {
                const jMs = Math.round(r.jitter * 1000);
                maxJitterMs = maxJitterMs === null ? jMs : Math.max(maxJitterMs, jMs);
              }
            } else if (
              r.type === 'media-source' &&
              (r.kind === 'audio' || typeof r.audioLevel === 'number')
            ) {
              level = Math.max(level, Number(r.audioLevel) || 0);
            }
          });

          if (selectedPair) {
            const pair = selectedPair as {
              currentRoundTripTime?: number;
              localCandidateId?: string;
              remoteCandidateId?: string;
            };
            if (typeof pair.currentRoundTripTime === 'number' && pair.currentRoundTripTime >= 0) {
              rtcRttMs = Math.max(1, Math.round(pair.currentRoundTripTime * 1000));
            }
            const localType = pair.localCandidateId ? candidateTypes.get(pair.localCandidateId) : undefined;
            const remoteType = pair.remoteCandidateId ? candidateTypes.get(pair.remoteCandidateId) : undefined;
            if (localType === 'relay' || remoteType === 'relay') {
              rtcTransport = 'turn-relayed';
            } else if (
              localType === 'srflx' ||
              localType === 'prflx' ||
              remoteType === 'srflx' ||
              remoteType === 'prflx'
            ) {
              rtcTransport = 'p2p-stun';
            } else if (localType === 'host' || remoteType === 'host') {
              rtcTransport = 'p2p-direct';
            }
          }
        } catch {
          // Ignore stats polling failures
        }
      }
      if (disposed) return;
      if (inboundAudioBytes > lastInboundBytesRef.current) {
        lastInboundBytesRef.current = inboundAudioBytes;
        setRemoteAudioFlowing(true);
        setIceConnected(true);
        relaySessionRef.current?.setAudioPaused(true);
        ensureRemoteAudioPlaying();
      }
      if (
        inboundVideoBytes > lastInboundVideoBytesRef.current ||
        inboundVideoFrames > lastInboundVideoFramesRef.current
      ) {
        lastInboundVideoBytesRef.current = Math.max(lastInboundVideoBytesRef.current, inboundVideoBytes);
        lastInboundVideoFramesRef.current = Math.max(lastInboundVideoFramesRef.current, inboundVideoFrames);
        setRemoteVideoFlowing(true);
        setHasRemoteVideo(true);
        relaySessionRef.current?.setVideoPaused(true);
      }
      if (level > 0.012) {
        const scaled = Math.min(1, 0.25 + level * 1.55);
        setVoiceBars([
          Math.max(0.22, scaled * 0.65),
          Math.max(0.3, scaled * 0.9),
          scaled,
          Math.max(0.3, scaled * 0.85),
          Math.max(0.22, scaled * 0.6),
        ]);
      } else if (!relaySessionRef.current || iceConnectedRef.current) {
        const tSec = Date.now() / 300;
        const base = (Math.sin(tSec) + 1) * 0.1 + 0.2;
        setVoiceBars([base * 0.85, base * 1.15, base * 1.25, base * 1.1, base * 0.8]);
      }

      const now = Date.now();
      if (now - lastMetricsUpdateAtRef.current >= 900) {
        lastMetricsUpdateAtRef.current = now;
        let lossPct: number | null = null;
        if (hasPacketCounts) {
          const prev = prevPacketsRef.current;
          if (prev) {
            const dRecv = Math.max(0, totalPacketsReceived - prev.received);
            const dLost = Math.max(0, totalPacketsLost - prev.lost);
            const denom = dRecv + dLost;
            if (denom > 0) {
              lossPct = Math.min(100, Math.round((dLost / denom) * 1000) / 10);
            } else {
              lossPct = 0;
            }
          } else {
            const denom = totalPacketsReceived + totalPacketsLost;
            lossPct = denom > 0 ? Math.min(100, Math.round((totalPacketsLost / denom) * 1000) / 10) : 0;
          }
          prevPacketsRef.current = { lost: totalPacketsLost, received: totalPacketsReceived };
        }

        let resolvedTransport: ConnectionTransportMode = 'connecting';
        let resolvedLatencyMs: number | null = rtcRttMs;

        if (rtcTransport && (iceConnectedRef.current || remoteAudioFlowingRef.current || remoteVideoFlowingRef.current)) {
          resolvedTransport = rtcTransport;
        } else if (iceConnectedRef.current) {
          resolvedTransport = 'p2p-stun';
        } else if (relayPeerConnectedRef.current || relayVideoActive) {
          resolvedTransport = 'ws-relayed';
          resolvedLatencyMs = relayLatencyMsRef.current;
        } else if (remoteAudioFlowingRef.current) {
          resolvedTransport = rtcTransport || 'p2p-stun';
        }

        const nextMetrics = computeConnectionMetrics({
          transport: resolvedTransport,
          latencyMs: resolvedLatencyMs,
          packetLossPct: lossPct,
          jitterMs: maxJitterMs,
          isLive:
            iceConnectedRef.current ||
            remoteAudioFlowingRef.current ||
            remoteVideoFlowingRef.current ||
            relayPeerConnectedRef.current,
        });
        setConnMetrics(nextMetrics);
      }
    }, 220);

    return () => {
      disposed = true;
      window.clearInterval(timerId);
    };
  }, [phase, ensureRemoteAudioPlaying, relayVideoActive]);

  // Safety cleanup on unmount & abrupt browser tab close (pagehide) — StrictMode safe
  useEffect(() => {
    cleanedUpRef.current = false;
    const onPageHide = () => {
      if (!closingRef.current) {
        userEndedRef.current = true;
        if (callDocCreatedRef.current) {
          const endMs = Date.now();
          const finalOutcome: CallLogOutcome =
            connectedStartedRef.current || activeCallRef.current.direction === 'incoming'
              ? 'ended'
              : 'missed';
          const dur = computeCurrentDuration(endMs);
          void updateCallStatus({
            callId: activeCallRef.current.callId,
            status: finalOutcome,
            connectedAtMs: connectedAtMsRef.current,
            endedAtMs: endMs,
            durationSec: finalOutcome === 'ended' ? dur : 0,
          });
          persistCallLogOnce(finalOutcome, true);
        }
      }
      teardownMediaAndPc();
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      teardownMediaAndPc();
    };
  }, [computeCurrentDuration, persistCallLogOnce, teardownMediaAndPc]);

  const handleAcceptIncoming = async () => {
    unlockAudioNow();
    stopRingtone();
    setPhase('connecting');
    setStatusLabel(t(lang, 'connectingCall'));
    setErrorMsg('');

    try {
      await Promise.race([warmRtcConfig(), new Promise((r) => window.setTimeout(r, 200))]);
      const stream =
        (await acquireLocalMedia(activeCall.mode, facingMode)) || new MediaStream();
      const pc = createPeerConnection(stream);

      let offerRaw = latestOfferSdpRef.current;
      if (!offerRaw) {
        const fetched = await fetchCallSessionById(activeCall.callId);
        if (fetched?.offerSdp) {
          offerRaw = fetched.offerSdp;
          latestOfferSdpRef.current = fetched.offerSdp;
        }
      }
      if (!offerRaw) {
        throw new Error('Call offer missing.');
      }
      const offer = JSON.parse(offerRaw) as RTCSessionDescriptionInit;
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      remoteDescSetRef.current = true;
      await drainIncomingIce();

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitForInitialIce(pc, 400);

      const answerSdpJson = serializeBoundedSdp(pc.localDescription, answer);
      const connMs = Date.now();
      connectedAtMsRef.current = connMs;
      await acceptCallSession({
        callId: activeCall.callId,
        answerSdp: answerSdpJson,
        connectedAtMs: connMs,
      });

      markCallConnected();
    } catch (err) {
      const endMs = Date.now();
      setErrorMsg(err instanceof Error ? err.message : 'Failed to answer call.');
      setPhase('ended');
      void updateCallStatus({
        callId: activeCall.callId,
        status: 'ended',
        endedAtMs: endMs,
        durationSec: 0,
      });
      persistCallLogOnce('ended', true);
    }
  };

  const handleDeclineIncoming = () => {
    unlockAudioNow();
    userEndedRef.current = true;
    stopRingtone();
    const endMs = Date.now();
    void updateCallStatus({
      callId: activeCall.callId,
      status: 'declined',
      endedAtMs: endMs,
      durationSec: 0,
    });
    persistCallLogOnce('declined', true);
    finishAndClose(t(lang, 'callDeclined'), 850);
  };

  const handleHangup = () => {
    userEndedRef.current = true;
    stopRingtone();
    const endMs = Date.now();
    const finalOutcome: CallLogOutcome =
      connectedStartedRef.current || activeCall.direction === 'incoming' ? 'ended' : 'missed';
    const dur = finalOutcome === 'ended' ? computeCurrentDuration(endMs) : 0;
    if (callDocCreatedRef.current) {
      void updateCallStatus({
        callId: activeCall.callId,
        status: finalOutcome,
        connectedAtMs: connectedAtMsRef.current,
        endedAtMs: endMs,
        durationSec: dur,
      });
      persistCallLogOnce(finalOutcome, true);
    }
    finishAndClose(
      t(lang, finalOutcome === 'missed' ? 'callMissed' : 'callEnded'),
      1050
    );
  };

  const toggleMic = async () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !micMuted;

    if (!nextMuted && stream.getAudioTracks().length === 0 && navigator.mediaDevices?.getUserMedia) {
      try {
        const micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        const newTrack = micStream.getAudioTracks()[0];
        if (newTrack) {
          newTrack.enabled = true;
          stream.addTrack(newTrack);
          const pc = pcRef.current;
          if (pc) {
            const transceiver = pc
              .getTransceivers()
              .find((tr) => tr.receiver.track?.kind === 'audio' || tr.sender.track?.kind === 'audio');
            if (transceiver) {
              transceiver.direction = 'sendrecv';
              await transceiver.sender.replaceTrack(newTrack).catch(() => {});
            } else {
              pc.addTrack(newTrack, stream);
            }
          }
        }
      } catch {
        setMediaNotice(t(lang, 'mediaNoticeListenOnly'));
      }
    }

    // Mute/unmute outgoing microphone tracks on both local stream & WebRTC senders
    stream.getAudioTracks().forEach((tr) => {
      tr.enabled = !nextMuted;
    });
    pcRef.current?.getSenders().forEach((sender) => {
      if (sender.track?.kind === 'audio') {
        sender.track.enabled = !nextMuted;
      }
    });

    // Also silence/restore incoming call sound immediately on Mute so no sound comes through when muted
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getAudioTracks().forEach((tr) => {
        tr.enabled = !nextMuted;
      });
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = nextMuted;
      if (!nextMuted && remoteAudioRef.current.paused && remoteAudioRef.current.srcObject) {
        remoteAudioRef.current.play().catch(() => {});
      }
    }

    if (relaySessionRef.current) {
      relaySessionRef.current.setMuted(nextMuted);
      relaySessionRef.current.setAudioPaused(nextMuted || iceConnectedRef.current);
    }

    setMicMuted(nextMuted);
  };

  const toggleHold = () => {
    const nextHold = !onHold;
    onHoldRef.current = nextHold;
    setOnHold(nextHold);

    // Keep audio active on Hold (unless Mute is active), while freezing the video screen
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((tr) => {
        tr.enabled = !micMutedRef.current;
      });
      localStreamRef.current.getVideoTracks().forEach((tr) => {
        tr.enabled = !nextHold && !camOffRef.current;
      });
    }
    pcRef.current?.getSenders().forEach((sender) => {
      if (sender.track?.kind === 'video') {
        sender.track.enabled = !nextHold && !camOffRef.current;
      }
    });
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getAudioTracks().forEach((tr) => {
        tr.enabled = !micMutedRef.current;
      });
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = micMutedRef.current;
      if (!micMutedRef.current && remoteAudioRef.current.paused && remoteAudioRef.current.srcObject) {
        remoteAudioRef.current.play().catch(() => {});
      }
    }

    // Pause / resume video elements so the frame literally freezes on Hold and resumes on Play
    if (nextHold) {
      remoteVideoRef.current?.pause();
      miniRemoteVideoRef.current?.pause();
      localVideoRef.current?.pause();
    } else {
      if (remoteVideoRef.current && remoteStreamRef.current?.getVideoTracks().length) {
        remoteVideoRef.current.play().catch(() => {});
      }
      if (miniRemoteVideoRef.current && remoteStreamRef.current?.getVideoTracks().length) {
        miniRemoteVideoRef.current.play().catch(() => {});
      }
      if (localVideoRef.current && localStreamRef.current?.getVideoTracks().length) {
        localVideoRef.current.play().catch(() => {});
      }
    }

    if (relaySessionRef.current) {
      relaySessionRef.current.setPaused(false);
      relaySessionRef.current.setMuted(micMutedRef.current);
      relaySessionRef.current.setAudioPaused(micMutedRef.current || iceConnectedRef.current);
      relaySessionRef.current.setVideoPaused(nextHold || remoteVideoFlowingRef.current);
      relaySessionRef.current.sendHoldState(nextHold);
    }
  };

  const toggleSpeaker = async () => {
    const nextSpeaker = !speakerOn;
    setSpeakerOn(nextSpeaker);

    const audioEl = remoteAudioRef.current as
      | (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> })
      | null;
    if (audioEl) {
      audioEl.volume = nextSpeaker ? 1 : 0.42;
      if (typeof audioEl.setSinkId === 'function' && navigator.mediaDevices?.enumerateDevices) {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const outputs = devices.filter((d) => d.kind === 'audiooutput');
          if (outputs.length > 1) {
            const preferred = nextSpeaker
              ? outputs.find((d) => /speaker|default|built-in/i.test(d.label)) || outputs[0]
              : outputs.find((d) => /earpiece|headphone|communications/i.test(d.label)) || outputs[0];
            if (preferred?.deviceId) {
              await audioEl.setSinkId(preferred.deviceId).catch(() => {});
            }
          }
        } catch {
          // Device enumeration unavailable; volume gain switch still applies cleanly
        }
      }
    }
    relaySessionRef.current?.setSpeakerMode(nextSpeaker);
  };

  const toggleCamera = async () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextOff = !camOff;
    const existingTracks = stream.getVideoTracks();

    if (!nextOff && existingTracks.length === 0 && navigator.mediaDevices?.getUserMedia) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 640, max: 1280 }, height: { ideal: 480, max: 720 } },
          audio: false,
        });
        const newTrack = camStream.getVideoTracks()[0];
        if (newTrack) {
          newTrack.enabled = !onHoldRef.current;
          activeVideoDeviceIdRef.current = newTrack.getSettings?.().deviceId || null;
          stream.addTrack(newTrack);
          const pc = pcRef.current;
          if (pc) {
            const transceiver = pc
              .getTransceivers()
              .find((tr) => tr.receiver.track?.kind === 'video' || tr.sender.track?.kind === 'video');
            if (transceiver) {
              transceiver.direction = 'sendrecv';
              await transceiver.sender.replaceTrack(newTrack).catch(() => {});
            } else {
              pc.addTrack(newTrack, stream);
            }
          }
          setHasLocalVideo(true);
          setCamOff(false);
          setMediaNotice('');
          ensureRelaySessionConnected(!remoteVideoFlowingRef.current);
          relaySessionRef.current?.setLocalVideoStream(stream);
          relaySessionRef.current?.setVideoEnabled(!onHoldRef.current);
          if (!remoteVideoFlowingRef.current && !onHoldRef.current) {
            relaySessionRef.current?.setVideoPaused(false);
          }
          attachStreamsToElements();
          return;
        }
      } catch {
        setMediaNotice(t(lang, 'mediaNoticeAudioOnly'));
        return;
      }
    }

    existingTracks.forEach((tr) => {
      tr.enabled = !nextOff && !onHoldRef.current;
    });
    setCamOff(nextOff);
    relaySessionRef.current?.setVideoEnabled(!nextOff);
  };

  const switchCamera = async () => {
    if (activeCall.mode !== 'video') return;
    if (!navigator.mediaDevices?.getUserMedia) return;

    const stream = localStreamRef.current || new MediaStream();
    localStreamRef.current = stream;
    const nextFacing: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    setFlipSpinKey((k) => k + 1);

    const oldTrack = stream.getVideoTracks()[0];
    const oldDeviceId = oldTrack?.getSettings?.().deviceId || activeVideoDeviceIdRef.current;

    let videoInputs: MediaDeviceInfo[] = [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      videoInputs = devices.filter((d) => d.kind === 'videoinput');
    } catch {
      videoInputs = [];
    }

    let nextDevice: MediaDeviceInfo | undefined;
    if (videoInputs.length >= 2) {
      const curIdx = oldDeviceId ? videoInputs.findIndex((d) => d.deviceId === oldDeviceId) : -1;
      nextDevice = videoInputs[(curIdx + 1) % videoInputs.length];
    }

    const tryGetCamera = async (constraints: MediaTrackConstraints): Promise<MediaStream | null> => {
      try {
        return await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
      } catch {
        return null;
      }
    };

    let newVideoStream: MediaStream | null = null;
    if (nextDevice?.deviceId) {
      newVideoStream = await tryGetCamera({
        deviceId: { exact: nextDevice.deviceId },
        width: { ideal: 640, max: 1280 },
        height: { ideal: 480, max: 720 },
      });
    }
    if (!newVideoStream) {
      newVideoStream = await tryGetCamera({
        facingMode: { exact: nextFacing },
        width: { ideal: 640, max: 1280 },
        height: { ideal: 480, max: 720 },
      });
    }

    // Many mobile browsers and webcams lock the active camera until the old track is stopped first
    let stoppedOldTrack = false;
    if (!newVideoStream && (videoInputs.length >= 2 || !oldTrack)) {
      if (oldTrack) {
        oldTrack.stop();
        stream.removeTrack(oldTrack);
        stoppedOldTrack = true;
      }
      if (nextDevice?.deviceId) {
        newVideoStream = await tryGetCamera({
          deviceId: { exact: nextDevice.deviceId },
          width: { ideal: 640, max: 1280 },
          height: { ideal: 480, max: 720 },
        });
      }
      if (!newVideoStream) {
        newVideoStream = await tryGetCamera({
          facingMode: { exact: nextFacing },
        });
      }
      if (!newVideoStream) {
        newVideoStream = await tryGetCamera({
          facingMode: nextFacing,
        });
      }
      // Recover previous camera if target failed
      if (!newVideoStream) {
        newVideoStream = await tryGetCamera(
          oldDeviceId ? { deviceId: { exact: oldDeviceId } } : { facingMode }
        );
      }
    }

    const newTrack = newVideoStream?.getVideoTracks()[0];
    if (!newTrack) {
      // Single-camera laptop: still toggle mirror flip cleanly without dropping the stream
      setFacingMode(nextFacing);
      if (camOff && oldTrack && !stoppedOldTrack) {
        oldTrack.enabled = !onHoldRef.current;
        setCamOff(false);
      }
      return;
    }

    if (oldTrack && !stoppedOldTrack) {
      oldTrack.stop();
      stream.removeTrack(oldTrack);
    }
    newTrack.enabled = !onHoldRef.current;
    stream.addTrack(newTrack);
    activeVideoDeviceIdRef.current = newTrack.getSettings?.().deviceId || nextDevice?.deviceId || null;

    const pc = pcRef.current;
    if (pc) {
      const transceiver = pc
        .getTransceivers()
        .find((tr) => tr.receiver.track?.kind === 'video' || tr.sender.track?.kind === 'video');
      const sender = transceiver?.sender || pc.getSenders().find((s) => s.track?.kind === 'video');
      if (transceiver && transceiver.direction === 'recvonly') {
        transceiver.direction = 'sendrecv';
      }
      if (sender) {
        await sender.replaceTrack(newTrack).catch(() => {});
      } else {
        pc.addTrack(newTrack, stream);
      }
    }

    setFacingMode(nextFacing);
    setCamOff(false);
    setHasLocalVideo(true);
    setMediaNotice('');
    relaySessionRef.current?.setLocalVideoStream(stream);
    relaySessionRef.current?.setVideoEnabled(!onHoldRef.current);
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
      localVideoRef.current.srcObject = stream;
      if (!onHoldRef.current) {
        localVideoRef.current.play().catch(() => {});
      }
    }
    attachStreamsToElements();
  };

  const handleUnlockAudioTap = () => {
    unlockAudioNow();
    ensureRemoteAudioPlaying();
    void relaySessionRef.current?.resumePlayback().then((ok) => {
      if (ok) setAudioPlaybackBlocked(false);
    });
  };

  const isVoiceLive = iceConnected || remoteAudioFlowing || relayPeerConnected;
  const isRemoteVideoShowing =
    activeCall.mode === 'video' &&
    phase === 'connected' &&
    !peerCamOff &&
    ((hasRemoteVideo && (remoteVideoFlowing || !relayVideoActive)) || relayVideoActive);
  const subtitleText =
    phase === 'connected' ? formatDuration(elapsedSec) : errorMsg ? errorMsg : statusLabel;

  const showQualityTooltip = qualityTooltipOpen || qualityTooltipHovered;
  const qualityBarHeights = [5, 8, 11, 14];
  const qualityColorClass =
    connMetrics.tier === 'excellent' || connMetrics.tier === 'good'
      ? 'bg-emerald-400'
      : connMetrics.tier === 'fair'
      ? 'bg-amber-400'
      : connMetrics.tier === 'poor'
      ? 'bg-rose-400'
      : 'bg-blue-400/75';
  const qualityTextClass =
    connMetrics.tier === 'excellent' || connMetrics.tier === 'good'
      ? 'text-emerald-300'
      : connMetrics.tier === 'fair'
      ? 'text-amber-300'
      : connMetrics.tier === 'poor'
      ? 'text-rose-300'
      : 'text-blue-300';
  const qualityBadgeClass =
    connMetrics.tier === 'excellent' || connMetrics.tier === 'good'
      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
      : connMetrics.tier === 'fair'
      ? 'bg-amber-500/15 border-amber-400/35 text-amber-300'
      : connMetrics.tier === 'poor'
      ? 'bg-rose-500/15 border-rose-400/35 text-rose-300'
      : 'bg-blue-500/15 border-blue-400/35 text-blue-300';
  const qualityTierLabel =
    connMetrics.tier === 'excellent'
      ? t(lang, 'connQualityExcellent')
      : connMetrics.tier === 'good'
      ? t(lang, 'connQualityGood')
      : connMetrics.tier === 'fair'
      ? t(lang, 'connQualityFair')
      : connMetrics.tier === 'poor'
      ? t(lang, 'connQualityPoor')
      : t(lang, 'connQualityConnecting');
  const transportLabel =
    connMetrics.transport === 'p2p-direct'
      ? t(lang, 'connTypeP2pDirect')
      : connMetrics.transport === 'p2p-stun'
      ? t(lang, 'connTypeP2pStun')
      : connMetrics.transport === 'turn-relayed'
      ? t(lang, 'connTypeTurnRelayed')
      : connMetrics.transport === 'ws-relayed'
      ? t(lang, 'connTypeWsRelayed')
      : t(lang, 'connTypeConnecting');
  const transportDescription =
    connMetrics.transport === 'p2p-direct'
      ? t(lang, 'connDescP2pDirect')
      : connMetrics.transport === 'p2p-stun'
      ? t(lang, 'connDescP2pStun')
      : connMetrics.transport === 'turn-relayed'
      ? t(lang, 'connDescTurnRelayed')
      : connMetrics.transport === 'ws-relayed'
      ? t(lang, 'connDescWsRelayed')
      : t(lang, 'connDescConnecting');

  return (
    <div
      onPointerDown={() => {
        if (audioPlaybackBlocked) {
          handleUnlockAudioTap();
        }
      }}
    >
      {/* Always-mounted dedicated WebRTC audio sink */}
      <audio
        ref={remoteAudioRef}
        autoPlay
        playsInline
        controls={false}
        className="fixed bottom-0 right-0 w-1 h-1 opacity-[0.001] pointer-events-none"
      />

      {minimized ? (
        <motion.div
          initial={{ opacity: 0, y: -14, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -14, scale: 0.92 }}
          className="fixed top-3 right-3 z-[60] max-w-[94vw] bg-[#0f131c]/95 backdrop-blur-2xl text-slate-100 border border-white/[0.1] rounded-2xl shadow-2xl shadow-black/50 px-3.5 py-2.5 flex items-center gap-3"
        >
          {isRemoteVideoShowing ? (
            <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-slate-900 border border-white/15 shrink-0">
              <video
                ref={miniRemoteVideoRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={(e) => {
                  if (!(onHoldRef.current || peerOnHoldRef.current)) {
                    e.currentTarget.play().catch(() => {});
                  }
                }}
                className={`absolute inset-0 w-full h-full object-cover ${
                  onHold || peerOnHold ? 'brightness-75 saturate-75' : ''
                } ${
                  hasRemoteVideo && (remoteVideoFlowing || !relayVideoActive) ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />
              <canvas
                ref={miniRelayCanvasRef}
                className={`absolute inset-0 w-full h-full object-cover ${
                  relayVideoActive && !remoteVideoFlowing ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />
            </div>
          ) : (
            <UserAvatar
              name={activeCall.peerName}
              photoUrl={activeCall.peerPhoto}
              size="sm"
              isOnline={true}
              ringColorClass="ring-[#0f131c]"
            />
          )}
          <div className="min-w-0">
            <div className="text-xs font-bold truncate max-w-[130px]">{activeCall.peerName}</div>
            <div className="text-[11px] text-emerald-400 font-mono-tabular flex items-center gap-1.5">
              {activeCall.mode === 'video' ? (
                <Video className="w-3 h-3 shrink-0" />
              ) : (
                <Phone className="w-3 h-3 shrink-0" />
              )}
              <span>{subtitleText}</span>
              {phase === 'connected' && (
                <span
                  title={`${qualityTierLabel} · ${transportLabel}${
                    connMetrics.latencyMs !== null ? ` (~${connMetrics.latencyMs}ms)` : ''
                  }`}
                  className="inline-flex items-end gap-[2px] h-3 ml-0.5"
                >
                  {qualityBarHeights.map((h, idx) => {
                    const active = idx < connMetrics.bars;
                    return (
                      <span
                        key={idx}
                        style={{ height: `${Math.max(3, h - 3)}px` }}
                        className={`w-[2.5px] rounded-full ${
                          active
                            ? qualityColorClass
                            : connMetrics.bars === 0
                            ? 'bg-blue-400/45 animate-pulse'
                            : 'bg-white/20'
                        }`}
                      />
                    );
                  })}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {audioPlaybackBlocked && phase === 'connected' && (
              <button
                type="button"
                onClick={handleUnlockAudioTap}
                aria-label={t(lang, 'tapToEnableAudio')}
                className="min-h-[36px] px-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-[11px] font-semibold flex items-center gap-1"
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void toggleMic()}
              aria-label={micMuted ? t(lang, 'unmuteMic') : t(lang, 'muteMic')}
              className={`min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center transition-colors ${
                micMuted
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
              }`}
            >
              {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            {phase === 'connected' && activeCall.mode === 'video' && (
              <button
                type="button"
                onClick={toggleHold}
                aria-label={onHold ? t(lang, 'resumeCall') : t(lang, 'holdCall')}
                className={`min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center transition-colors ${
                  onHold
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
                }`}
              >
                {onHold ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMinimized(false)}
              aria-label={t(lang, 'expandCall')}
              className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white flex items-center justify-center"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={handleHangup}
              aria-label={t(lang, 'endCall')}
              className="min-h-[36px] min-w-[36px] rounded-xl bg-red-600 hover:bg-red-700 text-white flex items-center justify-center"
            >
              <PhoneOff className="w-4 h-4" />
            </motion.button>
          </div>
        </motion.div>
      ) : (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] bg-[#080a0f]/95 backdrop-blur-md flex items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={
              phase === 'ended'
                ? { opacity: 0.94, scale: 0.94, y: 10 }
                : { opacity: 1, scale: 1, y: 0 }
            }
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="relative w-full h-[100dvh] sm:h-[88dvh] sm:max-h-[780px] sm:max-w-lg sm:rounded-3xl overflow-hidden bg-[#0f131c] border-0 sm:border sm:border-white/[0.1] shadow-2xl shadow-black/60 flex flex-col justify-between text-slate-100"
          >
            {/* Dynamic Studio Accent Backdrop */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
                onHold
                  ? 'bg-[radial-gradient(circle_at_50%_36%,rgba(245,158,11,0.20),transparent_62%)]'
                  : phase === 'connected'
                  ? 'bg-[radial-gradient(circle_at_50%_36%,rgba(16,185,129,0.20),transparent_62%)]'
                  : phase === 'ended'
                  ? 'bg-[radial-gradient(circle_at_50%_42%,rgba(244,63,94,0.22),transparent_58%)]'
                  : 'bg-[radial-gradient(circle_at_50%_38%,rgba(59,130,246,0.22),transparent_62%)]'
              }`}
            />

            {/* Top Bar: Left = Back & Mode/Encryption · Right = Callee Profile & Icon-only Minimize */}
            <div className="relative z-30 px-4 pt-3.5 pb-2.5 flex items-center justify-between gap-2 bg-gradient-to-b from-slate-950/95 via-slate-950/70 to-transparent">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    if (phase === 'ended') {
                      teardownMediaAndPc();
                      onCloseRef.current();
                    } else {
                      setQualityTooltipOpen(false);
                      setQualityTooltipHovered(false);
                      setMinimized(true);
                    }
                  }}
                  aria-label={t(lang, 'backBtn')}
                  className="w-10 h-10 flex items-center justify-center rounded-2xl bg-white/[0.08] border border-white/[0.12] hover:bg-white/[0.16] text-white transition-colors shrink-0 backdrop-blur-md"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white truncate">
                    {activeCall.mode === 'video' ? (
                      <Video className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    ) : (
                      <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    )}
                    <span className="truncate">
                      {t(lang, activeCall.mode === 'video' ? 'videoCall' : 'voiceCall')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-emerald-400/95 font-medium truncate">
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                    <span className="truncate">{t(lang, 'encryptionActiveBadge')}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {/* Top-Right Peer Profile Lockup */}
                <div className="flex items-center gap-2 pl-2.5 pr-1.5 py-1 rounded-2xl bg-white/[0.07] border border-white/[0.11] backdrop-blur-md max-w-[165px] sm:max-w-[205px]">
                  <div className="min-w-0 text-right">
                    <div className="text-xs font-semibold text-white truncate leading-tight">
                      {activeCall.peerName}
                    </div>
                    <div className="text-[10px] text-slate-300/85 truncate leading-tight">
                      {phase === 'connected'
                        ? activeCall.mode === 'video'
                          ? t(lang, 'liveVideoBadge')
                          : t(lang, 'callConnected')
                        : statusLabel}
                    </div>
                  </div>
                  <UserAvatar
                    name={activeCall.peerName}
                    photoUrl={activeCall.peerPhoto}
                    size="sm"
                    isOnline={phase !== 'ended'}
                    ringColorClass="ring-[#0f131c]"
                    className="w-8 h-8 shrink-0"
                  />
                </div>

                {/* Icon-only Minimize Button (no Minimize text label) */}
                {phase !== 'ringing-incoming' && phase !== 'ended' && (
                  <button
                    type="button"
                    onClick={() => {
                      setQualityTooltipOpen(false);
                      setQualityTooltipHovered(false);
                      setMinimized(true);
                    }}
                    title={t(lang, 'minimizeCall')}
                    aria-label={t(lang, 'minimizeCall')}
                    className="w-10 h-10 rounded-2xl bg-white/[0.08] border border-white/[0.12] hover:bg-white/[0.16] text-white flex items-center justify-center transition-colors shrink-0 backdrop-blur-md"
                  >
                    <Minimize2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Dedicated Timer & Ping Status Bar (works consistently in Voice & Video calls) */}
            {(phase === 'connected' || phase === 'connecting') && (
              <div className="relative z-30 flex justify-center px-4 pb-1 pointer-events-none">
                <div
                  ref={qualityAnchorRef}
                  onMouseEnter={() => setQualityTooltipHovered(true)}
                  onMouseLeave={() => setQualityTooltipHovered(false)}
                  className="relative pointer-events-auto"
                >
                  <div className="inline-flex items-center gap-2.5 pl-3.5 pr-1.5 py-1 rounded-full bg-[#0b101b]/90 backdrop-blur-xl border border-white/[0.14] shadow-xl shadow-black/45">
                    {/* Call Timer */}
                    <div className="flex items-center gap-2 text-xs font-mono-tabular font-bold text-white">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          micMuted
                            ? 'bg-rose-400'
                            : onHold || peerOnHold
                            ? 'bg-amber-400'
                            : phase === 'connected'
                            ? 'bg-emerald-400 animate-pulse'
                            : 'bg-blue-400 animate-pulse'
                        }`}
                      />
                      <span className={onHold || peerOnHold ? 'text-amber-300' : 'text-emerald-300'}>
                        {phase === 'connected' ? formatDuration(elapsedSec) : t(lang, 'connectingCall')}
                      </span>
                    </div>

                    <span className="w-px h-3.5 bg-white/15" aria-hidden="true" />

                    {/* Signal Strength & Ping Button */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setQualityTooltipOpen((prev) => {
                          const next = !prev;
                          if (!next) setQualityTooltipHovered(false);
                          return next;
                        });
                      }}
                      aria-expanded={showQualityTooltip}
                      aria-label={`${t(lang, 'connQualityLabel')}: ${qualityTierLabel} (${transportLabel}${
                        connMetrics.latencyMs !== null ? `, ${connMetrics.latencyMs}ms` : ''
                      })`}
                      className={`min-h-[30px] px-2.5 rounded-full transition-colors flex items-center gap-1.5 ${
                        showQualityTooltip
                          ? 'bg-white/[0.16] text-white'
                          : 'bg-white/[0.06] hover:bg-white/[0.14] text-slate-100'
                      }`}
                    >
                      <span className="flex items-end gap-[2.5px] h-3.5" aria-hidden="true">
                        {qualityBarHeights.map((h, idx) => {
                          const active = idx < connMetrics.bars;
                          return (
                            <span
                              key={idx}
                              style={{ height: `${h}px` }}
                              className={`w-[3px] rounded-full transition-colors ${
                                active
                                  ? qualityColorClass
                                  : connMetrics.bars === 0
                                  ? 'bg-blue-400/45 animate-pulse'
                                  : 'bg-white/20'
                              }`}
                            />
                          );
                        })}
                      </span>
                      <span className={`text-[11px] font-mono-tabular font-semibold ${qualityTextClass}`}>
                        {connMetrics.latencyMs !== null
                          ? `${connMetrics.latencyMs}ms`
                          : connMetrics.bars === 0
                          ? '...'
                          : qualityTierLabel}
                      </span>
                    </button>
                  </div>

                  <AnimatePresence>
                    {showQualityTooltip && (
                      <motion.div
                        initial={{ opacity: 0, y: -6, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -4, scale: 0.96 }}
                        transition={{ duration: 0.16, ease: 'easeOut' }}
                        onClick={(e) => e.stopPropagation()}
                        role="tooltip"
                        className="absolute top-full left-1/2 -translate-x-1/2 mt-2.5 w-64 sm:w-72 rounded-2xl bg-[#0b0f17]/95 backdrop-blur-xl border border-white/15 shadow-2xl shadow-black/75 p-3.5 text-left z-50"
                      >
                        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            {t(lang, 'connQualityLabel')}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${qualityBadgeClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${qualityColorClass}`} />
                            <span>{qualityTierLabel}</span>
                          </span>
                        </div>

                        <div className="py-2.5 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-400">{t(lang, 'connTypeLabel')}</span>
                            <span className="font-semibold text-white">{transportLabel}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-400">{t(lang, 'connLatencyLabel')}</span>
                            <span className={`font-mono-tabular font-semibold ${qualityTextClass}`}>
                              {connMetrics.latencyMs !== null
                                ? `~${connMetrics.latencyMs} ms`
                                : t(lang, 'connMeasuring')}
                            </span>
                          </div>
                          {connMetrics.jitterMs !== null && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-400">{t(lang, 'connJitterLabel')}</span>
                              <span className="font-mono-tabular font-medium text-slate-200">
                                {connMetrics.jitterMs} ms
                              </span>
                            </div>
                          )}
                          {connMetrics.packetLossPct !== null && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-400">
                                {t(lang, 'connPacketLossLabel')}
                              </span>
                              <span className="font-mono-tabular font-medium text-slate-200">
                                {connMetrics.packetLossPct.toFixed(1)}%
                              </span>
                            </div>
                          )}
                        </div>

                        <p className="pt-2 border-t border-white/10 text-[11px] leading-relaxed text-slate-300/90">
                          {transportDescription}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            )}

            {/* Center Video / Voice Stage */}
            <div
              onClick={() => {
                if (isRemoteVideoShowing) {
                  setVideoFitCover((prev) => !prev);
                }
              }}
              className="relative flex-1 flex items-center justify-center overflow-hidden px-2 sm:px-6"
            >
              {activeCall.mode === 'video' && (
                <>
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    muted
                    onLoadedMetadata={(e) => {
                      if (!(onHoldRef.current || peerOnHoldRef.current)) {
                        e.currentTarget.play().catch(() => {});
                      }
                    }}
                    onCanPlay={(e) => {
                      if (!(onHoldRef.current || peerOnHoldRef.current)) {
                        e.currentTarget.play().catch(() => {});
                      }
                    }}
                    className={`absolute inset-0 w-full h-full transition-all duration-300 ${
                      videoFitCover ? 'object-cover' : 'object-contain bg-[#080a0f]'
                    } ${onHold || peerOnHold ? 'brightness-75 saturate-75' : ''} ${
                      hasRemoteVideo &&
                      phase === 'connected' &&
                      !peerCamOff &&
                      (remoteVideoFlowing || !relayVideoActive)
                        ? 'opacity-100'
                        : 'opacity-0 pointer-events-none'
                    }`}
                  />
                  <canvas
                    ref={relayCanvasRef}
                    className={`absolute inset-0 w-full h-full transition-all duration-300 ${
                      videoFitCover ? 'object-cover' : 'object-contain bg-[#080a0f]'
                    } ${onHold || peerOnHold ? 'brightness-75 saturate-75' : ''} ${
                      relayVideoActive &&
                      phase === 'connected' &&
                      !peerCamOff &&
                      !remoteVideoFlowing
                        ? 'opacity-100'
                        : 'opacity-0 pointer-events-none'
                    }`}
                  />
                </>
              )}

              {/* Hold Freeze Overlay for Active Video */}
              {isRemoteVideoShowing && (onHold || peerOnHold) && (
                <div className="relative z-20 px-4 py-2 rounded-2xl bg-slate-950/80 backdrop-blur-xl border border-amber-400/35 text-amber-200 text-xs font-semibold flex items-center gap-2 shadow-xl">
                  <Pause className="w-4 h-4 text-amber-400" />
                  <span>{t(lang, 'videoPausedOnHold')}</span>
                </div>
              )}

              {(!isRemoteVideoShowing || activeCall.mode === 'audio' || phase !== 'connected') && (
                <div className="relative z-10 flex flex-col items-center text-center space-y-5 max-w-xs">
                  <div className="relative flex items-center justify-center">
                    {(phase === 'ringing-incoming' || phase === 'ringing-outgoing') && (
                      <>
                        <motion.span
                          animate={{ scale: [1, 1.62], opacity: [0.65, 0] }}
                          transition={{ duration: 1.55, repeat: Infinity, ease: 'easeOut' }}
                          className="absolute inset-0 rounded-full border-2 border-emerald-400"
                        />
                        <motion.span
                          animate={{ scale: [1, 1.95], opacity: [0.45, 0] }}
                          transition={{
                            duration: 1.55,
                            delay: 0.45,
                            repeat: Infinity,
                            ease: 'easeOut',
                          }}
                          className="absolute inset-0 rounded-full border-2 border-blue-400"
                        />
                      </>
                    )}

                    <AnimatePresence>
                      {pickupBurstKey > 0 && phase === 'connected' && (
                        <>
                          <motion.span
                            key={`pickup-ring-1-${pickupBurstKey}`}
                            initial={{ scale: 0.85, opacity: 0.9 }}
                            animate={{ scale: 2.35, opacity: 0 }}
                            transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
                            className="pointer-events-none absolute inset-0 rounded-full border-[3px] border-emerald-400"
                          />
                          <motion.span
                            key={`pickup-ring-2-${pickupBurstKey}`}
                            initial={{ scale: 0.9, opacity: 0.7 }}
                            animate={{ scale: 1.9, opacity: 0 }}
                            transition={{ duration: 0.65, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                            className="pointer-events-none absolute inset-0 rounded-full bg-emerald-400/20"
                          />
                        </>
                      )}
                    </AnimatePresence>

                    {phase === 'ended' && (
                      <motion.span
                        initial={{ scale: 1.4, opacity: 0.75 }}
                        animate={{ scale: 0.85, opacity: 0 }}
                        transition={{ duration: 0.65, ease: 'easeOut' }}
                        className="pointer-events-none absolute inset-0 rounded-full border-2 border-red-500 bg-red-500/20"
                      />
                    )}

                    <motion.div
                      key={phase}
                      initial={
                        phase === 'connected'
                          ? { scale: 0.86 }
                          : phase === 'ended'
                          ? { scale: 1.06 }
                          : false
                      }
                      animate={
                        phase === 'connected'
                          ? { scale: 1 }
                          : phase === 'ended'
                          ? { scale: 0.92, filter: 'grayscale(35%)' }
                          : { scale: 1 }
                      }
                      transition={{ type: 'spring', stiffness: 360, damping: 18 }}
                      className="relative"
                    >
                      <UserAvatar
                        name={activeCall.peerName}
                        photoUrl={activeCall.peerPhoto}
                        size="xl"
                        isOnline={phase !== 'ended'}
                        ringColorClass="ring-slate-950"
                        className="w-28 h-28 sm:w-32 sm:h-32 shadow-2xl shadow-black/50"
                      />
                      {phase === 'ended' && (
                        <motion.div
                          initial={{ scale: 0, rotate: -45 }}
                          animate={{ scale: 1, rotate: 0 }}
                          transition={{ type: 'spring', stiffness: 420, damping: 20 }}
                          className="absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-red-600 text-white flex items-center justify-center ring-4 ring-slate-950 shadow-lg"
                        >
                          <PhoneOff className="w-4 h-4" />
                        </motion.div>
                      )}
                    </motion.div>
                  </div>

                  <div className="space-y-2.5">
                    <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight break-words">
                      {activeCall.peerName}
                    </h2>

                    {phase === 'connected' ? (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.94 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                        className="flex flex-col items-center gap-2"
                      >
                        <div className="inline-flex items-center gap-2.5 px-4 py-2 rounded-2xl bg-white/[0.06] border border-white/[0.1] backdrop-blur-md text-xs font-medium text-white/90">
                          <div className="flex items-end gap-1 h-4" aria-hidden="true">
                            {voiceBars.map((level, i) => (
                              <motion.span
                                key={i}
                                animate={{
                                  height: micMuted
                                    ? '4px'
                                    : `${Math.round(level * 16)}px`,
                                }}
                                transition={{ duration: 0.09 }}
                                className={`w-1 rounded-full ${
                                  micMuted
                                    ? 'bg-rose-400'
                                    : onHold || peerOnHold
                                    ? 'bg-amber-400'
                                    : isVoiceLive
                                    ? 'bg-emerald-400'
                                    : 'bg-blue-400'
                                }`}
                              />
                            ))}
                          </div>
                          <span>
                            {micMuted
                              ? t(lang, 'audioMutedAll')
                              : onHold || peerOnHold
                              ? t(lang, 'videoPausedOnHold')
                              : errorMsg
                              ? errorMsg
                              : peerCamOff && activeCall.mode === 'video'
                              ? t(lang, 'peerCameraOff')
                              : isVoiceLive
                              ? t(lang, 'hdAudioLive')
                              : t(lang, 'connectingAudioNote')}
                          </span>
                        </div>
                      </motion.div>
                    ) : phase === 'ended' ? (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="space-y-1.5 flex flex-col items-center"
                      >
                        <p className="text-sm font-semibold text-red-400">{statusLabel}</p>
                        {(finalDurationSec > 0 || finalTimeRange) && (
                          <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3 py-1 rounded-xl bg-slate-800/90 text-xs font-mono-tabular text-white/85">
                            {finalTimeRange && <span>{finalTimeRange}</span>}
                            {finalDurationSec > 0 && (
                              <span className="font-semibold text-emerald-300">
                                · {formatDuration(finalDurationSec)}
                              </span>
                            )}
                          </div>
                        )}
                      </motion.div>
                    ) : (
                      <p
                        className={`text-sm font-medium font-mono-tabular ${
                          errorMsg ? 'text-red-400' : 'text-blue-300'
                        }`}
                      >
                        {subtitleText}
                      </p>
                    )}

                    {audioPlaybackBlocked && phase === 'connected' && !micMuted && (
                      <motion.button
                        type="button"
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        whileTap={{ scale: 0.94 }}
                        onClick={handleUnlockAudioTap}
                        className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold shadow-lg"
                      >
                        <Volume2 className="w-4 h-4" />
                        <span>{t(lang, 'tapToEnableAudio')}</span>
                      </motion.button>
                    )}

                    {mediaNotice && phase !== 'ended' && (
                      <div className="mt-2 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-[11px] font-medium text-amber-200 leading-snug">
                        {mediaNotice}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {audioPlaybackBlocked && isRemoteVideoShowing && !micMuted && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleUnlockAudioTap();
                  }}
                  className="absolute top-3 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-emerald-500 text-white text-xs font-semibold shadow-lg"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{t(lang, 'tapToEnableAudio')}</span>
                </button>
              )}

              {activeCall.mode === 'video' && hasLocalVideo && !camOff && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`absolute bottom-2.5 right-2.5 sm:bottom-3 sm:right-3 z-20 w-20 sm:w-28 aspect-[3/4] rounded-2xl overflow-hidden border-2 border-white/25 bg-slate-900 shadow-2xl transition-all ${
                    onHold ? 'brightness-75 saturate-75' : ''
                  }`}
                >
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    onLoadedMetadata={(e) => {
                      if (!onHoldRef.current) {
                        e.currentTarget.play().catch(() => {});
                      }
                    }}
                    className={`w-full h-full object-cover ${
                      facingMode === 'user' ? '-scale-x-100' : ''
                    }`}
                  />
                  {onHold && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/35">
                      <Pause className="w-5 h-5 text-amber-300" />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Controls Dock */}
            <div className="relative z-20 px-4 pt-3 pb-7 sm:pb-5 bg-gradient-to-t from-black/95 via-black/75 to-transparent">
              {phase === 'ended' ? (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      teardownMediaAndPc();
                      onCloseRef.current();
                    }}
                    className="min-h-[48px] px-7 rounded-2xl bg-white hover:bg-slate-100 text-slate-900 font-semibold text-sm flex items-center justify-center gap-2 shadow-lg transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4 shrink-0" />
                    <span>{t(lang, 'backBtn')}</span>
                  </button>
                </div>
              ) : phase === 'ringing-incoming' ? (
                <div className="flex items-center justify-center gap-12">
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.06, rotate: -6 }}
                    whileTap={{ scale: 0.88 }}
                    onClick={handleDeclineIncoming}
                    className="flex flex-col items-center gap-2"
                  >
                    <span className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-xl shadow-rose-600/40 ring-4 ring-rose-500/20 transition-colors">
                      <PhoneOff className="w-7 h-7" />
                    </span>
                    <span className="text-xs font-semibold text-white/90">{t(lang, 'declineCall')}</span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.08 }}
                    whileTap={{ scale: 0.86 }}
                    onClick={() => void handleAcceptIncoming()}
                    className="relative flex flex-col items-center gap-2"
                  >
                    <motion.span
                      animate={{
                        scale: [1, 1.12, 1],
                        boxShadow: [
                          '0 0 0 0 rgba(16, 185, 129, 0.5)',
                          '0 0 0 14px rgba(16, 185, 129, 0)',
                          '0 0 0 0 rgba(16, 185, 129, 0)',
                        ],
                      }}
                      transition={{ duration: 1.25, repeat: Infinity }}
                      className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white flex items-center justify-center shadow-xl shadow-emerald-500/40 ring-4 ring-emerald-400/20"
                    >
                      {activeCall.mode === 'video' ? (
                        <Video className="w-7 h-7" />
                      ) : (
                        <PhoneIncoming className="w-7 h-7" />
                      )}
                    </motion.span>
                    <span className="text-xs font-semibold text-white/90">{t(lang, 'acceptCall')}</span>
                  </motion.button>
                </div>
              ) : (
                <div className="mx-auto w-full max-w-md rounded-[26px] bg-[#0d121f]/90 backdrop-blur-2xl border border-white/[0.12] shadow-2xl shadow-black/65 px-2.5 py-3 sm:px-5 sm:py-4">
                  <div className="flex flex-wrap items-start justify-center gap-x-2.5 gap-y-2.5 sm:gap-x-4 sm:gap-y-3">
                    {/* Mute Button */}
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      onClick={() => void toggleMic()}
                      aria-label={micMuted ? t(lang, 'unmuteMic') : t(lang, 'muteMic')}
                      className="w-[54px] sm:w-[66px] flex flex-col items-center gap-1.5 group touch-manipulation"
                    >
                      <span
                        className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all border ${
                          micMuted
                            ? 'bg-white text-slate-950 border-white shadow-lg shadow-white/25'
                            : 'bg-white/[0.1] border-white/[0.14] group-hover:bg-white/[0.18] text-white'
                        }`}
                      >
                        {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                      </span>
                      <span className="text-[10px] sm:text-[11px] font-semibold text-white/90 whitespace-nowrap">
                        {micMuted ? t(lang, 'unmuteMic') : t(lang, 'muteMic')}
                      </span>
                    </motion.button>

                    {/* Hold Button (Video Calls: Freezes Screen while Audio Continues) */}
                    {phase === 'connected' && activeCall.mode === 'video' && (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        onClick={toggleHold}
                        aria-label={onHold ? t(lang, 'resumeCall') : t(lang, 'holdCall')}
                        className="w-[54px] sm:w-[66px] flex flex-col items-center gap-1.5 group touch-manipulation"
                      >
                        <span
                          className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all border ${
                            onHold
                              ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-400/30'
                              : 'bg-white/[0.1] border-white/[0.14] group-hover:bg-white/[0.18] text-white'
                          }`}
                        >
                          {onHold ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
                        </span>
                        <span className="text-[10px] sm:text-[11px] font-semibold text-white/90 whitespace-nowrap">
                          {onHold ? t(lang, 'resumeCall') : t(lang, 'holdCall')}
                        </span>
                      </motion.button>
                    )}

                    {/* Speaker Button */}
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      onClick={() => void toggleSpeaker()}
                      aria-label={speakerOn ? t(lang, 'speakerOnLabel') : t(lang, 'speakerOffLabel')}
                      className="w-[54px] sm:w-[66px] flex flex-col items-center gap-1.5 group touch-manipulation"
                    >
                      <span
                        className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all border ${
                          speakerOn
                            ? 'bg-[var(--looply-accent)] border-[var(--looply-accent)] text-[var(--looply-accent-fg)] shadow-lg shadow-black/30'
                            : 'bg-white/[0.08] border-white/[0.1] group-hover:bg-white/[0.16] text-slate-300'
                        }`}
                      >
                        {speakerOn ? <Volume2 className="w-5 h-5" /> : <Volume1 className="w-5 h-5" />}
                      </span>
                      <span className="text-[10px] sm:text-[11px] font-semibold text-white/90 whitespace-nowrap">
                        {speakerOn ? t(lang, 'speakerOnLabel') : t(lang, 'speakerOffLabel')}
                      </span>
                    </motion.button>

                    {/* Camera On/Off + Flip Camera (Video Calls) */}
                    {activeCall.mode === 'video' && (
                      <>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.92 }}
                          onClick={() => void toggleCamera()}
                          aria-label={camOff ? t(lang, 'cameraOn') : t(lang, 'cameraOff')}
                          className="w-[54px] sm:w-[66px] flex flex-col items-center gap-1.5 group touch-manipulation"
                        >
                          <span
                            className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all border ${
                              camOff
                                ? 'bg-white text-slate-950 border-white shadow-lg shadow-white/25'
                                : 'bg-white/[0.1] border-white/[0.14] group-hover:bg-white/[0.18] text-white'
                            }`}
                          >
                            {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                          </span>
                          <span className="text-[10px] sm:text-[11px] font-semibold text-white/90 whitespace-nowrap">
                            {camOff ? t(lang, 'cameraOn') : t(lang, 'cameraOff')}
                          </span>
                        </motion.button>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.92 }}
                          onClick={() => void switchCamera()}
                          aria-label={t(lang, 'switchCamera')}
                          className="w-[54px] sm:w-[66px] flex flex-col items-center gap-1.5 group touch-manipulation"
                        >
                          <motion.span
                            key={flipSpinKey}
                            initial={flipSpinKey > 0 ? { rotate: -180 } : false}
                            animate={{ rotate: 0 }}
                            transition={{ duration: 0.25, ease: 'easeOut' }}
                            className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white/[0.1] border border-white/[0.14] group-hover:bg-white/[0.18] text-white flex items-center justify-center transition-colors"
                          >
                            <SwitchCamera className="w-5 h-5" />
                          </motion.span>
                          <span className="text-[10px] sm:text-[11px] font-semibold text-white/90 whitespace-nowrap">
                            {t(lang, 'switchCamera')}
                          </span>
                        </motion.button>
                      </>
                    )}

                    {/* Hang Up Button */}
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.04 }}
                      whileTap={{ scale: 0.9, rotate: -10 }}
                      onClick={handleHangup}
                      aria-label={t(lang, 'endCall')}
                      className="w-[54px] sm:w-[66px] flex flex-col items-center gap-1.5 group touch-manipulation"
                    >
                      <span className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-rose-600 group-hover:bg-rose-500 text-white flex items-center justify-center shadow-xl shadow-rose-600/45 ring-2 ring-rose-400/35 transition-colors">
                        <PhoneOff className="w-5 h-5" />
                      </span>
                      <span className="text-[10px] sm:text-[11px] font-semibold text-rose-200 whitespace-nowrap">
                        {t(lang, 'endCall')}
                      </span>
                    </motion.button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </div>
  );
};
