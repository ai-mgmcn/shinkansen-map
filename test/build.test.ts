import { describe, expect, it } from 'vitest';
import { buildLine, candidatesFor, waysOf, type LineSpec, type OsmRelation, type OsmStationNode } from '../src/network/build';
import { haversine, type LngLat } from '../src/network/geo';

const way = (pts: LngLat[]) => ({ type: 'way', geometry: pts.map(([lon, lat]) => ({ lat, lon })) });
const rel = (...ways: LngLat[][]): OsmRelation => ({ members: ways.map(way) });
const node = (name: string, lon: number, lat: number): OsmStationNode => ({ lat, lon, tags: { name } });
const spec = (stations: string[]): LineSpec => ({ id: 't', name: 'テスト新幹線', nameEn: 'Test', color: '#fff', livery: { upper: '#111111', lower: '#222222', stripe: '#333333' }, stations });

/** A straight track along the equator from lng 0 to `end`, one vertex every 0.01 degrees. */
const track = (lat: number, end = 0.1): LngLat[] => Array.from({ length: Math.round(end / 0.01) + 1 }, (_, i) => [i * 0.01, lat] as LngLat);

describe('waysOf', () => {
  it('keeps only ways with at least two points', () => {
    const r: OsmRelation = {
      members: [way([[0, 0], [1, 1]]), { type: 'node' }, { type: 'way' }, { type: 'way', geometry: [{ lat: 0, lon: 0 }] }],
    };
    expect(waysOf(r)).toEqual([[[0, 0], [1, 1]]]);
  });
  it('converts {lat, lon} to [lng, lat]', () => {
    expect(waysOf({ members: [{ type: 'way', geometry: [{ lat: 35, lon: 139 }, { lat: 36, lon: 140 }] }] })[0]![0]).toEqual([139, 35]);
  });
});

describe('candidatesFor', () => {
  const nodes = [node('東京', 1, 2), node('東京駅', 3, 4), node('東京ステーション', 5, 6), { lat: 7, lon: 8 }];
  it('matches the bare name and the 駅 form only', () => {
    expect(candidatesFor('東京', nodes).map((n) => [n.lon, n.lat])).toEqual([[1, 2], [3, 4]]);
  });
  it('is empty when nothing matches', () => {
    expect(candidatesFor('大阪', nodes)).toEqual([]);
  });
});

describe('buildLine', () => {
  // Two parallel tracks that only join at the far end (lng 0.1), like an up and a down line.
  const up = track(0.0001);
  const down = track(-0.0001);
  const crossover: LngLat[] = [[0.1, 0.0001], [0.1, -0.0001]];
  const relation = rel(up, down, crossover);
  const stations = [node('S1', 0.02, 0), node('S2', 0.05, 0), node('S3', 0.08, 0)];

  it('routes along one track instead of detouring through a distant crossover', () => {
    const { line, warnings } = buildLine(spec(['S1', 'S2', 'S3']), relation, stations);
    expect(warnings).toEqual([]);
    const direct = haversine([0.02, 0], [0.08, 0]);
    // The path starts at the first station and ends at the last; a detour would add ~10 km.
    expect(line.length).toBeGreaterThan(direct * 0.95);
    expect(line.length).toBeLessThan(direct * 1.1);
  });

  it('reports station distances that start at zero and increase', () => {
    const { line } = buildLine(spec(['S1', 'S2', 'S3']), relation, stations);
    expect(line.stations.map((s) => s.name)).toEqual(['S1', 'S2', 'S3']);
    expect(line.stations[0]!.dist).toBe(0);
    expect(line.stations[1]!.dist).toBeGreaterThan(0);
    expect(line.stations[2]!.dist).toBeGreaterThan(line.stations[1]!.dist);
    expect(line.stations[2]!.dist).toBeCloseTo(line.length, 3);
  });

  it('with exactEnds, ends at the track point closest to each end station, not the first one reached near it', () => {
    // a single track with a vertex every ~110 m, going on past the end station
    const one = rel(Array.from({ length: 101 }, (_, i) => [Math.round(i * 0.001 * 1000) / 1000, 0] as LngLat));
    const st = [node('A', 0.02, 0.0005), node('B', 0.06, 0.0005)];
    const loose = buildLine(spec(['A', 'B']), one, st, { simplifyM: 0 }).line;
    const exact = buildLine(spec(['A', 'B']), one, st, { simplifyM: 0, exactEnds: true }).line;
    expect(exact.stations.map((s) => s.lng)).toEqual([0.02, 0.06]);
    expect(loose.stations[1]!.lng).toBeLessThan(0.06); // the first vertex within reach of B, short of it
    expect(exact.length).toBeGreaterThan(loose.length);
  });
  it('a spur keeps the line it belongs to', () => {
    expect(buildLine({ ...spec(['S1', 'S2']), branchOf: 'main' }, relation, stations).line.branchOf).toBe('main');
    expect(buildLine(spec(['S1', 'S2']), relation, stations).line).not.toHaveProperty('branchOf');
  });

  it('carries over the line metadata and snaps stations onto the track', () => {
    const { line } = buildLine(spec(['S1', 'S2']), relation, stations);
    expect(line).toMatchObject({ id: 't', name: 'テスト新幹線', nameEn: 'Test', color: '#fff', livery: { stripe: '#333333' } });
    expect(Math.abs(line.stations[0]!.lat)).toBeCloseTo(0.0001, 6);
  });

  it('warns about stations missing from OSM but still builds the rest', () => {
    const { line, warnings } = buildLine(spec(['S1', 'Nowhere', 'S2']), relation, stations);
    expect(line.stations.map((s) => s.name)).toEqual(['S1', 'S2']);
    expect(warnings).toEqual(['t: station "Nowhere" not found in OSM']);
  });

  it('rejects stations that are too far from the track', () => {
    const far = [...stations, node('Far', 0.05, 1)];
    const { line, warnings } = buildLine(spec(['S1', 'Far', 'S2']), relation, far);
    expect(line.stations.map((s) => s.name)).toEqual(['S1', 'S2']);
    expect(warnings[0]).toMatch(/station "Far" is \d+ m from the track/);
  });

  it('picks the closest of several same-name nodes', () => {
    const dup = [node('S1', 0.02, 5), node('S1', 0.02, 0), node('S2', 0.05, 0)];
    const { line, warnings } = buildLine(spec(['S1', 'S2']), relation, dup);
    expect(warnings).toEqual([]);
    expect(line.stations).toHaveLength(2);
  });

  it('throws when fewer than two stations are usable', () => {
    expect(() => buildLine(spec(['S1', 'Nowhere']), relation, stations)).toThrow('fewer than 2 usable stations');
  });

  it('falls back to a straight line (with a warning) when the track is disconnected', () => {
    const split = rel(track(0, 0.04), track(0, 0.1).map(([x, y]) => [x + 0.06, y] as LngLat));
    const nodes = [node('S1', 0.01, 0), node('S2', 0.03, 0), node('S3', 0.09, 0)];
    const { line, warnings } = buildLine(spec(['S1', 'S2', 'S3']), split, nodes);
    expect(warnings).toEqual(['t: no track path between "S2" and "S3" (drawn as a straight line)']);
    expect(line.stations).toHaveLength(3);
    expect(line.stations[2]!.dist).toBeGreaterThan(line.stations[1]!.dist);
  });

  it('falls back to a straight line when the very first leg has no track', () => {
    const split = rel(track(0, 0.03), track(0, 0.1).map(([x, y]) => [x + 0.06, y] as LngLat));
    const nodes = [node('S1', 0.01, 0), node('S2', 0.08, 0)];
    const { line, warnings } = buildLine(spec(['S1', 'S2']), split, nodes);
    expect(warnings[0]).toContain('no track path between "S1" and "S2"');
    expect(line.stations[1]!.dist).toBeGreaterThan(0);
  });

  it('treats a huge detour as a track gap rather than drawing it', () => {
    // S1 and S2 are 2 km apart but the only connection is a 200 km loop north.
    const a: LngLat[] = [[0, 0], [0.01, 0]];
    const b: LngLat[] = [[0.02, 0], [0.03, 0]];
    const loop: LngLat[] = [[0.01, 0], [0.01, 1], [0.02, 1], [0.02, 0]];
    const nodes = [node('S1', 0.0, 0), node('S2', 0.03, 0)];
    const { line, warnings } = buildLine(spec(['S1', 'S2']), rel(a, b, loop), nodes);
    expect(warnings[0]).toContain('track gap forces a long detour');
    expect(line.length).toBeLessThan(5000);
  });

  it('respects a custom snap limit', () => {
    const off = [...stations, node('Off', 0.05, 0.005)]; // ~555 m from the track
    const loose = buildLine(spec(['S1', 'Off', 'S3']), relation, off); // default limit 1500 m
    expect(loose.line.stations.map((s) => s.name)).toEqual(['S1', 'Off', 'S3']);
    const strict = buildLine(spec(['S1', 'Off', 'S3']), relation, off, { maxSnapM: 100 });
    expect(strict.line.stations.map((s) => s.name)).toEqual(['S1', 'S3']);
    expect(strict.warnings[0]).toContain('(limit 100 m)');
  });

  it('rejects every station when the snap limit is tighter than the track offset', () => {
    expect(() => buildLine(spec(['S1', 'S2']), relation, stations, { maxSnapM: 1 })).toThrow('fewer than 2 usable stations');
  });

  it('keeps zero distance between two stations that share a track point', () => {
    const twin = [node('S1', 0.02, 0), node('S2', 0.02, 0), node('S3', 0.05, 0)];
    const { line } = buildLine(spec(['S1', 'S2', 'S3']), relation, twin);
    expect(line.stations[1]!.dist).toBe(line.stations[0]!.dist);
    expect(line.stations[2]!.dist).toBeGreaterThan(line.stations[1]!.dist);
  });

  it('simplifies the path without moving stations off it', () => {
    const wiggly: LngLat[] = Array.from({ length: 101 }, (_, i) => [i * 0.001, 0] as LngLat);
    const { line } = buildLine(spec(['S1', 'S2']), rel(wiggly), [node('S1', 0, 0), node('S2', 0.1, 0)], { simplifyM: 20 });
    expect(line.path.length).toBeLessThan(10);
    expect(line.stations[1]!.dist).toBeCloseTo(line.length, 3);
  });
});
