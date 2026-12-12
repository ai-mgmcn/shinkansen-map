import { describe, expect, it } from 'vitest';
import { indexLine } from '../src/position';
import {
  departuresFrom,
  formatDuration,
  formatHm,
  nextDepartureIndex,
  parseTripHash,
  routeFeatures,
  routePath,
  tripHash,
  tripInfo,
} from '../src/trip';
import type { Timetable } from '../src/types';
import { fixtureLine, fixtureTrain, fixtureUpTrain } from './fixtures';

const idx = indexLine(fixtureLine());
const train = fixtureTrain();

const tt: Timetable = {
  source: 's',
  updatedAt: '2026-01-01T00:00:00Z',
  illustrative: true,
  trains: [
    fixtureUpTrain(),
    fixtureTrain({ id: 'later', stops: [{ station: 'A', arr: 3000, dep: 3000 }, { station: 'C', arr: 3500, dep: 3500 }] }),
    train,
    fixtureTrain({ id: 'other-line', line: 'M' }),
  ],
};

describe('departuresFrom', () => {
  it('lists departures from a station in time order with their destination', () => {
    const d = departuresFrom(tt, 'L', 'A');
    expect(d.map((x) => x.train.id)).toEqual([train.id, 'later']);
    expect(d[0]).toMatchObject({ dep: 1000, dest: 'C' });
  });
  it('uses the departure time at that station, not at the origin', () => {
    const d = departuresFrom(tt, 'L', 'B');
    expect(d.map((x) => x.dep)).toEqual([1560, 1560].map((v) => v)); // down and up both leave B at 1560
    expect(d.map((x) => x.dest).sort()).toEqual(['A', 'C']);
  });
  it('excludes trains that terminate at the station', () => {
    expect(departuresFrom(tt, 'L', 'C').map((x) => x.train.id)).toEqual([fixtureUpTrain().id]);
  });
  it('ignores other lines and stations a train does not call at', () => {
    expect(departuresFrom(tt, 'M', 'A')).toHaveLength(1);
    expect(departuresFrom(tt, 'L', 'Nowhere')).toEqual([]);
  });
  it('breaks ties by train id for a stable order', () => {
    const d = departuresFrom(tt, 'L', 'B');
    expect(d.map((x) => x.train.id)).toEqual([...d.map((x) => x.train.id)].sort());
  });
});

describe('nextDepartureIndex', () => {
  const deps = departuresFrom(tt, 'L', 'A');
  it('is the first departure at or after now', () => {
    expect(nextDepartureIndex(deps, 0)).toBe(0);
    expect(nextDepartureIndex(deps, 1000)).toBe(0);
    expect(nextDepartureIndex(deps, 1001)).toBe(1);
  });
  it('points at the last one when everything has departed', () => {
    expect(nextDepartureIndex(deps, 99999)).toBe(deps.length - 1);
  });
  it('is -1 for an empty list', () => {
    expect(nextDepartureIndex([], 0)).toBe(-1);
  });
});

describe('tripInfo', () => {
  it('is waiting before departure, with the origin as the next stop', () => {
    const i = tripInfo(train, idx, 900)!;
    expect(i.phase).toBe('waiting');
    expect(i.progress).toBe(0);
    expect(i.position).toBeNull();
    expect(i.nextStop?.name).toBe('A');
    expect(i.etaSec).toBe(100);
    expect(i.stops.map((s) => s.state)).toEqual(['next', 'upcoming', 'upcoming']);
  });

  it('describes a running trip', () => {
    const i = tripInfo(train, idx, 1250)!;
    expect(i.phase).toBe('running');
    expect(i.origin).toBe('A');
    expect(i.dest).toBe('C');
    expect(i.nextStop?.name).toBe('B');
    expect(i.etaSec).toBe(250);
    expect(i.remainingSec).toBe(750);
    expect(i.startSec).toBe(1000);
    expect(i.endSec).toBe(2000);
    expect(i.stops.map((s) => s.state)).toEqual(['passed', 'next', 'upcoming']);
    expect(i.progress).toBeGreaterThan(0.2);
    expect(i.progress).toBeLessThan(0.3); // a quarter of the way, eased
    expect(i.position?.state).toBe('running');
  });

  it('is stopped while dwelling at an intermediate station', () => {
    const i = tripInfo(train, idx, 1530)!;
    expect(i.phase).toBe('stopped');
    expect(i.nextStop?.name).toBe('C');
    expect(i.stops.map((s) => s.state)).toEqual(['passed', 'passed', 'next']);
  });

  it('is stopped at the origin right at departure time', () => {
    expect(tripInfo(train, idx, 1000)!.phase).toBe('stopped');
  });

  it('reports arrival with full progress and no next stop', () => {
    for (const t of [2000, 2500]) {
      const i = tripInfo(train, idx, t)!;
      expect(i.phase).toBe('arrived');
      expect(i.progress).toBe(1);
      expect(i.nextStop).toBeNull();
      expect(i.etaSec).toBeNull();
      expect(i.remainingSec).toBe(0);
      expect(i.stops.every((s) => s.state === 'passed')).toBe(true);
    }
  });

  it('measures progress along distance for trains running in the up direction too', () => {
    const i = tripInfo(fixtureUpTrain(), idx, 1250)!;
    expect(i.progress).toBeGreaterThan(0.2);
    expect(i.progress).toBeLessThan(0.3);
    expect(i.origin).toBe('C');
  });

  it('progress never decreases as time passes (a reload cannot restart the trip)', () => {
    let prev = -1;
    for (let t = 900; t <= 2100; t += 25) {
      const p = tripInfo(train, idx, t)!.progress;
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
  });

  it('returns null for degenerate trains', () => {
    expect(tripInfo(fixtureTrain({ stops: [] }), idx, 0)).toBeNull();
    expect(tripInfo(fixtureTrain({ stops: [{ station: 'A', arr: 0, dep: 0 }] }), idx, 0)).toBeNull();
    const unknown = fixtureTrain({ stops: [{ station: 'Z', arr: 0, dep: 0 }, { station: 'Y', arr: 9, dep: 9 }] });
    expect(tripInfo(unknown, idx, 5)).toBeNull();
  });

  it('skips stops that the line does not know but keeps the rest', () => {
    const t = fixtureTrain({ stops: [{ station: 'A', arr: 1000, dep: 1000 }, { station: 'Z', arr: 1200, dep: 1200 }, { station: 'C', arr: 2000, dep: 2000 }] });
    expect(tripInfo(t, idx, 1100)!.stops.map((s) => s.name)).toEqual(['A', 'C']);
  });

  it('handles trips crossing midnight', () => {
    const late = fixtureTrain({ stops: [{ station: 'A', arr: 86000, dep: 86000 }, { station: 'C', arr: 87000, dep: 87000 }] });
    const i = tripInfo(late, idx, 500)!;
    expect(i.phase).toBe('running');
    expect(i.remainingSec).toBe(100);
  });

  it('has a zero progress when the trip covers no distance', () => {
    const l = fixtureLine();
    l.stations = [l.stations[0]!, { ...l.stations[0]!, name: 'A2' }, l.stations[2]!];
    const t = fixtureTrain({ stops: [{ station: 'A', arr: 100, dep: 100 }, { station: 'A2', arr: 200, dep: 200 }] });
    expect(tripInfo(t, indexLine(l), 150)!.progress).toBe(0);
  });
});

describe('routePath', () => {
  it('covers the track between the first and last stop', () => {
    const p = routePath(train, idx);
    expect(p[0]).toEqual([139, 35]);
    expect(p[p.length - 1]![0]).toBeCloseTo(140, 6);
    expect(p).toHaveLength(3);
  });
  it('works for trains travelling the other way', () => {
    expect(routePath(fixtureUpTrain(), idx)).toHaveLength(3);
  });
  it('is empty when fewer than two stops are known', () => {
    expect(routePath(fixtureTrain({ stops: [] }), idx)).toEqual([]);
    expect(routePath(fixtureTrain({ stops: [{ station: 'A', arr: 0, dep: 0 }, { station: 'Z', arr: 1, dep: 1 }] }), idx)).toEqual([]);
  });
});

describe('formatHm', () => {
  it.each([
    [0, '0:00'],
    [3600 * 6, '6:00'],
    [3600 * 6 + 5 * 60, '6:05'],
    [86399, '23:59'],
    [86400 + 120, '0:02'],
    [-60, '23:59'],
  ])('%s -> %s', (sec, out) => {
    expect(formatHm(sec)).toBe(out);
  });
});

describe('formatDuration', () => {
  it.each([
    [0, '0分'],
    [29, '1分未満'],
    [60, '1分'],
    [95, '2分'],
    [59 * 60, '59分'],
    [3600, '1時間00分'],
    [3600 + 5 * 60, '1時間05分'],
    [3 * 3600 + 30 * 60, '3時間30分'],
  ])('%s -> %s', (sec, out) => {
    expect(formatDuration(sec)).toBe(out);
  });
});

describe('trip hash', () => {
  it('round-trips ids, including awkward characters', () => {
    for (const id of ['tokaido-down-0600', 'a b/c?d', '東海道']) expect(parseTripHash(tripHash(id))).toBe(id);
  });
  it('produces a #trip= fragment', () => {
    expect(tripHash('x y')).toBe('#trip=x%20y');
  });
  it('rejects anything that is not a trip hash', () => {
    expect(parseTripHash('')).toBeNull();
    expect(parseTripHash('#other=1')).toBeNull();
    expect(parseTripHash('#trip=')).toBeNull();
  });
  it('rejects malformed percent-encoding instead of throwing', () => {
    expect(parseTripHash('#trip=%E0%A4%A')).toBeNull();
  });
});

describe('tripInfo while the line is suspended', () => {
  const FROZEN = 1250; // the suspension began a quarter of the way into the first leg

  it('freezes the train where it was when the suspension began, however much later it is', () => {
    const at = (now: number) => tripInfo(train, idx, now, { suspended: true, freezeAtSec: FROZEN })!;
    const a = at(1300);
    const b = at(1900);
    expect(a.phase).toBe('suspended');
    expect(b.marker).toEqual(a.marker);
    expect(b.progress).toBe(a.progress);
    expect(b.position?.dist).toBe(a.position?.dist);
  });

  it('does not move at all over a stretch of real time (the original complaint)', () => {
    const dists = [1260, 1400, 1700, 1990].map((t) => tripInfo(train, idx, t, { suspended: true, freezeAtSec: FROZEN })!.marker!.dist);
    expect(new Set(dists).size).toBe(1);
  });

  it('would move if it were not suspended (so the freeze really is what stops it)', () => {
    const dists = [1260, 1400, 1700].map((t) => tripInfo(train, idx, t)!.marker!.dist);
    expect(new Set(dists).size).toBe(3);
  });

  it('promises no arrival times and counts down nothing', () => {
    const i = tripInfo(train, idx, 1500, { suspended: true, freezeAtSec: FROZEN })!;
    expect(i.suspended).toBe(true);
    expect(i.etaSec).toBeNull();
    expect(i.remainingSec).toBeNull();
  });

  it('keeps the position it would have at the freeze time', () => {
    const frozen = tripInfo(train, idx, 1800, { suspended: true, freezeAtSec: FROZEN })!;
    const live = tripInfo(train, idx, FROZEN)!;
    expect(frozen.marker).toEqual(live.marker);
  });

  it('does not freeze in the future: before the suspension starts the train still runs', () => {
    const i = tripInfo(train, idx, 1100, { suspended: true, freezeAtSec: FROZEN })!;
    expect(i.marker!.dist).toBe(tripInfo(train, idx, 1100)!.marker!.dist);
  });

  it('reports an unknown location when there is no start time', () => {
    const i = tripInfo(train, idx, 1500, { suspended: true })!;
    expect(i.phase).toBe('suspended');
    expect(i.marker).toBeNull();
    expect(i.position).toBeNull();
    expect(i.progress).toBe(0);
  });

  it('treats an explicit null start time as unknown too', () => {
    expect(tripInfo(train, idx, 1500, { suspended: true, freezeAtSec: null })!.marker).toBeNull();
  });

  it('keeps a train that had not left yet at its origin', () => {
    const i = tripInfo(train, idx, 1200, { suspended: true, freezeAtSec: 900 })!;
    expect(i.phase).toBe('suspended');
    expect(i.marker).toMatchObject({ lng: 139, lat: 35, dist: 0 });
  });

  it('does not suspend a train that had already arrived before the suspension began', () => {
    const i = tripInfo(train, idx, 2600, { suspended: true, freezeAtSec: 2500 })!;
    expect(i.suspended).toBe(false);
    expect(i.phase).toBe('arrived');
  });

  it('ignores the suspended flag when it is off', () => {
    const i = tripInfo(train, idx, 1250, { suspended: false, freezeAtSec: 100 })!;
    expect(i.suspended).toBe(false);
    expect(i.phase).toBe('running');
  });
});

describe('tripInfo marker', () => {
  it('follows the train while it runs', () => {
    const i = tripInfo(train, idx, 1250)!;
    expect(i.marker).toMatchObject({ lng: i.position!.lng, lat: i.position!.lat, dist: i.position!.dist });
  });
  it('sits at the origin before departure and at the destination after arrival', () => {
    expect(tripInfo(train, idx, 900)!.marker).toMatchObject({ lng: 139, dist: 0 });
    expect(tripInfo(train, idx, 2500)!.marker!.lng).toBeCloseTo(140, 6);
  });
});

describe('departuresFrom for through trains', () => {
  const through = { ...fixtureTrain(), id: 'thru', line: 'L+M', lines: ['L', 'M'] };
  const t2: Timetable = { ...tt, trains: [through] };
  it('lists a through train under each of its lines', () => {
    expect(departuresFrom(t2, 'L', 'A').map((d) => d.train.id)).toEqual(['thru']);
    expect(departuresFrom(t2, 'M', 'A').map((d) => d.train.id)).toEqual(['thru']);
    expect(departuresFrom(t2, 'Z', 'A')).toEqual([]);
  });
  it('reports its real last stop as the destination', () => {
    expect(departuresFrom(t2, 'L', 'A')[0]!.dest).toBe('C');
  });
});

describe('routeFeatures', () => {
  const marked = indexLine({ ...fixtureLine(), tunnels: [[10_000, 30_000]], viaducts: [[60_000, 75_000]] });
  it('is the covered stretch cut into ground, tunnel and viaduct, each with the given properties', () => {
    const f = routeFeatures(train, marked, { color: '#abc' });
    expect(f.map((x) => x.properties!.place)).toEqual(['ground', 'tunnel', 'ground', 'viaduct', 'ground']);
    expect(f.every((x) => x.properties!.color === '#abc')).toBe(true);
    expect(f[0]!.geometry.coordinates[0]).toEqual([139, 35]);
  });
  it('is one ground stretch for a line with nothing marked, and nothing when fewer than two stops are known', () => {
    expect(routeFeatures(train, idx, {}).map((x) => x.properties!.place)).toEqual(['ground']);
    expect(routeFeatures(fixtureTrain({ stops: [] }), idx, {})).toEqual([]);
  });
  it('only covers the part between the first and the last stop', () => {
    const short = fixtureTrain({ stops: [{ station: 'A', arr: 0, dep: 0 }, { station: 'B', arr: 1, dep: 1 }] });
    const f = routeFeatures(short, marked, {});
    expect(f.map((x) => x.properties!.place)).toEqual(['ground', 'tunnel', 'ground']);
  });
});
