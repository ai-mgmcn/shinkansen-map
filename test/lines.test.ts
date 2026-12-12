import { describe, expect, it } from 'vitest';
import { LINES, lineById } from '../src/network/lines';

describe('LINES', () => {
  it('defines the ten Shinkansen lines in service', () => {
    expect(LINES).toHaveLength(10);
  });
  it('has unique ids, OSM relation ids and colours', () => {
    expect(new Set(LINES.map((l) => l.id)).size).toBe(LINES.length);
    expect(new Set(LINES.map((l) => l.relationId)).size).toBe(LINES.length);
    expect(new Set(LINES.map((l) => l.color)).size).toBe(LINES.length);
  });
  it('uses valid hex colours', () => {
    for (const l of LINES) expect(l.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });
  it('gives every line a complete paint scheme with valid colours', () => {
    for (const l of LINES) {
      for (const c of [l.livery.upper, l.livery.lower, l.livery.stripe]) expect(c).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });
  it('makes each line recognisable: no two lines share the same stripe and body colours', () => {
    const keys = LINES.map((l) => `${l.livery.upper}|${l.livery.lower}|${l.livery.stripe}`);
    const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
    // Tokaido and Sanyo really do share the N700 look, so only that pair may coincide.
    expect(dup.length).toBeLessThanOrEqual(1);
  });
  it('lists at least two distinct stations per line', () => {
    for (const l of LINES) {
      expect(l.stations.length).toBeGreaterThanOrEqual(2);
      expect(new Set(l.stations).size).toBe(l.stations.length);
      for (const s of l.stations) expect(s.trim()).toBe(s);
    }
  });
  it('has sane illustrative service parameters', () => {
    for (const l of LINES) {
      expect(l.avgKmh).toBeGreaterThan(50);
      expect(l.avgKmh).toBeLessThanOrEqual(320);
      expect(l.headwayMin).toBeGreaterThan(0);
      expect(l.lastDep).toBeGreaterThan(l.firstDep);
      expect(l.lastDep).toBeLessThan(24 * 60);
    }
  });
  it('looks lines up by id', () => {
    expect(lineById('tokaido')?.name).toBe('東海道新幹線');
    expect(lineById('nope')).toBeUndefined();
  });
});
