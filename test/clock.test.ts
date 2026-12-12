import { describe, expect, it } from 'vitest';
import { MAX_SPEED, createClock, jstMidnight } from '../src/clock';

// 2026-11-25 14:45:00 JST
const T0 = Date.parse('2026-11-25T05:45:00Z');
const wallAt = (initial: number) => {
  let t = initial;
  return { wall: () => t, advance: (ms: number) => void (t += ms) };
};

describe('jstMidnight', () => {
  it('is 00:00 JST of the JST day', () => {
    expect(jstMidnight(T0)).toBe(Date.parse('2026-11-24T15:00:00Z'));
  });
  it('rolls over at 00:00 JST, not at 00:00 UTC', () => {
    expect(jstMidnight(Date.parse('2026-11-24T14:59:59Z'))).toBe(Date.parse('2026-11-23T15:00:00Z'));
    expect(jstMidnight(Date.parse('2026-11-24T15:00:00Z'))).toBe(Date.parse('2026-11-24T15:00:00Z'));
  });
});

describe('createClock', () => {
  it('follows the real clock by default', () => {
    const w = wallAt(T0);
    const c = createClock(w.wall);
    expect(c.isLive()).toBe(true);
    expect(c.speed()).toBe(1);
    expect(c.now().getTime()).toBe(T0);
    w.advance(5000);
    expect(c.now().getTime()).toBe(T0 + 5000);
    expect(c.daySec()).toBe(14 * 3600 + 45 * 60 + 5);
  });
  it('defaults to Date.now', () => {
    const before = Date.now();
    const t = createClock().now().getTime();
    expect(t).toBeGreaterThanOrEqual(before);
    expect(t).toBeLessThanOrEqual(Date.now());
  });

  describe('goTo', () => {
    it('jumps to a time of day today and then runs on in real time', () => {
      const w = wallAt(T0);
      const c = createClock(w.wall);
      c.goTo(9 * 3600);
      expect(c.isLive()).toBe(false);
      expect(c.daySec()).toBe(9 * 3600);
      w.advance(30_000);
      expect(c.daySec()).toBe(9 * 3600 + 30);
      expect(c.speed()).toBe(1);
    });
    it('keeps a replay speed it already has', () => {
      const w = wallAt(T0);
      const c = createClock(w.wall);
      c.setSpeed(60);
      c.goTo(10 * 3600);
      w.advance(1000);
      expect(c.daySec()).toBe(10 * 3600 + 60);
    });
    it('clamps the time of day and ignores nonsense', () => {
      const c = createClock(wallAt(T0).wall);
      c.goTo(-50);
      expect(c.daySec()).toBe(0);
      c.goTo(Number.NaN);
      expect(c.daySec()).toBe(0);
      c.goTo(1e9);
      expect(c.now().getTime()).toBe(jstMidnight(T0) + (2 * 86400 - 1) * 1000);
    });
    it('counts the time of day on the JST day, not the UTC day', () => {
      const w = wallAt(Date.parse('2026-11-25T14:00:00Z')); // 23:00 JST on the 25th
      const c = createClock(w.wall);
      c.goTo(1 * 3600); // 01:00 JST on the 25th
      expect(c.now().toISOString()).toBe('2026-11-24T16:00:00.000Z');
    });
  });

  describe('setSpeed', () => {
    it('starts a replay from the current time', () => {
      const w = wallAt(T0);
      const c = createClock(w.wall);
      c.setSpeed(60);
      expect(c.isLive()).toBe(false);
      expect(c.speed()).toBe(60);
      expect(c.now().getTime()).toBe(T0);
      w.advance(10_000);
      expect(c.now().getTime()).toBe(T0 + 600_000);
    });
    it('changes speed without a jump in time', () => {
      const w = wallAt(T0);
      const c = createClock(w.wall);
      c.setSpeed(60);
      w.advance(10_000);
      const before = c.now().getTime();
      c.setSpeed(10);
      expect(c.now().getTime()).toBe(before);
      w.advance(10_000);
      expect(c.now().getTime()).toBe(before + 100_000);
    });
    it('pauses at 0', () => {
      const w = wallAt(T0);
      const c = createClock(w.wall);
      c.setSpeed(0);
      w.advance(60_000);
      expect(c.now().getTime()).toBe(T0);
    });
    it('clamps to the allowed range and ignores nonsense', () => {
      const c = createClock(wallAt(T0).wall);
      c.setSpeed(1e9);
      expect(c.speed()).toBe(MAX_SPEED);
      c.setSpeed(-5);
      expect(c.speed()).toBe(0);
      c.setSpeed(Number.NaN);
      expect(c.speed()).toBe(1);
    });
  });

  describe('live', () => {
    it('goes back to real time', () => {
      const w = wallAt(T0);
      const c = createClock(w.wall);
      c.setSpeed(600);
      w.advance(10_000);
      c.live();
      expect(c.isLive()).toBe(true);
      expect(c.speed()).toBe(1);
      expect(c.now().getTime()).toBe(T0 + 10_000);
    });
  });
});
