// One-off OpenStreetMap download into data-raw/ (gitignored). Re-run only when you want fresh geometry.
// Data © OpenStreetMap contributors, ODbL. Be polite: two requests, with an identifying User-Agent.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const UA = 'shinkansen-map-build/0.1 (one-off geometry fetch)';
const ENDPOINT = 'https://overpass-api.de/api/interpreter';

async function overpass(query) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'User-Agent': UA }, body: new URLSearchParams({ data: query }) });
    if (res.ok) return res.json();
    // Back off on overload (429/502/503/504); give up after 3 attempts.
    if (attempt >= 3 || ![429, 502, 503, 504].includes(res.status)) throw new Error(`Overpass HTTP ${res.status}`);
    const waitSec = 30 * attempt;
    console.warn(`Overpass HTTP ${res.status}; retrying in ${waitSec}s (attempt ${attempt}/3)`);
    await new Promise((r) => setTimeout(r, waitSec * 1000));
  }
}

await mkdir('data-raw', { recursive: true });

// Station names are listed in src/network/lines.ts; read them without importing TypeScript.
const src = await readFile('src/network/lines.ts', 'utf8');
const names = new Set([...src.matchAll(/stations:\s*\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])));
const re = [...names].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

const q = `[out:json][timeout:180];
area["ISO3166-1"="JP"]->.a;
(
  node["railway"="station"]["name"~"^(${re})(駅)?$"](area.a);
  node["railway"="halt"]["name"~"^(${re})(駅)?$"](area.a);
);
out tags center;`;

const json = await overpass(q);
await writeFile('data-raw/stations.json', JSON.stringify(json));
console.log(`stations: ${json.elements.length} candidate nodes for ${names.size} names`);

// Spurs with no OSM relation (`wayIds` in src/network/lines.ts): their track ways, with their tags (tunnel, bridge) and geometry.
const wayIds = [...src.matchAll(/wayIds:\s*\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/\d+/g)].map((x) => x[0]));
if (wayIds.length > 0) {
  const ways = await overpass(`[out:json][timeout:60];\nway(id:${wayIds.join(',')});\nout tags geom;`);
  await writeFile('data-raw/ways.json', JSON.stringify(ways));
  console.log(`ways: ${ways.elements.length} of ${wayIds.length} spur ways`);
}
