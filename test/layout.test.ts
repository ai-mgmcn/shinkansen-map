import { describe, expect, it } from 'vitest';
import { framed, samePad, viewPadding } from '../src/layout';

const desktop = { width: 1440, height: 900 };
describe('viewPadding', () => {
  it('on a desktop keeps the camera clear of the side panel and the top bar', () => {
    expect(viewPadding({ left: 16, top: 76, right: 356, bottom: 882 }, desktop, false)).toEqual({ top: 72, right: 0, bottom: 0, left: 356 });
  });
  it('follows the panel when it is folded to its small button', () => {
    expect(viewPadding({ left: 16, top: 76, right: 68, bottom: 128 }, desktop, false).left).toBe(68);
  });
  it('on a phone keeps it clear of the bottom sheet and the two top bars', () => {
    expect(viewPadding({ left: 0, top: 360, right: 390, bottom: 780 }, { width: 390, height: 780 }, true)).toEqual({ top: 110, right: 0, bottom: 420, left: 0 });
  });
  it('a taller sheet pushes the centre up, a lower one lets it down', () => {
    const at = (top: number) => viewPadding({ left: 0, top, right: 390, bottom: 780 }, { width: 390, height: 780 }, true).bottom;
    expect(at(300)).toBeGreaterThan(at(500));
  });
  it('never leaves less than a usable strip of map: a huge panel is capped', () => {
    expect(viewPadding({ left: 0, top: 0, right: 1400, bottom: 900 }, desktop, false).left).toBe(1300); // 1440 - 140
    expect(viewPadding({ left: 0, top: 20, right: 390, bottom: 780 }, { width: 390, height: 780 }, true).bottom).toBe(530); // 780 - 110 - 140
  });
  it('a panel that is off screen or has no size adds nothing', () => {
    expect(viewPadding({ left: 0, top: 900, right: 0, bottom: 900 }, { width: 390, height: 780 }, true).bottom).toBe(0);
    expect(viewPadding({ left: 0, top: 0, right: -50, bottom: 0 }, desktop, false).left).toBe(0);
  });
});

describe('samePad', () => {
  it('compares all four sides', () => {
    const p = { top: 1, right: 2, bottom: 3, left: 4 };
    expect(samePad(p, { ...p })).toBe(true);
    for (const k of ['top', 'right', 'bottom', 'left'] as const) expect(samePad(p, { ...p, [k]: 9 })).toBe(false);
  });
});

describe('framed', () => {
  it('adds the same air on every side to what the panel covers', () => {
    expect(framed({ top: 72, right: 0, bottom: 0, left: 380 })).toEqual({ top: 112, right: 40, bottom: 40, left: 420 });
    expect(framed({ top: 0, right: 0, bottom: 0, left: 0 }, 10)).toEqual({ top: 10, right: 10, bottom: 10, left: 10 });
  });
});
