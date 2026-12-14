import { describe, expect, it } from 'vitest';
import { findStation, lineAtStation, linesAtStation, mainLines, stationBoard, stationPoints } from '../src/board';
import type { NetLine, Train } from '../src/types';
import { fixtureLine, fixtureTrain } from './fixtures';

// L: A - B - C. M: C - D (another line that meets L at C).
const L = fixtureLine();
const M: NetLine = { ...fixtureLine(), id: 'M', color: '#00ff00', stations: [{ name: 'C', lng: 140, lat: 35, dist: 0 }, { name: 'D', lng: 140.5, lat: 35, dist: 45000 }] };
const lines = [L, M];
const at = (id: string, stops: [string, number][], over: Partial<Train> = {}) => fixtureTrain({ id, stops: stops.map(([station, t]) => ({ station, arr: t, dep: t })), ...over });

describe('stationBoard', () => {
  const tt = {
    trains: [
      at('late', [['A', 3000], ['C', 4000]]),
      at('early', [['A', 1000], ['C', 2000]]),
      at('gone', [['A', 500], ['C', 900]]),
      at('ends-here', [['C', 100], ['A', 1500]], { dir: 'up' }),
      at('through', [['B', 1200], ['C', 1800], ['D', 2400]], { line: 'L+M', lines: ['L', 'M'] }),
    ],
  };
  it('lists the next trains to leave, on any line, soonest first; not the ones gone or ending there', () => {
    expect(stationBoard(tt, lines, 'A', 600).map((r) => r.train.id)).toEqual(['early', 'late']);
    expect(stationBoard(tt, lines, 'C', 0).map((r) => r.train.id)).toEqual(['ends-here', 'through']);
  });
  it('gives each row the time there, the terminus and the line it is on at that station', () => {
    const [r] = stationBoard(tt, lines, 'C', 1700);
    expect(r).toMatchObject({ dep: 1800, dest: 'D' });
    expect(r!.line.id).toBe('M'); // the through train leaves C towards D, on M
  });
  it('stops at the limit', () => {
    expect(stationBoard(tt, lines, 'A', 0, 1).map((r) => r.train.id)).toEqual(['gone']);
  });
  it('leaves out a train whose lines do not have the station (a timetable that does not match the network)', () => {
    expect(stationBoard({ trains: [at('x', [['A', 10], ['C', 20]], { line: 'nope' })] }, lines, 'A', 0)).toEqual([]);
  });
  it('is empty for a station nobody leaves from', () => {
    expect(stationBoard(tt, lines, 'D', 0)).toEqual([]);
  });
});

describe('lineAtStation', () => {
  const stops = (...names: string[]) => names.map((station, i) => ({ station, arr: i * 600, dep: i * 600 }));
  it('is the line of the train that has the station', () => {
    const t = { line: 'L+M', lines: ['L', 'M'], stops: stops('A', 'C', 'D') };
    expect(lineAtStation(t, 'A', lines)?.id).toBe('L');
    expect(lineAtStation(t, 'D', lines)?.id).toBe('M');
    expect(lineAtStation({ line: 'L', stops: stops('A') }, 'D', lines)).toBeUndefined();
  });
  it('where two lines meet, is the line the train leaves on (the one with its next stop)', () => {
    expect(lineAtStation({ line: 'L+M', lines: ['L', 'M'], stops: stops('A', 'C', 'D') }, 'C', lines)?.id).toBe('M');
    expect(lineAtStation({ line: 'L+M', lines: ['L', 'M'], stops: stops('D', 'C', 'A') }, 'C', lines)?.id).toBe('L');
    // it ends there, or the station is not one of its stops: the first line that has it
    expect(lineAtStation({ line: 'L+M', lines: ['M', 'L'], stops: stops('A', 'C') }, 'C', lines)?.id).toBe('M');
    expect(lineAtStation({ line: 'L+M', lines: ['L', 'M'], stops: stops('D', 'A') }, 'C', lines)?.id).toBe('L');
  });
});

describe('a spur (branchOf)', () => {
  // S: D - E, a spur of M from D
  const S: NetLine = { ...fixtureLine(), id: 'S', branchOf: 'M', stations: [{ name: 'D', lng: 140.5, lat: 35, dist: 0 }, { name: 'E', lng: 140.5, lat: 35.01, dist: 1200 }] };
  const all = [L, M, S];
  it('is not a line of its own at a station its main line serves, but is where only it goes', () => {
    expect(linesAtStation(all, 'D').map((l) => l.id)).toEqual(['M']);
    expect(linesAtStation(all, 'E').map((l) => l.id)).toEqual(['S']);
  });
  it('is not offered on its own (the panel offers the main lines)', () => {
    expect(mainLines(all).map((l) => l.id)).toEqual(['L', 'M']);
  });
  it('a train running on to the spur is on it where it leaves its main line', () => {
    expect(lineAtStation({ line: 'M+S', lines: ['M', 'S'], stops: [{ station: 'C', arr: 0, dep: 0 }, { station: 'D', arr: 60, dep: 90 }, { station: 'E', arr: 200, dep: 200 }] }, 'D', all)?.id).toBe('S');
  });
});

describe('linesAtStation and findStation', () => {
  it('lists every line that stops there, and finds where a station is', () => {
    expect(linesAtStation(lines, 'C').map((l) => l.id)).toEqual(['L', 'M']);
    expect(linesAtStation(lines, 'Z')).toEqual([]);
    expect(findStation(lines, 'D')).toMatchObject({ line: { id: 'M' }, station: { name: 'D', lng: 140.5 } });
    expect(findStation(lines, 'Z')).toBeUndefined();
  });
});

describe('stationPoints', () => {
  it('has one point per station, a shared station once, coloured by the first line that has it', () => {
    const p = stationPoints(lines);
    expect(p.features.map((f) => f.properties!.name)).toEqual(['A', 'B', 'C', 'D']);
    expect(p.features[2]!.properties).toEqual({ name: 'C', color: '#ff0000' });
    expect(p.features[3]!.geometry.coordinates).toEqual([140.5, 35]);
  });
});
