import { haversine, type LngLat } from './geo';

interface Edge {
  to: number;
  w: number;
}

export interface Graph {
  coords: LngLat[];
  adj: Edge[][];
  /** Links that were added where the data has a gap in the track, longest first: [from vertex, to vertex, metres]. */
  seams?: [number, number, number][];
}

/**
 * Undirected graph from polylines; vertices with identical coordinates are merged. Pieces of track that stop just short of
 * each other (the data has the two ends a few metres apart, not on one shared point) are joined: a dead end is linked to
 * the nearest vertex of another piece within `snapM`. Where the data really lacks some track, a dead end is linked to the
 * nearest dead end of another piece within `gapM` (a straight stretch of at most that length), so that the rest of the line
 * still follows the track. Without this the whole stretch between two stations would be drawn as one straight chord,
 * through towns.
 */
export function buildGraph(ways: LngLat[][], snapM = 15, gapM = 1000): Graph {
  const index = new Map<string, number>();
  const coords: LngLat[] = [];
  const adj: Edge[][] = [];

  const idOf = (p: LngLat): number => {
    const key = `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
    let id = index.get(key);
    if (id === undefined) {
      id = coords.length;
      index.set(key, id);
      coords.push(p);
      adj.push([]);
    }
    return id;
  };

  for (const way of ways) {
    for (let i = 1; i < way.length; i++) {
      const a = idOf(way[i - 1]!);
      const b = idOf(way[i]!);
      if (a === b) continue;
      const w = haversine(coords[a]!, coords[b]!);
      adj[a]!.push({ to: b, w });
      adj[b]!.push({ to: a, w });
    }
  }
  const g: Graph = { coords, adj };
  if (snapM > 0) joinSeams(g, snapM, gapM);
  return g;
}

function components(g: Graph): { comp: number[]; count: number } {
  const n = g.coords.length;
  const comp = new Array<number>(n).fill(-1);
  let count = 0;
  for (let s = 0; s < n; s++) {
    if (comp[s]! >= 0) continue;
    const stack = [s];
    comp[s] = count;
    while (stack.length > 0) {
      const v = stack.pop()!;
      for (const e of g.adj[v]!) if (comp[e.to]! < 0) (comp[e.to] = count, stack.push(e.to));
    }
    count++;
  }
  return { comp, count };
}

/** Dead ends this close are one track that was cut (tracks side by side are never joined: they are not dead ends). */
const SEAM_M = 60;

const link = (g: Graph, a: number, b: number, w: number) => {
  g.adj[a]!.push({ to: b, w });
  g.adj[b]!.push({ to: a, w });
};

/** Joins the pieces of track that do not meet (see buildGraph). */
function joinSeams(g: Graph, snapM: number, gapM: number): void {
  const n = g.coords.length;
  let { comp, count } = components(g);
  const cell = 0.0004; // about 40 m
  const key = (p: LngLat) => `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`;
  const grid = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const k = key(g.coords[i]!);
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  }
  // The dead ends of the data as it came (joining makes some of them look joined, but a gap is between these).
  const deadEnds: number[] = [];
  for (let i = 0; i < n; i++) if (g.adj[i]!.length === 1) deadEnds.push(i);

  // 1. a dead end that stops a few metres from another piece
  const near: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (g.adj[i]!.length !== 1) continue;
    const p = g.coords[i]!;
    const cx = Math.floor(p[0] / cell);
    const cy = Math.floor(p[1] / cell);
    let best = -1;
    let bestD = snapM;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (comp[j] === comp[i]) continue;
          const d = haversine(p, g.coords[j]!);
          if (d < bestD) (bestD = d, best = j);
        }
      }
    }
    if (best >= 0) near.push([i, best, bestD]);
  }
  for (const [a, b, w] of near) link(g, a, b, w);

  // 1b. two dead ends close together that are only connected the long way round (or not at all): the seam of one track
  const cut: [number, number, number][] = [];
  for (const i of deadEnds) {
    for (const j of deadEnds) {
      if (j <= i) continue;
      const d = haversine(g.coords[i]!, g.coords[j]!);
      if (d > SEAM_M || g.adj[i]!.some((e) => e.to === j)) continue;
      const way = shortestPathBetween(g, [i], [j]);
      let len = 0;
      for (let k = 1; way && k < way.length; k++) len += haversine(g.coords[way[k - 1]!]!, g.coords[way[k]!]!);
      if (!way || len > d * 10 + 1000) cut.push([i, j, d]);
    }
  }
  for (const [a, b, w] of cut) link(g, a, b, w);

  // 2. track that is missing: each dead end of a piece is linked to the nearest dead end of another piece, within gapM
  ({ comp, count } = components(g));
  if (count < 2 || gapM <= snapM) return;
  const ends = deadEnds;
  const seams: [number, number, number][] = [];
  const done = new Set<string>();
  for (const i of ends) {
    let best = -1;
    let bestD = gapM;
    for (const j of ends) {
      if (comp[j] === comp[i]) continue;
      const d = haversine(g.coords[i]!, g.coords[j]!);
      if (d < bestD) (bestD = d, best = j);
    }
    const id = best < 0 ? '' : `${Math.min(i, best)}-${Math.max(i, best)}`;
    if (best >= 0 && !done.has(id)) {
      done.add(id);
      seams.push([i, best, bestD]);
    }
  }
  for (const [a, b, w] of seams) link(g, a, b, w);
  if (seams.length > 0) g.seams = seams.sort((x, y) => y[2] - x[2]);
}

/** Index of the vertex closest to `p`, with its distance in metres. Null for an empty graph. */
export function nearestNode(g: Graph, p: LngLat): { node: number; distM: number } | null {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < g.coords.length; i++) {
    const d = haversine(g.coords[i]!, p);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best < 0 ? null : { node: best, distM: bestD };
}

class MinHeap {
  private items: [number, number][] = []; // [priority, node]
  get size() {
    return this.items.length;
  }
  push(pri: number, node: number) {
    const a = this.items;
    a.push([pri, node]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p]![0] <= a[i]![0]) break;
      [a[p], a[i]] = [a[i]!, a[p]!];
      i = p;
    }
  }
  pop(): [number, number] {
    const a = this.items;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l]![0] < a[m]![0]) m = l;
        if (r < a.length && a[r]![0] < a[m]![0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top;
  }
}

/** All vertices within `radiusM` metres of `p`. */
export function nodesWithin(g: Graph, p: LngLat, radiusM: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < g.coords.length; i++) if (haversine(g.coords[i]!, p) <= radiusM) out.push(i);
  return out;
}

/**
 * Shortest path (Dijkstra) from any of `sources` to any of `targets`, as vertex indices, or null
 * when no target is reachable. Using vertex sets lets the path pick the track (e.g. up vs down
 * line) that actually connects two stations, instead of being forced onto one fixed vertex.
 */
export function shortestPathBetween(g: Graph, sources: number[], targets: number[]): number[] | null {
  const isTarget = new Set(targets);
  const dist = new Float64Array(g.coords.length).fill(Infinity);
  const prev = new Int32Array(g.coords.length).fill(-1);
  const heap = new MinHeap();
  for (const s of sources) {
    dist[s] = 0;
    heap.push(0, s);
  }

  let found = -1;
  while (heap.size > 0) {
    const [d, u] = heap.pop();
    if (d > dist[u]!) continue;
    if (isTarget.has(u)) {
      found = u;
      break;
    }
    for (const { to: v, w } of g.adj[u]!) {
      const nd = d + w;
      if (nd < dist[v]!) {
        dist[v] = nd;
        prev[v] = u;
        heap.push(nd, v);
      }
    }
  }
  if (found < 0) return null;
  const out: number[] = [];
  for (let v = found; v !== -1; v = prev[v]!) out.push(v);
  return out.reverse();
}

/** Shortest path between two vertices, or null when unreachable. */
export function shortestPath(g: Graph, from: number, to: number): number[] | null {
  return shortestPathBetween(g, [from], [to]);
}
