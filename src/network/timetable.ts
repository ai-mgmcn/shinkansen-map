import type { Direction, NetLine, Stop, Timetable, Train } from '../types';
import type { LineDef } from './lines';

export const ILLUSTRATIVE_SOURCE =
  'ILLUSTRATIVE timetable generated from track length and a typical speed. Not a real timetable.';

const DWELL_SEC = 60;

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}${String(min % 60).padStart(2, '0')}`;

/** One run of `line` in `dir`, leaving the first station at `startSec`. */
export function buildTrain(line: NetLine, def: Pick<LineDef, 'avgKmh'>, dir: Direction, startSec: number): Train {
  const order = dir === 'down' ? line.stations : [...line.stations].reverse();
  const speed = def.avgKmh / 3.6; // m/s
  const stops: Stop[] = [];
  let t = startSec;
  order.forEach((st, i) => {
    if (i === 0) stops.push({ station: st.name, arr: t, dep: t });
    else {
      t += Math.round(Math.abs(st.dist - order[i - 1]!.dist) / speed);
      const dwell = i === order.length - 1 ? 0 : DWELL_SEC;
      stops.push({ station: st.name, arr: t, dep: t + dwell });
      t += dwell;
    }
  });
  const dest = order[order.length - 1]!.name;
  const startMin = Math.round(startSec / 60);
  return { id: `${line.id}-${dir}-${hhmm(startMin)}`, line: line.id, dir, name: `${line.name} ${dest}行き`, stops };
}

/** Illustrative timetable for every line: evenly spaced departures in both directions. */
export function generateTimetable(
  lines: NetLine[],
  defs: Pick<LineDef, 'id' | 'avgKmh' | 'headwayMin' | 'firstDep' | 'lastDep'>[],
  now: Date = new Date(),
): Timetable {
  const trains: Train[] = [];
  for (const line of lines) {
    const def = defs.find((d) => d.id === line.id);
    if (!def || line.stations.length < 2) continue;
    // Up trains are offset by half a headway so the two directions do not leave in lock-step.
    const offsets: [Direction, number][] = [['down', 0], ['up', Math.floor(def.headwayMin / 2)]];
    for (const [dir, offset] of offsets) {
      for (let m = def.firstDep + offset; m <= def.lastDep; m += def.headwayMin) {
        trains.push(buildTrain(line, def, dir, m * 60));
      }
    }
  }
  return { source: ILLUSTRATIVE_SOURCE, updatedAt: now.toISOString(), illustrative: true, trains };
}
