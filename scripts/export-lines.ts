// Writes the station order of every line, for a reports backend (it would check that a reported section is real).
//   npx tsx scripts/export-lines.ts > lines.json
import { readFile } from 'node:fs/promises';
import type { Network } from '../src/types.ts';

const network = JSON.parse(await readFile('public/data/network.json', 'utf8')) as Network;
console.log(JSON.stringify(Object.fromEntries(network.lines.map((l) => [l.id, l.stations.map((s) => s.name)])), null, 1));
