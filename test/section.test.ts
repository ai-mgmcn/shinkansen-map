import { describe, expect, it } from 'vitest';
import { disruptionsFor } from '../src/alerts';
import { sectionFreeze, sectionRange, trainFreeze } from '../src/section';
import type { StatusFile, Train } from '../src/types';

const st = ['A', 'B', 'C', 'D', 'E', 'F'].map((name) => ({ name }));
// Stops every 10 minutes; each stop is a 1-minute dwell. A at 1000 s ... F at 4000 s.
const stop = (station: string, t: number) => ({ station, arr: t, dep: t + 60 });
const down: Train = { id: 'd', line: 'L', name: 'x', dir: 'down', stops: ['A', 'B', 'C', 'D', 'E', 'F'].map((n, i) => stop(n, 1000 + i * 600)) };
const up: Train = { ...down, id: 'u', dir: 'up', stops: ['F', 'E', 'D', 'C', 'B', 'A'].map((n, i) => stop(n, 1000 + i * 600)) };
const NOW = new Date('2026-11-25T03:00:00Z'); // 12:00 JST
const SINCE = '2026-11-25T02:00:00Z'; // 11:00 JST = 39600 s
const status = (lines: StatusFile['lines']): StatusFile => ({ source: 't', updatedAt: NOW.toISOString(), lines });

describe('sectionRange', () => {
  it('is null for the whole line, and for a station the route does not have', () => {
    expect(sectionRange(st)).toBeNull();
    expect(sectionRange(st, 'B', 'ZZ')).toBeNull();
  });
  it('reads either order, and an open end as the end of the line', () => {
    expect(sectionRange(st, 'D', 'B')).toEqual({ lo: 1, hi: 3 });
    expect(sectionRange(st, 'D')).toEqual({ lo: 3, hi: 5 });
    expect(sectionRange(st, undefined, 'C')).toEqual({ lo: 0, hi: 2 });
  });
});

describe('sectionFreeze', () => {
  // Suspended between C and D. The train times are small numbers, so use start times in that frame.
  const sec = { from: 'C', to: 'D' };
  it('the whole line stops every train at the start', () => {
    expect(sectionFreeze(down, st, {}, 1500, 1500)).toEqual({ affected: true, freezeAtSec: 1500 });
  });
  it('a train that does not use the section is not affected', () => {
    const short: Train = { ...down, stops: [stop('A', 1000), stop('B', 1600)] };
    expect(sectionFreeze(short, st, sec, 1000, 1000).affected).toBe(false);
    const touching: Train = { ...down, stops: [stop('A', 1000), stop('B', 1600), stop('C', 2200)] };
    expect(sectionFreeze(touching, st, sec, 1000, 1000).affected).toBe(false); // ends at C, never enters C-D
  });
  it('a train already through the section is not affected', () => {
    expect(sectionFreeze(down, st, sec, 3500, 3500).affected).toBe(false);
  });
  it('a train in or on the way to the section stops where it is at the start', () => {
    expect(sectionFreeze(down, st, sec, 2400, 2400)).toEqual({ affected: true, freezeAtSec: 2400 }); // left C, between C and D
  });
  it('a train that has not reached the last station before the section stops at that station', () => {
    // At 1000 the train is leaving A; the last stop before C-D is C (arrives 2200).
    expect(sectionFreeze(down, st, sec, 1000, 1000)).toEqual({ affected: true, freezeAtSec: 2200 });
    // Started after it arrived and is dwelling: stops right there.
    expect(sectionFreeze(down, st, sec, 2230, 2230)).toEqual({ affected: true, freezeAtSec: 2230 });
  });
  it('works for the other direction', () => {
    // Up trains reach D first (arr 2200), so D is the last stop before the section.
    expect(sectionFreeze(up, st, sec, 1000, 1000)).toEqual({ affected: true, freezeAtSec: 2200 });
  });
  it('an unknown start: affected, place unknown; a train already through is still not affected', () => {
    expect(sectionFreeze(down, st, sec, null, 2400)).toEqual({ affected: true, freezeAtSec: null });
    expect(sectionFreeze(down, st, sec, null, 3500).affected).toBe(false);
  });
  it('handles a train past midnight', () => {
    const late: Train = { ...down, stops: ['A', 'B', 'C', 'D'].map((n, i) => stop(n, 86400 + 600 + i * 600)) };
    const r = sectionFreeze(late, st, sec, 2000, 2000); // 00:33 next day: past C, on its way to D
    expect(r.affected).toBe(true);
    expect(r.freezeAtSec).toBe(2000);
    expect(sectionFreeze(late, st, sec, 1500, 1500).freezeAtSec).toBe(1800); // still before C: stops there
  });
});

describe('disruptionsFor', () => {
  it('lists every entry of a line, ignores normal entries and a stale file', () => {
    const s = status([
      { line: 'L', kind: 'suspended', from: 'A', to: 'B' },
      { line: 'L', kind: 'delay' },
      { line: 'L', kind: 'normal' },
      { line: 'M', kind: 'delay' },
    ]);
    expect(disruptionsFor(s, 'L', NOW)).toHaveLength(2);
    expect(disruptionsFor(s, 'L', new Date(NOW.getTime() + 3 * 3600_000))).toHaveLength(2); // still shown 3 h later
    expect(disruptionsFor(s, 'L', new Date(NOW.getTime() + 25 * 3600_000))).toEqual([]); // not after a day
  });
});

describe('trainFreeze', () => {
  const nowSec = 39700;
  it('an old suspension (over two hours) is still reported but no longer stops the train', () => {
    const s = status([{ line: 'L', kind: 'suspended', at: new Date(NOW.getTime() - 3 * 3600_000).toISOString(), since: SINCE }]);
    const r = trainFreeze(s, down, st, NOW, nowSec);
    expect(r.suspended).toBe(false);
    expect(r.freezeAtSec).toBeNull();
    const recent = status([{ line: 'L', kind: 'suspended', at: new Date(NOW.getTime() - 30 * 60_000).toISOString(), since: SINCE }]);
    expect(trainFreeze(recent, down, st, NOW, nowSec).suspended).toBe(true);
  });
  it('no disruption: nothing', () => {
    expect(trainFreeze(status([]), down, st, NOW, nowSec)).toEqual({ dis: undefined, suspended: false, freezeAtSec: null });
  });
  it('a delay is reported but does not stop the train', () => {
    const r = trainFreeze(status([{ line: 'L', kind: 'delay', cause: 'x' }]), down, st, NOW, nowSec);
    expect(r.dis?.kind).toBe('delay');
    expect(r.suspended).toBe(false);
  });
  it('a section suspension stops only the trains that use it', () => {
    const s = status([{ line: 'L', kind: 'suspended', from: 'C', to: 'D', since: SINCE }]);
    const using: Train = { ...down, stops: ['A', 'B', 'C', 'D', 'E'].map((n, i) => stop(n, 39000 + i * 600)) };
    const r = trainFreeze(s, using, st, NOW, 40500); // it has reached C, where it stops
    expect(r.suspended).toBe(true);
    expect(r.freezeAtSec).toBeGreaterThan(0);
    const other: Train = { ...down, stops: [stop('A', 39000), stop('B', 39600)] };
    expect(trainFreeze(s, other, st, NOW, 40500)).toEqual({ dis: undefined, suspended: false, freezeAtSec: null });
  });
  it('a train that will only reach the section later is not stopped yet', () => {
    const s = status([{ line: 'L', kind: 'suspended', from: 'D', to: 'E', since: SINCE }]);
    const later: Train = { ...down, stops: ['A', 'B', 'C', 'D', 'E'].map((n, i) => stop(n, 39500 + i * 600)) };
    const r = trainFreeze(s, later, st, NOW, 39520);
    expect(r.suspended).toBe(false); // it stops at D only when it gets there
    expect(r.freezeAtSec).toBe(39500 + 3 * 600);
    expect(r.dis?.kind).toBe('suspended');
  });
  it('without a start time the place is unknown and that reading wins over the others', () => {
    const s = status([
      { line: 'L', kind: 'suspended', from: 'C', to: 'D', since: SINCE },
      { line: 'L', kind: 'suspended', from: 'D', to: 'E' },
    ]);
    const using: Train = { ...down, stops: ['A', 'B', 'C', 'D', 'E'].map((n, i) => stop(n, 39000 + i * 600)) };
    expect(trainFreeze(s, using, st, NOW, nowSec)).toMatchObject({ suspended: true, freezeAtSec: null });
  });
  it('the earliest stop wins among several sections', () => {
    const s = status([
      { line: 'L', kind: 'suspended', from: 'D', to: 'E', since: '2026-11-25T02:30:00Z' },
      { line: 'L', kind: 'suspended', from: 'C', to: 'D', since: SINCE },
    ]);
    const using: Train = { ...down, stops: ['A', 'B', 'C', 'D', 'E'].map((n, i) => stop(n, 39000 + i * 600)) };
    expect(trainFreeze(s, using, st, NOW, nowSec).dis).toMatchObject({ from: 'C' });
  });
  it('a through train is stopped by a suspension on any of its lines', () => {
    const through: Train = { ...down, line: 'route', lines: ['L1', 'L2'], stops: ['A', 'B', 'C'].map((n, i) => stop(n, 39000 + i * 600)) };
    const s = status([{ line: 'L2', kind: 'suspended', since: SINCE }]);
    expect(trainFreeze(s, through, st, NOW, nowSec).suspended).toBe(true);
  });
  it('does not freeze a late train early or mis-order wrapped past-midnight freeze times', () => {
    const statusAt = (at: string, lines: StatusFile['lines']): StatusFile => ({ source: 't', updatedAt: at, lines });
    // Runs 23:30 (84600) -> 00:30 next day (88200). At C at 00:00 (86400), D at 00:15 (87300), E at 00:30 (88200).
    const late: Train = { ...down, stops: [stop('A', 84600), stop('B', 85500), stop('C', 86400), stop('D', 87300), stop('E', 88200)] };
    const beforeAt = '2026-11-25T14:45:00Z'; // 23:45 JST (85500)
    const sLate = statusAt(beforeAt, [{ line: 'L', kind: 'suspended', from: 'D', to: 'E', since: '2026-11-25T14:40:00Z' }]); // 23:40 JST (85200) -> freezes at D (87300 => 900)
    const rBeforeMidnight = trainFreeze(sLate, late, st, new Date(beforeAt), 85500);
    expect(rBeforeMidnight.suspended).toBe(false);
    expect(rBeforeMidnight.freezeAtSec).toBe(900);
    const afterAt = '2026-11-25T15:20:00Z'; // 00:20 JST on 2026-11-26 (1200)
    const sAfter = statusAt(afterAt, [{ line: 'L', kind: 'suspended', from: 'D', to: 'E', since: '2026-11-25T15:05:00Z' }]); // 00:05 JST on 2026-11-26 -> freezes at D (900)
    const rAfterFreeze = trainFreeze(sAfter, late, st, new Date(afterAt), 1200);
    expect(rAfterFreeze.suspended).toBe(true);
    expect(rAfterFreeze.freezeAtSec).toBe(900);
    // Two suspensions: B-C freezes at 85500 (23:45), D-E freezes at 900 (00:15 next day). B-C is earlier.
    const sBoth = statusAt(beforeAt, [
      { line: 'L', kind: 'suspended', from: 'D', to: 'E', since: '2026-11-25T14:40:00Z' },
      { line: 'L', kind: 'suspended', from: 'B', to: 'C', since: '2026-11-25T14:40:00Z' },
    ]);
    expect(trainFreeze(sBoth, late, st, new Date(beforeAt), 85500).dis).toMatchObject({ from: 'B' });
  });
});
