// One-off OpenStreetMap download into data-raw/ (gitignored): the parts of each Shinkansen line that run in a tunnel or on a
// bridge / viaduct. build-network.ts turns them into distance ranges along each line.
// Data © OpenStreetMap contributors, ODbL. One request, with an identifying User-Agent.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const UA = 'shinkansen-map-build/0.1 (one-off geometry fetch)';
const ENDPOINT = 'https://overpass-api.de/api/interpreter';

// The relation ids are listed in src/network/lines.ts; read them without importing TypeScript.
const src = await readFile('src/network/lines.ts', 'utf8');
const ids = [...new Set([...src.matchAll(/relationId:\s*(\d+)/g)].map((m) => m[1]))];
if (ids.length === 0) throw new Error('no relation ids found in src/network/lines.ts');

const q = `[out:json][timeout:240];
rel(id:${ids.join(',')})->.r;
(
  way(r.r)["tunnel"~"^(yes|building_passage|culvert)$"];
  way(r.r)["bridge"]["bridge"!="no"];
);
out tags geom;`;

for (let attempt = 1; ; attempt++) {
  const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'User-Agent': UA }, body: new URLSearchParams({ data: q }) });
  if (res.ok) {
    const json = await res.json();
    await mkdir('data-raw', { recursive: true });
    await writeFile('data-raw/structures.json', JSON.stringify(json));
    console.log(`structures: ${json.elements.length} ways (tunnel or bridge) on ${ids.length} relations`);
    break;
  }
  if (attempt >= 3 || ![429, 502, 503, 504].includes(res.status)) throw new Error(`Overpass HTTP ${res.status}`);
  const waitSec = 30 * attempt;
  console.warn(`Overpass HTTP ${res.status}; retrying in ${waitSec}s (attempt ${attempt}/3)`);
  await new Promise((r) => setTimeout(r, waitSec * 1000));
}
