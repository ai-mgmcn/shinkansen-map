import { describe, expect, it } from 'vitest';
import { dataBaseUrl, jstDate, loadBestTimetable, timetableUrls } from '../src/timetable-source';
import type { FetchLike } from '../src/data';

const NOW = new Date('2026-11-25T15:30:00Z'); // 00:30 JST on the 26th
const good = (date: string) => ({ source: 's', updatedAt: 'x', illustrative: false, date, trains: [] });
const files = (m: Record<string, unknown>): FetchLike => async (url) => (url in m ? { ok: true, status: 200, json: async () => m[url] } : { ok: false, status: 404, json: async () => ({}) });

describe('timetable files', () => {
  it('the day is the Japanese one', () => {
    expect(jstDate(NOW)).toBe('2026-11-26');
    expect(timetableUrls('./data/')).toEqual(['./data/timetable.json', './data/pre-timetable.json']);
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
    await expect(loadBestTimetable('./data/', NOW, f)).rejects.toThrow(/no usable timetable.*offline/);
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
  it('the timetable files are looked for there', () => {
    expect(timetableUrls('https://d.example/')).toEqual(['https://d.example/timetable.json', 'https://d.example/pre-timetable.json']);
  });
});
