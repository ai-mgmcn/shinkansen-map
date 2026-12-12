import { describe, expect, it } from 'vitest';
import { cumulative, haversine } from '../src/network/geo';
import { ease, indexLine, jstSeconds, normaliseNow, positionOf } from '../src/position';
import { fixtureLine, fixtureTrain, fixtureUpTrain } from './fixtures';

const idx = indexLine(fixtureLine());
const train = fixtureTrain();

describe('indexLine', () => {
  it('precomputes cumulative distances and a station lookup', () => {
    expect(idx.cum).toEqual(cumulative(idx.line.path));
    expect(idx.stationDist.get('B')).toBe(idx.line.stations[1]!.dist);
  });
});

describe('jstSeconds', () => {
  it('converts a UTC instant to seconds since JST midnight', () => {
    expect(jstSeconds(new Date('2026-01-01T00:00:00Z'))).toBe(9 * 3600);
  });
  it('wraps past midnight JST', () => {
    expect(jstSeconds(new Date('2026-01-01T15:30:15Z'))).toBe(30 * 60 + 15);
  });
  it('is not affected by the host time zone (always JST)', () => {
    expect(jstSeconds(new Date('2026-07-01T14:59:59Z'))).toBe(23 * 3600 + 59 * 60 + 59);
  });
});

describe('ease', () => {
  it('maps 0 to 0, 1 to 1 and the midpoint to 0.5', () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(0.5)).toBe(0.5);
  });
  it('is slow at the ends and monotonic', () => {
    expect(ease(0.1)).toBeLessThan(0.1);
    expect(ease(0.9)).toBeGreaterThan(0.9);
    let prev = -1;
    for (let i = 0; i <= 20; i++) {
      const v = ease(i / 20);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
  it('clamps out-of-range input', () => {
    expect(ease(-3)).toBe(0);
    expect(ease(7)).toBe(1);
  });
});

describe('normaliseNow', () => {
  it('leaves normal times alone', () => {
    expect(normaliseNow(train, 1200)).toBe(1200);
  });
  it('maps early-morning times onto a run that crosses midnight', () => {
    const late = fixtureTrain({ stops: [{ station: 'A', arr: 86000, dep: 86000 }, { station: 'C', arr: 87000, dep: 87000 }] });
    expect(normaliseNow(late, 500)).toBe(86900);
  });
  it('does not shift times that are simply before the run', () => {
    expect(normaliseNow(train, 10)).toBe(10);
  });
});

describe('positionOf', () => {
  it('is null before the first arrival and after the last', () => {
    expect(positionOf(train, idx, 999)).toBeNull();
    expect(positionOf(train, idx, 2001)).toBeNull();
  });

  it('is null for trains with fewer than two stops', () => {
    expect(positionOf(fixtureTrain({ stops: [] }), idx, 0)).toBeNull();
    expect(positionOf(fixtureTrain({ stops: [{ station: 'A', arr: 0, dep: 0 }] }), idx, 0)).toBeNull();
  });

  it('is stopped at the origin at departure time', () => {
    const p = positionOf(train, idx, 1000)!;
    expect(p.state).toBe('stopped');
    expect(p.dist).toBe(0);
    expect(p.lng).toBeCloseTo(139, 9);
  });

  it('runs along the track between stops and always stays on it', () => {
    for (let t = 1001; t < 1500; t += 17) {
      const p = positionOf(train, idx, t)!;
      expect(p.state).toBe('running');
      expect(p.lat).toBeCloseTo(35, 9); // the fixture track lies on lat 35
      expect(p.lng).toBeGreaterThan(139);
      expect(p.lng).toBeLessThan(139.5);
    }
  });

  it('moves smoothly: starts slow, speeds up, then brakes', () => {
    const d = (t: number) => positionOf(train, idx, t)!.dist;
    const early = d(1050) - d(1000);
    const middle = d(1300) - d(1250);
    const late = d(1500 - 1) - d(1450);
    expect(middle).toBeGreaterThan(early);
    expect(middle).toBeGreaterThan(late);
  });

  it('is exactly halfway at the midpoint of a leg', () => {
    const p = positionOf(train, idx, 1250)!;
    expect(p.dist).toBeCloseTo(idx.stationDist.get('B')! / 2, 3);
  });

  it('dwells at an intermediate station facing the next one', () => {
    const p = positionOf(train, idx, 1530)!;
    expect(p.state).toBe('stopped');
    expect(p.dist).toBe(idx.stationDist.get('B'));
    expect(p.bearing).toBeCloseTo(90, 0); // heading east towards C
  });

  it('arrives and stops at the terminus at exactly the last arrival', () => {
    const p = positionOf(train, idx, 2000)!;
    expect(p.state).toBe('stopped');
    expect(p.dist).toBe(idx.stationDist.get('C'));
    expect(p.bearing).toBeCloseTo(90, 0); // still facing the direction it arrived from
  });

  it('flips the bearing for trains travelling towards smaller distances', () => {
    const up = fixtureUpTrain();
    const running = positionOf(up, idx, 1250)!;
    expect(running.bearing).toBeCloseTo(270, 0); // west
    expect(running.dist).toBeLessThan(idx.stationDist.get('C')!);
    const arrived = positionOf(up, idx, 2000)!;
    expect(arrived.dist).toBe(0);
    expect(arrived.bearing).toBeCloseTo(270, 0);
    const dwell = positionOf(up, idx, 1530)!;
    expect(dwell.bearing).toBeCloseTo(270, 0);
  });

  it('copies the identifying fields onto the result', () => {
    expect(positionOf(train, idx, 1250)).toMatchObject({ id: train.id, name: train.name, line: 'L', dir: 'down' });
  });

  it('handles a run that crosses midnight', () => {
    const late = fixtureTrain({ stops: [{ station: 'A', arr: 86000, dep: 86000 }, { station: 'C', arr: 87000, dep: 87000 }] });
    const p = positionOf(late, idx, 500)!; // 00:08:20 the next day
    expect(p.state).toBe('running');
    expect(p.dist).toBeCloseTo(idx.stationDist.get('C')! * ease(0.9), 3);
  });

  it('never invents a position when a station is unknown to the line', () => {
    const bad = fixtureTrain({ stops: [{ station: 'Z', arr: 1000, dep: 1000 }, { station: 'A', arr: 1500, dep: 1500 }, { station: 'B', arr: 2000, dep: 2000 }] });
    expect(positionOf(bad, idx, 1200)).toBeNull(); // unresolved leg: must not jump to the terminus
    expect(positionOf(bad, idx, 1750)).not.toBeNull(); // the resolvable leg still works
    const unknownEnd = fixtureTrain({ stops: [{ station: 'A', arr: 1000, dep: 1000 }, { station: 'B', arr: 1500, dep: 1500 }, { station: 'Z', arr: 2000, dep: 2000 }] });
    expect(positionOf(unknownEnd, idx, 1800)).toBeNull();
    expect(positionOf(unknownEnd, idx, 2000)).toBeNull();
  });

  it('copes with two consecutive stops at the same point', () => {
    const l = fixtureLine();
    l.stations = [l.stations[0]!, { ...l.stations[0]!, name: 'A2' }, l.stations[2]!];
    const i2 = indexLine(l);
    const t = fixtureTrain({ stops: [{ station: 'A', arr: 100, dep: 100 }, { station: 'A2', arr: 200, dep: 200 }] });
    const p = positionOf(t, i2, 200)!;
    expect(p.dist).toBe(0);
    expect(p.state).toBe('stopped');
  });
});

describe('real-time behaviour', () => {
  it('depends only on the clock: the same instant always gives the same place', () => {
    const a = positionOf(train, idx, 1337)!;
    const b = positionOf(train, idx, 1337)!;
    expect(b).toEqual(a);
  });

  it('a page opened later sees the train further along, not back at the start', () => {
    // "Opening the page" at 1100 vs reloading at 1300 must show progress, never a restart.
    const first = positionOf(train, idx, 1100)!;
    const reloaded = positionOf(train, idx, 1300)!;
    expect(reloaded.dist).toBeGreaterThan(first.dist);
    expect(reloaded.dist).toBeGreaterThan(0);
  });

  it('advances monotonically over time on a down run', () => {
    let prev = -1;
    for (let t = 1000; t <= 2000; t += 10) {
      const d = positionOf(train, idx, t)!.dist;
      expect(d).toBeGreaterThanOrEqual(prev);
      prev = d;
    }
  });

  it('covers the whole track distance between first and last stop', () => {
    const start = positionOf(train, idx, 1000)!;
    const end = positionOf(train, idx, 2000)!;
    expect(haversine([start.lng, start.lat], [end.lng, end.lat])).toBeCloseTo(idx.line.length, -2);
  });
});
