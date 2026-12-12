import { describe, expect, it, vi } from 'vitest';
import { DEVICE_KEY, deviceToken, sectionLine, sendReport } from '../src/report';
import type { NetLine } from '../src/types';

const memory = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe('deviceToken', () => {
  it('creates a token the backend accepts and keeps it', () => {
    const s = memory();
    const t = deviceToken(s);
    expect(t).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(deviceToken(s)).toBe(t);
    expect(s.m.get(DEVICE_KEY)).toBe(t);
  });
  it('replaces a stored value that is not a valid token', () => {
    const s = memory({ [DEVICE_KEY]: 'short' });
    expect(deviceToken(s)).not.toBe('short');
  });
  it('still works when storage is blocked', () => {
    const blocked = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    expect(deviceToken(blocked, () => 0.5)).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });
  it('uses the random source it is given', () => {
    expect(deviceToken(memory(), () => 0)).toBe('a'.repeat(32));
    expect(deviceToken(memory(), () => 0.9999)).toBe('9'.repeat(32));
  });
});

describe('sectionLine', () => {
  const line = (id: string, names: string[]) => ({ id, stations: names.map((name) => ({ name })) }) as unknown as NetLine;
  const lines = [line('a', ['東京', '品川']), line('b', ['新大阪', '岡山'])];
  it('finds the line of the train that has both stations', () => {
    expect(sectionLine(lines, { line: 'r', lines: ['a', 'b'] }, '新大阪', '岡山')).toBe('b');
    expect(sectionLine(lines, { line: 'a' }, '東京', '品川')).toBe('a');
  });
  it('is null when no line has both', () => {
    expect(sectionLine(lines, { line: 'r', lines: ['a', 'b'] }, '東京', '岡山')).toBeNull();
    expect(sectionLine(lines, { line: 'zzz' }, '東京', '品川')).toBeNull();
  });
});

describe('sendReport', () => {
  const report = { kind: 'delay' as const, trainId: 't1', delayMin: 5 };
  it('posts JSON with the device header and reads the status', async () => {
    const f = vi.fn(async () => ({ status: 204 }));
    expect(await sendReport('https://x.test/', 'tok', report, f)).toBe('sent');
    expect(f).toHaveBeenCalledWith('https://x.test/report', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device': 'tok' }, body: JSON.stringify(report) });
    expect(await sendReport('https://x.test', 'tok', report, async () => ({ status: 200 }))).toBe('sent');
    expect(await sendReport('https://x.test', 'tok', report, async () => ({ status: 429 }))).toBe('limited');
    expect(await sendReport('https://x.test', 'tok', report, async () => ({ status: 400 }))).toBe('failed');
    expect(await sendReport('https://x.test', 'tok', report, async () => { throw new Error('offline'); })).toBe('failed');
  });
});
