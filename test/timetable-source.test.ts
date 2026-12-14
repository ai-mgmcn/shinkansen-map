import { describe, expect, it } from 'vitest';
import { dataBaseUrl, jstDate, loadBestPair, pairUrls } from '../src/timetable-source';
import type { FetchLike } from '../src/data';

const NOW = new Date('2026-11-25T15:30:00Z'); // 00:30 JST on the 26th
const good = (date: string) => ({ source: 's', updatedAt: 'x', illustrative: false, date, trains: [] });
const net = (version?: string, stations = ['A', 'B']) => ({
  source: 'osm', generatedAt: '2026-01-01T00:00:00Z', ...(version ? { version } : {}),
  lines: [{ id: 'L', name: 'N', nameEn: 'N', color: '#fff', length: 10, livery: { upper: '#fff', lower: '#fff', stripe: '#00f' }, path: [[0, 0], [1, 1]], stations: stations.map((name, i) => ({ name, lng: i, lat: i, dist: i * 10 })) }],
});
/** Both networks are there unless a test says otherwise: these tests are about which timetable is taken. */
const NETS = { './data/network.json': net(), './data/pre-network.json': net() };
const files = (m: Record<string, unknown>, nets: Record<string, unknown> = NETS): FetchLike => {
  const all = { ...nets, ...m };
  return async (url) => (url in all ? { ok: true, status: 200, json: async () => all[url] } : { ok: false, status: 404, json: async () => ({}) });
};
const loadBestTimetable = loadBestPair;

describe('timetable files', () => {
  it('the day is the Japanese one', () => {
    expect(jstDate(NOW)).toBe('2026-11-26');
    expect(pairUrls('./data/')).toEqual([{ timetable: './data/timetable.json', network: './data/network.json' }, { timetable: './data/pre-timetable.json', network: './data/pre-network.json' }]);
  });
  it("uses the one that is for today, by the date inside, whichever name it has", async () => {
    const a = await loadBestTimetable('./data/', NOW, files({ './data/timetable.json': good('2026-11-27'), './data/pre-timetable.json': good('2026-11-26') }));
    expect(a.timetable.date).toBe('2026-11-26');
    expect(a.url).toBe('./data/pre-timetable.json');
    const b = await loadBestTimetable('./data/', NOW, files({ './data/timetable.json': good('2026-11-26'), './data/pre-timetable.json': good('2026-11-25') }));
    expect(b.url).toBe('./data/timetable.json');
    expect(b.skipped).toEqual([]);
  });
  it('with neither for today, takes the nearest day, an older one before a newer one', async () => {
    const stale = await loadBestTimetable('./data/', NOW, files({ './data/timetable.json': good('2026-11-24'), './data/pre-timetable.json': good('2026-11-23') }));
    expect(stale.timetable.date).toBe('2026-11-24');
    const tie = await loadBestTimetable('./data/', NOW, files({ './data/timetable.json': good('2026-11-27'), './data/pre-timetable.json': good('2026-11-25') }));
    expect(tie.timetable.date).toBe('2026-11-25'); // one day old beats one day ahead
    const future = await loadBestTimetable('./data/', NOW, files({ './data/timetable.json': good('2026-11-27') }));
    expect(future.timetable.date).toBe('2026-11-27'); // the only one there is (a first publish made at night)
  });
  it('on a tie, timetable.json comes before pre-timetable.json', async () => {
    const r = await loadBestTimetable('./data/', NOW, files({ './data/timetable.json': good('2026-11-25'), './data/pre-timetable.json': good('2026-11-25') }));
    expect(r.url).toBe('./data/timetable.json');
  });
  it('works with one file missing (a first publish has no pre), and says why', async () => {
    const r = await loadBestTimetable('./data/', NOW, files({ './data/timetable.json': good('2026-11-26') }));
    expect(r.url).toBe('./data/timetable.json');
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0]).toMatchObject({ url: './data/pre-timetable.json' });
    expect(r.skipped[0]!.reason).toMatch(/404/);
  });
  it('falls back to the other when one is broken or from a newer format', async () => {
    const broken = await loadBestTimetable('./data/', NOW, files({ './data/timetable.json': { nope: 1 }, './data/pre-timetable.json': good('2026-11-25') }));
    expect(broken.timetable.date).toBe('2026-11-25');
    const newer = await loadBestTimetable('./data/', NOW, files({ './data/timetable.json': { ...good('2026-11-26'), schemaVersion: 99 }, './data/pre-timetable.json': good('2026-11-25') }));
    expect(newer.skipped[0]!.reason).toMatch(/schemaVersion/);
    expect(newer.timetable.date).toBe('2026-11-25');
  });
  it('a file with no usable date ranks last', async () => {
    const r = await loadBestTimetable('./data/', NOW, files({ './data/timetable.json': { ...good('x'), date: undefined }, './data/pre-timetable.json': good('2026-11-20') }));
    expect(r.timetable.date).toBe('2026-11-20');
  });
  it('a thrown non-Error is reported too, and with nothing usable it fails with the reasons', async () => {
    const f: FetchLike = async () => { throw 'offline'; };
    await expect(loadBestTimetable('./data/', NOW, f)).rejects.toThrow(/no usable timetable with its network.*offline/);
  });
});

describe('where the data is read from', () => {
  it('is the data folder next to the page by default', () => {
    expect(dataBaseUrl(undefined, '/')).toBe('/data/');
    expect(dataBaseUrl('', './')).toBe('./data/');
    expect(dataBaseUrl('   ', '/')).toBe('/data/');
  });
  it('is the separate data site when one is set, always ending with a slash', () => {
    expect(dataBaseUrl('https://data.example.pages.dev', '/')).toBe('https://data.example.pages.dev/');
    expect(dataBaseUrl(' https://data.example.pages.dev/ ', '/')).toBe('https://data.example.pages.dev/');
  });
  it('the timetables and their networks are looked for there', () => {
    expect(pairUrls('https://d.example/').flatMap((p) => [p.timetable, p.network])).toEqual(['https://d.example/timetable.json', 'https://d.example/network.json', 'https://d.example/pre-timetable.json', 'https://d.example/pre-network.json']);
  });
});

describe('each timetable with its own network', () => {
  const at = (date: string, networkVersion?: string, stops = ['A', 'B']) => ({ ...good(date), ...(networkVersion ? { networkVersion } : {}), trains: [{ id: `t${date}`, line: 'L', dir: 'down', name: 'T', stops: stops.map((station, i) => ({ station, arr: i * 60, dep: i * 60 })) }] });
  it('takes the network of the same pair', async () => {
    const r = await loadBestPair('./data/', NOW, files({ './data/timetable.json': at('2026-11-26', 'v2'), './data/pre-timetable.json': at('2026-11-25', 'v1') }, { './data/network.json': net('v2'), './data/pre-network.json': net('v1') }));
    expect([r.url, r.networkUrl, r.network.version]).toEqual(['./data/timetable.json', './data/network.json', 'v2']);
    const pre = await loadBestPair('./data/', NOW, files({ './data/timetable.json': at('2026-11-27', 'v2'), './data/pre-timetable.json': at('2026-11-26', 'v1') }, { './data/network.json': net('v2'), './data/pre-network.json': net('v1') }));
    expect([pre.url, pre.networkUrl, pre.network.version]).toEqual(['./data/pre-timetable.json', './data/pre-network.json', 'v1']);
  });
  it('never shows a timetable with a network it was not made with: that pair is skipped, the other one used', async () => {
    const r = await loadBestPair('./data/', NOW, files({ './data/timetable.json': at('2026-11-26', 'v3'), './data/pre-timetable.json': at('2026-11-25', 'v1') }, { './data/network.json': net('v2'), './data/pre-network.json': net('v1') }));
    expect(r.url).toBe('./data/pre-timetable.json');
    expect(r.skipped.filter((s) => s.url === './data/timetable.json').map((s) => s.reason)).toEqual(['does not go with ./data/network.json: made with network v3, not v2', 'does not go with ./data/pre-network.json: made with network v3, not v1']);
  });
  it('uses the other network when its own is missing and it fits that one (a site from before networks were published)', async () => {
    const r = await loadBestPair('./data/', NOW, files({ './data/timetable.json': at('2026-11-27', 'v2'), './data/pre-timetable.json': at('2026-11-26') }, { './data/network.json': net('v2') }));
    expect([r.url, r.networkUrl]).toEqual(['./data/pre-timetable.json', './data/network.json']);
    expect(r.skipped.map((s) => s.url)).toContain('./data/pre-network.json');
  });
  it('a timetable with a stop its network lacks is not shown with it', async () => {
    const r = await loadBestPair('./data/', NOW, files({ './data/timetable.json': at('2026-11-26', undefined, ['A', 'X']), './data/pre-timetable.json': at('2026-11-25') }));
    expect(r.url).toBe('./data/pre-timetable.json');
    expect(r.skipped[0]!.reason).toBe('does not go with ./data/network.json: t2026-11-26: X is not a station of L');
  });
  it('fails, with the reasons, when no timetable has a network it goes with', async () => {
    await expect(loadBestPair('./data/', NOW, files({ './data/timetable.json': at('2026-11-26') }, {}))).rejects.toThrow(/no usable timetable with its network.*network\.json: Failed to load/);
    await expect(loadBestPair('./data/', NOW, files({ './data/timetable.json': at('2026-11-26', 'v9') }))).rejects.toThrow('made with network v9');
  });
  it('a broken network is skipped like a broken timetable', async () => {
    const r = await loadBestPair('./data/', NOW, files({ './data/timetable.json': at('2026-11-26'), './data/pre-timetable.json': at('2026-11-25') }, { './data/network.json': { lines: 'no' }, './data/pre-network.json': net() }));
    expect(r.timetable.date).toBe('2026-11-26'); // today's timetable, with the other network, which it fits
    expect(r.networkUrl).toBe('./data/pre-network.json');
    expect(r.skipped[0]).toMatchObject({ url: './data/network.json' });
  });
});
