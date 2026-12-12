import { jstDate } from './jst';
import { tr } from './i18n';
import { jstSeconds } from './position';
import type { LineStatus, StatusFile } from './types';

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatClock(sec: number): string {
  const s = ((Math.floor(sec) % 86400) + 86400) % 86400;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** Whether a time is too old to show as current. */
export function isStale(updatedAt: string, now: Date, maxAgeMin = 120): boolean {
  const t = Date.parse(updatedAt);
  if (Number.isNaN(t)) return true;
  return now.getTime() - t > maxAgeMin * 60_000;
}

/** A notice is shown for this long after the operator issued it. */
export const SHOW_MAX_AGE_MIN = 24 * 60;
/** Trains are stopped by a suspension only while it is this recent: an old notice may well be over (the page keeps it). */
export const FREEZE_MAX_AGE_MIN = 120;

/** When a status entry was issued: its own time, or when the file was written. NaN when neither is a time. */
export const issuedAt = (l: LineStatus, status: Pick<StatusFile, 'updatedAt'>): number => Date.parse(l.at ?? status.updatedAt);

/** Whether an entry is still recent enough (a time in the future counts as just now). */
export function recentEnough(l: LineStatus, status: Pick<StatusFile, 'updatedAt'>, now: Date, maxAgeMin: number): boolean {
  const t = issuedAt(l, status);
  return !Number.isNaN(t) && now.getTime() - t <= maxAgeMin * 60_000;
}

/** The delay/suspension entry for a line, if any, issued within the last 24 hours. */
export function disruptionFor(status: StatusFile, lineId: string, now: Date = new Date()): LineStatus | undefined {
  const l = status.lines.find((x) => x.line === lineId && (x.kind === 'delay' || x.kind === 'suspended') && recentEnough(x, status, now, SHOW_MAX_AGE_MIN));
  return l;
}

/** Every delay/suspension entry of a line issued within the last 24 hours (a line can have several suspended sections). */
export function disruptionsFor(status: StatusFile, lineId: string, now: Date = new Date()): LineStatus[] {
  return status.lines.filter((x) => x.line === lineId && (x.kind === 'delay' || x.kind === 'suspended') && recentEnough(x, status, now, SHOW_MAX_AGE_MIN));
}


/**
 * Time of day (seconds, JST) at which a suspension began, or null when unknown. Only a start on the
 * same JST day as `now` and not in the future is usable, because trains are placed by time of day.
 */
export function suspensionStartSec(dis: LineStatus | undefined, now: Date): number | null {
  if (!dis || dis.kind !== 'suspended' || !dis.since) return null;
  const t = Date.parse(dis.since);
  if (Number.isNaN(t) || t > now.getTime()) return null;
  const start = new Date(t);
  return jstDate(start) === jstDate(now) ? jstSeconds(start) : null;
}

/** HTML for every active disruption (all externally provided text is escaped). */
export function renderAlerts(status: StatusFile, names: Map<string, string> = new Map(), now: Date = new Date(), stationLabel: (line: string, ja: string) => string = (_l, ja) => ja): string {
  return status.lines
    .filter((l) => (l.kind === 'delay' || l.kind === 'suspended') && recentEnough(l, status, now, SHOW_MAX_AGE_MIN))
    .map((l) => {
      const label = tr(l.kind === 'suspended' ? 'alert.suspended' : 'alert.delay');
      const cause = l.cause ? ` — ${escapeHtml(l.cause)}` : '';
      const cls = l.kind === 'delay' ? 'alert delay' : 'alert';
      const section = l.from !== undefined || l.to !== undefined ? ` ${escapeHtml(tr('alert.section', { from: stationLabel(l.line, l.from ?? '…'), to: stationLabel(l.line, l.to ?? '…') }))}` : '';
      // The operator's own words (what happened, which trains), in the language they were written in.
      const issued = l.at ? escapeHtml(tr('alert.at', { t: formatClock(jstSeconds(new Date(l.at))).slice(0, 5) })) : '';
      const text = [l.detail ? escapeHtml(l.detail) : '', issued].filter(Boolean).join(' ');
      const detail = text ? `<small class="alert-detail">${text}</small>` : '';
      return `<div class="${cls}"><b>${escapeHtml(names.get(l.line) ?? l.line)}</b>${section} ${label}${cause}${detail}</div>`;
    })
    .join('');
}
