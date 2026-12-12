// Thin runner: public/data/network.json -> public/data/timetable.json (ILLUSTRATIVE timetable).
import { readFile, writeFile } from 'node:fs/promises';
import { LINES } from '../src/network/lines';
import { generateTimetable } from '../src/network/timetable';
import type { Network } from '../src/types';

const net: Network = JSON.parse(await readFile('public/data/network.json', 'utf8'));
const tt = generateTimetable(net.lines, LINES);
await writeFile('public/data/timetable.json', JSON.stringify(tt));
console.log(`wrote ${tt.trains.length} illustrative trains`);
