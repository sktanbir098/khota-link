import {
  dispatchStatelessSparkPushNotifications,
  getEnvFcmWebVapidKey,
  getEnvVapidConfig,
  isFcmServerSenderConfigured,
  loadFirebaseProjectConfig,
  verifyFirebaseBearerToken,
  webpush,
  type NotifyPushRequestBody,
} from '../../pushServerCore.ts';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Cache-Control': 'no-store',
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

function normalizeApiPath(rawUrl: string): string {
  try {
    const pathname = new URL(rawUrl).pathname;
    if (pathname.startsWith('/.netlify/functions/api')) {
      return pathname.slice('/.netlify/functions/api'.length) || '/';
    }
    if (pathname.startsWith('/api')) {
      return pathname.slice('/api'.length) || '/';
    }
    return pathname || '/';
  } catch {
    return '/';
  }
}

export default async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const route = normalizeApiPath(req.url);
  const vapidCfg = getEnvVapidConfig();
  const fbCfg = loadFirebaseProjectConfig();
  const fcmVapidKey = getEnvFcmWebVapidKey();

  if (req.method === 'GET' && route === '/health') {
    return jsonResponse({
      status: 'ok',
      runtime: 'netlify-function',
      webPushConfigured: vapidCfg.configured,
      fcmVapidConfigured: fcmVapidKey.length >= 40,
      fcmServerSenderConfigured: isFcmServerSenderConfigured(fbCfg.projectId),
    });
  }

  if (req.method === 'GET' && route === '/app-version') {
    const deployVer =
      (process.env.COMMIT_REF || process.env.DEPLOY_ID || 'netlify-live').slice(0, 12);
    return jsonResponse({
      version: deployVer,
      releaseNote: '',
      updatedAt: Date.now(),
      runtime: 'netlify-function',
    });
  }

  if (req.method === 'GET' && route === '/push/vapid-public-key') {
    return jsonResponse({
      configured: vapidCfg.configured,
      publicKey: vapidCfg.configured ? vapidCfg.publicKey : '',
      runtime: 'netlify-function',
      missingEnv: vapidCfg.configured ? [] : ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'],
    });
  }

  if (req.method === 'GET' && route === '/push/fcm-config') {
    return jsonResponse({
      configured: fcmVapidKey.length >= 40,
      vapidKey: fcmVapidKey.length >= 40 ? fcmVapidKey : '',
      fcmServerSenderConfigured: isFcmServerSenderConfigured(fbCfg.projectId),
      runtime: 'netlify-function',
    });
  }

  if (req.method === 'POST' && route === '/push/register') {
    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = await verifyFirebaseBearerToken(idToken);
    if (!verified) {
      return jsonResponse({ ok: false, error: 'Unauthorized push registration.' }, 401);
    }

    const body = (await req.json().catch(() => ({}))) as {
      subscription?: {
        endpoint?: string;
        keys?: { p256dh?: string; auth?: string };
      };
    };
    const sub = body.subscription;
    const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
    const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
    const authKey = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';
    if (!endpoint.startsWith('https://') || !p256dh || !authKey) {
      return jsonResponse({ ok: false, error: 'Invalid push subscription payload.' }, 400);
    }

    return jsonResponse({
      ok: true,
      deviceCount: 1,
      stateless: true,
    });
  }

  if (req.method === 'POST' && route === '/push/unregister') {
    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = await verifyFirebaseBearerToken(idToken);
    if (!verified) {
      return jsonResponse({ ok: false, error: 'Unauthorized.' }, 401);
    }
    return jsonResponse({ ok: true });
  }

  if (req.method === 'POST' && route === '/push/notify') {
    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = await verifyFirebaseBearerToken(idToken);
    if (!verified) {
      return jsonResponse({ ok: false, error: 'Unauthorized.' }, 401);
    }

    const body = (await req.json().catch(() => ({}))) as NotifyPushRequestBody;
    const { result } = await dispatchStatelessSparkPushNotifications({
      callerUid: verified.uid,
      idToken,
      body,
      webPushConfig: vapidCfg,
    });

    return jsonResponse(
      {
        ok: result.ok,
        ...(result.error ? { error: result.error } : {}),
        deliveredCount: result.deliveredCount,
        webPushCount: result.webPushCount,
        fcmCount: result.fcmCount,
        wsCount: result.wsCount,
        webPushConfigured: result.webPushConfigured,
        fcmConfigured: result.fcmConfigured,
        recipientTokensFound: result.recipientTokensFound,
        warnings: result.warnings,
      },
      result.statusCode
    );
  }

  if (req.method === 'POST' && route === '/push/test') {
    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const verified = await verifyFirebaseBearerToken(idToken);
    if (!verified) {
      return jsonResponse({ ok: false, error: 'Unauthorized.' }, 401);
    }

    if (!vapidCfg.configured) {
      return jsonResponse(
        {
          ok: false,
          error: 'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not set in Netlify Environment Variables.',
          sentCount: 0,
          deviceCount: 0,
        },
        503
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      subscription?: {
        endpoint?: string;
        expirationTime?: number | null;
        keys?: { p256dh?: string; auth?: string };
      };
    };

    const sub = body.subscription;
    const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
    const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
    const authKey = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

    if (!endpoint.startsWith('https://') || !p256dh || !authKey) {
      return jsonResponse({
        ok: false,
        sentCount: 0,
        deviceCount: 0,
        error: 'No active browser push subscription passed for stateless Netlify test.',
      });
    }

    try {
      webpush.setVapidDetails(vapidCfg.subject, vapidCfg.publicKey, vapidCfg.privateKey);
      const testPayload = JSON.stringify({
        title: 'LoopLy',
        body: 'Closed-app push notifications are active on this device!',
        chatId: '',
        senderName: 'LoopLy',
        icon: '/pwa-192x192.png',
        isTest: true,
        timestamp: Date.now(),
      });
      await webpush.sendNotification(
        {
          endpoint,
          expirationTime: typeof sub?.expirationTime === 'number' ? sub.expirationTime : null,
          keys: { p256dh, auth: authKey },
        },
        testPayload,
        { TTL: 300, urgency: 'high' }
      );
      return jsonResponse({ ok: true, sentCount: 1, deviceCount: 1 });
    } catch (err) {
      return jsonResponse(
        {
          ok: false,
          sentCount: 0,
          deviceCount: 1,
          error: (err as Error)?.message || 'Web Push test failed.',
        },
        502
      );
    }
  }

  return jsonResponse({ ok: false, error: `Unknown API route: ${route}` }, 404);
};
