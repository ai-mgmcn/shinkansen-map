import { jstDate } from './jst';
import { isStale } from './alerts';
import type { LineStatus, StatusFile } from './types';

// Delays. A train that is late is where the timetable had it some minutes ago, so a delay is applied by
// looking up the position at an earlier time. Only the train concerned is affected.

export const MAX_DELAY_MIN = 180;
export const REMOTE_MAX_AGE_MIN = 45; // shared delay information older than this is ignored
export const MIN_REPORTS = 2; // one report is not enough to move a train for everybody
const KEY = 'shinkansen.delays';

export const MIN_SUSPENSION_REPORTS = 3; // stopping a whole line needs more agreement than a delay

export interface SharedSuspension {
  line: string;
  from?: string; // a suspended section; both missing = the whole line
  to?: string;
  reports: number;
  since: string; // ISO 8601
}

export interface RemoteDelays {
  updatedAt: string; // ISO 8601
  trains: Record<string, { delayMin: number; reports: number }>;
  suspensions: SharedSuspension[];
}

export const clampDelayMin = (min: number): number => (Number.isFinite(min) ? Math.min(Math.max(Math.round(min), 0), MAX_DELAY_MIN) : 0);

/** The time to look the train up at: now, minus its delay. */
export const shiftedSec = (nowSec: number, delaySec: number): number => nowSec - delaySec;

export function parseDelays(raw: unknown): RemoteDelays {
  const o = raw as { updatedAt?: unknown; trains?: unknown } | null;
  if (!o || typeof o !== 'object' || typeof o.updatedAt !== 'string' || !o.trains || typeof o.trains !== 'object' || Array.isArray(o.trains)) {
    throw new Error('delays: invalid file');
  }
  const trains: RemoteDelays['trains'] = {};
  for (const [id, v] of Object.entries(o.trains as Record<string, unknown>)) {
    const t = v as { delayMin?: unknown; reports?: unknown } | null;
    if (!t || typeof t.delayMin !== 'number' || typeof t.reports !== 'number' || !Number.isFinite(t.delayMin) || !Number.isFinite(t.reports)) {
      throw new Error(`delays: invalid entry for ${id}`);
    }
    trains[id] = { delayMin: clampDelayMin(t.delayMin), reports: Math.max(0, Math.floor(t.reports)) };
  }
  const suspensions: SharedSuspension[] = [];
  const rawSus = (o as { suspensions?: unknown }).suspensions;
  if (rawSus !== undefined) {
    if (!Array.isArray(rawSus)) throw new Error('delays: suspensions must be an array');
    for (const v of rawSus) {
      const x = v as Partial<Record<keyof SharedSuspension, unknown>> | null;
      const okName = (n: unknown) => n === undefined || typeof n === 'string';
      if (!x || typeof x.line !== 'string' || !okName(x.from) || !okName(x.to) || typeof x.reports !== 'number' || typeof x.since !== 'string' || Number.isNaN(Date.parse(x.since))) {
        throw new Error('delays: invalid suspension');
      }
      suspensions.push({ line: x.line, from: x.from as string | undefined, to: x.to as string | undefined, reports: Math.max(0, Math.floor(x.reports)), since: x.since });
    }
  }
  return { updatedAt: o.updatedAt, trains, suspensions };
}

/**
 * The official status plus the suspensions several users agree on. The official word wins when it says
 * a line is running normally, and shared information that is too old, or has too few reports, is ignored.
 */
export function withSharedSuspensions(status: StatusFile, remote: RemoteDelays | null, now: Date, label: (reports: number) => string): StatusFile {
  if (!remote || remote.suspensions.length === 0) return status;
  const age = now.getTime() - Date.parse(remote.updatedAt);
  if (!(age >= -60_000 && age <= REMOTE_MAX_AGE_MIN * 60_000)) return status;
  const officialNormal = new Set(isStale(status.updatedAt, now) ? [] : status.lines.filter((l) => l.kind === 'normal').map((l) => l.line));
  const added: LineStatus[] = remote.suspensions
    .filter((x) => x.reports >= MIN_SUSPENSION_REPORTS && !officialNormal.has(x.line))
    .map((x) => ({ line: x.line, kind: 'suspended', from: x.from, to: x.to, since: x.since, cause: label(x.reports) }));
  return added.length === 0 ? status : { ...status, lines: [...status.lines, ...added] };
}

export interface Delay {
  min: number;
  source: 'manual' | 'shared' | 'none';
  reports: number; // number of reports behind a shared delay
}

/** The delay to apply to a train: the user's own setting wins; shared delays count only when fresh and confirmed. */
export function effectiveDelay(id: string, local: ReadonlyMap<string, number>, remote: RemoteDelays | null, now: Date): Delay {
  if (local.has(id)) return { min: clampDelayMin(local.get(id)!), source: 'manual', reports: 0 };
  const r = remote?.trains[id];
  if (!remote || !r) return { min: 0, source: 'none', reports: 0 };
  const age = now.getTime() - Date.parse(remote.updatedAt);
  if (!(age >= -60_000 && age <= REMOTE_MAX_AGE_MIN * 60_000)) return { min: 0, source: 'none', reports: 0 }; // stale (or from the future)
  if (r.reports < MIN_REPORTS || r.delayMin <= 0) return { min: 0, source: 'none', reports: r.reports };
  return { min: r.delayMin, source: 'shared', reports: r.reports };
}

export interface KeyValueStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}


/** The delays the user set today (they are forgotten the next day: the trains are different). */
export function loadLocalDelays(store: KeyValueStore, now: Date): Map<string, number> {
  try {
    const o = JSON.parse(store.getItem(KEY) ?? 'null') as { day?: string; delays?: Record<string, number> } | null;
    if (!o || o.day !== jstDate(now) || !o.delays) return new Map();
    return new Map(Object.entries(o.delays).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, clampDelayMin(v)]));
  } catch {
    return new Map();
  }
}

/** Remember a delay for a train; 0 clears it. Returns the updated map. */
export function saveLocalDelay(store: KeyValueStore, now: Date, id: string, min: number): Map<string, number> {
  const m = loadLocalDelays(store, now);
  const v = clampDelayMin(min);
  if (v === 0) m.delete(id);
  else m.set(id, v);
  try {
    store.setItem(KEY, JSON.stringify({ day: jstDate(now), delays: Object.fromEntries(m) }));
  } catch {
    /* storage full or blocked: the delay then lasts until the page is closed */
  }
  return m;
}
