import type { Livery, NetLine, NetStation } from '../types';
import { cumulative, haversine, simplify, type LngLat } from './geo';
import { chineseName, englishName } from './zh';
import { buildGraph, nearestNode, nodesWithin, shortestPathBetween } from './graph';

/** The subset of an Overpass `out geom` relation that we use. */
export interface OsmRelation {
  members: { type: string; geometry?: { lat: number; lon: number }[] }[];
}

export interface OsmStationNode {
  lat: number;
  lon: number;
  tags?: { name?: string; 'name:en'?: string; 'name:zh'?: string; 'name:zh-Hans'?: string };
}

export interface LineSpec {
  id: string;
  name: string;
  nameEn: string;
  nameZh?: string;
  color: string;
  livery: Livery;
  stations: string[];
  branchOf?: string;
}

export interface BuildOptions {
  maxSnapM?: number; // a station further than this from the track is rejected
  simplifyM?: number; // path simplification tolerance
  maxDetour?: number; // a leg longer than this multiple of its straight-line length is treated as a gap
  /** End exactly at the track vertex closest to the first and the last station, not at the first one reached near it. For a short
   *  single-track spur, whose end station would otherwise be placed up to a couple of hundred metres short of it. */
  exactEnds?: boolean;
}

export interface BuildResult {
  line: NetLine;
  warnings: string[];
}

export function waysOf(rel: OsmRelation): LngLat[][] {
  return rel.members
    .filter((m) => m.type === 'way' && m.geometry && m.geometry.length > 1)
    .map((m) => m.geometry!.map((p): LngLat => [p.lon, p.lat]));
}

/** Station nodes whose name is `name` or `name` + 駅. */
export function candidatesFor(name: string, nodes: OsmStationNode[]): OsmStationNode[] {
  return nodes.filter((n) => n.tags?.name === name || n.tags?.name === `${name}駅`);
}

/**
 * Builds one line: snaps each named station to the line's OSM track network and joins consecutive
 * stations with the shortest track path. Problems are returned as warnings instead of being hidden.
 */
export function buildLine(spec: LineSpec, rel: OsmRelation, nodes: OsmStationNode[], opts: BuildOptions = {}): BuildResult {
  const maxSnapM = opts.maxSnapM ?? 1500;
  const simplifyM = opts.simplifyM ?? 15;
  const maxDetour = opts.maxDetour ?? 1.8;
  const warnings: string[] = [];
  const g = buildGraph(waysOf(rel));

  // `near` = every track vertex around the station. A line is two parallel tracks that only join far
  // away, so each leg is routed from the vertex the previous leg ended on to *any* vertex near the
  // next station; that keeps the route on one track instead of detouring through a distant crossover.
  const snapped: { name: string; anchor: number; near: number[]; tags: OsmStationNode['tags'] }[] = [];
  for (const name of spec.stations) {
    const cands = candidatesFor(name, nodes);
    if (cands.length === 0) {
      warnings.push(`${spec.id}: station "${name}" not found in OSM`);
      continue;
    }
    let best: { node: number; distM: number; at: LngLat; tags: OsmStationNode['tags'] } | null = null;
    for (const c of cands) {
      const at: LngLat = [c.lon, c.lat];
      const near = nearestNode(g, at);
      if (near && (!best || near.distM < best.distM)) best = { ...near, at, tags: c.tags };
    }
    if (!best || best.distM > maxSnapM) {
      warnings.push(`${spec.id}: station "${name}" is ${best ? Math.round(best.distM) : '?'} m from the track (limit ${maxSnapM} m)`);
      continue;
    }
    snapped.push({ name, anchor: best.node, near: nodesWithin(g, best.at, best.distM + 200), tags: best.tags });
  }
  if (snapped.length < 2) throw new Error(`${spec.id}: fewer than 2 usable stations`);

  const path: LngLat[] = [];
  const stationIdx: number[] = [0];
  let cur = -1; // vertex the route currently ends on
  for (let i = 1; i < snapped.length; i++) {
    const a = snapped[i - 1]!;
    const b = snapped[i]!;
    const last = i === snapped.length - 1;
    const found = shortestPathBetween(g, i === 1 ? (opts.exactEnds ? [a.anchor] : a.near) : [cur], last && opts.exactEnds ? [b.anchor] : b.near);
    let seg: LngLat[] | null = found ? found.map((n) => g.coords[n]!) : null;
    let problem = found ? '' : 'no track path';
    if (seg) {
      // A path far longer than the straight line means a gap in the OSM track forced a detour.
      const straight = haversine(seg[0]!, seg[seg.length - 1]!);
      if (cumulative(seg).pop()! > straight * maxDetour + 3000) {
        problem = 'track gap forces a long detour';
        seg = null;
      }
    }
    if (seg) cur = found![found!.length - 1]!;
    else {
      warnings.push(`${spec.id}: ${problem} between "${a.name}" and "${b.name}" (drawn as a straight line)`);
      seg = [g.coords[i === 1 ? a.anchor : cur]!, g.coords[b.anchor]!];
      cur = b.anchor;
    }
    const simple = simplify(seg, simplifyM);
    if (i === 1) path.push(simple[0]!);
    for (let k = 1; k < simple.length; k++) path.push(simple[k]!);
    stationIdx.push(path.length - 1);
  }

  const cum = cumulative(path);
  const stations: NetStation[] = snapped.map((s, i) => {
    const p = path[stationIdx[i]!]!;
    const t = s.tags;
    return {
      name: s.name,
      nameEn: englishName(s.name, t?.['name:en']),
      nameZh: chineseName(s.name, t?.['name:zh-Hans'] ?? t?.['name:zh']),
      lng: p[0],
      lat: p[1],
      dist: cum[stationIdx[i]!]!,
    };
  });

  return {
    line: { id: spec.id, name: spec.name, nameEn: spec.nameEn, ...(spec.nameZh ? { nameZh: spec.nameZh } : {}), color: spec.color, livery: spec.livery, ...(spec.branchOf ? { branchOf: spec.branchOf } : {}), path, length: cum[cum.length - 1]!, stations },
    warnings,
  };
}
