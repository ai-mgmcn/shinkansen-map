import { sliceByDistance, type LngLat } from './network/geo';
import { tr } from './i18n';
import { onLine } from './membership';
import { normaliseNow, positionOf, type LineIndex } from './position';
import { placeFeatures } from './structure';
import type { NetStation, Timetable, Train, TrainPosition } from './types';

export interface Departure {
  train: Train;
  dep: number; // seconds since JST midnight at the chosen station
  dest: string; // terminus name
}

/** All departures from `station` on `lineId`, in time order (trains that terminate there are excluded). */
export function departuresFrom(tt: Timetable, lineId: string, station: string): Departure[] {
  const out: Departure[] = [];
  for (const train of tt.trains) {
    if (!onLine(train, lineId)) continue;
    const i = train.stops.findIndex((s) => s.station === station);
    if (i < 0 || i === train.stops.length - 1) continue;
    out.push({ train, dep: train.stops[i]!.dep, dest: train.stops[train.stops.length - 1]!.station });
  }
  return out.sort((x, y) => x.dep - y.dep || x.train.id.localeCompare(y.train.id));
}

/** Index of the first departure at or after `nowSec`, or the last index if all have gone. -1 if empty. */
export function nextDepartureIndex(deps: Departure[], nowSec: number): number {
  if (deps.length === 0) return -1;
  const i = deps.findIndex((d) => d.dep >= nowSec);
  return i < 0 ? deps.length - 1 : i;
}

export type Phase = 'waiting' | 'running' | 'stopped' | 'arrived' | 'suspended';

export interface StopView {
  name: string;
  lng: number;
  lat: number;
  arr: number;
  dep: number;
  state: 'passed' | 'next' | 'upcoming';
}

export interface MarkerPoint {
  lng: number;
  lat: number;
  bearing: number;
  dist: number | null; // metres along the line when known
}

export interface TripOptions {
  /** The line is suspended: the train is not moving and no arrival time can be promised. */
  suspended?: boolean;
  /**
   * When suspended, the time of day (seconds, JST) at which the train is assumed to have stopped.
   * Without it the stopping place is unknown and no position is reported.
   */
  freezeAtSec?: number | null;
}

export interface TripInfo {
  phase: Phase;
  suspended: boolean;
  progress: number; // 0..1 along the trip's distance
  origin: string;
  dest: string;
  startSec: number;
  endSec: number;
  nextStop: StopView | null;
  etaSec: number | null; // null when there is no next stop or the line is suspended
  remainingSec: number | null; // null while suspended
  stops: StopView[];
  position: TrainPosition | null; // the timetable position, only while the train is in service
  marker: MarkerPoint | null; // where to draw "you are here"; null when the place is unknown
}

/** Everything the trip card needs, derived from the clock only. */
export function tripInfo(train: Train, idx: LineIndex, nowSec: number, opts: TripOptions = {}): TripInfo | null {
  const first = train.stops[0];
  const last = train.stops[train.stops.length - 1];
  if (!first || !last || train.stops.length < 2) return null;

  const byName = new Map<string, NetStation>(idx.line.stations.map((s) => [s.name, s]));
  const wantsSuspension = !!opts.suspended;
  const freezeAt = opts.freezeAtSec ?? null;
  // A suspended train stays where it was when the suspension began.
  const clock = wantsSuspension && freezeAt !== null ? Math.min(nowSec, freezeAt) : nowSec;
  const t = normaliseNow(train, clock);

  const stops: StopView[] = [];
  for (const s of train.stops) {
    const st = byName.get(s.station);
    if (st) stops.push({ name: s.station, lng: st.lng, lat: st.lat, arr: s.arr, dep: s.dep, state: 'upcoming' });
  }
  if (stops.length < 2) return null;

  const timetablePhase = t < first.arr ? 'waiting' : t >= last.arr ? 'arrived' : 'running';
  // A train that has already finished its run is not affected by a later suspension.
  const suspended = wantsSuspension && timetablePhase !== 'arrived';
  const locationKnown = !suspended || freezeAt !== null;

  const nextIdx = timetablePhase === 'arrived' ? -1 : stops.findIndex((s) => s.arr > t);
  stops.forEach((s, i) => {
    s.state = nextIdx < 0 || i < nextIdx ? 'passed' : i === nextIdx ? 'next' : 'upcoming';
  });

  const position = locationKnown ? positionOf(train, idx, clock) : null;
  const d0 = idx.stationDist.get(stops[0]!.name)!;
  const dN = idx.stationDist.get(stops[stops.length - 1]!.name)!;
  const total = Math.abs(dN - d0);
  const progress = !position || total === 0 ? (timetablePhase === 'arrived' ? 1 : 0) : Math.min(1, Math.abs(position.dist - d0) / total);

  let marker: MarkerPoint | null = null;
  if (position) marker = { lng: position.lng, lat: position.lat, bearing: position.bearing, dist: position.dist };
  else if (locationKnown) {
    // Not yet departed: at the origin. Already arrived: at the destination.
    const at = timetablePhase === 'arrived' ? stops[stops.length - 1]! : stops[0]!;
    marker = { lng: at.lng, lat: at.lat, bearing: 0, dist: idx.stationDist.get(at.name) ?? null };
  }

  const nextStop = nextIdx >= 0 ? stops[nextIdx]! : null;
  const phase: Phase = suspended ? 'suspended' : timetablePhase === 'running' && position?.state === 'stopped' ? 'stopped' : timetablePhase;
  return {
    phase,
    suspended,
    progress: timetablePhase === 'arrived' ? 1 : progress,
    origin: stops[0]!.name,
    dest: stops[stops.length - 1]!.name,
    startSec: first.dep,
    endSec: last.arr,
    nextStop,
    etaSec: nextStop && !suspended ? Math.max(0, nextStop.arr - t) : null,
    remainingSec: suspended ? null : Math.max(0, last.arr - t),
    stops,
    position,
    marker,
  };
}

/** The stretch of track this train covers, for highlighting on the map. */
export function routePath(train: Train, idx: LineIndex): LngLat[] {
  const ds = train.stops.map((s) => idx.stationDist.get(s.station)).filter((d): d is number => d !== undefined);
  if (ds.length < 2) return [];
  return sliceByDistance(idx.line.path, idx.cum, ds[0]!, ds[ds.length - 1]!);
}

/** The same stretch as `routePath`, one feature per stretch of one kind (ground, tunnel, viaduct) so each can be drawn its own way. */
export function routeFeatures(train: Train, idx: LineIndex, props: Record<string, unknown>): GeoJSON.Feature<GeoJSON.LineString>[] {
  const ds = train.stops.map((s) => idx.stationDist.get(s.station)).filter((d): d is number => d !== undefined);
  if (ds.length < 2) return [];
  return placeFeatures(idx.line, props, ds[0]!, ds[ds.length - 1]!);
}

/** "H:MM" for a time of day; values past midnight wrap. */
export function formatHm(sec: number): string {
  const s = ((Math.floor(sec) % 86400) + 86400) % 86400;
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
}

/** "5分" / "1時間05分" (or the same in English / Chinese); under a minute shows "1分未満". */
export function formatDuration(sec: number): string {
  const m = Math.round(sec / 60);
  if (sec > 0 && m < 1) return tr('dur.under');
  if (m < 60) return tr('dur.min', { m });
  return tr('dur.hourMin', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') });
}

const HASH_PREFIX = '#trip=';

export function tripHash(trainId: string): string {
  return `${HASH_PREFIX}${encodeURIComponent(trainId)}`;
}

/** Train id from a location hash, or null. */
export function parseTripHash(hash: string): string | null {
  if (!hash.startsWith(HASH_PREFIX)) return null;
  const raw = hash.slice(HASH_PREFIX.length);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}
