import { existsSync } from 'node:fs';

import * as webPush from 'web-push';

// Let `npm run freerider:worker` and watchdog scripts read ignored local env
// files. Already-exported systemd/shell variables keep precedence.
for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const EXPO_PUSH_URL = process.env.EXPO_PUSH_URL ?? 'https://api.expo.dev/v2/push/send';
const WEB_PUSH_VAPID_PUBLIC_KEY = process.env.WEB_PUSH_VAPID_PUBLIC_KEY ?? '';
const WEB_PUSH_VAPID_PRIVATE_KEY = process.env.WEB_PUSH_VAPID_PRIVATE_KEY ?? '';
const WEB_PUSH_VAPID_SUBJECT =
  process.env.WEB_PUSH_VAPID_SUBJECT ?? 'mailto:kerodi@localhost';

export function webPushPublicKey() {
  return WEB_PUSH_VAPID_PUBLIC_KEY;
}

function parseWebPushSubscription(token) {
  if (typeof token !== 'string' || !token.trim().startsWith('{')) return null;
  try {
    const value = JSON.parse(token);
    if (!value || typeof value !== 'object') return null;
    if (typeof value.endpoint !== 'string' || !value.endpoint.startsWith('http')) return null;
    if (
      !value.keys ||
      typeof value.keys !== 'object' ||
      typeof value.keys.p256dh !== 'string' ||
      typeof value.keys.auth !== 'string'
    ) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

async function sendExpoPush(token, payload) {
  const response = await fetch(EXPO_PUSH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ to: token, ...payload }),
  });
  const responsePayload = await response.json().catch(() => ({}));
  if (!response.ok || responsePayload.errors?.length) {
    throw new Error(`Expo push failed: ${JSON.stringify(responsePayload.errors ?? response.status)}`);
  }
}

async function sendWebPush(subscription, payload) {
  if (!WEB_PUSH_VAPID_PUBLIC_KEY || !WEB_PUSH_VAPID_PRIVATE_KEY) {
    throw new Error('Web Push VAPID keys are not configured');
  }
  await webPush.sendNotification(subscription, JSON.stringify(payload), {
    TTL: 3600,
    urgency: 'high',
    vapidDetails: {
      subject: WEB_PUSH_VAPID_SUBJECT,
      publicKey: WEB_PUSH_VAPID_PUBLIC_KEY,
      privateKey: WEB_PUSH_VAPID_PRIVATE_KEY,
    },
  });
}

/** Send to an Expo push token or a serialized standard Web Push subscription. */
export async function sendPushNotification({
  token,
  title,
  body,
  data = {},
  channelId = 'freerider',
  sound = 'default',
}) {
  const payload = { title, body, sound, channelId, data };
  const subscription = parseWebPushSubscription(token);
  if (subscription) {
    await sendWebPush(subscription, payload);
    return 'web-push';
  }
  await sendExpoPush(token, payload);
  return 'expo';
}
