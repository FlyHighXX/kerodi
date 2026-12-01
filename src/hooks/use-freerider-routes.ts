import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { FreerideLocation, RouteOffer } from '@/lib/freerider';
import { loadFreeriderLocations } from '@/lib/freerider-locations';
import {
  clearLocalRouteHistory,
  latestHistoryUpdatedAt,
  mergeWorkerHistory,
  type RouteHistoryRecord,
} from '@/lib/freerider-history';
import { fetchWorkerRouteHistory, fetchWorkerRoutes } from '@/lib/freerider-sessions';
import {
  readNewRouteIds,
  readSeenRouteIds,
  writeNewRouteIds,
  writeSeenRouteIds,
} from '@/lib/freerider-storage';
import { translate } from '@/lib/i18n';

const STALE_AFTER_MS = 60 * 1000;
const AUTO_CACHE_REFRESH_MS = 30 * 1000;
const REQUEST_TIMEOUT_MS = 15 * 1000;

/**
 * Reads the worker's cached Hertz Freerider feed when the tab is opened,
 * refreshed, or while it stays focused. The app never polls hertzfreerider
 * directly; the worker throttles refreshes and serves all listeners from one
 * fetch. Focused cache reads pick up worker updates without a new Hertz fetch.
 * The displayed update time comes from the worker's last real hertz fetch, not
 * from local cache reads.
 *
 * New-route alerts are handled by the external push worker, not by this hook.
 * This hook only loads data for display and highlights routes that appeared
 * since the app last stored its seen list.
 */
export function useFreeriderRoutes() {
  const [routes, setRoutes] = useState<RouteOffer[]>([]);
  const [locations, setLocations] = useState<FreerideLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workerUnreachable, setWorkerUnreachable] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [cooldownNow, setCooldownNow] = useState(() => Date.now());
  const [refreshReadyBanner, setRefreshReadyBanner] = useState(false);
  const [newIds, setNewIds] = useState<number[]>([]);
  const [history, setHistory] = useState<RouteHistoryRecord[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const seenRef = useRef<Set<number> | null>(null);
  const newIdsRef = useRef<number[]>([]);
  const historyRef = useRef<RouteHistoryRecord[]>([]);
  const historyUpdatedAtRef = useRef(0);
  const lastUpdatedRef = useRef<number | null>(null);
  const cooldownUntilRef = useRef<number | null>(null);
  const baselineRef = useRef(false);
  const lastAttemptRef = useRef(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    let active = true;

    Promise.all([readSeenRouteIds(), readNewRouteIds()])
      .then(([ids, storedNewIds]) => {
        if (!active) return;
        seenRef.current = ids;
        newIdsRef.current = storedNewIds;
        baselineRef.current = ids.size === 0;
        setNewIds(storedNewIds);
        void clearLocalRouteHistory();
      })
      .catch(() => {})
      .finally(() => {
        if (active) setHydrated(true);
      });

    return () => {
      active = false;
    };
  }, []);

  // The store list powers from/to suggestions. The worker owns the shared
  // copy; a fresh device cache avoids an app → worker request entirely.
  useEffect(() => {
    let active = true;
    void loadFreeriderLocations().then(({ locations: list }) => {
      if (active) setLocations(list);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!refreshReadyBanner) return;
    const timer = setTimeout(() => setRefreshReadyBanner(false), 6000);
    return () => clearTimeout(timer);
  }, [refreshReadyBanner]);

  const refresh = useCallback(async (options?: { force?: boolean; skipStaleCheck?: boolean; silent?: boolean }) => {
    if (inFlightRef.current) return;
    if (
      !options?.force &&
      !options?.skipStaleCheck &&
      Date.now() - lastAttemptRef.current < STALE_AFTER_MS
    ) {
      return;
    }

    inFlightRef.current = true;
    lastAttemptRef.current = Date.now();
    setRefreshing(!options?.silent);
    setError(null);
    if (options?.force) setRefreshReadyBanner(false);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const routesResult = await fetchWorkerRoutes({
        force: options?.force,
        signal: controller.signal,
      }).then(
        (value) => ({ fulfilled: true as const, value }),
        (reason: unknown) => ({ fulfilled: false as const, reason }),
      );
      if (!routesResult.fulfilled) throw routesResult.reason;
      setWorkerUnreachable(false);
      const { routes: next, fetchedAt, nextAllowedAt } = routesResult.value;

      // Read history after routes: a bootstrap read can trigger a fresh worker
      // fetch, and we want that fetch's new records in this same refresh.
      const historyResult = await fetchWorkerRouteHistory(
        historyUpdatedAtRef.current,
        controller.signal,
      ).then(
        (value) => ({ fulfilled: true as const, value }),
        () => ({ fulfilled: false as const }),
      );
      if (historyResult.fulfilled) {
        const incoming = historyResult.value;
        const merged = mergeWorkerHistory(historyRef.current, incoming);
        historyRef.current = merged;
        historyUpdatedAtRef.current = Math.max(
          historyUpdatedAtRef.current,
          latestHistoryUpdatedAt(incoming),
        );
        setHistory(merged);
      }

      const previous = seenRef.current;
      // An empty feed is not a trustworthy baseline. Keep the last seen/new
      // state so a later real feed does not mark every route NEW.
      if (next.length === 0) {
        setRoutes([]);
      } else {
        // Only a non-empty previous list is a reliable baseline. An empty one
        // means device state was lost, so treat this load as a baseline too.
        const hasBaseline = previous !== null && previous.size > 0 && !baselineRef.current;
        // The first feed load is a baseline; routes present then are not "new".
        const appeared = hasBaseline ? next.filter((route) => !previous.has(route.id)) : [];
        baselineRef.current = false;
        const currentIds = new Set(next.map((route) => route.id));

        seenRef.current = currentIds;
        setRoutes(next);
        // Prepend so `newIds` doubles as a newest-first detection order for the UI.
        // Keep unread ids across app updates, but drop routes that left the feed.
        const appearedIds = appeared.map((route) => route.id);
        const mergedNewIds = [
          ...appearedIds,
          ...newIdsRef.current.filter((id) => currentIds.has(id) && !appearedIds.includes(id)),
        ];
        newIdsRef.current = mergedNewIds;
        setNewIds(mergedNewIds);
        void writeNewRouteIds(mergedNewIds);
        void writeSeenRouteIds(seenRef.current);
      }

      // Only move the visible timestamp when the worker reports a newer real
      // hertz fetch. Cache reads and throttled checks leave it untouched.
      if (fetchedAt && (lastUpdatedRef.current === null || fetchedAt > lastUpdatedRef.current)) {
        lastUpdatedRef.current = fetchedAt;
        setLastUpdated(fetchedAt);
      }
      const hadCooldown = cooldownUntilRef.current !== null;
      const nextCooldown = nextAllowedAt && nextAllowedAt > Date.now() ? nextAllowedAt : null;
      cooldownUntilRef.current = nextCooldown;
      setCooldownNow(Date.now());
      setCooldownUntil(nextCooldown);
      if (nextCooldown) {
        setRefreshReadyBanner(false);
      } else if (hadCooldown && !options?.force) {
        setRefreshReadyBanner(true);
      }
    } catch (cause) {
      setWorkerUnreachable(true);
      setError(
        controller.signal.aborted
          ? translate('The request timed out. Check your connection and try again.')
          : cause instanceof Error
            ? cause.message
            : translate('Could not load routes.'),
      );
    } finally {
      clearTimeout(timeout);
      inFlightRef.current = false;
      setRefreshing(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!cooldownUntil) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setCooldownNow(now);
      if (now >= (cooldownUntilRef.current ?? 0)) {
        cooldownUntilRef.current = null;
        setCooldownUntil(null);
        setRefreshReadyBanner(true);
        // Read the worker cache immediately when a new fetch becomes allowed.
        void refresh({ skipStaleCheck: true, silent: true });
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownUntil, refresh]);

  const markAllSeen = useCallback(() => {
    // An empty feed must not clear the last known baseline.
    if (routes.length === 0) return;
    seenRef.current = new Set(routes.map((route) => route.id));
    newIdsRef.current = [];
    setNewIds([]);
    void writeSeenRouteIds(seenRef.current);
    void writeNewRouteIds([]);
  }, [routes]);

  // Fetch on focus, then keep the visible list in sync with the worker cache.
  // These reads never hit hertzfreerider; pull-to-refresh remains the only
  // manual check that may trigger a throttled real fetch.
  useFocusEffect(
    useCallback(() => {
      if (!hydrated) return;
      void refresh();
      const timer = setInterval(
        () => void refresh({ skipStaleCheck: true, silent: true }),
        AUTO_CACHE_REFRESH_MS,
      );
      return () => clearInterval(timer);
    }, [hydrated, refresh]),
  );

  const cooldownSeconds = cooldownUntil
    ? Math.max(0, Math.ceil((cooldownUntil - cooldownNow) / 1000))
    : 0;

  return {
    routes,
    locations,
    loading,
    refreshing,
    error,
    workerUnreachable,
    lastUpdated,
    cooldownSeconds,
    refreshReadyBanner,
    newIds,
    history,
    hydrated,
    refresh,
    markAllSeen,
  };
}
