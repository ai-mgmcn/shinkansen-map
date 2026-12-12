import { describe, expect, it } from 'vitest';
import { kindOf, projectOnPath, structureRanges, type OsmStructureWay } from '../src/network/structures';
import { cumulative, haversine, type LngLat } from '../src/network/geo';

// A straight line going east at lat 35, one vertex every 0.01 degrees (about 910 m).
const path: LngLat[] = Array.from({ length: 11 }, (_, i) => [139 + i * 0.01, 35]);
const cum = cumulative(path);
const lng = (d: number) => 139 + d / (haversine([139, 35], [139.01, 35]) / 0.01); // longitude at about d metres
const way = (tags: Record<string, string>, d0: number, d1: number, latOff = 0): OsmStructureWay => ({
  tags,
  geometry: [d0, (d0 + d1) / 2, d1].map((d) => ({ lat: 35 + latOff, lon: lng(d) })),
});

describe('kindOf', () => {
  it('tunnel=yes is a tunnel; any bridge value but "no" is a viaduct; the rest are neither', () => {
    expect(kindOf({ tunnel: 'yes' })).toBe('tunnel');
    expect(kindOf({ bridge: 'yes' })).toBe('viaduct');
    expect(kindOf({ bridge: 'viaduct' })).toBe('viaduct');
    expect(kindOf({ bridge: 'no' })).toBeNull();
    expect(kindOf({ tunnel: 'culvert' })).toBeNull();
    expect(kindOf({ tunnel: 'building_passage' })).toBeNull();
    expect(kindOf({ railway: 'rail' })).toBeNull();
    expect(kindOf(undefined)).toBeNull();
  });
});

describe('projectOnPath', () => {
  it('says how far along the path a point is and how far off', () => {
    const r = projectOnPath(path, cum, [lng(2000), 35.0001]);
    expect(r.dist).toBeGreaterThan(1990);
    expect(r.dist).toBeLessThan(2010);
    expect(r.off).toBeGreaterThan(9);
    expect(r.off).toBeLessThan(13);
  });
  it('clamps to the ends of the path, and copes with a path of repeated points', () => {
    expect(projectOnPath(path, cum, [138.9, 35]).dist).toBe(0);
    expect(projectOnPath(path, cum, [140.5, 35]).dist).toBeCloseTo(cum.at(-1)!, 3);
    const dup: LngLat[] = [[139, 35], [139, 35], [139.01, 35]];
    expect(projectOnPath(dup, cumulative(dup), [139.005, 35]).dist).toBeGreaterThan(400);
  });
});

describe('structureRanges', () => {
  it('turns tunnel and bridge ways on the path into distance ranges', () => {
    const r = structureRanges(path, [way({ tunnel: 'yes' }, 1000, 3000), way({ bridge: 'yes' }, 5000, 5600)]);
    expect(r.tunnels).toHaveLength(1);
    expect(r.tunnels[0]![0]).toBeGreaterThan(990);
    expect(r.tunnels[0]![1]).toBeLessThan(3010);
    expect(r.viaducts).toHaveLength(1);
    expect(r.viaducts[0]![1] - r.viaducts[0]![0]).toBeGreaterThan(590);
  });
  it('joins ways that meet (a tunnel is cut at every portal and hatch), and keeps a real gap', () => {
    const r = structureRanges(path, [way({ tunnel: 'yes' }, 1000, 2000), way({ tunnel: 'yes' }, 2020, 3000), way({ tunnel: 'yes' }, 5000, 6000)]);
    expect(r.tunnels).toHaveLength(2);
  });
  it('a viaduct is cut more often than a tunnel, so a short break between two spans does not split it', () => {
    const spans = [way({ bridge: 'yes' }, 1000, 2000), way({ bridge: 'yes' }, 2200, 3000)]; // 200 m between
    expect(structureRanges(path, spans).viaducts).toHaveLength(1);
    expect(structureRanges(path, [way({ tunnel: 'yes' }, 1000, 2000), way({ tunnel: 'yes' }, 2200, 3000)]).tunnels).toHaveLength(2);
    expect(structureRanges(path, spans, { viaductGapM: 50 }).viaducts).toHaveLength(2);
  });
  it('ignores ways that are not on the path (another line, a road bridge), and ways too short to matter', () => {
    const r = structureRanges(path, [way({ bridge: 'yes' }, 1000, 3000, 0.01), way({ bridge: 'yes' }, 4000, 4030), way({ tunnel: 'culvert' }, 1000, 3000), way({ railway: 'rail' }, 1000, 3000)]);
    expect(r).toEqual({ tunnels: [], viaducts: [] });
  });
  it('ignores ways without a usable shape', () => {
    const r = structureRanges(path, [{ tags: { tunnel: 'yes' } }, { tags: { tunnel: 'yes' }, geometry: [{ lat: 35, lon: 139.02 }] }, { tags: { tunnel: 'yes' }, geometry: [{ lat: 36, lon: 139.02 }, { lat: 36, lon: 139.03 }] }]);
    expect(r).toEqual({ tunnels: [], viaducts: [] });
  });
  it('the options can be changed', () => {
    const ways = [way({ tunnel: 'yes' }, 1000, 2000), way({ tunnel: 'yes' }, 2500, 3500)];
    expect(structureRanges(path, ways, { mergeGapM: 1000 }).tunnels).toHaveLength(1);
    expect(structureRanges(path, ways, { minLenM: 5000 }).tunnels).toHaveLength(0);
    expect(structureRanges(path, [way({ tunnel: 'yes' }, 1000, 2000, 0.0004)], { maxOffM: 100 }).tunnels).toHaveLength(1);
  });
});
