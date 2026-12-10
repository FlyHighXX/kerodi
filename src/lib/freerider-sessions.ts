import AsyncStorage from '@react-native-async-storage/async-storage';

import type { FreerideLocation, RouteOffer } from '@/lib/freerider';
import { historyRecords, type RouteHistoryRecord } from '@/lib/freerider-history';
import {
  ensureFreeriderPushToken,
  readStoredFreeriderPushToken,
} from '@/lib/freerider-push';
import {
  normalizeWorkerTrafficStats,
  recordLocalTraffic,
  type WorkerTrafficEntry,
} from '@/lib/freerider-traffic-log';
import { readWorkerToken, readWorkerUrl } from '@/lib/freerider-worker-url';
import { translate } from '@/lib/i18n';

const CACHE_KEY = 'kerodi.freerider.sessions.v1';
const DURATION_KEY = 'kerodi.freerider.watch-duration-minutes.v1';

/** Low-traffic worker interval for on-demand listeners. */
export const SESSION_POLL_SECONDS = 60;
export const DEFAULT_DURATION_MINUTES = 60;
export const DURATION_PRESETS = [15, 60, 240, 480, 1440];

export type PushLocale = 'en' | 'sv';

export type FreeriderSession = {
  id: string;
  from: string;
  to: string;
  excludeCountry: string;
  pollSeconds: number;
  durationMinutes: number;
  createdAt: number;
  expiresAt: number;
  /** Language used for notifications created by the worker. */
  locale?: PushLocale;
};

type StartInput = {
  token: string;
  from: string;
  to: string;
  durationMinutes: number;
  excludeCountry?: string;
  locale?: PushLocale;
};

type WorkerFetchOptions = {
  method?: 'GET' | 'POST';
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
};

function makeRequestId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function describeWorkerPayload(path: string, payload: unknown) {
  if (!payload || typeof payload !== 'object') return '';
  const data = payload as Record<string, unknown>;
  if (path === '/health') {
    const memory =
      data.memory && typeof data.memory === 'object'
        ? (data.memory as Record<string, unknown>)
        : null;
    const rss = finiteNumber(memory?.workerRssMiB);
    const available = finiteNumber(memory?.hostAvailableMiB);
    return [
      `${Number(data.sessions) || 0} session(s)`,
      rss === null ? null : `worker ${Math.round(rss)} MB`,
      available === null ? null : `host ${Math.round(available)} MB free`,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  if (Array.isArray(data.routes)) {
    return `${data.routes.length} route(s) · fetched=${data.refreshed ? 'yes' : 'no'}`;
  }
  if (Array.isArray(data.locations)) {
    return `${data.locations.length} location(s) · fetched=${data.refreshed ? 'yes' : 'no'}`;
  }
  if (Array.isArray(data.logs)) {
    return `${data.logs.length} log(s) · through ${data.latestId ?? 0}`;
  }
  if (Array.isArray(data.sessions)) return `${data.sessions.length} session(s)`;
  if (Array.isArray(data.history)) return `${data.history.length} record(s)`;
  if (data.session) return 'session active';
  return '';
}

/** Every app → worker call is recorded locally, even when the worker is offline. */
async function workerFetch<T>(path: string, options?: WorkerFetchOptions) {
  const method = options?.method ?? 'GET';
  const requestId = makeRequestId();
  const startedAt = Date.now();
  let status: 'success' | 'failure' = 'success';
  let detail = '';
  let httpStatus: number | undefined;

  const controller = new AbortController();
  if (options?.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  const timeout = options?.timeoutMs
    ? setTimeout(() => controller.abort(), options.timeoutMs)
    : undefined;

  try {
    const endpoint = await readWorkerUrl();
    if (!endpoint) throw new Error(translate('Set the worker URL in Settings first.'));
    const workerToken = await readWorkerToken();

    const response = await fetch(`${endpoint}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(options?.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        'X-Kerodi-Request-Id': requestId,
        'X-Kerodi-Client': 'app',
        ...(workerToken ? { 'X-Kerodi-Worker-Token': workerToken } : {}),
      },
      ...(options?.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: controller.signal,
    });
    httpStatus = response.status;
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.error) {
      throw new Error(
        payload.error || translate('Worker returned {{status}}', { status: response.status }),
      );
    }
    detail = describeWorkerPayload(path, payload) || `${response.status}`;
    return { response, payload: payload as T };
  } catch (cause) {
    status = 'failure';
    detail =
      controller.signal.aborted && !options?.signal?.aborted
        ? translate('The request timed out. Check your connection and try again.')
        : cause instanceof Error
          ? cause.message
          : translate('Could not reach the worker.');
    throw cause;
  } finally {
    if (timeout) clearTimeout(timeout);
    recordLocalTraffic({
      from: 'app',
      to: 'worker',
      event: `${method} ${path.split('?')[0]}`,
      status,
      detail,
      requestId,
      durationMs: Date.now() - startedAt,
      httpStatus,
    });
  }
}

export type WorkerHealthMemory = {
  workerRssMiB: number | null;
  workerHeapUsedMiB: number | null;
  hostTotalMiB: number | null;
  hostAvailableMiB: number | null;
};

export type WorkerHealth = {
  ok: boolean;
  sessions: number;
  memory: WorkerHealthMemory | null;
};

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export async function checkWorkerHealth(): Promise<WorkerHealth | null> {
  try {
    const { response, payload } = await workerFetch<{
      ok?: unknown;
      sessions?: unknown;
      memory?: unknown;
    }>('/health', { timeoutMs: 5000 });
    if (!response.ok) return null;
    const memory =
      payload.memory && typeof payload.memory === 'object'
        ? (payload.memory as Record<string, unknown>)
        : null;
    return {
      ok: payload.ok === true,
      sessions: Number(payload.sessions) || 0,
      memory: memory
        ? {
            workerRssMiB: finiteNumber(memory.workerRssMiB),
            workerHeapUsedMiB: finiteNumber(memory.workerHeapUsedMiB),
            hostTotalMiB: finiteNumber(memory.hostTotalMiB),
            hostAvailableMiB: finiteNumber(memory.hostAvailableMiB),
          }
        : null,
    };
  } catch {
    return null;
  }
}

export type WorkerAlertsStatus = {
  tokens: number;
  downSince: number | null;
  notifiedDown: boolean;
};

export function fetchWorkerAlertsStatus() {
  return get<WorkerAlertsStatus>('/worker-alerts');
}

/** Register or remove this device's token from watchdog-owned worker alerts. */
export async function setWorkerAlertRegistration(enabled: boolean, locale: PushLocale = 'en') {
  if (!enabled) {
    const token = await readStoredFreeriderPushToken();
    if (!token) return { ok: true, tokens: 0 };
    return post<{ ok: boolean; tokens: number }>('/worker-alerts', { token, enabled: false });
  }

  const token = await ensureFreeriderPushToken(locale === 'sv' ? 'sv' : 'en');
  if (!token) throw new Error(translate('Allow notifications to receive worker alerts.'));
  return post<{ ok: boolean; tokens: number }>('/worker-alerts', {
    token,
    enabled: true,
    locale: locale === 'sv' ? 'sv' : 'en',
  });
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  return (await workerFetch<T>(path, { signal })).payload;
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  return (await workerFetch<T>(path, { method: 'POST', body, signal })).payload;
}

type WorkerRoutesPayload = {
  routes?: unknown;
  fetchedAt?: unknown;
  nextAllowedAt?: unknown;
  backedOffUntil?: unknown;
};

export type WorkerRoutesResult = {
  routes: RouteOffer[];
  /** Timestamp of the last real hertzfreerider fetch, not of this app read. */
  fetchedAt: number | null;
  /** Earliest epoch ms when the worker will allow another real fetch. */
  nextAllowedAt: number | null;
};

function isRouteOffer(value: unknown): value is RouteOffer {
  if (!value || typeof value !== 'object') return false;
  const route = value as Partial<RouteOffer>;
  return (
    typeof route.id === 'number' &&
    !!route.pickupLocation &&
    !!route.returnLocation &&
    typeof route.availableAt === 'string'
  );
}

/**
 * Read the worker's cached feed. Manual checks hit the worker's throttled
 * /poll-now endpoint; no hertzfreerider request is made from the device.
 * The returned fetchedAt is the worker's last real hertz fetch time, so
 * cache reads never make the UI timestamp look newer. nextAllowedAt drives
 * the cooldown countdown shown in the routes tab.
 */
export async function fetchWorkerRoutes(options?: {
  force?: boolean;
  signal?: AbortSignal;
}): Promise<WorkerRoutesResult> {
  const payload = options?.force
    ? await post<WorkerRoutesPayload>('/poll-now', {}, options?.signal)
    : await get<WorkerRoutesPayload>('/routes', options?.signal);

  const routes = Array.isArray(payload.routes) ? payload.routes.filter(isRouteOffer) : [];
  const fetchedAt = Number(payload.fetchedAt);
  const nextAllowedAt = Number(payload.nextAllowedAt);
  return {
    routes: routes.sort((a, b) => a.availableAt.localeCompare(b.availableAt)),
    fetchedAt: Number.isFinite(fetchedAt) && fetchedAt > 0 ? fetchedAt : null,
    nextAllowedAt: Number.isFinite(nextAllowedAt) && nextAllowedAt > 0 ? nextAllowedAt : null,
  };
}

type WorkerLocationsPayload = {
  locations?: unknown;
  fetchedAt?: unknown;
  nextAllowedAt?: unknown;
};

export type WorkerLocationsResult = {
  locations: FreerideLocation[];
  /** Timestamp of the worker's last real hertzfreerider locations fetch. */
  fetchedAt: number | null;
  /** Earliest epoch ms when the worker will allow another real fetch. */
  nextAllowedAt: number | null;
};

function isFreerideLocation(value: unknown): value is FreerideLocation {
  if (!value || typeof value !== 'object') return false;
  const location = value as Partial<FreerideLocation>;
  return typeof location.name === 'string' && typeof location.tracCode === 'string';
}

/**
 * Read the worker-owned store list. Devices keep a seven-day local copy, so
 * this normally returns the cached list without any hertzfreerider request.
 */
export async function fetchWorkerLocations(): Promise<WorkerLocationsResult> {
  const { payload } = await workerFetch<WorkerLocationsPayload>('/locations', {
    timeoutMs: 10000,
  });

  const locations = Array.isArray(payload.locations)
    ? payload.locations.filter(isFreerideLocation).map((location) => ({
        name: location.name,
        tracCode: location.tracCode,
        country: typeof location.country === 'string' ? location.country : '',
        city: typeof location.city === 'string' ? location.city : null,
      }))
    : [];
  const fetchedAt = Number(payload.fetchedAt);
  const nextAllowedAt = Number(payload.nextAllowedAt);
  return {
    locations,
    fetchedAt: Number.isFinite(fetchedAt) && fetchedAt > 0 ? fetchedAt : null,
    nextAllowedAt: Number.isFinite(nextAllowedAt) && nextAllowedAt > 0 ? nextAllowedAt : null,
  };
}

/** Read worker-owned history deltas. No history is stored on the device. */
export async function fetchWorkerRouteHistory(
  since = 0,
  signal?: AbortSignal,
): Promise<RouteHistoryRecord[]> {
  if (!(await readWorkerUrl())) return [];
  const query = since > 0 ? `?since=${Math.floor(since)}` : '';
  const payload = await get<{ history?: unknown }>(`/history${query}`, signal);
  const records = Array.isArray(payload.history)
    ? payload.history.filter(
        (record: RouteHistoryRecord) => record && typeof record.id === 'number',
      )
    : [];
  return historyRecords(records);
}

/** Realtime worker + Hertz traffic events for the Settings log view. */
export async function fetchWorkerTrafficLogs(since = 0, signal?: AbortSignal) {
  const query = since > 0 ? `?since=${Math.floor(since)}` : '';
  const payload = await get<{
    logs?: WorkerTrafficEntry[];
    latestId?: number;
    serverTime?: number;
    stats?: unknown;
  }>(`/logs${query}`, signal);
  return {
    logs: Array.isArray(payload.logs) ? payload.logs : [],
    latestId: Number(payload.latestId) || 0,
    serverTime: Number(payload.serverTime) || Date.now(),
    stats: normalizeWorkerTrafficStats(payload.stats),
  };
}

async function readCachedSessions(): Promise<FreeriderSession[]> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as FreeriderSession[]) : [];
  } catch {
    return [];
  }
}

async function writeCachedSessions(sessions: FreeriderSession[]) {
  try {
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(sessions));
  } catch {}
}

export async function loadFreeriderSessions(token: string): Promise<FreeriderSession[]> {
  try {
    const payload = await post<{ sessions: FreeriderSession[] }>('/status', { token });
    const sessions = Array.isArray(payload.sessions) ? payload.sessions : [];
    await writeCachedSessions(sessions);
    return sessions.filter((session) => session.expiresAt > Date.now());
  } catch {
    const cached = await readCachedSessions();
    return cached.filter((session) => session.expiresAt > Date.now());
  }
}

export async function startFreeriderSession(input: StartInput): Promise<FreeriderSession> {
  const payload = await post<{ session: FreeriderSession }>('/start', {
    ...input,
    locale: input.locale === 'sv' ? 'sv' : 'en',
    pollSeconds: SESSION_POLL_SECONDS,
  });
  const sessions = await readCachedSessions();
  await writeCachedSessions([...sessions.filter((s) => s.id !== payload.session.id), payload.session]);
  return payload.session;
}

export async function stopFreeriderSession(token: string, id: string): Promise<void> {
  await post('/stop', { token, id });
  const sessions = await readCachedSessions();
  await writeCachedSessions(sessions.filter((session) => session.id !== id));
}

export async function readSelectedDuration() {
  try {
    const raw = await AsyncStorage.getItem(DURATION_KEY);
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_DURATION_MINUTES;
  } catch {
    return DEFAULT_DURATION_MINUTES;
  }
}

export async function writeSelectedDuration(minutes: number) {
  try {
    await AsyncStorage.setItem(DURATION_KEY, String(minutes));
  } catch {}
}

export function formatDurationLabel(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours}h` : `${hours}h`;
}

export function formatRemaining(expiresAt: number, now: number) {
  const minutes = Math.max(0, Math.ceil((expiresAt - now) / 60_000));
  if (minutes < 60) return translate('{{duration}} left', { duration: `${minutes}m` });
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const duration = rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
  return translate('{{duration}} left', { duration });
}
