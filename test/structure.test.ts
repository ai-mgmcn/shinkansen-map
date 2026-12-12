import { describe, expect, it } from 'vitest';
import { placeAt, placeFeatures, stretchesOf } from '../src/structure';

const path: [number, number][] = [[139, 35], [139.05, 35], [139.1, 35]]; // about 9 km east
const base = { path };

describe('placeAt', () => {
  const line = { tunnels: [[1000, 2000]] as [number, number][], viaducts: [[1500, 3000], [5000, 5500]] as [number, number][] };
  it('is ground where nothing is marked, a tunnel or a viaduct inside a range, and a tunnel wins over a viaduct', () => {
    expect(placeAt(line, 500)).toBe('ground');
    expect(placeAt(line, 1200)).toBe('tunnel');
    expect(placeAt(line, 1700)).toBe('tunnel');
    expect(placeAt(line, 2500)).toBe('viaduct');
    expect(placeAt(line, 5200)).toBe('viaduct');
    expect(placeAt(line, 4000)).toBe('ground');
  });
  it('is ground when the line has no marks at all', () => {
    expect(placeAt({}, 100)).toBe('ground');
  });
});

describe('stretchesOf', () => {
  it('is the whole line as ground when nothing is marked', () => {
    const s = stretchesOf(base);
    expect(s).toHaveLength(1);
    expect(s[0]!.place).toBe('ground');
    expect(s[0]!.coords[0]).toEqual([139, 35]);
    expect(s[0]!.coords.at(-1)![0]).toBeCloseTo(139.1, 5);
  });
  it('cuts the line into stretches in order, each joined to the next', () => {
    const s = stretchesOf({ ...base, tunnels: [[2000, 4000]], viaducts: [[6000, 7000]] });
    expect(s.map((x) => x.place)).toEqual(['ground', 'tunnel', 'ground', 'viaduct', 'ground']);
    for (let i = 1; i < s.length; i++) expect(s[i]!.coords[0]).toEqual(s[i - 1]!.coords.at(-1));
  });
  it('merges neighbours of the same kind (a tunnel and a viaduct inside it are one tunnel)', () => {
    const s = stretchesOf({ ...base, tunnels: [[2000, 6000]], viaducts: [[3000, 4000]] });
    expect(s.map((x) => x.place)).toEqual(['ground', 'tunnel', 'ground']);
  });
  it('ignores marks at or past the ends', () => {
    expect(stretchesOf({ ...base, tunnels: [[-50, 0]] }).map((x) => x.place)).toEqual(['ground']);
  });
});

describe('placeFeatures', () => {
  it('is one LineString per stretch with its kind and the given properties', () => {
    const f = placeFeatures({ ...base, tunnels: [[2000, 4000]] }, { id: 'x', color: '#fff' });
    expect(f.map((x) => x.properties)).toEqual([
      { id: 'x', color: '#fff', place: 'ground' },
      { id: 'x', color: '#fff', place: 'tunnel' },
      { id: 'x', color: '#fff', place: 'ground' },
    ]);
    expect(f.every((x) => x.geometry.type === 'LineString')).toBe(true);
  });
});
