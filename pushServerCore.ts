import { createRequire } from 'module';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type WebPushType from 'web-push';

const require = createRequire(import.meta.url);
export const webpush = require('web-push') as typeof WebPushType;

export interface FirebaseProjectRuntimeConfig {
  apiKey: string;
  projectId: string;
  firestoreDatabaseId: string;
}

export interface WebPushSubscriptionRecord {
  endpoint: string;
  expirationTime: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  platform: string;
  appVersion?: string;
  remindedVersion?: string;
  updatedAt: number;
}

export interface NotifyPushRequestBody {
  chatId?: string;
  messageId?: string;
  recipientUids?: string[];
  senderName?: string;
  senderPhoto?: string;
  messagePreview?: string;
  isCall?: boolean;
  callMode?: 'audio' | 'video';
}

export interface NotifyDeliveryResult {
  ok: boolean;
  statusCode: number;
  error?: string;
  deliveredCount: number;
  webPushCount: number;
  fcmCount: number;
  wsCount: number;
  webPushConfigured: boolean;
  fcmConfigured: boolean;
  recipientTokensFound: number;
  warnings: string[];
}

interface ServiceAccountCreds {
  clientEmail: string;
  privateKey: string;
  projectId: string;
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

export function sanitizePushSingleLine(input: string, maxLen: number): string {
  return input
    .replace(/[\r\n\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function loadFirebaseProjectConfig(baseDir = process.cwd()): FirebaseProjectRuntimeConfig {
  let apiKey = (process.env.FIREBASE_WEB_API_KEY || process.env.VITE_FIREBASE_API_KEY || '').trim();
  let projectId = (process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || '').trim();
  let firestoreDatabaseId = (process.env.FIRESTORE_DATABASE_ID || '').trim();

  const candidatePaths = [
    path.resolve(baseDir, 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];

  for (const cfgPath of candidatePaths) {
    try {
      if (!fs.existsSync(cfgPath)) continue;
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        apiKey?: string;
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      if (!apiKey && typeof parsed.apiKey === 'string') apiKey = parsed.apiKey.trim();
      if (!projectId && typeof parsed.projectId === 'string') projectId = parsed.projectId.trim();
      if (!firestoreDatabaseId && typeof parsed.firestoreDatabaseId === 'string') {
        firestoreDatabaseId = parsed.firestoreDatabaseId.trim();
      }
      if (apiKey && projectId && firestoreDatabaseId) break;
    } catch {
      // Ignore config read error and try next path
    }
  }

  return {
    apiKey,
    projectId: projectId || 'khota-link-b3ac7',
    firestoreDatabaseId: firestoreDatabaseId || 'ai-studio-2cdc5e94-3259-4c61-9dd7-75f694782264',
  };
}

export async function verifyFirebaseBearerToken(
  idToken: string,
  baseDir = process.cwd()
): Promise<{ uid: string; email: string } | null> {
  const { apiKey } = loadFirebaseProjectConfig(baseDir);
  if (!apiKey || !idToken) return null;
  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!lookupRes.ok) return null;
    const lookupData = (await lookupRes.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const fbUser = lookupData?.users?.[0];
    if (!fbUser?.localId || fbUser.emailVerified === false) return null;
    return {
      uid: fbUser.localId,
      email: typeof fbUser.email === 'string' ? fbUser.email : '',
    };
  } catch {
    return null;
  }
}

export function getEnvVapidConfig(): {
  configured: boolean;
  publicKey: string;
  privateKey: string;
  subject: string;
} {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || 'mailto:alerts@looply.app').trim();
  return {
    configured: Boolean(publicKey && privateKey),
    publicKey,
    privateKey,
    subject,
  };
}

export function getEnvFcmWebVapidKey(): string {
  return (
    process.env.VITE_FIREBASE_VAPID_KEY ||
    process.env.FIREBASE_VAPID_KEY ||
    ''
  ).trim();
}

function loadServiceAccountCreds(projectIdFallback: string): ServiceAccountCreds | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as {
        client_email?: string;
        private_key?: string;
        project_id?: string;
      };
      const clientEmail = (parsed.client_email || '').trim();
      const privateKey = (parsed.private_key || '').replace(/\\n/g, '\n').trim();
      const projectId = (parsed.project_id || projectIdFallback).trim();
      if (clientEmail && privateKey.includes('PRIVATE KEY') && projectId) {
        return { clientEmail, privateKey, projectId };
      }
    } catch {
      // Ignore invalid JSON
    }
  }

  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  if (clientEmail && privateKey.includes('PRIVATE KEY') && projectIdFallback) {
    return { clientEmail, privateKey, projectId: projectIdFallback };
  }

  return null;
}

export function isFcmServerSenderConfigured(projectIdFallback = 'khota-link-b3ac7'): boolean {
  return Boolean(loadServiceAccountCreds(projectIdFallback));
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getGoogleServiceAccessToken(creds: ServiceAccountCreds): Promise<string | null> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.token;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: [
        'https://www.googleapis.com/auth/firebase.messaging',
        'https://www.googleapis.com/auth/datastore',
      ].join(' '),
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(creds.privateKey));
  const assertion = `${signingInput}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    return null;
  }
  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!tokenJson.access_token) return null;
  const expiresInSec = typeof tokenJson.expires_in === 'number' ? tokenJson.expires_in : 3500;
  cachedAccessToken = {
    token: tokenJson.access_token,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
  return cachedAccessToken.token;
}

interface FirestoreStringField {
  stringValue?: string;
  booleanValue?: boolean;
  arrayValue?: {
    values?: Array<{ stringValue?: string }>;
  };
}

interface FcmTokenDoc {
  docName: string;
  token: string;
  platform: string;
  enabled: boolean;
  mutedChatIds: string[];
}

async function fetchUserFcmTokensWithServiceAuth(params: {
  projectId: string;
  databaseId: string;
  uid: string;
  accessToken: string;
}): Promise<{ tokens: FcmTokenDoc[]; blockedSenderUids: Set<string> }> {
  const baseDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    params.projectId
  )}/databases/${encodeURIComponent(params.databaseId)}/documents/users/${encodeURIComponent(params.uid)}`;

  const [tokensRes, privateRes] = await Promise.all([
    fetch(`${baseDocUrl}/fcm_tokens?pageSize=25`, {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    }).catch(() => null),
    fetch(`${baseDocUrl}/private/info`, {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    }).catch(() => null),
  ]);

  const blockedSenderUids = new Set<string>();
  if (privateRes && privateRes.ok) {
    const privJson = (await privateRes.json().catch(() => ({}))) as {
      fields?: { blockedUids?: FirestoreStringField };
    };
    for (const val of privJson.fields?.blockedUids?.arrayValue?.values || []) {
      if (val.stringValue) blockedSenderUids.add(val.stringValue);
    }
  }

  const tokens: FcmTokenDoc[] = [];
  if (tokensRes && tokensRes.ok) {
    const tokensJson = (await tokensRes.json().catch(() => ({}))) as {
      documents?: Array<{
        name?: string;
        fields?: Record<string, FirestoreStringField>;
      }>;
    };
    for (const docItem of tokensJson.documents || []) {
      const f = docItem.fields || {};
      const token = (f.token?.stringValue || '').trim();
      if (!token || token.length < 20) continue;
      const enabled = f.enabled?.booleanValue !== false;
      const platform = (f.platform?.stringValue || 'web-browser').trim();
      const mutedChatIds = (f.mutedChatIds?.arrayValue?.values || [])
        .map((v) => (v.stringValue || '').trim())
        .filter(Boolean);
      tokens.push({
        docName: docItem.name || '',
        token,
        platform,
        enabled,
        mutedChatIds,
      });
    }
  }

  return { tokens, blockedSenderUids };
}

export async function dispatchStatelessSparkPushNotifications(params: {
  callerUid: string;
  idToken: string;
  body: NotifyPushRequestBody;
  webPushConfig: { configured: boolean; publicKey: string; privateKey: string; subject: string };
  localSubsByUid?: Map<string, WebPushSubscriptionRecord[]>;
  localWsSend?: (targetUid: string, payload: Record<string, unknown>) => number;
  baseDir?: string;
}): Promise<{
  result: NotifyDeliveryResult;
  updatedSubsByUid?: Map<string, WebPushSubscriptionRecord[]>;
  subsChanged: boolean;
}> {
  const warnings: string[] = [];
  const fbCfg = loadFirebaseProjectConfig(params.baseDir);
  const fcmCreds = loadServiceAccountCreds(fbCfg.projectId);
  const fcmConfigured = Boolean(fcmCreds);

  const chatId = typeof params.body.chatId === 'string' ? params.body.chatId.trim() : '';
  const messageId =
    typeof params.body.messageId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(params.body.messageId.trim())
      ? params.body.messageId.trim()
      : '';

  if (!chatId || !/^[a-zA-Z0-9_-]{1,128}$/.test(chatId)) {
    return {
      result: {
        ok: false,
        statusCode: 400,
        error: 'Invalid chatId.',
        deliveredCount: 0,
        webPushCount: 0,
        fcmCount: 0,
        wsCount: 0,
        webPushConfigured: params.webPushConfig.configured,
        fcmConfigured,
        recipientTokensFound: 0,
        warnings,
      },
      subsChanged: false,
    };
  }

  const requestedRecipients = Array.isArray(params.body.recipientUids)
    ? params.body.recipientUids.filter(
        (id): id is string =>
          typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && id !== params.callerUid
      )
    : [];

  if (requestedRecipients.length === 0) {
    return {
      result: {
        ok: true,
        statusCode: 200,
        deliveredCount: 0,
        webPushCount: 0,
        fcmCount: 0,
        wsCount: 0,
        webPushConfigured: params.webPushConfig.configured,
        fcmConfigured,
        recipientTokensFound: 0,
        warnings,
      },
      subsChanged: false,
    };
  }

  if (!fbCfg.projectId) {
    return {
      result: {
        ok: false,
        statusCode: 500,
        error: 'Firebase project config missing.',
        deliveredCount: 0,
        webPushCount: 0,
        fcmCount: 0,
        wsCount: 0,
        webPushConfigured: params.webPushConfig.configured,
        fcmConfigured,
        recipientTokensFound: 0,
        warnings,
      },
      subsChanged: false,
    };
  }

  if (params.webPushConfig.configured) {
    try {
      webpush.setVapidDetails(
        params.webPushConfig.subject,
        params.webPushConfig.publicKey,
        params.webPushConfig.privateKey
      );
    } catch (err) {
      warnings.push(`Web Push VAPID setup failed: ${(err as Error)?.message || 'unknown error'}`);
    }
  } else {
    warnings.push('Web Push VAPID env keys missing on server (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).');
  }

  const chatUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    fbCfg.projectId
  )}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId)}/documents/chats/${encodeURIComponent(chatId)}`;
  const tokensUrl = `${chatUrl}/push_tokens?pageSize=30`;

  let verifiedRecipients: string[] = [];
  const firestoreSubsByUid = new Map<string, WebPushSubscriptionRecord[]>();

  try {
    const [chatDocRes, tokensDocRes] = await Promise.all([
      fetch(chatUrl, { headers: { Authorization: `Bearer ${params.idToken}` } }),
      params.webPushConfig.configured
        ? fetch(tokensUrl, { headers: { Authorization: `Bearer ${params.idToken}` } }).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!chatDocRes.ok) {
      return {
        result: {
          ok: false,
          statusCode: 403,
          error: 'Not authorized for this chat.',
          deliveredCount: 0,
          webPushCount: 0,
          fcmCount: 0,
          wsCount: 0,
          webPushConfigured: params.webPushConfig.configured,
          fcmConfigured,
          recipientTokensFound: 0,
          warnings,
        },
        subsChanged: false,
      };
    }

    const chatDocJson = (await chatDocRes.json()) as {
      fields?: {
        participantIds?: FirestoreStringField;
      };
    };
    const participantIds = (chatDocJson.fields?.participantIds?.arrayValue?.values || [])
      .map((v) => v.stringValue || '')
      .filter(Boolean);

    if (!participantIds.includes(params.callerUid)) {
      return {
        result: {
          ok: false,
          statusCode: 403,
          error: 'Not a participant in this chat.',
          deliveredCount: 0,
          webPushCount: 0,
          fcmCount: 0,
          wsCount: 0,
          webPushConfigured: params.webPushConfig.configured,
          fcmConfigured,
          recipientTokensFound: 0,
          warnings,
        },
        subsChanged: false,
      };
    }

    const participantSet = new Set(participantIds);
    verifiedRecipients = requestedRecipients.filter((uid) => participantSet.has(uid));

    if (tokensDocRes && !tokensDocRes.ok) {
      warnings.push(`Firestore push_tokens read HTTP ${tokensDocRes.status}`);
    }

    if (tokensDocRes && tokensDocRes.ok && verifiedRecipients.length > 0) {
      const targetSet = new Set(verifiedRecipients);
      const tokensJson = (await tokensDocRes.json().catch(() => ({}))) as {
        documents?: Array<{
          fields?: {
            uid?: { stringValue?: string };
            endpoint?: { stringValue?: string };
            p256dh?: { stringValue?: string };
            auth?: { stringValue?: string };
            platform?: { stringValue?: string };
          };
        }>;
      };
      for (const docItem of tokensJson.documents || []) {
        const f = docItem.fields;
        const tUid = f?.uid?.stringValue?.trim() || '';
        const endpoint = f?.endpoint?.stringValue?.trim() || '';
        const p256dh = f?.p256dh?.stringValue?.trim() || '';
        const authKey = f?.auth?.stringValue?.trim() || '';
        const platform = sanitizePushSingleLine(f?.platform?.stringValue || 'web', 40) || 'web';
        if (!tUid || !targetSet.has(tUid) || !endpoint.startsWith('https://') || !p256dh || !authKey) {
          continue;
        }
        const arr = firestoreSubsByUid.get(tUid) || [];
        arr.push({
          endpoint,
          expirationTime: null,
          keys: { p256dh, auth: authKey },
          platform,
          updatedAt: Date.now(),
        });
        firestoreSubsByUid.set(tUid, arr);
      }
    }
  } catch (err) {
    return {
      result: {
        ok: false,
        statusCode: 500,
        error: `Could not verify chat membership: ${(err as Error)?.message || 'unknown'}`,
        deliveredCount: 0,
        webPushCount: 0,
        fcmCount: 0,
        wsCount: 0,
        webPushConfigured: params.webPushConfig.configured,
        fcmConfigured,
        recipientTokensFound: 0,
        warnings,
      },
      subsChanged: false,
    };
  }

  if (verifiedRecipients.length === 0) {
    return {
      result: {
        ok: true,
        statusCode: 200,
        deliveredCount: 0,
        webPushCount: 0,
        fcmCount: 0,
        wsCount: 0,
        webPushConfigured: params.webPushConfig.configured,
        fcmConfigured,
        recipientTokensFound: 0,
        warnings,
      },
      subsChanged: false,
    };
  }

  const senderName =
    sanitizePushSingleLine(typeof params.body.senderName === 'string' ? params.body.senderName : '', 80) ||
    'LoopLy';
  const isCall = Boolean(params.body.isCall);
  const callMode = params.body.callMode === 'video' ? 'video' : 'audio';
  const rawPreview =
    typeof params.body.messagePreview === 'string' ? params.body.messagePreview.trim().slice(0, 220) : '';
  const cleanBody = isCall
    ? callMode === 'video'
      ? 'Incoming video call — Tap to answer'
      : 'Incoming voice call — Tap to answer'
    : rawPreview || 'New message received';
  const safeIcon =
    typeof params.body.senderPhoto === 'string' &&
    /^https:\/\//i.test(params.body.senderPhoto.trim()) &&
    params.body.senderPhoto.trim().length <= 500
      ? params.body.senderPhoto.trim()
      : '/pwa-192x192.png';
  const dedupeKey = messageId ? `${isCall ? 'call' : 'msg'}:${messageId}` : '';

  const pushPayload = {
    title: senderName,
    body: cleanBody,
    chatId,
    messageId,
    dedupeKey,
    senderUid: params.callerUid,
    senderName,
    icon: safeIcon,
    isCall,
    callMode,
    timestamp: Date.now(),
  };
  const pushPayloadJson = JSON.stringify(pushPayload);

  let webPushCount = 0;
  let fcmCount = 0;
  let wsCount = 0;
  let recipientTokensFound = 0;
  let subsChanged = false;
  const updatedSubsByUid = params.localSubsByUid ? new Map(params.localSubsByUid) : undefined;

  let serviceAccessToken: string | null = null;
  if (fcmCreds) {
    serviceAccessToken = await getGoogleServiceAccessToken(fcmCreds).catch(() => null);
    if (!serviceAccessToken) {
      warnings.push('Could not exchange Firebase Service Account JWT for FCM HTTP v1 token.');
    }
  }

  for (const targetUid of verifiedRecipients) {
    // 1. Live WebSocket push (optional stateful Node server)
    if (params.localWsSend) {
      wsCount += params.localWsSend(targetUid, pushPayload);
    }

    // 2. W3C Web Push (Spark FREE plan — works without Blaze/Cloud Functions!)
    if (params.webPushConfig.configured) {
      const memSubs = updatedSubsByUid?.get(targetUid) || [];
      const dbSubs = firestoreSubsByUid.get(targetUid) || [];
      const byEndpoint = new Map<string, WebPushSubscriptionRecord>();
      for (const s of memSubs) byEndpoint.set(s.endpoint, s);
      for (const s of dbSubs) {
        if (!byEndpoint.has(s.endpoint)) {
          byEndpoint.set(s.endpoint, s);
          subsChanged = true;
        }
      }
      const subs = Array.from(byEndpoint.values()).slice(0, 12);
      recipientTokensFound += subs.length;

      if (subs.length > 0) {
        const remaining: WebPushSubscriptionRecord[] = [];
        await Promise.all(
          subs.map(async (sub) => {
            try {
              await webpush.sendNotification(
                {
                  endpoint: sub.endpoint,
                  expirationTime: sub.expirationTime,
                  keys: sub.keys,
                },
                pushPayloadJson,
                { TTL: 86400, urgency: 'high' }
              );
              webPushCount += 1;
              remaining.push(sub);
            } catch (err) {
              const statusCode = (err as { statusCode?: number })?.statusCode;
              warnings.push(`WebPush status=${statusCode ?? 'err'}: ${(err as Error)?.message || 'failed'}`);
              if (
                statusCode === 400 ||
                statusCode === 401 ||
                statusCode === 403 ||
                statusCode === 404 ||
                statusCode === 410
              ) {
                subsChanged = true;
              } else {
                remaining.push(sub);
              }
            }
          })
        );
        if (updatedSubsByUid && (remaining.length !== memSubs.length || dbSubs.length > 0)) {
          if (remaining.length > 0) {
            updatedSubsByUid.set(targetUid, remaining);
          } else {
            updatedSubsByUid.delete(targetUid);
          }
          subsChanged = true;
        }
      }
    }

    // 3. Direct Spark-Free FCM HTTP v1 delivery to /users/{uid}/fcm_tokens (Android APK + FCM Web tokens)
    if (fcmCreds && serviceAccessToken) {
      try {
        const { tokens, blockedSenderUids } = await fetchUserFcmTokensWithServiceAuth({
          projectId: fbCfg.projectId,
          databaseId: fbCfg.firestoreDatabaseId,
          uid: targetUid,
          accessToken: serviceAccessToken,
        });
        if (blockedSenderUids.has(params.callerUid)) {
          continue;
        }
        const eligibleTokens = tokens.filter(
          (t) => t.enabled && !t.mutedChatIds.includes(chatId)
        );
        recipientTokensFound += eligibleTokens.length;

        const fcmEndpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
          fcmCreds.projectId
        )}/messages:send`;

        await Promise.all(
          eligibleTokens.map(async (tokenDoc) => {
            const isAndroidNative = tokenDoc.platform === 'android-apk';
            const fcmBody = {
              message: {
                token: tokenDoc.token,
                data: {
                  title: senderName,
                  body: cleanBody,
                  chatId,
                  messageId,
                  dedupeKey,
                  senderUid: params.callerUid,
                  senderName,
                  icon: safeIcon,
                  isCall: isCall ? '1' : '0',
                  callMode,
                  timestamp: String(pushPayload.timestamp),
                  clickUrl: `/?chat=${encodeURIComponent(chatId)}`,
                },
                android: {
                  priority: 'HIGH',
                  ttl: '604800s',
                  ...(isAndroidNative
                    ? {
                        notification: {
                          title: senderName,
                          body: cleanBody,
                          channel_id: isCall ? 'looply_calls' : 'looply_messages',
                          sound: 'default',
                          click_action: 'OPEN_CHAT',
                        },
                      }
                    : {}),
                },
                webpush: {
                  headers: {
                    Urgency: 'high',
                    TTL: '86400',
                  },
                  fcm_options: {
                    link: `/?chat=${encodeURIComponent(chatId)}`,
                  },
                },
              },
            };

            const fcmRes = await fetch(fcmEndpoint, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${serviceAccessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(fcmBody),
            });

            if (fcmRes.ok) {
              fcmCount += 1;
            } else {
              const errJson = (await fcmRes.json().catch(() => ({}))) as {
                error?: {
                  status?: string;
                  message?: string;
                  details?: Array<{ errorCode?: string }>;
                };
              };
              const fcmCode =
                errJson.error?.details?.find((d) => d.errorCode)?.errorCode ||
                errJson.error?.status ||
                String(fcmRes.status);
              warnings.push(`FCM v1 error (${fcmCode}): ${errJson.error?.message || 'failed'}`);
              if (
                (fcmCode === 'UNREGISTERED' || fcmCode === 'INVALID_ARGUMENT' || fcmRes.status === 404) &&
                tokenDoc.docName
              ) {
                await fetch(`https://firestore.googleapis.com/v1/${tokenDoc.docName}`, {
                  method: 'DELETE',
                  headers: { Authorization: `Bearer ${serviceAccessToken}` },
                }).catch(() => {});
              }
            }
          })
        );
      } catch (err) {
        warnings.push(`FCM v1 dispatch warning: ${(err as Error)?.message || 'failed'}`);
      }
    }
  }

  return {
    result: {
      ok: true,
      statusCode: 200,
      deliveredCount: webPushCount + fcmCount + wsCount,
      webPushCount,
      fcmCount,
      wsCount,
      webPushConfigured: params.webPushConfig.configured,
      fcmConfigured,
      recipientTokensFound,
      warnings,
    },
    updatedSubsByUid,
    subsChanged,
  };
}
