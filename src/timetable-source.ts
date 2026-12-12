// Which timetable to load. The data site holds two files: `timetable.json` (the newest day) and `pre-timetable.json`
// (the one before it). Both are read and the page uses the one that is for today (by the date inside, not by the name);
// if neither is, the one closest to today (a stale day is then flagged by the freshness check). If one is missing or
// broken the other still works.
import { loadJson, parseTimetable, type FetchLike } from './data';
import { jstDate } from './jst';
import type { Timetable } from './types';

export { jstDate };

/**
 * Where the daily data files (timetables, status, shared delays) are read from: VITE_DATA_URL when the data is
 * published separately from the site, otherwise the `data/` folder next to the page. Always ends with a slash.
 */
export function dataBaseUrl(env: string | undefined, siteBase: string): string {
  const e = (env ?? '').trim();
  return e ? (e.endsWith('/') ? e : `${e}/`) : `${siteBase}data/`;
}

/** The two files of the data site. `dataBase` is what dataBaseUrl returns. */
export const timetableUrls = (dataBase: string): string[] => [`${dataBase}timetable.json`, `${dataBase}pre-timetable.json`];

export interface LoadedTimetable {
  timetable: Timetable;
  url: string;
  /** Files that could not be used, with the reason (shown nowhere, but useful in the console). */
  skipped: { url: string; reason: string }[];
}

const DAY = 86_400_000;
/** Whole days between the timetable's day and today (positive = the timetable is older). */
const daysOld = (date: string | undefined, now: Date): number => (date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Math.round((Date.parse(jstDate(now)) - Date.parse(date)) / DAY) : Number.POSITIVE_INFINITY);

export async function loadBestTimetable(dataBase: string, now: Date, fetchFn?: FetchLike): Promise<LoadedTimetable> {
  const skipped: LoadedTimetable['skipped'] = [];
  const ok: { timetable: Timetable; url: string }[] = [];
  await Promise.all(
    timetableUrls(dataBase).map(async (url) => {
      try {
        ok.push({ timetable: parseTimetable(await loadJson(url, fetchFn)), url });
      } catch (err) {
        skipped.push({ url, reason: err instanceof Error ? err.message : String(err) });
      }
    }),
  );
  if (ok.length === 0) throw new Error(`no usable timetable (${skipped.map((s) => `${s.url}: ${s.reason}`).join('; ')})`);
  // Today's first; otherwise the nearest day, an older one before a newer one; on a tie, `timetable.json` before `pre-timetable.json`.
  const urls = timetableUrls(dataBase);
  const key = (c: { timetable: Timetable; url: string }): number[] => {
    const d = daysOld(c.timetable.date, now);
    return [Math.abs(d), d < 0 ? 1 : 0, urls.indexOf(c.url)];
  };
  ok.sort((a, b) => {
    const x = key(a);
    const y = key(b);
    return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!;
  });
  return { ...ok[0]!, skipped };
}
