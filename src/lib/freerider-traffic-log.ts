export type TrafficDirection = 'app' | 'host' | 'worker' | 'hertzfreerider' | 'expo';
export type TrafficStatus = 'success' | 'failure' | 'skipped';

/** One sanitized hop in the app → worker → Hertz chain. */
export type TrafficLogEntry = {
  id: string;
  at: number;
  from: TrafficDirection;
  to: TrafficDirection;
  event: string;
  status: TrafficStatus;
  detail?: string;
  requestId?: string;
  durationMs?: number;
  httpStatus?: number;
};

export type WorkerTrafficEntry = Omit<TrafficLogEntry, 'id'> & { id: number };

const MAX_LOCAL_ENTRIES = 300;
let localEntries: TrafficLogEntry[] = [];
let localSequence = 0;
const listeners = new Set<(entry: TrafficLogEntry) => void>();

/** App-side record for a request, including failures before the worker replies. */
export function recordLocalTraffic(
  entry: Omit<TrafficLogEntry, 'id' | 'at'> & { at?: number },
): TrafficLogEntry {
  const record: TrafficLogEntry = {
    ...entry,
    id: `local-${++localSequence}`,
    at: entry.at ?? Date.now(),
  };
  localEntries = [...localEntries, record].slice(-MAX_LOCAL_ENTRIES);
  for (const listener of listeners) listener(record);
  return record;
}

export function getLocalTraffic(): TrafficLogEntry[] {
  return localEntries;
}

/** Clear this device's in-memory app-side events without touching the worker log. */
export function clearLocalTraffic() {
  localEntries = [];
}

export function subscribeLocalTraffic(listener: (entry: TrafficLogEntry) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Merge worker events with local app events. A requestId links the two views of
 * the same HTTP call; an unreachable worker is kept as a local failure only.
 */
export function mergeTrafficEntries(
  workerEntries: readonly WorkerTrafficEntry[],
  local: readonly TrafficLogEntry[] = getLocalTraffic(),
): TrafficLogEntry[] {
  const rows = new Map<string, TrafficLogEntry>();
  const byRequestId = new Map<string, TrafficLogEntry>();

  for (const entry of workerEntries) {
    const row: TrafficLogEntry = { ...entry, id: `worker-${entry.id}` };
    rows.set(row.id, row);
    if (row.requestId) byRequestId.set(row.requestId, row);
  }

  for (const entry of local) {
    const existing = entry.requestId ? byRequestId.get(entry.requestId) : undefined;
    if (existing) {
      rows.set(existing.id, {
        ...existing,
        from: entry.from,
        to: entry.to,
        status: entry.status === 'failure' ? 'failure' : existing.status,
        detail: entry.status === 'failure' ? entry.detail : existing.detail ?? entry.detail,
      });
      continue;
    }
    rows.set(entry.id, entry);
  }

  return [...rows.values()].sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
}

export function formatTrafficTime(at: number) {
  return new Date(at).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatTrafficDetail(entry: TrafficLogEntry) {
  const parts: string[] = [];
  if (entry.detail) parts.push(entry.detail);
  if (typeof entry.durationMs === 'number') parts.push(`${entry.durationMs}ms`);
  return parts.join(' · ');
}
