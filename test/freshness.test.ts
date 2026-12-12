import { describe, expect, it } from 'vitest';
import { EVERY_DAY, timetableFreshness } from '../src/freshness';
import { motionMs } from '../src/motion';

const NOW = new Date('2026-11-25T05:45:00Z'); // 14:45 JST on the 25th

describe('timetableFreshness', () => {
  it('is ok for a timetable of today', () => {
    expect(timetableFreshness({ date: '2026-11-25', illustrative: false }, NOW)).toEqual({ state: 'ok', date: '2026-11-25', days: 0 });
  });
  it('is old for yesterday or earlier, counting the days', () => {
    expect(timetableFreshness({ date: '2026-11-24', illustrative: false }, NOW)).toEqual({ state: 'old', date: '2026-11-24', days: 1 });
    expect(timetableFreshness({ date: '2026-11-18', illustrative: false }, NOW).days).toBe(7);
  });
  it('is future for a timetable of a later day', () => {
    expect(timetableFreshness({ date: '2026-11-26', illustrative: false }, NOW)).toEqual({ state: 'future', date: '2026-11-26', days: -1 });
  });
  it('goes by the JST day, not the UTC day', () => {
    const lateEvening = new Date('2026-11-25T16:00:00Z'); // 01:00 JST on the 26th
    expect(timetableFreshness({ date: '2026-11-25', illustrative: false }, lateEvening).state).toBe('old');
    const early = new Date('2026-11-24T15:30:00Z'); // 00:30 JST on the 25th
    expect(timetableFreshness({ date: '2026-11-25', illustrative: false }, early).state).toBe('ok');
  });
  it('is unknown without a date, with a malformed one, or for an illustrative timetable', () => {
    expect(timetableFreshness({ illustrative: false }, NOW)).toEqual({ state: 'unknown', date: null, days: 0 });
    expect(timetableFreshness({ date: 'yesterday', illustrative: false }, NOW).state).toBe('unknown');
    expect(timetableFreshness({ date: '2026-11-25', illustrative: true }, NOW).state).toBe('unknown');
  });
});

describe('motionMs', () => {
  it('keeps the animation length unless reduced motion is wanted', () => {
    expect(motionMs(1200, false)).toBe(1200);
    expect(motionMs(1200, true)).toBe(0);
  });
});

describe('EVERY_DAY', () => {
  it('is the label the timetable uses', () => {
    expect(EVERY_DAY).toBe('毎日');
  });
});

import { runsOnWeekday, trainsForDay, weekdayOf } from '../src/freshness';

describe('day labels', () => {
  it('weekdayOf: 0 = Sunday', () => {
    expect(weekdayOf('2026-11-25')).toBe(3); // Wednesday
    expect(weekdayOf('2026-12-05')).toBe(6); // Saturday
    expect(weekdayOf('2026-12-06')).toBe(0); // Sunday
  });
  it('reads each label for each weekday; unknown or missing labels do not run', () => {
    const days = (label: string | undefined) => [0, 1, 2, 3, 4, 5, 6].filter((d) => runsOnWeekday(label, d));
    expect(days('毎日')).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(days('平日')).toEqual([1, 2, 3, 4, 5]);
    expect(days('平土')).toEqual([1, 2, 3, 4, 5, 6]);
    expect(days('土休日')).toEqual([0, 6]);
    expect(days('土休')).toEqual([0, 6]);
    expect(days('土')).toEqual([6]);
    expect(days('土曜')).toEqual([6]);
    expect(days('日')).toEqual([0]);
    expect(days('日祝')).toEqual([0]);
    expect(days('休日')).toEqual([0]);
    expect(days('')).toEqual([]);
    expect(days(undefined)).toEqual([]);
    expect(days('何か')).toEqual([]);
  });
  it('trainsForDay keeps what runs that weekday and does not change the input', () => {
    const tt = { source: 's', trains: [{ id: 'a', days: '毎日' }, { id: 'b', days: '平日' }, { id: 'c', days: '土休日' }, { id: 'd' }] };
    const ids = (date: string) => (trainsForDay(tt as never, date) as unknown as typeof tt).trains.map((t) => t.id);
    expect(ids('2026-12-05')).toEqual(['a', 'c']);
    expect(ids('2026-12-02')).toEqual(['a', 'b']);
    expect(tt.trains).toHaveLength(4);
  });
});
