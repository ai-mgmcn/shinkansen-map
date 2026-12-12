import type { Segment } from './network/route';
import { cumulative, pointAtDistance } from './network/geo';
import type { NetLine, Train, TrainPosition } from './types';

const DAY = 86400;

/** A line plus the lookups needed to place trains on it. Build once per line. */
export interface LineIndex {
  line: NetLine;
  cum: number[];
  stationDist: Map<string, number>;
  /** For a through route: which member line each stretch belongs to (see routeSegments). */
  segments?: Segment[];
}

/** The line a train is on at `dist` metres along its route (the route itself when it has no parts). */
export function segmentAt(idx: LineIndex, dist: number): { id: string; color: string } {
  const seg = idx.segments?.find((s) => dist <= s.end + 1);
  return seg ? { id: seg.id, color: seg.color } : { id: idx.line.id, color: idx.line.color };
}

export function indexLine(line: NetLine): LineIndex {
  return { line, cum: cumulative(line.path), stationDist: new Map(line.stations.map((s) => [s.name, s.dist])) };
}

/** Seconds since JST midnight for a given instant. */
export function jstSeconds(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return (get('hour') % 24) * 3600 + get('minute') * 60 + get('second');
}

/** Smoothstep: trains accelerate out of a station and brake into the next one. f in [0,1]. */
export function ease(f: number): number {
  const x = Math.min(Math.max(f, 0), 1);
  return x * x * (3 - 2 * x);
}

/** Normalise "now" so that a train running past midnight is still found. */
export function normaliseNow(train: Train, nowSec: number): number {
  const first = train.stops[0]!;
  const last = train.stops[train.stops.length - 1]!;
  return nowSec < first.arr && nowSec + DAY <= last.arr ? nowSec + DAY : nowSec;
}

const flip = (b: number) => (b + 180) % 360;

/**
 * Estimated position of one train at `nowSec`, snapped to the track. It depends only on the clock,
 * never on when the page was opened, so reloading shows where the train is now, not where it began.
 * Returns null when the train is not in service. Timetable-based: delays are not reflected.
 */
export function positionOf(train: Train, idx: LineIndex, nowSec: number): TrainPosition | null {
  const { stops } = train;
  if (stops.length < 2) return null;
  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  const t = normaliseNow(train, nowSec);
  if (t < first.arr || t > last.arr) return null;

  const make = (dist: number, towards: number, state: TrainPosition['state']): TrainPosition => {
    const p = pointAtDistance(idx.line.path, idx.cum, dist);
    return {
      id: train.id,
      name: train.name,
      line: train.line,
      dir: train.dir,
      lng: p.lng,
      lat: p.lat,
      bearing: towards >= dist ? p.bearing : flip(p.bearing),
      dist,
      state,
    };
  };

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    const da = idx.stationDist.get(a.station);
    const db = idx.stationDist.get(b.station);
    if (da === undefined || db === undefined) continue;

    if (t >= a.arr && t <= a.dep) return make(da, db, 'stopped');
    if (t > a.dep && t < b.arr) {
      const f = ease((t - a.dep) / (b.arr - a.dep));
      return make(da + (db - da) * f, db, 'running');
    }
  }

  // Arrived at the final stop. Only valid at the very end of the window: an unresolvable earlier
  // leg must not make the train appear at its terminus.
  if (t >= last.arr) {
    const dl = idx.stationDist.get(last.station);
    const dp = idx.stationDist.get(stops[stops.length - 2]!.station);
    if (dl !== undefined && dp !== undefined) return make(dl, dp === dl ? dl : dl + (dl - dp), 'stopped');
  }
  return null;
}
