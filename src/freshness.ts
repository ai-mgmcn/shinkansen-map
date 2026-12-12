// Is the timetable for today? Trains are placed by time of day, so a timetable of another day is wrong.
import { jstDate } from './jst';
import type { Timetable } from './types';

export interface Freshness {
  state: 'ok' | 'old' | 'future' | 'unknown';
  date: string | null; // the day the timetable is for (YYYY-MM-DD)
  days: number; // how many days away from today (positive = older)
}

/** The label of trains that run every day. */
export const EVERY_DAY = '毎日';

const DAY = 86_400_000;

export function timetableFreshness(tt: Pick<Timetable, 'date' | 'illustrative'>, now: Date): Freshness {
  if (tt.illustrative || !tt.date || !/^\d{4}-\d{2}-\d{2}$/.test(tt.date)) return { state: 'unknown', date: tt.date ?? null, days: 0 };
  const days = Math.round((Date.parse(jstDate(now)) - Date.parse(tt.date)) / DAY);
  return { state: days === 0 ? 'ok' : days > 0 ? 'old' : 'future', date: tt.date, days };
}

/** 0 = Sunday ... 6 = Saturday, for a YYYY-MM-DD date. */
export const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

/**
 * Whether a train's day label says it runs on this weekday. Public holidays are not known here, so a
 * holiday on a weekday is read as that weekday. A label not recognised counts as "no" (the cautious reading).
 */
export function runsOnWeekday(label: string | undefined, weekday: number): boolean {
  switch (label) {
    case EVERY_DAY:
      return true;
    case '平日':
      return weekday >= 1 && weekday <= 5;
    case '平土':
      return weekday >= 1 && weekday <= 6;
    case '土休日':
    case '土休':
      return weekday === 0 || weekday === 6;
    case '土':
    case '土曜':
      return weekday === 6;
    case '日':
    case '日祝':
    case '休日':
      return weekday === 0;
    default:
      return false;
  }
}

/** The trains of a timetable for another day that can be expected to run on `date`. */
export function trainsForDay<T extends Pick<Timetable, 'trains'>>(tt: T, date: string): T {
  const wd = weekdayOf(date);
  return { ...tt, trains: tt.trains.filter((t) => runsOnWeekday(t.days, wd)) };
}
