import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { AppLanguage, CallCandidate, CallMode, CallSession, CallStateStatus, LIMITS } from '../types/chat';
import { CallLogPayload, encodeCallLogText, formatCallLogSummaryText } from './callLog';
import {
  db,
  getApiBaseUrl,
  handleFirestoreError,
  logFirestoreError,
  OperationType,
  sanitizeStr,
} from './firebase';

export const CALL_RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:global.stun.twilio.com:3478' },
    { urls: 'stun:openrelay.metered.ca:80' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:80?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turns:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 8,
};

let dynamicIceServers: RTCIceServer[] | null = null;
let lastIceFetchAt = 0;

export async function warmRtcConfig(): Promise<void> {
  if (typeof window === 'undefined') return;
  if (dynamicIceServers && Date.now() - lastIceFetchAt < 5 * 60 * 1000) return;
  try {
    const apiBase = getApiBaseUrl();
    const resp = await fetch(`${apiBase}/api/rtc-config`);
    if (!resp.ok) return;
    const data = (await resp.json()) as { iceServers?: RTCIceServer[] };
    if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
      dynamicIceServers = data.iceServers;
      lastIceFetchAt = Date.now();
    }
  } catch {
    // Non-fatal; built-in STUN/TURN defaults remain active
  }
}

export function getCallRtcConfig(): RTCConfiguration {
  if (dynamicIceServers && dynamicIceServers.length > 0) {
    return {
      iceServers: dynamicIceServers,
      iceCandidatePoolSize: 8,
    };
  }
  return CALL_RTC_CONFIG;
}

export function generateCallId(): string {
  return doc(collection(db, 'calls')).id;
}

export async function createCallSession(params: {
  callId: string;
  chatId: string;
  callerUid: string;
  callerName: string;
  callerPhoto: string;
  calleeUid: string;
  calleeName: string;
  calleePhoto: string;
  mode: CallMode;
  offerSdp: string;
}): Promise<void> {
  const ref = doc(db, 'calls', params.callId);
  if (!params.offerSdp || params.offerSdp.length > LIMITS.CALL_SDP_MAX) {
    throw new Error('Call SDP offer exceeded size limit.');
  }
  try {
    await setDoc(ref, {
      id: params.callId,
      chatId: params.chatId,
      callerUid: params.callerUid,
      callerName: sanitizeStr(params.callerName, LIMITS.DISPLAY_NAME_MAX) || 'Caller',
      callerPhoto: sanitizeStr(params.callerPhoto || '', LIMITS.PHOTO_URL_MAX),
      calleeUid: params.calleeUid,
      calleeName: sanitizeStr(params.calleeName, LIMITS.DISPLAY_NAME_MAX) || 'Friend',
      calleePhoto: sanitizeStr(params.calleePhoto || '', LIMITS.PHOTO_URL_MAX),
      participantIds: [params.callerUid, params.calleeUid],
      mode: params.mode,
      status: 'ringing' as CallStateStatus,
      offerSdp: params.offerSdp,
      answerSdp: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `calls/${params.callId}`);
  }
}

export async function acceptCallSession(params: {
  callId: string;
  answerSdp: string;
  connectedAtMs?: number;
}): Promise<void> {
  const ref = doc(db, 'calls', params.callId);
  if (!params.answerSdp || params.answerSdp.length > LIMITS.CALL_SDP_MAX) {
    throw new Error('Call SDP answer exceeded size limit.');
  }
  const connectedAtMs = Math.max(0, Math.round(params.connectedAtMs ?? Date.now()));
  try {
    await updateDoc(ref, {
      answerSdp: params.answerSdp,
      status: 'connected' as CallStateStatus,
      connectedAtMs,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `calls/${params.callId}`);
  }
}

export async function updateCallStatus(params: {
  callId: string;
  status: Extract<CallStateStatus, 'declined' | 'ended' | 'missed'>;
  connectedAtMs?: number | null;
  endedAtMs?: number;
  durationSec?: number;
}): Promise<void> {
  const ref = doc(db, 'calls', params.callId);
  const endedAtMs = Math.max(0, Math.round(params.endedAtMs ?? Date.now()));
  const durationSec = Math.max(0, Math.min(86400, Math.round(params.durationSec ?? 0)));
  const payload: Record<string, unknown> = {
    status: params.status,
    endedAtMs,
    durationSec,
    updatedAt: serverTimestamp(),
  };
  if (typeof params.connectedAtMs === 'number' && params.connectedAtMs > 0) {
    payload.connectedAtMs = Math.round(params.connectedAtMs);
  }
  try {
    await updateDoc(ref, payload);
  } catch {
    // Call may already be in terminal state ('declined' | 'ended' | 'missed'); ignore cleanly
  }
}

export async function recordCallLogMessage(params: {
  chatId: string;
  callId: string;
  senderUid: string;
  senderName: string;
  payload: CallLogPayload;
  lang: AppLanguage;
}): Promise<void> {
  if (!params.chatId || !params.callId || !params.senderUid) return;
  const msgId = `call_${params.callId}`;
  const msgRef = doc(db, 'chats', params.chatId, 'messages', msgId);
  const chatRef = doc(db, 'chats', params.chatId);

  try {
    const existingSnap = await getDoc(msgRef);
    if (existingSnap.exists()) return;

    const encodedText = sanitizeStr(encodeCallLogText(params.payload), LIMITS.MESSAGE_TEXT_MAX);
    const previewText = sanitizeStr(
      formatCallLogSummaryText(params.payload, params.lang),
      LIMITS.LAST_MESSAGE_MAX
    );

    const batch = writeBatch(db);
    batch.set(msgRef, {
      chatId: params.chatId,
      senderId: params.senderUid,
      senderName: sanitizeStr(params.senderName, LIMITS.DISPLAY_NAME_MAX) || 'User',
      text: encodedText,
      attachmentType: 'none',
      attachmentName: '',
      attachmentMime: '',
      attachmentSize: 0,
      attachmentData: '',
      transport: 'internet',
      replyToText: '',
      createdAt: serverTimestamp(),
    });
    batch.update(chatRef, {
      lastMessageText: previewText,
      lastMessageSenderId: params.senderUid,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch {
    // Peer device may have created deterministic call_${callId} concurrently; ignore cleanly
  }
}

export async function sendCallCandidate(params: {
  callId: string;
  senderId: string;
  candidate: RTCIceCandidateInit;
}): Promise<void> {
  const raw = JSON.stringify(params.candidate);
  if (!raw || raw.length > LIMITS.CALL_CANDIDATE_MAX) return;
  const candRef = doc(collection(db, 'calls', params.callId, 'candidates'));
  try {
    await setDoc(candRef, {
      senderId: params.senderId,
      candidate: raw,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if call already closed while ICE trickle completes
  }
}

export function subscribeIncomingCalls(
  currentUid: string,
  onIncoming: (calls: CallSession[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'calls'),
    where('participantIds', 'array-contains', currentUid)
  );
  let initialResolved = false;
  const liveAddedIds = new Set<string>();

  return onSnapshot(
    q,
    (snapshot) => {
      const now = Date.now();
      if (initialResolved) {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            liveAddedIds.add(change.doc.id);
          }
        });
      } else {
        initialResolved = true;
      }

      const incoming = snapshot.docs
        .map((d) => d.data() as CallSession)
        .filter((c) => {
          if (c.calleeUid !== currentUid || c.status !== 'ringing') return false;
          // Any doc added live during this session is unconditionally fresh (avoids device clock skew!)
          if (liveAddedIds.has(c.id)) return true;
          const createdMs = c.createdAt?.toMillis?.();
          if (!createdMs) return true;
          return Math.abs(now - createdMs) < 180_000;
        })
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onIncoming(incoming);
    },
    (err) => {
      logFirestoreError(err, OperationType.LIST, 'calls');
    }
  );
}

export function subscribeCallHistory(
  currentUid: string,
  onHistory: (calls: CallSession[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'calls'),
    where('participantIds', 'array-contains', currentUid)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => d.data() as CallSession)
        .sort((a, b) => {
          const bMs = b.endedAtMs || b.updatedAt?.toMillis?.() || b.createdAt?.toMillis?.() || 0;
          const aMs = a.endedAtMs || a.updatedAt?.toMillis?.() || a.createdAt?.toMillis?.() || 0;
          return bMs - aMs;
        });
      onHistory(list);
    },
    (err) => {
      logFirestoreError(err, OperationType.LIST, 'calls');
    }
  );
}

export async function fetchCallSessionById(callId: string): Promise<CallSession | null> {
  if (!callId) return null;
  try {
    const snap = await getDoc(doc(db, 'calls', callId));
    return snap.exists() ? (snap.data() as CallSession) : null;
  } catch {
    return null;
  }
}

export function subscribeCallSession(
  callId: string,
  onSession: (session: CallSession | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'calls', callId),
    (snap) => {
      onSession(snap.exists() ? (snap.data() as CallSession) : null);
    },
    (err) => {
      logFirestoreError(err, OperationType.GET, `calls/${callId}`);
      onError?.(err);
    }
  );
}

export function subscribeCallCandidates(
  callId: string,
  currentUid: string,
  onCandidate: (candidate: RTCIceCandidateInit, candidateDocId: string) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const seen = new Set<string>();
  return onSnapshot(
    collection(db, 'calls', callId, 'candidates'),
    (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type !== 'added') return;
        const docId = change.doc.id;
        if (seen.has(docId)) return;
        seen.add(docId);
        const data = change.doc.data() as CallCandidate;
        if (!data || data.senderId === currentUid || !data.candidate) return;
        try {
          const parsed = JSON.parse(data.candidate) as RTCIceCandidateInit;
          onCandidate(parsed, docId);
        } catch {
          // Ignore malformed ICE candidate
        }
      });
    },
    (err) => {
      logFirestoreError(err, OperationType.LIST, `calls/${callId}/candidates`);
      onError?.(err);
    }
  );
}
