import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  AudioLines,
  Bluetooth,
  BluetoothConnected,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  ImagePlus,
  Paperclip,
  QrCode,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Trash2,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useOnlineStatus } from '../hooks/usePWA';
import { formatFileSize, prepareAttachment, triggerFileDownload } from '../lib/attachments';
import { BleSession, connectBluetoothDevice, isWebBluetoothSupported } from '../lib/bluetooth';
import { formatFriendlyError } from '../lib/chatService';
import { useFloatingBadgeClearance } from '../lib/floatingBadge';
import { t } from '../lib/i18n';
import { buildNearbyShareUrl, getPublicAppOrigin } from '../lib/shareLink';
import { playIncomingTone, playSentPop, unlockAudioNow } from '../lib/sound';
import {
  acceptOfflineOfferAndCreateAnswer,
  createNearbyHostSession,
  createOfflineHostOffer,
  joinNearbyGuestSession,
  NearbyP2PSession,
  OfflineP2PSession,
} from '../lib/webrtc';
import {
  getOrCreateLocalWifiUid,
  isNativeApkRuntime,
  startWifiLanSession,
  WifiLanPeer,
  WifiLanSession,
} from '../lib/wifiLan';
import { AppLanguage, LocalDirectMessage, PreparedAttachment, UserPublicProfile } from '../types/chat';

interface Props {
  lang: AppLanguage;
  currentUser: UserPublicProfile | null;
  initialMode?: 'wifi' | 'bluetooth' | 'nearby';
  initialNearbyCode?: string;
  initialOfflineCode?: string;
  onRequireAuth: () => void;
  onClose?: () => void;
}

function isAudioLocalMessage(msg: LocalDirectMessage): boolean {
  if (msg.attachmentType !== 'file' || !msg.attachmentData) return false;
  const mime = (msg.attachmentMime || '').toLowerCase();
  const name = (msg.attachmentName || '').toLowerCase();
  return (
    mime.startsWith('audio/') ||
    /\.(webm|ogg|mp3|wav|m4a|aac)$/i.test(name) ||
    /^voice\s*message/i.test(name)
  );
}

export const BluetoothNearbyPanel: React.FC<Props> = ({
  lang,
  currentUser,
  initialMode = 'wifi',
  initialNearbyCode = '',
  initialOfflineCode = '',
  onRequireAuth,
  onClose,
}) => {
  const isOnline = useOnlineStatus();
  const [subMode, setSubMode] = useState<'wifi' | 'nearby' | 'bluetooth'>(() => {
    if (initialNearbyCode || initialOfflineCode) return 'nearby';
    const browserOffline =
      typeof navigator !== 'undefined' && navigator.onLine === false && !isNativeApkRuntime();
    if (browserOffline && initialMode === 'wifi') return 'nearby';
    return initialMode;
  });
  const [pairingKind, setPairingKind] = useState<'offline' | 'online'>(() => {
    if (initialNearbyCode) return 'online';
    if (initialOfflineCode) return 'offline';
    return 'offline';
  });
  const [offlineNickname, setOfflineNickname] = useState<string>(() => {
    if (currentUser?.displayName) return currentUser.displayName;
    if (typeof window !== 'undefined') {
      return localStorage.getItem('kl_offline_nickname') || 'LoopLy User';
    }
    return 'LoopLy User';
  });
  const hasNetlifyBadge = useFloatingBadgeClearance();

  // Wi-Fi / Hotspot LAN Chat state (Offline Android LAN + Online Same-Wi-Fi Room)
  const wifiSessionRef = useRef<WifiLanSession | null>(null);
  const [wifiPeers, setWifiPeers] = useState<WifiLanPeer[]>([]);
  const [selectedWifiPeer, setSelectedWifiPeer] = useState<WifiLanPeer | null>(null);
  const [wifiWsConnected, setWifiWsConnected] = useState(false);
  const [wifiCustomRoom, setWifiCustomRoom] = useState('');
  const [wifiActiveRoom, setWifiActiveRoom] = useState('');
  const [wifiManualIp, setWifiManualIp] = useState('');
  const [wifiConnectingIp, setWifiConnectingIp] = useState(false);
  const [wifiSelfIp, setWifiSelfIp] = useState('');
  const [wifiSelfPort, setWifiSelfPort] = useState(43823);
  const [wifiNativeSupported, setWifiNativeSupported] = useState(false);
  const [wifiMessages, setWifiMessages] = useState<LocalDirectMessage[]>([]);
  const [wifiInput, setWifiInput] = useState('');
  const [wifiPendingAtt, setWifiPendingAtt] = useState<PreparedAttachment | null>(null);
  const [wifiPreparingAtt, setWifiPreparingAtt] = useState(false);
  const [wifiError, setWifiError] = useState('');
  const [wifiSendPulse, setWifiSendPulse] = useState(0);
  const [wifiManualOpen, setWifiManualOpen] = useState(false);
  const [copiedSelfIp, setCopiedSelfIp] = useState(false);

  // Voice Note Recording state (shared cleanly for Wi-Fi / Hotspot and Nearby P2P)
  const [recordingTarget, setRecordingTarget] = useState<'wifi' | 'nearby' | null>(null);
  const [voiceRecordSec, setVoiceRecordSec] = useState(0);
  const [voiceWaveform, setVoiceWaveform] = useState<number[]>(() => Array(24).fill(0.08));
  const [voiceBusy, setVoiceBusy] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceIntentRef = useRef<'send' | 'cancel'>('send');
  const voiceStartMsRef = useRef(0);
  const voiceTimerRef = useRef<number | null>(null);
  const voiceAudioCtxRef = useRef<AudioContext | null>(null);
  const voiceAnalyserRef = useRef<AnalyserNode | null>(null);
  const voiceAnimFrameRef = useRef<number | null>(null);
  const voiceWaveHistoryRef = useRef<number[]>(Array(24).fill(0.08));
  const voiceWaveLastTickRef = useRef(0);

  // Web Bluetooth state
  const bleSupported = isWebBluetoothSupported();
  const [bleSession, setBleSession] = useState<BleSession | null>(null);
  const [bleConnecting, setBleConnecting] = useState(false);
  const [bleError, setBleError] = useState('');
  const [bleMessages, setBleMessages] = useState<LocalDirectMessage[]>([]);
  const [bleInput, setBleInput] = useState('');

  // Nearby / Offline WebRTC state
  const [nearbySession, setNearbySession] = useState<NearbyP2PSession | OfflineP2PSession | null>(null);
  const [nearbyStatus, setNearbyStatus] = useState<'idle' | 'waiting' | 'paired' | 'p2p-open' | 'closed'>('idle');
  const [nearbyPeerName, setNearbyPeerName] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState(initialNearbyCode);
  const [offlineJoinInput, setOfflineJoinInput] = useState(initialOfflineCode);
  const [hostAnswerInput, setHostAnswerInput] = useState('');
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState('');
  const [nearbyMessages, setNearbyMessages] = useState<LocalDirectMessage[]>([]);
  const [nearbyInput, setNearbyInput] = useState('');
  const [nearbyPendingAtt, setNearbyPendingAtt] = useState<PreparedAttachment | null>(null);
  const [nearbyPreparingAtt, setNearbyPreparingAtt] = useState(false);
  const [nearbySendPulse, setNearbySendPulse] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedSignalCode, setCopiedSignalCode] = useState(false);

  const wifiScrollRef = useRef<HTMLDivElement>(null);
  const bleScrollRef = useRef<HTMLDivElement>(null);
  const nearbyScrollRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const wifiImgRef = useRef<HTMLInputElement>(null);
  const wifiFileRef = useRef<HTMLInputElement>(null);
  const nearbyImgRef = useRef<HTMLInputElement>(null);
  const nearbyFileRef = useRef<HTMLInputElement>(null);
  const bleSessionRef = useRef<BleSession | null>(null);
  const nearbySessionRef = useRef<NearbyP2PSession | OfflineP2PSession | null>(null);
  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  const activeSenderName = currentUser?.displayName || offlineNickname.trim() || 'LoopLy User';
  const activeSenderUid = currentUser?.uid || getOrCreateLocalWifiUid();

  useEffect(() => {
    if (typeof window !== 'undefined' && !currentUser) {
      localStorage.setItem('kl_offline_nickname', offlineNickname);
    }
  }, [offlineNickname, currentUser]);

  useEffect(() => {
    bleSessionRef.current = bleSession;
  }, [bleSession]);

  useEffect(() => {
    nearbySessionRef.current = nearbySession;
  }, [nearbySession]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [wifiMessages, bleMessages, nearbyMessages]);

  const cleanupVoiceRecording = useCallback(() => {
    if (voiceTimerRef.current !== null) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (voiceAnimFrameRef.current !== null) {
      window.cancelAnimationFrame(voiceAnimFrameRef.current);
      voiceAnimFrameRef.current = null;
    }
    voiceAnalyserRef.current = null;
    if (voiceAudioCtxRef.current) {
      void voiceAudioCtxRef.current.close().catch(() => {});
      voiceAudioCtxRef.current = null;
    }
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((tr) => tr.stop());
      voiceStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cleanupVoiceRecording();
      bleSessionRef.current?.disconnect();
      nearbySessionRef.current?.cleanup();
      wifiSessionRef.current?.close();
    };
  }, [cleanupVoiceRecording]);

  // Start & maintain Wi-Fi / Hotspot LAN session whenever panel is open on Wi-Fi tab
  useEffect(() => {
    if (subMode !== 'wifi') {
      wifiSessionRef.current?.close();
      wifiSessionRef.current = null;
      return;
    }

    const session = startWifiLanSession({
      uid: activeSenderUid,
      displayName: activeSenderName,
      roomCode: wifiActiveRoom,
      isOnline,
      onPeersChange: (peers) => {
        setWifiPeers(peers);
        setSelectedWifiPeer((prev) => {
          if (!prev) return null;
          return peers.find((p) => p.uid === prev.uid) || null;
        });
      },
      onWsStatusChange: (connected) => {
        setWifiWsConnected(connected);
      },
      onIncomingMessage: (msg) => {
        void playIncomingTone();
        setWifiMessages((prev) => [...prev, msg]);
      },
    });
    wifiSessionRef.current = session;
    setWifiSelfIp(session.myIp);
    setWifiSelfPort(session.myPort);
    setWifiNativeSupported(session.nativeSupported);

    return () => {
      session.close();
      if (wifiSessionRef.current === session) {
        wifiSessionRef.current = null;
      }
    };
  }, [subMode, activeSenderUid, isOnline, wifiActiveRoom]);

  useEffect(() => {
    wifiSessionRef.current?.updateIdentity(activeSenderName);
  }, [activeSenderName]);

  const scrollWifiToTop = useCallback(() => {
    wifiScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const scrollWifiToBottom = useCallback(() => {
    const el = wifiScrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, []);

  const scrollBleToTop = useCallback(() => {
    bleScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const scrollBleToBottom = useCallback(() => {
    const el = bleScrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, []);

  const scrollNearbyToTop = useCallback(() => {
    nearbyScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const scrollNearbyToBottom = useCallback(() => {
    const el = nearbyScrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, []);

  // --- Shared Voice Note Recorder for Wi-Fi / Hotspot & Nearby P2P ---
  const sendRecordedVoice = async (target: 'wifi' | 'nearby', prepared: PreparedAttachment) => {
    if (target === 'wifi') {
      const sess = wifiSessionRef.current;
      if (!sess) return;
      const localId = `wf_v_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      void playSentPop();
      setWifiMessages((prev) => [
        ...prev,
        {
          id: localId,
          sender: 'me',
          senderName: activeSenderName,
          text: '',
          transport: 'wifi',
          timestamp: Date.now(),
          attachmentType: prepared.attachmentType,
          attachmentName: prepared.attachmentName,
          attachmentMime: prepared.attachmentMime,
          attachmentSize: prepared.attachmentSize,
          attachmentData: prepared.attachmentData,
        },
      ]);
      try {
        await sess.sendAttachment(prepared, '', selectedWifiPeer);
      } catch (err) {
        setWifiMessages((prev) => prev.filter((m) => m.id !== localId));
        setWifiError(err instanceof Error ? err.message : 'Unable to send voice over Wi-Fi.');
      }
      return;
    }

    const nSess = nearbySessionRef.current;
    if (!nSess) return;
    const localId = `nb_v_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    void playSentPop();
    setNearbyMessages((prev) => [
      ...prev,
      {
        id: localId,
        sender: 'me',
        senderName: activeSenderName,
        text: '',
        transport: 'webrtc',
        timestamp: Date.now(),
        attachmentType: prepared.attachmentType,
        attachmentName: prepared.attachmentName,
        attachmentMime: prepared.attachmentMime,
        attachmentSize: prepared.attachmentSize,
        attachmentData: prepared.attachmentData,
      },
    ]);
    try {
      await nSess.sendAttachment(prepared, '');
    } catch (err) {
      setNearbyMessages((prev) => prev.filter((m) => m.id !== localId));
      setNearbyError(err instanceof Error ? err.message : 'Unable to send voice nearby.');
    }
  };

  const handleStartVoiceRecord = async (target: 'wifi' | 'nearby') => {
    if (recordingTarget || voiceBusy) return;
    unlockAudioNow();
    if (target === 'wifi') setWifiError('');
    else setNearbyError('');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      const errTxt = t(lang, 'voiceUnsupported');
      if (target === 'wifi') setWifiError(errTxt);
      else setNearbyError(errTxt);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      voiceIntentRef.current = 'send';

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const chosenMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || ''
          : '';

      const recorder = new MediaRecorder(
        stream,
        chosenMime ? { mimeType: chosenMime, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 }
      );
      mediaRecorderRef.current = recorder;
      voiceStartMsRef.current = Date.now();
      setVoiceRecordSec(0);
      setRecordingTarget(target);

      voiceWaveHistoryRef.current = Array(24).fill(0.08);
      setVoiceWaveform(Array(24).fill(0.08));
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          analyser.smoothingTimeConstant = 0.65;
          source.connect(analyser);
          voiceAudioCtxRef.current = ctx;
          voiceAnalyserRef.current = analyser;
          if (ctx.state === 'suspended') void ctx.resume().catch(() => {});

          const timeBuf = new Uint8Array(analyser.fftSize);
          const freqBuf = new Uint8Array(analyser.frequencyBinCount);
          const tickWave = (now: number) => {
            if (!voiceAnalyserRef.current) return;
            if (now - voiceWaveLastTickRef.current >= 46) {
              voiceWaveLastTickRef.current = now;
              voiceAnalyserRef.current.getByteTimeDomainData(timeBuf);
              voiceAnalyserRef.current.getByteFrequencyData(freqBuf);
              let sumSq = 0;
              for (let i = 0; i < timeBuf.length; i++) {
                const c = (timeBuf[i] - 128) / 128;
                sumSq += c * c;
              }
              const rms = Math.sqrt(sumSq / timeBuf.length);
              const bins = Math.min(18, freqBuf.length);
              let fSum = 0;
              for (let i = 1; i < bins; i++) fSum += freqBuf[i] / 255;
              const vocal = bins > 1 ? fSum / (bins - 1) : 0;
              const loudness = Math.min(1, Math.max(0.08, rms * 4.5 + vocal * 0.45));
              const next = voiceWaveHistoryRef.current.slice(1);
              next.push(loudness);
              voiceWaveHistoryRef.current = next;
              setVoiceWaveform(next);
            }
            voiceAnimFrameRef.current = window.requestAnimationFrame(tickWave);
          };
          voiceAnimFrameRef.current = window.requestAnimationFrame(tickWave);
        }
      } catch {
        // Fallback gently if analyser unavailable
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const intent = voiceIntentRef.current;
        const elapsed = Math.max(1, Math.round((Date.now() - voiceStartMsRef.current) / 1000));
        const rawMime = recorder.mimeType || chosenMime || 'audio/webm';
        const cleanMime = rawMime.split(';')[0] || 'audio/webm';
        const chunks = voiceChunksRef.current.slice();
        voiceChunksRef.current = [];
        cleanupVoiceRecording();
        setRecordingTarget(null);
        setVoiceRecordSec(0);

        if (intent !== 'send' || chunks.length === 0) return;

        const ext = cleanMime.includes('mp4') ? 'm4a' : cleanMime.includes('ogg') ? 'ogg' : 'webm';
        const mins = Math.floor(elapsed / 60);
        const secs = String(elapsed % 60).padStart(2, '0');
        const label = `Voice message (${mins}:${secs}).${ext}`;

        setVoiceBusy(true);
        try {
          const blob = new Blob(chunks, { type: cleanMime });
          const voiceFile = new File([blob], label, { type: cleanMime });
          const prepared = await prepareAttachment(voiceFile);
          await sendRecordedVoice(target, prepared);
        } catch (err) {
          const m = err instanceof Error ? err.message : 'Unable to prepare voice note.';
          if (target === 'wifi') setWifiError(m);
          else setNearbyError(m);
        } finally {
          setVoiceBusy(false);
        }
      };

      recorder.start(250);
      voiceTimerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - voiceStartMsRef.current) / 1000);
        setVoiceRecordSec(secs);
        if (secs >= 120 && mediaRecorderRef.current?.state === 'recording') {
          voiceIntentRef.current = 'send';
          mediaRecorderRef.current.stop();
        }
      }, 250);
    } catch {
      cleanupVoiceRecording();
      setRecordingTarget(null);
      const errTxt = t(lang, 'micPermissionError');
      if (target === 'wifi') setWifiError(errTxt);
      else setNearbyError(errTxt);
    }
  };

  const handleStopVoiceRecord = (intent: 'send' | 'cancel') => {
    voiceIntentRef.current = intent;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupVoiceRecording();
      setRecordingTarget(null);
      setVoiceRecordSec(0);
    }
  };

  // --- Wi-Fi / Hotspot Handlers ---
  const handleConnectManualWifiIp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wifiSessionRef.current || !wifiManualIp.trim()) return;
    setWifiError('');
    setWifiConnectingIp(true);
    try {
      const peer = await wifiSessionRef.current.connectManualIp(wifiManualIp);
      setSelectedWifiPeer(peer);
      setWifiManualIp('');
    } catch (err) {
      setWifiError(err instanceof Error ? err.message : 'Could not connect to Wi-Fi IP.');
    } finally {
      setWifiConnectingIp(false);
    }
  };

  const handlePickWifiAttachment = async (file: File) => {
    setWifiError('');
    setWifiPreparingAtt(true);
    try {
      const prepared = await prepareAttachment(file);
      setWifiPendingAtt(prepared);
    } catch (err) {
      setWifiError(err instanceof Error ? err.message : 'Unable to attach file.');
    } finally {
      setWifiPreparingAtt(false);
    }
  };

  const handleSendWifi = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudioNow();
    const sess = wifiSessionRef.current;
    if (!sess || (!wifiInput.trim() && !wifiPendingAtt)) return;
    const text = wifiInput.trim();
    const att = wifiPendingAtt;
    setWifiError('');
    setWifiInput('');
    setWifiPendingAtt(null);
    setWifiSendPulse((k) => k + 1);
    void playSentPop();
    const localId = `wf_me_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setWifiMessages((prev) => [
      ...prev,
      {
        id: localId,
        sender: 'me',
        senderName: activeSenderName,
        text,
        transport: 'wifi',
        timestamp: Date.now(),
        attachmentType: att ? att.attachmentType : 'none',
        attachmentName: att ? att.attachmentName : '',
        attachmentMime: att ? att.attachmentMime : '',
        attachmentSize: att ? att.attachmentSize : 0,
        attachmentData: att ? att.attachmentData : '',
      },
    ]);

    try {
      if (att) {
        await sess.sendAttachment(att, text, selectedWifiPeer);
      } else {
        await sess.sendText(text, selectedWifiPeer);
      }
    } catch (err) {
      setWifiMessages((prev) => prev.filter((m) => m.id !== localId));
      setWifiError(err instanceof Error ? err.message : 'Failed to send over Wi-Fi.');
      if (text) setWifiInput(text);
      if (att) setWifiPendingAtt(att);
    }
  };

  // --- Web Bluetooth Handlers ---
  const handleScanBle = async () => {
    unlockAudioNow();
    setBleError('');
    setBleConnecting(true);
    try {
      const session = await connectBluetoothDevice(
        (incomingText) => {
          void playIncomingTone();
          setBleMessages((prev) => [
            ...prev,
            {
              id: `ble_${Date.now()}_${Math.random()}`,
              sender: 'peer',
              senderName: session.deviceName,
              text: incomingText,
              transport: 'bluetooth',
              timestamp: Date.now(),
            },
          ]);
        },
        () => {
          setBleSession(null);
          setBleMessages((prev) => [
            ...prev,
            {
              id: `sys_${Date.now()}`,
              sender: 'system',
              senderName: 'Bluetooth',
              text: 'Device disconnected.',
              transport: 'bluetooth',
              timestamp: Date.now(),
            },
          ]);
        }
      );
      setBleSession(session);
      setBleMessages([
        {
          id: `sys_conn_${Date.now()}`,
          sender: 'system',
          senderName: 'Bluetooth',
          text: `Paired with ${session.deviceName}${session.supportsWrite ? ' (UART TX ready)' : ' (Read/Monitor only)'}`,
          transport: 'bluetooth',
          timestamp: Date.now(),
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bluetooth pairing cancelled or failed.';
      if (msg.toLowerCase().includes('permissions policy')) {
        setBleError(
          'Bluetooth scanning is blocked inside an embedded preview iframe. Use Wi-Fi / Hotspot or Offline Code / QR right here.'
        );
      } else if (!msg.toLowerCase().includes('cancelled')) {
        setBleError(formatFriendlyError(err));
      }
    } finally {
      setBleConnecting(false);
    }
  };

  const handleSendBle = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudioNow();
    if (!bleSession || !bleInput.trim()) return;
    const text = bleInput.trim();
    setBleError('');
    try {
      await bleSession.sendText(text);
      void playSentPop();
      setBleMessages((prev) => [
        ...prev,
        {
          id: `me_${Date.now()}`,
          sender: 'me',
          senderName: activeSenderName,
          text,
          transport: 'bluetooth',
          timestamp: Date.now(),
        },
      ]);
      setBleInput('');
    } catch (err) {
      setBleError(err instanceof Error ? err.message : 'Failed to send over Bluetooth.');
    }
  };

  // --- Zero-Internet Offline Code/QR Pairing ---
  const handleCreateOfflineHost = async () => {
    unlockAudioNow();
    setNearbyError('');
    setNearbyLoading(true);
    setHostAnswerInput('');
    try {
      nearbySession?.cleanup();
      const session = await createOfflineHostOffer({
        displayName: activeSenderName,
        onStatusChange: (status, peerName) => {
          setNearbyStatus(status);
          if (peerName) setNearbyPeerName(peerName);
        },
        onIncomingMessage: (msg) => {
          void playIncomingTone();
          setNearbyMessages((prev) => [...prev, msg]);
        },
      });
      setNearbySession(session);
      setNearbyMessages([]);
    } catch (err) {
      setNearbyError(err instanceof Error ? err.message : 'Failed to generate offline code.');
    } finally {
      setNearbyLoading(false);
    }
  };

  const handleJoinOfflineOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudioNow();
    if (!offlineJoinInput.trim()) return;
    setNearbyError('');
    setNearbyLoading(true);
    try {
      nearbySession?.cleanup();
      const session = await acceptOfflineOfferAndCreateAnswer({
        offerCode: offlineJoinInput.trim(),
        displayName: activeSenderName,
        onStatusChange: (status, peerName) => {
          setNearbyStatus(status);
          if (peerName) setNearbyPeerName(peerName);
        },
        onIncomingMessage: (msg) => {
          void playIncomingTone();
          setNearbyMessages((prev) => [...prev, msg]);
        },
      });
      setNearbySession(session);
      setNearbyMessages([]);
    } catch (err) {
      setNearbyError(err instanceof Error ? err.message : 'Invalid offline host code.');
    } finally {
      setNearbyLoading(false);
    }
  };

  const handleAcceptHostAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudioNow();
    const sess = nearbySession as OfflineP2PSession | null;
    if (!sess?.acceptAnswerCode || !hostAnswerInput.trim()) return;
    setNearbyError('');
    setNearbyLoading(true);
    try {
      await sess.acceptAnswerCode(hostAnswerInput.trim());
      setHostAnswerInput('');
    } catch (err) {
      setNearbyError(err instanceof Error ? err.message : 'Invalid reply code.');
    } finally {
      setNearbyLoading(false);
    }
  };

  // --- Online 6-Digit Room (Firestore + WebRTC) ---
  const handleCreateNearbyRoom = async () => {
    unlockAudioNow();
    if (!isOnline) {
      setNearbyError(
        lang === 'bn'
          ? 'অনলাইন ৬-ডিজিট রুমের জন্য ইন্টারনেট দরকার। ইন্টারনেট ছাড়া ব্যবহার করতে "Offline Code / QR" বা "Wi-Fi / Hotspot" বেছে নিন।'
          : 'Online 6-digit rooms need internet. Use Wi-Fi / Hotspot or Offline Code / QR without internet.'
      );
      return;
    }
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setNearbyError('');
    setNearbyLoading(true);
    try {
      nearbySession?.cleanup();
      const session = await createNearbyHostSession({
        currentUser,
        onStatusChange: (status, peerName) => {
          setNearbyStatus(status);
          if (peerName) setNearbyPeerName(peerName);
        },
        onIncomingMessage: (msg) => {
          void playIncomingTone();
          setNearbyMessages((prev) => [...prev, msg]);
        },
      });
      setNearbySession(session);
      setNearbyMessages([]);
    } catch (err) {
      setNearbyError(err instanceof Error ? err.message : 'Failed to create Nearby room.');
    } finally {
      setNearbyLoading(false);
    }
  };

  const handleJoinNearbyRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudioNow();
    if (!isOnline) {
      setNearbyError(
        lang === 'bn'
          ? 'অনলাইন ৬-ডিজিট রুমে জয়েন করতে ইন্টারনেট দরকার। অফলাইনে চ্যাট করতে "Offline Code / QR" বা "Wi-Fi / Hotspot" ব্যবহার করুন।'
          : 'Joining an online 6-digit room requires internet. Use Wi-Fi / Hotspot or Offline Code / QR without internet.'
      );
      return;
    }
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setNearbyError('');
    setNearbyLoading(true);
    try {
      nearbySession?.cleanup();
      const session = await joinNearbyGuestSession({
        roomCode: joinCodeInput,
        currentUser,
        onStatusChange: (status, peerName) => {
          setNearbyStatus(status);
          if (peerName) setNearbyPeerName(peerName);
        },
        onIncomingMessage: (msg) => {
          void playIncomingTone();
          setNearbyMessages((prev) => [...prev, msg]);
        },
      });
      setNearbySession(session);
      setNearbyMessages([]);
    } catch (err) {
      setNearbyError(err instanceof Error ? err.message : 'Failed to join Nearby room.');
    } finally {
      setNearbyLoading(false);
    }
  };

  const handlePickNearbyAttachment = async (file: File) => {
    setNearbyError('');
    setNearbyPreparingAtt(true);
    try {
      const prepared = await prepareAttachment(file);
      setNearbyPendingAtt(prepared);
    } catch (err) {
      setNearbyError(err instanceof Error ? err.message : 'Unable to attach file.');
    } finally {
      setNearbyPreparingAtt(false);
    }
  };

  const handleSendNearby = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudioNow();
    if (!nearbySession || (!nearbyInput.trim() && !nearbyPendingAtt)) return;
    const text = nearbyInput.trim();
    const att = nearbyPendingAtt;
    setNearbyError('');
    setNearbyInput('');
    setNearbyPendingAtt(null);
    setNearbySendPulse((k) => k + 1);
    void playSentPop();
    const localId = `me_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setNearbyMessages((prev) => [
      ...prev,
      {
        id: localId,
        sender: 'me',
        senderName: activeSenderName,
        text,
        transport: att ? 'webrtc' : 'nearby',
        timestamp: Date.now(),
        attachmentType: att ? att.attachmentType : 'none',
        attachmentName: att ? att.attachmentName : '',
        attachmentMime: att ? att.attachmentMime : '',
        attachmentSize: att ? att.attachmentSize : 0,
        attachmentData: att ? att.attachmentData : '',
      },
    ]);

    try {
      if (att) {
        await nearbySession.sendAttachment(att, text);
      } else {
        const transportUsed = await nearbySession.sendMessage(text);
        if (transportUsed === 'webrtc') {
          setNearbyMessages((prev) =>
            prev.map((m) => (m.id === localId ? { ...m, transport: 'webrtc' } : m))
          );
        }
      }
    } catch (err) {
      setNearbyMessages((prev) => prev.filter((m) => m.id !== localId));
      setNearbyError(err instanceof Error ? err.message : 'Failed to send.');
      if (text) setNearbyInput(text);
      if (att) setNearbyPendingAtt(att);
    }
  };

  const isOfflineDirectSession = Boolean(
    nearbySession && 'isOfflineDirect' in nearbySession && nearbySession.isOfflineDirect
  );
  const offlineDirectSession = isOfflineDirectSession ? (nearbySession as OfflineP2PSession) : null;
  const offlineSignalCode =
    offlineDirectSession?.offerCode || offlineDirectSession?.answerCode || '';

  const nearbyShareUrl = nearbySession
    ? isOfflineDirectSession && offlineSignalCode
      ? `${getPublicAppOrigin()}/?offline=${encodeURIComponent(offlineSignalCode)}`
      : buildNearbyShareUrl(nearbySession.roomCode)
    : '';

  const copyShare = async () => {
    if (!nearbySession) return;
    await navigator.clipboard.writeText(nearbyShareUrl);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const copyOfflineSignal = async () => {
    if (!offlineSignalCode) return;
    await navigator.clipboard.writeText(offlineSignalCode);
    setCopiedSignalCode(true);
    setTimeout(() => setCopiedSignalCode(false), 2000);
  };

  const renderMessageAttachment = (msg: LocalDirectMessage) => {
    const isVoice = isAudioLocalMessage(msg);
    if (msg.attachmentType === 'image' && msg.attachmentData) {
      return (
        <img
          src={msg.attachmentData}
          alt={msg.attachmentName || 'Image'}
          referrerPolicy="no-referrer"
          className={`max-h-56 w-auto max-w-full rounded-xl object-cover ${msg.text ? 'mb-2' : ''}`}
        />
      );
    }
    if (isVoice && msg.attachmentData) {
      return (
        <div
          className={`rounded-xl p-2 border ${msg.text ? 'mb-2' : ''} ${
            msg.sender === 'me'
              ? 'bg-black/15 border-white/20 text-[var(--looply-bubble-fg)]'
              : 'bg-slate-50 dark:bg-[#141924] border-slate-200 dark:border-white/[0.08]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold mb-1.5">
            <span className="inline-flex items-center gap-1.5 truncate">
              <AudioLines className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{msg.attachmentName || 'Voice message'}</span>
            </span>
            <button
              type="button"
              onClick={() => triggerFileDownload(msg.attachmentData!, msg.attachmentName || 'voice.webm')}
              title="Download voice note"
              className="p-1 rounded hover:bg-black/10 shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
          <audio controls preload="metadata" src={msg.attachmentData} className="w-56 sm:w-64 max-w-full h-9" />
        </div>
      );
    }
    if (msg.attachmentType === 'file' && msg.attachmentData) {
      return (
        <button
          type="button"
          onClick={() => triggerFileDownload(msg.attachmentData!, msg.attachmentName || 'file')}
          className={`w-full flex items-center gap-2.5 p-2 rounded-xl border ${msg.text ? 'mb-2' : ''} ${
            msg.sender === 'me'
              ? 'bg-black/15 border-white/20 text-[var(--looply-bubble-fg)]'
              : 'bg-slate-50 dark:bg-[#141924] border-slate-200 dark:border-white/[0.08]'
          }`}
        >
          <FileText className="w-4 h-4 shrink-0" />
          <div className="min-w-0 flex-1 text-left">
            <div className="text-xs font-semibold truncate">{msg.attachmentName}</div>
            <div className="text-[11px] opacity-80 font-mono-tabular">
              {formatFileSize(msg.attachmentSize || 0)}
            </div>
          </div>
          <Download className="w-4 h-4 shrink-0" />
        </button>
      );
    }
    return null;
  };

  const renderVoiceRecorderBar = (target: 'wifi' | 'nearby') => (
    <div className="flex items-center justify-between gap-2.5 p-2 rounded-2xl bg-rose-500/10 border border-rose-500/30">
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
        <span className="text-xs font-mono-tabular font-bold text-rose-600 dark:text-rose-300 shrink-0">
          {Math.floor(voiceRecordSec / 60)}:{String(voiceRecordSec % 60).padStart(2, '0')}
        </span>
        <div className="flex items-center gap-[2.5px] h-7 flex-1 min-w-0 overflow-hidden" aria-label={t(lang, 'voiceLoudnessLabel')}>
          {voiceWaveform.map((lvl, idx) => (
            <span
              key={idx}
              style={{ height: `${Math.max(4, Math.round(lvl * 24))}px` }}
              className="flex-1 max-w-[4px] rounded-full bg-rose-500 dark:bg-rose-400 transition-all duration-75"
            />
          ))}
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => handleStopVoiceRecord('cancel')}
          aria-label={t(lang, 'cancel')}
          className="min-h-[36px] min-w-[36px] rounded-xl bg-white dark:bg-[#141924] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 flex items-center justify-center"
        >
          <Trash2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => handleStopVoiceRecord('send')}
          className="min-h-[36px] px-3 rounded-xl bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] text-xs font-semibold flex items-center gap-1.5"
        >
          <Square className="w-3 h-3 fill-current" />
          <span>{t(lang, 'send')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex-1 min-h-0 min-w-0 flex flex-col h-full bg-[#f6f8fc] dark:bg-[#080a0f] overflow-hidden">
      {/* Header & Integrated 3-Tab Switcher */}
      <div className="px-3 sm:px-6 pt-3 pb-2.5 sm:py-3.5 border-b border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#0f131c] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                if (bleSession) {
                  bleSession.disconnect();
                  setBleSession(null);
                  return;
                }
                if (nearbySession) {
                  void nearbySession.closeSession();
                  setNearbySession(null);
                  setNearbyStatus('idle');
                  return;
                }
                onClose?.();
              }}
              aria-label={t(lang, 'backBtn')}
              className="min-h-[40px] min-w-[40px] sm:px-3 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.08] hover:bg-slate-200/80 dark:hover:bg-[#1f2738] text-slate-800 dark:text-slate-100 text-xs font-semibold shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t(lang, 'backBtn')}</span>
            </button>
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                {t(lang, 'nearbyHeader')}
              </h2>
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                <span className={isOnline ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-amber-600 dark:text-amber-400 font-medium'}>
                  {isOnline ? (lang === 'bn' ? 'অনলাইন + অফলাইন রেডি' : 'Online & Offline Ready') : t(lang, 'offlineReadyBadge')}
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate">
                  {lang === 'bn' ? 'মেসেজ, ছবি, ফাইল ও ভয়েস' : 'Text, Photo, File & Voice'}
                </span>
              </div>
            </div>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close panel"
              className="hidden sm:flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#181e2c] transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-[#0b0e15] rounded-xl border border-slate-200/80 dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => setSubMode('wifi')}
            className={`min-h-[36px] px-2 py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 truncate ${
              subMode === 'wifi'
                ? 'bg-white dark:bg-[#181e2c] text-[var(--looply-accent-text)] shadow-sm border border-slate-200/70 dark:border-white/[0.08]'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Wifi className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t(lang, 'wifiHotspotTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubMode('nearby')}
            className={`min-h-[36px] px-2 py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 truncate ${
              subMode === 'nearby'
                ? 'bg-white dark:bg-[#181e2c] text-[var(--looply-accent-text)] shadow-sm border border-slate-200/70 dark:border-white/[0.08]'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <QrCode className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t(lang, 'webrtcNearbyTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubMode('bluetooth')}
            className={`min-h-[36px] px-2 py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 truncate ${
              subMode === 'bluetooth'
                ? 'bg-white dark:bg-[#181e2c] text-[var(--looply-accent-text)] shadow-sm border border-slate-200/70 dark:border-white/[0.08]'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Bluetooth className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Bluetooth</span>
          </button>
        </div>
      </div>

      {/* Offline / Guest Nickname Bar */}
      {!currentUser && !bleSession && !nearbySession && (
        <div className="px-3 sm:px-6 py-2 bg-slate-50 dark:bg-[#0b0e15] border-b border-slate-200/70 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <label className="flex items-center gap-2 font-medium text-slate-600 dark:text-slate-400">
            <span>{t(lang, 'offlineNicknameLabel')}:</span>
            <input
              type="text"
              maxLength={32}
              value={offlineNickname}
              onChange={(e) => setOfflineNickname(e.target.value)}
              className="min-h-[30px] px-2.5 rounded-lg bg-white dark:bg-[#141924] border border-slate-200 dark:border-white/[0.08] text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
            />
          </label>
          {isOnline && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="text-xs font-semibold text-[var(--looply-accent-text)] hover:underline whitespace-nowrap"
            >
              {t(lang, 'signInGoogle')}
            </button>
          )}
        </div>
      )}

      {/* TAB 1: WI-FI & HOTSPOT DIRECT CHAT (OFFLINE + ONLINE) */}
      {subMode === 'wifi' ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Compact Wi-Fi / Hotspot Peer Strip */}
          <div className="px-3 sm:px-6 py-2.5 bg-white dark:bg-[#0f131c] border-b border-slate-200/80 dark:border-white/[0.08] space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs min-w-0 flex-1">
                {wifiPeers.length > 0 ? (
                  <Users className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : wifiWsConnected || wifiNativeSupported ? (
                  <Wifi className="w-4 h-4 text-[var(--looply-accent-text)] shrink-0" />
                ) : (
                  <WifiOff className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {wifiPeers.length > 0
                      ? `${wifiPeers.length} ${lang === 'bn' ? 'জন কাছাকাছি পাওয়া গেছে' : 'device(s) on same Wi-Fi/Hotspot'}`
                      : wifiNativeSupported
                      ? lang === 'bn'
                        ? 'একই Wi-Fi / Hotspot খুঁজছে'
                        : 'Scanning same Wi-Fi / Hotspot'
                      : wifiWsConnected
                      ? lang === 'bn'
                        ? 'একই Wi-Fi অনলাইন রুম চালু'
                        : 'Same-Wi-Fi discovery active'
                      : lang === 'bn'
                      ? 'ইন্টারনেট ছাড়া QR বা LoopLy.apk ব্যবহার করুন'
                      : 'Use Offline QR or LoopLy.apk without internet'}
                  </div>
                  {wifiSelfIp && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(`${wifiSelfIp}`);
                        setCopiedSelfIp(true);
                        setTimeout(() => setCopiedSelfIp(false), 1800);
                      }}
                      className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 hover:text-[var(--looply-accent-text)] inline-flex items-center gap-1"
                    >
                      <span>{lang === 'bn' ? 'আমার IP' : 'My IP'}: {wifiSelfIp}</span>
                      <span>·</span>
                      <span className="font-sans font-medium">
                        {copiedSelfIp ? t(lang, 'copied') : (lang === 'bn' ? 'কপি' : 'Copy')}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {!wifiNativeSupported && !isOnline && (
                  <button
                    type="button"
                    onClick={() => {
                      setPairingKind('offline');
                      setSubMode('nearby');
                    }}
                    className="min-h-[34px] px-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <QrCode className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'bn' ? 'অফলাইন QR খুলুন' : 'Use Offline QR'}</span>
                  </button>
                )}
                {(wifiNativeSupported || isOnline) && (
                  <button
                    type="button"
                    onClick={() => setWifiManualOpen((prev) => !prev)}
                    aria-expanded={wifiManualOpen}
                    className={`min-h-[34px] px-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                      wifiManualOpen
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-transparent'
                        : 'bg-slate-50 dark:bg-[#141924] border-slate-200/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181e2c]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'IP / রুম' : 'IP / Room'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => wifiSessionRef.current?.refreshDiscovery()}
                  className="min-h-[34px] px-3 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'স্ক্যান' : 'Scan'}</span>
                </button>
              </div>
            </div>

            {/* Discovered Peers Selector */}
            {wifiPeers.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedWifiPeer(null)}
                  className={`min-h-[32px] px-3 py-1 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border flex items-center gap-1.5 transition-colors ${
                    selectedWifiPeer === null
                      ? 'bg-[var(--looply-accent)] text-[var(--looply-accent-fg)] border-transparent shadow-xs'
                      : 'bg-slate-50 dark:bg-[#141924] text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-white/[0.08]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'সবাই' : 'All Nearby'}</span>
                </button>
                {wifiPeers.map((peer) => {
                  const active = selectedWifiPeer?.uid === peer.uid;
                  return (
                    <button
                      key={peer.uid}
                      type="button"
                      onClick={() => setSelectedWifiPeer(peer)}
                      className={`min-h-[32px] px-3 py-1 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border flex items-center gap-1.5 transition-colors ${
                        active
                          ? 'bg-emerald-600 text-white border-emerald-500 shadow-xs'
                          : 'bg-white dark:bg-[#141924] text-slate-800 dark:text-slate-200 border-slate-200/80 dark:border-white/[0.08]'
                      }`}
                    >
                      <span className="truncate max-w-[120px]">{peer.displayName}</span>
                      {peer.ip && <span className="opacity-75 font-mono-tabular text-[10px]">· {peer.ip}</span>}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Expandable Manual IP & Online Room Panel */}
            {wifiManualOpen && (wifiNativeSupported || isOnline) && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-2">
                {wifiNativeSupported && (
                  <form onSubmit={handleConnectManualWifiIp} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={wifiManualIp}
                      onChange={(e) => setWifiManualIp(e.target.value)}
                      placeholder={t(lang, 'wifiManualIpPlaceholder')}
                      className="flex-1 min-w-0 min-h-[36px] px-3 rounded-xl bg-slate-50 dark:bg-[#141924] border border-slate-200 dark:border-white/[0.08] text-xs font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                    />
                    <button
                      type="submit"
                      disabled={wifiConnectingIp || !wifiManualIp.trim()}
                      className="min-h-[36px] px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 disabled:opacity-40 text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      {t(lang, 'wifiConnectIpBtn')}
                    </button>
                  </form>
                )}
                {isOnline && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setWifiActiveRoom(wifiCustomRoom.trim());
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      maxLength={32}
                      value={wifiCustomRoom}
                      onChange={(e) => setWifiCustomRoom(e.target.value)}
                      placeholder={t(lang, 'wifiOnlineRoomPlaceholder')}
                      className="flex-1 min-w-0 min-h-[36px] px-3 rounded-xl bg-slate-50 dark:bg-[#141924] border border-slate-200 dark:border-white/[0.08] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                    />
                    <button
                      type="submit"
                      className="min-h-[36px] px-3 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      {wifiActiveRoom ? (lang === 'bn' ? 'রুম বদলান' : 'Switch') : lang === 'bn' ? 'জয়েন রুম' : 'Join Room'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* Wi-Fi Chat Messages */}
          <div className="relative flex-1 flex flex-col overflow-hidden min-h-0 chat-wallpaper-surface">
            <div className="chat-wallpaper-layer" aria-hidden="true" />
            <div
              ref={wifiScrollRef}
              className={`relative z-[1] flex-1 overflow-y-auto space-y-3 chat-list-scroll ${
                wifiMessages.length === 0 ? 'p-3 sm:p-6' : 'p-4 sm:p-6 pr-12'
              }`}
            >
              {wifiMessages.length === 0 && (
                wifiPeers.length > 0 ? (
                  <div className="min-h-full flex flex-col items-center justify-center text-center py-6 px-4">
                    <div className="max-w-sm space-y-2">
                      <div className="w-11 h-11 mx-auto rounded-2xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                        <Wifi className="w-5 h-5" />
                      </div>
                      <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                        {lang === 'bn'
                          ? `${selectedWifiPeer ? selectedWifiPeer.displayName : `${wifiPeers.length}টি ডিভাইস`} কানেক্ট হয়েছে!`
                          : `Connected with ${selectedWifiPeer ? selectedWifiPeer.displayName : `${wifiPeers.length} device(s)`}!`}
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                        {lang === 'bn'
                          ? 'নিচ থেকে টেক্সট, ছবি, ফাইল বা ভয়েস নোট পাঠান।'
                          : 'Send texts, photos, files, or voice notes using the box below.'}
                      </p>
                    </div>
                  </div>
                ) : (
                <div className="min-h-full flex flex-col items-center py-2 sm:py-4">
                  <div className="w-full max-w-md my-auto bg-white dark:bg-[#111622] border border-slate-200/80 dark:border-white/[0.08] rounded-3xl p-4 sm:p-6 shadow-sm space-y-3.5 sm:space-y-4">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center shrink-0">
                        <Wifi className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <h3 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                          {lang === 'bn' ? 'Wi-Fi / Hotspot ডিরেক্ট চ্যাট' : 'Wi-Fi & Hotspot Direct Chat'}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                          {t(lang, 'wifiHotspotDesc')}
                        </p>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-200/70 dark:divide-white/[0.06] border-y border-slate-200/70 dark:border-white/[0.06] text-xs">
                      <div className="py-2.5 flex items-start gap-2.5">
                        <span className="font-mono-tabular font-bold text-[var(--looply-accent-text)] shrink-0">01.</span>
                        <span className="text-slate-700 dark:text-slate-300 leading-relaxed">
                          {lang === 'bn'
                            ? 'দুইটি ফোন একই Wi-Fi বা মোবাইল Hotspot-এ যুক্ত করুন (অফলাইন ও অনলাইন দুইভাবেই কাজ করবে)।'
                            : 'Connect both phones to the same Wi-Fi router or Mobile Hotspot (works both offline & online).'}
                        </span>
                      </div>
                      <div className="py-2.5 flex items-start gap-2.5">
                        <span className="font-mono-tabular font-bold text-[var(--looply-accent-text)] shrink-0">02.</span>
                        <span className="text-slate-700 dark:text-slate-300 leading-relaxed">
                          {lang === 'bn'
                            ? 'কানেক্ট হয়ে গেলে নিচে মেসেজ, ছবি, ফাইল ও ভয়েস পাঠানোর অপশন চালু হবে।'
                            : 'Once connected, the message, photo, file & voice bar will appear below.'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => wifiSessionRef.current?.refreshDiscovery()}
                        className="flex-1 min-h-[40px] px-3.5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-xs font-semibold flex items-center justify-center gap-2 shadow-sm whitespace-nowrap"
                      >
                        <RefreshCw className="w-4 h-4" />
                        <span>{t(lang, 'wifiScanPeersBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPairingKind('offline');
                          setSubMode('nearby');
                        }}
                        className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#181e2c] hover:bg-slate-200/80 dark:hover:bg-[#1f2738] border border-slate-200/80 dark:border-white/[0.08] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <QrCode className="w-4 h-4" />
                        <span>{t(lang, 'webrtcNearbyTab')}</span>
                      </button>
                    </div>
                  </div>
                </div>
                )
              )}

              {wifiMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.sender === 'me' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${
                      msg.sender === 'me'
                        ? 'bg-[var(--looply-bubble-bg)] text-[var(--looply-bubble-fg)] rounded-br-[5px]'
                        : 'bg-white dark:bg-[#161c28] text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-white/[0.08] rounded-bl-[5px]'
                    }`}
                  >
                    {msg.sender === 'peer' && (
                      <div className="text-[11px] font-bold text-[var(--looply-accent-text)] mb-1">
                        {msg.senderName}
                      </div>
                    )}
                    {renderMessageAttachment(msg)}
                    {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                    <div className="text-[11px] mt-1 font-mono-tabular opacity-75">
                      Wi-Fi / Hotspot · {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            {wifiMessages.length > 0 && (
              <div className="absolute bottom-3 right-3 z-20 flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={scrollWifiToTop}
                  aria-label={t(lang, 'scrollToTopLabel')}
                  className="w-9 h-9 rounded-xl bg-white dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.1] text-slate-700 dark:text-slate-100 shadow-md flex items-center justify-center"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={scrollWifiToBottom}
                  aria-label={t(lang, 'scrollToBottomLabel')}
                  className="w-9 h-9 rounded-xl bg-white dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.1] text-slate-700 dark:text-slate-100 shadow-md flex items-center justify-center"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {wifiPendingAtt && (
            <div className="px-4 py-2 bg-slate-50 dark:bg-[#0f131c] border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3 text-xs">
              <span className="truncate font-medium">
                {wifiPendingAtt.attachmentName} ({formatFileSize(wifiPendingAtt.attachmentSize)})
              </span>
              <button
                type="button"
                onClick={() => setWifiPendingAtt(null)}
                className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {wifiError && (
            <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/40 border-t border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {wifiError}
            </div>
          )}

          <input
            ref={wifiImgRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handlePickWifiAttachment(f);
            }}
          />
          <input
            ref={wifiFileRef}
            type="file"
            accept="*/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void handlePickWifiAttachment(f);
            }}
          />

          {(wifiPeers.length > 0 || wifiMessages.length > 0) && (
            <div
              className={`border-t border-slate-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#0f131c]/95 shrink-0 chat-composer-container${
                hasNetlifyBadge ? ' has-netlify-badge' : ''
              }`}
            >
              <div className="px-2.5 pt-2 pb-1.5 sm:px-4 sm:pt-3 sm:pb-2.5 space-y-2">
                {recordingTarget === 'wifi' ? (
                  renderVoiceRecorderBar('wifi')
                ) : (
                  <form onSubmit={handleSendWifi} className="space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={wifiInput}
                        onChange={(e) => setWifiInput(e.target.value)}
                        placeholder={t(lang, 'typeMessage')}
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-slate-100/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                      />
                      <motion.button
                        type="submit"
                        whileTap={{ scale: 0.92 }}
                        disabled={!wifiInput.trim() && !wifiPendingAtt}
                        className="min-h-[44px] px-4 sm:px-5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-40 text-[var(--looply-accent-fg)] text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 shadow-sm"
                      >
                        <motion.span
                          key={wifiSendPulse}
                          initial={wifiSendPulse > 0 ? { x: -8, y: 8, scale: 0.7 } : false}
                          animate={{ x: 0, y: 0, scale: 1 }}
                          transition={{ duration: 0.16 }}
                          className="inline-flex items-center"
                        >
                          <Send className="w-4 h-4" />
                        </motion.span>
                        <span className="hidden sm:inline">{t(lang, 'send')}</span>
                      </motion.button>
                    </div>

                    <div
                      className={`flex items-center gap-1.5 justify-start overflow-x-auto no-scrollbar min-h-[40px] ${
                        hasNetlifyBadge ? 'pr-[186px] sm:pr-[206px]' : ''
                      }`}
                    >
                      <button
                        type="button"
                        disabled={wifiPreparingAtt}
                        onClick={() => wifiImgRef.current?.click()}
                        className="min-h-[36px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.06] text-[var(--looply-accent-text)] disabled:opacity-40 text-xs font-medium shrink-0"
                      >
                        <ImagePlus className="w-4 h-4" />
                        <span>{t(lang, 'photoBtn')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={wifiPreparingAtt}
                        onClick={() => wifiFileRef.current?.click()}
                        className="min-h-[36px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.06] text-emerald-600 dark:text-emerald-400 disabled:opacity-40 text-xs font-medium shrink-0"
                      >
                        <Paperclip className="w-4 h-4" />
                        <span>{t(lang, 'fileBtn')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={voiceBusy}
                        onClick={() => void handleStartVoiceRecord('wifi')}
                        className="min-h-[36px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.06] text-rose-600 dark:text-rose-400 disabled:opacity-40 text-xs font-medium shrink-0"
                      >
                        <AudioLines className="w-4 h-4" />
                        <span>{t(lang, 'voiceBtn')}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      ) : subMode === 'bluetooth' ? (
        /* TAB 3: WEB BLUETOOTH GATT */
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {!bleSession ? (
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 flex flex-col">
              <div className="max-w-lg w-full mx-auto my-auto glass-panel rounded-2xl p-5 sm:p-6 space-y-5 shadow-xl shadow-slate-900/5 dark:shadow-black/35">
                <div className="w-12 h-12 rounded-2xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center">
                  <Bluetooth className="w-6 h-6" />
                </div>
                <div className="space-y-2">
                  <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                    Web Bluetooth Direct Scanner
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Pair directly without internet with nearby Bluetooth Low Energy (BLE) chat peripherals, ESP32/Arduino Nordic UART devices, or HM-10 serial modules right from your browser.
                  </p>
                </div>

                {!bleSupported && (
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-200">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      Web Bluetooth is disabled or unsupported here. Switch to{' '}
                      <button
                        type="button"
                        onClick={() => setSubMode('wifi')}
                        className="underline font-semibold"
                      >
                        Wi-Fi / Hotspot
                      </button>{' '}
                      or{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setPairingKind('offline');
                          setSubMode('nearby');
                        }}
                        className="underline font-semibold"
                      >
                        Offline QR / Code
                      </button>{' '}
                      to chat offline between any two phones.
                    </div>
                  </div>
                )}

                {isInIframe && (
                  <div className="p-4 rounded-xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] flex flex-col gap-2 text-xs text-slate-800 dark:text-slate-200">
                    <p className="leading-relaxed">
                      Browser security blocks Web Bluetooth inside embedded preview frames. Use <strong>Wi-Fi / Hotspot</strong> or <strong>Offline QR / Code</strong> right here, or open in a full tab.
                    </p>
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-semibold underline text-[var(--looply-accent-text)]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open Full Tab for Bluetooth
                    </a>
                  </div>
                )}

                {bleError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300">
                    {bleError}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    disabled={!bleSupported || bleConnecting}
                    onClick={handleScanBle}
                    className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-50 text-[var(--looply-accent-fg)] text-sm font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap shadow-sm"
                  >
                    <Radio className="w-4 h-4" />
                    {bleConnecting ? 'Scanning...' : t(lang, 'scanBleBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubMode('wifi')}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] hover:bg-slate-50 dark:hover:bg-[#1c2333] text-slate-700 dark:text-slate-100 text-sm font-medium transition-colors whitespace-nowrap"
                  >
                    {t(lang, 'wifiHotspotTab')}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="px-4 sm:px-6 py-3 bg-emerald-50/85 dark:bg-emerald-950/25 border-b border-emerald-200/80 dark:border-emerald-900/50 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      bleSession.disconnect();
                      setBleSession(null);
                    }}
                    aria-label={t(lang, 'backBtn')}
                    className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#141924] border border-slate-200 dark:border-white/[0.08] text-xs font-semibold text-slate-700 dark:text-slate-100 flex items-center gap-1 shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{t(lang, 'backBtn')}</span>
                  </button>
                  <BluetoothConnected className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {bleSession.deviceName}
                    </div>
                    <div className="text-xs text-emerald-700 dark:text-emerald-300 font-mono-tabular truncate">
                      BLE GATT Connected · {bleSession.supportsWrite ? 'TX Write Active' : 'Listen Mode'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    bleSession.disconnect();
                    setBleSession(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-red-600 dark:text-red-400 whitespace-nowrap shrink-0"
                >
                  {t(lang, 'disconnectBt')}
                </button>
              </div>

              <div className="relative flex-1 flex flex-col overflow-hidden min-h-0 chat-wallpaper-surface">
                <div className="chat-wallpaper-layer" aria-hidden="true" />
                <div ref={bleScrollRef} className="relative z-[1] flex-1 overflow-y-auto p-6 pr-14 space-y-3 chat-list-scroll">
                  {bleMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${
                        msg.sender === 'system'
                          ? 'justify-center'
                          : msg.sender === 'me'
                          ? 'justify-end'
                          : 'justify-start'
                      }`}
                    >
                      {msg.sender === 'system' ? (
                        <span className="text-xs text-slate-500 dark:text-slate-400 py-1">{msg.text}</span>
                      ) : (
                        <div
                          className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                            msg.sender === 'me'
                              ? 'bg-[var(--looply-bubble-bg)] text-[var(--looply-bubble-fg)] rounded-br-[5px]'
                              : 'bg-white dark:bg-[#161c28] text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-white/[0.08] rounded-bl-[5px]'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                          <div className="text-[11px] mt-1 font-mono-tabular opacity-75">
                            Bluetooth · {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  <div ref={messagesEndRef} />
                </div>

                {bleMessages.length > 0 && (
                  <div className="absolute bottom-3 right-3 z-20 flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={scrollBleToTop}
                      aria-label={t(lang, 'scrollToTopLabel')}
                      className="w-9 h-9 rounded-xl bg-white dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.1] text-slate-700 dark:text-slate-100 shadow-md flex items-center justify-center"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={scrollBleToBottom}
                      aria-label={t(lang, 'scrollToBottomLabel')}
                      className="w-9 h-9 rounded-xl bg-white dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.1] text-slate-700 dark:text-slate-100 shadow-md flex items-center justify-center"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {bleError && (
                <div className="px-6 py-2 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-600 dark:text-rose-300 border-t border-rose-200 dark:border-rose-900">
                  {bleError}
                </div>
              )}

              <div
                className={`border-t border-slate-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#0f131c]/95 shrink-0 chat-composer-container${
                  hasNetlifyBadge ? ' has-netlify-badge pb-[52px]' : ''
                }`}
              >
                <form onSubmit={handleSendBle} className="p-3 sm:p-4 flex items-center gap-2.5">
                  <input
                    type="text"
                    value={bleInput}
                    onChange={(e) => setBleInput(e.target.value)}
                    placeholder="Send text over Bluetooth GATT..."
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-slate-100/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                  />
                  <button
                    type="submit"
                    disabled={!bleInput.trim()}
                    className="min-h-[44px] px-5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-40 text-[var(--looply-accent-fg)] text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 shadow-sm"
                  >
                    <Send className="w-4 h-4" />
                    {t(lang, 'send')}
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      ) : (
        /* TAB 2: OFFLINE QR / CODE & ONLINE 6-DIGIT WEBRTC P2P (NOW WITH VOICE + PHOTO + FILE + TEXT) */
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {!nearbySession ? (
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 flex flex-col gap-5">
              <div className="w-full max-w-2xl mx-auto my-auto flex flex-col gap-5">
                <div className="w-full grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0b0e15] border border-slate-200/80 dark:border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => {
                      setNearbyError('');
                      setPairingKind('offline');
                    }}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                      pairingKind === 'offline'
                        ? 'bg-white dark:bg-[#181e2c] text-[var(--looply-accent-text)] shadow-sm border border-slate-200/70 dark:border-white/[0.08]'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t(lang, 'offlineModeCodeTab')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNearbyError('');
                      setPairingKind('online');
                    }}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                      pairingKind === 'online'
                        ? 'bg-white dark:bg-[#181e2c] text-[var(--looply-accent-text)] shadow-sm border border-slate-200/70 dark:border-white/[0.08]'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Wifi className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t(lang, 'onlineRoomCodeTab')}</span>
                  </button>
                </div>

                {pairingKind === 'offline' ? (
                  <div className="max-w-2xl w-full grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="glass-panel rounded-2xl p-6 flex flex-col justify-between space-y-5 shadow-lg shadow-slate-900/5 dark:shadow-black/30">
                      <div className="space-y-3">
                        <div className="w-11 h-11 rounded-2xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center">
                          <QrCode className="w-5 h-5" />
                        </div>
                        <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                          {t(lang, 'offlineHostTitle')}
                        </h3>
                        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                          {t(lang, 'offlineHostDesc')}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={nearbyLoading}
                        onClick={() => void handleCreateOfflineHost()}
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-50 text-[var(--looply-accent-fg)] text-sm font-semibold transition-colors whitespace-nowrap shadow-sm"
                      >
                        {nearbyLoading ? 'Preparing...' : t(lang, 'generateOfflineCodeBtn')}
                      </button>
                    </div>

                    <form
                      onSubmit={handleJoinOfflineOffer}
                      className="glass-panel rounded-2xl p-6 flex flex-col justify-between space-y-5 shadow-lg shadow-slate-900/5 dark:shadow-black/30"
                    >
                      <div className="space-y-3">
                        <div className="w-11 h-11 rounded-2xl bg-emerald-500/12 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                          <Wifi className="w-5 h-5" />
                        </div>
                        <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                          {t(lang, 'offlineJoinTitle')}
                        </h3>
                        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                          {t(lang, 'offlineJoinDesc')}
                        </p>
                        <textarea
                          rows={3}
                          value={offlineJoinInput}
                          onChange={(e) => setOfflineJoinInput(e.target.value)}
                          placeholder="Paste Host Code (KL1:...) or scanned QR link"
                          className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#141924] border border-slate-200 dark:border-white/[0.08] text-xs font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)] resize-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={nearbyLoading || !offlineJoinInput.trim()}
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-950 disabled:opacity-40 text-sm font-semibold transition-colors whitespace-nowrap"
                      >
                        {t(lang, 'generateReplyCodeBtn')}
                      </button>
                    </form>
                  </div>
                ) : (
                  <div className="max-w-2xl w-full grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="glass-panel rounded-2xl p-6 flex flex-col justify-between space-y-5 shadow-lg shadow-slate-900/5 dark:shadow-black/30">
                      <div className="space-y-3">
                        <div className="w-11 h-11 rounded-2xl bg-[var(--looply-accent-soft)] border border-[var(--looply-accent-border)] text-[var(--looply-accent-text)] flex items-center justify-center">
                          <QrCode className="w-5 h-5" />
                        </div>
                        <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                          Host Nearby P2P Room
                        </h3>
                        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                          Generate a 6-digit pairing code and QR code. A friend next to you can scan or type the code to open a direct WebRTC channel.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={nearbyLoading}
                        onClick={handleCreateNearbyRoom}
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-50 text-[var(--looply-accent-fg)] text-sm font-semibold transition-colors whitespace-nowrap shadow-sm"
                      >
                        {nearbyLoading ? 'Starting...' : t(lang, 'createRoomBtn')}
                      </button>
                    </div>

                    <form
                      onSubmit={handleJoinNearbyRoom}
                      className="glass-panel rounded-2xl p-6 flex flex-col justify-between space-y-5 shadow-lg shadow-slate-900/5 dark:shadow-black/30"
                    >
                      <div className="space-y-3">
                        <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.08] text-slate-700 dark:text-slate-100 flex items-center justify-center">
                          <Wifi className="w-5 h-5" />
                        </div>
                        <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                          Join Nearby Room
                        </h3>
                        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                          Enter the 6-digit code shown on your friend’s screen to connect directly.
                        </p>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={joinCodeInput}
                          onChange={(e) => setJoinCodeInput(e.target.value.replace(/\D/g, ''))}
                          placeholder={t(lang, 'joinRoomPlaceholder')}
                          className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-[#141924] border border-slate-200 dark:border-white/[0.08] text-center text-lg tracking-[0.25em] font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={nearbyLoading || joinCodeInput.length < 6}
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-950 disabled:opacity-40 text-sm font-semibold transition-colors whitespace-nowrap"
                      >
                        {t(lang, 'joinRoomBtn')}
                      </button>
                    </form>
                  </div>
                )}

                {nearbyError && (
                  <div className="w-full p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300">
                    {nearbyError}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Active Nearby / Offline P2P Header Banner */}
              <div className="px-4 sm:px-6 py-3 bg-white/95 dark:bg-[#0f131c]/95 border-b border-slate-200/80 dark:border-white/[0.08] space-y-3 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={async () => {
                        await nearbySession.closeSession();
                        setNearbySession(null);
                        setNearbyStatus('idle');
                      }}
                      aria-label={t(lang, 'backBtn')}
                      className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.08] text-xs font-semibold text-slate-700 dark:text-slate-100 flex items-center gap-1 shrink-0"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>{t(lang, 'backBtn')}</span>
                    </button>
                    {(!isOfflineDirectSession || nearbyStatus !== 'p2p-open') && (
                      <div className="p-1.5 bg-white rounded-lg border border-slate-200 shrink-0">
                        <QRCodeSVG
                          value={isOfflineDirectSession ? offlineSignalCode || nearbyShareUrl : nearbyShareUrl}
                          size={54}
                        />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        <span>{isOfflineDirectSession ? 'Offline Code' : 'Room'}</span>
                        <span className="font-mono-tabular tracking-widest text-[var(--looply-accent-text)]">
                          {nearbySession.roomCode}
                        </span>
                        <button
                          type="button"
                          onClick={isOfflineDirectSession ? copyOfflineSignal : copyShare}
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#181e2c] text-slate-500 dark:text-slate-400"
                          title="Copy code"
                        >
                          {(isOfflineDirectSession ? copiedSignalCode : copiedCode) ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {isOfflineDirectSession ? (
                          nearbyStatus === 'p2p-open'
                            ? `Offline Direct P2P active with ${nearbyPeerName || 'Peer'} (No Internet)`
                            : nearbySession.role === 'host'
                            ? 'Step 1: Share Host Code · Step 2: Paste friend’s Reply Code below'
                            : 'Send your Reply Code (KL2) to host so direct chat opens'
                        ) : (
                          <>
                            {nearbyStatus === 'waiting' && 'Waiting for peer to enter code or scan QR...'}
                            {nearbyStatus === 'paired' && `Paired with ${nearbyPeerName || 'Peer'} · Synced channel`}
                            {nearbyStatus === 'p2p-open' && `Direct WebRTC P2P active with ${nearbyPeerName || 'Peer'}`}
                            {nearbyStatus === 'closed' && 'Session ended'}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await nearbySession.closeSession();
                      setNearbySession(null);
                      setNearbyStatus('idle');
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-rose-600 dark:text-rose-400 whitespace-nowrap shrink-0"
                  >
                    {t(lang, 'closeRoomBtn')}
                  </button>
                </div>

                {isOfflineDirectSession && nearbyStatus !== 'p2p-open' && offlineDirectSession && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#141924] border border-slate-200 dark:border-white/[0.08] space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {offlineDirectSession.role === 'host'
                          ? lang === 'bn'
                            ? 'আপনার Host কোড (বন্ধুকে দিন):'
                            : 'Your Host Code (share with friend):'
                          : lang === 'bn'
                          ? 'আপনার Reply কোড (হোস্টকে দিন):'
                          : 'Your Reply Code (send to host):'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyOfflineSignal()}
                        className="px-2.5 py-1 rounded-lg bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] text-[var(--looply-accent-fg)] text-[11px] font-semibold flex items-center gap-1"
                      >
                        {copiedSignalCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedSignalCode ? t(lang, 'copied') : 'Copy Code'}</span>
                      </button>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-100 dark:bg-[#0b0e15] font-mono-tabular text-[11px] text-slate-700 dark:text-slate-300 break-all max-h-16 overflow-y-auto select-all border border-slate-200/70 dark:border-white/[0.06]">
                      {offlineSignalCode}
                    </div>
                    {offlineDirectSession.role === 'host' && offlineDirectSession.acceptAnswerCode && (
                      <form onSubmit={handleAcceptHostAnswer} className="flex flex-col sm:flex-row gap-2 pt-1">
                        <input
                          type="text"
                          value={hostAnswerInput}
                          onChange={(e) => setHostAnswerInput(e.target.value)}
                          placeholder={
                            lang === 'bn'
                              ? 'বন্ধুর Reply কোড (KL2:...) এখানে পেস্ট করুন'
                              : 'Paste friend’s Reply Code (KL2:...) here'
                          }
                          className="flex-1 min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#0b0e15] border border-slate-200 dark:border-white/[0.08] text-xs font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                        />
                        <button
                          type="submit"
                          disabled={!hostAnswerInput.trim() || nearbyLoading}
                          className="min-h-[38px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                        >
                          {t(lang, 'connectOfflinePeerBtn')}
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>

              <div className="relative flex-1 flex flex-col overflow-hidden min-h-0 chat-wallpaper-surface">
                <div className="chat-wallpaper-layer" aria-hidden="true" />
                <div ref={nearbyScrollRef} className="relative z-[1] flex-1 overflow-y-auto p-6 pr-14 space-y-3 chat-list-scroll">
                  {nearbyMessages.length === 0 && (
                    <div className="h-full flex items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400">
                      {nearbyStatus === 'p2p-open' || nearbyStatus === 'paired'
                        ? 'Connected! Send text, photos, files, or voice notes.'
                        : isOfflineDirectSession
                        ? 'Complete the offline code handshake above to start chatting without internet.'
                        : 'Share the 6-digit code or QR above with your friend.'}
                    </div>
                  )}
                  {nearbyMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.sender === 'me' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[82%] sm:max-w-[75%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                          msg.sender === 'me'
                            ? 'bg-[var(--looply-bubble-bg)] text-[var(--looply-bubble-fg)] rounded-br-[5px]'
                            : 'bg-white dark:bg-[#161c28] text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-white/[0.08] rounded-bl-[5px]'
                        }`}
                      >
                        {renderMessageAttachment(msg)}
                        {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                        <div className="text-[11px] mt-1 font-mono-tabular opacity-75">
                          {msg.transport === 'webrtc' ? 'WebRTC P2P' : 'Nearby Direct'} ·{' '}
                          {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                    </div>
                  ))}
                  <div ref={messagesEndRef} />
                </div>

                {nearbyMessages.length > 0 && (
                  <div className="absolute bottom-3 right-3 z-20 flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={scrollNearbyToTop}
                      aria-label={t(lang, 'scrollToTopLabel')}
                      className="w-9 h-9 rounded-xl bg-white dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.1] text-slate-700 dark:text-slate-100 shadow-md flex items-center justify-center"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={scrollNearbyToBottom}
                      aria-label={t(lang, 'scrollToBottomLabel')}
                      className="w-9 h-9 rounded-xl bg-white dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.1] text-slate-700 dark:text-slate-100 shadow-md flex items-center justify-center"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {nearbyPendingAtt && (
                <div className="px-4 py-2 bg-slate-50 dark:bg-[#0f131c] border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3 text-xs">
                  <span className="truncate font-medium">
                    {nearbyPendingAtt.attachmentName} ({formatFileSize(nearbyPendingAtt.attachmentSize)})
                  </span>
                  <button
                    type="button"
                    onClick={() => setNearbyPendingAtt(null)}
                    className="text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {nearbyError && (
                <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/40 border-t border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                  {nearbyError}
                </div>
              )}

              <input
                ref={nearbyImgRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handlePickNearbyAttachment(f);
                }}
              />
              <input
                ref={nearbyFileRef}
                type="file"
                accept="*/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handlePickNearbyAttachment(f);
                }}
              />

              <div
                className={`border-t border-slate-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#0f131c]/95 shrink-0 chat-composer-container${
                  hasNetlifyBadge ? ' has-netlify-badge' : ''
                }`}
              >
                <div className="px-2.5 pt-2 pb-1.5 sm:px-4 sm:pt-3 sm:pb-2.5 space-y-2">
                  {recordingTarget === 'nearby' ? (
                    renderVoiceRecorderBar('nearby')
                  ) : (
                    <form onSubmit={handleSendNearby} className="space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={nearbyInput}
                          onChange={(e) => setNearbyInput(e.target.value)}
                          disabled={
                            nearbyStatus === 'closed' ||
                            (isOfflineDirectSession && nearbyStatus !== 'p2p-open')
                          }
                          placeholder={t(lang, 'typeMessage')}
                          className="flex-1 min-h-[44px] px-4 rounded-xl bg-slate-100/90 dark:bg-[#141924] border border-slate-200/80 dark:border-white/[0.08] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--looply-accent)]"
                        />
                        <motion.button
                          type="submit"
                          whileTap={{ scale: 0.92 }}
                          disabled={
                            (!nearbyInput.trim() && !nearbyPendingAtt) ||
                            nearbyStatus === 'closed' ||
                            (isOfflineDirectSession && nearbyStatus !== 'p2p-open')
                          }
                          className="min-h-[44px] px-4 sm:px-5 rounded-xl bg-[var(--looply-accent)] hover:bg-[var(--looply-accent-hover)] disabled:opacity-40 text-[var(--looply-accent-fg)] text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 shadow-sm"
                        >
                          <motion.span
                            key={nearbySendPulse}
                            initial={nearbySendPulse > 0 ? { x: -8, y: 8, scale: 0.7 } : false}
                            animate={{ x: 0, y: 0, scale: 1 }}
                            transition={{ duration: 0.16 }}
                            className="inline-flex items-center"
                          >
                            <Send className="w-4 h-4" />
                          </motion.span>
                          <span className="hidden sm:inline">{t(lang, 'send')}</span>
                        </motion.button>
                      </div>
                      <div
                        className={`flex items-center gap-1.5 justify-start overflow-x-auto no-scrollbar min-h-[40px] ${
                          hasNetlifyBadge ? 'pr-[186px] sm:pr-[206px]' : ''
                        }`}
                      >
                        <button
                          type="button"
                          disabled={nearbyStatus !== 'p2p-open' || nearbyPreparingAtt}
                          onClick={() => nearbyImgRef.current?.click()}
                          className="min-h-[36px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.06] text-[var(--looply-accent-text)] disabled:opacity-40 text-xs font-medium shrink-0"
                        >
                          <ImagePlus className="w-4 h-4" />
                          <span>{t(lang, 'photoBtn')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={nearbyStatus !== 'p2p-open' || nearbyPreparingAtt}
                          onClick={() => nearbyFileRef.current?.click()}
                          className="min-h-[36px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.06] text-emerald-600 dark:text-emerald-400 disabled:opacity-40 text-xs font-medium shrink-0"
                        >
                          <Paperclip className="w-4 h-4" />
                          <span>{t(lang, 'fileBtn')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={nearbyStatus !== 'p2p-open' || voiceBusy}
                          onClick={() => void handleStartVoiceRecord('nearby')}
                          className="min-h-[36px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#181e2c] border border-slate-200/70 dark:border-white/[0.06] text-rose-600 dark:text-rose-400 disabled:opacity-40 text-xs font-medium shrink-0"
                        >
                          <AudioLines className="w-4 h-4" />
                          <span>{t(lang, 'voiceBtn')}</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
