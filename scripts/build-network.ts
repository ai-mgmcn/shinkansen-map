// Thin runner: data-raw/*.json (from fetch-osm.mjs) -> public/data/network.json. Logic lives in src/network.
import { readFile, writeFile } from 'node:fs/promises';
import { buildLine, type OsmRelation, type OsmStationNode } from '../src/network/build';
import { LINES } from '../src/network/lines';
import { structureRanges, type OsmStructureWay } from '../src/network/structures';
import type { Network } from '../src/types';

const rels: { elements: (OsmRelation & { id: number })[] } = JSON.parse(await readFile('data-raw/relations.json', 'utf8'));
const stations: { elements: OsmStationNode[] } = JSON.parse(await readFile('data-raw/stations.json', 'utf8'));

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
  const rel = rels.elements.find((r) => r.id === def.relationId);
  if (!rel) throw new Error(`relation ${def.relationId} (${def.id}) missing from data-raw/relations.json`);
  const { line, warnings: w } = buildLine(def, rel, stations.elements);
  const st = structureRanges(line.path, structureWays);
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
