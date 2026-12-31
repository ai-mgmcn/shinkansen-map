import { describe, expect, it } from 'vitest';
import { departuresAt, nearestStations, normalise, searchTrains } from '../src/search';
import type { NetLine, Train } from '../src/types';
import { fixtureLine } from './fixtures';

const line: NetLine = {
  ...fixtureLine(),
  stations: [
    { name: '東京', nameEn: 'Tokyo', nameZh: '东京', lng: 139.77, lat: 35.68, dist: 0 },
    { name: '名古屋', nameEn: 'Nagoya', nameZh: '名古屋', lng: 136.88, lat: 35.17, dist: 366000 },
    { name: '新大阪', nameEn: 'Shin-Osaka', nameZh: '新大阪', lng: 135.5, lat: 34.73, dist: 552000 },
  ],
};
const lineOf = (id: string) => (id === 'L' ? line : undefined);
const train = (kind: string, no: string, dep: number, over: Partial<Train> = {}): Train => ({
  id: `${kind}${no}`, line: 'L', dir: 'down', name: 'x', kind, no,
  stops: [{ station: '東京', arr: dep, dep }, { station: '名古屋', arr: dep + 5000, dep: dep + 5060 }, { station: '新大阪', arr: dep + 8000, dep: dep + 8000 }],
  ...over,
});
const all = [train('nozomi', '1', 21600), train('nozomi', '101', 36000), train('hikari', '501', 39600), train('kodama', '701', 43200)];
const ids = (q: string, now = 40000) => searchTrains(all, lineOf, q, now).map((h) => h.train.id);

describe('normalise', () => {
  it('lower-cases, narrows full-width characters and drops spaces and 号', () => {
    expect(normalise(' Nozomi １０１ ')).toBe('nozomi101');
    expect(normalise('のぞみ101号')).toBe('のぞみ101');
  });
});

describe('searchTrains', () => {
  it('finds an exact service in any language', () => {
    for (const q of ['のぞみ101', 'nozomi101', 'Nozomi 101', '希望101号', 'のぞみ１０１号']) expect(ids(q)[0], q).toBe('nozomi101');
  });
  it('finds every train of a service by name, in any language', () => {
    for (const q of ['のぞみ', 'nozomi', '希望']) expect(ids(q).sort(), q).toEqual(['nozomi1', 'nozomi101']);
  });
  it('matches the start of a name', () => {
    expect(ids('noz').sort()).toEqual(['nozomi1', 'nozomi101']);
    expect(ids('の').sort()).toEqual(['nozomi1', 'nozomi101']);
  });
  it('finds a train by number alone: the exact number first, then numbers that start with it', () => {
    expect(ids('101')).toEqual(['nozomi101']);
    expect(ids('1').slice(0, 1)).toEqual(['nozomi1']);
    expect(ids('1')).toContain('nozomi101');
  });
  it('finds trains by the station they start or end at, in any language', () => {
    expect(ids('新大阪').length).toBe(4);
    expect(ids('tokyo').length).toBe(4);
    expect(ids('东京').length).toBe(4);
    expect(ids('nagoya')).toEqual([]); // a stop in the middle is not an end
  });
  it('finds nothing for an empty or unknown query', () => {
    expect(ids('')).toEqual([]);
    expect(ids('   ')).toEqual([]);
    expect(ids('zzz')).toEqual([]);
    expect(ids('hikari999')).toEqual([]);
    expect(ids('nozomi999')).toEqual([]);
  });
  it('does not match a one-letter fragment from the middle of a name', () => {
    expect(ids('m')).toEqual([]);
    expect(ids('ozomi').sort()).toEqual(['nozomi1', 'nozomi101']);
  });
  it('puts exact matches first, then trains running now, then upcoming, then finished', () => {
    const h = searchTrains(all, lineOf, 'のぞみ', 30000);
    expect(h.map((x) => x.state)).toEqual(['upcoming', 'finished']); // yet to leave comes before already finished
    expect(searchTrains(all, lineOf, 'のぞみ', 22000).map((x) => x.train.id)).toEqual(['nozomi1', 'nozomi101']);
    expect(searchTrains(all, lineOf, 'のぞみ', 22000)[0]!.state).toBe('running');
  });
  it('reports where each train starts and ends and when', () => {
    const h = searchTrains(all, lineOf, 'のぞみ101', 0)[0]!;
    expect(h).toMatchObject({ origin: '東京', dest: '新大阪', depSec: 36000, endSec: 44000, state: 'upcoming' });
  });
  it('limits the number of results', () => {
    expect(searchTrains(all, lineOf, '新大阪', 0, 2)).toHaveLength(2);
    expect(searchTrains(all, lineOf, '新大阪', 0, 0)).toEqual([]);
    expect(searchTrains(all, lineOf, '新大阪', 0, -1)).toEqual([]);
  });
  it('skips trains with no stops, and works when a line is unknown', () => {
    const odd = [train('nozomi', '5', 1000, { stops: [] }), train('nozomi', '7', 1000, { line: 'gone' })];
    expect(searchTrains(odd, lineOf, 'のぞみ', 0).map((h) => h.train.no)).toEqual(['7']);
    expect(searchTrains(odd, lineOf, '東京', 0)).toHaveLength(1); // the Japanese name is known even without the line
    expect(searchTrains(odd, lineOf, 'tokyo', 0)).toEqual([]); // its English name is not
  });
  it('copes with a train without a service type', () => {
    const plain = [{ ...train('x', '1', 1000), kind: undefined, no: undefined }];
    expect(searchTrains(plain, lineOf, 'のぞみ', 0)).toEqual([]);
    expect(searchTrains(plain, lineOf, '東京', 0)).toHaveLength(1);
  });
  it('knows a service type that has no display name', () => {
    const odd = [train('mystery', '9', 1000)];
    expect(searchTrains(odd, lineOf, 'mystery9', 0)).toHaveLength(1);
  });
  it('is stable: equal trains come out in time order', () => {
    const h = searchTrains([train('nozomi', '3', 5000), train('nozomi', '5', 4000)], lineOf, 'nozomi', 0);
    expect(h.map((x) => x.train.no)).toEqual(['5', '3']);
  });
  it('breaks a full tie by id', () => {
    const a = train('nozomi', '3', 5000, { id: 'b' });
    const b = train('nozomi', '5', 5000, { id: 'a' });
    expect(searchTrains([a, b], lineOf, 'nozomi', 0).map((x) => x.train.id)).toEqual(['a', 'b']);
  });
  it('marks a past-midnight train as running after 00:00', () => {
    const late = train('nozomi', '99', 85200); // 23:40 -> ~01:53
    expect(searchTrains([late], lineOf, 'nozomi99', 600)[0]!.state).toBe('running');
  });
});

describe('nearestStations', () => {
  const lines = [line, { ...line, id: 'M', stations: [{ name: '名古屋', lng: 136.88, lat: 35.17, dist: 0 }, { name: '岐阜', lng: 136.76, lat: 35.42, dist: 30000 }] }];
  it('lists the closest stations first, once per name', () => {
    const near = nearestStations(lines, 136.9, 35.18, 3);
    expect(near.map((n) => n.station.name)).toEqual(['名古屋', '岐阜', '新大阪']);
    expect(near[0]!.distM).toBeLessThan(3000);
  });
  it('limits the count', () => {
    expect(nearestStations(lines, 139.7, 35.7, 1).map((n) => n.station.name)).toEqual(['東京']);
    expect(nearestStations(lines, 139.7, 35.7, 0)).toEqual([]);
    expect(nearestStations(lines, 139.7, 35.7, -2)).toEqual([]);
    expect(nearestStations([], 139.7, 35.7)).toEqual([]);
  });
  it('gives the line the station belongs to', () => {
    expect(nearestStations(lines, 139.77, 35.68, 1)[0]!.line.id).toBe('L');
  });
  it('defaults to three', () => {
    expect(nearestStations(lines, 139.7, 35.7)).toHaveLength(3);
  });
});

describe('departuresAt', () => {
  const tt = { trains: all };
  it('lists the next departures, soonest first', () => {
    expect(departuresAt(tt, '東京', 30000).map((d) => d.train.id)).toEqual(['nozomi101', 'hikari501', 'kodama701']);
  });
  it('includes a train leaving right now but not one that has left', () => {
    expect(departuresAt(tt, '東京', 36000)[0]!.train.id).toBe('nozomi101');
    expect(departuresAt(tt, '東京', 36001)[0]!.train.id).toBe('hikari501');
  });
  it('leaves out trains that end at the station and stations a train does not call at', () => {
    expect(departuresAt(tt, '新大阪', 0)).toEqual([]);
    expect(departuresAt(tt, '品川', 0)).toEqual([]);
  });
  it('uses the departure time of that station', () => {
    expect(departuresAt(tt, '名古屋', 0)[0]).toMatchObject({ dep: 21600 + 5060, dest: '新大阪' });
  });
  it('limits the count and breaks ties by id', () => {
    expect(departuresAt(tt, '東京', 0, 2)).toHaveLength(2);
    expect(departuresAt(tt, '東京', 0, 0)).toEqual([]);
    const twin = { trains: [train('a', '1', 100, { id: 'z' }), train('b', '2', 100, { id: 'y' })] };
    expect(departuresAt(twin, '東京', 0).map((d) => d.train.id)).toEqual(['y', 'z']);
  });
  it('defaults to eight', () => {
    const many = { trains: Array.from({ length: 12 }, (_, i) => train('k', String(i), 1000 + i, { id: `k${i}` })) };
    expect(departuresAt(many, '東京', 0)).toHaveLength(8);
  });
  it('handles past-midnight departures consistently', () => {
    const late = train('nozomi', '99', 82000); // leaves Tokyo 22:46, Nagoya 87060 (00:11)
    const morning = train('nozomi', '1', 16540); // leaves Tokyo 04:35, Nagoya 21600 (06:00)
    const deps = departuresAt({ trains: [morning, late] }, '名古屋', 300);
    expect(deps.map((d) => d.train.id)).toEqual(['nozomi99', 'nozomi1']);
    expect(deps[0]!.dep).toBe(660);
    expect(departuresAt({ trains: [late] }, '東京', 300)).toEqual([]);
  });
});

import { WALKABLE_M, nearGuide, walkMinutes } from '../src/search';

describe('walking and the guide to the nearest station', () => {
  it('walkMinutes: 80 m a minute, at least one, nothing when too far', () => {
    expect(walkMinutes(0)).toBe(1);
    expect(walkMinutes(40)).toBe(1);
    expect(walkMinutes(800)).toBe(10);
    expect(walkMinutes(WALKABLE_M)).toBe(38);
    expect(walkMinutes(WALKABLE_M + 1)).toBeNull();
  });
  it('nearGuide: a line from the user to the station, and bounds that contain both', () => {
    const g = nearGuide({ lng: 136.9, lat: 35.1 }, { lng: 136.88, lat: 35.17 });
    expect(g.line.geometry.coordinates).toEqual([[136.9, 35.1], [136.88, 35.17]]);
    expect(g.bounds).toEqual([[136.88, 35.1], [136.9, 35.17]]);
  });
});

import { searchStations } from '../src/search';

describe('searchStations', () => {
  const mk = (id: string, names: [string, string?, string?][]) => ({ id, name: id, color: '#000', stations: names.map(([name, nameEn, nameZh], i) => ({ name, nameEn, nameZh, lng: i, lat: i, dist: i })) }) as never as import('../src/types').NetLine;
  const lines = [mk('a', [['東京', 'Tokyo', '东京'], ['名古屋', 'Nagoya', '名古屋'], ['新大阪', 'Shin-Osaka', '新大阪']]), mk('b', [['新大阪', 'Shin-Osaka', '新大阪'], ['博多', 'Hakata', '博多']])];
  const names = (q: string, n?: number) => searchStations(lines, q, n).map((h) => h.station.name);
  it('matches a name in Japanese, English or Chinese', () => {
    expect(names('名古')).toEqual(['名古屋']);
    expect(names('nagoya')).toEqual(['名古屋']);
    expect(names('东京')).toEqual(['東京']);
    expect(names('Ｔｏｋｙｏ')).toEqual(['東京']); // full-width letters
  });
  it('lists a station once, on the first line that has it', () => {
    const hits = searchStations(lines, '大阪');
    expect(hits).toHaveLength(1);
    expect(hits[0]!.line.id).toBe('a');
  });
  it('puts names that start with the query first, and honours the limit', () => {
    // 'o' is at position 1 in tokyo, 3 in nagoya, 5 in shin-osaka: the earliest match comes first
    expect(names('o')).toEqual(['東京', '名古屋', '新大阪']);
    expect(names('o', 1)).toHaveLength(1);
    expect(names('o', 0)).toEqual([]);
  });
  it('nothing for an empty query or no match', () => {
    expect(names('')).toEqual([]);
    expect(names('   ')).toEqual([]);
    expect(names('zzz')).toEqual([]);
  });
});
