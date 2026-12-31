// Finding a train by name or number, and the next trains at a station. Pure logic.
import { SERVICES } from './i18n';
import { haversine } from './network/geo';
import { normaliseNow } from './position';
import type { NetLine, NetStation, Timetable, Train } from './types';

/** Lower case, full-width to half-width, no spaces, no "号". */
export function normalise(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/号$/, '');
}

export interface SearchHit {
  train: Train;
  score: number;
  origin: string; // Japanese station names (the keys used everywhere)
  dest: string;
  depSec: number;
  endSec: number;
  state: 'running' | 'upcoming' | 'finished';
}

const serviceNames = (kind: string | undefined): string[] => {
  if (!kind) return [];
  const names = SERVICES[kind];
  return [kind, ...(names ?? [])].map(normalise);
};

/** All the names a station goes by, in every language. */
const stationNames = (l: NetLine | undefined, ja: string): string[] => {
  const s = l?.stations.find((x) => x.name === ja);
  return [ja, s?.nameEn, s?.nameZh].filter((x): x is string => !!x).map(normalise);
};

/**
 * Trains matching `query`: a service name in any language ("のぞみ", "nozomi", "希望"), a number ("101"), both
 * ("のぞみ101号"), or a station the train starts or ends at. Best matches first; among equals, trains running
 * now come first, then those yet to leave, then those that have finished.
 */
export function searchTrains(trains: Train[], lineOf: (id: string) => NetLine | undefined, query: string, nowSec: number, limit = 20): SearchHit[] {
  const q = normalise(query);
  if (q === '') return [];
  const m = /^(\D*?)(\d+)$/.exec(q); // "nozomi101" -> name + number
  const namePart = m ? m[1]! : q;
  const numPart = m ? m[2]! : '';

  const hits: SearchHit[] = [];
  for (const train of trains) {
    const first = train.stops[0];
    const last = train.stops[train.stops.length - 1];
    if (!first || !last) continue;
    const line = lineOf(train.line);
    const names = serviceNames(train.kind);
    const nameHit = namePart !== '' && names.some((n) => n.startsWith(namePart) || (namePart.length >= 2 && n.includes(namePart)));
    const numHit = numPart !== '' && train.no === numPart;
    const numPrefix = numPart !== '' && !!train.no && train.no.startsWith(numPart);

    let score = 0;
    if (nameHit && numHit) score = 100;
    else if (nameHit && numPart === '') score = 50;
    else if (namePart === '' && numHit) score = 60;
    else if (namePart === '' && numPrefix) score = 40;
    else if (namePart !== '' && !nameHit && numPart === '') {
      // not a service name: try the stations the run starts and ends at
      const ends = [...stationNames(line, first.station), ...stationNames(line, last.station)];
      if (ends.some((n) => n.includes(namePart))) score = 30;
    }
    if (score === 0) continue;

    const t = normaliseNow(train, nowSec);
    const state = t > last.arr ? 'finished' : t >= first.dep ? 'running' : 'upcoming';
    hits.push({ train, score, origin: first.station, dest: last.station, depSec: first.dep, endSec: last.arr, state });
  }
  const rank = { running: 0, upcoming: 1, finished: 2 } as const;
  hits.sort((a, b) => b.score - a.score || rank[a.state] - rank[b.state] || a.depSec - b.depSec || a.train.id.localeCompare(b.train.id));
  return hits.slice(0, Math.max(0, limit));
}

export interface NearbyStation {
  line: NetLine;
  station: NetStation;
  distM: number;
}

/** The `n` stations closest to a point (one entry per station name, on the first line that has it). */
export function nearestStations(lines: NetLine[], lng: number, lat: number, n = 3): NearbyStation[] {
  const best = new Map<string, NearbyStation>();
  for (const line of lines) {
    for (const station of line.stations) {
      const distM = haversine([lng, lat], [station.lng, station.lat]);
      const prev = best.get(station.name);
      if (!prev || distM < prev.distM) best.set(station.name, { line, station, distM });
    }
  }
  return [...best.values()].sort((a, b) => a.distM - b.distM).slice(0, Math.max(0, n));
}

export interface StationDeparture {
  train: Train;
  dep: number;
  dest: string;
}

/** The next trains to leave `station` (any line), from `nowSec` on. Trains that end there are left out. */
export function departuresAt(tt: Pick<Timetable, 'trains'>, station: string, nowSec: number, limit = 8): StationDeparture[] {
  const out: StationDeparture[] = [];
  for (const train of tt.trains) {
    const i = train.stops.findIndex((s) => s.station === station);
    if (i < 0 || i === train.stops.length - 1) continue;
    const t = normaliseNow(train, nowSec);
    const rawDep = train.stops[i]!.dep;
    if (rawDep < t) continue;
    const dep = rawDep - (t - nowSec);
    out.push({ train, dep, dest: train.stops[train.stops.length - 1]!.station });
  }
  out.sort((a, b) => a.dep - b.dep || a.train.id.localeCompare(b.train.id));
  return out.slice(0, Math.max(0, limit));
}

const WALK_M_PER_MIN = 80;
export const WALKABLE_M = 3000; // further than this, a walking time is not offered

/** Whole minutes to walk `distM` metres (at least 1), or null when it is too far to be worth saying. */
export function walkMinutes(distM: number): number | null {
  return distM > WALKABLE_M ? null : Math.max(1, Math.round(distM / WALK_M_PER_MIN));
}

export interface NearGuide {
  /** A straight line from the user to the station, for the map. */
  line: GeoJSON.Feature<GeoJSON.LineString>;
  /** South-west and north-east corners that contain both. */
  bounds: [[number, number], [number, number]];
}

/** What to draw so the user can see where they are and which way the nearest station lies. */
export function nearGuide(from: { lng: number; lat: number }, to: { lng: number; lat: number }): NearGuide {
  return {
    line: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[from.lng, from.lat], [to.lng, to.lat]] } },
    bounds: [[Math.min(from.lng, to.lng), Math.min(from.lat, to.lat)], [Math.max(from.lng, to.lng), Math.max(from.lat, to.lat)]],
  };
}

export interface StationHit {
  line: NetLine;
  station: NetStation;
}

/** Stations whose name (Japanese, English or Chinese) contains the query; one per name, on the first line that has it. */
export function searchStations(lines: NetLine[], query: string, limit = 4): StationHit[] {
  const q = normalise(query);
  if (q === '') return [];
  const seen = new Set<string>();
  const out: (StationHit & { rank: number })[] = [];
  for (const line of lines) {
    for (const station of line.stations) {
      if (seen.has(station.name)) continue;
      const names = [station.name, station.nameEn, station.nameZh].filter((x): x is string => !!x).map(normalise);
      const at = names.map((n) => n.indexOf(q)).filter((i) => i >= 0);
      if (at.length === 0) continue;
      seen.add(station.name);
      out.push({ line, station, rank: Math.min(...at) });
    }
  }
  // names that start with the query first, then by name for a stable order
  return out.sort((a, b) => a.rank - b.rank || a.station.name.localeCompare(b.station.name, 'ja')).slice(0, Math.max(0, limit)).map(({ line, station }) => ({ line, station }));
}
