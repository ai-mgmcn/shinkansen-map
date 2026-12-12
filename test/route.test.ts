import { describe, expect, it } from 'vitest';
import { composeRoute, junction } from '../src/network/route';
import { haversine } from '../src/network/geo';
import type { NetLine } from '../src/types';
import { fixtureLine } from './fixtures';

// East runs A(139.0) B(139.5) C(140.0); West continues from C: C(140.0) D(140.5) E(141.0). Both at lat 35.
const mk = (id: string, names: string[], lng0: number): NetLine => {
  const path = names.map((_, i) => [lng0 + i * 0.5, 35] as [number, number]);
  const dist = path.map((p) => haversine(path[0]!, p));
  return { ...fixtureLine(), id, name: `${id}線`, path, length: dist.at(-1)!, stations: names.map((n, i) => ({ name: n, lng: path[i]![0], lat: 35, dist: dist[i]! })) };
};
const east = mk('east', ['A', 'B', 'C'], 139);
const west = mk('west', ['C', 'D', 'E'], 140);

describe('junction', () => {
  it('is the station two lines share', () => {
    expect(junction(east, west)).toBe('C');
    expect(junction(west, east)).toBe('C');
  });
  it('is null when they share none', () => {
    expect(junction(east, mk('far', ['X', 'Y'], 150))).toBeNull();
  });
});

describe('composeRoute', () => {
  const route = composeRoute([{ line: east, from: 'A', to: 'C' }, { line: west, from: 'C', to: 'E' }]);

  it('joins the lines into one route in travel order', () => {
    expect(route.stations.map((s) => s.name)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(route.id).toBe('east+west');
    expect(route.members).toEqual(['east', 'west']);
  });
  it('lists the junction once and counts distance continuously from the start', () => {
    const d = route.stations.map((s) => s.dist);
    expect(d[0]).toBe(0);
    expect(d.every((v, i) => i === 0 || v > d[i - 1]!)).toBe(true);
    expect(d[4]).toBeCloseTo(east.length + west.length, -2);
  });
  it('has a path that passes through every station', () => {
    for (const s of route.stations) {
      const near = Math.min(...route.path.map((p) => haversine(p, [s.lng, s.lat])));
      expect(near).toBeLessThan(5);
    }
  });
  it('runs a line backwards when the train travels against its order', () => {
    const back = composeRoute([{ line: west, from: 'E', to: 'C' }, { line: east, from: 'C', to: 'A' }]);
    expect(back.id).toBe('west~+east~');
    expect(back.stations.map((s) => s.name)).toEqual(['E', 'D', 'C', 'B', 'A']);
    expect(back.path[0]![0]).toBeCloseTo(141, 3);
    expect(back.path.at(-1)![0]).toBeCloseTo(139, 3);
    expect(back.stations.map((s) => s.dist)[0]).toBe(0);
  });
  it('takes only the part of a line the train uses', () => {
    const part = composeRoute([{ line: east, from: 'B', to: 'C' }, { line: west, from: 'C', to: 'D' }]);
    expect(part.stations.map((s) => s.name)).toEqual(['B', 'C', 'D']);
    expect(part.path[0]![0]).toBeCloseTo(139.5, 3);
  });
  it('takes its look from the first line', () => {
    expect(route.color).toBe(east.color);
    expect(route.name).toBe('east線');
  });
  it('refuses a station the line does not have', () => {
    expect(() => composeRoute([{ line: east, from: 'A', to: 'Z' }])).toThrow(/not on east/);
  });
});
