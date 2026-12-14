// Thin runner: data-raw/*.json (from fetch-osm.mjs) -> public/data/network.json. Logic lives in src/network.
import { readFile, writeFile } from 'node:fs/promises';
import { buildLine, type OsmRelation, type OsmStationNode } from '../src/network/build';
import { LINES } from '../src/network/lines';
import { structureRanges, type OsmStructureWay } from '../src/network/structures';
import type { Network } from '../src/types';

const rels: { elements: (OsmRelation & { id: number })[] } = JSON.parse(await readFile('data-raw/relations.json', 'utf8'));
const stations: { elements: OsmStationNode[] } = JSON.parse(await readFile('data-raw/stations.json', 'utf8'));
// Spurs that OSM has no relation for are built from their track ways (fetch-osm.mjs saves them; they carry their own tunnel/bridge tags).
type OsmWay = OsmStructureWay & { id: number; geometry: { lat: number; lon: number }[] };
let spurWays: OsmWay[] = [];
try {
  spurWays = JSON.parse(await readFile('data-raw/ways.json', 'utf8')).elements;
} catch {
  if (LINES.some((d) => d.wayIds)) throw new Error('data-raw/ways.json is missing (run scripts/fetch-osm.mjs)');
}

// Tunnels and bridges (scripts/fetch-structures.mjs). Without that file the lines are simply drawn as ground.
let structureWays: (OsmStructureWay & { id: number })[] = [];
try {
  structureWays = JSON.parse(await readFile('data-raw/structures.json', 'utf8')).elements;
} catch {
  console.warn('WARN data-raw/structures.json is missing: no tunnels or viaducts (run scripts/fetch-structures.mjs)');
}

const lines: Network['lines'] = [];
let warnings = 0;
for (const def of LINES) {
  let rel: OsmRelation | undefined;
  if (def.wayIds) {
    const ways = def.wayIds.map((id) => spurWays.find((w) => w.id === id));
    if (ways.some((w) => !w)) throw new Error(`a way of ${def.id} is missing from data-raw/ways.json`);
    rel = { members: ways.map((w) => ({ type: 'way', geometry: w!.geometry })) };
  } else {
    rel = rels.elements.find((r) => r.id === def.relationId);
    if (!rel) throw new Error(`relation ${def.relationId} (${def.id}) missing from data-raw/relations.json`);
  }
  const { line, warnings: w } = buildLine(def, rel, stations.elements, def.wayIds ? { exactEnds: true } : {});
  const st = structureRanges(line.path, [...structureWays, ...spurWays]);
  if (st.tunnels.length) line.tunnels = st.tunnels;
  if (st.viaducts.length) line.viaducts = st.viaducts;
  lines.push(line);
  warnings += w.length;
  for (const m of w) console.warn('WARN', m);
  console.log(`${def.id.padEnd(13)} ${(line.length / 1000).toFixed(1).padStart(7)} km  ${String(line.stations.length).padStart(2)}/${def.stations.length} stations  ${line.path.length} pts`);
}

const network: Network = { source: 'OpenStreetMap contributors (ODbL)', generatedAt: new Date().toISOString(), lines };
await writeFile('public/data/network.json', JSON.stringify(network));
console.log(`wrote public/data/network.json with ${warnings} warning(s)`);
