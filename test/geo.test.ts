import { describe, expect, it } from 'vitest';
import { bearingBetween, cumulative, haversine, pointAtDistance, simplify, sliceByDistance, type LngLat } from '../src/network/geo';

const DEG = 111195; // metres per degree of latitude (R = 6371008.8 m)

describe('haversine', () => {
  it('is zero for identical points', () => {
    expect(haversine([139, 35], [139, 35])).toBe(0);
  });
  it('measures one degree of latitude', () => {
    expect(Math.abs(haversine([0, 0], [0, 1]) - DEG)).toBeLessThan(5);
  });
  it('shrinks a degree of longitude with latitude', () => {
    const eq = haversine([0, 0], [1, 0]);
    const at60 = haversine([0, 60], [1, 60]);
    expect(at60 / eq).toBeCloseTo(0.5, 2);
  });
  it('is symmetric', () => {
    expect(haversine([139, 35], [140, 36])).toBeCloseTo(haversine([140, 36], [139, 35]), 6);
  });
});

describe('bearingBetween', () => {
  it.each([
    ['north', [0, 1], 0],
    ['east', [1, 0], 90],
    ['south', [0, -1], 180],
    ['west', [-1, 0], 270],
  ] as [string, LngLat, number][])('%s', (_n, to, deg) => {
    expect(bearingBetween([0, 0], to)).toBeCloseTo(deg, 3);
  });
  it('stays within [0, 360)', () => {
    const b = bearingBetween([139, 35], [138.9, 34.9]);
    expect(b).toBeGreaterThanOrEqual(0);
    expect(b).toBeLessThan(360);
  });
});

describe('cumulative', () => {
  it('starts at zero and grows by segment length', () => {
    const path: LngLat[] = [[0, 0], [0, 1], [0, 3]];
    const c = cumulative(path);
    expect(c[0]).toBe(0);
    expect(Math.abs(c[1]! - DEG)).toBeLessThan(5);
    expect(Math.abs(c[2]! - 3 * DEG)).toBeLessThan(15);
  });
  it('handles a single point', () => {
    expect(cumulative([[1, 1]])).toEqual([0]);
  });
});

describe('pointAtDistance', () => {
  const path: LngLat[] = [[0, 0], [0, 1], [0, 2]];
  const cum = cumulative(path);

  it('returns the start for 0 and clamps negatives', () => {
    expect(pointAtDistance(path, cum, 0)).toMatchObject({ lng: 0, lat: 0 });
    expect(pointAtDistance(path, cum, -50)).toMatchObject({ lng: 0, lat: 0 });
  });
  it('returns the end for the full length and clamps overshoot', () => {
    expect(pointAtDistance(path, cum, cum[2]!)).toMatchObject({ lat: 2 });
    expect(pointAtDistance(path, cum, 1e9)).toMatchObject({ lat: 2 });
  });
  it('interpolates inside a segment and reports its bearing', () => {
    const p = pointAtDistance(path, cum, DEG * 1.5);
    expect(p.lat).toBeCloseTo(1.5, 2);
    expect(p.bearing).toBeCloseTo(0, 3);
  });
  it('finds the right segment with many points', () => {
    const long: LngLat[] = Array.from({ length: 50 }, (_, i) => [0, i * 0.1]);
    const c = cumulative(long);
    const p = pointAtDistance(long, c, c[37]! + 10);
    expect(p.lat).toBeGreaterThan(3.7);
    expect(p.lat).toBeLessThan(3.71);
  });
  it('works with a two-point path', () => {
    const two: LngLat[] = [[0, 0], [1, 0]];
    expect(pointAtDistance(two, cumulative(two), 1000).bearing).toBeCloseTo(90, 3);
  });
  it('does not divide by zero on a zero-length segment', () => {
    const p: LngLat[] = [[0, 0], [0, 0], [0, 1]];
    const r = pointAtDistance(p, cumulative(p), 0);
    expect(Number.isFinite(r.lat)).toBe(true);
  });
});

describe('sliceByDistance', () => {
  const path: LngLat[] = [[0, 0], [0, 1], [0, 2]];
  const cum = cumulative(path);

  it('includes interpolated ends and interior vertices', () => {
    const s = sliceByDistance(path, cum, DEG * 0.5, DEG * 1.5);
    expect(s).toHaveLength(3);
    expect(s[0]![1]).toBeCloseTo(0.5, 2);
    expect(s[1]).toEqual([0, 1]);
    expect(s[2]![1]).toBeCloseTo(1.5, 2);
  });
  it('is the same regardless of argument order', () => {
    expect(sliceByDistance(path, cum, DEG * 1.5, DEG * 0.5)).toEqual(sliceByDistance(path, cum, DEG * 0.5, DEG * 1.5));
  });
  it('has no interior vertices for a short slice', () => {
    expect(sliceByDistance(path, cum, 100, 200)).toHaveLength(2);
  });
  it('is two equal points for an empty slice', () => {
    const s = sliceByDistance(path, cum, 500, 500);
    expect(s).toHaveLength(2);
    expect(s[0]).toEqual(s[1]);
  });
});

describe('simplify', () => {
  it('returns a copy for paths of two points or fewer', () => {
    const one: LngLat[] = [[0, 0]];
    const two: LngLat[] = [[0, 0], [1, 1]];
    expect(simplify(one, 10)).toEqual(one);
    expect(simplify(two, 10)).toEqual(two);
    expect(simplify(two, 10)).not.toBe(two);
  });
  it('drops collinear points', () => {
    const p: LngLat[] = [[0, 0], [0, 0.01], [0, 0.02], [0, 0.03], [0, 0.04]];
    expect(simplify(p, 5)).toEqual([[0, 0], [0, 0.04]]);
  });
  it('keeps a real corner', () => {
    const p: LngLat[] = [[0, 0], [0.01, 0], [0.01, 0.01]];
    expect(simplify(p, 5)).toHaveLength(3);
  });
  it('drops the corner when the tolerance is large enough', () => {
    const p: LngLat[] = [[0, 0], [0.01, 0], [0.01, 0.01]];
    expect(simplify(p, 1e6)).toEqual([[0, 0], [0.01, 0.01]]);
  });
  it('always keeps both end points', () => {
    const p: LngLat[] = [[0, 0], [0.001, 0.002], [0.002, 0], [0.003, 0.002], [0.004, 0]];
    const s = simplify(p, 50);
    expect(s[0]).toEqual(p[0]);
    expect(s[s.length - 1]).toEqual(p[p.length - 1]);
  });
  it('handles a closed path whose ends coincide', () => {
    const p: LngLat[] = [[0, 0], [0.01, 0.01], [0, 0]];
    expect(simplify(p, 5)).toHaveLength(3);
    expect(simplify(p, 1e6)).toHaveLength(2);
  });
});
