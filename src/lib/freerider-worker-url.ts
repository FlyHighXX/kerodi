import AsyncStorage from '@react-native-async-storage/async-storage';

import { WORKER_TOKEN_KEY, WORKER_URL_KEY } from '@/lib/freerider';

const DEFAULT_WORKER_URL = 'https://kerodi-freerider.kerodi.workers.dev';
const configuredEndpoint = process.env.EXPO_PUBLIC_FREERIDER_PUSH_ENDPOINT?.trim();

export function normalizeWorkerUrl(value: string) {
  return value.trim().replace(/\/+$/, '');
}

export function isValidWorkerUrl(value: string) {
  const normalized = normalizeWorkerUrl(value);
  if (!normalized) return false;
  try {
    const url = new URL(normalized);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Permanent public HTTPS Freerider worker by default. A build-time endpoint can override it. */
export function defaultWorkerUrl() {
  return normalizeWorkerUrl(configuredEndpoint || DEFAULT_WORKER_URL);
}

export async function readStoredWorkerUrl() {
  try {
    return normalizeWorkerUrl((await AsyncStorage.getItem(WORKER_URL_KEY)) ?? '');
  } catch {
    return '';
  }
}

/** Saved address wins; otherwise use the default LAN worker. */
export async function readWorkerUrl() {
  return (await readStoredWorkerUrl()) || defaultWorkerUrl();
}

export async function writeWorkerUrl(value: string) {
  const normalized = normalizeWorkerUrl(value);
  try {
    if (normalized) {
      await AsyncStorage.setItem(WORKER_URL_KEY, normalized);
    } else {
      await AsyncStorage.removeItem(WORKER_URL_KEY);
    }
  } catch {}
  return normalized;
}

export async function readWorkerToken() {
  const configuredToken = process.env.EXPO_PUBLIC_FREERIDER_WORKER_TOKEN?.trim() ?? '';
  try {
    const stored = await AsyncStorage.getItem(WORKER_TOKEN_KEY);
    return stored?.trim() || configuredToken;
  } catch {
    return configuredToken;
  }
}

export async function writeWorkerToken(value: string) {
  const normalized = value.trim();
  try {
    if (normalized) {
      await AsyncStorage.setItem(WORKER_TOKEN_KEY, normalized);
    } else {
      await AsyncStorage.removeItem(WORKER_TOKEN_KEY);
    }
  } catch {}
  return normalized;
}
