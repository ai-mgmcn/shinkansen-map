import { parseDelays, type RemoteDelays } from './delay';
import type { Network, StatusFile, Timetable } from './types';

export type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export async function loadJson(url: string, fetchFn: FetchLike = fetch as FetchLike): Promise<unknown> {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: HTTP ${res.status}`);
  return res.json();
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isPoint = (p: unknown) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number';
/** Absent, or a string: optional text fields that the page uses as text (a number there would break searching and drawing). */
const optText = (v: unknown) => v === undefined || typeof v === 'string';
const isLivery = (v: unknown) => isObj(v) && typeof v.upper === 'string' && typeof v.lower === 'string' && typeof v.stripe === 'string';

/**
 * Tunnel and viaduct ranges only decorate the drawing: a malformed one is dropped, not a reason to refuse the whole file.
 * (Each kept range is a pair of numbers, from < to.)
 */
function tidyRanges(line: Record<string, unknown>): void {
  for (const key of ['tunnels', 'viaducts']) {
    if (line[key] === undefined) continue;
    const v = line[key];
    const ok = Array.isArray(v) ? v.filter((r) => Array.isArray(r) && r.length === 2 && typeof r[0] === 'number' && typeof r[1] === 'number' && r[0] < r[1]) : [];
    if (ok.length > 0) line[key] = ok;
    else delete line[key];
  }
}

export function parseNetwork(raw: unknown): Network {
  if (!isObj(raw)) throw new Error('network: not an object');
  if (typeof raw.source !== 'string') throw new Error('network: missing source');
  if (typeof raw.generatedAt !== 'string') throw new Error('network: missing generatedAt');
  if (!optText(raw.version)) throw new Error('network: version must be text');
  if (!Array.isArray(raw.lines) || raw.lines.length === 0) throw new Error('network: lines must be a non-empty array');

  for (const l of raw.lines) {
    if (!isObj(l) || typeof l.id !== 'string' || typeof l.name !== 'string' || typeof l.color !== 'string' || typeof l.length !== 'number') {
      throw new Error('network: invalid line');
    }
    const lv = l.livery;
    if (!isObj(lv) || typeof lv.upper !== 'string' || typeof lv.lower !== 'string' || typeof lv.stripe !== 'string') {
      throw new Error(`network: invalid livery in ${l.id}`);
    }
    if (!Array.isArray(l.path) || l.path.length < 2 || !l.path.every(isPoint)) throw new Error(`network: invalid path in ${l.id}`);
    if (!Array.isArray(l.stations) || l.stations.length < 2) throw new Error(`network: line ${l.id} needs at least 2 stations`);
    for (const s of l.stations) {
      if (!isObj(s) || typeof s.name !== 'string' || typeof s.lng !== 'number' || typeof s.lat !== 'number' || typeof s.dist !== 'number') {
        throw new Error(`network: invalid station in ${l.id}`);
      }
    }
    tidyRanges(l);
  }
  // A spur belongs to another line of the file (one that is not a spur itself).
  const mains = new Set(raw.lines.filter((l) => isObj(l) && l.branchOf === undefined).map((l) => (l as { id: string }).id));
  for (const l of raw.lines as { id: string; branchOf?: unknown }[]) {
    if (l.branchOf !== undefined && (typeof l.branchOf !== 'string' || !mains.has(l.branchOf))) throw new Error(`network: ${l.id} is a branch of a line the file does not have`);
  }
  return raw as unknown as Network;
}

/** The newest timetable file format this page understands. A newer file is refused rather than misread. */
export const SCHEMA_VERSION = 1;

export function parseTimetable(raw: unknown): Timetable {
  if (!isObj(raw)) throw new Error('timetable: not an object');
  if (raw.schemaVersion !== undefined && (!Number.isInteger(raw.schemaVersion) || (raw.schemaVersion as number) < 1 || (raw.schemaVersion as number) > SCHEMA_VERSION)) {
    throw new Error(`timetable: unsupported schemaVersion ${String(raw.schemaVersion)}`);
  }
  if (typeof raw.source !== 'string') throw new Error('timetable: missing source');
  if (typeof raw.updatedAt !== 'string') throw new Error('timetable: missing updatedAt');
  if (typeof raw.illustrative !== 'boolean') throw new Error('timetable: missing illustrative flag');
  if (!optText(raw.networkVersion)) throw new Error('timetable: networkVersion must be text');
  if (!Array.isArray(raw.trains)) throw new Error('timetable: trains must be an array');

  for (const t of raw.trains) {
    if (!isObj(t) || typeof t.id !== 'string' || typeof t.line !== 'string' || typeof t.name !== 'string') {
      throw new Error('timetable: invalid train');
    }
    if (t.dir !== 'down' && t.dir !== 'up') throw new Error(`timetable: invalid direction in ${t.id}`);
    if (!optText(t.kind) || !optText(t.no) || !optText(t.days)) throw new Error(`timetable: kind, no and days must be text in ${t.id}`);
    if (t.way !== undefined && t.way !== 'down' && t.way !== 'up') throw new Error(`timetable: invalid way in ${t.id}`);
    if (t.lines !== undefined && !(Array.isArray(t.lines) && t.lines.every((l) => typeof l === 'string'))) throw new Error(`timetable: invalid lines in ${t.id}`);
    if (!Array.isArray(t.stops)) throw new Error(`timetable: stops must be an array in ${t.id}`);
    for (const s of t.stops) {
      if (!isObj(s) || typeof s.station !== 'string' || typeof s.arr !== 'number' || typeof s.dep !== 'number') {
        throw new Error(`timetable: invalid stop in ${t.id}`);
      }
    }
  }
  if (raw.routes !== undefined) {
    if (!Array.isArray(raw.routes)) throw new Error('timetable: routes must be an array');
    for (const r of raw.routes) {
      if (!isObj(r) || typeof r.id !== 'string' || !Array.isArray(r.path) || r.path.length < 2 || !r.path.every(isPoint) || !Array.isArray(r.stations) || r.stations.length < 2) {
        throw new Error('timetable: invalid route');
      }
      // A route is drawn and named like a line: it needs a colour, a paint scheme and its names.
      if (typeof r.color !== 'string' || !isLivery(r.livery) || typeof r.name !== 'string' || typeof r.nameEn !== 'string') throw new Error(`timetable: route ${r.id} needs a color, a livery and its names`);
      tidyRanges(r);
    }
  }
  return raw as unknown as Timetable;
}

export function parseStatus(raw: unknown): StatusFile {
  if (!isObj(raw)) throw new Error('status: not an object');
  if (typeof raw.source !== 'string') throw new Error('status: missing source');
  if (typeof raw.updatedAt !== 'string') throw new Error('status: missing updatedAt');
  if (!Array.isArray(raw.lines)) throw new Error('status: lines must be an array');
  const kinds = ['normal', 'delay', 'suspended', 'unknown'];
  for (const l of raw.lines) {
    if (!isObj(l) || typeof l.line !== 'string' || typeof l.kind !== 'string' || !kinds.includes(l.kind)) {
      throw new Error('status: invalid line entry');
    }
    if (l.since !== undefined && (typeof l.since !== 'string' || Number.isNaN(Date.parse(l.since)))) {
      throw new Error('status: invalid since');
    }
    if (l.at !== undefined && (typeof l.at !== 'string' || Number.isNaN(Date.parse(l.at)))) {
      throw new Error('status: invalid at');
    }
    for (const k of ['from', 'to', 'cause', 'detail'] as const) {
      if (!optText(l[k])) throw new Error(`status: invalid ${k}`);
    }
  }
  return raw as unknown as StatusFile;
}

/**
 * Why this timetable cannot be shown with this network, or null when it can. A timetable made with another network is not
 * (it names the version it was made with); one that names none (older files) must fit: every train on a line or route of it,
 * every stop a station of that line or route. A train the page cannot place would otherwise be drawn wrong or not at all.
 */
export function pairProblem(tt: Timetable, net: Network): string | null {
  if (tt.networkVersion !== undefined && tt.networkVersion !== net.version) return `made with network ${tt.networkVersion}, not ${net.version ?? 'one without a version'}`;
  const at = new Map([...net.lines, ...(tt.routes ?? [])].map((l) => [l.id, new Set(l.stations.map((s) => s.name))]));
  for (const t of tt.trains) {
    const names = at.get(t.line);
    if (!names) return `${t.id}: the network has no line ${t.line}`;
    const off = t.stops.find((s) => !names.has(s.station));
    if (off) return `${t.id}: ${off.station} is not a station of ${t.line}`;
  }
  return null;
}

/** Status is optional: any failure degrades to an empty status instead of breaking the map. */
export async function loadStatus(url: string, fetchFn?: FetchLike): Promise<StatusFile> {
  try {
    return parseStatus(await loadJson(url, fetchFn));
  } catch {
    return { source: 'unavailable', updatedAt: new Date(0).toISOString(), lines: [] };
  }
}

/** Shared delay reports are optional too: no file, or a broken one, simply means no shared delays. */
export async function loadDelays(url: string, fetchFn?: FetchLike): Promise<RemoteDelays | null> {
  try {
    return parseDelays(await loadJson(url, fetchFn));
  } catch {
    return null;
  }
}
