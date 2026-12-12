import { describe, expect, it } from 'vitest';
import { buildGraph, nearestNode, nodesWithin, shortestPath, shortestPathBetween } from '../src/network/graph';
import type { LngLat } from '../src/network/geo';

describe('buildGraph', () => {
  it('merges vertices that share coordinates', () => {
    const g = buildGraph([[[0, 0], [1, 0]], [[1, 0], [2, 0]]]);
    expect(g.coords).toHaveLength(3);
    expect(g.adj[1]).toHaveLength(2);
  });
  it('is undirected with matching weights', () => {
    const g = buildGraph([[[0, 0], [0, 1]]]);
    expect(g.adj[0]![0]!.to).toBe(1);
    expect(g.adj[1]![0]!.to).toBe(0);
    expect(g.adj[0]![0]!.w).toBeCloseTo(g.adj[1]![0]!.w, 6);
  });
  it('skips zero-length edges', () => {
    const g = buildGraph([[[0, 0], [0, 0]]]);
    expect(g.coords).toHaveLength(1);
    expect(g.adj[0]).toEqual([]);
  });
  it('is empty for no ways', () => {
    expect(buildGraph([]).coords).toEqual([]);
  });
});

describe('buildGraph: pieces of track that stop just short of each other', () => {
  // Two pieces on one line going north, the first ending 4 m (0.00004 degrees of latitude) short of the second.
  const a: LngLat[] = [[0, 0], [0, 0.01]];
  const b: LngLat[] = [[0, 0.01004], [0, 0.02]];
  it('are joined, so a path can run across the seam', () => {
    const g = buildGraph([a, b]);
    const p = shortestPathBetween(g, [0], [3])!;
    expect(p.map((i) => g.coords[i]![1])).toEqual([0, 0.01, 0.01004, 0.02]);
  });
  it('are left apart when the gap is wider than the tolerance, or when joining is turned off', () => {
    expect(shortestPathBetween(buildGraph([a, [[0, 0.0108], [0, 0.02]]], 15, 0), [0], [3])).toBeNull(); // 89 m
    expect(shortestPathBetween(buildGraph([a, b], 0), [0], [3])).toBeNull();
  });
  it('a gap of tens of metres is joined too, and a gap of hundreds of metres as a straight stretch that is reported', () => {
    const wide: LngLat[] = [[0, 0.0102], [0, 0.02]]; // 22 m
    const g = buildGraph([a, wide], 15, 0);
    expect(shortestPathBetween(g, [0], [3])).not.toBeNull(); // joined as one cut track, without the wider-gap rule
    const far: LngLat[] = [[0, 0.015], [0, 0.02]]; // 550 m
    const h = buildGraph([a, far]);
    expect(shortestPathBetween(h, [0], [3])).not.toBeNull();
    expect(h.seams).toHaveLength(1);
    expect(h.seams![0]![2]).toBeGreaterThan(500);
    expect(buildGraph([a, [[0, 0.1], [0, 0.11]]]).seams).toBeUndefined(); // 9 km apart: not one track
  });
  it('a seam is also closed when the pieces are connected, but only the long way round', () => {
    // two tracks that join far away (a loop of 20 km), each cut in the middle, the cut ends 30 m apart on the same track
    const west: LngLat[] = [[0, 0], [0, 0.01]];
    const east: LngLat[] = [[0, 0.01027], [0, 0.02]];
    const loop: LngLat[] = [[0, 0.02], [0.1, 0.02], [0.1, 0], [0, 0]];
    const g = buildGraph([west, east, loop], 15, 0);
    expect(g.coords).toHaveLength(6);
    const path = shortestPathBetween(g, [0], [3])!;
    const len = path.slice(1).reduce((s, v, i) => s + Math.hypot(g.coords[v]![0] - g.coords[path[i]!]![0], g.coords[v]![1] - g.coords[path[i]!]![1]), 0);
    expect(len).toBeLessThan(0.03); // across the seam, not round the loop
  });
  it('only a dead end is joined: a piece that passes by within the tolerance is not (two tracks side by side stay two)', () => {
    const through: LngLat[] = [[0, 0], [0, 0.005], [0, 0.01]];
    const beside: LngLat[] = [[0.00005, 0], [0.00005, 0.005], [0.00005, 0.01]]; // 5 m east, not touching
    const g = buildGraph([through, beside]);
    expect(g.adj[1]).toHaveLength(2); // no link added to the middle vertices
  });
  it('a piece already connected is not linked to itself again', () => {
    const g = buildGraph([[[0, 0], [0, 0.00005], [0, 0.0001]]]);
    expect(g.adj.map((e) => e.length)).toEqual([1, 2, 1]);
  });
});

describe('nearestNode / nodesWithin', () => {
  const g = buildGraph([[[0, 0], [0, 0.01], [0, 0.02]]]);
  it('finds the closest vertex and its distance', () => {
    const r = nearestNode(g, [0.0001, 0.0101])!;
    expect(r.node).toBe(1);
    expect(r.distM).toBeLessThan(20);
  });
  it('is null for an empty graph', () => {
    expect(nearestNode(buildGraph([]), [0, 0])).toBeNull();
  });
  it('lists every vertex within a radius', () => {
    expect(nodesWithin(g, [0, 0.01], 50)).toEqual([1]);
    expect(nodesWithin(g, [0, 0.01], 2000).sort()).toEqual([0, 1, 2]);
    expect(nodesWithin(g, [5, 5], 100)).toEqual([]);
  });
});

describe('shortestPath', () => {
  it('walks a chain', () => {
    const g = buildGraph([[[0, 0], [0, 1], [0, 2], [0, 3]]]);
    expect(shortestPath(g, 0, 3)).toEqual([0, 1, 2, 3]);
    expect(shortestPath(g, 3, 0)).toEqual([3, 2, 1, 0]);
  });
  it('returns a single vertex when from equals to', () => {
    const g = buildGraph([[[0, 0], [0, 1]]]);
    expect(shortestPath(g, 1, 1)).toEqual([1]);
  });
  it('returns null when unreachable', () => {
    const g = buildGraph([[[0, 0], [0, 1]], [[5, 5], [5, 6]]]);
    expect(shortestPath(g, 0, 3)).toBeNull();
  });
  it('prefers the shorter of two routes', () => {
    // direct 0->1 (short) vs detour 0->2->3->1 (long)
    const g = buildGraph([
      [[0, 0], [0.001, 0]],
      [[0, 0], [0, 1], [1, 1], [0.001, 0]],
    ]);
    expect(shortestPath(g, 0, 1)).toEqual([0, 1]);
  });
});

describe('shortestPathBetween', () => {
  it('starts from whichever source is closer', () => {
    // A----(long)----B----(short)----C ; sources {A, C}, target {B}
    const g = buildGraph([
      [[0, 0], [1, 0]],
      [[1, 0], [1.001, 0]],
    ]);
    const path = shortestPathBetween(g, [0, 2], [1])!;
    expect(path[0]).toBe(2);
    expect(path).toEqual([2, 1]);
  });
  it('ends at whichever target is closer', () => {
    const g = buildGraph([[[0, 0], [0.001, 0], [1, 0]]]);
    expect(shortestPathBetween(g, [0], [1, 2])).toEqual([0, 1]);
  });
  it('returns null with no reachable target', () => {
    const g = buildGraph([[[0, 0], [0, 1]], [[5, 5], [5, 6]]]);
    expect(shortestPathBetween(g, [0], [3])).toBeNull();
  });
  it('returns null for empty source or target sets', () => {
    const g = buildGraph([[[0, 0], [0, 1]]]);
    expect(shortestPathBetween(g, [], [1])).toBeNull();
    expect(shortestPathBetween(g, [0], [])).toBeNull();
  });
  it('is optimal on a grid (exercises the heap under load)', () => {
    const n = 14;
    const ways: LngLat[][] = [];
    for (let i = 0; i < n; i++) {
      ways.push(Array.from({ length: n }, (_, j) => [j * 0.001, i * 0.001] as LngLat));
      ways.push(Array.from({ length: n }, (_, j) => [i * 0.001, j * 0.001] as LngLat));
    }
    const g = buildGraph(ways);
    expect(g.coords).toHaveLength(n * n);
    const from = g.coords.findIndex((c) => c[0] === 0 && c[1] === 0);
    const to = g.coords.findIndex((c) => Math.abs(c[0] - (n - 1) * 0.001) < 1e-9 && Math.abs(c[1] - (n - 1) * 0.001) < 1e-9);
    const path = shortestPath(g, from, to)!;
    expect(path).toHaveLength(2 * (n - 1) + 1); // Manhattan distance, never a detour
    expect(path[0]).toBe(from);
    expect(path[path.length - 1]).toBe(to);
  });
});
