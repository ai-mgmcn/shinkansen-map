export type LngLat = [number, number];

const R = 6_371_008.8; // mean Earth radius, metres
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversine(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b in degrees clockwise from north, [0, 360). */
export function bearingBetween(a: LngLat, b: LngLat): number {
  const dLng = rad(b[0] - a[0]);
  const y = Math.sin(dLng) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** cum[i] = distance in metres from path[0] to path[i]. */
export function cumulative(path: LngLat[]): number[] {
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1]! + haversine(path[i - 1]!, path[i]!));
  return cum;
}

export interface PathPoint {
  lng: number;
  lat: number;
  bearing: number; // direction of increasing distance
}

/** Point at distance `d` along the path (clamped to its ends). Path needs at least 2 points. */
export function pointAtDistance(path: LngLat[], cum: number[], d: number): PathPoint {
  const total = cum[cum.length - 1]!;
  const x = Math.min(Math.max(d, 0), total);
  let lo = 1;
  let hi = path.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! < x) lo = mid + 1;
    else hi = mid;
  }
  const a = path[lo - 1]!;
  const b = path[lo]!;
  const seg = cum[lo]! - cum[lo - 1]!;
  const f = seg === 0 ? 0 : (x - cum[lo - 1]!) / seg;
  return { lng: a[0] + (b[0] - a[0]) * f, lat: a[1] + (b[1] - a[1]) * f, bearing: bearingBetween(a, b) };
}

/** The part of the path between distances d0 and d1 (either order), with interpolated end points. */
export function sliceByDistance(path: LngLat[], cum: number[], d0: number, d1: number): LngLat[] {
  const lo = Math.min(d0, d1);
  const hi = Math.max(d0, d1);
  const p0 = pointAtDistance(path, cum, lo);
  const p1 = pointAtDistance(path, cum, hi);
  const out: LngLat[] = [[p0.lng, p0.lat]];
  for (let i = 0; i < path.length; i++) if (cum[i]! > lo && cum[i]! < hi) out.push(path[i]!);
  out.push([p1.lng, p1.lat]);
  return out;
}

/** Douglas-Peucker simplification; end points are always kept. Tolerance in metres. */
export function simplify(path: LngLat[], tolM: number): LngLat[] {
  if (path.length <= 2) return path.slice();
  const lat0 = rad(path[0]![1]);
  const kx = Math.cos(lat0) * (Math.PI / 180) * R;
  const ky = (Math.PI / 180) * R;
  const xy = path.map((p) => [p[0] * kx, p[1] * ky] as const);

  const keep = new Uint8Array(path.length);
  keep[0] = 1;
  keep[path.length - 1] = 1;
  const stack: [number, number][] = [[0, path.length - 1]];
  while (stack.length > 0) {
    const [s, e] = stack.pop()!;
    const [ax, ay] = xy[s]!;
    const [bx, by] = xy[e]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let maxD = -1;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const [px, py] = xy[i]!;
      let d: number;
      if (len2 === 0) d = Math.hypot(px - ax, py - ay);
      else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      }
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > tolM) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return path.filter((_, i) => keep[i] === 1);
}
