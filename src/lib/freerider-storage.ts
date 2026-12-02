import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  LEGACY_LISTENER_RULES_KEY,
  LISTENER_RULES_KEY,
  LOCATIONS_CACHE_KEY,
  LOCATION_FILTERS_KEY,
  NEW_ROUTES_KEY,
  NOTIFIED_ROUTES_KEY,
  POLL_SECONDS_KEY,
  SEEN_ROUTES_KEY,
  VIEW_SETTINGS_KEY,
  WORKER_ALERTS_KEY,
  type FreerideLocation,
  type FreeriderListenerRule,
} from '@/lib/freerider';

export type LocationFilters = {
  from: string;
  to: string;
  fromLocations: string[];
  toLocations: string[];
};

export type FreeriderViewSettings = {
  showUnavailable: boolean;
  showExpired: boolean;
  excludeNorway: boolean;
};

export const DEFAULT_VIEW_SETTINGS: FreeriderViewSettings = {
  showUnavailable: false,
  showExpired: false,
  excludeNorway: true,
};

async function readJson(key: string): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export const LOCATIONS_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type CachedLocations = {
  locations: FreerideLocation[];
  fetchedAt: number;
};

export async function readCachedLocations(): Promise<CachedLocations | null> {
  const parsed = await readJson(LOCATIONS_CACHE_KEY);
  if (!parsed || typeof parsed !== 'object') return null;
  const value = parsed as { locations?: unknown; fetchedAt?: unknown };
  if (!Array.isArray(value.locations)) return null;
  const fetchedAt = Number(value.fetchedAt);
  return {
    locations: value.locations.filter(
      (item): item is FreerideLocation =>
        !!item &&
        typeof item === 'object' &&
        typeof item.name === 'string' &&
        typeof item.tracCode === 'string',
    ),
    fetchedAt: Number.isFinite(fetchedAt) ? fetchedAt : 0,
  };
}

export async function writeCachedLocations(locations: FreerideLocation[], fetchedAt = Date.now()) {
  try {
    await AsyncStorage.setItem(
      LOCATIONS_CACHE_KEY,
      JSON.stringify({ locations, fetchedAt } satisfies CachedLocations),
    );
  } catch {}
}

export async function readNumberSet(key: string): Promise<Set<number>> {
  const parsed = await readJson(key);
  return new Set(
    Array.isArray(parsed) ? parsed.filter((id): id is number => typeof id === 'number') : [],
  );
}

export async function writeNumberSet(key: string, ids: Iterable<number>) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify([...ids]));
  } catch {}
}

export async function readNumberList(key: string): Promise<number[]> {
  const parsed = await readJson(key);
  return Array.isArray(parsed) ? parsed.filter((id): id is number => typeof id === 'number') : [];
}

export async function readSeenRouteIds() {
  return readNumberSet(SEEN_ROUTES_KEY);
}

export async function writeSeenRouteIds(ids: Iterable<number>) {
  await writeNumberSet(SEEN_ROUTES_KEY, ids);
}

export async function readNewRouteIds() {
  return readNumberList(NEW_ROUTES_KEY);
}

export async function writeNewRouteIds(ids: Iterable<number>) {
  await writeNumberSet(NEW_ROUTES_KEY, ids);
}

export async function readNotifiedRouteIds() {
  return readNumberSet(NOTIFIED_ROUTES_KEY);
}

export async function writeNotifiedRouteIds(ids: Iterable<number>) {
  await writeNumberSet(NOTIFIED_ROUTES_KEY, ids);
}

export function makeListenerRuleId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeListenerRule(value: unknown): FreeriderListenerRule | null {
  if (!value || typeof value !== 'object') return null;
  const rule = value as Partial<FreeriderListenerRule>;
  if (typeof rule.from !== 'string' || typeof rule.to !== 'string') return null;
  return {
    id: typeof rule.id === 'string' && rule.id ? rule.id : makeListenerRuleId(),
    from: rule.from,
    to: rule.to,
  };
}

async function readRuleArray(key: string): Promise<FreeriderListenerRule[] | null> {
  const parsed = await readJson(key);
  if (!Array.isArray(parsed)) return null;
  return parsed
    .map(normalizeListenerRule)
    .filter((rule): rule is FreeriderListenerRule => !!rule);
}

export async function readListenerRules(): Promise<FreeriderListenerRule[]> {
  const current = await readRuleArray(LISTENER_RULES_KEY);
  if (current !== null) return current;
  return (await readRuleArray(LEGACY_LISTENER_RULES_KEY)) ?? [];
}

export async function writeListenerRules(rules: FreeriderListenerRule[]) {
  try {
    await AsyncStorage.setItem(LISTENER_RULES_KEY, JSON.stringify(rules));
  } catch {}
}

function normalizeLocationList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const normalized = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
  return [...new Set(normalized)];
}

export async function readLocationFilters(): Promise<LocationFilters> {
  const parsed = await readJson(LOCATION_FILTERS_KEY);
  if (parsed && typeof parsed === 'object') {
    const value = parsed as {
      from?: unknown;
      to?: unknown;
      fromLocations?: unknown;
      toLocations?: unknown;
    };
    return {
      from: typeof value.from === 'string' ? value.from : '',
      to: typeof value.to === 'string' ? value.to : '',
      fromLocations: normalizeLocationList(value.fromLocations),
      toLocations: normalizeLocationList(value.toLocations),
    };
  }
  return { from: '', to: '', fromLocations: [], toLocations: [] };
}

export async function readPollSeconds(): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(POLL_SECONDS_KEY);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export async function writePollSeconds(seconds: number) {
  try {
    await AsyncStorage.setItem(POLL_SECONDS_KEY, String(seconds));
  } catch {}
}

export async function writeLocationFilters({
  from,
  to,
  fromLocations,
  toLocations,
}: LocationFilters) {
  try {
    await AsyncStorage.setItem(
      LOCATION_FILTERS_KEY,
      JSON.stringify({ from, to, fromLocations, toLocations }),
    );
  } catch {}
}

export async function readViewSettings(): Promise<FreeriderViewSettings> {
  const parsed = await readJson(VIEW_SETTINGS_KEY);
  if (!parsed || typeof parsed !== 'object') return DEFAULT_VIEW_SETTINGS;
  const value = parsed as Partial<FreeriderViewSettings>;
  return {
    showUnavailable:
      typeof value.showUnavailable === 'boolean'
        ? value.showUnavailable
        : DEFAULT_VIEW_SETTINGS.showUnavailable,
    showExpired:
      typeof value.showExpired === 'boolean'
        ? value.showExpired
        : DEFAULT_VIEW_SETTINGS.showExpired,
    excludeNorway:
      typeof value.excludeNorway === 'boolean'
        ? value.excludeNorway
        : DEFAULT_VIEW_SETTINGS.excludeNorway,
  };
}

export async function writeViewSettings(settings: FreeriderViewSettings) {
  try {
    await AsyncStorage.setItem(VIEW_SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
}

/** Opt-in for watchdog-owned worker-down and recovery notifications. */
export async function readWorkerAlertsEnabled(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(WORKER_ALERTS_KEY)) === 'true';
  } catch {
    return false;
  }
}

export async function writeWorkerAlertsEnabled(enabled: boolean) {
  try {
    await AsyncStorage.setItem(WORKER_ALERTS_KEY, enabled ? 'true' : 'false');
  } catch {}
}
