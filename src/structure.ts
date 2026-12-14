// Where a line runs in a tunnel or on a viaduct (the network gives each line's tunnel and viaduct ranges), for drawing and for saying so in words.
import { cumulative, sliceByDistance, type LngLat } from './network/geo';
import type { NetLine } from './types';

export type Place = 'ground' | 'tunnel' | 'viaduct';
type Marked = Pick<NetLine, 'tunnels' | 'viaducts'>;

const inside = (ranges: [number, number][] | undefined, d: number) => ranges?.some((r) => d >= r[0] && d <= r[1]) ?? false;

/** Where the line is at distance `d`: a tunnel wins over a viaduct where they overlap. */
export function placeAt(line: Marked, d: number): Place {
  if (inside(line.tunnels, d)) return 'tunnel';
  return inside(line.viaducts, d) ? 'viaduct' : 'ground';
}

export interface PlaceStretch {
  place: Place;
  coords: LngLat[];
}

/** The line (or its part between distances `from` and `to`) cut into stretches of one kind each, in order, so each can be drawn its own way. */
export function stretchesOf(line: Marked & Pick<NetLine, 'path'>, from = 0, to = Infinity): PlaceStretch[] {
  const cum = cumulative(line.path);
  const total = cum[cum.length - 1] ?? 0;
  const lo = Math.max(0, Math.min(from, to, total));
  const hi = Math.min(total, Math.max(from, to === Infinity ? total : to));
  const cuts = new Set<number>([lo, hi]);
  for (const r of [...(line.tunnels ?? []), ...(line.viaducts ?? [])]) for (const d of r) if (d > lo && d < hi) cuts.add(d);
  const at = [...cuts].sort((a, b) => a - b);
  const out: { place: Place; from: number; to: number }[] = [];
  for (let i = 1; i < at.length; i++) {
    const from = at[i - 1]!;
    const to = at[i]!;
    const place = placeAt(line, (from + to) / 2);
    const last = out[out.length - 1];
    if (last && last.place === place) last.to = to;
    else out.push({ place, from, to });
  }
  return out.map((s) => ({ place: s.place, coords: sliceByDistance(line.path, cum, s.from, s.to) }));
}

/** GeoJSON for the line, one feature per stretch, each carrying `place` and the given properties. */
export function placeFeatures(line: Marked & Pick<NetLine, 'path'>, props: Record<string, unknown>, from = 0, to = Infinity): GeoJSON.Feature<GeoJSON.LineString>[] {
  return stretchesOf(line, from, to).map((s) => ({ type: 'Feature', properties: { ...props, place: s.place }, geometry: { type: 'LineString', coordinates: s.coords } }));
}
