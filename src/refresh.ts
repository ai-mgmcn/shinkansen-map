// A page that stays open (a pinned tab, an installed app, a wall display) must notice that the data moved on.
// The files are read again now and then, and when the tab comes back to the front. The browser's own cache cannot do this:
// it only decides what a request returns, and the page makes no request once it has started.
import type { StatusFile } from './types';

export interface TimetableId {
  date?: string;
  updatedAt: string;
  networkVersion?: string;
}

/**
 * The page is rebuilt (reloaded) when it was started on another day than today (the freshness of the timetable and the
 * trains that run today were worked out at start), or when what the data site serves now is not the timetable it started with
 * (another day, another crawl, or the same crawl made with another network).
 * After the reload the start day is today, so a day on which nothing new is published yet reloads only once.
 */
export function needsReload(loaded: TimetableId, latest: TimetableId, startDay: string, today: string): boolean {
  return startDay !== today || loaded.date !== latest.date || loaded.updatedAt !== latest.updatedAt || loaded.networkVersion !== latest.networkVersion;
}

/** A status that differs from the one shown (it is swapped in place: nothing the visitor is looking at is lost). */
export const statusChanged = (shown: StatusFile, now: StatusFile): boolean =>
  shown.updatedAt !== now.updatedAt || shown.source !== now.source || JSON.stringify(shown.lines) !== JSON.stringify(now.lines);

/** How often a page left open looks again (it also looks when the tab comes back to the front). */
export const REFRESH_EVERY_MS = 5 * 60_000;
