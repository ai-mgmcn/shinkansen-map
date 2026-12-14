import { describe, expect, it } from 'vitest';
import { REFRESH_EVERY_MS, needsReload, statusChanged } from '../src/refresh';
import type { StatusFile } from '../src/types';

const tt = (date: string, updatedAt = '2026-12-09T20:00:00Z') => ({ date, updatedAt });
const st = (over: Partial<StatusFile> = {}): StatusFile => ({ source: 'operation info', updatedAt: '2026-12-10T01:00:00Z', lines: [], ...over });

describe('needsReload', () => {
  it('is false while nothing has changed', () => {
    expect(needsReload(tt('2026-12-10'), tt('2026-12-10'), '2026-12-10', '2026-12-10')).toBe(false);
  });
  it('is true when the page was started on another day (past JST midnight)', () => {
    expect(needsReload(tt('2026-12-10'), tt('2026-12-10'), '2026-12-10', '2026-12-11')).toBe(true);
  });
  it('is true when another day, or a newer build of the same day, is now published', () => {
    expect(needsReload(tt('2026-12-10'), tt('2026-12-11'), '2026-12-10', '2026-12-10')).toBe(true);
    expect(needsReload(tt('2026-12-10', 'a'), tt('2026-12-10', 'b'), '2026-12-10', '2026-12-10')).toBe(true);
  });
  it('is true when the same crawl is now published with another network', () => {
    expect(needsReload({ ...tt('2026-12-10'), networkVersion: 'a' }, { ...tt('2026-12-10'), networkVersion: 'b' }, '2026-12-10', '2026-12-10')).toBe(true);
    expect(needsReload({ ...tt('2026-12-10'), networkVersion: 'a' }, { ...tt('2026-12-10'), networkVersion: 'a' }, '2026-12-10', '2026-12-10')).toBe(false);
  });
  it('a timetable without a date is compared as it is', () => {
    expect(needsReload({ updatedAt: 'a' }, { updatedAt: 'a' }, 'd', 'd')).toBe(false);
    expect(needsReload({ updatedAt: 'a' }, tt('2026-12-10', 'a'), 'd', 'd')).toBe(true);
  });
});

describe('statusChanged', () => {
  it('is false for the same status', () => {
    expect(statusChanged(st(), st())).toBe(false);
  });
  it('is true for a new issue time, source or line list', () => {
    expect(statusChanged(st(), st({ updatedAt: '2026-12-10T01:05:00Z' }))).toBe(true);
    expect(statusChanged(st(), st({ source: 'unavailable' }))).toBe(true);
    expect(statusChanged(st(), st({ lines: [{ line: 'tohoku', kind: 'delay' }] }))).toBe(true);
  });
});

it('looks again every few minutes', () => {
  expect(REFRESH_EVERY_MS).toBe(300_000);
});
