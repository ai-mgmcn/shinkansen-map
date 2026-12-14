import { describe, expect, it } from 'vitest';
import {
  loadDelays, loadJson, loadStatus, pairProblem, parseNetwork, parseStatus, parseTimetable, type FetchLike,
} from '../src/data';

const goodNet = {
  source: 'osm',
  generatedAt: '2026-01-01T00:00:00Z',
  lines: [{
    id: 'L', name: 'N', nameEn: 'N', color: '#fff', length: 10,
    livery: { upper: '#fff', lower: '#fff', stripe: '#00f' },
    path: [[0, 0], [1, 1]],
    stations: [{ name: 'A', lng: 0, lat: 0, dist: 0 }, { name: 'B', lng: 1, lat: 1, dist: 10 }],
  }],
};
const goodTT = {
  source: 's', updatedAt: '2026-01-01T00:00:00Z', illustrative: true,
  trains: [{ id: 't', line: 'L', dir: 'down', name: 'T', stops: [{ station: 'A', arr: 0, dep: 1 }] }],
};
const goodStatus = { source: 's', updatedAt: '2026-01-01T00:00:00Z', lines: [{ line: 'L', kind: 'delay' }] };

const ok = (body: unknown): FetchLike => async () => ({ ok: true, status: 200, json: async () => body });
const fail = (status: number): FetchLike => async () => ({ ok: false, status, json: async () => ({}) });
const clone = <T>(v: T): any => JSON.parse(JSON.stringify(v));
const withLine = (patch: Record<string, unknown>) => ({ ...goodNet, lines: [{ ...goodNet.lines[0], ...patch }] });

describe('loadJson', () => {
  it('returns parsed JSON on success', async () => {
    expect(await loadJson('/x', ok({ a: 1 }))).toEqual({ a: 1 });
  });
  it('throws with the HTTP status on failure', async () => {
    await expect(loadJson('/x', fail(404))).rejects.toThrow('HTTP 404');
  });
  it('uses global fetch by default', async () => {
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => ({ ok: true, status: 200, json: async () => ({ z: 1 }) })) as unknown as typeof fetch;
    try {
      expect(await loadJson('/y')).toEqual({ z: 1 });
    } finally {
      globalThis.fetch = orig;
    }
  });
});

describe('parseNetwork', () => {
  it('accepts a valid network', () => {
    expect(parseNetwork(goodNet).lines).toHaveLength(1);
  });
  it('accepts a spur of one of its lines', () => {
    const spur = { ...goodNet.lines[0], id: 'S', branchOf: 'L' };
    expect(parseNetwork({ ...goodNet, lines: [goodNet.lines[0], spur] }).lines[1]!.branchOf).toBe('L');
  });
  it('refuses a spur of a spur', () => {
    const a = { ...goodNet.lines[0], id: 'A', branchOf: 'L' };
    const b = { ...goodNet.lines[0], id: 'B', branchOf: 'A' };
    expect(() => parseNetwork({ ...goodNet, lines: [goodNet.lines[0], a, b] })).toThrow('B is a branch of a line the file does not have');
  });
  const bad: [string, unknown, string][] = [
    ['non-object', 5, 'not an object'],
    ['null', null, 'not an object'],
    ['missing source', { ...goodNet, source: 1 }, 'missing source'],
    ['missing generatedAt', { ...goodNet, generatedAt: undefined }, 'missing generatedAt'],
    ['no lines', { ...goodNet, lines: [] }, 'non-empty array'],
    ['lines not array', { ...goodNet, lines: {} }, 'non-empty array'],
    ['line not object', { ...goodNet, lines: [1] }, 'invalid line'],
    ['branch of a line the file lacks', withLine({ branchOf: 'nope' }), 'branch of a line the file does not have'],
    ['branch of itself', withLine({ branchOf: 'L' }), 'branch of a line the file does not have'],
    ['branch that is not text', withLine({ branchOf: 7 }), 'branch of a line the file does not have'],
    ['line missing id', withLine({ id: 1 }), 'invalid line'],
    ['line missing name', withLine({ name: undefined }), 'invalid line'],
    ['line missing colour', withLine({ color: 3 }), 'invalid line'],
    ['line missing length', withLine({ length: '10' }), 'invalid line'],
    ['livery missing', withLine({ livery: undefined }), 'invalid livery'],
    ['livery not an object', withLine({ livery: 'red' }), 'invalid livery'],
    ['livery colour not a string', withLine({ livery: { upper: 1, lower: '#fff', stripe: '#fff' } }), 'invalid livery'],
    ['livery stripe missing', withLine({ livery: { upper: '#fff', lower: '#fff' } }), 'invalid livery'],
    ['path not array', withLine({ path: 'x' }), 'invalid path'],
    ['path too short', withLine({ path: [[0, 0]] }), 'invalid path'],
    ['path point malformed', withLine({ path: [[0, 0], [1]] }), 'invalid path'],
    ['path point not numeric', withLine({ path: [[0, 0], ['1', 2]] }), 'invalid path'],
    ['stations not array', withLine({ stations: null }), 'at least 2 stations'],
    ['too few stations', withLine({ stations: [{ name: 'A', lng: 0, lat: 0, dist: 0 }] }), 'at least 2 stations'],
    ['station not object', withLine({ stations: [1, 2] }), 'invalid station'],
    ['station bad name', withLine({ stations: [{ name: 1, lng: 0, lat: 0, dist: 0 }, { name: 'B', lng: 0, lat: 0, dist: 0 }] }), 'invalid station'],
    ['station bad lng', withLine({ stations: [{ name: 'A', lng: '0', lat: 0, dist: 0 }, { name: 'B', lng: 0, lat: 0, dist: 0 }] }), 'invalid station'],
    ['station bad lat', withLine({ stations: [{ name: 'A', lng: 0, lat: null, dist: 0 }, { name: 'B', lng: 0, lat: 0, dist: 0 }] }), 'invalid station'],
    ['station bad dist', withLine({ stations: [{ name: 'A', lng: 0, lat: 0 }, { name: 'B', lng: 0, lat: 0, dist: 0 }] }), 'invalid station'],
  ];
  it.each(bad)('rejects: %s', (_n, input, msg) => {
    expect(() => parseNetwork(input)).toThrow(msg);
  });
});

describe('tunnels and viaducts', () => {
  const good: [number, number][] = [[10, 20], [30, 40]];
  it('are kept on a line and on a through route when they are pairs of numbers, from < to', () => {
    const net = parseNetwork(withLine({ tunnels: good, viaducts: [[0, 5]] }));
    expect(net.lines[0]!.tunnels).toEqual(good);
    expect(net.lines[0]!.viaducts).toEqual([[0, 5]]);
    const route = { id: 'a+b', name: 'A+B', nameEn: 'A+B', color: '#123', livery: { upper: '#fff', lower: '#fff', stripe: '#00f' }, path: [[0, 0], [1, 1]], stations: [{ name: 'x' }, { name: 'y' }], tunnels: good };
    expect(parseTimetable({ ...clone(goodTT), routes: [route] }).routes![0]!.tunnels).toEqual(good);
  });
  it('are optional: a file without them is fine', () => {
    expect(parseNetwork(goodNet).lines[0]).not.toHaveProperty('tunnels');
  });
  it('a malformed entry is dropped, and a malformed list is removed, instead of refusing the whole file (they only decorate the drawing)', () => {
    const net = parseNetwork(withLine({ tunnels: [[10, 20], [30], ['a', 'b'], [9, 3], 'x', null], viaducts: 'nope' }));
    expect(net.lines[0]!.tunnels).toEqual([[10, 20]]);
    expect(net.lines[0]).not.toHaveProperty('viaducts');
    expect(parseNetwork(withLine({ tunnels: [[5, 1]] })).lines[0]).not.toHaveProperty('tunnels');
  });
});

describe('parseTimetable routes', () => {
  const route = { id: 'a+b', name: 'A+B', nameEn: 'A+B', color: '#123456', livery: { upper: '#fff', lower: '#fff', stripe: '#00f' }, path: [[0, 0], [1, 1]], stations: [{ name: 'x' }, { name: 'y' }] };
  const withRoutes = (routes: unknown) => ({ ...clone(goodTT), routes });
  it('accepts through routes and works without them', () => {
    expect(parseTimetable(withRoutes([route])).routes).toHaveLength(1);
    expect(parseTimetable(clone(goodTT)).routes).toBeUndefined();
  });
  it('rejects malformed routes', () => {
    expect(() => parseTimetable(withRoutes('nope'))).toThrow(/routes must be an array/);
    for (const bad of [{ ...route, id: 3 }, { ...route, path: [[0, 0]] }, { ...route, path: [[0, 'x'], [1, 1]] }, { ...route, stations: [{ name: 'x' }] }, null]) {
      expect(() => parseTimetable(withRoutes([bad]))).toThrow(/invalid route/);
    }
  });
  it('rejects a route that cannot be drawn or named (no colour, paint scheme or names)', () => {
    for (const bad of [{ ...route, color: undefined }, { ...route, livery: undefined }, { ...route, livery: { upper: '#fff', lower: 1, stripe: '#00f' } }, { ...route, name: 7 }, { ...route, nameEn: undefined }]) {
      expect(() => parseTimetable(withRoutes([bad]))).toThrow(/needs a color, a livery and its names/);
    }
  });
});

describe('parseTimetable', () => {
  it('accepts a valid timetable', () => {
    expect(parseTimetable(goodTT).trains).toHaveLength(1);
  });
  const mut = (f: (t: any) => void) => {
    const t = clone(goodTT);
    f(t);
    return t;
  };
  const bad: [string, unknown, string][] = [
    ['non-object', 'x', 'not an object'],
    ['missing source', mut((t) => delete t.source), 'missing source'],
    ['missing updatedAt', mut((t) => (t.updatedAt = 1)), 'missing updatedAt'],
    ['missing illustrative flag', mut((t) => delete t.illustrative), 'illustrative flag'],
    ['trains not array', mut((t) => (t.trains = 'x')), 'trains must be an array'],
    ['train not object', mut((t) => (t.trains = [null])), 'invalid train'],
    ['train missing id', mut((t) => delete t.trains[0].id), 'invalid train'],
    ['train missing line', mut((t) => (t.trains[0].line = 5)), 'invalid train'],
    ['train missing name', mut((t) => delete t.trains[0].name), 'invalid train'],
    ['bad direction', mut((t) => (t.trains[0].dir = 'sideways')), 'invalid direction'],
    ['stops not array', mut((t) => (t.trains[0].stops = 1)), 'stops must be an array'],
    ['stop not object', mut((t) => (t.trains[0].stops = [1])), 'invalid stop'],
    ['stop bad station', mut((t) => (t.trains[0].stops[0].station = 1)), 'invalid stop'],
    ['stop bad arr', mut((t) => (t.trains[0].stops[0].arr = '0')), 'invalid stop'],
    ['stop bad dep', mut((t) => (t.trains[0].stops[0].dep = null)), 'invalid stop'],
    ['a number that is not text', mut((t) => (t.trains[0].no = 101)), 'kind, no and days must be text'],
    ['a service type that is not text', mut((t) => (t.trains[0].kind = 3)), 'kind, no and days must be text'],
    ['days that are not text', mut((t) => (t.trains[0].days = ['毎日'])), 'kind, no and days must be text'],
    ['a bad way', mut((t) => (t.trains[0].way = 'left')), 'invalid way'],
    ['lines that are not names', mut((t) => (t.trains[0].lines = ['a', 2])), 'invalid lines'],
  ];
  it.each(bad)('rejects: %s', (_n, input, msg) => {
    expect(() => parseTimetable(input)).toThrow(msg);
  });
  it('accepts the optional text fields as text', () => {
    const t = mut((x) => Object.assign(x.trains[0], { kind: 'nozomi', no: '101', days: '毎日', way: 'down', lines: ['a', 'b'] }));
    expect(parseTimetable(t).trains[0]!.no).toBe('101');
  });
  it('accepts both directions', () => {
    const t = clone(goodTT);
    t.trains[0].dir = 'up';
    expect(parseTimetable(t).trains[0]!.dir).toBe('up');
  });
});

describe('parseStatus', () => {
  it('accepts a valid status', () => {
    expect(parseStatus(goodStatus).lines).toHaveLength(1);
  });
  it('accepts an optional since timestamp', () => {
    const s = { ...goodStatus, lines: [{ line: 'L', kind: 'suspended', since: '2026-01-01T01:00:00Z' }] };
    expect(parseStatus(s).lines[0]!.since).toBe('2026-01-01T01:00:00Z');
  });
  const bad: [string, unknown, string][] = [
    ['non-object', 'x', 'not an object'],
    ['missing source', { ...goodStatus, source: 1 }, 'missing source'],
    ['missing updatedAt', { ...goodStatus, updatedAt: undefined }, 'missing updatedAt'],
    ['lines not array', { ...goodStatus, lines: null }, 'lines must be an array'],
    ['line not object', { ...goodStatus, lines: [1] }, 'invalid line'],
    ['line missing name', { ...goodStatus, lines: [{ kind: 'delay' }] }, 'invalid line'],
    ['line kind not string', { ...goodStatus, lines: [{ line: 'L', kind: 3 }] }, 'invalid line'],
    ['line kind unknown', { ...goodStatus, lines: [{ line: 'L', kind: 'weird' }] }, 'invalid line'],
    ['since not a string', { ...goodStatus, lines: [{ line: 'L', kind: 'suspended', since: 5 }] }, 'invalid since'],
    ['at not a string', { ...goodStatus, lines: [{ line: 'L', kind: 'delay', at: 5 }] }, 'invalid at'],
    ['at not a date', { ...goodStatus, lines: [{ line: 'L', kind: 'delay', at: 'earlier' }] }, 'invalid at'],
    ['since not a date', { ...goodStatus, lines: [{ line: 'L', kind: 'suspended', since: 'yesterday-ish' }] }, 'invalid since'],
    ['a cause that is not text', { ...goodStatus, lines: [{ line: 'L', kind: 'delay', cause: 42 }] }, 'invalid cause'],
    ['a detail that is not text', { ...goodStatus, lines: [{ line: 'L', kind: 'delay', detail: { x: 1 } }] }, 'invalid detail'],
  ];
  it.each(bad)('rejects: %s', (_n, input, msg) => {
    expect(() => parseStatus(input)).toThrow(msg);
  });
});

describe('the versions that tie a timetable to its network', () => {
  it('are optional text', () => {
    expect(parseNetwork({ ...goodNet, version: 'abc' }).version).toBe('abc');
    expect(() => parseNetwork({ ...goodNet, version: 5 })).toThrow('version must be text');
    expect(parseTimetable({ ...goodTT, networkVersion: 'abc' }).networkVersion).toBe('abc');
    expect(() => parseTimetable({ ...goodTT, networkVersion: 5 })).toThrow('networkVersion must be text');
  });
});

describe('pairProblem', () => {
  const net = { ...clone(goodNet), version: 'v1' };
  const train = (over: Record<string, unknown> = {}) => ({ id: 't', line: 'L', dir: 'down', name: 'T', stops: [{ station: 'A', arr: 0, dep: 1 }, { station: 'B', arr: 60, dep: 60 }], ...over });
  const tt = (over: Record<string, unknown> = {}) => parseTimetable({ ...goodTT, trains: [train()], ...over });
  it('is null for a timetable made with that network, and for one that names none but fits it', () => {
    expect(pairProblem(tt({ networkVersion: 'v1' }), net)).toBeNull();
    expect(pairProblem(tt(), net)).toBeNull();
  });
  it('refuses a timetable made with another network, or with one when the network has no version', () => {
    expect(pairProblem(tt({ networkVersion: 'v2' }), net)).toBe('made with network v2, not v1');
    expect(pairProblem(tt({ networkVersion: 'v2' }), clone(goodNet))).toBe('made with network v2, not one without a version');
  });
  it('refuses a train on a line the network does not have, or at a station that is not on its line', () => {
    expect(pairProblem(tt({ trains: [train({ line: 'M' })] }), net)).toBe('t: the network has no line M');
    expect(pairProblem(tt({ trains: [train({ stops: [{ station: 'A', arr: 0, dep: 0 }, { station: 'X', arr: 6, dep: 6 }] })] }), net)).toBe('t: X is not a station of L');
  });
  it('places a train on a through route by the route', () => {
    const route = { ...clone(goodNet.lines[0]), id: 'L+M', members: ['L', 'M'], stations: [...clone(goodNet.lines[0]!.stations), { name: 'C', lng: 2, lat: 2, dist: 20 }] };
    expect(pairProblem(tt({ trains: [train({ line: 'L+M', stops: [{ station: 'A', arr: 0, dep: 0 }, { station: 'C', arr: 6, dep: 6 }] })], routes: [route] }), net)).toBeNull();
  });
});

describe('loaders', () => {
  it('loads a valid status', async () => {
    expect((await loadStatus('/s', ok(goodStatus))).lines).toHaveLength(1);
  });
  it('degrades to an empty status on HTTP failure or invalid content (status is optional)', async () => {
    const a = await loadStatus('/s', fail(500));
    expect(a).toMatchObject({ source: 'unavailable', lines: [] });
    expect((await loadStatus('/s', ok({ nope: true }))).lines).toEqual([]);
  });
});

describe('loadDelays', () => {
  const file = { updatedAt: '2026-11-25T05:40:00Z', trains: { t1: { delayMin: 5, reports: 3 } } };
  it('reads a delays file', async () => {
    expect((await loadDelays('/d', ok(file)))?.trains.t1).toEqual({ delayMin: 5, reports: 3 });
  });
  it('is null when there is no file, a failing server, or a broken file', async () => {
    expect(await loadDelays('/d', fail(404))).toBeNull();
    expect(await loadDelays('/d', ok({ nope: true }))).toBeNull();
    expect(await loadDelays('/d', (() => Promise.reject(new Error('offline'))) as FetchLike)).toBeNull();
  });
});

describe('schemaVersion and suspended sections', () => {
  it('accepts a file without a version, and one the page understands', () => {
    expect(parseTimetable(goodTT).trains).toBeDefined();
    expect(parseTimetable({ ...goodTT, schemaVersion: 1 }).schemaVersion).toBe(1);
  });
  it('refuses a newer or malformed version instead of misreading it', () => {
    for (const v of [2, 0, 1.5, '1', null]) expect(() => parseTimetable({ ...goodTT, schemaVersion: v })).toThrow(/schemaVersion/);
  });
  it('status entries may name a section; other types are refused', () => {
    expect(parseStatus({ ...goodStatus, lines: [{ line: 'L', kind: 'suspended', from: 'A', to: 'B' }] }).lines[0]).toMatchObject({ from: 'A', to: 'B' });
    expect(() => parseStatus({ ...goodStatus, lines: [{ line: 'L', kind: 'suspended', from: 3 }] })).toThrow('invalid from');
    expect(() => parseStatus({ ...goodStatus, lines: [{ line: 'L', kind: 'suspended', to: {} }] })).toThrow('invalid to');
  });
});
