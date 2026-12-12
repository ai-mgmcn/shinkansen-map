import { cumulative } from '../src/network/geo';
import type { NetLine, Train } from '../src/types';

/** A straight west-to-east line at lat 35 with stations A (start), B (middle), C (end). */
export function fixtureLine(): NetLine {
  const path: [number, number][] = [[139, 35], [139.5, 35], [140, 35]];
  const cum = cumulative(path);
  return {
    id: 'L',
    name: 'テスト新幹線',
    nameEn: 'Test',
    color: '#ff0000',
    livery: { upper: '#ffffff', lower: '#eeeeee', stripe: '#0000ff' },
    path,
    length: cum[2]!,
    stations: [
      { name: 'A', lng: 139, lat: 35, dist: 0 },
      { name: 'B', lng: 139.5, lat: 35, dist: cum[1]! },
      { name: 'C', lng: 140, lat: 35, dist: cum[2]! },
    ],
  };
}

/** A -> B -> C: leaves A at 1000, B 1500 (dwell to 1560), C at 2000. */
export function fixtureTrain(over: Partial<Train> = {}): Train {
  return {
    id: 'L-down-0016',
    line: 'L',
    dir: 'down',
    name: 'テスト新幹線 C行き',
    stops: [
      { station: 'A', arr: 1000, dep: 1000 },
      { station: 'B', arr: 1500, dep: 1560 },
      { station: 'C', arr: 2000, dep: 2000 },
    ],
    ...over,
  };
}

/** C -> B -> A, travelling in the direction of decreasing distance. */
export function fixtureUpTrain(): Train {
  return {
    id: 'L-up-0016',
    line: 'L',
    dir: 'up',
    name: 'テスト新幹線 A行き',
    stops: [
      { station: 'C', arr: 1000, dep: 1000 },
      { station: 'B', arr: 1500, dep: 1560 },
      { station: 'A', arr: 2000, dep: 2000 },
    ],
  };
}
