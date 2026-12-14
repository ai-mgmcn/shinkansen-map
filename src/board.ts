// What the panel shows for one station: the trains that leave it next, on every line (like the departure board in the station),
// and the stations the map offers to tap. Pure logic.
import { trainLines } from './membership';
import { departuresAt } from './search';
import type { NetLine, NetStation, Timetable, Train } from './types';

export interface BoardRow {
  train: Train;
  dep: number; // seconds since JST midnight, at this station
  dest: string; // Japanese name of the terminus
  line: NetLine; // the line the train is on at this station (for a through train: the one that serves the station)
}

/**
 * The line a train leaves `station` on. A through train changes line on its way, and at the station where two lines meet
 * (Shin-Osaka, Hakata) it is the line that also has the next stop; otherwise the first of its lines that has the station.
 */
export function lineAtStation(train: Pick<Train, 'line' | 'lines' | 'stops'>, station: string, lines: NetLine[]): NetLine | undefined {
  const own = trainLines(train)
    .map((id) => lines.find((x) => x.id === id))
    .filter((l): l is NetLine => !!l && l.stations.some((s) => s.name === station));
  const i = train.stops.findIndex((s) => s.station === station);
  const next = i >= 0 ? train.stops[i + 1]?.station : undefined;
  return own.find((l) => l.stations.some((s) => s.name === next)) ?? own[0];
}

/** The next `limit` trains to leave `station` from `nowSec` on, on any line, soonest first. A train that ends there is left out. */
export function stationBoard(tt: Pick<Timetable, 'trains'>, lines: NetLine[], station: string, nowSec: number, limit = 12): BoardRow[] {
  const out: BoardRow[] = [];
  for (const d of departuresAt(tt, station, nowSec, Number.POSITIVE_INFINITY)) {
    const line = lineAtStation(d.train, station, lines);
    if (line) out.push({ ...d, line });
    if (out.length >= limit) break;
  }
  return out;
}

/** The lines that stop at a station, in network order. A spur counts as its main line: it is listed only where that line is not. */
export function linesAtStation(lines: NetLine[], station: string): NetLine[] {
  const here = lines.filter((l) => l.stations.some((s) => s.name === station));
  return here.filter((l) => !l.branchOf || !here.some((m) => m.id === l.branchOf));
}

/** The lines the panel offers on their own (a spur is part of its main line). */
export const mainLines = (lines: NetLine[]): NetLine[] => lines.filter((l) => !l.branchOf);

/** Where a station is (the first line that has it), or undefined. */
export function findStation(lines: NetLine[], station: string): { line: NetLine; station: NetStation } | undefined {
  for (const line of lines) {
    const s = line.stations.find((x) => x.name === station);
    if (s) return { line, station: s };
  }
  return undefined;
}

/** One point per station (a station shared by several lines is one point), for the layer of stations that can be tapped. */
export function stationPoints(lines: NetLine[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const seen = new Set<string>();
  const features: GeoJSON.Feature<GeoJSON.Point>[] = [];
  for (const l of lines) {
    for (const s of l.stations) {
      if (seen.has(s.name)) continue;
      seen.add(s.name);
      features.push({ type: 'Feature', properties: { name: s.name, color: l.color }, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } });
    }
  }
  return { type: 'FeatureCollection', features };
}
