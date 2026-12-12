import { describe, expect, it } from 'vitest';
import { LINES, lineById } from '../src/network/lines';
import { buildTrain, generateTimetable, ILLUSTRATIVE_SOURCE } from '../src/network/timetable';
import { fixtureLine } from './fixtures';

const def = { id: 'L', avgKmh: 36, headwayMin: 20, firstDep: 6 * 60, lastDep: 7 * 60 }; // 10 m/s

describe('buildTrain', () => {
  const line = fixtureLine();

  it('builds a down train that visits stations in order with travel + dwell times', () => {
    const t = buildTrain(line, def, 'down', 6 * 3600);
    expect(t.stops.map((s) => s.station)).toEqual(['A', 'B', 'C']);
    expect(t.stops[0]).toEqual({ station: 'A', arr: 21600, dep: 21600 });
    const legAB = Math.round(line.stations[1]!.dist / 10);
    expect(t.stops[1]!.arr).toBe(21600 + legAB);
    expect(t.stops[1]!.dep).toBe(t.stops[1]!.arr + 60);
    const last = t.stops[2]!;
    expect(last.dep).toBe(last.arr); // no dwell at the terminus
  });

  it('builds an up train in reverse order', () => {
    const t = buildTrain(line, def, 'up', 7 * 3600);
    expect(t.stops.map((s) => s.station)).toEqual(['C', 'B', 'A']);
    expect(t.dir).toBe('up');
    expect(t.name).toBe('テスト新幹線 A行き');
  });

  it('is symmetric: the same distance takes the same time in both directions', () => {
    const d = buildTrain(line, def, 'down', 0);
    const u = buildTrain(line, def, 'up', 0);
    const dur = (t: typeof d) => t.stops[t.stops.length - 1]!.arr - t.stops[0]!.dep;
    expect(dur(d)).toBe(dur(u));
  });

  it('gives increasing times and a readable id', () => {
    const t = buildTrain(line, def, 'down', 6 * 3600 + 5 * 60);
    expect(t.id).toBe('L-down-0605');
    for (let i = 1; i < t.stops.length; i++) expect(t.stops[i]!.arr).toBeGreaterThan(t.stops[i - 1]!.dep - 1);
  });

  it('scales with speed', () => {
    const slow = buildTrain(line, { avgKmh: 18 }, 'down', 0);
    const fast = buildTrain(line, { avgKmh: 36 }, 'down', 0);
    expect(slow.stops[2]!.arr).toBeGreaterThan(fast.stops[2]!.arr);
  });
});

describe('generateTimetable', () => {
  const now = new Date('2026-01-01T00:00:00Z');

  it('creates evenly spaced trains in both directions and marks the data illustrative', () => {
    const tt = generateTimetable([fixtureLine()], [def], now);
    expect(tt.illustrative).toBe(true);
    expect(tt.source).toBe(ILLUSTRATIVE_SOURCE);
    expect(tt.updatedAt).toBe(now.toISOString());
    const down = tt.trains.filter((t) => t.dir === 'down');
    const up = tt.trains.filter((t) => t.dir === 'up');
    expect(down.map((t) => t.stops[0]!.dep / 60)).toEqual([360, 380, 400, 420]); // lastDep is inclusive
    expect(up.map((t) => t.stops[0]!.dep / 60)).toEqual([370, 390, 410]); // offset by half a headway
  });

  it('has unique train ids', () => {
    const tt = generateTimetable([fixtureLine()], [def], now);
    expect(new Set(tt.trains.map((t) => t.id)).size).toBe(tt.trains.length);
  });

  it('skips lines without a definition or with too few stations', () => {
    const lonely = { ...fixtureLine(), id: 'X' };
    const tiny = { ...fixtureLine(), stations: [fixtureLine().stations[0]!] };
    expect(generateTimetable([lonely], [def], now).trains).toEqual([]);
    expect(generateTimetable([tiny], [def], now).trains).toEqual([]);
  });

  it('defaults the timestamp to now', () => {
    const tt = generateTimetable([fixtureLine()], [def]);
    expect(Math.abs(Date.now() - Date.parse(tt.updatedAt))).toBeLessThan(5000);
  });

  it('works with the real line definitions', () => {
    const line = { ...fixtureLine(), id: 'tokaido' };
    const tt = generateTimetable([line], LINES, now);
    const d = lineById('tokaido')!;
    expect(tt.trains.length).toBeGreaterThan(((d.lastDep - d.firstDep) / d.headwayMin) * 1.5);
  });
});
