// "Show every train": where all in-service trains are right now. Pure logic, no DOM.
import { tr, stationName, trainTitle } from './i18n';
import { trainFreeze } from './section';
import { shiftedSec } from './delay';
import { onLine } from './membership';
import { normaliseNow, positionOf, segmentAt, type LineIndex } from './position';
import type { StatusFile, Timetable, Train, TrainPosition } from './types';
import { jstSeconds } from './position';
import { formatDuration } from './trip';

export const HALTED_COLOR = '#94a3b8';

export interface FleetTrain {
  train: Train;
  idx: LineIndex;
  pos: TrainPosition;
  halted: boolean; // on a suspended line: frozen where it was when the suspension began
  at: number; // time of day (s, JST) the position is looked up at: now (or the start of a suspension) minus the delay
  delaySec: number; // how late this train is
}

export interface FleetSnapshot {
  trains: FleetTrain[];
  moving: number;
  halted: number;
  /** In service on a suspended line whose stopping place is unknown: counted but not drawn. */
  unknown: number;
}

/**
 * Every train in service at `now`. Positions come from the timetable only. Trains on a suspended line
 * are frozen at the position they had when the suspension began, or left out when that is not known.
 * `lineId` limits the result to one line.
 */
export function fleetSnapshot(
  tt: Timetable,
  indices: Map<string, LineIndex>,
  status: StatusFile,
  now: Date,
  lineId: string | null = null,
  delayOf: (trainId: string) => number = () => 0,
): FleetSnapshot {
  const nowSec = jstSeconds(now);
  // With no suspension at all (the usual case) nothing needs working out per train.
  const anySuspension = status.lines.some((l) => l.kind === 'suspended');
  const noRule = { suspended: false, freezeAt: null as number | null };
  const ruleFor = (train: Train, idx: LineIndex) => {
    if (!anySuspension) return noRule;
    const f = trainFreeze(status, train, idx.line.stations, now, nowSec);
    return { suspended: f.suspended, freezeAt: f.freezeAtSec };
  };

  const trains: FleetTrain[] = [];
  let unknown = 0;
  for (const train of tt.trains) {
    if (lineId && !onLine(train, lineId)) continue;
    const idx = indices.get(train.line);
    if (!idx) continue;
    const r = ruleFor(train, idx);

    const delaySec = delayOf(train.id);
    if (r.suspended && r.freezeAt === null) {
      if (positionOf(train, idx, shiftedSec(nowSec, delaySec))) unknown++;
      continue;
    }
    const at = shiftedSec(r.suspended ? Math.min(nowSec, r.freezeAt!) : nowSec, delaySec);
    const pos = positionOf(train, idx, at);
    if (pos) trains.push({ train, idx, pos, halted: r.suspended, at, delaySec });
  }
  const halted = trains.filter((t) => t.halted).length;
  return { trains, moving: trains.length - halted, halted, unknown };
}

export interface FleetFeatureProps {
  id: string;
  name: string;
  line: string;
  color: string;
  halted: boolean;
  /** The line the train is on right now (for a through train, the member line under it). */
  on: string;
  /** A line is in focus and this train is on a stretch that is not part of it. */
  off: boolean;
}

/**
 * Points for the map layer: one per train, coloured by the line it is on at this moment (grey when halted).
 * A through train changes colour as it crosses from one line to the next; with `focusLine` set, trains on
 * stretches outside that line are marked `off` so the map can fade them.
 */
export function fleetGeoJSON(s: FleetSnapshot, focusLine: string | null = null): GeoJSON.FeatureCollection<GeoJSON.Point, FleetFeatureProps> {
  return {
    type: 'FeatureCollection',
    features: s.trains.map((t) => {
      const seg = segmentAt(t.idx, t.pos.dist);
      return {
        type: 'Feature',
        properties: {
          id: t.train.id,
          name: trainTitle(t.idx.line, t.train.stops[t.train.stops.length - 1]!.station, undefined, t.train),
          line: t.train.line,
          color: t.halted ? HALTED_COLOR : seg.color,
          halted: t.halted,
          on: seg.id,
          off: focusLine !== null && seg.id !== focusLine,
        },
        geometry: { type: 'Point', coordinates: [t.pos.lng, t.pos.lat] },
      };
    }),
  };
}

/** The `max` trains closest to `centre`, nearest first (3D models are only built for these). */
export function nearestTrains(s: FleetSnapshot, centre: { lng: number; lat: number }, max: number): FleetTrain[] {
  const k = Math.cos((centre.lat * Math.PI) / 180);
  const d2 = (t: FleetTrain) => ((t.pos.lng - centre.lng) * k) ** 2 + (t.pos.lat - centre.lat) ** 2;
  return [...s.trains].sort((a, b) => d2(a) - d2(b)).slice(0, Math.max(0, max));
}

/** Button caption, e.g. "全列車 123". */
export function fleetLabel(s: FleetSnapshot | null, on: boolean): string {
  if (!on || !s) return tr('fleet.show');
  return tr('fleet.count', { n: s.trains.length });
}

/** One-line summary shown while the fleet is on. */
export function fleetSummary(s: FleetSnapshot): string {
  const parts = [tr('fleet.moving', { n: s.moving })];
  if (s.halted > 0) parts.push(tr('fleet.halted', { n: s.halted }));
  if (s.unknown > 0) parts.push(tr('fleet.unknown', { n: s.unknown }));
  return parts.join(tr('fleet.sep'));
}

export interface TrainTag {
  title: string;
  phase: 'running' | 'stopped' | 'suspended';
  status: string; // 走行中 / 停車中 / 運転見合わせ
  where: string; // "Nagoya → Kyoto" or "stopped at Nagoya"
  next: string | null; // next stop and time to it; null when halted or finished
}

/** What the floating label above a train says: which train, where it is, and its state. */
export function trainTag(ft: FleetTrain): TrainTag {
  const { train, idx } = ft;
  const stops = train.stops;
  const name = (ja: string) => stationName(idx.line, ja);
  const t = normaliseNow(train, ft.at);
  const nextI = stops.findIndex((s) => s.arr > t);
  const prev = nextI > 0 ? stops[nextI - 1]! : nextI < 0 ? stops[stops.length - 1]! : undefined;
  const next = nextI >= 0 ? stops[nextI]! : undefined;
  const dwelling = !!prev && t < prev.dep; // still in the station it reached last

  const phase = ft.halted ? 'suspended' : dwelling ? 'stopped' : 'running';
  let where: string;
  if (dwelling) where = tr('tag.at', { a: name(prev!.station) });
  else if (prev && next) where = tr(ft.halted ? 'tag.haltedAt' : 'tag.between', { a: name(prev.station), b: name(next.station) });
  else where = tr('tag.at', { a: name((prev ?? next)!.station) });

  const nextText =
    next && !ft.halted
      ? tr('tag.next', { a: name(next.station) }) + ' · ' + tr('tag.eta', { d: formatDuration(Math.max(0, next.arr - t)) })
      : null;
  return { title: trainTitle(idx.line, stops[stops.length - 1]!.station, undefined, train), phase, status: tr(`phase.${phase}`), where, next: nextText };
}
