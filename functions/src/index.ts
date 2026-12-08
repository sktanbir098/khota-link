import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging, MulticastMessage } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions/v2';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';

const app = getApps().length > 0 ? getApps()[0] : initializeApp();

// CRITICAL: LoopLy uses the named Enterprise Firestore database below, not "(default)".
const FIRESTORE_DATABASE_ID = 'ai-studio-2cdc5e94-3259-4c61-9dd7-75f694782264';
const db = getFirestore(app, FIRESTORE_DATABASE_ID);
const messaging = getMessaging(app);

// Maximum offline queue TTL in FCM (28 days) for messages, 45 seconds for incoming call rings.
const MESSAGE_FCM_TTL_MS = 28 * 24 * 60 * 60 * 1000;
const MESSAGE_WEBPUSH_TTL_SEC = String(28 * 24 * 60 * 60);
const CALL_FCM_TTL_MS = 45 * 1000;

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/mismatched-credential',
]);

interface FcmTokenRecord {
  docId: string;
  uid: string;
  token: string;
  platform: string;
  enabled: boolean;
  mutedChatIds: string[];
}

function buildMessagePreview(msg: FirebaseFirestore.DocumentData): string {
  const rawText = typeof msg.text === 'string' ? msg.text.trim() : '';
  if (rawText.startsWith('CALL_LOG:')) {
    try {
      const payload = JSON.parse(rawText.slice('CALL_LOG:'.length)) as {
        mode?: string;
        outcome?: string;
      };
      const isVideo = payload.mode === 'video';
      if (payload.outcome === 'missed') {
        return isVideo ? 'Missed video call' : 'Missed voice call';
      }
      if (payload.outcome === 'declined') {
        return isVideo ? 'Declined video call' : 'Declined voice call';
      }
      return isVideo ? 'Video call' : 'Voice call';
    } catch {
      return 'Call update';
    }
  }

  const attType = typeof msg.attachmentType === 'string' ? msg.attachmentType : 'none';
  const attMime = typeof msg.attachmentMime === 'string' ? msg.attachmentMime.toLowerCase() : '';
  const attName = typeof msg.attachmentName === 'string' ? msg.attachmentName.trim() : '';

  if (attType === 'image') {
    return rawText ? `📷 ${rawText.slice(0, 150)}` : '📷 Photo';
  }
  if (attType === 'file') {
    if (attMime.startsWith('audio/') || /^voice/i.test(attName)) {
      return '🎤 Voice message';
    }
    if (attMime.startsWith('video/')) {
      return rawText ? `🎬 ${rawText.slice(0, 150)}` : '🎬 Video';
    }
    return attName ? `📎 ${attName.slice(0, 140)}` : '📎 Attachment';
  }

  return rawText.slice(0, 180) || 'New message';
}

function sanitizeHttpPhoto(url: unknown): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 1000) return '';
  return /^https:\/\//i.test(trimmed) ? trimmed : '';
}

function isNativeMobilePlatform(platform: string): boolean {
  const p = platform.toLowerCase();
  return p === 'android-native' || p === 'android-apk' || p === 'ios-native';
}

async function fetchActiveRecipientTokens(
  recipientUid: string,
  senderUid: string,
  chatId: string
): Promise<FcmTokenRecord[]> {
  // Respect recipient's block list so blocked senders never trigger notifications.
  try {
    const privSnap = await db.doc(`users/${recipientUid}/private/info`).get();
    if (privSnap.exists) {
      const blockedUids = privSnap.data()?.blockedUids;
      if (Array.isArray(blockedUids) && blockedUids.includes(senderUid)) {
        return [];
      }
    }
  } catch (err) {
    logger.warn('Failed reading recipient block list', { recipientUid, err });
  }

  const snap = await db
    .collection(`users/${recipientUid}/fcm_tokens`)
    .where('enabled', '==', true)
    .limit(20)
    .get();

  const records: FcmTokenRecord[] = [];
  for (const docSnap of snap.docs) {
    const data = docSnap.data();
    const token = typeof data.token === 'string' ? data.token.trim() : '';
    if (token.length < 20) continue;
    const muted = Array.isArray(data.mutedChatIds) ? data.mutedChatIds : [];
    if (chatId && muted.includes(chatId)) continue;
    records.push({
      docId: docSnap.id,
      uid: recipientUid,
      token,
      platform: typeof data.platform === 'string' ? data.platform : 'web-browser',
      enabled: true,
      mutedChatIds: muted,
    });
  }
  return records;
}

async function cleanupInvalidTokens(
  records: FcmTokenRecord[],
  responses: Array<{ success: boolean; error?: { code?: string; message?: string } }>
): Promise<void> {
  const staleDeletes: Promise<FirebaseFirestore.WriteResult>[] = [];
  responses.forEach((resp, idx) => {
    if (resp.success) return;
    const code = resp.error?.code || '';
    const rec = records[idx];
    if (rec && INVALID_TOKEN_CODES.has(code)) {
      staleDeletes.push(db.doc(`users/${rec.uid}/fcm_tokens/${rec.docId}`).delete());
    }
  });
  if (staleDeletes.length > 0) {
    await Promise.allSettled(staleDeletes);
    logger.info(`Cleaned up ${staleDeletes.length} expired/invalid FCM tokens.`);
  }
}

async function sendToTokenBatch(params: {
  tokens: FcmTokenRecord[];
  nativeMode: boolean;
  title: string;
  body: string;
  icon: string;
  chatId: string;
  messageId: string;
  senderUid: string;
  senderName: string;
  isCall: boolean;
  callMode?: string;
}): Promise<number> {
  if (params.tokens.length === 0) return 0;

  const nowMs = Date.now();
  const clickUrl = params.chatId ? `/?chat=${encodeURIComponent(params.chatId)}` : '/';
  const dedupeKey = params.isCall ? `call:${params.messageId}` : `msg:${params.messageId}`;

  const dataPayload: Record<string, string> = {
    type: params.isCall ? 'incoming_call' : 'chat_message',
    dedupeKey,
    messageId: params.messageId,
    chatId: params.chatId,
    senderUid: params.senderUid,
    senderName: params.senderName,
    title: params.title,
    body: params.body,
    icon: params.icon,
    isCall: params.isCall ? '1' : '0',
    callMode: params.callMode || 'audio',
    timestamp: String(nowMs),
    clickUrl,
  };

  // Web/PWA receives data-only Web Push so src/sw.ts controls avatar icon, reply/mark-read actions,
  // badge counter, and deduplication without double OS notifications.
  // Native Android/iOS receives notification + high-priority android/apns blocks to wake killed apps.
  const message: MulticastMessage = params.nativeMode
    ? {
        tokens: params.tokens.map((t) => t.token),
        notification: {
          title: params.title,
          body: params.body,
          ...(params.icon ? { imageUrl: params.icon } : {}),
        },
        data: dataPayload,
        android: {
          priority: 'high',
          ttl: params.isCall ? CALL_FCM_TTL_MS : MESSAGE_FCM_TTL_MS,
          notification: {
            title: params.title,
            body: params.body,
            channelId: params.isCall ? 'looply_calls' : 'looply_messages',
            tag: params.isCall
              ? `looply-call-${params.chatId}`
              : `looply-msg-${params.messageId}`,
            sound: 'default',
            defaultVibrateTimings: true,
          },
        },
        apns: {
          headers: {
            'apns-priority': '10',
            'apns-push-type': 'alert',
            'apns-expiration': String(
              Math.floor(nowMs / 1000) + (params.isCall ? 45 : 28 * 24 * 60 * 60)
            ),
          },
          payload: {
            aps: {
              alert: {
                title: params.title,
                body: params.body,
              },
              sound: 'default',
              badge: 1,
            },
          },
        },
      }
    : {
        tokens: params.tokens.map((t) => t.token),
        data: dataPayload,
        webpush: {
          headers: {
            TTL: params.isCall ? '45' : MESSAGE_WEBPUSH_TTL_SEC,
            Urgency: 'high',
          },
          fcmOptions: {
            link: clickUrl,
          },
        },
      };

  const batchResponse = await messaging.sendEachForMulticast(message);
  await cleanupInvalidTokens(params.tokens, batchResponse.responses);
  return batchResponse.successCount;
}

/**
 * Fires whenever a new chat message is persisted in Firestore.
 * Dispatches FCM notifications to all authorized, non-muted co-participants' registered devices
 * even if the sender closes their browser immediately or the recipient is offline/app-closed.
 * Note: Never stamps deliveredAt on message creation; deliveredAt is strictly set when the
 * recipient's actual device syncs the message from Firestore.
 */
export const onMessageCreatedNotify = onDocumentCreated(
  {
    document: 'chats/{chatId}/messages/{messageId}',
    database: FIRESTORE_DATABASE_ID,
    maxInstances: 10,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const msg = snap.data();
    const { chatId, messageId } = event.params;
    const senderId = typeof msg.senderId === 'string' ? msg.senderId : '';
    if (!senderId || !chatId || !messageId) return;

    const chatSnap = await db.doc(`chats/${chatId}`).get();
    if (!chatSnap.exists) return;
    const chat = chatSnap.data();
    if (!chat || chat.channel === 'nearby') return;

    const participantIds = Array.isArray(chat.participantIds)
      ? chat.participantIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];

    // Verify sender is an authorized participant of this chat before notifying anyone.
    if (!participantIds.includes(senderId)) {
      logger.warn('Blocked push dispatch for unauthorized sender', { chatId, senderId });
      return;
    }

    const recipientUids = participantIds.filter((uid) => uid !== senderId);
    if (recipientUids.length === 0) return;

    let senderName =
      (typeof msg.senderName === 'string' && msg.senderName.trim()) || 'LoopLy';
    let senderPhoto = '';

    try {
      const senderSnap = await db.doc(`users/${senderId}`).get();
      if (senderSnap.exists) {
        const senderData = senderSnap.data();
        if (typeof senderData?.displayName === 'string' && senderData.displayName.trim()) {
          senderName = senderData.displayName.trim().slice(0, 80);
        }
        senderPhoto = sanitizeHttpPhoto(senderData?.photoUrl);
      }
    } catch {
      // Fallback to senderName embedded on message document
    }

    const preview = buildMessagePreview(msg);

    const tokenGroups = await Promise.all(
      recipientUids.map((uid) => fetchActiveRecipientTokens(uid, senderId, chatId))
    );
    const allTokens = tokenGroups.flat();
    if (allTokens.length === 0) return;

    const webTokens = allTokens.filter((t) => !isNativeMobilePlatform(t.platform));
    const nativeTokens = allTokens.filter((t) => isNativeMobilePlatform(t.platform));

    const results = await Promise.allSettled([
      sendToTokenBatch({
        tokens: webTokens,
        nativeMode: false,
        title: senderName,
        body: preview,
        icon: senderPhoto,
        chatId,
        messageId,
        senderUid: senderId,
        senderName,
        isCall: false,
      }),
      sendToTokenBatch({
        tokens: nativeTokens,
        nativeMode: true,
        title: senderName,
        body: preview,
        icon: senderPhoto,
        chatId,
        messageId,
        senderUid: senderId,
        senderName,
        isCall: false,
      }),
    ]);

    logger.info('FCM message notification dispatch finished', {
      chatId,
      messageId,
      webSent: results[0].status === 'fulfilled' ? results[0].value : 0,
      nativeSent: results[1].status === 'fulfilled' ? results[1].value : 0,
    });
  }
);

/**
 * Fires whenever a new 1-on-1 audio/video call session starts ringing in Firestore.
 */
export const onCallCreatedNotify = onDocumentCreated(
  {
    document: 'calls/{callId}',
    database: FIRESTORE_DATABASE_ID,
    maxInstances: 10,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const call = snap.data();
    const { callId } = event.params;
    if (call.status !== 'ringing') return;

    const callerUid = typeof call.callerUid === 'string' ? call.callerUid : '';
    const calleeUid = typeof call.calleeUid === 'string' ? call.calleeUid : '';
    const chatId = typeof call.chatId === 'string' ? call.chatId : '';
    const mode = call.mode === 'video' ? 'video' : 'audio';

    if (!callerUid || !calleeUid || !chatId || callerUid === calleeUid) return;

    const chatSnap = await db.doc(`chats/${chatId}`).get();
    if (!chatSnap.exists) return;
    const participantIds = Array.isArray(chatSnap.data()?.participantIds)
      ? (chatSnap.data()?.participantIds as string[])
      : [];
    if (!participantIds.includes(callerUid) || !participantIds.includes(calleeUid)) return;

    const tokens = await fetchActiveRecipientTokens(calleeUid, callerUid, chatId);
    if (tokens.length === 0) return;

    const callerName =
      (typeof call.callerName === 'string' && call.callerName.trim()) || 'LoopLy';
    const callerPhoto = sanitizeHttpPhoto(call.callerPhoto);
    const title = mode === 'video' ? `Incoming video call` : `Incoming voice call`;
    const body = `${callerName} is calling you on LoopLy`;

    const webTokens = tokens.filter((t) => !isNativeMobilePlatform(t.platform));
    const nativeTokens = tokens.filter((t) => isNativeMobilePlatform(t.platform));

    await Promise.allSettled([
      sendToTokenBatch({
        tokens: webTokens,
        nativeMode: false,
        title,
        body,
        icon: callerPhoto,
        chatId,
        messageId: callId,
        senderUid: callerUid,
        senderName: callerName,
        isCall: true,
        callMode: mode,
      }),
      sendToTokenBatch({
        tokens: nativeTokens,
        nativeMode: true,
        title,
        body,
        icon: callerPhoto,
        chatId,
        messageId: callId,
        senderUid: callerUid,
        senderName: callerName,
        isCall: true,
        callMode: mode,
      }),
    ]);
  }
);
