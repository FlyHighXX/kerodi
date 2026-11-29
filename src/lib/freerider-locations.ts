import type { FreerideLocation } from '@/lib/freerider';
import { fetchWorkerLocations } from '@/lib/freerider-sessions';
import {
  LOCATIONS_CACHE_TTL_MS,
  readCachedLocations,
  writeCachedLocations,
} from '@/lib/freerider-storage';

export type LoadedLocations = {
  locations: FreerideLocation[];
  /** Timestamp of the last real hertzfreerider locations fetch, when known. */
  fetchedAt: number | null;
  /** True when the worker was not contacted for this result. */
  fromCache: boolean;
};

let inFlight: Promise<LoadedLocations> | null = null;

/**
 * Worker-first store list with a device cache as the offline fallback.
 * A fresh local copy avoids an app → worker request entirely; a stale one
 * triggers a single shared worker read, which is throttled there before it
 * ever reaches hertzfreerider.
 */
export async function loadFreeriderLocations(): Promise<LoadedLocations> {
  const cached = await readCachedLocations();
  if (
    cached?.locations.length &&
    Date.now() - cached.fetchedAt < LOCATIONS_CACHE_TTL_MS
  ) {
    return { locations: cached.locations, fetchedAt: cached.fetchedAt, fromCache: true };
  }

  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const result = await fetchWorkerLocations();
      const fetchedAt = result.fetchedAt ?? cached?.fetchedAt ?? 0;
      await writeCachedLocations(result.locations, fetchedAt);
      return {
        locations: result.locations,
        fetchedAt: result.fetchedAt,
        fromCache: false,
      };
    } catch {
      if (cached?.locations.length) {
        return {
          locations: cached.locations,
          fetchedAt: cached.fetchedAt,
          fromCache: true,
        };
      }
      return { locations: [], fetchedAt: null, fromCache: true };
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
