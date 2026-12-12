import { describe, expect, it } from 'vitest';
import { routeSegments } from '../src/network/route';
import { fleetGeoJSON, type FleetSnapshot } from '../src/fleet';
import { indexLine, segmentAt, type LineIndex } from '../src/position';
import type { NetLine, Train } from '../src/types';

const st = (name: string, dist: number) => ({ name, lng: 0, lat: 0, dist });
const line = (id: string, color: string, names: string[], members?: string[]): NetLine =>
  ({ id, name: id, nameEn: id, color, length: 0, livery: { upper: '#fff', lower: '#fff', stripe: '#000' }, path: [[0, 0], [1, 0]], stations: names.map((n, i) => st(n, i * 1000)), ...(members ? { members } : {}) }) as unknown as NetLine;

// Kyushu: 鹿児島中央, 博多.  Sanyo: 博多, 新大阪.  The route joins them at 博多.
const kyushu = line('kyushu', '#f80', ['鹿児島中央', '博多']);
const sanyo = line('sanyo', '#0cf', ['博多', '新大阪']);
const route = line('kyushu~+sanyo~', '#f80', ['鹿児島中央', '博多', '新大阪'], ['kyushu', 'sanyo']);
const byId = (id: string) => [kyushu, sanyo].find((l) => l.id === id);

describe('routeSegments', () => {
  it('splits a through route at the junction, in travel order, last stretch open-ended', () => {
    expect(routeSegments(route, byId)).toEqual([
      { id: 'kyushu', color: '#f80', end: 1000 },
      { id: 'sanyo', color: '#0cf', end: Infinity },
    ]);
  });
  it('is null when it cannot be split: no members, one member, an unknown line, or a junction not on the route', () => {
    expect(routeSegments(line('r', '#000', ['A', 'B']), byId)).toBeNull();
    expect(routeSegments(line('r', '#000', ['A', 'B'], ['kyushu']), byId)).toBeNull();
    expect(routeSegments(line('r', '#000', ['A', 'B'], ['kyushu', 'nope']), byId)).toBeNull();
    expect(routeSegments(line('r', '#000', ['鹿児島中央', '新大阪'], ['kyushu', 'sanyo']), byId)).toBeNull(); // 博多 not on this route
    const apart = line('apart', '#111', ['X', 'Y']);
    expect(routeSegments(line('r', '#000', ['A', 'B'], ['kyushu', 'apart']), (id) => (id === 'apart' ? apart : byId(id)))).toBeNull(); // no shared station
  });
});

describe('segmentAt', () => {
  const idx: LineIndex = { ...indexLine(route), segments: routeSegments(route, byId)! };
  it('gives the line under the train, switching at the junction', () => {
    expect(segmentAt(idx, 200)).toEqual({ id: 'kyushu', color: '#f80' });
    expect(segmentAt(idx, 1000)).toEqual({ id: 'kyushu', color: '#f80' }); // standing at the junction
    expect(segmentAt(idx, 1500)).toEqual({ id: 'sanyo', color: '#0cf' });
  });
  it('a plain line, or a route that could not be split, is its own colour', () => {
    expect(segmentAt(indexLine(kyushu), 10)).toEqual({ id: 'kyushu', color: '#f80' });
    expect(segmentAt(indexLine(route), 1500)).toEqual({ id: 'kyushu~+sanyo~', color: '#f80' });
  });
});

describe('fleetGeoJSON on a through route', () => {
  const idx: LineIndex = { ...indexLine(route), segments: routeSegments(route, byId)! };
  const train = { id: 't', line: route.id, lines: ['kyushu', 'sanyo'], name: 'x', dir: 'down', stops: [{ station: '鹿児島中央', arr: 0, dep: 0 }, { station: '新大阪', arr: 10, dep: 10 }] } as unknown as Train;
  const snap = (dist: number, halted = false): FleetSnapshot => ({ trains: [{ train, idx, pos: { id: 't', name: 'x', line: route.id, dir: 'down', lng: 0, lat: 0, bearing: 0, dist, state: 'running' }, halted, at: 0, delaySec: 0 }], moving: 1, halted: 0, unknown: 0 });

  it('is coloured by the line it is on now', () => {
    expect(fleetGeoJSON(snap(500)).features[0]!.properties).toMatchObject({ color: '#f80', on: 'kyushu', off: false });
    expect(fleetGeoJSON(snap(1500)).features[0]!.properties).toMatchObject({ color: '#0cf', on: 'sanyo', off: false });
  });
  it('with a line in focus, the stretches outside it are marked off; halted stays grey', () => {
    expect(fleetGeoJSON(snap(1500), 'kyushu').features[0]!.properties.off).toBe(true);
    expect(fleetGeoJSON(snap(500), 'kyushu').features[0]!.properties.off).toBe(false);
    expect(fleetGeoJSON(snap(1500, true), 'sanyo').features[0]!.properties).toMatchObject({ halted: true, off: false });
    expect(fleetGeoJSON(snap(1500, true)).features[0]!.properties.color).not.toBe('#0cf');
  });
});
