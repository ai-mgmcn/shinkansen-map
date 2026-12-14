// Which timetable to load, and with which network. The data site holds two pairs: `timetable.json` + `network.json` (the newest
// day, and the track and stations it was made with) and `pre-timetable.json` + `pre-network.json` (the one before it). All four
// are read; a timetable is used only with a network it goes with (its own, or the other one when its own is missing and it
// fits that one), and of the usable pairs the one for today is taken (by the date inside, not by the name); if neither is,
// the one closest to today (a stale day is then flagged by the freshness check). If one file is missing or broken, the
// other pair still works.
import { loadJson, pairProblem, parseNetwork, parseTimetable, type FetchLike } from './data';
import { jstDate } from './jst';
import type { Network, Timetable } from './types';

export { jstDate };

/**
 * Where the data files (timetables, networks, status, shared delays) are read from: VITE_DATA_URL when the data is
 * published separately from the site, otherwise the `data/` folder next to the page (the sample of this repository).
 * Always ends with a slash.
 */
export function dataBaseUrl(env: string | undefined, siteBase: string): string {
  const e = (env ?? '').trim();
  return e ? (e.endsWith('/') ? e : `${e}/`) : `${siteBase}data/`;
}

/** The two pairs of the data site, newest first. `dataBase` is what dataBaseUrl returns. */
export const pairUrls = (dataBase: string): { timetable: string; network: string }[] => [
  { timetable: `${dataBase}timetable.json`, network: `${dataBase}network.json` },
  { timetable: `${dataBase}pre-timetable.json`, network: `${dataBase}pre-network.json` },
];

export interface LoadedData {
  timetable: Timetable;
  network: Network;
  url: string;
  networkUrl: string;
  /** Files (or pairs) that could not be used, with the reason (shown nowhere, but useful in the console). */
  skipped: { url: string; reason: string }[];
}

const DAY = 86_400_000;
/** Whole days between the timetable's day and today (positive = the timetable is older). */
const daysOld = (date: string | undefined, now: Date): number => (date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Math.round((Date.parse(jstDate(now)) - Date.parse(date)) / DAY) : Number.POSITIVE_INFINITY);
const why = (err: unknown) => (err instanceof Error ? err.message : String(err));

export async function loadBestPair(dataBase: string, now: Date, fetchFn?: FetchLike): Promise<LoadedData> {
  const slots = pairUrls(dataBase);
  const skipped: LoadedData['skipped'] = [];
  const read = async <T,>(url: string, parse: (raw: unknown) => T): Promise<T | null> => {
    try {
      return parse(await loadJson(url, fetchFn));
    } catch (err) {
      skipped.push({ url, reason: why(err) });
      return null;
    }
  };
  const [tts, nets] = await Promise.all([Promise.all(slots.map((s) => read(s.timetable, parseTimetable))), Promise.all(slots.map((s) => read(s.network, parseNetwork)))]);
  const ok: Omit<LoadedData, 'skipped'>[] = [];
  slots.forEach((s, i) => {
    const timetable = tts[i];
    if (!timetable) return;
    // Its own network first; the other one only if its own cannot be had or does not fit, and the other really fits.
    for (const j of [i, 1 - i]) {
      const network = nets[j];
      if (!network) continue;
      const bad = pairProblem(timetable, network);
      if (!bad) return void ok.push({ timetable, network, url: s.timetable, networkUrl: slots[j]!.network });
      skipped.push({ url: s.timetable, reason: `does not go with ${slots[j]!.network}: ${bad}` });
    }
  });
  if (ok.length === 0) throw new Error(`no usable timetable with its network (${skipped.map((s) => `${s.url}: ${s.reason}`).join('; ')})`);
  // Today's first; otherwise the nearest day, an older one before a newer one; on a tie, the newest pair before the `pre-` one.
  const key = (c: Omit<LoadedData, 'skipped'>): number[] => {
    const d = daysOld(c.timetable.date, now);
    return [Math.abs(d), d < 0 ? 1 : 0, slots.findIndex((s) => s.timetable === c.url)];
  };
  ok.sort((a, b) => {
    const x = key(a);
    const y = key(b);
    return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!;
  });
  return { ...ok[0]!, skipped };
}
