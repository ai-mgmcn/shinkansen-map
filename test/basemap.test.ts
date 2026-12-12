import { describe, expect, it } from 'vitest';
import { BASEMAPS, basemapOf, nextBasemap, parseBasemap } from '../src/basemap';

describe('basemap', () => {
  it('has dark, light and the 3D city map, each with its own address', () => {
    expect(BASEMAPS.map((b) => b.id)).toEqual(['dark', 'light', 'city']);
    expect(new Set(BASEMAPS.map((b) => b.url)).size).toBe(3);
    expect(BASEMAPS.every((b) => b.url.startsWith('https://') && b.icon.length > 0)).toBe(true);
    expect(BASEMAPS.map((b) => b.light)).toEqual([false, true, true]);
  });
  it('parseBasemap: a saved choice, otherwise dark', () => {
    expect(parseBasemap('light')).toBe('light');
    expect(parseBasemap('city')).toBe('city');
    for (const v of [null, undefined, '', 'neon', 'DARK']) expect(parseBasemap(v)).toBe('dark');
  });
  it('nextBasemap cycles dark > light > city > dark', () => {
    expect(nextBasemap('dark')).toBe('light');
    expect(nextBasemap('light')).toBe('city');
    expect(nextBasemap('city')).toBe('dark');
  });
  it('basemapOf finds the entry (and falls back to dark for an unknown id)', () => {
    expect(basemapOf('city').url).toContain('liberty');
    expect(basemapOf('nope' as never).id).toBe('dark');
  });
});
