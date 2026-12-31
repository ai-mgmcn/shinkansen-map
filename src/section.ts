// Suspensions can cover only part of a line ("A to B"). Which trains are affected, and where they stop,
// depends on where each train is relative to that section.
import { FREEZE_MAX_AGE_MIN, disruptionsFor, recentEnough, suspensionStartSec } from './alerts';
import { trainLines } from './membership';
import { normaliseNow } from './position';
import type { LineStatus, StatusFile, Train } from './types';

const DAY = 86400;

export interface Freeze {
  /** The suspension concerns this train at all (it travels over some of the suspended section). */
  affected: boolean;
  /** Time of day (s, JST) the train stands still from. null = unknown. */
  freezeAtSec: number | null;
}

/**
 * The part of a route a suspension covers, as station indexes (inclusive), or null for "the whole line".
 * A station the route does not have is read as the whole line: the cautious reading.
 */
export function sectionRange(stations: { name: string }[], from?: string, to?: string): { lo: number; hi: number } | null {
  if (from === undefined && to === undefined) return null;
  const at = (n: string | undefined, dflt: number) => (n === undefined ? dflt : stations.findIndex((s) => s.name === n));
  const a = at(from, 0);
  const b = at(to, stations.length - 1);
  if (a < 0 || b < 0) return null;
  return { lo: Math.min(a, b), hi: Math.max(a, b) };
}

/**
 * Where a train stands because of one suspension that began at `startSec` (null = unknown).
 * - It has already gone past the section: not affected.
 * - It is on its way to or through the section: it stops where it is at the start, or, if it had not yet
 *   reached the last station before the section, at that station.
 */
export function sectionFreeze(train: Train, stations: { name: string }[], dis: Pick<LineStatus, 'from' | 'to'>, startSec: number | null, nowSec: number): Freeze {
  const range = sectionRange(stations, dis.from, dis.to);
  if (!range) return { affected: true, freezeAtSec: startSec };

  const stops = train.stops.map((s) => ({ ...s, i: stations.findIndex((x) => x.name === s.station) })).filter((s) => s.i >= 0);
  // A leg between two stops uses the section when it covers at least one of its stretches.
  const covers = (a: number, b: number) => Math.min(Math.max(a, b), range.hi) > Math.max(Math.min(a, b), range.lo);
  let first = -1;
  let last = -1;
  for (let k = 0; k + 1 < stops.length; k++) {
    if (covers(stops[k]!.i, stops[k + 1]!.i)) {
      if (first < 0) first = k;
      last = k;
    }
  }
  if (first < 0) return { affected: false, freezeAtSec: null };

  const before = stops[first]!; // the last stop before the section
  const after = stops[last + 1]!; // the first stop after it
  const frame = (t: number) => normaliseNow(train, t); // moves a time past midnight into the train's own day
  const ref = startSec ?? nowSec;
  const shift = frame(ref) - ref;
  const at = ref + shift;
  if (at >= after.arr) return { affected: false, freezeAtSec: null }; // already through
  if (startSec === null) return { affected: true, freezeAtSec: null };
  const frozen = at >= before.dep ? at : Math.max(at, before.arr);
  return { affected: true, freezeAtSec: ((frozen - shift) % DAY + DAY) % DAY };
}

export interface TrainFreeze {
  /** The disruption to tell the user about. */
  dis: LineStatus | undefined;
  /** The train stands still now because of it. */
  suspended: boolean;
  /** Time of day it stopped, when known. */
  freezeAtSec: number | null;
}

/**
 * What the status file means for one train: a suspension that covers part of its way stops it (at the
 * start of the suspension, or in front of the section); one it has already passed does not. A suspension
 * with an unknown start leaves its position unknown. Delays concern the whole line.
 */
export function trainFreeze(status: StatusFile, train: Pick<Train, 'line' | 'lines' | 'stops'>, stations: { name: string }[], now: Date, nowSec: number): TrainFreeze {
  const all = trainLines(train).flatMap((id) => disruptionsFor(status, id, now));
  // A notice is shown for 24 hours, but only a recent one stops trains: an old one may be over, and the page keeps it.
  const hits = all
    .filter((d) => d.kind === 'suspended' && recentEnough(d, status, now, FREEZE_MAX_AGE_MIN))
    .map((d) => ({ d, f: sectionFreeze(train as Train, stations, d, suspensionStartSec(d, now), nowSec) }))
    .filter((x) => x.f.affected);
  if (hits.length === 0) return { dis: all.find((d) => d.kind === 'delay'), suspended: false, freezeAtSec: null };
  // An unknown start is the more cautious reading; otherwise the earliest stop wins (in the train's own day frame).
  const norm = (t: number) => normaliseNow(train as Train, t);
  const pick = hits.find((x) => x.f.freezeAtSec === null) ?? hits.sort((a, b) => norm(a.f.freezeAtSec!) - norm(b.f.freezeAtSec!))[0]!;
  const f = pick.f.freezeAtSec;
  return { dis: pick.d, suspended: f === null || norm(f) <= norm(nowSec), freezeAtSec: f };
}
