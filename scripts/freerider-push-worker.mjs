#!/usr/bin/env node
/**
 * Single-device Freerider push worker with multiple on-demand listeners.
 *
 * The worker exposes a small HTTP control API so the app can start/stop
 * From/To listeners with an expiry. One feed poll serves all active sessions.
 * The app reads the worker's cached feed instead of calling hertzfreerider
 * directly, so all public traffic originates from this one host.
 */

import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { readFile, unlink, writeFile } from 'node:fs/promises';

import { sendPushNotification, webPushPublicKey } from './lib/push-sender.mjs';

const API_URL = 'https://hertzfreerider.se/api/transport-routes/';
const LOCATIONS_URL = 'https://hertzfreerider.se/api/locations/';
const SITE_URL = 'https://hertzfreerider.se/';
const DEFAULT_POLL_SECONDS = clampSeconds(process.env.POLL_SECONDS ?? 60);
const ROUTE_REFRESH_SECONDS = clampSeconds(process.env.ROUTE_REFRESH_SECONDS ?? DEFAULT_POLL_SECONDS);
const DEFAULT_LOCATIONS_REFRESH_SECONDS = 7 * 24 * 60 * 60;
const LOCATIONS_REFRESH_SECONDS = clampLongSeconds(
  process.env.LOCATIONS_REFRESH_SECONDS ?? DEFAULT_LOCATIONS_REFRESH_SECONDS,
  DEFAULT_LOCATIONS_REFRESH_SECONDS,
);
const MAX_BACKOFF_SECONDS = clampSeconds(process.env.MAX_BACKOFF_SECONDS ?? 600);
const SESSIONS_FILE = process.env.SESSIONS_FILE ?? './.freerider-sessions.json';
const HISTORY_FILE = process.env.HISTORY_FILE ?? './.freerider-history.json';
const CONTROL_HOST = process.env.CONTROL_HOST ?? '0.0.0.0';
const CONTROL_PORT = Number(process.env.CONTROL_PORT ?? 8787);
const WORKER_TOKEN = (process.env.WORKER_TOKEN ?? process.env.KERODI_WORKER_TOKEN ?? '').trim();
const TRAFFIC_LOG_FILE = process.env.TRAFFIC_LOG_FILE ?? './.freerider-traffic-log.json';
const STATE_DIR = dirname(TRAFFIC_LOG_FILE);
const TRAFFIC_STATS_FILE =
  process.env.TRAFFIC_STATS_FILE ?? `${STATE_DIR}/.freerider-traffic-stats.json`;
const TRAFFIC_STATS_DAYS = Math.min(
  365,
  Math.max(7, Number(process.env.TRAFFIC_STATS_DAYS) || 30),
);
const PID_FILE = process.env.WORKER_PID_FILE ?? `${STATE_DIR}/freerider-worker.pid`;
const WORKER_ALERTS_FILE =
  process.env.WORKER_ALERTS_FILE ?? `${STATE_DIR}/worker-alerts.json`;
const TRAFFIC_LOG_LIMIT = Math.min(
  1000,
  Math.max(50, Number(process.env.TRAFFIC_LOG_LIMIT) || 500),
);
const TRAFFIC_STATS_MAX_EVENTS = 40;

let sessionsCache;
let historyCache;
let firstPollWithSessions = true;

let latestRoutes = [];
let lastFetchAt = 0;
let lastProcessedFetchAt = 0;
let nextFetchAt = 0;
let consecutiveFailures = 0;
// Concurrent app reads and the poll loop share one fetch, and therefore one
// history reconciliation. This also avoids racing writes to HISTORY_FILE.
let routesFetchInFlight = null;

let latestLocations = [];
let lastLocationsFetchAt = 0;
let nextLocationsFetchAt = 0;
let consecutiveLocationFailures = 0;
const LOCATION_COLLATOR = new Intl.Collator('sv-SE', { sensitivity: 'accent', usage: 'sort' });

let trafficLog = [];
let nextTrafficLogId = 1;
let trafficLogWriteTimer;
let trafficStats = emptyTrafficStats();
let trafficStatsWriteTimer;
let lastLogsCall = null;

function clampSeconds(value) {
  const number = Number(value);
  return Math.min(3600, Math.max(1, Number.isFinite(number) ? Math.round(number) : 10));
}

/** Longer TTLs such as the rarely changing store list (60s…30 days). */
function clampLongSeconds(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return fallback;
  return Math.min(30 * 24 * 60 * 60, Math.max(60, Math.round(number)));
}

function clampMinutes(value) {
  const number = Number(value);
  return Math.min(60 * 24, Math.max(1, Number.isFinite(number) ? Math.round(number) : 60));
}

/** Worker and host memory snapshot for /health. Host fields need /proc/meminfo. */
async function readMemorySnapshot() {
  const usage = process.memoryUsage();
  const snapshot = {
    workerRssMiB: Math.round(usage.rss / (1024 * 1024)),
    workerHeapUsedMiB: Math.round(usage.heapUsed / (1024 * 1024)),
    hostTotalMiB: null,
    hostAvailableMiB: null,
  };
  try {
    const meminfo = await readFile('/proc/meminfo', 'utf8');
    const total = /^MemTotal:\s+(\d+)\s+kB/m.exec(meminfo);
    const available = /^MemAvailable:\s+(\d+)\s+kB/m.exec(meminfo);
    if (total) snapshot.hostTotalMiB = Math.round(Number(total[1]) / 1024);
    if (available) snapshot.hostAvailableMiB = Math.round(Number(available[1]) / 1024);
  } catch {}
  return snapshot;
}

/** Bounded, sanitized shared log for host/worker traffic only. */
function recordTraffic(entry) {
  const record = {
    id: nextTrafficLogId++,
    at: entry.at ?? Date.now(),
    from: entry.from,
    to: entry.to,
    event: entry.event,
    status: entry.status ?? 'success',
    detail: entry.detail || undefined,
    requestId: entry.requestId || undefined,
    durationMs: entry.durationMs ?? undefined,
    httpStatus: entry.httpStatus ?? undefined,
    bytes: Number.isFinite(Number(entry.bytes))
      ? Math.max(0, Math.floor(Number(entry.bytes)))
      : undefined,
  };
  trafficLog.push(record);
  if (trafficLog.length > TRAFFIC_LOG_LIMIT) {
    trafficLog.splice(0, trafficLog.length - TRAFFIC_LOG_LIMIT);
  }
  if (record.to === 'hertzfreerider') recordTrafficStats(record);
  scheduleTrafficLogWrite();
  return record;
}

function emptyTrafficStats() {
  return { version: 1, days: {} };
}

function emptyTrafficStatsDay() {
  return { total: 0, success: 0, failure: 0, skipped: 0, bytes: null, events: {} };
}

function twoDigits(value) {
  return String(value).padStart(2, '0');
}

function trafficDayKey(at) {
  const date = new Date(at);
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

function pruneTrafficStats() {
  const cutoff = Date.now() - TRAFFIC_STATS_DAYS * 24 * 60 * 60 * 1000;
  for (const day of Object.keys(trafficStats.days)) {
    const at = Date.parse(`${day}T00:00:00`);
    if (!Number.isFinite(at) || at < cutoff) delete trafficStats.days[day];
  }
}

/** Persist daily Hertz counters separately from the bounded raw log. */
function recordTrafficStats(entry, { schedule = true } = {}) {
  const day = trafficDayKey(entry.at ?? Date.now());
  const bucket = trafficStats.days[day] ?? emptyTrafficStatsDay();
  bucket.total += 1;
  if (entry.status === 'failure') bucket.failure += 1;
  else if (entry.status === 'skipped') bucket.skipped += 1;
  else bucket.success += 1;
  const entryBytes = Number(entry.bytes);
  if (Number.isFinite(entryBytes)) {
    bucket.bytes = (bucket.bytes ?? 0) + Math.max(0, Math.floor(entryBytes));
  }
  const event = String(entry.event || 'Unknown').slice(0, 120);
  bucket.events[event] = (bucket.events[event] ?? 0) + 1;
  if (Object.keys(bucket.events).length > TRAFFIC_STATS_MAX_EVENTS) {
    const keep = Object.entries(bucket.events)
      .sort((a, b) => b[1] - a[1])
      .slice(0, TRAFFIC_STATS_MAX_EVENTS);
    bucket.events = Object.fromEntries(keep);
  }
  trafficStats.days[day] = bucket;
  pruneTrafficStats();
  if (schedule) scheduleTrafficStatsWrite();
}

function scheduleTrafficStatsWrite() {
  if (trafficStatsWriteTimer) return;
  trafficStatsWriteTimer = setTimeout(async () => {
    trafficStatsWriteTimer = undefined;
    try {
      await writeFile(TRAFFIC_STATS_FILE, JSON.stringify(trafficStats));
    } catch (error) {
      console.error(
        `Traffic stats write failed: ${error instanceof Error ? error.message : error}`,
      );
    }
  }, 500);
}

function normalizeTrafficStats(value) {
  const days = {};
  const sourceDays =
    value && typeof value === 'object' && value.days && typeof value.days === 'object'
      ? value.days
      : {};
  for (const [day, raw] of Object.entries(sourceDays)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !raw || typeof raw !== 'object') continue;
    const success = Math.max(0, Math.floor(Number(raw.success) || 0));
    const failure = Math.max(0, Math.floor(Number(raw.failure) || 0));
    const skipped = Math.max(0, Math.floor(Number(raw.skipped) || 0));
    const rawBytes = Number(raw.bytes);
    const bytes =
      raw.bytes === null || raw.bytes === undefined || !Number.isFinite(rawBytes)
        ? null
        : Math.max(0, Math.floor(rawBytes));
    const events = {};
    if (raw.events && typeof raw.events === 'object' && !Array.isArray(raw.events)) {
      for (const [event, count] of Object.entries(raw.events).slice(
        0,
        TRAFFIC_STATS_MAX_EVENTS,
      )) {
        const eventCount = Math.max(0, Math.floor(Number(count) || 0));
        if (eventCount > 0) events[String(event).slice(0, 120)] = eventCount;
      }
    }
    days[day] = {
      total: Math.max(
        success + failure + skipped,
        Math.floor(Number(raw.total) || 0),
      ),
      success,
      failure,
      skipped,
      bytes,
      events,
    };
  }
  return { version: 1, days };
}

async function loadTrafficStats() {
  let loaded = false;
  try {
    trafficStats = normalizeTrafficStats(
      JSON.parse(await readFile(TRAFFIC_STATS_FILE, 'utf8')),
    );
    loaded = Object.keys(trafficStats.days).length > 0;
  } catch {}
  if (loaded) {
    pruneTrafficStats();
    if (Object.keys(trafficStats.days).length > 0) return;
  }

  // First run after an upgrade: seed today's counters from the retained log.
  trafficStats = emptyTrafficStats();
  for (const entry of trafficLog) {
    if (entry.to === 'hertzfreerider') {
      recordTrafficStats(entry, { schedule: false });
    }
  }
  if (Object.keys(trafficStats.days).length > 0) scheduleTrafficStatsWrite();
}

async function flushTrafficFiles() {
  if (trafficLogWriteTimer) {
    clearTimeout(trafficLogWriteTimer);
    trafficLogWriteTimer = undefined;
  }
  if (trafficStatsWriteTimer) {
    clearTimeout(trafficStatsWriteTimer);
    trafficStatsWriteTimer = undefined;
  }
  await Promise.allSettled([
    writeFile(TRAFFIC_LOG_FILE, JSON.stringify(trafficLog)),
    writeFile(TRAFFIC_STATS_FILE, JSON.stringify(trafficStats)),
  ]);
}

function lastTrafficDayKeys(count, now = Date.now()) {
  const today = new Date(now);
  const keys = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - offset,
    );
    keys.push(trafficDayKey(date.getTime()));
  }
  return keys;
}

function buildTrafficStats(now = Date.now()) {
  const days = lastTrafficDayKeys(7, now).map((day) => {
    const bucket = trafficStats.days[day] ?? emptyTrafficStatsDay();
    return { day, ...bucket, events: { ...bucket.events } };
  });
  const logBytes = Buffer.byteLength(JSON.stringify(trafficLog));
  return {
    generatedAt: now,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    today: days[days.length - 1],
    days,
    log: {
      entries: trafficLog.length,
      limit: TRAFFIC_LOG_LIMIT,
      bytes: logBytes,
      averageBytes: trafficLog.length ? Math.round(logBytes / trafficLog.length) : 0,
    },
    lastCall: lastLogsCall,
  };
}

function scheduleTrafficLogWrite() {
  if (trafficLogWriteTimer) return;
  trafficLogWriteTimer = setTimeout(async () => {
    trafficLogWriteTimer = undefined;
    try {
      await writeFile(TRAFFIC_LOG_FILE, JSON.stringify(trafficLog));
    } catch (error) {
      console.error(`Traffic log write failed: ${error instanceof Error ? error.message : error}`);
    }
  }, 250);
}

async function loadTrafficLog() {
  try {
    const parsed = JSON.parse(await readFile(TRAFFIC_LOG_FILE, 'utf8'));
    if (!Array.isArray(parsed)) return;
    // This file is shared by every device, so keep only host/worker events.
    // Older workers also stored app requests here; rewrite the file once to
    // remove that per-device traffic from the shared log.
    const kept = parsed
      .filter(
        (entry) =>
          entry &&
          Number.isFinite(entry.id) &&
          Number.isFinite(entry.at) &&
          typeof entry.event === 'string' &&
          (entry.from === 'host' || entry.from === 'worker'),
      )
      .slice(-TRAFFIC_LOG_LIMIT);
    if (kept.length !== parsed.length) {
      try {
        await writeFile(TRAFFIC_LOG_FILE, JSON.stringify(kept));
      } catch (error) {
        console.error(
          `Traffic log cleanup failed: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
    trafficLog = kept;
    nextTrafficLogId =
      trafficLog.reduce((max, entry) => Math.max(max, entry.id), 0) + 1;
  } catch {}
}

/** Tokens registered for worker-down/recovery pushes, plus watchdog state. */
async function readWorkerAlerts() {
  try {
    const parsed = JSON.parse(await readFile(WORKER_ALERTS_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return emptyWorkerAlerts();
    const value = parsed;
    return {
      tokens: Array.isArray(value.tokens)
        ? value.tokens.filter((token) => typeof token === 'string').slice(0, 100)
        : [],
      downSince: Number.isFinite(value.downSince) ? value.downSince : null,
      notifiedDown: value.notifiedDown === true,
    };
  } catch {
    return emptyWorkerAlerts();
  }
}

function emptyWorkerAlerts() {
  return { tokens: [], downSince: null, notifiedDown: false };
}

async function writeWorkerAlerts(state) {
  await writeFile(WORKER_ALERTS_FILE, JSON.stringify(state));
}

async function updateAlertToken(token, enabled) {
  const cleanToken = typeof token === 'string' ? token.trim().slice(0, 8192) : '';
  if (!cleanToken) throw new Error('token is required');
  const state = await readWorkerAlerts();
  const tokens = enabled
    ? [...new Set([...state.tokens, cleanToken])].slice(-100)
    : state.tokens.filter((value) => value !== cleanToken);
  await writeWorkerAlerts({ ...state, tokens });
  return tokens.length;
}

function foldText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[àáâãäå]/g, 'a')
    .replace(/[èéêë]/g, 'e')
    .replace(/[ìíîï]/g, 'i')
    .replace(/[òóôõöøœ]/g, 'o')
    .replace(/[ùúûü]/g, 'u')
    .replace(/[ýÿ]/g, 'y')
    .replace(/[çć]/g, 'c')
    .replace(/[ñń]/g, 'n')
    .replace(/æ/g, 'ae')
    .trim();
}

function matchesLocationQuery(location, query) {
  const needle = foldText(query);
  if (!needle) return true;
  const haystack = foldText(
    `${location?.name ?? ''} ${location?.city ?? ''} ${location?.country ?? ''} ${location?.tracCode ?? ''}`,
  );
  return haystack.includes(needle);
}

function normalizeRoutes(groups) {
  const routes = [];
  for (const group of groups) {
    for (const route of group.routes ?? []) {
      if (!route?.pickupLocation || !route?.returnLocation) continue;
      routes.push({
        ...route,
        pickupName: route.pickupLocation.name?.trim() || group.pickupLocationName || 'Unknown pickup',
        returnName: route.returnLocation.name?.trim() || group.returnLocationName || 'Unknown return',
        country: route.pickupLocation.country ?? '',
      });
    }
  }
  return routes.sort((a, b) =>
    String(a.availableAt ?? '').localeCompare(String(b.availableAt ?? '')),
  );
}

function buildRouteUrl() {
  return SITE_URL;
}

async function fetchRoutes() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15 * 1000);
  const startedAt = Date.now();
  try {
    const response = await fetch(API_URL, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const text = await response.text();
    const bytes = Buffer.byteLength(text);
    if (!response.ok) {
      const error = new Error(`Feed returned ${response.status}`);
      error.status = response.status;
      error.bytes = bytes;
      const retryAfter = Number(response.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) error.retryAfter = retryAfter;
      throw error;
    }
    let routes;
    try {
      routes = normalizeRoutes(JSON.parse(text));
    } catch (error) {
      if (error && typeof error === 'object') error.bytes = bytes;
      throw error;
    }
    recordTraffic({
      from: 'worker',
      to: 'hertzfreerider',
      event: 'GET /api/transport-routes/',
      status: 'success',
      detail: `${response.status} · ${routes.length} routes`,
      httpStatus: response.status,
      durationMs: Date.now() - startedAt,
      bytes,
    });
    return routes;
  } catch (error) {
    recordTraffic({
      from: 'worker',
      to: 'hertzfreerider',
      event: 'GET /api/transport-routes/',
      status: 'failure',
      detail: error instanceof Error ? error.message : 'Feed request failed',
      httpStatus: error?.status,
      durationMs: Date.now() - startedAt,
      bytes: error?.bytes,
    });
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchLocations() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15 * 1000);
  const startedAt = Date.now();
  try {
    const response = await fetch(LOCATIONS_URL, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const text = await response.text();
    const bytes = Buffer.byteLength(text);
    if (!response.ok) {
      const error = new Error(`Locations returned ${response.status}`);
      error.status = response.status;
      error.bytes = bytes;
      const retryAfter = Number(response.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) error.retryAfter = retryAfter;
      throw error;
    }
    let payload;
    try {
      payload = JSON.parse(text);
    } catch (error) {
      if (error && typeof error === 'object') error.bytes = bytes;
      throw error;
    }
    if (!Array.isArray(payload)) {
      const error = new Error('Locations response was not a list');
      error.bytes = bytes;
      throw error;
    }

    const byName = new Map();
    for (const item of payload) {
      if (!item?.name || !item.tracCode) continue;
      const name = String(item.name);
      if (!byName.has(name)) {
        byName.set(name, {
          name,
          tracCode: String(item.tracCode),
          country: String(item.country ?? ''),
          city: item.city ? String(item.city) : null,
        });
      }
    }
    const locations = [...byName.values()].sort((a, b) =>
      LOCATION_COLLATOR.compare(a.name, b.name),
    );
    recordTraffic({
      from: 'worker',
      to: 'hertzfreerider',
      event: 'GET /api/locations/',
      status: 'success',
      detail: `${response.status} · ${locations.length} stores`,
      httpStatus: response.status,
      durationMs: Date.now() - startedAt,
      bytes,
    });
    return locations;
  } catch (error) {
    recordTraffic({
      from: 'worker',
      to: 'hertzfreerider',
      event: 'GET /api/locations/',
      status: 'failure',
      detail: error instanceof Error ? error.message : 'Locations request failed',
      httpStatus: error?.status,
      durationMs: Date.now() - startedAt,
      bytes: error?.bytes,
    });
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function jitterSeconds(seconds) {
  if (seconds <= 2) return seconds;
  return Math.max(2, seconds * (0.9 + Math.random() * 0.2));
}

function handleFeedFailure(error) {
  consecutiveFailures += 1;
  const retryAfter = Number(error?.retryAfter);
  const exponential = Math.min(
    MAX_BACKOFF_SECONDS,
    30 * 2 ** Math.min(consecutiveFailures - 1, 5),
  );
  const delay = Math.max(
    ROUTE_REFRESH_SECONDS,
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : exponential,
  );
  nextFetchAt = Date.now() + delay * 1000;
  console.error(
    `Feed poll failed: ${error instanceof Error ? error.message : error}; backing off ${delay}s`,
  );
  return delay;
}

/** Earliest epoch ms when another real feed fetch is allowed. */
function feedNextAllowedAt() {
  const throttleUntil = lastFetchAt ? lastFetchAt + ROUTE_REFRESH_SECONDS * 1000 : 0;
  return Math.max(nextFetchAt, throttleUntil);
}

/**
 * Fetch at most once per ROUTE_REFRESH_SECONDS. Scheduled polls, Start
 * baselines, and manual checks share this throttle, so hertz sees one steady
 * client. Normal app reads use the cached feed without calling this.
 *
 * History is reconciled here, on every real fetch, rather than inside the
 * listener poll loop. That keeps HISTORY_FILE current even when no push
 * listener is active. Reappearance IDs are returned so the poll loop can
 * still turn them into alerts when listeners are present.
 */
async function ensureFreshRoutes() {
  if (routesFetchInFlight) return routesFetchInFlight;
  const pending = (async () => {
    if (Date.now() < nextFetchAt) {
      recordTraffic({
        from: 'worker',
        to: 'hertzfreerider',
        event: 'Feed fetch skipped',
        status: 'skipped',
        detail: `Backoff until ${new Date(nextFetchAt).toLocaleTimeString()}`,
      });
      return { routes: latestRoutes, fetchedAt: lastFetchAt, refreshed: false };
    }
    if (lastFetchAt && Date.now() - lastFetchAt < ROUTE_REFRESH_SECONDS * 1000) {
      recordTraffic({
        from: 'worker',
        to: 'hertzfreerider',
        event: 'Feed fetch skipped',
        status: 'skipped',
        detail: `${ROUTE_REFRESH_SECONDS}s throttle`,
      });
      return { routes: latestRoutes, fetchedAt: lastFetchAt, refreshed: false };
    }

    try {
      const routes = await fetchRoutes();
      latestRoutes = routes;
      lastFetchAt = Date.now();
      consecutiveFailures = 0;
      nextFetchAt = 0;

      // A history write must never make a successful feed read fail.
      let history = null;
      let reappearedIds = new Set();
      try {
        ({ history, reappearedIds } = await reconcileHistory(routes, lastFetchAt));
      } catch (error) {
        console.error(
          `History reconcile failed: ${error instanceof Error ? error.message : error}`,
        );
      }
      return { routes, fetchedAt: lastFetchAt, refreshed: true, history, reappearedIds };
    } catch (error) {
      handleFeedFailure(error);
      return { routes: latestRoutes, fetchedAt: lastFetchAt, refreshed: false };
    }
  })();
  routesFetchInFlight = pending;
  try {
    return await pending;
  } finally {
    if (routesFetchInFlight === pending) routesFetchInFlight = null;
  }
}

/** Earliest epoch ms when another real locations fetch is allowed. */
function locationsNextAllowedAt() {
  // During failure backoff that is the next chance to retry; otherwise the
  // long normal TTL controls. Using max() here would hide short retries.
  if (Date.now() < nextLocationsFetchAt) return nextLocationsFetchAt;
  return lastLocationsFetchAt
    ? lastLocationsFetchAt + LOCATIONS_REFRESH_SECONDS * 1000
    : 0;
}

/** The store list changes rarely, so all devices share one long-lived copy. */
async function ensureFreshLocations() {
  if (Date.now() < nextLocationsFetchAt) {
    recordTraffic({
      from: 'worker',
      to: 'hertzfreerider',
      event: 'Locations fetch skipped',
      status: 'skipped',
      detail: `Backoff until ${new Date(nextLocationsFetchAt).toLocaleTimeString()}`,
    });
    return {
      locations: latestLocations,
      fetchedAt: lastLocationsFetchAt,
      refreshed: false,
    };
  }
  if (
    lastLocationsFetchAt &&
    Date.now() - lastLocationsFetchAt < LOCATIONS_REFRESH_SECONDS * 1000
  ) {
    recordTraffic({
      from: 'worker',
      to: 'hertzfreerider',
      event: 'Locations fetch skipped',
      status: 'skipped',
      detail: `${LOCATIONS_REFRESH_SECONDS}s throttle`,
    });
    return {
      locations: latestLocations,
      fetchedAt: lastLocationsFetchAt,
      refreshed: false,
    };
  }

  try {
    const locations = await fetchLocations();
    latestLocations = locations;
    lastLocationsFetchAt = Date.now();
    consecutiveLocationFailures = 0;
    nextLocationsFetchAt = 0;
    return { locations, fetchedAt: lastLocationsFetchAt, refreshed: true };
  } catch (error) {
    consecutiveLocationFailures += 1;
    const retryAfter = Number(error?.retryAfter);
    const exponential = Math.min(
      MAX_BACKOFF_SECONDS,
      30 * 2 ** Math.min(consecutiveLocationFailures - 1, 5),
    );
    const delay = Math.max(
      60,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : exponential,
    );
    nextLocationsFetchAt = Date.now() + delay * 1000;
    console.error(
      `Locations fetch failed: ${error instanceof Error ? error.message : error}; backing off ${delay}s`,
    );
    return {
      locations: latestLocations,
      fetchedAt: lastLocationsFetchAt,
      refreshed: false,
    };
  }
}

function locationSearchText(location) {
  return foldText(
    `${location?.name ?? ''} ${location?.city ?? ''} ${location?.country ?? ''} ${location?.tracCode ?? ''}`,
  );
}

function cityName(location) {
  return location?.city?.trim() || location?.name?.trim() || 'Unknown';
}

function historyRouteFields(route) {
  return {
    id: route.id,
    transportOfferId: route.transportOfferId,
    pickupName: route.pickupName,
    returnName: route.returnName,
    fromCity: cityName(route.pickupLocation),
    toCity: cityName(route.returnLocation),
    fromSearchText: locationSearchText(route.pickupLocation),
    toSearchText: locationSearchText(route.returnLocation),
    country: route.pickupLocation.country ?? '',
    distance: route.distance,
    travelTime: route.travelTime,
    availableAt: route.availableAt,
    latestReturn: route.latestReturn,
    expireTime: route.expireTime,
    carModel: route.carModel,
  };
}

function makeHistoryRecord(route, now, countsTowardPatterns) {
  return {
    ...historyRouteFields(route),
    discoveredAt: now,
    firstSeenAt: now,
    lastSeenAt: now,
    updatedAt: now,
    status: 'active',
    countsTowardPatterns,
    transitions: countsTowardPatterns
      ? [{ at: now, status: 'active', kind: 'detected' }]
      : [],
    reappearanceCount: 0,
    totalUnavailableMs: 0,
  };
}

function historyIsExpired(record, now) {
  const timestamp = Date.parse(record.expireTime);
  return Number.isFinite(timestamp) && now >= timestamp;
}

function historyStatusFor(present, expireTime, now) {
  if (present) return 'active';
  return historyIsExpired({ expireTime }, now) ? 'expired' : 'unavailable';
}

function applyHistoryTransition(record, status, now) {
  if (record.status === status) return record;

  const kind =
    status === 'active'
      ? record.transitions?.length
        ? 'available-again'
        : 'detected'
      : status;

  let reappearanceCount = record.reappearanceCount ?? 0;
  let totalUnavailableMs = record.totalUnavailableMs ?? 0;
  let lastUnavailableAt = record.lastUnavailableAt;
  let lastReappearedAt = record.lastReappearedAt;

  if (status === 'active') {
    if (lastUnavailableAt) {
      totalUnavailableMs += Math.max(0, now - lastUnavailableAt);
      lastUnavailableAt = undefined;
    }
    if (kind === 'available-again') {
      reappearanceCount += 1;
      lastReappearedAt = now;
    }
  } else if (record.status === 'active') {
    lastUnavailableAt = now;
  }

  const transitions = [
    ...(Array.isArray(record.transitions) ? record.transitions : []),
    { at: now, status, kind },
  ];

  return {
    ...record,
    status,
    disappearedAt: status === 'active' ? undefined : record.disappearedAt ?? now,
    transitions,
    reappearanceCount,
    totalUnavailableMs,
    lastUnavailableAt,
    lastReappearedAt,
    updatedAt: now,
  };
}

async function readHistory() {
  if (historyCache) return historyCache;
  try {
    const parsed = JSON.parse(await readFile(HISTORY_FILE, 'utf8'));
    historyCache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    historyCache = {};
  }
  return historyCache;
}

async function writeHistory(history) {
  await writeFile(HISTORY_FILE, JSON.stringify(history, null, 2), 'utf8');
  historyCache = history;
}

async function reconcileHistory(routes, now) {
  const history = await readHistory();
  const baseline = Object.keys(history).length === 0;
  const currentIds = new Set(routes.map((route) => route.id));
  const reappearedIds = new Set();
  let changed = false;

  for (const route of routes) {
    const key = String(route.id);
    const existing = history[key];
    if (!existing) {
      history[key] = makeHistoryRecord(route, now, !baseline);
      changed = true;
      continue;
    }

    const refreshed = {
      ...existing,
      ...historyRouteFields(route),
      firstSeenAt: existing.firstSeenAt ?? existing.discoveredAt ?? now,
      discoveredAt: existing.discoveredAt ?? now,
      lastSeenAt: now,
      updatedAt: now,
    };
    const updated = applyHistoryTransition(refreshed, 'active', now);
    if (updated !== refreshed && updated.transitions.length > refreshed.transitions.length) {
      reappearedIds.add(route.id);
    }
    history[key] = updated;
    changed = true;
  }

  // Re-check inactive rows too, so unavailable becomes expired once expireTime passes.
  for (const [key, record] of Object.entries(history)) {
    const nextStatus = historyStatusFor(currentIds.has(record.id), record.expireTime, now);
    const updated = applyHistoryTransition(record, nextStatus, now);
    if (updated !== record) {
      history[key] = updated;
      changed = true;
    }
  }

  if (changed) await writeHistory(history);
  return { history, reappearedIds };
}

async function readSessions() {
  if (sessionsCache) return sessionsCache;
  try {
    const parsed = JSON.parse(await readFile(SESSIONS_FILE, 'utf8'));
    sessionsCache = Array.isArray(parsed)
      ? parsed.filter((session) => session && typeof session.id === 'string')
      : [];
  } catch {
    sessionsCache = [];
  }
  return sessionsCache;
}

async function writeSessions(sessions) {
  sessionsCache = sessions;
  await writeFile(SESSIONS_FILE, JSON.stringify(sessions, null, 2), 'utf8');
}

function pruneSessions(sessions) {
  const now = Date.now();
  return sessions.filter((session) => Number(session.expiresAt) > now);
}

function publicSession(session) {
  return {
    id: session.id,
    from: session.from,
    to: session.to,
    excludeCountry: session.excludeCountry ?? '',
    pollSeconds: session.pollSeconds,
    durationMinutes: session.durationMinutes,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
  };
}

async function startSession(input) {
  const token = typeof input.token === 'string' ? input.token.trim() : '';
  if (!token) throw new Error('token is required');

  const from = typeof input.from === 'string' ? input.from.trim() : '';
  const to = typeof input.to === 'string' ? input.to.trim() : '';
  const excludeCountry =
    typeof input.excludeCountry === 'string' ? input.excludeCountry.trim().toUpperCase() : '';
  const durationMinutes = clampMinutes(input.durationMinutes ?? 60);
  const pollSeconds = clampSeconds(input.pollSeconds ?? DEFAULT_POLL_SECONDS);

  // Baseline at start so existing routes never produce an immediate alert.
  // Reuse the worker cache or throttle a fresh fetch through ensureFreshRoutes.
  const baseline = await ensureFreshRoutes();
  const currentIds = baseline.routes.map((route) => route.id);
  const now = Date.now();
  const sessions = pruneSessions(await readSessions());
  const expiresAt = now + durationMinutes * 60 * 1000;

  const existing = sessions.find(
    (session) =>
      session.token === token &&
      foldText(session.from) === foldText(from) &&
      foldText(session.to) === foldText(to),
  );

  if (existing) {
    existing.durationMinutes = durationMinutes;
    existing.pollSeconds = pollSeconds;
    existing.expiresAt = expiresAt;
    existing.excludeCountry = excludeCountry;
    existing.seenRouteIds = currentIds;
    if (!Array.isArray(existing.notifiedReappearanceKeys)) {
      existing.notifiedReappearanceKeys = [];
    }
    await writeSessions(sessions);
    return publicSession(existing);
  }

  const session = {
    id: randomUUID(),
    token,
    from,
    to,
    excludeCountry,
    durationMinutes,
    pollSeconds,
    createdAt: now,
    expiresAt,
    seenRouteIds: currentIds,
    notifiedReappearanceKeys: [],
  };
  sessions.push(session);
  await writeSessions(sessions);
  return publicSession(session);
}

async function stopSession(input) {
  const token = typeof input.token === 'string' ? input.token.trim() : '';
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (!token || !id) throw new Error('token and id are required');

  const sessions = pruneSessions(await readSessions());
  const remaining = sessions.filter((session) => !(session.token === token && session.id === id));
  await writeSessions(remaining);
  return { ok: true };
}

async function listSessions(token) {
  const sessions = pruneSessions(await readSessions());
  await writeSessions(sessions);
  return sessions
    .filter((session) => session.token === token)
    .map(publicSession)
    .sort((a, b) => a.createdAt - b.createdAt);
}

async function sendPush(token, matches, kind = 'new') {
  const first = matches[0];
  const availableAgain = kind === 'available-again';
  const title = availableAgain
    ? matches.length === 1
      ? 'Freerider route available again'
      : `${matches.length} Freerider routes available again`
    : matches.length === 1
      ? 'New Freerider route'
      : `${matches.length} new Freerider routes`;
  const summary =
    matches.length === 1
      ? `${first.pickupName} → ${first.returnName}`
      : `${first.pickupName} → ${first.returnName} and ${matches.length - 1} more`;
  const body = availableAgain ? `Back: ${summary}` : summary;

  return sendPushNotification({
    token,
    title,
    body,
    sound: 'default',
    channelId: 'freerider',
    data: {
      routeId: first.id,
      url: buildRouteUrl(),
      matchCount: matches.length,
      kind,
    },
  });
}

function addToGroup(grouped, token, route) {
  const existing = grouped.get(token) ?? new Map();
  if (!existing.has(route.id)) existing.set(route.id, route);
  grouped.set(token, existing);
}

async function sendGroups(grouped, kind) {
  for (const [token, routeMap] of grouped) {
    const matches = [...routeMap.values()];
    const startedAt = Date.now();
    try {
      const provider = await sendPush(token, matches, kind);
      const suffix = kind === 'available-again' ? ' available again' : ' new';
      console.log(`Sent alert for ${matches.length}${suffix} route(s).`);
      recordTraffic({
        from: 'worker',
        to: provider,
        event: `Push ${kind}`,
        status: 'success',
        detail: `${matches.length} route(s)`,
        durationMs: Date.now() - startedAt,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Push failed';
      console.error(`Push failed: ${message}`);
      recordTraffic({
        from: 'worker',
        to: 'push',
        event: `Push ${kind}`,
        status: 'failure',
        detail: message,
        durationMs: Date.now() - startedAt,
      });
    }
  }
}

async function pollOnce(prefetchedFeed) {
  const sessions = pruneSessions(await readSessions());
  await writeSessions(sessions);
  if (sessions.length === 0) return 2;

  // /poll-now already fetched (and reconciled history) before checking
  // sessions; reuse that result so its reappearance IDs are not lost.
  const feed = prefetchedFeed ?? (await ensureFreshRoutes());
  const baseDelay = Math.min(...sessions.map((session) => clampSeconds(session.pollSeconds)));
  const remainingCooldown = Math.max(
    0,
    Math.ceil((feedNextAllowedAt() - Date.now()) / 1000),
  );
  if (feed.fetchedAt === 0 || feed.fetchedAt === lastProcessedFetchAt) {
    return remainingCooldown > 0 ? Math.max(2, remainingCooldown) : jitterSeconds(baseDelay);
  }

  const now = Date.now();
  const routes = feed.routes;
  // ensureFreshRoutes reconciled history for this fetch, even if no listener
  // was active at the time. Fall back to the stored copy for cached feeds.
  const history = feed.history ?? (await readHistory());
  const reappearedIds = feed.reappearedIds ?? new Set();
  // A restart can find routes already back in the feed; log the change but don't alert for it.
  const notifyReappeared = firstPollWithSessions ? new Set() : reappearedIds;
  firstPollWithSessions = false;
  const currentIds = routes.map((route) => route.id);
  const newGroups = new Map();
  const againGroups = new Map();

  const transitionAt = (routeId) => {
    const record = history[String(routeId)];
    const last = record?.transitions?.[record.transitions.length - 1];
    return last?.at ?? now;
  };

  for (const session of sessions) {
    const seen = new Set(
      Array.isArray(session.seenRouteIds)
        ? session.seenRouteIds.filter((id) => typeof id === 'number')
        : [],
    );
    const excludedCountry = (session.excludeCountry ?? '').trim().toUpperCase();
    const matchesFilters = (route) => {
      const pickupCountry = (route.pickupLocation.country ?? '').trim().toUpperCase();
      const returnCountry = (route.returnLocation.country ?? '').trim().toUpperCase();
      return (
        (!excludedCountry ||
          (pickupCountry !== excludedCountry && returnCountry !== excludedCountry)) &&
        matchesLocationQuery(route.pickupLocation, session.from) &&
        matchesLocationQuery(route.returnLocation, session.to)
      );
    };

    // Reappearing routes get their own alert; exclude them from the new-route alert.
    const newMatches = routes.filter(
      (route) => !seen.has(route.id) && !notifyReappeared.has(route.id) && matchesFilters(route),
    );
    const againMatches = routes.filter(
      (route) => notifyReappeared.has(route.id) && matchesFilters(route),
    );

    session.seenRouteIds = currentIds;

    const notified = new Set(
      Array.isArray(session.notifiedReappearanceKeys)
        ? session.notifiedReappearanceKeys.filter((key) => typeof key === 'string')
        : [],
    );
    for (const route of againMatches) {
      const key = `${route.id}:${transitionAt(route.id)}`;
      if (notified.has(key)) continue;
      notified.add(key);
      addToGroup(againGroups, session.token, route);
    }
    session.notifiedReappearanceKeys = [...notified].slice(-200);

    for (const route of newMatches) addToGroup(newGroups, session.token, route);
  }

  await writeSessions(sessions);
  await sendGroups(newGroups, 'new');
  await sendGroups(againGroups, 'available-again');
  lastProcessedFetchAt = feed.fetchedAt;

  return remainingCooldown > 0 ? Math.max(2, remainingCooldown) : jitterSeconds(baseDelay);
}

async function readBody(request) {
  let raw = '';
  for await (const chunk of request) {
    raw += chunk;
    if (raw.length > 64 * 1024) throw new Error('Request body too large');
  }
  return raw ? JSON.parse(raw) : {};
}

function sendJsonBody(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Kerodi-Request-Id, X-Kerodi-Client, X-Kerodi-Worker-Token',
  });
  response.end(body);
}

function sendJson(response, status, payload) {
  sendJsonBody(response, status, JSON.stringify(payload));
}

function requestIdFor(request) {
  const header = request.headers['x-kerodi-request-id'];
  return typeof header === 'string' && header.length > 0
    ? header.slice(0, 64)
    : randomUUID().slice(0, 12);
}

function safeTokenEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function isAuthorized(request) {
  if (!WORKER_TOKEN) return true;
  const header = request.headers['x-kerodi-worker-token'];
  const authorization = request.headers['authorization'];
  const bearer = typeof authorization === 'string' && authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length)
    : '';
  const token = typeof header === 'string' ? header.trim() : bearer.trim();
  return token.length > 0 && safeTokenEqual(token, WORKER_TOKEN);
}

const server = createServer(async (request, response) => {
  const startedAt = Date.now();
  const requestId = requestIdFor(request);
  let urlPath = '/';
  let httpStatus = 200;
  let logDetail = '';
  let logFailure = false;
  const remoteAddress = request.socket.remoteAddress ?? '';
  const fromApp = request.headers['x-kerodi-client'] === 'app';
  const fromHost =
    !fromApp &&
    (remoteAddress === '::1' ||
      remoteAddress.startsWith('127.') ||
      remoteAddress.startsWith('::ffff:127.'));
  const originalWriteHead = response.writeHead.bind(response);
  response.writeHead = (status, ...args) => {
    httpStatus = status;
    return originalWriteHead(status, ...args);
  };
  response.once('finish', () => {
    // App requests are recorded on each device instead. Only host-originated
    // requests belong in the shared worker log.
    if (urlPath === '/logs' || !fromHost) return;
    recordTraffic({
      from: 'host',
      to: 'worker',
      event: `${request.method} ${urlPath}`,
      status: logFailure || httpStatus >= 400 ? 'failure' : 'success',
      detail: logDetail || `${httpStatus}`,
      requestId,
      durationMs: Date.now() - startedAt,
      httpStatus,
    });
  });

  try {
    if (request.method === 'OPTIONS') {
      sendJson(response, 204, {});
      return;
    }

    if (!isAuthorized(request)) {
      logFailure = true;
      sendJson(response, 401, { error: 'Unauthorized' });
      return;
    }

    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    urlPath = url.pathname;
    const body = request.method === 'POST' ? await readBody(request) : {};

    if (request.method === 'GET' && url.pathname === '/web-push/public-key') {
      sendJson(response, 200, { ok: Boolean(webPushPublicKey()), publicKey: webPushPublicKey() || null });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/health') {
      const sessionCount = (await readSessions()).length;
      const memory = await readMemorySnapshot();
      const hostMemory =
        memory.hostAvailableMiB === null
          ? ''
          : ` · host ${memory.hostAvailableMiB} MB free`;
      logDetail = `${sessionCount} session(s) · worker ${memory.workerRssMiB} MB${hostMemory}`;
      sendJson(response, 200, { ok: true, sessions: sessionCount, memory });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/history') {
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
      const history = Object.values(await readHistory()).filter(
        (record) => (record.updatedAt ?? 0) >= since,
      );
      logDetail = `${history.length} record(s) since ${since}`;
      sendJson(response, 200, { history });
      return;
    }

    // Worker-down alert registration and watchdog status. No token is required;
    // the worker is Tailnet-only and this stores only device push tokens.
    if (request.method === 'GET' && url.pathname === '/worker-alerts') {
      const state = await readWorkerAlerts();
      logDetail = `${state.tokens.length} token(s) · ${state.downSince ? 'unreachable' : 'reachable'}`;
      sendJson(response, 200, {
        tokens: state.tokens.length,
        downSince: state.downSince,
        notifiedDown: state.notifiedDown,
      });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/worker-alerts') {
      const count = await updateAlertToken(body.token, body.enabled === true);
      logDetail = `${count} token(s) · ${body.enabled === true ? 'enabled' : 'disabled'}`;
      sendJson(response, 200, { ok: true, tokens: count });
      return;
    }

    // Realtime log view. This endpoint is intentionally not itself logged on
    // the worker to avoid a feedback loop; the app records its own read.
    if (request.method === 'GET' && url.pathname === '/logs') {
      const callStartedAt = Date.now();
      const heapBefore = process.memoryUsage().heapUsed;
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 200));
      const logs = trafficLog.filter((entry) => entry.id > since).slice(-limit);
      // Report the real latest id, including 0 when the log is empty, so a
      // client with an older cursor can detect a worker restart or file reset.
      const latestId = trafficLog.length ? trafficLog[trafficLog.length - 1].id : 0;
      const stats = buildTrafficStats(callStartedAt);
      const body = JSON.stringify({
        logs,
        latestId,
        serverTime: Date.now(),
        stats,
      });
      const heapAfter = process.memoryUsage().heapUsed;
      lastLogsCall = {
        at: Date.now(),
        entries: logs.length,
        responseBytes: Buffer.byteLength(body),
        heapDeltaBytes: Math.max(0, heapAfter - heapBefore),
        durationMs: Date.now() - callStartedAt,
      };
      sendJsonBody(response, 200, body);
      return;
    }

    // The app reads this cached feed instead of calling hertzfreerider itself.
    // Normal tab/filter changes must never trigger a fetch. Only bootstrap once
    // if the worker has never fetched; manual checks use /poll-now.
    if (request.method === 'GET' && url.pathname === '/routes') {
      const feed =
        lastFetchAt === 0
          ? await ensureFreshRoutes()
          : { routes: latestRoutes, fetchedAt: lastFetchAt, refreshed: false };
      logDetail = `${feed.routes.length} route(s) · fetched=${feed.refreshed ? 'yes' : 'no'}`;
      // An empty snapshot before the first successful fetch is not a valid
      // feed. Report it so devices keep their last known routes/seen state.
      if (feed.fetchedAt === 0) {
        logFailure = true;
        sendJson(response, 503, { error: 'No cached feed available yet' });
        return;
      }
      sendJson(response, 200, {
        routes: feed.routes,
        fetchedAt: feed.fetchedAt,
        refreshed: feed.refreshed,
        nextAllowedAt: feedNextAllowedAt() || 0,
        backedOffUntil: nextFetchAt || 0,
      });
      return;
    }

    // Worker-owned store list. Devices cache this for seven days, so even with
    // many users hertzfreerider sees at most one fetch per locations TTL.
    if (request.method === 'GET' && url.pathname === '/locations') {
      const result = await ensureFreshLocations();
      logDetail = `${result.locations.length} location(s) · fetched=${result.refreshed ? 'yes' : 'no'}`;
      sendJson(response, 200, {
        locations: result.locations,
        fetchedAt: result.fetchedAt,
        refreshed: result.refreshed,
        nextAllowedAt: locationsNextAllowedAt() || 0,
        backedOffUntil: nextLocationsFetchAt || 0,
      });
      return;
    }

    // Manual pull-to-refresh from the app. Shares the same fetch throttle and
    // forces alert processing when a new fetch actually happened.
    if (request.method === 'POST' && url.pathname === '/poll-now') {
      const feed = await ensureFreshRoutes();
      logDetail = `${feed.routes.length} route(s) · fetched=${feed.refreshed ? 'yes' : 'no'}`;
      if (feed.fetchedAt === 0) {
        logFailure = true;
        sendJson(response, 503, { error: 'No feed available yet' });
        return;
      }
      if (feed.refreshed) lastProcessedFetchAt = 0;
      await pollOnce(feed);
      sendJson(response, 200, {
        ok: true,
        routes: feed.routes,
        fetchedAt: feed.fetchedAt,
        refreshed: feed.refreshed,
        nextAllowedAt: feedNextAllowedAt() || 0,
        backedOffUntil: nextFetchAt || 0,
      });
      return;
    }

    // Legacy preferences POST from Settings. Listeners are now explicit, so
    // acknowledge the token/filters without starting an implicit session.
    if (request.method === 'POST' && url.pathname === '/') {
      sendJson(response, 200, { ok: true });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/start') {
      const session = await startSession(body);
      logDetail = `session ${session.id.slice(0, 8)} · ${session.durationMinutes}m`;
      sendJson(response, 200, { session });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/stop') {
      await stopSession(body);
      logDetail = `session ${String(body.id ?? '').slice(0, 8)}`;
      sendJson(response, 200, { ok: true });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/status') {
      const token = typeof body.token === 'string' ? body.token.trim() : '';
      const since = Number(body.since) || 0;
      const history = Object.values(await readHistory()).filter(
        (record) => (record.updatedAt ?? 0) > since,
      );
      const sessions = await listSessions(token);
      logDetail = `${sessions.length} session(s) · ${history.length} record(s)`;
      sendJson(response, 200, { sessions, history });
      return;
    }

    sendJson(response, 404, { error: 'Not found' });
  } catch (error) {
    logFailure = true;
    logDetail = error instanceof Error ? error.message : 'Invalid request';
    sendJson(response, 400, { error: logDetail });
  }
});

let running = true;
async function shutdown() {
  if (!running) return;
  running = false;
  await flushTrafficFiles().catch(() => {});
  void unlink(PID_FILE).catch(() => {});
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

await loadTrafficLog();
await loadTrafficStats();
await writeFile(PID_FILE, String(process.pid));

server.listen(CONTROL_PORT, CONTROL_HOST, () => {
  console.log(
    `Freerider session worker listening on http://${CONTROL_HOST}:${CONTROL_PORT} ` +
      `(pid ${process.pid}, poll default=${DEFAULT_POLL_SECONDS}s, refresh throttle=${ROUTE_REFRESH_SECONDS}s, ` +
      `locations TTL=${LOCATIONS_REFRESH_SECONDS}s, max backoff=${MAX_BACKOFF_SECONDS}s, ` +
      `sessions=${SESSIONS_FILE}, history=${HISTORY_FILE}, traffic log=${TRAFFIC_LOG_FILE}, ` +
      `traffic stats=${TRAFFIC_STATS_FILE}, worker alerts=${WORKER_ALERTS_FILE})`,
  );
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

while (running) {
  let delay = DEFAULT_POLL_SECONDS;
  try {
    delay = await pollOnce();
  } catch (error) {
    console.error(`Poll failed: ${error instanceof Error ? error.message : error}`);
  }
  await sleep(delay * 1000);
}
