import { describe, expect, it } from 'vitest';
import { MAX_DELAY_MIN, MIN_REPORTS, REMOTE_MAX_AGE_MIN, clampDelayMin, effectiveDelay, loadLocalDelays, parseDelays, saveLocalDelay, shiftedSec, type RemoteDelays } from '../src/delay';

const NOW = new Date('2026-11-25T05:45:00Z');
const remote = (over: Partial<RemoteDelays> = {}, entry = { delayMin: 7, reports: 3 }): RemoteDelays => ({ updatedAt: '2026-11-25T05:40:00Z', trains: { t1: entry }, suspensions: [], ...over });
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), raw: m };
};

describe('clampDelayMin / shiftedSec', () => {
  it('keeps a delay between 0 and the maximum, in whole minutes', () => {
    expect(clampDelayMin(5)).toBe(5);
    expect(clampDelayMin(4.6)).toBe(5);
    expect(clampDelayMin(-3)).toBe(0);
    expect(clampDelayMin(10_000)).toBe(MAX_DELAY_MIN);
    expect(clampDelayMin(Number.NaN)).toBe(0);
  });
  it('looks the train up at an earlier time', () => {
    expect(shiftedSec(1000, 300)).toBe(700);
    expect(shiftedSec(1000, 0)).toBe(1000);
  });
});

describe('parseDelays', () => {
  it('reads a valid file', () => {
    expect(parseDelays({ updatedAt: 'x', trains: { a: { delayMin: 4, reports: 2 } } })).toEqual({ updatedAt: 'x', trains: { a: { delayMin: 4, reports: 2 } }, suspensions: [] });
  });
  it('clamps absurd values', () => {
    const p = parseDelays({ updatedAt: 'x', trains: { a: { delayMin: 9999, reports: 2.7 } } });
    expect(p.trains.a).toEqual({ delayMin: MAX_DELAY_MIN, reports: 2 });
    expect(parseDelays({ updatedAt: 'x', trains: { a: { delayMin: -4, reports: -1 } } }).trains.a).toEqual({ delayMin: 0, reports: 0 });
  });
  it('rejects anything malformed', () => {
    for (const bad of [null, 'x', 3, {}, { updatedAt: 1, trains: {} }, { updatedAt: 'x' }, { updatedAt: 'x', trains: [] }, { updatedAt: 'x', trains: null }]) {
      expect(() => parseDelays(bad)).toThrow(/delays: invalid file/);
    }
    for (const bad of [null, 5, { delayMin: 'a', reports: 1 }, { delayMin: 1, reports: 'a' }, { delayMin: Infinity, reports: 1 }, { delayMin: 1, reports: NaN }]) {
      expect(() => parseDelays({ updatedAt: 'x', trains: { a: bad } })).toThrow(/invalid entry for a/);
    }
  });
});

describe('effectiveDelay', () => {
  const none = new Map<string, number>();
  it('is zero without any information', () => {
    expect(effectiveDelay('t1', none, null, NOW)).toEqual({ min: 0, source: 'none', reports: 0 });
    expect(effectiveDelay('zz', none, remote(), NOW)).toEqual({ min: 0, source: 'none', reports: 0 });
  });
  it('uses what the user set, over anything shared', () => {
    expect(effectiveDelay('t1', new Map([['t1', 12]]), remote(), NOW)).toEqual({ min: 12, source: 'manual', reports: 0 });
  });
  it('lets the user set zero to say "on time" even when others report a delay', () => {
    expect(effectiveDelay('t1', new Map([['t1', 0]]), remote(), NOW)).toEqual({ min: 0, source: 'manual', reports: 0 });
  });
  it('clamps a manual delay', () => {
    expect(effectiveDelay('t1', new Map([['t1', 9999]]), null, NOW).min).toBe(MAX_DELAY_MIN);
  });
  it('uses a shared delay when it is fresh and confirmed by enough reports', () => {
    expect(effectiveDelay('t1', none, remote(), NOW)).toEqual({ min: 7, source: 'shared', reports: 3 });
  });
  it('ignores a shared delay backed by too few reports', () => {
    const r = remote({}, { delayMin: 7, reports: MIN_REPORTS - 1 });
    expect(effectiveDelay('t1', none, r, NOW)).toEqual({ min: 0, source: 'none', reports: MIN_REPORTS - 1 });
  });
  it('ignores a shared report of "no delay"', () => {
    expect(effectiveDelay('t1', none, remote({}, { delayMin: 0, reports: 5 }), NOW).source).toBe('none');
  });
  it('ignores shared information that is too old', () => {
    const old = new Date(Date.parse('2026-11-25T05:40:00Z') + (REMOTE_MAX_AGE_MIN + 1) * 60_000);
    expect(effectiveDelay('t1', none, remote(), old).source).toBe('none');
    const edge = new Date(Date.parse('2026-11-25T05:40:00Z') + REMOTE_MAX_AGE_MIN * 60_000);
    expect(effectiveDelay('t1', none, remote(), edge).source).toBe('shared');
  });
  it('ignores shared information stamped in the future or unreadable', () => {
    expect(effectiveDelay('t1', none, remote({ updatedAt: '2026-11-25T07:00:00Z' }), NOW).source).toBe('none');
    expect(effectiveDelay('t1', none, remote({ updatedAt: 'garbage' }), NOW).source).toBe('none');
  });
});

describe('local delays', () => {
  it('start empty', () => {
    expect(loadLocalDelays(memory(), NOW).size).toBe(0);
  });
  it('are remembered', () => {
    const s = memory();
    saveLocalDelay(s, NOW, 'a', 5);
    const m = saveLocalDelay(s, NOW, 'b', 10);
    expect([...m]).toEqual([['a', 5], ['b', 10]]);
    expect([...loadLocalDelays(s, NOW)]).toEqual([['a', 5], ['b', 10]]);
  });
  it('are forgotten the next day', () => {
    const s = memory();
    saveLocalDelay(s, NOW, 'a', 5);
    expect(loadLocalDelays(s, new Date('2026-11-26T05:45:00Z')).size).toBe(0);
  });
  it('are cleared by setting 0', () => {
    const s = memory();
    saveLocalDelay(s, NOW, 'a', 5);
    expect(saveLocalDelay(s, NOW, 'a', 0).size).toBe(0);
    expect(loadLocalDelays(s, NOW).size).toBe(0);
  });
  it('are clamped when saved and when loaded', () => {
    const s = memory();
    expect(saveLocalDelay(s, NOW, 'a', 9999).get('a')).toBe(MAX_DELAY_MIN);
    s.raw.set('shinkansen.delays', JSON.stringify({ day: '2026-11-25', delays: { a: 9999, b: 'x' } }));
    expect([...loadLocalDelays(s, NOW)]).toEqual([['a', MAX_DELAY_MIN]]);
  });
  it('survive unreadable stored data', () => {
    const s = memory();
    s.raw.set('shinkansen.delays', '{not json');
    expect(loadLocalDelays(s, NOW).size).toBe(0);
    s.raw.set('shinkansen.delays', JSON.stringify({ day: '2026-11-25' }));
    expect(loadLocalDelays(s, NOW).size).toBe(0);
    s.raw.set('shinkansen.delays', 'null');
    expect(loadLocalDelays(s, NOW).size).toBe(0);
  });
  it('still work for this page when storage refuses to save', () => {
    const blocked = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    expect(saveLocalDelay(blocked, NOW, 'a', 4).get('a')).toBe(4);
  });
});

import { MIN_SUSPENSION_REPORTS, withSharedSuspensions } from '../src/delay';
import type { StatusFile } from '../src/types';

describe('shared suspensions', () => {
  const sus = (over = {}) => ({ line: 'tokaido', from: '名古屋', to: '京都', reports: 4, since: '2026-11-25T05:30:00Z', ...over });
  const official = (lines: StatusFile['lines'] = [], updatedAt = '2026-11-25T05:40:00Z'): StatusFile => ({ source: 's', updatedAt, lines });
  const label = (n: number) => `${n} reports`;

  it('parseDelays reads them, defaults to none, and rejects broken ones', () => {
    const base = { updatedAt: '2026-11-25T05:40:00Z', trains: {} };
    expect(parseDelays(base).suspensions).toEqual([]);
    expect(parseDelays({ ...base, suspensions: [sus({ from: undefined, to: undefined, reports: 3.9 })] }).suspensions).toEqual([{ line: 'tokaido', from: undefined, to: undefined, reports: 3, since: '2026-11-25T05:30:00Z' }]);
    for (const bad of [{}, [null], [sus({ line: 1 })], [sus({ from: 3 })], [sus({ reports: 'x' })], [sus({ since: 'nope' })]]) {
      expect(() => parseDelays({ ...base, suspensions: bad })).toThrow(/suspension/);
    }
  });

  it('adds a suspension that enough users agree on, with the section and start', () => {
    const r = withSharedSuspensions(official(), remote({ suspensions: [sus()] }), NOW, label);
    expect(r.lines).toEqual([{ line: 'tokaido', kind: 'suspended', from: '名古屋', to: '京都', since: '2026-11-25T05:30:00Z', cause: '4 reports' }]);
  });
  it('ignores too few reports, old information, and a missing or empty file', () => {
    expect(withSharedSuspensions(official(), remote({ suspensions: [sus({ reports: MIN_SUSPENSION_REPORTS - 1 })] }), NOW, label).lines).toEqual([]);
    expect(withSharedSuspensions(official(), remote({ updatedAt: '2026-11-25T04:00:00Z', suspensions: [sus()] }), NOW, label).lines).toEqual([]);
    expect(withSharedSuspensions(official(), null, NOW, label).lines).toEqual([]);
    expect(withSharedSuspensions(official(), remote(), NOW, label).lines).toEqual([]);
  });
  it('the official word that a line runs normally wins; an old official file does not', () => {
    expect(withSharedSuspensions(official([{ line: 'tokaido', kind: 'normal' }]), remote({ suspensions: [sus()] }), NOW, label).lines).toHaveLength(1);
    expect(withSharedSuspensions(official([{ line: 'tokaido', kind: 'normal' }, { line: 'tohoku', kind: 'normal' }]), remote({ suspensions: [sus({ line: 'tohoku' })] }), NOW, label).lines).toHaveLength(2);
    const stale = official([{ line: 'tokaido', kind: 'normal' }], '2026-11-25T01:00:00Z');
    expect(withSharedSuspensions(stale, remote({ suspensions: [sus()] }), NOW, label).lines).toHaveLength(2);
  });
});
