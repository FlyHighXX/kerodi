import * as webPush from 'web-push';

import { routePushMessage } from './lib/push-i18n.mjs';

const API_URL = 'https://hertzfreerider.se/api/transport-routes/';
const LOCATIONS_URL = 'https://hertzfreerider.se/api/locations/';
const EXPO_PUSH_URL = 'https://api.expo.dev/v2/push/send';
const UPSTREAM_TIMEOUT_MS = 15_000;
const SESSIONS_KEY = 'sessions';
const ROUTES_KEY = 'routes';
const HISTORY_KEY = 'history';
const WORKER_ALERTS_KEY = 'worker-alerts';
const LAST_PROCESSED_KEY = 'lastProcessedFetchAt';
const FIRST_POLL_KEY = 'firstPollWithSessions';
const TRAFFIC_LOG_KEY = 'traffic-log';
const TRAFFIC_LOG_LIMIT = 500;
const TRAFFIC_STATS_KEY = 'traffic-stats-v1';
const TRAFFIC_STATS_DAYS = 30;
const TRAFFIC_STATS_MAX_EVENTS = 40;
const TRAFFIC_STATS_TIMEZONE = 'Europe/Stockholm';
const DEFAULT_POLL_SECONDS = 60;
const DEFAULT_DURATION_MINUTES = 60;
const TRAFFIC_DAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: TRAFFIC_STATS_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, X-Kerodi-Request-Id, X-Kerodi-Client, X-Kerodi-Worker-Token, Authorization',
};

function jsonBody(status, body) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

function json(status, payload) {
  return jsonBody(status, JSON.stringify(payload));
}

function clampSeconds(value) {
  const number = Number(value);
  return Math.min(3600, Math.max(1, Number.isFinite(number) ? Math.round(number) : DEFAULT_POLL_SECONDS));
}

function clampMinutes(value) {
  const number = Number(value);
  return Math.min(60 * 24, Math.max(1, Number.isFinite(number) ? Math.round(number) : DEFAULT_DURATION_MINUTES));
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
  const haystack = foldText(`${location?.name ?? ''} ${location?.city ?? ''} ${location?.country ?? ''} ${location?.tracCode ?? ''}`);
  return haystack.includes(needle);
}

function normalizeRoutes(groups) {
  const routes = [];
  for (const group of Array.isArray(groups) ? groups : []) {
    for (const route of group?.routes ?? []) {
      if (!route?.pickupLocation || !route?.returnLocation) continue;
      routes.push({
        ...route,
        pickupName: route.pickupLocation.name?.trim() || group.pickupLocationName || 'Unknown pickup',
        returnName: route.returnLocation.name?.trim() || group.returnLocationName || 'Unknown return',
        country: route.pickupLocation.country ?? '',
      });
    }
  }
  return routes.sort((a, b) => String(a.availableAt ?? '').localeCompare(String(b.availableAt ?? '')));
}

function normalizeLocations(payload) {
  const byName = new Map();
  for (const item of Array.isArray(payload) ? payload : []) {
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
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, 'sv-SE', { sensitivity: 'accent' }));
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
    const text = await response.text();
    const bytes = new TextEncoder().encode(text).byteLength;
    if (!response.ok) {
      const error = new Error(`Upstream returned ${response.status}`);
      error.status = response.status;
      error.bytes = bytes;
      throw error;
    }
    try {
      return { data: JSON.parse(text), bytes };
    } catch (error) {
      if (error && typeof error === 'object') error.bytes = bytes;
      throw error;
    }
  } finally {
    clearTimeout(timeout);
  }
}

async function readJsonKv(env, key, fallback) {
  try {
    const raw = await env.kerodi_freerider.get(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function writeJsonKv(env, key, value) {
  await env.kerodi_freerider.put(key, JSON.stringify(value));
}

function emptyTrafficStats() {
  return { version: 1, days: {} };
}

function emptyTrafficStatsDay() {
  return { total: 0, success: 0, failure: 0, skipped: 0, bytes: null, events: {} };
}

function trafficDayKey(at) {
  const parts = TRAFFIC_DAY_FORMATTER.formatToParts(new Date(at));
  const value = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function lastTrafficDayKeys(count, now = Date.now()) {
  const today = trafficDayKey(now);
  const [year, month, day] = today.split('-').map(Number);
  const keys = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(year, month - 1, day - offset, 12));
    keys.push(trafficDayKey(date.getTime()));
  }
  return keys;
}

function pruneTrafficStats(stats, now = Date.now()) {
  const oldest = lastTrafficDayKeys(TRAFFIC_STATS_DAYS, now)[0];
  for (const day of Object.keys(stats.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < oldest) delete stats.days[day];
  }
}

function normalizeTrafficStats(value) {
  const days = {};
  const sourceDays =
    value &&
    typeof value === 'object' &&
    value.days &&
    typeof value.days === 'object' &&
    !Array.isArray(value.days)
      ? value.days
      : {};
  for (const [day, raw] of Object.entries(sourceDays)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !raw || typeof raw !== 'object' || Array.isArray(raw)) {
      continue;
    }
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
      for (const [event, count] of Object.entries(raw.events).slice(0, TRAFFIC_STATS_MAX_EVENTS)) {
        const eventCount = Math.max(0, Math.floor(Number(count) || 0));
        if (eventCount > 0) events[String(event).slice(0, 120)] = eventCount;
      }
    }
    days[day] = {
      total: Math.max(success + failure + skipped, Math.floor(Number(raw.total) || 0)),
      success,
      failure,
      skipped,
      bytes,
      events,
    };
  }
  return { version: 1, days };
}

function updateTrafficStats(stats, entry, { prune = true } = {}) {
  const day = trafficDayKey(entry.at ?? Date.now());
  const bucket = stats.days[day] ?? emptyTrafficStatsDay();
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
    bucket.events = Object.fromEntries(
      Object.entries(bucket.events)
        .sort((a, b) => b[1] - a[1])
        .slice(0, TRAFFIC_STATS_MAX_EVENTS),
    );
  }
  stats.days[day] = bucket;
  if (prune) pruneTrafficStats(stats);
}

function buildTrafficStats(stats, logs, now = Date.now(), logBytes = 0) {
  const days = lastTrafficDayKeys(7, now).map((day) => {
    const bucket = stats.days[day] ?? emptyTrafficStatsDay();
    return { day, ...bucket, events: { ...bucket.events } };
  });
  return {
    generatedAt: now,
    timezone: TRAFFIC_STATS_TIMEZONE,
    today: days[days.length - 1],
    days,
    log: {
      entries: logs.length,
      limit: TRAFFIC_LOG_LIMIT,
      bytes: logBytes,
      averageBytes: logs.length ? Math.round(logBytes / logs.length) : 0,
    },
    lastCall: null,
  };
}

async function recordTraffic(env, entry) {
  try {
    const tracksHertz = entry.to === 'hertzfreerider';
    const [logs, statsValue] = await Promise.all([
      readJsonKv(env, TRAFFIC_LOG_KEY, []),
      tracksHertz
        ? readJsonKv(env, TRAFFIC_STATS_KEY, emptyTrafficStats())
        : Promise.resolve(null),
    ]);
    const previous = Array.isArray(logs) ? logs : [];
    const latestId = previous.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
    const record = {
      id: latestId + 1,
      at: entry.at ?? Date.now(),
      from: entry.from,
      to: entry.to,
      event: entry.event,
      status: entry.status ?? 'success',
      detail: entry.detail || undefined,
      requestId: entry.requestId || undefined,
      durationMs: entry.durationMs || undefined,
      httpStatus: entry.httpStatus || undefined,
      bytes: Number.isFinite(Number(entry.bytes))
        ? Math.max(0, Math.floor(Number(entry.bytes)))
        : undefined,
    };
    const writes = [
      writeJsonKv(env, TRAFFIC_LOG_KEY, [...previous, record].slice(-TRAFFIC_LOG_LIMIT)),
    ];
    if (tracksHertz) {
      const stats = normalizeTrafficStats(statsValue);
      if (Object.keys(stats.days).length === 0) {
        for (const old of previous) {
          if (old?.to === 'hertzfreerider') {
            updateTrafficStats(stats, old, { prune: false });
          }
        }
        pruneTrafficStats(stats);
      }
      updateTrafficStats(stats, record);
      writes.push(writeJsonKv(env, TRAFFIC_STATS_KEY, stats));
    }
    await Promise.all(writes);
  } catch {}
}

function locationSearchText(location) {
  return foldText(`${location?.name ?? ''} ${location?.city ?? ''} ${location?.country ?? ''} ${location?.tracCode ?? ''}`);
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
    country: route.pickupLocation?.country ?? '',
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
    transitions: countsTowardPatterns ? [{ at: now, status: 'active', kind: 'detected' }] : [],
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
  const kind = status === 'active' ? (record.transitions?.length ? 'available-again' : 'detected') : status;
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

  return {
    ...record,
    status,
    disappearedAt: status === 'active' ? undefined : (record.disappearedAt ?? now),
    transitions: [...(Array.isArray(record.transitions) ? record.transitions : []), { at: now, status, kind }],
    reappearanceCount,
    totalUnavailableMs,
    lastUnavailableAt,
    lastReappearedAt,
    updatedAt: now,
  };
}

async function readHistory(env) {
  const history = await readJsonKv(env, HISTORY_KEY, {});
  return history && typeof history === 'object' && !Array.isArray(history) ? history : {};
}

async function reconcileHistory(env, routes, now) {
  const history = await readHistory(env);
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
    if (updated.transitions.length > (refreshed.transitions?.length ?? 0)) reappearedIds.add(route.id);
    history[key] = updated;
    changed = true;
  }

  for (const [key, record] of Object.entries(history)) {
    const nextStatus = historyStatusFor(currentIds.has(record.id), record.expireTime, now);
    const updated = applyHistoryTransition(record, nextStatus, now);
    if (updated !== record) {
      history[key] = updated;
      changed = true;
    }
  }

  if (changed) await writeJsonKv(env, HISTORY_KEY, history);
  return { history, reappearedIds };
}

async function fetchRoutes(env) {
  const startedAt = Date.now();
  let routes;
  let bytes = 0;
  try {
    const response = await fetchJson(API_URL);
    bytes = response.bytes;
    routes = normalizeRoutes(response.data);
  } catch (error) {
    await recordTraffic(env, {
      from: 'worker',
      to: 'hertzfreerider',
      event: 'GET /api/transport-routes/',
      status: 'failure',
      detail: error instanceof Error ? error.message : 'Feed request failed',
      durationMs: Date.now() - startedAt,
      bytes: error?.bytes,
    });
    throw error;
  }

  const fetchedAt = Date.now();
  const { history, reappearedIds } = await reconcileHistory(env, routes, fetchedAt);
  await writeJsonKv(env, ROUTES_KEY, { routes, fetchedAt });
  await recordTraffic(env, {
    from: 'worker',
    to: 'hertzfreerider',
    event: 'GET /api/transport-routes/',
    status: 'success',
    detail: `${routes.length} routes`,
    durationMs: Date.now() - startedAt,
    bytes,
  });
  return { routes, fetchedAt, history, reappearedIds };
}

async function readRoutes(env) {
  const cached = await readJsonKv(env, ROUTES_KEY, null);
  if (cached?.routes && Number.isFinite(cached.fetchedAt)) return cached;
  return await fetchRoutes(env);
}

async function readSessions(env) {
  const sessions = await readJsonKv(env, SESSIONS_KEY, []);
  return Array.isArray(sessions) ? sessions.filter((session) => session && typeof session.id === 'string') : [];
}

async function writeSessions(env, sessions) {
  await writeJsonKv(env, SESSIONS_KEY, sessions);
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
    locale: session.locale === 'sv' ? 'sv' : 'en',
  };
}

function addRouteGroup(grouped, token, locale, route) {
  const key = `${token}\0${locale}`;
  const group = grouped.get(key) ?? { token, locale, matches: [] };
  group.matches.push(route);
  grouped.set(key, group);
}

function sessionMatches(session, route) {
  const excludedCountry = String(session.excludeCountry ?? '').trim().toUpperCase();
  const pickupCountry = String(route.pickupLocation?.country ?? '').trim().toUpperCase();
  const returnCountry = String(route.returnLocation?.country ?? '').trim().toUpperCase();
  return (
    (!excludedCountry || (pickupCountry !== excludedCountry && returnCountry !== excludedCountry)) &&
    matchesLocationQuery(route.pickupLocation, session.from) &&
    matchesLocationQuery(route.returnLocation, session.to)
  );
}

async function startSession(env, input) {
  const token = typeof input.token === 'string' ? input.token.trim() : '';
  if (!token) throw new Error('token is required');

  const from = typeof input.from === 'string' ? input.from.trim() : '';
  const to = typeof input.to === 'string' ? input.to.trim() : '';
  const excludeCountry = typeof input.excludeCountry === 'string' ? input.excludeCountry.trim().toUpperCase() : '';
  const locale = input.locale === 'sv' ? 'sv' : 'en';
  const durationMinutes = clampMinutes(input.durationMinutes ?? DEFAULT_DURATION_MINUTES);
  const pollSeconds = clampSeconds(input.pollSeconds ?? DEFAULT_POLL_SECONDS);
  const baseline = await fetchRoutes(env);
  const currentIds = baseline.routes.map((route) => route.id);
  const now = Date.now();
  const sessions = pruneSessions(await readSessions(env));
  const expiresAt = now + durationMinutes * 60 * 1000;
  const existing = sessions.find(
    (session) => session.token === token && foldText(session.from) === foldText(from) && foldText(session.to) === foldText(to),
  );

  if (existing) {
    existing.durationMinutes = durationMinutes;
    existing.pollSeconds = pollSeconds;
    existing.expiresAt = expiresAt;
    existing.excludeCountry = excludeCountry;
    existing.locale = locale;
    existing.seenRouteIds = currentIds;
    if (!Array.isArray(existing.notifiedReappearanceKeys)) existing.notifiedReappearanceKeys = [];
    await writeSessions(env, sessions);
    return publicSession(existing);
  }

  const session = {
    id: crypto.randomUUID(),
    token,
    from,
    to,
    excludeCountry,
    durationMinutes,
    pollSeconds,
    createdAt: now,
    expiresAt,
    locale,
    seenRouteIds: currentIds,
    notifiedReappearanceKeys: [],
  };
  sessions.push(session);
  await writeSessions(env, sessions);
  return publicSession(session);
}

async function stopSession(env, input) {
  const token = typeof input.token === 'string' ? input.token.trim() : '';
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (!token || !id) throw new Error('token and id are required');
  const sessions = pruneSessions(await readSessions(env));
  await writeSessions(env, sessions.filter((session) => !(session.token === token && session.id === id)));
  return { ok: true };
}

async function listSessions(env, token) {
  const sessions = pruneSessions(await readSessions(env));
  await writeSessions(env, sessions);
  return sessions.filter((session) => session.token === token).map(publicSession).sort((a, b) => a.createdAt - b.createdAt);
}

function parseWebPushSubscription(token) {
  if (typeof token !== 'string' || !token.trim().startsWith('{')) return null;
  try {
    const value = JSON.parse(token);
    if (!value || typeof value !== 'object') return null;
    if (typeof value.endpoint !== 'string' || !value.endpoint.startsWith('http')) return null;
    if (!value.keys || typeof value.keys !== 'object') return null;
    if (typeof value.keys.p256dh !== 'string' || typeof value.keys.auth !== 'string') return null;
    return value;
  } catch {
    return null;
  }
}

async function sendWebPush(env, token, payload) {
  const subscription = parseWebPushSubscription(token);
  if (!subscription) return;
  const publicKey = env.WEB_PUSH_VAPID_PUBLIC_KEY ?? '';
  const privateKey = env.WEB_PUSH_VAPID_PRIVATE_KEY ?? '';
  const subject = env.WEB_PUSH_VAPID_SUBJECT ?? 'https://kerodi.kerodi.workers.dev';
  if (!publicKey || !privateKey) throw new Error('Web Push VAPID keys are not configured');
  await webPush.sendNotification(subscription, JSON.stringify(payload), {
    TTL: 3600,
    urgency: 'high',
    vapidDetails: { subject, publicKey, privateKey },
  });
  await recordTraffic(env, { from: 'worker', to: 'web-push', event: 'notification', detail: payload.title });
}

async function sendExpoPush(token, payload) {
  if (!token.trim()) return;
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

async function sendRoutePush(env, token, matches, kind = 'new', locale = 'en') {
  if (matches.length === 0) return;
  const first = matches[0];
  const { title, body } = routePushMessage(locale, matches, kind);
  try {
    const payload = {
      title,
      body,
      sound: 'default',
      channelId: 'freerider',
      data: {
        routeId: first.id,
        url: 'https://kerodi.kerodi.workers.dev',
        matchCount: matches.length,
        kind,
        routeIds: matches.map((route) => route.id),
      },
    };
    if (parseWebPushSubscription(token)) await sendWebPush(env, token, payload);
    else await sendExpoPush(token, payload);
  } catch (error) {
    await recordTraffic(env, {
      from: 'worker',
      to: 'push',
      event: `Push ${kind}`,
      status: 'failure',
      detail: error instanceof Error ? error.message : 'Push failed',
    });
  }
}

async function pollOnce(env, prefetchedFeed) {
  const sessions = pruneSessions(await readSessions(env));
  await writeSessions(env, sessions);
  if (sessions.length === 0) return { sessions: 0, notifications: 0 };

  const feed = prefetchedFeed ?? (await fetchRoutes(env));
  const lastProcessedFetchAt = Number(await env.kerodi_freerider.get(LAST_PROCESSED_KEY)) || 0;
  if (feed.fetchedAt === lastProcessedFetchAt) return { sessions: sessions.length, notifications: 0 };

  const firstPollWithSessions = (await env.kerodi_freerider.get(FIRST_POLL_KEY)) !== 'false';
  const notifyReappeared = firstPollWithSessions ? new Set() : feed.reappearedIds ?? new Set();
  const currentIds = feed.routes.map((route) => route.id);
  const history = feed.history ?? (await readHistory(env));
  const now = Date.now();
  const newGroups = new Map();
  const againGroups = new Map();
  let notifications = 0;

  const transitionAt = (routeId) => {
    const record = history[String(routeId)];
    const last = record?.transitions?.[record.transitions.length - 1];
    return last?.at ?? now;
  };

  for (const session of sessions) {
    const locale = session.locale === 'sv' ? 'sv' : 'en';
    const seen = new Set(Array.isArray(session.seenRouteIds) ? session.seenRouteIds.filter((id) => typeof id === 'number') : []);
    const newMatches = feed.routes.filter(
      (route) => !seen.has(route.id) && !notifyReappeared.has(route.id) && sessionMatches(session, route),
    );
    const againMatches = feed.routes.filter((route) => notifyReappeared.has(route.id) && sessionMatches(session, route));
    session.seenRouteIds = currentIds;

    const notified = new Set(
      Array.isArray(session.notifiedReappearanceKeys) ? session.notifiedReappearanceKeys.filter((key) => typeof key === 'string') : [],
    );
    for (const route of againMatches) {
      const key = `${route.id}:${transitionAt(route.id)}`;
      if (notified.has(key)) continue;
      notified.add(key);
      addRouteGroup(againGroups, session.token, locale, route);
    }
    session.notifiedReappearanceKeys = [...notified].slice(-200);

    for (const route of newMatches) {
      addRouteGroup(newGroups, session.token, locale, route);
    }
  }

  await writeSessions(env, sessions);

  for (const group of newGroups.values()) {
    await sendRoutePush(env, group.token, group.matches, 'new', group.locale);
    notifications += 1;
  }
  for (const group of againGroups.values()) {
    await sendRoutePush(env, group.token, group.matches, 'available-again', group.locale);
    notifications += 1;
  }

  await env.kerodi_freerider.put(FIRST_POLL_KEY, 'false');
  await env.kerodi_freerider.put(LAST_PROCESSED_KEY, String(feed.fetchedAt));
  return { sessions: sessions.length, notifications };
}

async function readBody(request) {
  const raw = await request.text();
  if (!raw) return {};
  return JSON.parse(raw);
}

function isAuthorized(request, env) {
  const workerToken = String(env.WORKER_TOKEN ?? '').trim();
  if (!workerToken) return true;
  const headerToken = request.headers.get('x-kerodi-worker-token')?.trim() ?? '';
  const authorization = request.headers.get('authorization') ?? '';
  const bearer = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length).trim() : '';
  return headerToken === workerToken || bearer === workerToken;
}

async function handleFetch(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (!isAuthorized(request, env)) return json(401, { error: 'Unauthorized' });

  const url = new URL(request.url);

  if (request.method === 'GET' && url.pathname === '/health') {
    const sessions = pruneSessions(await readSessions(env));
    return json(200, { ok: true, sessions: sessions.length, memory: null, backend: 'cloudflare-workers', readOnly: false });
  }

  if (request.method === 'GET' && url.pathname === '/web-push/public-key') {
    const publicKey = env.WEB_PUSH_VAPID_PUBLIC_KEY ?? '';
    return json(200, { ok: Boolean(publicKey), publicKey: publicKey || null });
  }

  if (request.method === 'GET' && url.pathname === '/routes') {
    try {
      const feed = await readRoutes(env);
      return json(200, {
        routes: feed.routes,
        fetchedAt: feed.fetchedAt,
        refreshed: false,
        nextAllowedAt: feed.fetchedAt + 60_000,
        backedOffUntil: 0,
      });
    } catch (error) {
      return json(503, { error: error instanceof Error ? error.message : 'Feed request failed' });
    }
  }

  if (request.method === 'POST' && url.pathname === '/poll-now') {
    try {
      const feed = await fetchRoutes(env);
      const result = await pollOnce(env, feed);
      return json(200, {
        ok: true,
        routes: feed.routes,
        fetchedAt: feed.fetchedAt,
        refreshed: true,
        nextAllowedAt: feed.fetchedAt + 60_000,
        backedOffUntil: 0,
        ...result,
      });
    } catch (error) {
      return json(503, { error: error instanceof Error ? error.message : 'Poll failed' });
    }
  }

  if (request.method === 'GET' && url.pathname === '/locations') {
    const startedAt = Date.now();
    try {
      const response = await fetchJson(LOCATIONS_URL);
      const locations = normalizeLocations(response.data);
      const fetchedAt = Date.now();
      await recordTraffic(env, {
        from: 'worker',
        to: 'hertzfreerider',
        event: 'GET /api/locations/',
        status: 'success',
        detail: `${locations.length} stores`,
        durationMs: Date.now() - startedAt,
        bytes: response.bytes,
      });
      return json(200, { locations, fetchedAt, refreshed: true, nextAllowedAt: fetchedAt + 7 * 24 * 60 * 60 * 1000 });
    } catch (error) {
      await recordTraffic(env, {
        from: 'worker',
        to: 'hertzfreerider',
        event: 'GET /api/locations/',
        status: 'failure',
        detail: error instanceof Error ? error.message : 'Locations request failed',
        durationMs: Date.now() - startedAt,
        bytes: error?.bytes,
      });
      return json(503, { error: error instanceof Error ? error.message : 'Locations request failed' });
    }
  }

  if (request.method === 'GET' && url.pathname === '/history') {
    const history = await readHistory(env);
    const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
    return json(200, { history: Object.values(history).filter((record) => Number(record.updatedAt ?? 0) >= since) });
  }

  if (request.method === 'GET' && url.pathname === '/logs') {
    const callStartedAt = Date.now();
    const [logsValue, statsValue] = await Promise.all([
      readJsonKv(env, TRAFFIC_LOG_KEY, []),
      readJsonKv(env, TRAFFIC_STATS_KEY, emptyTrafficStats()),
    ]);
    const logs = Array.isArray(logsValue) ? logsValue : [];
    const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 200));
    const filtered = logs.filter((entry) => Number(entry.id) > since).slice(-limit);
    const stats = normalizeTrafficStats(statsValue);
    if (Object.keys(stats.days).length === 0) {
      for (const entry of logs) {
        if (entry?.to === 'hertzfreerider') {
          updateTrafficStats(stats, entry, { prune: false });
        }
      }
      pruneTrafficStats(stats);
    }
    const logBytes = new TextEncoder().encode(JSON.stringify(logs)).byteLength;
    const statsPayload = buildTrafficStats(stats, logs, callStartedAt, logBytes);
    const payload = {
      logs: filtered,
      latestId: logs.length ? Number(logs[logs.length - 1].id) || 0 : 0,
      serverTime: Date.now(),
      stats: statsPayload,
    };
    const responseBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
    statsPayload.lastCall = {
      at: Date.now(),
      entries: filtered.length,
      responseBytes,
      heapDeltaBytes: (responseBytes + logBytes) * 2,
      heapEstimated: true,
      durationMs: Date.now() - callStartedAt,
    };
    return jsonBody(200, JSON.stringify(payload));
  }

  if (request.method === 'POST' && url.pathname === '/start') {
    try {
      const session = await startSession(env, await readBody(request));
      return json(200, { session });
    } catch (error) {
      return json(400, { error: error instanceof Error ? error.message : 'Could not start session' });
    }
  }

  if (request.method === 'POST' && url.pathname === '/stop') {
    try {
      return json(200, await stopSession(env, await readBody(request)));
    } catch (error) {
      return json(400, { error: error instanceof Error ? error.message : 'Could not stop session' });
    }
  }

  if (request.method === 'POST' && url.pathname === '/status') {
    const body = await readBody(request).catch(() => ({}));
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const history = await readHistory(env);
    const sessions = await listSessions(env, token);
    const since = Number(body.since) || 0;
    return json(200, { sessions, history: Object.values(history).filter((record) => Number(record.updatedAt ?? 0) > since) });
  }

  if (request.method === 'GET' && url.pathname === '/worker-alerts') {
    const state = await readJsonKv(env, WORKER_ALERTS_KEY, { tokens: [], downSince: null, notifiedDown: false });
    return json(200, { tokens: Array.isArray(state.tokens) ? state.tokens.length : 0, downSince: state.downSince ?? null, notifiedDown: state.notifiedDown === true });
  }

  if (request.method === 'POST' && url.pathname === '/worker-alerts') {
    const body = await readBody(request).catch(() => ({}));
    const state = await readJsonKv(env, WORKER_ALERTS_KEY, { tokens: [], downSince: null, notifiedDown: false });
    const tokens = Array.isArray(state.tokens) ? state.tokens : [];
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (!token) return json(400, { error: 'token is required' });
    const locales = state.locales && typeof state.locales === 'object' && !Array.isArray(state.locales) ? { ...state.locales } : {};
    const next = body.enabled === true ? [...new Set([...tokens, token])] : tokens.filter((value) => value !== token);
    if (body.enabled === true) locales[token] = body.locale === 'sv' ? 'sv' : 'en';
    else delete locales[token];
    await writeJsonKv(env, WORKER_ALERTS_KEY, { ...state, tokens: next, locales });
    return json(200, { ok: true, tokens: next.length });
  }

  return json(404, { error: 'Not found' });
}

export default {
  async fetch(request, env) {
    try {
      return await handleFetch(request, env);
    } catch (error) {
      return json(400, { error: error instanceof Error ? error.message : 'Invalid request' });
    }
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(pollOnce(env));
  },
};
