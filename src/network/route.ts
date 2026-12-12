// Through routes: one train that runs on several lines (Tokyo -> Hakata over Tokaido + Sanyo) is drawn on a
// single path made by joining the lines end to end.
import type { NetLine, NetStation } from '../types';
import { cumulative, sliceByDistance, type LngLat } from './geo';

export interface Leg {
  line: NetLine;
  from: string; // station name where the train enters this line
  to: string; // station name where it leaves
}

/** The station two lines share (their junction), or null. When there are several, the first on `a`. */
export function junction(a: NetLine, b: NetLine): string | null {
  const names = new Set(b.stations.map((s) => s.name));
  return a.stations.find((s) => names.has(s.name))?.name ?? null;
}

const round = (p: LngLat): LngLat => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];

/**
 * One line made from the legs, in the order the train travels. Each leg's track is cut between its entry and
 * exit stations (reversed when the train runs against the line's own order). Station distances are measured
 * along the joined path, increasing in the direction of travel.
 */
export function composeRoute(legs: Leg[]): NetLine {
  const path: LngLat[] = [];
  const stations: NetStation[] = [];
  let base = 0;
  for (const leg of legs) {
    const at = new Map(leg.line.stations.map((s) => [s.name, s]));
    const a = at.get(leg.from);
    const b = at.get(leg.to);
    if (!a || !b) throw new Error(`route: ${leg.from} or ${leg.to} is not on ${leg.line.id}`);
    const cum = cumulative(leg.line.path);
    let part = sliceByDistance(leg.line.path, cum, a.dist, b.dist).map(round);
    const forward = b.dist >= a.dist;
    if (!forward) part = part.reverse();
    path.push(...(path.length > 0 ? part.slice(1) : part));

    const inside = leg.line.stations.filter((s) => s.dist >= Math.min(a.dist, b.dist) && s.dist <= Math.max(a.dist, b.dist));
    if (!forward) inside.reverse();
    for (const s of inside) {
      if (stations.length > 0 && stations[stations.length - 1]!.name === s.name) continue; // the shared junction
      stations.push({ ...s, dist: base + Math.abs(s.dist - a.dist) });
    }
    base += Math.abs(b.dist - a.dist);
  }
  const first = legs[0]!.line;
  const last = stations[stations.length - 1]!;
  return {
    ...first,
    id: legs.map((l) => `${l.line.id}${l.line.stations.findIndex((s) => s.name === l.from) > l.line.stations.findIndex((s) => s.name === l.to) ? '~' : ''}`).join('+'),
    path,
    length: Math.max(last.dist, cumulative(path).at(-1) ?? 0),
    stations,
    members: legs.map((l) => l.line.id),
  };
}

export interface Segment {
  /** The line the train is on up to this distance along the route (inclusive). */
  id: string;
  color: string;
  end: number;
}

/**
 * Which line each stretch of a through route belongs to, from the junction stations. The last stretch has no end
 * (Infinity). Null for a route that cannot be split (no members, or a junction that is not on the route): the
 * caller then uses the route's own colour.
 */
export function routeSegments(route: NetLine, lineById: (id: string) => NetLine | undefined): Segment[] | null {
  const members = route.members;
  if (!members || members.length < 2) return null;
  const lines = members.map((id) => lineById(id));
  if (lines.some((l) => !l)) return null;
  const segs: Segment[] = [];
  for (let k = 0; k < lines.length; k++) {
    let end = Infinity;
    if (k < lines.length - 1) {
      const j = junction(lines[k]!, lines[k + 1]!);
      const st = j === null ? undefined : route.stations.find((s) => s.name === j);
      if (!st) return null;
      end = st.dist;
    }
    segs.push({ id: lines[k]!.id, color: lines[k]!.color, end });
  }
  return segs;
}
