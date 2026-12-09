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
  bytes?: number;
};

export type WorkerTrafficEntry = Omit<TrafficLogEntry, 'id'> & { id: number };

/** One worker-local day of traffic to hertzfreerider.se. */
export type WorkerTrafficDayStats = {
  day: string;
  total: number;
  success: number;
  failure: number;
  skipped: number;
  bytes: number | null;
  events: Record<string, number>;
};

/** Memory and size of the most recent worker /logs response. */
export type WorkerTrafficLogCall = {
  at: number;
  entries: number;
  responseBytes: number;
  heapDeltaBytes: number;
  heapEstimated: boolean;
  durationMs: number;
};

export type WorkerTrafficStats = {
  generatedAt: number | null;
  timezone: string | null;
  today: WorkerTrafficDayStats | null;
  days: WorkerTrafficDayStats[];
  log: {
    entries: number;
    limit: number;
    bytes: number;
    averageBytes: number;
  } | null;
  lastCall: WorkerTrafficLogCall | null;
};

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

function padTime(value: number) {
  return String(value).padStart(2, '0');
}

/** Fixed 24-hour clock so the log column never falls back to a long locale string. */
export function formatTrafficTime(at: number) {
  const date = new Date(at);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map(padTime)
    .join(':');
}

export function formatTrafficDateTime(at: number) {
  const date = new Date(at);
  return `${date.getFullYear()}-${padTime(date.getMonth() + 1)}-${padTime(date.getDate())} ${formatTrafficTime(at)}`;
}

export function formatTrafficDetail(entry: TrafficLogEntry) {
  const parts: string[] = [];
  if (entry.detail) parts.push(entry.detail);
  if (typeof entry.durationMs === 'number') parts.push(`${entry.durationMs}ms`);
  return parts.join(' · ');
}

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalizeTrafficDay(value: unknown): WorkerTrafficDayStats | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.day)) return null;
  const success = Math.max(0, Math.floor(finiteNumber(raw.success) ?? 0));
  const failure = Math.max(0, Math.floor(finiteNumber(raw.failure) ?? 0));
  const skipped = Math.max(0, Math.floor(finiteNumber(raw.skipped) ?? 0));
  const rawBytes = finiteNumber(raw.bytes);
  const bytes = rawBytes === null ? null : Math.max(0, Math.floor(rawBytes));
  const events: Record<string, number> = {};
  if (raw.events && typeof raw.events === 'object' && !Array.isArray(raw.events)) {
    for (const [event, count] of Object.entries(raw.events as Record<string, unknown>)) {
      const eventCount = Math.max(0, Math.floor(finiteNumber(count) ?? 0));
      if (eventCount > 0) events[event] = eventCount;
    }
  }
  return {
    day: raw.day,
    total: Math.max(success + failure + skipped, Math.floor(finiteNumber(raw.total) ?? 0)),
    success,
    failure,
    skipped,
    bytes,
    events,
  };
}

/** Keep worker-provided stats bounded and typed before they reach the screen. */
export function normalizeWorkerTrafficStats(value: unknown): WorkerTrafficStats | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const days = Array.isArray(raw.days)
    ? raw.days
        .map(normalizeTrafficDay)
        .filter((day): day is WorkerTrafficDayStats => day !== null)
        .slice(-14)
    : [];
  const today = normalizeTrafficDay(raw.today) ?? days[days.length - 1] ?? null;
  const rawLog =
    raw.log && typeof raw.log === 'object' ? (raw.log as Record<string, unknown>) : null;
  const log = rawLog
    ? {
        entries: Math.max(0, Math.floor(finiteNumber(rawLog.entries) ?? 0)),
        limit: Math.max(0, Math.floor(finiteNumber(rawLog.limit) ?? 0)),
        bytes: Math.max(0, Math.floor(finiteNumber(rawLog.bytes) ?? 0)),
        averageBytes: Math.max(0, Math.floor(finiteNumber(rawLog.averageBytes) ?? 0)),
      }
    : null;

  let lastCall: WorkerTrafficLogCall | null = null;
  if (raw.lastCall && typeof raw.lastCall === 'object') {
    const call = raw.lastCall as Record<string, unknown>;
    const at = finiteNumber(call.at);
    if (at !== null) {
      lastCall = {
        at,
        entries: Math.max(0, Math.floor(finiteNumber(call.entries) ?? 0)),
        responseBytes: Math.max(0, Math.floor(finiteNumber(call.responseBytes) ?? 0)),
        heapDeltaBytes: Math.max(0, Math.floor(finiteNumber(call.heapDeltaBytes) ?? 0)),
        heapEstimated: call.heapEstimated === true,
        durationMs: Math.max(0, Math.floor(finiteNumber(call.durationMs) ?? 0)),
      };
    }
  }

  return {
    generatedAt: finiteNumber(raw.generatedAt),
    timezone: typeof raw.timezone === 'string' ? raw.timezone : null,
    today,
    days,
    log,
    lastCall,
  };
}
