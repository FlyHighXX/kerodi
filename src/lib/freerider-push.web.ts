import AsyncStorage from '@react-native-async-storage/async-storage';

import { readWorkerToken, readWorkerUrl } from '@/lib/freerider-worker-url';

export const FREERIDER_NOTIFICATION_CHANNEL = 'freerider';

const WEB_PUSH_TOKEN_KEY = 'kerodi.freerider.web-push-subscription.v1';
const VAPID_PUBLIC_KEY_PATH = '/web-push/public-key';

function urlBase64ToUint8Array(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

async function readWebPushPublicKey(workerUrl: string, workerToken: string) {
  try {
    const response = await fetch(`${workerUrl}${VAPID_PUBLIC_KEY_PATH}`, {
      headers: {
        Accept: 'application/json',
        ...(workerToken ? { 'X-Kerodi-Worker-Token': workerToken } : {}),
      },
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { publicKey?: unknown };
    return typeof payload.publicKey === 'string' && payload.publicKey.trim()
      ? payload.publicKey.trim()
      : null;
  } catch {
    return null;
  }
}

function canUseWebPush() {
  return (
    typeof window !== 'undefined' &&
    typeof Notification !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export async function readStoredFreeriderPushToken() {
  try {
    return await AsyncStorage.getItem(WEB_PUSH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function registerFreeriderPushToken(_locale?: 'en' | 'sv') {
  if (!canUseWebPush()) return null;

  // iOS requires permission to be requested from a direct user action. Start
  // this before any await so the click/tap activation is still available.
  const permissionRequest =
    Notification.permission === 'granted'
      ? Promise.resolve('granted' as NotificationPermission)
      : Notification.permission === 'denied'
        ? Promise.resolve('denied' as NotificationPermission)
        : Notification.requestPermission();
  const permission = await permissionRequest;
  if (permission !== 'granted') return null;

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();

  if (!subscription) {
    const workerUrl = await readWorkerUrl();
    if (!workerUrl) return null;
    const workerToken = await readWorkerToken();
    const publicKey = await readWebPushPublicKey(workerUrl, workerToken);
    if (!publicKey) return null;

    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const token = JSON.stringify(subscription.toJSON());
  await AsyncStorage.setItem(WEB_PUSH_TOKEN_KEY, token);
  return token;
}

export async function ensureFreeriderPushToken(locale: 'en' | 'sv' = 'en') {
  return registerFreeriderPushToken(locale);
}

export function addFreeriderNotificationOpenListener(onOpen: () => void) {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return () => {};

  const handler = (event: MessageEvent) => {
    if (event.data?.type === 'kerodi-notification-click') onOpen();
  };
  navigator.serviceWorker.addEventListener('message', handler);
  return () => navigator.serviceWorker.removeEventListener('message', handler);
}
