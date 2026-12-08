import { createRequire } from 'module';
import type WebPushType from 'web-push';
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { WebSocket, WebSocketServer } from 'ws';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { computeAppVersionHash } from './versionHash';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof WebPushType;

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);

const ROLE_INSTRUCTIONS: Record<string, string> = {
  assistant:
    'You are LoopLy Gemini AI — a super-fast, warm, and crisp bilingual companion fluent in English, Bangla (বাংলা), and Banglish. Reply directly, clearly, and concisely without unnecessary filler.',
  translator:
    'You are LoopLy Translator & Reply Helper. Translate or polish messages naturally between English, Bangla (বাংলা), and Banglish immediately with natural, ready-to-send phrasing.',
  tutor:
    'You are LoopLy Study & Tech Tutor. Explain concepts clearly and quickly step-by-step with practical examples in English, Bangla, or Banglish matching the user’s language.',
};

function getAiClient(): GoogleGenAI | null {
  const rawKey = process.env.GEMINI_API_KEY;
  const apiKey =
    typeof rawKey === 'string' ? rawKey.trim().replace(/^["']|["']$/g, '') : '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const fallbackStatus =
    typeof (err as { status?: number })?.status === 'number'
      ? (err as { status: number }).status
      : 500;
  const status = fallbackStatus >= 400 && fallbackStatus < 600 ? fallbackStatus : 500;
  const rawMessage = err instanceof Error ? err.message : 'Gemini request failed.';

  let parsedMsg = rawMessage;
  let reason = '';

  const checkJson = (text: string) => {
    try {
      const obj = JSON.parse(text) as {
        error?: {
          message?: string;
          status?: string;
          details?: Array<{ reason?: string }>;
        };
      };
      if (obj?.error?.message) {
        if (obj.error.message.trim().startsWith('{')) {
          checkJson(obj.error.message);
        } else {
          parsedMsg = obj.error.message;
        }
      }
      const foundReason = obj?.error?.details?.find((d) => d?.reason)?.reason;
      if (foundReason) reason = foundReason;
      if (!reason && obj?.error?.status) reason = obj.error.status;
    } catch {
      // Not JSON
    }
  };

  if (rawMessage.trim().startsWith('{')) {
    checkJson(rawMessage);
  }

  if (
    reason === 'API_KEY_INVALID' ||
    reason === 'PERMISSION_DENIED' ||
    parsedMsg.toLowerCase().includes('api key not valid') ||
    status === 403
  ) {
    return {
      status,
      message:
        'Gemini API key is missing or invalid. Please check or select a valid GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  if (status === 429 || reason === 'RESOURCE_EXHAUSTED') {
    return {
      status: 429,
      message:
        'Gemini rate limit reached. Please wait a moment and try again, or switch to a paid key in Settings > Secrets.',
    };
  }

  return { status, message: parsedMsg || 'Gemini request failed.' };
}

function parseGeminiPayload(body: unknown): {
  trimmedMessage: string;
  model: string;
  systemInstruction: string;
  formattedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
} {
  const { message, history, rolePreset, modelChoice } = (body || {}) as {
    message?: string;
    history?: Array<{ role: 'user' | 'model'; text: string }>;
    rolePreset?: string;
    modelChoice?: string;
  };

  const trimmedMessage = typeof message === 'string' ? message.trim().slice(0, 4000) : '';
  const model =
    typeof modelChoice === 'string' && ALLOWED_MODELS.has(modelChoice)
      ? modelChoice
      : 'gemini-3.1-flash-lite';

  const systemInstruction =
    ROLE_INSTRUCTIONS[typeof rolePreset === 'string' ? rolePreset : 'assistant'] ||
    ROLE_INSTRUCTIONS.assistant;

  const rawHistory = Array.isArray(history)
    ? history
        .filter(
          (turn) =>
            turn &&
            (turn.role === 'user' || turn.role === 'model') &&
            typeof turn.text === 'string' &&
            turn.text.trim().length > 0
        )
        .slice(-24)
    : [];

  const formattedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const turn of rawHistory) {
    if (formattedHistory.length === 0 && turn.role !== 'user') continue;
    const prev = formattedHistory[formattedHistory.length - 1];
    if (prev && prev.role === turn.role) {
      prev.parts.push({ text: turn.text.trim() });
    } else {
      formattedHistory.push({ role: turn.role, parts: [{ text: turn.text.trim() }] });
    }
  }

  return { trimmedMessage, model, systemInstruction, formattedHistory };
}

function buildFastConfig(model: string, systemInstruction: string) {
  return {
    systemInstruction,
    thinkingConfig: {
      thinkingLevel:
        model === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
    },
  };
}

function readCliArg(flag: string): string | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === flag && args[i + 1]) {
      return args[i + 1];
    }
    if (arg.startsWith(`${flag}=`)) {
      return arg.slice(flag.length + 1);
    }
  }
  return undefined;
}

function resolveServerPort(isProd: boolean): number {
  const cliPort = Number(readCliArg('--port'));
  if (Number.isInteger(cliPort) && cliPort > 0) {
    return cliPort;
  }

  const defaultPort = Number(process.env.DEFAULT_APP_PORT) || 3000;
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);

  if (envPort > 0 && envPort === nginxPort) {
    return defaultPort;
  }

  if (envPort > 0 && (isProd || !process.env.NGINX_PORT)) {
    return envPort;
  }

  return defaultPort;
}

type RateBucket = { timestamps: number[] };
const rateLimitStore = new Map<string, RateBucket>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const bucket = rateLimitStore.get(key) || { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateLimitStore.set(key, bucket);
    return { allowed: false, retryAfterSec };
  }
  bucket.timestamps.push(now);
  rateLimitStore.set(key, bucket);
  if (rateLimitStore.size > 2000) {
    for (const [k, v] of rateLimitStore.entries()) {
      if (v.timestamps.length === 0 || (v.timestamps[v.timestamps.length - 1] ?? 0) <= cutoff) {
        rateLimitStore.delete(k);
      }
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

function sanitizeSingleLine(input: string, maxLen: number): string {
  return input.replace(/[\r\n\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeHttpUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return 'https://looply.app';
    }
    if (parsed.username || parsed.password) {
      return 'https://looply.app';
    }
    return parsed.toString().slice(0, 400);
  } catch {
    return 'https://looply.app';
  }
}

function getClientIp(req: express.Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  const raw = Array.isArray(cfIp) ? cfIp[0] : cfIp;
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim().slice(0, 64);
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers (iframe-compatible for AI Studio preview, COOP allows Google Auth popup)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(), payment=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self' https: data: blob:; script-src 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com https://www.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' https: wss:; media-src 'self' blob: data: https:; frame-src 'self' https://accounts.google.com https://*.firebaseapp.com https://*.web.app; object-src 'none'; base-uri 'self';"
    );
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  const getFirebaseAppletConfig = (): {
    apiKey: string;
    projectId: string;
    firestoreDatabaseId: string;
  } => {
    let apiKey = process.env.FIREBASE_WEB_API_KEY || '';
    let projectId = '';
    let firestoreDatabaseId = '(default)';
    try {
      const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        apiKey?: string;
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      if (!apiKey && typeof parsed.apiKey === 'string') apiKey = parsed.apiKey;
      if (typeof parsed.projectId === 'string') projectId = parsed.projectId;
      if (typeof parsed.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()) {
        firestoreDatabaseId = parsed.firestoreDatabaseId.trim();
      }
    } catch {
      // Ignore config read error
    }
    return { apiKey, projectId, firestoreDatabaseId };
  };

  const getFirebaseApiKey = (): string => getFirebaseAppletConfig().apiKey;

  const verifyFirebaseIdToken = async (
    idToken: string
  ): Promise<{ uid: string; email: string } | null> => {
    const fbApiKey = getFirebaseApiKey();
    if (!fbApiKey || !idToken) return null;
    try {
      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbApiKey)}`,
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
  };

  // --- WhatsApp-Style Real-Time Web Push (VAPID) + /ws/push Delivery ---
  const VAPID_KEYS_FILE = path.resolve(__dirname, '.vapid-keys.json');
  const PUSH_SUBS_FILE = path.resolve(__dirname, '.push-subscriptions.json');
  const APP_RELEASE_FILE = path.resolve(__dirname, '.app-release.json');

  interface StoredPushSubscription {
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

  interface AppReleaseState {
    version: string;
    previousVersion?: string;
    releaseNote: string;
    updatedAt: number;
  }

  const OWNER_ADMIN_EMAILS = new Set(
    (process.env.ADMIN_EMAILS || 'skt386431@gmail.com')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  const isOwnerAdmin = (email: string): boolean =>
    Boolean(email && OWNER_ADMIN_EMAILS.has(email.trim().toLowerCase()));

  const loadOrCreateVapidKeys = (): { publicKey: string; privateKey: string; subject: string } => {
    const subject = (process.env.VAPID_SUBJECT || 'mailto:alerts@looply.app').trim();
    const envPub = process.env.VAPID_PUBLIC_KEY?.trim() || '';
    const envPriv = process.env.VAPID_PRIVATE_KEY?.trim() || '';
    if (envPub && envPriv) {
      return { publicKey: envPub, privateKey: envPriv, subject };
    }
    try {
      if (fs.existsSync(VAPID_KEYS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(VAPID_KEYS_FILE, 'utf8')) as {
          publicKey?: string;
          privateKey?: string;
        };
        if (parsed.publicKey && parsed.privateKey) {
          return { publicKey: parsed.publicKey, privateKey: parsed.privateKey, subject };
        }
      }
    } catch {
      // Regenerate below if unreadable
    }
    const generated = webpush.generateVAPIDKeys();
    try {
      fs.writeFileSync(
        VAPID_KEYS_FILE,
        JSON.stringify({ publicKey: generated.publicKey, privateKey: generated.privateKey }, null, 2),
        { mode: 0o600 }
      );
    } catch {
      // Non-fatal if read-only disk
    }
    return { publicKey: generated.publicKey, privateKey: generated.privateKey, subject };
  };

  const vapidConfig = loadOrCreateVapidKeys();
  let webPushReady = false;
  try {
    webpush.setVapidDetails(vapidConfig.subject, vapidConfig.publicKey, vapidConfig.privateKey);
    webPushReady = true;
  } catch (err) {
    console.warn('Web Push VAPID setup skipped:', err);
  }

  const pushSubsByUid = new Map<string, StoredPushSubscription[]>();
  try {
    if (fs.existsSync(PUSH_SUBS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(PUSH_SUBS_FILE, 'utf8')) as Record<
        string,
        StoredPushSubscription[]
      >;
      if (raw && typeof raw === 'object') {
        for (const [uid, list] of Object.entries(raw)) {
          if (Array.isArray(list) && list.length > 0) {
            pushSubsByUid.set(uid, list.slice(0, 12));
          }
        }
      }
    }
  } catch {
    // Ignore corrupted cache on boot
  }

  const persistPushSubscriptions = () => {
    try {
      const obj: Record<string, StoredPushSubscription[]> = {};
      for (const [uid, list] of pushSubsByUid.entries()) {
        if (list.length > 0) obj[uid] = list;
      }
      fs.writeFileSync(PUSH_SUBS_FILE, JSON.stringify(obj), { mode: 0o600 });
    } catch {
      // Ignore disk write failure
    }
  };

  const pushSocketsByUid = new Map<string, Set<WebSocket>>();
  const pushSocketVersionByWs = new WeakMap<WebSocket, string>();

  let cachedHashValue = '';
  let cachedHashAt = 0;
  const getLiveServerAppVersion = (): string => {
    const now = Date.now();
    if (cachedHashValue && now - cachedHashAt < 4000) {
      return cachedHashValue;
    }
    try {
      cachedHashValue = computeAppVersionHash(__dirname);
      cachedHashAt = now;
    } catch {
      cachedHashValue = cachedHashValue || '1.0.0';
    }
    return cachedHashValue;
  };

  let releaseState: AppReleaseState = (() => {
    const initialVer = getLiveServerAppVersion();
    try {
      if (fs.existsSync(APP_RELEASE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(APP_RELEASE_FILE, 'utf8')) as Partial<AppReleaseState>;
        if (typeof parsed.version === 'string' && parsed.version.trim()) {
          return {
            version: parsed.version.trim(),
            previousVersion: typeof parsed.previousVersion === 'string' ? parsed.previousVersion : undefined,
            releaseNote: typeof parsed.releaseNote === 'string' ? parsed.releaseNote : '',
            updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
          };
        }
      }
    } catch {
      // Fall back to fresh state
    }
    return {
      version: initialVer,
      releaseNote: '',
      updatedAt: Date.now(),
    };
  })();

  const persistReleaseState = () => {
    try {
      fs.writeFileSync(APP_RELEASE_FILE, JSON.stringify(releaseState, null, 2), { mode: 0o600 });
    } catch {
      // Ignore read-only disk error
    }
  };

  let reminderDispatchInFlight = false;
  const sendUpdateRemindersToOldDevices = async (opts: {
    targetVersion: string;
    releaseNote?: string;
    forceResend?: boolean;
  }): Promise<{
    remindedPushCount: number;
    notifiedWsCount: number;
    oldDeviceCount: number;
    totalDeviceCount: number;
  }> => {
    const targetVersion = opts.targetVersion;
    const noteText = sanitizeSingleLine(opts.releaseNote ?? releaseState.releaseNote ?? '', 160);
    const updatedAt = releaseState.updatedAt || Date.now();

    let notifiedWsCount = 0;
    const wsFrame = JSON.stringify({
      type: 'app-update',
      version: targetVersion,
      releaseNote: noteText,
      updatedAt,
    });
    for (const socks of pushSocketsByUid.values()) {
      for (const ws of socks) {
        const clientVer = pushSocketVersionByWs.get(ws) || '';
        if (ws.readyState === WebSocket.OPEN && clientVer !== targetVersion) {
          try {
            ws.send(wsFrame);
            notifiedWsCount += 1;
          } catch {
            // Ignore closed socket
          }
        }
      }
    }

    let remindedPushCount = 0;
    let oldDeviceCount = 0;
    let totalDeviceCount = 0;

    if (reminderDispatchInFlight && !opts.forceResend) {
      for (const subs of pushSubsByUid.values()) {
        for (const sub of subs) {
          totalDeviceCount += 1;
          if ((sub.appVersion || '') !== targetVersion) oldDeviceCount += 1;
        }
      }
      return { remindedPushCount, notifiedWsCount, oldDeviceCount, totalDeviceCount };
    }

    reminderDispatchInFlight = true;
    try {
      const bodyText = noteText
        ? `${noteText} — Tap to update now.`
        : 'A new version of LoopLy is ready. Tap to update right inside the app!';
      const payloadJson = JSON.stringify({
        title: 'LoopLy Update Available',
        body: bodyText,
        chatId: '',
        senderName: 'LoopLy',
        icon: '/pwa-192x192.png',
        isAppUpdate: true,
        targetVersion,
        releaseNote: noteText,
        timestamp: Date.now(),
      });

      let subsChanged = false;
      for (const [uid, subs] of Array.from(pushSubsByUid.entries())) {
        const remaining: StoredPushSubscription[] = [];
        await Promise.all(
          subs.map(async (sub) => {
            totalDeviceCount += 1;
            const isOld = (sub.appVersion || '') !== targetVersion;
            if (!isOld) {
              remaining.push(sub);
              return;
            }
            oldDeviceCount += 1;
            const alreadyReminded = sub.remindedVersion === targetVersion;
            if (!webPushReady || (alreadyReminded && !opts.forceResend)) {
              remaining.push(sub);
              return;
            }
            try {
              await webpush.sendNotification(
                {
                  endpoint: sub.endpoint,
                  expirationTime: sub.expirationTime,
                  keys: sub.keys,
                },
                payloadJson,
                { TTL: 86400, urgency: 'high' }
              );
              remindedPushCount += 1;
              remaining.push({ ...sub, remindedVersion: targetVersion });
              subsChanged = true;
            } catch (err) {
              const statusCode = (err as { statusCode?: number })?.statusCode;
              console.warn('webpush update reminder failed:', statusCode, (err as Error)?.message);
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
        if (remaining.length !== subs.length) {
          subsChanged = true;
        }
        if (remaining.length > 0) {
          pushSubsByUid.set(uid, remaining);
        } else {
          pushSubsByUid.delete(uid);
        }
      }

      if (subsChanged) {
        persistPushSubscriptions();
      }
    } finally {
      reminderDispatchInFlight = false;
    }

    return { remindedPushCount, notifiedWsCount, oldDeviceCount, totalDeviceCount };
  };

  const syncReleaseStateWithCurrentBuild = (autoNotifyIfChanged = true): AppReleaseState => {
    const currentVersion = getLiveServerAppVersion();
    if (currentVersion && currentVersion !== releaseState.version) {
      const prev = releaseState.version;
      releaseState = {
        version: currentVersion,
        previousVersion: prev,
        releaseNote: '',
        updatedAt: Date.now(),
      };
      persistReleaseState();
      if (autoNotifyIfChanged) {
        void sendUpdateRemindersToOldDevices({
          targetVersion: currentVersion,
          releaseNote: '',
          forceResend: false,
        });
      }
    }
    return releaseState;
  };

  app.use('/api/push', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      configured: webPushReady,
      publicKey: webPushReady ? vapidConfig.publicKey : '',
    });
  });

  app.get('/api/push/fcm-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const vapidKey = (
      process.env.VITE_FIREBASE_VAPID_KEY ||
      process.env.FIREBASE_VAPID_KEY ||
      ''
    ).trim();
    res.json({
      configured: vapidKey.length >= 40,
      vapidKey: vapidKey.length >= 40 ? vapidKey : '',
    });
  });

  app.post('/api/push/register', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ ok: false, error: 'Unauthorized push registration.' });
      return;
    }

    const ipLimit = checkRateLimit(`pushreg:${verified.uid}`, 40, 10 * 60 * 1000);
    if (!ipLimit.allowed) {
      res.status(429).json({ ok: false, error: 'Too many registration updates.' });
      return;
    }

    const body = (req.body || {}) as {
      subscription?: {
        endpoint?: string;
        expirationTime?: number | null;
        keys?: { p256dh?: string; auth?: string };
      };
      platform?: string;
      appVersion?: string;
    };

    const sub = body.subscription;
    const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
    const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
    const authKey = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';
    const cleanAppVersion = sanitizeSingleLine(
      typeof body.appVersion === 'string' ? body.appVersion : '',
      32
    );

    if (
      !endpoint ||
      endpoint.length > 800 ||
      !endpoint.startsWith('https://') ||
      !p256dh ||
      p256dh.length > 300 ||
      !authKey ||
      authKey.length > 200
    ) {
      res.status(400).json({ ok: false, error: 'Invalid push subscription payload.' });
      return;
    }

    const existing = pushSubsByUid.get(verified.uid) || [];
    const prevEntry = existing.find((item) => item.endpoint === endpoint);
    const entry: StoredPushSubscription = {
      endpoint,
      expirationTime: typeof sub?.expirationTime === 'number' ? sub.expirationTime : null,
      keys: { p256dh, auth: authKey },
      platform: sanitizeSingleLine(typeof body.platform === 'string' ? body.platform : 'web', 40) || 'web',
      ...(cleanAppVersion ? { appVersion: cleanAppVersion } : prevEntry?.appVersion ? { appVersion: prevEntry.appVersion } : {}),
      ...(prevEntry?.remindedVersion ? { remindedVersion: prevEntry.remindedVersion } : {}),
      updatedAt: Date.now(),
    };

    const filtered = existing.filter((item) => item.endpoint !== endpoint);
    filtered.unshift(entry);
    pushSubsByUid.set(verified.uid, filtered.slice(0, 12));
    persistPushSubscriptions();

    res.json({ ok: true, deviceCount: pushSubsByUid.get(verified.uid)?.length || 1 });
  });

  app.post('/api/push/unregister', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ ok: false, error: 'Unauthorized.' });
      return;
    }

    const body = (req.body || {}) as { endpoint?: string };
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    if (endpoint) {
      const existing = pushSubsByUid.get(verified.uid) || [];
      const next = existing.filter((item) => item.endpoint !== endpoint);
      if (next.length > 0) {
        pushSubsByUid.set(verified.uid, next);
      } else {
        pushSubsByUid.delete(verified.uid);
      }
    } else {
      pushSubsByUid.delete(verified.uid);
    }
    persistPushSubscriptions();
    res.json({ ok: true });
  });

  app.post('/api/push/notify', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ ok: false, error: 'Unauthorized.' });
      return;
    }

    const rate = checkRateLimit(`pushnotify:${verified.uid}`, 90, 60 * 1000);
    if (!rate.allowed) {
      res.status(429).json({ ok: false, error: 'Push rate limit reached.' });
      return;
    }

    const body = (req.body || {}) as {
      chatId?: string;
      messageId?: string;
      recipientUids?: string[];
      senderName?: string;
      senderPhoto?: string;
      messagePreview?: string;
      isCall?: boolean;
      callMode?: 'audio' | 'video';
    };

    const chatId = typeof body.chatId === 'string' ? body.chatId.trim() : '';
    const messageId =
      typeof body.messageId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(body.messageId.trim())
        ? body.messageId.trim()
        : '';
    if (!chatId || !/^[a-zA-Z0-9_-]{1,128}$/.test(chatId)) {
      res.status(400).json({ ok: false, error: 'Invalid chatId.' });
      return;
    }

    const requestedRecipients = Array.isArray(body.recipientUids)
      ? body.recipientUids.filter(
          (id): id is string =>
            typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && id !== verified.uid
        )
      : [];
    if (requestedRecipients.length === 0) {
      res.json({ ok: true, deliveredCount: 0, webPushCount: 0, wsCount: 0 });
      return;
    }

    // Verify caller & target recipients are actual participants of this Firestore chat
    const fbCfg = getFirebaseAppletConfig();
    if (!fbCfg.projectId) {
      res.status(500).json({ ok: false, error: 'Firebase project config missing.' });
      return;
    }

    let verifiedRecipients: string[] = [];
    const firestoreSubsByUid = new Map<string, StoredPushSubscription[]>();
    try {
      const chatUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        fbCfg.projectId
      )}/databases/${encodeURIComponent(fbCfg.firestoreDatabaseId)}/documents/chats/${encodeURIComponent(chatId)}`;
      const tokensUrl = `${chatUrl}/push_tokens?pageSize=30`;

      const [chatDocRes, tokensDocRes] = await Promise.all([
        fetch(chatUrl, { headers: { Authorization: `Bearer ${idToken}` } }),
        webPushReady
          ? fetch(tokensUrl, { headers: { Authorization: `Bearer ${idToken}` } }).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (!chatDocRes.ok) {
        res.status(403).json({ ok: false, error: 'Not authorized for this chat.' });
        return;
      }
      const chatDocJson = (await chatDocRes.json()) as {
        fields?: {
          participantIds?: {
            arrayValue?: {
              values?: Array<{ stringValue?: string }>;
            };
          };
        };
      };
      const participantIds = (chatDocJson.fields?.participantIds?.arrayValue?.values || [])
        .map((v) => v.stringValue || '')
        .filter(Boolean);
      if (!participantIds.includes(verified.uid)) {
        res.status(403).json({ ok: false, error: 'Not a participant in this chat.' });
        return;
      }
      const participantSet = new Set(participantIds);
      verifiedRecipients = requestedRecipients.filter((uid) => participantSet.has(uid));

      if (tokensDocRes && !tokensDocRes.ok) {
        console.warn('Firestore push_tokens read returned HTTP', tokensDocRes.status);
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
          const platform = sanitizeSingleLine(f?.platform?.stringValue || 'web', 40) || 'web';
          if (
            !tUid ||
            !targetSet.has(tUid) ||
            !endpoint.startsWith('https://') ||
            !p256dh ||
            !authKey
          ) {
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
    } catch {
      res.status(500).json({ ok: false, error: 'Could not verify chat membership.' });
      return;
    }

    if (verifiedRecipients.length === 0) {
      res.json({ ok: true, deliveredCount: 0, webPushCount: 0, wsCount: 0 });
      return;
    }

    const senderName =
      sanitizeSingleLine(typeof body.senderName === 'string' ? body.senderName : '', 80) || 'LoopLy';
    const isCall = Boolean(body.isCall);
    const callMode = body.callMode === 'video' ? 'video' : 'audio';
    const rawPreview =
      typeof body.messagePreview === 'string' ? body.messagePreview.trim().slice(0, 220) : '';
    const cleanBody = isCall
      ? callMode === 'video'
        ? 'Incoming video call — Tap to answer'
        : 'Incoming voice call — Tap to answer'
      : rawPreview || 'New message received';
    const safeIcon =
      typeof body.senderPhoto === 'string' &&
      /^https:\/\//i.test(body.senderPhoto.trim()) &&
      body.senderPhoto.trim().length <= 500
        ? body.senderPhoto.trim()
        : '/pwa-192x192.png';

    const pushPayload = {
      title: senderName,
      body: cleanBody,
      chatId,
      messageId,
      dedupeKey: messageId ? `${isCall ? 'call' : 'msg'}:${messageId}` : '',
      senderUid: verified.uid,
      senderName,
      icon: safeIcon,
      isCall,
      callMode,
      timestamp: Date.now(),
    };
    const pushPayloadJson = JSON.stringify(pushPayload);

    let webPushCount = 0;
    let wsCount = 0;
    let subsChanged = false;

    for (const targetUid of verifiedRecipients) {
      // 1. Live WebSocket push (instant delivery for backgrounded APK/browser sessions)
      const socks = pushSocketsByUid.get(targetUid);
      if (socks && socks.size > 0) {
        const wsFrame = JSON.stringify({ type: 'push', payload: pushPayload });
        for (const ws of socks) {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(wsFrame);
              wsCount += 1;
            } catch {
              // Ignore closed socket
            }
          }
        }
      }

      // 2. W3C Web Push (wakes closed PWA / Chrome / mobile devices even with app closed!)
      if (webPushReady) {
        const memSubs = pushSubsByUid.get(targetUid) || [];
        const dbSubs = firestoreSubsByUid.get(targetUid) || [];
        const byEndpoint = new Map<string, StoredPushSubscription>();
        for (const s of memSubs) {
          byEndpoint.set(s.endpoint, s);
        }
        for (const s of dbSubs) {
          if (!byEndpoint.has(s.endpoint)) {
            byEndpoint.set(s.endpoint, s);
            subsChanged = true;
          }
        }
        const subs = Array.from(byEndpoint.values()).slice(0, 12);
        if (subs.length > 0) {
          const remaining: StoredPushSubscription[] = [];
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
                console.warn('webpush.sendNotification failed:', statusCode, (err as Error)?.message);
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
          if (remaining.length !== memSubs.length || dbSubs.length > 0) {
            if (remaining.length > 0) {
              pushSubsByUid.set(targetUid, remaining);
            } else {
              pushSubsByUid.delete(targetUid);
            }
            subsChanged = true;
          }
        }
      }
    }

    if (subsChanged) {
      persistPushSubscriptions();
    }

    res.json({
      ok: true,
      deliveredCount: webPushCount + wsCount,
      webPushCount,
      wsCount,
    });
  });

  app.post('/api/push/test', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ ok: false, error: 'Unauthorized.' });
      return;
    }

    const rate = checkRateLimit(`pushtest:${verified.uid}`, 12, 60 * 1000);
    if (!rate.allowed) {
      res.status(429).json({ ok: false, error: 'Too many test push requests.' });
      return;
    }

    if (!webPushReady) {
      res.status(503).json({ ok: false, error: 'Web Push VAPID is not configured on server.' });
      return;
    }

    const memSubs = pushSubsByUid.get(verified.uid) || [];
    if (memSubs.length === 0) {
      res.json({ ok: true, sentCount: 0, deviceCount: 0 });
      return;
    }

    const testPayload = JSON.stringify({
      title: 'LoopLy',
      body: 'Closed-app push notifications are active on this device!',
      chatId: '',
      senderName: 'LoopLy',
      icon: '/pwa-192x192.png',
      isTest: true,
      timestamp: Date.now(),
    });

    let sentCount = 0;
    let subsChanged = false;
    const remaining: StoredPushSubscription[] = [];

    await Promise.all(
      memSubs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              expirationTime: sub.expirationTime,
              keys: sub.keys,
            },
            testPayload,
            { TTL: 300, urgency: 'high' }
          );
          sentCount += 1;
          remaining.push(sub);
        } catch (err) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          console.warn('webpush test failed:', statusCode, (err as Error)?.message);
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

    if (subsChanged) {
      if (remaining.length > 0) {
        pushSubsByUid.set(verified.uid, remaining);
      } else {
        pushSubsByUid.delete(verified.uid);
      }
      persistPushSubscriptions();
    }

    res.json({
      ok: true,
      sentCount,
      deviceCount: remaining.length,
    });
  });

  const escapeHtml = (input: string): string =>
    input
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const isServerMailerConfigured = (): boolean => {
    const hasSmtp = Boolean(process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim());
    const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
    return hasSmtp || hasResend;
  };

  app.get('/api/mail-status', (_req, res) => {
    res.json({ configured: isServerMailerConfigured() });
  });

  app.post('/api/send-offline-alert', async (req, res) => {
    if (!isServerMailerConfigured()) {
      res.status(503).json({
        ok: false,
        configured: false,
        error: 'Official server mailer is not configured yet.',
      });
      return;
    }

    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      res.status(401).json({ ok: false, error: 'Missing authentication token.' });
      return;
    }

    const fbApiKey = getFirebaseApiKey();
    if (!fbApiKey) {
      res.status(500).json({ ok: false, error: 'Firebase configuration missing on server.' });
      return;
    }

    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`mail:ip:${ip}`, 20, 10 * 60 * 1000);
    if (!ipLimit.allowed) {
      res.setHeader('Retry-After', String(ipLimit.retryAfterSec));
      res.status(429).json({ ok: false, configured: true, error: 'Too many alert requests. Please wait a few minutes.' });
      return;
    }

    let verifiedEmail = '';
    let verifiedUid = '';
    try {
      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      if (!lookupRes.ok) {
        res.status(401).json({ ok: false, error: 'Invalid or expired login session.' });
        return;
      }
      const lookupData = (await lookupRes.json()) as {
        users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
      };
      const fbUser = lookupData?.users?.[0];
      if (!fbUser?.localId || fbUser.emailVerified === false) {
        res.status(401).json({ ok: false, error: 'Unauthorized or unverified account.' });
        return;
      }
      verifiedUid = fbUser.localId;
      verifiedEmail = typeof fbUser.email === 'string' ? fbUser.email : '';
    } catch {
      res.status(401).json({ ok: false, error: 'Could not verify login session.' });
      return;
    }

    const uidLimit = checkRateLimit(`mail:uid:${verifiedUid}`, 12, 10 * 60 * 1000);
    if (!uidLimit.allowed) {
      res.setHeader('Retry-After', String(uidLimit.retryAfterSec));
      res.status(429).json({ ok: false, configured: true, error: 'Email alert limit reached. Please wait a few minutes.' });
      return;
    }

    const body = (req.body || {}) as {
      to?: string;
      senderName?: string;
      messagePreview?: string;
      chatUrl?: string;
      isBangla?: boolean;
    };

    const toEmail = typeof body.to === 'string' ? sanitizeSingleLine(body.to, 120).toLowerCase() : '';
    if (!toEmail || toEmail.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      res.status(400).json({ ok: false, error: 'Invalid recipient Gmail address.' });
      return;
    }

    const senderName =
      typeof body.senderName === 'string' && sanitizeSingleLine(body.senderName, 80)
        ? sanitizeSingleLine(body.senderName, 80)
        : 'LoopLy User';
    const preview =
      typeof body.messagePreview === 'string' && body.messagePreview.trim()
        ? body.messagePreview.trim().slice(0, 260)
        : body.isBangla
        ? 'নতুন মেসেজ পাঠিয়েছেন'
        : 'Sent you a new message';
    const rawChatUrl = typeof body.chatUrl === 'string' ? body.chatUrl.trim() : '';
    const safeChatUrl = sanitizeHttpUrl(rawChatUrl);

    const subject = body.isBangla
      ? `LoopLy অ্যালার্ট: ${senderName} আপনাকে মেসেজ করেছেন`
      : `LoopLy Alert: ${senderName} sent you a message`;

    const textContent = body.isBangla
      ? `হ্যালো,\n\n${senderName} LoopLy-এ আপনাকে একটি মেসেজ করেছেন:\n"${preview}"\n\nচ্যাটে জয়েন ও রিপ্লাই দিন:\n${safeChatUrl}\n\n— LoopLy Official`
      : `Hi,\n\n${senderName} sent you a message on LoopLy while you were offline:\n"${preview}"\n\nJoin Chat & Reply directly in LoopLy:\n${safeChatUrl}\n\n— LoopLy Official`;

    const safeSenderHtml = escapeHtml(senderName);
    const senderInitial = escapeHtml((senderName.trim().charAt(0) || 'L').toUpperCase());
    const safePreviewHtml = escapeHtml(preview);
    const safeUrlHtml = escapeHtml(safeChatUrl);
    const htmlContent = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#f1f5f9; padding:16px 12px; color:#0f172a;">
        <div style="max-width:480px; margin:0 auto; background:#ffffff; border:1px solid #e2e8f0; border-radius:20px; overflow:hidden; box-shadow:0 6px 24px rgba(15,23,42,0.06);">
          <div style="background:linear-gradient(135deg,#0c0d10 0%,#191a1f 100%); padding:20px 22px; color:#f4f2f0;">
            <div style="font-size:18px; font-weight:700; letter-spacing:-0.01em;">Loop<span style="color:#d2f885;">Ly</span></div>
            <div style="font-size:12px; opacity:0.86; margin-top:3px;">${body.isBangla ? 'অফিশিয়াল মেসেজ অ্যালার্ট' : 'Official Message Alert'}</div>
          </div>
          <div style="padding:22px;">
            <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%; margin-bottom:14px;">
              <tr>
                <td style="width:40px; vertical-align:middle;">
                  <div style="width:36px; height:36px; border-radius:12px; background:#d2f885; color:#1d2814; font-weight:700; font-size:15px; line-height:36px; text-align:center;">${senderInitial}</div>
                </td>
                <td style="padding-left:10px; vertical-align:middle; font-size:14px; line-height:1.45; color:#334155;">
                  <strong style="color:#0f172a;">${safeSenderHtml}</strong> ${
                    body.isBangla
                      ? 'আপনাকে একটি মেসেজ করেছেন (আপনি তখন অফলাইনে ছিলেন):'
                      : 'sent you a message while you were offline:'
                  }
                </td>
              </tr>
            </table>
            <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:14px; padding:14px 16px; font-size:14px; line-height:1.55; color:#0f172a; margin:0 0 18px;">
              “${safePreviewHtml}”
            </div>
            <a href="${safeUrlHtml}" style="display:block; text-align:center; background:#d2f885; color:#1d2814; text-decoration:none; font-weight:700; font-size:14px; padding:13px 20px; border-radius:12px;">
              ${body.isBangla ? 'চ্যাটে জয়েন ও রিপ্লাই দিন →' : 'Join Chat & Reply →'}
            </a>
            <p style="margin:14px 0 0; font-size:12px; color:#475569; word-break:break-all; text-align:center;">
              <a href="${safeUrlHtml}" style="color:#1d2814; text-decoration:underline;">${safeUrlHtml}</a>
            </p>
            <p style="margin:14px 0 0; font-size:11px; color:#64748b; text-align:center;">
              ${body.isBangla ? 'এই মেসেজটি LoopLy অফিশিয়াল অ্যালার্ট সিস্টেম থেকে পাঠানো হয়েছে।' : 'Sent via LoopLy Official Alert System.'}
            </p>
          </div>
        </div>
      </div>
    `;

    try {
      const smtpUser = process.env.SMTP_USER?.trim();
      const smtpPass = process.env.SMTP_PASS?.trim();
      if (smtpUser && smtpPass) {
        const smtpHost = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
        const smtpPort = Number(process.env.SMTP_PORT) || 465;
        const fromLabel = process.env.SMTP_FROM?.trim() || 'LoopLy Alerts';
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: smtpPort,
          secure: smtpPort === 465,
          auth: { user: smtpUser, pass: smtpPass },
        });
        await transporter.sendMail({
          from: `${fromLabel} <${smtpUser}>`,
          to: toEmail,
          ...(verifiedEmail ? { replyTo: `${senderName} <${verifiedEmail}>` } : {}),
          subject,
          text: textContent,
          html: htmlContent,
        });
        res.json({ ok: true, mode: 'official-smtp' });
        return;
      }

      const resendKey = process.env.RESEND_API_KEY?.trim();
      if (resendKey) {
        const fromAddr = process.env.SMTP_FROM?.trim() || 'LoopLy Alerts <onboarding@resend.dev>';
        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromAddr,
            to: [toEmail],
            ...(verifiedEmail ? { reply_to: verifiedEmail } : {}),
            subject,
            text: textContent,
            html: htmlContent,
          }),
        });
        if (!resendRes.ok) {
          const errData = await resendRes.json().catch(() => ({}));
          throw new Error(
            (errData as { message?: string })?.message || `Resend failed (HTTP ${resendRes.status}).`
          );
        }
        res.json({ ok: true, mode: 'official-resend' });
        return;
      }

      res.status(503).json({ ok: false, configured: false, error: 'No mailer configured.' });
    } catch (err) {
      res.status(500).json({
        ok: false,
        configured: true,
        error: err instanceof Error ? err.message : 'Failed to send official email.',
      });
    }
  });

  app.post('/api/gemini/stream', async (req, res) => {
    const ip = getClientIp(req);
    const aiLimit = checkRateLimit(`gemini:ip:${ip}`, 45, 5 * 60 * 1000);
    if (!aiLimit.allowed) {
      res.setHeader('Retry-After', String(aiLimit.retryAfterSec));
      res.status(429).json({ error: 'Too many AI requests. Please wait a moment and try again.' });
      return;
    }
    const ai = getAiClient();
    if (!ai) {
      res.status(500).json({
        error:
          'GEMINI_API_KEY is not configured. Please check your key in the Settings > Secrets panel.',
      });
      return;
    }

    const { trimmedMessage, model, systemInstruction, formattedHistory } = parseGeminiPayload(
      req.body
    );
    if (!trimmedMessage) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    let responseAborted = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        responseAborted = true;
      }
    });

    try {
      const chat = ai.chats.create({
        model,
        config: buildFastConfig(model, systemInstruction),
        history: formattedHistory,
      });

      const stream = await chat.sendMessageStream({ message: trimmedMessage });
      if (responseAborted) return;

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      for await (const chunk of stream) {
        if (responseAborted) break;
        const delta = chunk.text ?? '';
        if (delta) {
          res.write(`data: ${JSON.stringify({ delta, model })}\n\n`);
        }
      }
      if (!responseAborted) {
        res.write(`data: ${JSON.stringify({ done: true, model })}\n\n`);
        res.end();
      }
    } catch (err: unknown) {
      const clean = extractGeminiError(err);
      if (res.headersSent) {
        if (!responseAborted && !res.writableEnded) {
          res.write(`data: ${JSON.stringify({ error: clean.message })}\n\n`);
          res.end();
        }
      } else {
        res.status(clean.status).json({ error: clean.message });
      }
    }
  });

  app.post('/api/gemini/chat', async (req, res) => {
    const ip = getClientIp(req);
    const aiLimit = checkRateLimit(`gemini:ip:${ip}`, 45, 5 * 60 * 1000);
    if (!aiLimit.allowed) {
      res.setHeader('Retry-After', String(aiLimit.retryAfterSec));
      res.status(429).json({ error: 'Too many AI requests. Please wait a moment and try again.' });
      return;
    }
    const ai = getAiClient();
    if (!ai) {
      res.status(500).json({
        error:
          'GEMINI_API_KEY is not configured. Please check your key in the Settings > Secrets panel.',
      });
      return;
    }

    const { trimmedMessage, model, systemInstruction, formattedHistory } = parseGeminiPayload(
      req.body
    );
    if (!trimmedMessage) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    try {
      const chat = ai.chats.create({
        model,
        config: buildFastConfig(model, systemInstruction),
        history: formattedHistory,
      });

      const response = await chat.sendMessage({ message: trimmedMessage });
      const replyText = (response.text ?? '').trim();

      res.json({
        reply: replyText || 'I could not generate a response for that message.',
        model,
      });
    } catch (err: unknown) {
      const clean = extractGeminiError(err);
      res.status(clean.status).json({
        error: clean.message,
      });
    }
  });

  const uiTranslationCache = new Map<string, Record<string, string>>();

  app.post('/api/translate-ui', async (req, res) => {
    const ip = getClientIp(req);
    const limitRes = checkRateLimit(`i18n:ip:${ip}`, 30, 10 * 60 * 1000);
    if (!limitRes.allowed) {
      res.setHeader('Retry-After', String(limitRes.retryAfterSec));
      res.status(429).json({ error: 'Too many language requests. Please wait a moment.' });
      return;
    }

    const body = (req.body || {}) as {
      targetLangCode?: string;
      targetLangName?: string;
      entries?: Record<string, string>;
    };
    const rawCode = typeof body.targetLangCode === 'string' ? body.targetLangCode.trim() : '';
    if (!rawCode || rawCode.length < 2 || rawCode.length > 16 || !/^[a-zA-Z\-]+$/.test(rawCode)) {
      res.status(400).json({ error: 'Invalid target language code.' });
      return;
    }
    const langCode = rawCode.toLowerCase();
    const cached = uiTranslationCache.get(langCode);
    if (cached) {
      res.json({ ok: true, code: langCode, translations: cached });
      return;
    }

    const rawEntries =
      body.entries && typeof body.entries === 'object' && !Array.isArray(body.entries)
        ? body.entries
        : {};
    const keys = Object.keys(rawEntries).slice(0, 320);
    if (keys.length === 0) {
      res.status(400).json({ error: 'No translation entries provided.' });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({ error: 'Translation service unavailable right now.' });
      return;
    }

    const safeInput: Record<string, string> = {};
    for (const k of keys) {
      const val = rawEntries[k];
      if (typeof val === 'string' && val.length <= 280) {
        safeInput[k] = val;
      }
    }

    const targetName =
      typeof body.targetLangName === 'string' && body.targetLangName.trim()
        ? sanitizeSingleLine(body.targetLangName, 60)
        : langCode;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: `Translate the JSON values (keep every key identical) into natural, concise, everyday UI text for language "${targetName}" (${langCode}). Keep brand names "LoopLy", "Gmail", "Bluetooth", "QR", "Web Bluetooth", "JSON", and "PIN" untranslated or cleanly preserved. Return ONLY a valid JSON object mapping each key to its translated string.\n\n${JSON.stringify(safeInput)}`,
        config: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const cleaned: Record<string, string> = {};
      for (const k of Object.keys(safeInput)) {
        const v = parsed[k];
        if (typeof v === 'string' && v.trim()) {
          cleaned[k] = v.trim();
        }
      }
      if (Object.keys(cleaned).length > 0) {
        uiTranslationCache.set(langCode, cleaned);
      }
      res.json({ ok: true, code: langCode, translations: cleaned });
    } catch (err: unknown) {
      const clean = extractGeminiError(err);
      res.status(clean.status).json({ error: clean.message });
    }
  });

  app.get('/api/rtc-config', (_req, res) => {
    res.json({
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
    });
  });

  app.get('/api/app-version', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    const current = syncReleaseStateWithCurrentBuild(true);
    const bundleZip = path.resolve(__dirname, 'downloads', 'looply-web-app.zip');
    let buildTime = current.updatedAt || Date.now();
    try {
      if (fs.existsSync(bundleZip)) {
        buildTime = Math.round(fs.statSync(bundleZip).mtimeMs);
      }
    } catch {
      // Ignore stat error
    }
    res.json({
      version: current.version,
      previousVersion: current.previousVersion || '',
      releaseNote: current.releaseNote || '',
      updatedAt: current.updatedAt,
      buildTime,
      bundleUrl: '/api/download/web-bundle',
      apkUrl: '/api/download/apk',
    });
  });

  app.get('/api/app-version/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ ok: false, error: 'Unauthorized.' });
      return;
    }

    const current = syncReleaseStateWithCurrentBuild(false);
    const admin = isOwnerAdmin(verified.email);
    let totalDeviceCount = 0;
    let oldDeviceCount = 0;
    if (admin) {
      for (const subs of pushSubsByUid.values()) {
        for (const sub of subs) {
          totalDeviceCount += 1;
          if ((sub.appVersion || '') !== current.version) {
            oldDeviceCount += 1;
          }
        }
      }
    }

    res.json({
      ok: true,
      isAdmin: admin,
      currentVersion: current.version,
      releaseNote: current.releaseNote || '',
      updatedAt: current.updatedAt,
      ...(admin ? { totalDeviceCount, oldDeviceCount } : {}),
    });
  });

  app.post('/api/app-version/remind', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ ok: false, error: 'Unauthorized.' });
      return;
    }
    if (!isOwnerAdmin(verified.email)) {
      res.status(403).json({ ok: false, error: 'Only the app owner can broadcast version reminders.' });
      return;
    }

    const rate = checkRateLimit(`appremind:${verified.uid}`, 15, 10 * 60 * 1000);
    if (!rate.allowed) {
      res.status(429).json({ ok: false, error: 'Too many reminder broadcasts. Wait a moment.' });
      return;
    }

    const body = (req.body || {}) as { releaseNote?: string; forceResend?: boolean };
    const current = syncReleaseStateWithCurrentBuild(false);
    const cleanNote = sanitizeSingleLine(
      typeof body.releaseNote === 'string' ? body.releaseNote : '',
      160
    );
    releaseState = {
      ...current,
      releaseNote: cleanNote,
      updatedAt: Date.now(),
    };
    persistReleaseState();

    const result = await sendUpdateRemindersToOldDevices({
      targetVersion: releaseState.version,
      releaseNote: cleanNote,
      forceResend: Boolean(body.forceResend),
    });

    res.json({
      ok: true,
      currentVersion: releaseState.version,
      releaseNote: cleanNote,
      ...result,
    });
  });

  app.get('/api/download/:pkg', (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const pkg = req.params.pkg;
    const files: Record<string, { filePath: string; downloadName: string; contentType?: string }> = {
      apk: {
        filePath: path.resolve(__dirname, 'downloads', 'LoopLy.apk'),
        downloadName: 'LoopLy.apk',
        contentType: 'application/vnd.android.package-archive',
      },
      'web-bundle': {
        filePath: path.resolve(__dirname, 'downloads', 'looply-web-app.zip'),
        downloadName: 'looply-web-app.zip',
      },
      'android-apk-kit': {
        filePath: path.resolve(__dirname, 'downloads', 'looply-android-apk-kit.zip'),
        downloadName: 'looply-android-apk-kit.zip',
      },
    };
    const entry = files[pkg];
    if (!entry || !fs.existsSync(entry.filePath)) {
      res.status(404).json({ error: 'App download package not ready yet.' });
      return;
    }
    if (entry.contentType) {
      res.setHeader('Content-Type', entry.contentType);
    }
    res.download(entry.filePath, entry.downloadName);
  });

  const server = http.createServer(app);
  const distDir = path.resolve(__dirname, 'dist');
  const isAiStudioDev =
    process.env.NODE_ENV === 'development' || Boolean(process.env.NGINX_PORT);
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (!isAiStudioDev && fs.existsSync(distDir));

  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir, { index: 'index.html' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: {
          server,
          path: '/__vite_hmr',
        },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // 100% Free Built-In WebSocket Live Video & Voice Relay (/ws/call) + Same-Wi-Fi/Hotspot Discovery Relay (/ws/lan) + Real-Time Push Relay (/ws/push)
  const callRelayWss = new WebSocketServer({ noServer: true, maxPayload: 160 * 1024 });
  const callRooms = new Map<string, Map<string, WebSocket>>();
  const pushWss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  interface LanPeerEntry {
    uid: string;
    displayName: string;
    ws: WebSocket;
  }
  const lanWss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  const lanRooms = new Map<string, Map<string, LanPeerEntry>>();

  const broadcastLanPeers = (roomKey: string) => {
    const room = lanRooms.get(roomKey);
    if (!room) return;
    const list = Array.from(room.values()).map((p) => ({
      uid: p.uid,
      displayName: p.displayName,
    }));
    const payload = JSON.stringify({ type: 'lan-peers', peers: list });
    for (const peer of room.values()) {
      if (peer.ws.readyState === WebSocket.OPEN) {
        peer.ws.send(payload);
      }
    }
  };

  const resolveLanRoomKey = (request: http.IncomingMessage, customRoom: string): string => {
    const cleanRoom = customRoom.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
    if (cleanRoom) {
      return `room:${cleanRoom}`;
    }
    const fwd = request.headers['x-forwarded-for'];
    const rawIp =
      (Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : '') ||
      request.socket.remoteAddress ||
      'local';
    const normIp = rawIp.trim().replace(/^::ffff:/, '');
    const netHash = crypto.createHash('sha256').update(`looply-wifi-v1:${normIp}`).digest('hex').slice(0, 20);
    return `net:${netHash}`;
  };

  const notifyRoomPeerCount = (room: Map<string, WebSocket>) => {
    const payload = JSON.stringify({ type: 'peers', count: room.size });
    for (const peerWs of room.values()) {
      if (peerWs.readyState === WebSocket.OPEN) {
        peerWs.send(payload);
      }
    }
  };

  server.on('upgrade', (request, socket, head) => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(request.url || '/', 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }
    const wsProtocol = request.headers['sec-websocket-protocol'];
    if (
      !isProd &&
      (parsedUrl.pathname === '/__vite_hmr' ||
        wsProtocol === 'vite-hmr' ||
        wsProtocol === 'vite-ping')
    ) {
      return;
    }
    if (parsedUrl.pathname === '/ws/lan') {
      const uid = (parsedUrl.searchParams.get('uid') || '').trim().slice(0, 64);
      const displayName =
        (parsedUrl.searchParams.get('name') || 'Wi-Fi User').trim().slice(0, 48) || 'Wi-Fi User';
      const customRoom = parsedUrl.searchParams.get('room') || '';
      if (!uid || !/^[a-zA-Z0-9_-]{2,64}$/.test(uid)) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }
      const roomKey = resolveLanRoomKey(request, customRoom);
      lanWss.handleUpgrade(request, socket, head, (ws) => {
        let room = lanRooms.get(roomKey);
        if (!room) {
          room = new Map<string, LanPeerEntry>();
          lanRooms.set(roomKey, room);
        }
        const prev = room.get(uid);
        if (prev && prev.ws !== ws) {
          try {
            prev.ws.close(1000, 'Replaced');
          } catch {
            // Ignore
          }
        }
        room.set(uid, { uid, displayName, ws });
        broadcastLanPeers(roomKey);

        let isAlive = true;
        let windowStart = Date.now();
        let msgCount = 0;

        ws.on('pong', () => {
          isAlive = true;
        });

        const heartbeat = setInterval(() => {
          if (!isAlive) {
            ws.terminate();
            return;
          }
          isAlive = false;
          if (ws.readyState === WebSocket.OPEN) {
            ws.ping();
          }
        }, 25_000);

        ws.on('message', (data) => {
          const now = Date.now();
          if (now - windowStart >= 1000) {
            windowStart = now;
            msgCount = 0;
          }
          msgCount += 1;
          if (msgCount > 40) return;

          const currentRoom = lanRooms.get(roomKey);
          if (!currentRoom) return;
          try {
            const parsed = JSON.parse(String(data)) as {
              type?: string;
              targetUid?: string;
              displayName?: string;
            };
            if (parsed.type === 'rename' && typeof parsed.displayName === 'string') {
              const entry = currentRoom.get(uid);
              if (entry) {
                entry.displayName = parsed.displayName.trim().slice(0, 48) || entry.displayName;
                broadcastLanPeers(roomKey);
              }
              return;
            }
            const outPayload = JSON.stringify({
              ...parsed,
              senderId: uid,
              senderName: currentRoom.get(uid)?.displayName || displayName,
            });
            const targetUid = typeof parsed.targetUid === 'string' ? parsed.targetUid : '';
            for (const [peerUid, peer] of currentRoom.entries()) {
              if (peerUid === uid) continue;
              if (targetUid && peerUid !== targetUid) continue;
              if (peer.ws.readyState === WebSocket.OPEN) {
                peer.ws.send(outPayload);
              }
            }
          } catch {
            // Ignore malformed LAN WS packet
          }
        });

        const cleanupLan = () => {
          clearInterval(heartbeat);
          const currentRoom = lanRooms.get(roomKey);
          if (!currentRoom) return;
          if (currentRoom.get(uid)?.ws === ws) {
            currentRoom.delete(uid);
            if (currentRoom.size === 0) {
              lanRooms.delete(roomKey);
            } else {
              broadcastLanPeers(roomKey);
            }
          }
        };

        ws.on('close', cleanupLan);
        ws.on('error', cleanupLan);
      });
      return;
    }

    if (parsedUrl.pathname === '/ws/push') {
      pushWss.handleUpgrade(request, socket, head, (ws) => {
        let authedUid = '';
        let isAlive = true;

        ws.on('pong', () => {
          isAlive = true;
        });

        const heartbeat = setInterval(() => {
          if (!isAlive) {
            ws.terminate();
            return;
          }
          isAlive = false;
          if (ws.readyState === WebSocket.OPEN) {
            ws.ping();
          }
        }, 25_000);

        const cleanupPushWs = () => {
          clearInterval(heartbeat);
          if (authedUid) {
            const set = pushSocketsByUid.get(authedUid);
            if (set) {
              set.delete(ws);
              if (set.size === 0) {
                pushSocketsByUid.delete(authedUid);
              }
            }
          }
        };

        ws.on('message', async (raw) => {
          try {
            const msg = JSON.parse(String(raw)) as {
              type?: string;
              idToken?: string;
              appVersion?: string;
            };
            if (msg.type === 'auth' && typeof msg.idToken === 'string') {
              const verified = await verifyFirebaseIdToken(msg.idToken.trim());
              if (!verified) {
                ws.close(1008, 'Unauthorized');
                return;
              }
              if (authedUid && authedUid !== verified.uid) {
                pushSocketsByUid.get(authedUid)?.delete(ws);
              }
              authedUid = verified.uid;
              const cleanVer = sanitizeSingleLine(
                typeof msg.appVersion === 'string' ? msg.appVersion : '',
                32
              );
              if (cleanVer) {
                pushSocketVersionByWs.set(ws, cleanVer);
              }
              let set = pushSocketsByUid.get(authedUid);
              if (!set) {
                set = new Set<WebSocket>();
                pushSocketsByUid.set(authedUid, set);
              }
              set.add(ws);
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'authed', uid: authedUid }));
                const current = syncReleaseStateWithCurrentBuild(false);
                if (cleanVer && cleanVer !== current.version) {
                  ws.send(
                    JSON.stringify({
                      type: 'app-update',
                      version: current.version,
                      releaseNote: current.releaseNote || '',
                      updatedAt: current.updatedAt,
                    })
                  );
                }
              }
            } else if (msg.type === 'version' && typeof msg.appVersion === 'string') {
              const cleanVer = sanitizeSingleLine(msg.appVersion, 32);
              if (cleanVer) {
                pushSocketVersionByWs.set(ws, cleanVer);
              }
            }
          } catch {
            // Ignore invalid push WS frame
          }
        });

        ws.on('close', cleanupPushWs);
        ws.on('error', cleanupPushWs);
      });
      return;
    }

    if (parsedUrl.pathname !== '/ws/call') {
      socket.destroy();
      return;
    }

    const callId = (parsedUrl.searchParams.get('callId') || '').trim();
    const uid = (parsedUrl.searchParams.get('uid') || '').trim();
    const idRe = /^[a-zA-Z0-9_-]{4,128}$/;
    const uidRe = /^[a-zA-Z0-9_-]{1,128}$/;
    if (!idRe.test(callId) || !uidRe.test(uid)) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const existingRoom = callRooms.get(callId);
    if (existingRoom && !existingRoom.has(uid) && existingRoom.size >= 2) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    callRelayWss.handleUpgrade(request, socket, head, (ws) => {
      let room = callRooms.get(callId);
      if (!room) {
        room = new Map<string, WebSocket>();
        callRooms.set(callId, room);
      }

      const prevWs = room.get(uid);
      if (prevWs && prevWs !== ws) {
        try {
          prevWs.close(1000, 'Replaced by newer connection');
        } catch {
          // Ignore
        }
      }
      room.set(uid, ws);
      notifyRoomPeerCount(room);

      let isAlive = true;
      let windowStart = Date.now();
      let frameCount = 0;

      ws.on('pong', () => {
        isAlive = true;
      });

      const heartbeat = setInterval(() => {
        if (!isAlive) {
          ws.terminate();
          return;
        }
        isAlive = false;
        if (ws.readyState === WebSocket.OPEN) {
          ws.ping();
        }
      }, 25_000);

      ws.on('message', (data, isBinary) => {
        const now = Date.now();
        if (now - windowStart >= 1000) {
          windowStart = now;
          frameCount = 0;
        }
        frameCount += 1;
        if (frameCount > 260) return;

        const currentRoom = callRooms.get(callId);
        if (!currentRoom) return;
        for (const [peerUid, peerWs] of currentRoom.entries()) {
          if (peerUid !== uid && peerWs.readyState === WebSocket.OPEN) {
            peerWs.send(data, { binary: isBinary });
          }
        }
      });

      const cleanupPeer = () => {
        clearInterval(heartbeat);
        const currentRoom = callRooms.get(callId);
        if (!currentRoom) return;
        if (currentRoom.get(uid) === ws) {
          currentRoom.delete(uid);
          if (currentRoom.size === 0) {
            callRooms.delete(callId);
          } else {
            notifyRoomPeerCount(currentRoom);
          }
        }
      };

      ws.on('close', cleanupPeer);
      ws.on('error', cleanupPeer);
    });
  });

  const PORT = resolveServerPort(isProd);
  const HOST = readCliArg('--host') || '0.0.0.0';
  server.listen(PORT, HOST, () => {
    console.log(`LoopLy server listening on http://${HOST}:${PORT}`);
    setTimeout(() => {
      const latest = syncReleaseStateWithCurrentBuild(false);
      persistReleaseState();
      void sendUpdateRemindersToOldDevices({
        targetVersion: latest.version,
        releaseNote: latest.releaseNote,
        forceResend: false,
      });
    }, 1500);
  });
}

startServer();
