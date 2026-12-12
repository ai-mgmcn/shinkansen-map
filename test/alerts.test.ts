import { describe, expect, it } from 'vitest';
import { FREEZE_MAX_AGE_MIN, SHOW_MAX_AGE_MIN, disruptionFor, escapeHtml, formatClock, isStale, issuedAt, recentEnough, renderAlerts, suspensionStartSec } from '../src/alerts';
import type { StatusFile } from '../src/types';

const NOW = new Date('2026-01-01T03:00:00Z');
const FRESH = '2026-01-01T02:30:00Z';
const status = (lines: StatusFile['lines'], updatedAt = FRESH): StatusFile => ({ source: 's', updatedAt, lines });

describe('escapeHtml', () => {
  it('escapes all special characters', () => {
    expect(escapeHtml(`<a href="x">&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  });
  it('leaves plain text unchanged', () => {
    expect(escapeHtml('東北新幹線')).toBe('東北新幹線');
  });
});

describe('formatClock', () => {
  it.each([
    [0, '00:00:00'],
    [59, '00:00:59'],
    [3661, '01:01:01'],
    [86399, '23:59:59'],
    [86400, '00:00:00'],
    [-1, '23:59:59'],
    [45296.9, '12:34:56'],
  ])('%s -> %s', (sec, out) => {
    expect(formatClock(sec)).toBe(out);
  });
});

describe('isStale', () => {
  it('is fresh within the window', () => {
    expect(isStale('2026-01-01T02:00:00Z', NOW)).toBe(false);
  });
  it('is stale beyond the default 120 minutes', () => {
    expect(isStale('2026-01-01T00:59:00Z', NOW)).toBe(true);
  });
  it('respects a custom window', () => {
    expect(isStale('2026-01-01T02:50:00Z', NOW, 5)).toBe(true);
    expect(isStale('2026-01-01T02:58:00Z', NOW, 5)).toBe(false);
  });
  it('treats an unparseable date or the epoch placeholder as stale', () => {
    expect(isStale('not a date', NOW)).toBe(true);
    expect(isStale('1970-01-01T00:00:00Z', NOW)).toBe(true);
  });
});

describe('how old a notice may be', () => {
  it('is shown for a day and stops trains for two hours', () => {
    expect(SHOW_MAX_AGE_MIN).toBe(24 * 60);
    expect(FREEZE_MAX_AGE_MIN).toBe(120);
  });
  it('is dated by its own time, else by the file', () => {
    const f = { updatedAt: '2026-01-01T02:00:00Z' };
    expect(issuedAt({ line: 'A', kind: 'delay', at: '2026-01-01T01:00:00Z' }, f)).toBe(Date.parse('2026-01-01T01:00:00Z'));
    expect(issuedAt({ line: 'A', kind: 'delay' }, f)).toBe(Date.parse('2026-01-01T02:00:00Z'));
  });
  it('recentEnough: inside the limit yes, outside no, the future counts as now, a bad time is no', () => {
    const f = { updatedAt: '2026-01-01T02:00:00Z' };
    const at = (t: string) => ({ line: 'A', kind: 'delay' as const, at: t });
    expect(recentEnough(at('2026-01-01T01:00:00Z'), f, NOW, 120)).toBe(true);
    expect(recentEnough(at('2026-01-01T00:59:00Z'), f, NOW, 120)).toBe(false);
    expect(recentEnough(at('2026-01-01T09:00:00Z'), f, NOW, 120)).toBe(true);
    expect(recentEnough({ line: 'A', kind: 'delay' }, { updatedAt: 'nope' }, NOW, 120)).toBe(false);
  });
});

describe('disruptionFor', () => {
  const s = status([
    { line: 'A', kind: 'suspended', cause: '大雨' },
    { line: 'B', kind: 'delay' },
    { line: 'C', kind: 'normal' },
    { line: 'D', kind: 'unknown' },
  ]);
  it('returns suspensions and delays for the line', () => {
    expect(disruptionFor(s, 'A', NOW)?.kind).toBe('suspended');
    expect(disruptionFor(s, 'B', NOW)?.kind).toBe('delay');
  });
  it('ignores normal, unknown and missing lines', () => {
    expect(disruptionFor(s, 'C', NOW)).toBeUndefined();
    expect(disruptionFor(s, 'D', NOW)).toBeUndefined();
    expect(disruptionFor(s, 'Z', NOW)).toBeUndefined();
  });
  it('shows nothing from a file more than a day old rather than outdated alarms', () => {
    expect(disruptionFor({ ...s, updatedAt: '2025-12-31T02:00:00Z' }, 'A', NOW)).toBeUndefined();
    expect(disruptionFor({ ...s, updatedAt: '2025-12-31T04:00:00Z' }, 'A', NOW)?.kind).toBe('suspended'); // 23 h: still shown
  });
  it("a notice is judged by when it was issued, not by when the file was written", () => {
    const fresh = status([{ line: 'A', kind: 'delay', at: '2025-12-31T02:00:00Z' }]); // file just written, notice 25 h old
    expect(disruptionFor(fresh, 'A', NOW)).toBeUndefined();
    const old = status([{ line: 'A', kind: 'delay', at: '2026-01-01T01:00:00Z' }], '2025-12-20T00:00:00Z'); // file old, notice 2 h old
    expect(disruptionFor(old, 'A', NOW)?.kind).toBe('delay');
  });
  it('defaults "now" to the real clock', () => {
    const old = status([{ line: 'A', kind: 'suspended' }], '2000-01-01T00:00:00Z');
    expect(disruptionFor(old, 'A')).toBeUndefined();
    const live = status([{ line: 'A', kind: 'suspended' }], new Date().toISOString());
    expect(disruptionFor(live, 'A')?.kind).toBe('suspended');
  });
});

describe('renderAlerts', () => {
  it('is empty when everything is normal or unknown', () => {
    expect(renderAlerts(status([{ line: 'A', kind: 'normal' }, { line: 'B', kind: 'unknown' }]), new Map(), NOW)).toBe('');
  });
  it('renders suspensions and delays differently, using display names when given', () => {
    const html = renderAlerts(
      status([{ line: 'a', kind: 'suspended', cause: '大雨' }, { line: 'b', kind: 'delay' }]),
      new Map([['a', '東海道新幹線']]),
      NOW,
    );
    expect(html).toContain('東海道新幹線');
    expect(html).toContain('運転見合わせ');
    expect(html).toContain('— 大雨');
    expect(html).toContain('class="alert delay"');
    expect(html).toContain('<b>b</b>'); // no display name: falls back to the id
    expect(html.match(/class="alert"/g)).toHaveLength(1);
  });
  it('escapes untrusted text from the status file', () => {
    const html = renderAlerts(status([{ line: '<img src=x onerror=1>', kind: 'suspended', cause: '<script>x</script>' }]), new Map(), NOW);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
  it('is empty for an empty status or for notices more than a day old', () => {
    expect(renderAlerts(status([]), new Map(), NOW)).toBe('');
    expect(renderAlerts(status([{ line: 'A', kind: 'suspended' }], '2025-12-30T00:00:00Z'), new Map(), NOW)).toBe('');
    expect(renderAlerts(status([{ line: 'A', kind: 'suspended', at: '2025-12-30T00:00:00Z' }]), new Map(), NOW)).toBe('');
  });
  it('says when a notice was issued (JST), next to the operator\'s words', () => {
    const html = renderAlerts(status([{ line: 'A', kind: 'delay', detail: '運転変更', at: '2026-01-01T01:00:00Z' }]), new Map(), NOW);
    expect(html).toContain('<small class="alert-detail">運転変更 （10:00 発表）</small>');
  });
  it('says when it was issued even without any words', () => {
    expect(renderAlerts(status([{ line: 'A', kind: 'delay', at: '2026-01-01T01:30:00Z' }]), new Map(), NOW)).toContain('（10:30 発表）');
  });
  it('defaults the name map and clock', () => {
    expect(renderAlerts(status([{ line: 'A', kind: 'suspended' }], new Date().toISOString()))).toContain('<b>A</b>');
  });
});

describe('suspensionStartSec', () => {
  const NOW_J = new Date('2026-11-25T05:45:00Z'); // 14:45 JST
  const susp = (since?: string) => ({ line: 'A', kind: 'suspended' as const, since });

  it('is the time of day (JST) when the suspension began', () => {
    expect(suspensionStartSec(susp('2026-11-25T05:30:00Z'), NOW_J)).toBe(14 * 3600 + 30 * 60);
  });
  it('is null when there is no start time', () => {
    expect(suspensionStartSec(susp(), NOW_J)).toBeNull();
    expect(suspensionStartSec(undefined, NOW_J)).toBeNull();
  });
  it('is null for anything that is not a suspension', () => {
    expect(suspensionStartSec({ line: 'A', kind: 'delay', since: '2026-11-25T05:30:00Z' }, NOW_J)).toBeNull();
  });
  it('is null for an unparseable or future time', () => {
    expect(suspensionStartSec(susp('not a date'), NOW_J)).toBeNull();
    expect(suspensionStartSec(susp('2026-11-25T06:00:00Z'), NOW_J)).toBeNull();
  });
  it('is null when it began on a previous JST day (trains are placed by time of day)', () => {
    expect(suspensionStartSec(susp('2026-11-24T05:30:00Z'), NOW_J)).toBeNull();
  });
  it('uses the JST calendar day, not UTC, around midnight', () => {
    const justAfterMidnightJst = new Date('2026-11-24T15:10:00Z'); // 00:10 JST on the 25th
    expect(suspensionStartSec(susp('2026-11-24T15:05:00Z'), justAfterMidnightJst)).toBe(5 * 60);
    expect(suspensionStartSec(susp('2026-11-24T14:50:00Z'), justAfterMidnightJst)).toBeNull(); // 23:50 JST on the 24th
  });
});

describe('renderAlerts for a section', () => {
  it('names the stretch, in the current language, and escapes it', () => {
    const st = { source: 's', updatedAt: new Date().toISOString(), lines: [{ line: 'x', kind: 'suspended' as const, from: '名古屋', to: '<京都>' }] };
    const html = renderAlerts(st, new Map([['x', 'X']]), new Date(), (_l, ja) => ja);
    expect(html).toContain('名古屋〜&lt;京都&gt;間');
    expect(html).not.toContain('<京都>');
    const open = renderAlerts({ ...st, lines: [{ line: 'x', kind: 'suspended' as const, from: '名古屋' }] });
    expect(open).toContain('名古屋〜…間');
    expect(renderAlerts({ ...st, lines: [{ line: 'x', kind: 'suspended' as const }] })).not.toContain('間');
  });
});

describe('renderAlerts shows what the operator said', () => {
  it('puts the detail text under the line, escaped', () => {
    const html = renderAlerts(status([{ line: 'A', kind: 'delay', detail: '一部列車に運転変更が出ています。<b>x</b>' }]), new Map([['A', '山陽新幹線']]), NOW);
    expect(html).toContain('<small class="alert-detail">一部列車に運転変更が出ています。&lt;b&gt;x&lt;/b&gt;</small>');
    expect(html).not.toContain('<b>x</b>');
  });
  it('shows no detail line when there is none', () => {
    expect(renderAlerts(status([{ line: 'A', kind: 'delay' }]), new Map(), NOW)).not.toContain('alert-detail');
  });
});
