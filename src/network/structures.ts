// Which parts of a line run in a tunnel or on a bridge / viaduct, as distance ranges along the line's path, from the OpenStreetMap
// ways of the line that carry a `tunnel` or `bridge` tag. The page draws the line and the train differently there: a tunnel is not
// "on the ground", and a viaduct passes over what the map shows as buildings and roads.
import { cumulative, type LngLat } from './geo';

export type Range = [number, number];

export interface OsmStructureWay {
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
}

export interface Structures {
  tunnels: Range[];
  viaducts: Range[];
}

export interface StructureOptions {
  maxOffM?: number; // a vertex of a way further than this from the path is not on it
  minLenM?: number; // shorter stretches are dropped (a footbridge over the track is not one)
  mergeGapM?: number; // tunnel stretches closer than this are one (the way is cut at every portal and hatch)
  viaductGapM?: number; // the same for viaducts, which are cut more often (a short embankment between two spans is still the viaduct)
}

/** `tunnel=yes` is a tunnel (a culvert or a passage through a building is not); any `bridge` value but `no` is a bridge or viaduct. */
export function kindOf(tags: Record<string, string> | undefined): 'tunnel' | 'viaduct' | null {
  if (!tags) return null;
  if (tags.tunnel === 'yes') return 'tunnel';
  if (tags.bridge && tags.bridge !== 'no') return 'viaduct';
  return null;
}

const M_PER_DEG = 111_320;

/** The nearest point of the path to `p`: how far along the path it is, and how far off. */
export function projectOnPath(path: LngLat[], cum: number[], p: LngLat): { dist: number; off: number } {
  let best = { dist: 0, off: Infinity };
  const k = Math.cos((p[1] * Math.PI) / 180);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const bx = (b[0] - a[0]) * k * M_PER_DEG;
    const by = (b[1] - a[1]) * M_PER_DEG;
    const px = (p[0] - a[0]) * k * M_PER_DEG;
    const py = (p[1] - a[1]) * M_PER_DEG;
    const len2 = bx * bx + by * by;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, (px * bx + py * by) / len2));
    const off = Math.hypot(px - t * bx, py - t * by);
    if (off < best.off) best = { dist: cum[i - 1]! + t * (cum[i]! - cum[i - 1]!), off };
  }
  return best;
}

function mergeRanges(ranges: Range[], gap: number, minLen: number): Range[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out: Range[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r[0] - last[1] <= gap) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out.filter((r) => r[1] - r[0] >= minLen).map((r) => [Math.round(r[0]), Math.round(r[1])]);
}

export function structureRanges(path: LngLat[], ways: OsmStructureWay[], opts: StructureOptions = {}): Structures {
  const maxOff = opts.maxOffM ?? 30;
  const minLen = opts.minLenM ?? 60;
  const gap = opts.mergeGapM ?? 80;
  const viaductGap = opts.viaductGapM ?? 300;
  const cum = cumulative(path);
  const found: Structures = { tunnels: [], viaducts: [] };
  for (const w of ways) {
    const kind = kindOf(w.tags);
    if (!kind || !w.geometry || w.geometry.length < 2) continue;
    const near = w.geometry.map((g) => projectOnPath(path, cum, [g.lon, g.lat])).filter((q) => q.off <= maxOff);
    if (near.length < 2) continue;
    const ds = near.map((q) => q.dist);
    (kind === 'tunnel' ? found.tunnels : found.viaducts).push([Math.min(...ds), Math.max(...ds)]);
  }
  return { tunnels: mergeRanges(found.tunnels, gap, minLen), viaducts: mergeRanges(found.viaducts, viaductGap, minLen) };
}
