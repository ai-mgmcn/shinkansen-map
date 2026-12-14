import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright-core';
import type { Timetable } from '../src/types';

const PORT = 5199;
const REPORT_URL = 'http://report.test';
const URL_ = `http://localhost:${PORT}/`;
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// 2026-11-25 14:45:00 JST. Fixed so the tests do not depend on the time of day.
const NOW = new Date('2026-11-25T05:45:00Z');
const LATER = new Date('2026-11-25T06:00:00Z'); // 15 minutes later

// The tests run on the repository's sample data (public/data/: a fixed illustrative timetable and a network; not the real
// data, which changes), plus one through train (e2e/fixtures/through.json, made once from a converted timetable: Hakata ->
// Tokyo on Sanyo + Tokaido).
export const THROUGH_ID = 'sanyo~+tokaido~-down-nozomi2-0720';
function fixtureTimetable(): string {
  const base = JSON.parse(readFileSync('public/data/timetable.json', 'utf8')) as Timetable;
  const through = JSON.parse(readFileSync('e2e/fixtures/through.json', 'utf8')) as Pick<Timetable, 'trains' | 'routes'>;
  return JSON.stringify({ ...base, trains: [...base.trains, ...through.trains], routes: through.routes });
}
const FIXTURE_TT = fixtureTimetable();

let server: ChildProcess;
let browser: Browser;

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(URL_)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('dev server did not start');
}

beforeAll(async () => {
  server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--bypass-lock'], { stdio: 'ignore', env: { ...process.env, VITE_REPORT_URL: REPORT_URL } });
  await waitForServer();
  browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
});

// A test that fails stops before its page.close(): a page left open keeps drawing trains and slows every test after it.
const pages = new Set<Page>();
afterEach(async () => {
  for (const p of pages) if (!p.isClosed()) await p.close();
  pages.clear();
});

afterAll(async () => {
  await browser?.close();
  server?.kill();
});

type StatusBody = { source: string; updatedAt: string; lines: Record<string, unknown>[] };

interface OpenOptions { reducedMotion?: boolean; viewport?: { width: number; height: number }; timetable?: string; pre?: string; delays?: unknown; reportStatus?: number }
type Reports = { body: any; device: string | undefined }[];

async function open(path = '', at: Date | null = NOW, status?: StatusBody, locale = 'ja-JP', opts: OpenOptions = {}): Promise<Page> {
  const page = await browser.newPage({ viewport: opts.viewport ?? { width: 1440, height: 900 }, locale, ...(opts.reducedMotion ? { reducedMotion: 'reduce' as const } : {}) });
  pages.add(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as Page & { errors: string[] }).errors = errors;
  // A blank style keeps everything real (projection, markers, our layers) without rendering vector tiles,
  // which software WebGL makes extremely slow and which would need the network.
  await page.route(/tiles\.openfreemap\.org\/styles\//, (r) =>
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': r.request().url().includes('positron') ? '#f2f2f2' : r.request().url().includes('liberty') ? '#e8e0d0' : '#080b12' } }] }) }),
  );
  // Serve a controlled status file so these tests do not depend on what is committed in public/data.
  await page.route('**/data/timetable.json', (r) => r.fulfill({ contentType: 'application/json', body: opts.timetable ?? FIXTURE_TT }));
  await page.route('**/delays.json', (r) => (opts.delays ? r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(opts.delays) }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: 'no' })));
  // Never the real files: these tests bring their own timetable. No pre-timetable.json = the page uses timetable.json alone.
  await page.route('**/data/pre-timetable.json', (r) => (opts.pre !== undefined ? r.fulfill({ contentType: 'application/json', body: opts.pre }) : r.fulfill({ status: 404, body: 'no' })));
  // The network is the sample's (public/data/network.json, served as it is); there is no fallback network, like on a first publish.
  await page.route('**/data/pre-network.json', (r) => r.fulfill({ status: 404, body: 'no' }));
  const reports: Reports = [];
  (page as Page & { reports: Reports }).reports = reports;
  await page.route(`${REPORT_URL}/report`, async (r) => {
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'X-Device, Content-Type' } });
    reports.push({ body: JSON.parse(req.postData() ?? 'null'), device: req.headers()['x-device'] });
    return r.fulfill({ status: opts.reportStatus ?? 204, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.route('**/data/status.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(status ?? { source: 'test', updatedAt: '2026-11-25T05:40:00Z', lines: [] }) }));
  if (at) await page.clock.setFixedTime(at); // null = use the real, moving clock
  await page.goto(URL_ + path);
  // 'attached', not visible: with a #trip hash the home view (and its line filter) is deliberately hidden.
  await page.waitForSelector('#filter .chip', { state: 'attached' });
  return page;
}

/** Search for a station and open its departure board, as a visitor would. */
async function openBoard(page: Page, station: string) {
  await page.fill('#search', station);
  await page.click(`#search-results [data-hit-station="${station}"]`);
  await page.waitForSelector('#board-body .board-h');
}

/** Tap the map where a station is (zoomed in on it, so it is the only thing under the finger). */
async function tapStation(page: Page, station: string, zoom = 11) {
  const at = await page.evaluate(async ([n, z]) => {
    const app = (window as any).__app;
    const ll = app.stationLngLat(n);
    app.map.jumpTo({ center: [ll.lng, ll.lat], zoom: z });
    await new Promise((r) => app.map.once('idle', r));
    const box = document.getElementById('map')!.getBoundingClientRect();
    const pt = app.map.project([ll.lng, ll.lat]);
    return { x: box.left + pt.x, y: box.top + pt.y };
  }, [station, zoom] as const);
  await page.mouse.click(at.x, at.y);
}

const errorsOf = (p: Page) => (p as Page & { errors: string[] }).errors;

/** Pixel position of an element's centre relative to the map container. */
async function centreOffsets(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const app = (window as any).__app;
    const box = document.getElementById('map')!.getBoundingClientRect();
    const stations: { name: string; lng: number; lat: number }[] = app.stationLngLats();
    const els = [...document.querySelectorAll(sel)] as HTMLElement[];
    return stations.map((s, i) => {
      const r = els[i]!.getBoundingClientRect();
      const p = app.map.project([s.lng, s.lat]);
      return { name: s.name, dx: r.left + r.width / 2 - box.left - p.x, dy: r.top + r.height / 2 - box.top - p.y };
    });
  }, selector);
}

async function setZoom(page: Page, zoom: number) {
  await page.evaluate(async (z) => {
    const map = (window as any).__app.map;
    map.jumpTo({ zoom: z });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, zoom);
}

describe('first screen, station board, train', () => {
  it('loads without script errors and shows the UI before the map finishes loading', async () => {
    const page = await open();
    expect(await page.locator('#filter .chip').count()).toBe(11); // "all" and the 10 lines
    // Generous: the first test also pays for the dev server compiling the app.
    await expect.poll(() => page.locator('#clock').textContent(), { timeout: 8000 }).toBe('14:45:00');
    expect(errorsOf(page)).toEqual([]);
    await page.close();
  });

  it('shows the demo warning because the timetable is illustrative', async () => {
    const page = await open();
    expect(await page.locator('#notes .demo').textContent()).toContain('デモ用の仮ダイヤ');
    await page.close();
  });

  it('walks search -> station board -> train and shows the trip card', async () => {
    const page = await open();
    await openBoard(page, '仙台');
    expect(await page.locator('#home').isHidden()).toBe(true);
    expect(await page.locator('#board-body .board-h').textContent()).toBe('仙台駅を出る列車');
    expect(await page.locator('#board-body .dep').count()).toBeGreaterThan(3);

    await page.click('#board-body .dep >> nth=0');
    await page.waitForSelector('#trip-card .trip');
    expect(await page.locator('#board').isHidden()).toBe(true);
    expect(page.url()).toContain('#trip=tohoku-');
    expect(errorsOf(page)).toEqual([]);
    await page.close();
  });

  it('a station board lists every line there, soonest first, and offers more', async () => {
    const page = await open();
    await openBoard(page, '東京'); // Tokaido and Tohoku both start here
    expect(await page.locator('#board-body .line-tag').count()).toBe(2);
    const times = await page.locator('#board-body .dep b').allTextContents();
    const mins = times.map((t) => Number(t.split(':')[0]) * 60 + Number(t.split(':')[1]));
    expect(mins).toEqual([...mins].sort((a, b) => a - b));
    expect(mins[0]).toBeGreaterThanOrEqual(14 * 60 + 45);
    const lines = new Set(await page.locator('#board-body .dep small').allTextContents());
    expect(lines.size).toBe(2);
    expect(times).toHaveLength(12);
    await page.click('#board-body [data-more]');
    expect(await page.locator('#board-body .dep').count()).toBe(24);
    await page.close();
  });

  it('back from a train goes to the board it came from, and back again goes home', async () => {
    const page = await open();
    await openBoard(page, '東京');
    await page.click('#board-body .dep >> nth=0');
    await page.waitForSelector('#trip-card .trip');
    await page.click('#back');
    expect(await page.locator('#board').isVisible()).toBe(true);
    expect(page.url()).not.toContain('#trip=');
    await page.click('#board-back');
    expect(await page.locator('#home').isVisible()).toBe(true);
    expect(await page.locator('#search').inputValue()).toBe('');
    await page.close();
  });

  it('back from a train opened by its address goes home', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.waitForSelector('#trip-card .trip');
    await page.click('#back');
    expect(await page.locator('#home').isVisible()).toBe(true);
    expect(await page.locator('#trip').isHidden()).toBe(true);
    expect(page.url()).not.toContain('#trip=');
    await page.close();
  });

  it('tapping a station on the map opens its board', async () => {
    const page = await open();
    await tapStation(page, '郡山');
    await page.waitForSelector('#board-body .board-h');
    expect(await page.locator('#board-body .board-h').textContent()).toBe('郡山駅を出る列車');
    await page.close();
  });
});

describe('real-time behaviour', () => {
  const progressOf = async (p: Page) => Number((await p.locator('#trip-card .kv b').first().textContent())!.replace('%', ''));

  it('a reload later in the day shows the same train further along, not restarted', async () => {
    const early = await open('#trip=tokaido-down-1430', NOW);
    await early.waitForSelector('#trip-card .trip');
    const p1 = await progressOf(early);
    await early.close();

    const later = await open('#trip=tokaido-down-1430', LATER);
    await later.waitForSelector('#trip-card .trip');
    const p2 = await progressOf(later);
    await later.close();

    expect(p1).toBeGreaterThan(0);
    expect(p2).toBeGreaterThan(p1);
  });

  it('shows the card immediately after selecting a trip (not after the next tick)', async () => {
    const page = await open();
    await openBoard(page, '東京');
    await page.click('#board-body .dep >> nth=0');
    await page.waitForSelector('#trip-card .trip', { timeout: 500 });
    await page.close();
  });
});

const SUSPENDED = (extra: Record<string, unknown> = {}): StatusBody => ({
  source: 'test',
  updatedAt: '2026-11-25T05:40:00Z',
  lines: [{ line: 'tokaido', kind: 'suspended', cause: 'heavy rain (test)', ...extra }],
});

describe('disruption display', () => {
  it('shows the (demo) suspension for the selected line', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW, SUSPENDED());
    await page.waitForSelector('#disruption .alert');
    expect(await page.locator('#disruption').textContent()).toContain('運転見合わせ');
    await page.close();
  });

  it('labels the stopping point as an estimate while the line is suspended', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW, SUSPENDED({ since: '2026-11-25T05:30:00Z' }));
    await expect.poll(() => page.locator('.me-label').textContent()).toContain('停止位置');
    await page.close();
  });

  it('does not show a disruption for a line that has none', async () => {
    const page = await open('#trip=sanyo-down-1420');
    await page.waitForSelector('#trip-card .trip');
    expect(await page.locator('#disruption .alert').count()).toBe(0);
    await page.close();
  });
});

describe('map markers stay pinned to the track', () => {
  it.each([5.5, 7.4, 7.6, 9, 11])('station dots sit on their coordinates at zoom %s', async (zoom) => {
    const page = await open('#trip=tokaido-down-1430');
    await page.waitForSelector('.st i');
    await setZoom(page, zoom);
    const offs = await centreOffsets(page, '.st i');
    expect(offs.length).toBeGreaterThan(10);
    for (const o of offs) {
      expect(Math.abs(o.dx), `${o.name} dx at zoom ${zoom}`).toBeLessThan(1.5);
      expect(Math.abs(o.dy), `${o.name} dy at zoom ${zoom}`).toBeLessThan(1.5);
    }
    await page.close();
  });

  it('does not move when the labels appear or disappear across the zoom threshold', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.waitForSelector('.st i');
    await setZoom(page, 7.4);
    const far = await centreOffsets(page, '.st i');
    await setZoom(page, 7.6);
    const near = await centreOffsets(page, '.st i');
    far.forEach((f, i) => {
      expect(Math.abs(f.dx - near[i]!.dx)).toBeLessThan(1);
      expect(Math.abs(f.dy - near[i]!.dy)).toBeLessThan(1);
    });
    await page.close();
  });

  it('hides station names when zoomed out and shows them when zoomed in', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.waitForSelector('.st span', { state: 'attached' });
    await setZoom(page, 6);
    expect(await page.locator('.st span >> nth=0').isVisible()).toBe(false);
    await setZoom(page, 9);
    expect(await page.locator('.st span >> nth=0').isVisible()).toBe(true);
    await page.close();
  });

  it('puts the you-are-here marker on the map point it is tracking', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.waitForSelector('.me');
    await setZoom(page, 9);
    const off = await page.evaluate(() => {
      const app = (window as any).__app;
      const box = document.getElementById('map')!.getBoundingClientRect();
      const ll = app.meLngLat();
      const r = (document.querySelector('.me') as HTMLElement).getBoundingClientRect();
      const p = app.map.project([ll.lng, ll.lat]);
      return { dx: r.left + r.width / 2 - box.left - p.x, dy: r.top + r.height / 2 - box.top - p.y };
    });
    expect(Math.abs(off.dx)).toBeLessThan(1.5);
    expect(Math.abs(off.dy)).toBeLessThan(1.5);
    await page.close();
  });
});

describe('a suspended line does not keep moving', () => {
  const since = { since: '2026-11-25T05:30:00Z' }; // 14:30 JST, 15 minutes before NOW
  const meAt = (p: Page) => p.evaluate(() => (window as any).__app.meLngLat());

  it('stays at the same place when the page is opened 15 minutes later', async () => {
    const a = await open('#trip=tokaido-down-1430', NOW, SUSPENDED(since));
    await a.waitForSelector('.me');
    const p1 = await meAt(a);
    await a.close();
    const b = await open('#trip=tokaido-down-1430', LATER, SUSPENDED(since));
    await b.waitForSelector('.me');
    const p2 = await meAt(b);
    await b.close();
    expect(p2).toEqual(p1);
  });

  it('still moves on a line that is not suspended (so the freeze above is what stops it)', async () => {
    const a = await open('#trip=tokaido-down-1430', NOW);
    await a.waitForSelector('.me');
    const p1 = await meAt(a);
    await a.close();
    const b = await open('#trip=tokaido-down-1430', LATER);
    await b.waitForSelector('.me');
    const p2 = await meAt(b);
    await b.close();
    expect(p2.lng).not.toBe(p1.lng);
  });

  it('stops pulsing and tells the user it is halted', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW, SUSPENDED(since));
    await page.waitForSelector('.me.halted');
    const anim = await page.evaluate(() => getComputedStyle(document.querySelector('.me')!, '::after').animationName);
    expect(anim).toBe('none');
    expect(await page.locator('#trip-card').textContent()).toContain('運転再開後に確定');
    expect(await page.locator('#trip-card').textContent()).not.toContain('到着まで');
    await page.close();
  });

  it('pulses normally when the line is running', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.waitForSelector('.me');
    expect(await page.locator('.me.halted').count()).toBe(0);
    const anim = await page.evaluate(() => getComputedStyle(document.querySelector('.me')!, '::after').animationName);
    expect(anim).toBe('ping');
    await page.close();
  });

  it('shows no marker and says the position is unknown when the start time is not given', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW, SUSPENDED());
    await page.waitForSelector('#trip-card .trip.suspended');
    expect(await page.locator('.me').isHidden()).toBe(true);
    expect(await page.locator('#trip-card').textContent()).toContain('不明');
    await page.close();
  });

  it('draws the route in the warning colour', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW, SUSPENDED(since));
    await page.waitForSelector('#trip-card .trip');
    const color = await page.evaluate(() => (window as any).__app.routeColor());
    expect(color).toBe('#fb7185');
    await page.close();
  });
});

describe('the 3D train', () => {
  const featuresOf = (p: Page) => p.evaluate(() => (window as any).__app.bodyFeatures()?.features ?? []);
  const open14 = async (path = '#trip=tokaido-down-1430', at: Date = NOW, status?: StatusBody) => {
    const page = await open(path, at, status);
    await page.waitForSelector('.me');
    await setZoom(page, 15);
    return page;
  };

  it('is not drawn when zoomed out: only the moving dot is shown (no snake)', async () => {
    const page = await open14();
    await expect.poll(async () => (await featuresOf(page)).length).toBeGreaterThan(0);
    for (const z of [5, 8, 11, 13.9]) {
      await setZoom(page, z);
      await expect.poll(async () => (await featuresOf(page)).length, { message: `zoom ${z}` }).toBe(0);
      expect(await page.evaluate(() => getComputedStyle(document.querySelector('.me')!, '::before').display), `dot at zoom ${z}`).not.toBe('none');
    }
    await page.close();
  });

  it('appears once zoomed in, as a 16-car train made of stacked bands, and replaces the dot', async () => {
    const page = await open14();
    await setZoom(page, 14);
    await expect.poll(async () => (await featuresOf(page)).length).toBe(16 * 5);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.me')!, '::before').display)).toBe('none');
    await page.close();
  });

  it('is painted in the line livery', async () => {
    const page = await open14();
    await expect.poll(async () => (await featuresOf(page)).length).toBeGreaterThan(0);
    const colors = new Set((await featuresOf(page)).map((f: any) => f.properties.color));
    expect(colors.has('#1E50A2')).toBe(true); // Tokaido blue belt
    await page.close();
    const tohoku = await open14('#trip=tohoku-down-1430');
    await expect.poll(async () => (await featuresOf(tohoku)).length).toBeGreaterThan(0);
    const t = new Set((await featuresOf(tohoku)).map((f: any) => f.properties.color));
    expect(t.has('#2E9B5A')).toBe(true); // Tohoku green upper body
    expect(t.has('#E0457B')).toBe(true); // pink belt
    expect(t.has('#1E50A2')).toBe(false);
    await tohoku.close();
  });

  it('is at true length, never stretched into a streak', async () => {
    const page = await open14();
    await expect.poll(async () => (await featuresOf(page)).length).toBeGreaterThan(0);
    for (const z of [14, 15, 17]) {
      await setZoom(page, z);
      await expect.poll(async () => (await featuresOf(page)).length).toBe(80);
      const lengthM = await page.evaluate(() => {
        const feats = (window as any).__app.bodyFeatures().features as { geometry: { coordinates: number[][][] } }[];
        const c = (i: number) => {
          const r = feats[i * 5]!.geometry.coordinates[0]!;
          return [r.reduce((s, p) => s + p[0]!, 0) / r.length, r.reduce((s, p) => s + p[1]!, 0) / r.length];
        };
        const [a, b] = [c(0), c(15)];
        const dx = (a[0]! - b[0]!) * 111320 * Math.cos((a[1]! * Math.PI) / 180);
        const dy = (a[1]! - b[1]!) * 111320;
        return Math.hypot(dx, dy) + 25;
      });
      expect(lengthM, `zoom ${z}`).toBeGreaterThan(350);
      expect(lengthM, `zoom ${z}`).toBeLessThan(450);
    }
    await page.close();
  });

  it('is wide enough to see when shown: at least ~7 px across', async () => {
    const page = await open14();
    for (const z of [14, 15, 16]) {
      await setZoom(page, z);
      await expect.poll(async () => (await featuresOf(page)).length).toBe(80);
      const px = await page.evaluate(() => {
        const app = (window as any).__app;
        const feats = app.bodyFeatures().features as { properties: { height: number }; geometry: { coordinates: number[][][] } }[];
        const across = Math.max(...feats.map((f) => f.properties.height)) / 3.6;
        const lat = feats[0]!.geometry.coordinates[0]![0]![1]!;
        return (3.4 * across) / ((156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** app.map.getZoom());
      });
      expect(px, `zoom ${z}`).toBeGreaterThanOrEqual(6.9);
    }
    await page.close();
  });

  it('is removed when going back, and the other trains are drawn again instead', async () => {
    const page = await open14();
    await expect.poll(async () => (await featuresOf(page)).length).toBe(80); // the chosen train only: 16 cars x 5 bands
    await page.click('#back');
    expect(await page.evaluate(() => (window as any).__app.routeColor())).toBeNull(); // its route is gone
    await expect.poll(async () => (await featuresOf(page)).length).toBeGreaterThan(80); // every train near the centre, as models
    await page.close();
  });

  it('flies to a zoom where the train is visible when a trip is selected', async () => {
    const page = await open();
    await openBoard(page, '東京');
    await page.click('#board-body .dep >> nth=0');
    await expect.poll(() => page.evaluate(() => (window as any).__app.map.getZoom()), { timeout: 8000 }).toBeGreaterThanOrEqual(14);
    await page.close();
  });
});

describe('you-are-here marker vs the 3D train', () => {
  it('shows the pulsing dot when zoomed out and hides it once the train model is visible', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.waitForSelector('.me');
    await setZoom(page, 9);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.me')!, '::before').display)).not.toBe('none');
    await setZoom(page, 14);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.me')!, '::before').display)).toBe('none');
    await page.close();
  });

  it('swaps the plain label for the info label when zoomed in, floating above the train', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.waitForSelector('.me-label');
    expect(await page.locator('.me-label').isVisible()).toBe(true); // zoomed out: the plain label
    await setZoom(page, 14.5);
    await page.waitForSelector('.train-tag .tag-card');
    expect(await page.locator('.me-label').isVisible()).toBe(false); // no duplicate
    const { dotTop, tagBottom } = await page.evaluate(() => {
      const me = document.querySelector('.me')!.getBoundingClientRect();
      const tag = document.querySelector('.train-tag')!.getBoundingClientRect();
      return { dotTop: me.top, tagBottom: tag.bottom };
    });
    expect(tagBottom).toBeLessThanOrEqual(dotTop + 1);
    await page.close();
  });
});

describe('layout', () => {
  const rects = (p: Page) =>
    p.evaluate(() => {
      const sel = ['.brand', '.top-actions', '.clock', '#panel', '.maplibregl-ctrl-bottom-right .maplibregl-ctrl-group', '.maplibregl-ctrl-attrib'];
      return sel.map((s) => {
        const e = document.querySelector(s);
        if (!e) return { s, missing: true } as const;
        const r = e.getBoundingClientRect();
        return { s, missing: false, l: r.left, t: r.top, r: r.right, b: r.bottom } as const;
      });
    });

  it('has no overlapping UI elements, at home or on a trip', async () => {
    for (const path of ['', '#trip=tokaido-down-1430']) {
      const page = await open(path);
      await page.waitForTimeout(500);
      const rs = (await rects(page)).filter((r) => !r.missing) as { s: string; l: number; t: number; r: number; b: number }[];
      expect(rs.length).toBeGreaterThanOrEqual(5);
      for (let i = 0; i < rs.length; i++) {
        for (let j = i + 1; j < rs.length; j++) {
          const a = rs[i]!;
          const b = rs[j]!;
          const overlap = a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
          expect(overlap, `${a.s} overlaps ${b.s} (${path || 'home'})`).toBe(false);
        }
      }
      await page.close();
    }
  });

  it('keeps the zoom controls out of the top-right corner (the clock lives there)', async () => {
    const page = await open();
    expect(await page.locator('.maplibregl-ctrl-top-right .maplibregl-ctrl-group').count()).toBe(0);
    await page.close();
  });
});

describe('all trains', () => {
  const fleet = (p: Page) => p.evaluate(() => (window as any).__app.fleet());
  const dots = (p: Page) => p.evaluate(() => (window as any).__app.fleetDotCount());
  const rendered = (p: Page) => p.evaluate(() => (window as any).__app.renderedDotCount());
  const showAll = async (p: Page) => {
    await expect.poll(() => fleet(p).then((f: any) => f?.count ?? 0)).toBeGreaterThan(0);
  };

  it('are all shown from the start, with a summary of how many run', async () => {
    const page = await open();
    await showAll(page);
    const f = await fleet(page);
    expect(f.count).toBeGreaterThan(20);
    expect(f.count).toBe(f.moving + f.halted);
    expect(await page.locator('#fleet-info').textContent()).toBe(`全国 ・ 走行中 ${f.moving}`);
    await page.close();
  });

  it('draws one dot per train and nothing for trains not in service', async () => {
    const page = await open();
    await showAll(page);
    const f = await fleet(page);
    await expect.poll(() => dots(page)).toBe(f.count);
    expect(new Set(f.ids).size).toBe(f.ids.length);
    await expect.poll(() => rendered(page), { timeout: 5000 }).toBeGreaterThan(0); // really drawn, not just handed to the map
    await page.close();
  });

  it('shows the same trains further along when opened later (not restarted)', async () => {
    const a = await open('', NOW);
    await showAll(a);
    const fa = await fleet(a);
    await a.close();
    const b = await open('', LATER);
    await showAll(b);
    const fb = await fleet(b);
    await b.close();
    const before = new Map<string, number>(fa.points.map((p: any) => [p.id, p.lng]));
    const moved = fb.points.filter((p: any) => before.has(p.id) && before.get(p.id) !== p.lng);
    expect(moved.length).toBeGreaterThan(5);
  });

  it('keeps moving while you watch (real clock): positions change within a couple of seconds', async () => {
    const page = await open('', null);
    await showAll(page);
    const first = new Map<string, number>((await fleet(page)).points.map((p: any) => [p.id, p.lng]));
    await page.waitForTimeout(2500);
    const second = (await fleet(page)).points as { id: string; lng: number }[];
    const moved = second.filter((p) => first.has(p.id) && first.get(p.id) !== p.lng);
    expect(moved.length).toBeGreaterThan(0);
    await page.close();
  });

  it('the line filter shows only that line, says so, and "all" (or the same line again) brings every train back', async () => {
    const page = await open();
    await showAll(page);
    const all = (await fleet(page)).count;
    await page.click('#filter [data-line=tohoku]');
    await expect.poll(async () => (await fleet(page)).ids.every((id: string) => id.startsWith('tohoku-'))).toBe(true);
    const some = await fleet(page);
    expect(some.count).toBeGreaterThan(0);
    expect(some.count).toBeLessThan(all);
    expect(await page.locator('#fleet-info').textContent()).toMatch(/^東北 ・ /);
    expect(await page.locator('#filter [aria-pressed=true]').getAttribute('data-line')).toBe('tohoku');
    await page.click('#filter [data-line=tohoku]');
    await expect.poll(async () => (await fleet(page)).count).toBe(all);
    await page.click('#filter [data-line=sanyo]');
    await page.click('#filter [data-line=""]');
    await expect.poll(async () => (await fleet(page)).count).toBe(all);
    expect(await page.locator('#filter [aria-pressed=true]').getAttribute('data-line')).toBe('');
    await page.close();
  });

  it('freezes trains on a suspended line and greys them, and counts the unknown ones', async () => {
    const since = SUSPENDED({ since: '2026-11-25T05:30:00Z' });
    const a = await open('', NOW, since);
    await showAll(a);
    const fa = await fleet(a);
    await a.close();
    expect(fa.halted).toBeGreaterThan(0);
    const b = await open('', LATER, since);
    await showAll(b);
    const fb = await fleet(b);
    await b.close();
    const posA = new Map<string, number>(fa.points.map((p: any) => [p.id, p.lng]));
    const frozen = fb.points.filter((p: any) => p.id.startsWith('tokaido-') && posA.has(p.id));
    expect(frozen.length).toBeGreaterThan(0);
    for (const p of frozen) expect(p.lng).toBe(posA.get(p.id));

    const unknown = await open('', NOW, SUSPENDED());
    await showAll(unknown);
    const fu = await fleet(unknown);
    expect(fu.unknown).toBeGreaterThan(0);
    expect(fu.ids.some((id: string) => id.startsWith('tokaido-'))).toBe(false);
    expect(await unknown.locator('#fleet-info').textContent()).toContain('位置不明');
    await unknown.close();
  });

  it('opens a train when its dot is tapped; a tap on empty map does nothing', async () => {
    const page = await open();
    await showAll(page);
    await expect.poll(() => rendered(page), { timeout: 5000 }).toBeGreaterThan(0); // wait until the dots are drawn
    const empty = await page.evaluate(() => { const r = document.getElementById('map')!.getBoundingClientRect(); return { x: r.right - 60, y: r.top + 140 }; });
    await page.mouse.click(empty.x, empty.y);
    expect(await page.locator('#home').isVisible()).toBe(true);
    const target = await page.evaluate(() => {
      const app = (window as any).__app;
      const box = document.getElementById('map')!.getBoundingClientRect();
      const pts = (app.fleet().points as { id: string; lng: number; lat: number }[]).map((p) => ({ id: p.id, ...app.map.project([p.lng, p.lat]) }));
      const ok = pts.filter((p) => p.x > 450 && p.x < box.width - 80 && p.y > 120 && p.y < box.height - 120);
      return ok.length ? { id: ok[0]!.id, x: box.left + ok[0]!.x, y: box.top + ok[0]!.y } : null;
    });
    expect(target, 'a dot to click').not.toBeNull();
    await page.mouse.click(target!.x, target!.y);
    await expect.poll(() => page.url()).toContain('#trip=');
    expect(await fleet(page)).toBeNull(); // the fleet view is replaced by the trip view
    expect(await page.locator('#trip-card .trip').count()).toBe(1);
    await page.close();
  });

  it('shows 3D models for the nearest trains only when zoomed in, and just dots further out', async () => {
    const page = await open();
    await showAll(page);
    const bodies = () => page.evaluate(() => (window as any).__app.bodyFeatures()?.features?.length ?? 0);
    await setZoom(page, 8);
    await expect.poll(bodies).toBe(0);
    const centre = await page.evaluate(() => {
      const p = (window as any).__app.fleet().points[0];
      return { lng: p.lng, lat: p.lat };
    });
    await page.evaluate((c) => (window as any).__app.map.jumpTo({ center: [c.lng, c.lat], zoom: 14.5 }), centre);
    await expect.poll(bodies).toBeGreaterThanOrEqual(80);
    expect(await bodies() % 80).toBe(0); // whole trains only (16 cars x 5 bands)
    await setZoom(page, 9);
    await expect.poll(bodies).toBe(0);
    await page.close();
  });

  it('a chosen train replaces the dots, and they come back when the train is closed', async () => {
    const page = await open();
    await showAll(page);
    await openBoard(page, '東京');
    await page.click('#board-body .dep >> nth=0');
    await page.waitForSelector('#trip-card .trip');
    expect(await fleet(page)).toBeNull();
    await page.click('#back');
    await showAll(page);
    await page.close();
  });
});

describe('languages', () => {
  const pick = async (page: Page, lang: string) => page.click(`#lang [data-lang=${lang}]`);

  it('starts in the browser language: Japanese, English or Chinese', async () => {
    for (const [locale, text] of [['ja-JP', 'すべて'], ['en-US', 'All'], ['zh-CN', '全部']] as const) {
      const page = await open('', NOW, undefined, locale);
      expect(await page.locator('#filter .chip >> nth=0').textContent(), locale).toBe(text);
      expect(await page.evaluate(() => document.documentElement.lang)).toBe(locale.slice(0, 2));
      await page.close();
    }
  });

  it('falls back to Japanese for an unsupported language', async () => {
    const page = await open('', NOW, undefined, 'fr-FR');
    expect(await page.locator('#home-hint').textContent()).toBe('地図上の列車や駅をタップするか、上で検索してください');
    await page.close();
  });

  it('switches every visible label at once, without a reload', async () => {
    const page = await open();
    await pick(page, 'en');
    expect(await page.locator('#home-hint').textContent()).toBe('Tap a train or a station on the map, or search above');
    expect(await page.locator('#filter .chip >> nth=1').textContent()).toContain('Tokaido');
    expect(await page.locator('#fleet-info').textContent()).toMatch(/^All lines · Running \d+$/);
    expect(await page.locator('#search').getAttribute('placeholder')).toBe('Search trains or stations');
    expect(await page.locator('#clock-btn').getAttribute('aria-label')).toBe('Change the time (replay)');
    expect(await page.locator('#legend').textContent()).toContain('Tunnel');
    expect(await page.locator('#notes').textContent()).toContain('Demo timetable');
    expect(await page.locator('#lang [aria-pressed=true]').textContent()).toBe('English');
    await pick(page, 'zh');
    expect(await page.locator('#home-hint').textContent()).toBe('点击地图上的列车或车站，或在上方搜索');
    expect(await page.locator('#filter .chip >> nth=1').textContent()).toContain('东海道');
    await pick(page, 'ja');
    expect(await page.locator('#filter .chip >> nth=0').textContent()).toBe('すべて');
    expect(errorsOf(page)).toEqual([]);
    await page.close();
  });

  it('translates the station board and the trip card, and an open board changes language in place', async () => {
    const page = await open();
    await openBoard(page, '東京');
    await pick(page, 'en');
    expect(await page.locator('#board-body .board-h').textContent()).toBe('Trains leaving Tokyo');
    expect(await page.locator('#board-body .dep >> nth=0').textContent()).toMatch(/for .*(in \d+ min|Now)$/);
    expect(await page.locator('#board-back').textContent()).toBe('‹ Back');
    await page.click('#board-body .dep >> nth=0');
    await page.waitForSelector('#trip-card .trip');
    const card = await page.locator('#trip-card').textContent();
    expect(card).toContain('Tokyo');
    expect(card).toContain('Next stop');
    expect(card).not.toMatch(/[぀-ヿ]/); // no kana left
    await pick(page, 'zh');
    expect(await page.locator('#trip-card').textContent()).toContain('东京');
    expect(await page.locator('#trip-card').textContent()).toContain('下一停靠站');
    await page.close();
  });

  it('keeps the chosen language after a reload', async () => {
    const page = await open();
    await pick(page, 'zh');
    await page.reload();
    await page.waitForSelector('#filter .chip', { state: 'attached' });
    expect(await page.locator('#filter .chip >> nth=0').textContent()).toBe('全部');
    await page.close();
  });

  it('translates a disruption notice', async () => {
    const status = { source: 'test', updatedAt: '2026-11-25T05:40:00Z', lines: [{ line: 'tokaido', kind: 'suspended', since: '2026-11-25T05:30:00Z' }] };
    const page = await open('#trip=tokaido-down-1430', NOW, status, 'en-US');
    await page.waitForSelector('#disruption .alert');
    expect(await page.locator('#disruption').textContent()).toContain('Suspended');
    await page.close();
  });
});

describe('floating labels above trains', () => {
  const zoomToFirstTrain = async (page: Page, zoom = 14.5) => {
    const c = await page.evaluate(() => {
      const p = (window as any).__app.fleet().points[0];
      return { lng: p.lng, lat: p.lat };
    });
    await page.evaluate(([c2, z]) => (window as any).__app.map.jumpTo({ center: [c2.lng, c2.lat], zoom: z }), [c, zoom] as const);
  };
  const tags = (page: Page) => page.evaluate(() => (window as any).__app.tagCount());

  it('shows which train it is, where it is and its state once zoomed in', async () => {
    const page = await open();
    await expect.poll(() => page.evaluate(() => (window as any).__app.fleet()?.count ?? 0)).toBeGreaterThan(0);
    expect(await tags(page)).toBe(0); // far out: dots only
    await zoomToFirstTrain(page);
    await expect.poll(() => tags(page)).toBeGreaterThan(0);
    const text = await page.locator('.train-tag .tag-card >> nth=0').textContent();
    expect(text).toMatch(/新幹線/);
    expect(text).toMatch(/行き/);
    expect(text).toMatch(/(走行中|停車中)/);
    expect(text).toMatch(/(を走行中|に停車中)/);
    expect(await page.locator('.train-tag').count()).toBeLessThanOrEqual(12);
    await page.close();
  });

  it('is gone again when zoomed out, and only the chosen train keeps one once a train is opened', async () => {
    const page = await open();
    await expect.poll(() => page.evaluate(() => (window as any).__app.fleet()?.count ?? 0)).toBeGreaterThan(0);
    await zoomToFirstTrain(page);
    await expect.poll(() => tags(page)).toBeGreaterThan(0);
    await page.evaluate(() => (window as any).__app.map.setZoom(9));
    await expect.poll(() => tags(page)).toBe(0);
    await zoomToFirstTrain(page);
    await expect.poll(() => tags(page)).toBeGreaterThan(1);
    await page.evaluate(() => (document.querySelector('.train-tag') as HTMLElement).click());
    await expect.poll(() => tags(page)).toBe(1);
    await page.close();
  });

  it('sits right above its train and follows it', async () => {
    const page = await open();
    await expect.poll(() => page.evaluate(() => (window as any).__app.fleet()?.count ?? 0)).toBeGreaterThan(0);
    await zoomToFirstTrain(page);
    await expect.poll(() => tags(page)).toBeGreaterThan(0);
    const gap = await page.evaluate(() => {
      const app = (window as any).__app;
      const el = document.querySelector('.train-tag') as HTMLElement;
      const id = el.dataset.train!;
      const p = app.fleet().points.find((x: any) => x.id === id);
      const px = app.map.project([p.lng, p.lat]);
      const map = document.getElementById('map')!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return { dx: r.left + r.width / 2 - map.left - px.x, below: r.bottom - map.top - px.y };
    });
    expect(Math.abs(gap.dx)).toBeLessThan(3);
    expect(gap.below).toBeLessThanOrEqual(0); // the label's bottom edge is above the train
    await page.close();
  });

  it('opens the trip when a label is clicked', async () => {
    const page = await open();
    await expect.poll(() => page.evaluate(() => (window as any).__app.fleet()?.count ?? 0)).toBeGreaterThan(0);
    await zoomToFirstTrain(page);
    await expect.poll(() => tags(page)).toBeGreaterThan(0);
    await page.evaluate(() => (document.querySelector('.train-tag') as HTMLElement).click());
    await page.waitForSelector('#trip-card .trip');
    expect(page.url()).toContain('#trip=');
    await page.close();
  });

  it('is also shown for the chosen train, in the chosen language, and says halted when suspended', async () => {
    const status = { source: 'test', updatedAt: '2026-11-25T05:40:00Z', lines: [{ line: 'tokaido', kind: 'suspended', since: '2026-11-25T05:40:00Z' }] };
    const page = await open('#trip=tokaido-down-1430', NOW, status, 'en-US');
    await page.waitForSelector('#trip-card .trip');
    await page.evaluate(() => (window as any).__app.map.jumpTo({ zoom: 15 }));
    await expect.poll(() => tags(page)).toBe(1);
    const text = (await page.locator('.train-tag').textContent())!;
    expect(text).toContain('Tokaido Shinkansen for');
    expect(text).toContain('Suspended');
    expect(text).toMatch(/Halted between|Stopped at/);
    await page.click('#lang [data-lang=zh]');
    await expect.poll(() => page.locator('.train-tag').textContent()).toContain('暂停运行');
    await page.close();
  });
});

describe('a through train stays one train', () => {
  const at = (h: number, m: number, s = 0) => new Date(Date.UTC(2026, 10, 25, h - 9, m, s));
  const marker = (page: Page) => page.evaluate(() => (window as any).__app.meLngLat());

  it('is on the boards of stations of both its lines, and at Shin-Osaka it is shown on the line it leaves on', async () => {
    // a few minutes before it leaves each one (it leaves Hiroshima 12:52, Shin-Osaka 14:02, Kyoto 14:22)
    for (const [station, h, m] of [['広島', 12, 45], ['京都', 14, 15], ['新大阪', 13, 55]] as const) {
      const page = await open('', at(h, m));
      await openBoard(page, station);
      const row = page.locator(`#board-body [data-train="${THROUGH_ID}"]`);
      expect(await row.count(), station).toBe(1);
      expect(await row.textContent(), station).toContain('東京行き');
      // at Shin-Osaka it came in on Sanyo and leaves towards Tokyo on Tokaido
      if (station === '新大阪') expect(await row.locator('small').textContent()).toBe('東海道');
      await page.close();
    }
  });

  it('shows the whole run on its card: Hakata to Tokyo', async () => {
    const page = await open(`#trip=${THROUGH_ID}`, NOW);
    await page.waitForSelector('#trip-card .trip');
    const card = (await page.locator('#trip-card').textContent())!;
    expect(card).toContain('のぞみ2号');
    expect(card).toContain('博多');
    expect(card).toContain('東京');
    expect(card).toContain('次の停車駅');
    await page.close();
  });

  it('does not vanish or jump where it changes from one line to the next (Shin-Osaka)', async () => {
    const seen: { lng: number; lat: number }[] = [];
    for (const [h, m, s] of [[13, 59, 0], [14, 0, 30], [14, 1, 30], [14, 2, 30], [14, 4, 0]] as const) {
      const page = await open(`#trip=${THROUGH_ID}`, at(h, m, s));
      await page.waitForSelector('#trip-card .trip');
      const p = await marker(page);
      expect(p, `${h}:${m}`).not.toBeNull();
      seen.push(p);
      expect(errorsOf(page)).toEqual([]);
      await page.close();
    }
    // 13:59 -> 14:00:30 -> 14:01:30 (standing) -> 14:02:30 -> 14:04 : it stands still at the station, then moves on east
    expect(Math.hypot(seen[1]!.lng - seen[2]!.lng, seen[1]!.lat - seen[2]!.lat)).toBeLessThan(0.0005);
    expect(seen[4]!.lng).toBeGreaterThan(seen[2]!.lng);
  });

  it('is on the route, west of Kyoto at 14:10 and east of it at 14:30', async () => {
    const early = await open(`#trip=${THROUGH_ID}`, at(14, 10));
    await early.waitForSelector('#trip-card .trip');
    const a = await marker(early);
    await early.close();
    const late = await open(`#trip=${THROUGH_ID}`, at(14, 30));
    await late.waitForSelector('#trip-card .trip');
    const b = await marker(late);
    await late.close();
    expect(a.lng).toBeLessThan(135.8); // between Shin-Osaka and Kyoto
    expect(b.lng).toBeGreaterThan(135.76); // past Kyoto
    expect(b.lng).toBeGreaterThan(a.lng);
  });

  it('appears in the all-trains view as a single dot, on either line', async () => {
    const page = await open('', NOW);
    await expect.poll(() => page.evaluate(() => (window as any).__app.fleet()?.ids ?? [])).toContain(THROUGH_ID);
    const ids: string[] = await page.evaluate(() => (window as any).__app.fleet().ids);
    expect(ids.filter((i) => i === THROUGH_ID)).toHaveLength(1);
    await page.click('#filter [data-line=sanyo]');
    await expect.poll(() => page.evaluate(() => (window as any).__app.fleet().ids)).toContain(THROUGH_ID);
    await page.click('#filter [data-line=tohoku]');
    await expect.poll(() => page.evaluate(() => (window as any).__app.fleet().ids)).not.toContain(THROUGH_ID);
    await page.close();
  });

  it('stops when a line it uses is suspended, even if that is not the line it is on now', async () => {
    const status = { source: 'test', updatedAt: '2026-11-25T05:40:00Z', lines: [{ line: 'tokaido', kind: 'suspended', since: '2026-11-25T05:30:00Z' }] };
    const page = await open(`#trip=${THROUGH_ID}`, NOW, status);
    await page.waitForSelector('#disruption .alert');
    expect(await page.locator('#trip-card .pill').textContent()).toBe('運転見合わせ');
    await page.close();
  });
});

describe('search', () => {
  it('finds a train by name in any language and opens it', async () => {
    const page = await open();
    await page.fill('#search', 'nozomi');
    await page.waitForSelector('#search-results .dep');
    expect(await page.locator('#search-results .dep').count()).toBeGreaterThan(0);
    await page.fill('#search', '希望');
    expect(await page.locator('#search-results .dep').count()).toBeGreaterThan(0);
    await page.locator('#search-results [data-train]').first().click();
    await page.waitForSelector('#trip-card .trip');
    expect(page.url()).toContain('#trip=');
    await page.close();
  });

  it('says so when nothing matches and hides the list when the box is emptied', async () => {
    const page = await open();
    await page.fill('#search', 'zzzzqq');
    await page.waitForSelector('#search-results .empty');
    await page.fill('#search', '');
    expect(await page.locator('#search-results').isHidden()).toBe(true);
    await page.close();
  });
});

describe('stations near me', () => {
  it('opens the board of the station closest to the location, saying how far it is', async () => {
    const page = await open();
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 35.17, longitude: 136.88 }); // Nagoya
    await page.click('#near-btn');
    await page.waitForSelector('#board-body .board-near');
    expect(await page.locator('#board-body .board-h').textContent()).toBe('名古屋駅を出る列車');
    expect(await page.locator('#board-body .board-near').textContent()).toMatch(/^現在地から約/);
    expect(await page.locator('#board-body .dep').count()).toBeGreaterThan(0);
    await page.close();
  });

  it('shows a message when the location is refused', async () => {
    const page = await open();
    await page.click('#near-btn'); // permission not granted
    await page.waitForSelector('#near-msg:not([hidden])');
    expect(await page.locator('#home').isVisible()).toBe(true);
    await page.close();
  });
});

describe('time bar', () => {
  it('replays: the clock follows the slider and Live returns to real time', async () => {
    const page = await open();
    await page.click('#clock-btn'); // the time controls open from the clock
    await page.locator('#tb-slider').fill('36000'); // 10:00
    await expect.poll(() => page.locator('#clock').textContent()).toMatch(/^10:00/);
    expect(await page.locator('#tb-live').getAttribute('aria-pressed')).toBe('false');
    await page.click('#tb-live');
    await expect.poll(() => page.locator('#clock').textContent()).toBe('14:45:00');
    expect(await page.locator('#tb-live').getAttribute('aria-pressed')).toBe('true');
    await page.close();
  });

  it.each([[60, 150], [600, 40]])('the camera keeps up with the train when the replay runs x%i', async (speed, tolerance) => {
    const page = await open('#trip=tokaido-down-1430', null);
    await page.click('#clock-btn');
    await page.locator('#tb-slider').fill('53400'); // 14:50, the train is on its way
    await page.click(`[data-speed="${speed}"]`);
    // The train is where the timetable says, and it moves kilometres a second: it must stay in the middle of what the panel leaves free.
    const off = () =>
      page.evaluate(() => {
        const app = (window as any).__app;
        const pad = app.padding() as { top: number; bottom: number; left: number; right: number };
        const box = document.getElementById('map')!.getBoundingClientRect();
        const p = app.map.project(app.meLngLat());
        const cx = (pad.left + (box.width - pad.right)) / 2;
        const cy = (pad.top + (box.height - pad.bottom)) / 2;
        return Math.hypot(p.x - cx, p.y - cy);
      });
    await page.waitForTimeout(1500);
    for (let i = 0; i < 6; i++) {
      await expect.poll(off, { timeout: 4000, message: `x${speed}` }).toBeLessThan(tolerance);
      await page.waitForTimeout(400);
    }
    await page.close();
  });

  it('opens from the clock and closes with Escape (back on the clock) or a tap elsewhere', async () => {
    const page = await open();
    expect(await page.locator('#timebar').isHidden()).toBe(true);
    await page.click('#clock-btn');
    expect(await page.locator('#timebar').isVisible()).toBe(true);
    expect(await page.locator('#clock-btn').getAttribute('aria-expanded')).toBe('true');
    await page.locator('#tb-slider').focus();
    await page.keyboard.press('Escape');
    expect(await page.locator('#timebar').isHidden()).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('clock-btn');
    await page.click('#clock-btn');
    await page.click('[data-speed="60"]'); // a tap inside keeps it open
    expect(await page.locator('#timebar').isVisible()).toBe(true);
    await page.mouse.click(900, 600); // the map
    expect(await page.locator('#timebar').isHidden()).toBe(true);
    expect(await page.locator('#clock-btn').getAttribute('aria-expanded')).toBe('false');
    await page.close();
  });

  it('while replaying, the clock says so (paused or the speed), and Live clears it', async () => {
    const page = await open();
    expect(await page.locator('#clock-mode').isHidden()).toBe(true);
    await page.click('#clock-btn');
    await page.locator('#tb-slider').fill('36000');
    await expect.poll(() => page.locator('#clock-mode').textContent()).toMatch(/^(⏸|×1)$/);
    await page.click('[data-speed="600"]');
    await expect.poll(() => page.locator('#clock-mode').textContent()).toBe('×600');
    expect(await page.locator('#clock-btn').getAttribute('class')).toContain('replay');
    await page.click('#tb-live');
    await expect.poll(() => page.locator('#clock-mode').isHidden()).toBe(true);
    expect(await page.locator('#clock-btn').getAttribute('class')).not.toContain('replay');
    await page.close();
  });

  it('a station board follows the chosen time at once', async () => {
    const page = await open();
    await openBoard(page, '東京');
    const first = () => page.locator('#board-body .dep b >> nth=0').textContent();
    expect(await first()).toMatch(/^14:(4[5-9]|5)/);
    await page.click('#clock-btn');
    await page.locator('#tb-slider').fill('36000'); // 10:00
    await expect.poll(first).toMatch(/^10:0/);
    await page.close();
  });

  it('runs faster when a speed is picked', async () => {
    const page = await open('', null);
    await page.click('#clock-btn');
    await page.locator('#tb-slider').fill('36000');
    await page.click('[data-speed="3600"]');
    expect(await page.locator('[data-speed="3600"]').getAttribute('aria-pressed')).toBe('true');
    await expect.poll(() => page.locator('#clock').textContent(), { timeout: 8000 }).not.toMatch(/^10:00/);
    await page.close();
  });
});

describe('delay adjustment', () => {
  it('moves only the train it is set on, and survives a reload', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.waitForSelector('#delay-box .delay');
    const before = await page.locator('#delay-box .delay-v').textContent();
    await page.click('[data-delay="+5"]');
    await expect.poll(() => page.locator('#delay-box .delay-v').textContent()).not.toBe(before);
    expect(await page.locator('#delay-box .delay').getAttribute('data-source')).toBe('manual');
    await page.reload();
    await page.waitForSelector('#delay-box .delay[data-source="manual"]');
    await page.click('[data-delay="reset"]');
    await expect.poll(() => page.locator('#delay-box .delay').getAttribute('data-source')).not.toBe('shared');
    await page.close();
  });

  it('uses a delay confirmed by several users, and ignores a single report', async () => {
    const delays = { updatedAt: '2026-11-25T05:40:00Z', trains: { 'tokaido-down-1430': { delayMin: 8, reports: 3 }, 'tokaido-down-1220': { delayMin: 9, reports: 1 } } };
    const page = await open('#trip=tokaido-down-1430', NOW, undefined, 'ja-JP', { delays });
    await page.waitForSelector('#delay-box .delay[data-source="shared"]');
    await page.close();
    const other = await open('#trip=tokaido-down-1220', NOW, undefined, 'ja-JP', { delays });
    await other.waitForSelector('#delay-box .delay');
    expect(await other.locator('#delay-box .delay').getAttribute('data-source')).toBe('none');
    await other.close();
  });
});

describe('timetable freshness', () => {
  it('warns and keeps only every-day trains when the timetable is for another day', async () => {
    const tt = JSON.parse(FIXTURE_TT) as Timetable;
    tt.illustrative = false;
    tt.date = '2026-11-20';
    tt.trains = tt.trains.map((t, i) => ({ ...t, days: i % 2 === 0 ? '毎日' : '土休日' }));
    const everyDay = tt.trains.filter((t) => t.days === '毎日').length;
    const page = await open('', NOW, undefined, 'ja-JP', { timetable: JSON.stringify(tt) });
    await page.waitForSelector('#fresh .demo');
    expect(await page.locator('#fresh .demo').textContent()).toContain('2026-11-20');
    await page.fill('#search', 'の');
    expect(await page.locator('#search-results .dep').count()).toBeLessThanOrEqual(everyDay);
    await page.close();
  });

  it('shows no warning when the timetable is today\'s', async () => {
    const tt = JSON.parse(FIXTURE_TT) as Timetable;
    tt.illustrative = false;
    tt.date = '2026-11-25';
    const page = await open('', NOW, undefined, 'ja-JP', { timetable: JSON.stringify(tt) });
    expect(await page.locator('#fresh .demo').count()).toBe(0);
    await page.close();
  });
});

describe('phone layout', () => {
  const phone = { width: 390, height: 844 };

  it.each([[320, 568], [390, 844]])('fits a %i px wide screen at home, on a board and on a train: nothing sticks out, nothing covers the rows', async (width, height) => {
    const page = await open('', NOW, undefined, 'en-US', { viewport: { width, height } });
    const check = (where: string) =>
      page.evaluate((w) => {
        const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        const wide = [...document.querySelectorAll('#top *, #panel *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > innerWidth + 1 || b.left < -1); }).map((e) => `${w}: ${e.id || e.className}`);
        return { wide, scrollW: document.documentElement.scrollWidth, topBottom: r('#top').bottom, panelTop: r('#panel').top, panelBottom: r('#panel').bottom, h: innerHeight };
      }, where);
    // Every row the visitor scrolls to is really there to tap: not hidden under the top bar or the edge of the sheet.
    const rowsReachable = (sel: string) =>
      page.evaluate((s) => [...document.querySelectorAll<HTMLElement>(s)].slice(0, 4).map((el) => {
        el.scrollIntoView({ block: 'nearest' });
        const b = el.getBoundingClientRect();
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return !!hit && el.contains(hit);
      }), sel);
    const ok = (m: Awaited<ReturnType<typeof check>>) => {
      expect(m.wide).toEqual([]);
      expect(m.scrollW).toBeLessThanOrEqual(width);
      expect(m.topBottom).toBeLessThanOrEqual(m.panelTop);
      expect(m.panelBottom).toBeLessThanOrEqual(m.h + 1);
    };
    ok(await check('home'));
    expect(await page.locator('#search').isVisible()).toBe(true);
    expect(await page.locator('#clock-btn').isVisible()).toBe(true);
    await openBoard(page, '東京');
    ok(await check('board'));
    expect(await rowsReachable('#board-body .dep')).toEqual([true, true, true, true]);
    await page.click('#board-body .dep >> nth=0');
    await page.waitForSelector('#trip-card .trip');
    await page.click('#sheet-handle'); // it folds by itself on a train; open it to see the whole card
    ok(await check('trip'));
    expect(await rowsReachable('#delay-box button')).toEqual([true, true, true, true]);
    await page.close();
  });

  it('the sheet handle collapses and opens the panel', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { viewport: phone });
    expect(await page.locator('#sheet-handle').isVisible()).toBe(true);
    await page.click('#sheet-handle');
    expect(await page.locator('#panel-body').isHidden()).toBe(true);
    expect(await page.locator('#sheet-handle').getAttribute('aria-expanded')).toBe('false');
    await page.click('#sheet-handle');
    expect(await page.locator('#panel-body').isVisible()).toBe(true);
    await page.close();
  });

  it('collapses by itself when a train is chosen, so the map is visible', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { viewport: phone });
    await page.fill('#search', 'nozomi');
    await page.locator('#search-results [data-train]').first().click();
    await page.waitForSelector('#panel.collapsed');
    await page.close();
  });

  it('with a train selected the sheet folds down to its card; the time controls open from the clock, on screen', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW, undefined, 'ja-JP', { viewport: phone });
    await page.waitForSelector('#panel.collapsed #trip-card .trip');
    expect(await page.locator('#trip-card').isVisible()).toBe(true);
    expect(await page.locator('#search').isHidden()).toBe(true);
    await page.click('#clock-btn');
    const tb = (await page.locator('#timebar').boundingBox())!;
    expect(tb.x).toBeGreaterThanOrEqual(0);
    expect(tb.x + tb.width).toBeLessThanOrEqual(phone.width);
    const sliderAt = await page.evaluate(() => { const r = document.getElementById('tb-slider')!.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e?.id; });
    expect(sliderAt).toBe('tb-slider'); // nothing on top of it
    await page.close();
  });

  it('on a desktop screen the handle folds the panel to a slim bar and opens it again', async () => {
    const page = await open();
    expect(await page.locator('#sheet-handle').isVisible()).toBe(true);
    const full = (await page.locator('#panel').boundingBox())!.height;
    await page.click('#sheet-handle');
    expect(await page.locator('#panel-body').isHidden()).toBe(true);
    const small = (await page.locator('#panel').boundingBox())!;
    expect(small.height).toBeLessThan(100);
    await expect.poll(async () => (await page.locator('#panel').boundingBox())!.width).toBeLessThan(80); // a small button at the corner, not an empty bar (after its short slide)
    expect(full).toBeGreaterThan(300);
    await page.click('#sheet-handle');
    expect(await page.locator('#panel-body').isVisible()).toBe(true);
    await page.close();
  });
});

describe('contrast', () => {
  it('no text is the same shade as its background', async () => {
    const page = await open();
    const lowContrast = () => page.evaluate(() => {
      const lum = (c: string) => { const m = c.match(/[\d.]+/g)!.map(Number); return (0.2126 * m[0]! + 0.7152 * m[1]! + 0.0722 * m[2]!) / 255; };
      const bgOf = (el: Element) => { for (let e: Element | null = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if ((c.match(/[\d.]+/g)!.map(Number)[3] ?? 1) > 0.5) return c; } return 'rgb(8,11,18)'; };
      return [...document.querySelectorAll('body *')]
        .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && el.getBoundingClientRect().width > 0)
        .filter((el) => Math.abs(lum(getComputedStyle(el).color) - lum(bgOf(el))) < 0.35)
        .map((el) => `${el.tagName}#${el.id}.${el.className}: ${el.textContent!.trim().slice(0, 20)}`);
    });
    expect(await lowContrast(), 'home').toEqual([]);
    await page.fill('#search', 'の');
    expect(await lowContrast(), 'search').toEqual([]);
    await page.fill('#search', '');
    await openBoard(page, '東京');
    await page.click('#clock-btn');
    expect(await lowContrast(), 'board and time controls').toEqual([]);
    await page.close();
  });
});

describe('hover label on a train dot', () => {
  it('is readable: light text on a dark box', async () => {
    const page = await open();
    await expect.poll(() => page.evaluate(() => (window as any).__app.renderedDotCount()), { timeout: 8000 }).toBeGreaterThan(0);
    const pt = await page.evaluate(() => {
      const app = (window as any).__app;
      const f = app.map.queryRenderedFeatures(undefined, { layers: ['fleet-dots'] })[0];
      const [lng, lat] = f.geometry.coordinates;
      const p = app.map.project([lng, lat]);
      const box = document.getElementById('map')!.getBoundingClientRect();
      return { x: box.left + p.x, y: box.top + p.y };
    });
    await page.mouse.move(pt.x, pt.y);
    await page.waitForSelector('.train-popup .maplibregl-popup-content');
    const c = await page.evaluate(() => {
      const el = document.querySelector('.train-popup .maplibregl-popup-content') as HTMLElement;
      const s = getComputedStyle(el);
      const lum = (v: string) => { const m = v.match(/[\d.]+/g)!.map(Number); return (0.2126 * m[0]! + 0.7152 * m[1]! + 0.0722 * m[2]!) / 255; };
      return { fg: lum(s.color), bg: lum(s.backgroundColor), text: el.textContent!.trim() };
    });
    expect(c.text.length).toBeGreaterThan(0);
    expect(c.fg - c.bg).toBeGreaterThan(0.5);
    await page.close();
  });
});

describe('language covers every label', () => {
  const CJK = /[぀-ヿ一-鿿]/;

  it('English: no Japanese in the panel, the trip card or the hover label, even for a through train', async () => {
    const page = await open(`#trip=${THROUGH_ID}`, NOW, undefined, 'en-US');
    await page.waitForSelector('#trip-card .trip');
    const text = async (sel: string) => (await page.locator(sel).allTextContents()).join(' ');
    expect(await text('#trip-card')).not.toMatch(CJK);
    expect(await text('#notes')).not.toMatch(CJK);
    await page.click('#back'); // every train is back on the map
    await expect.poll(() => page.evaluate(() => (window as any).__app.renderedDotCount()), { timeout: 8000 }).toBeGreaterThan(0);
    // A dot can be counted a moment before it is queryable (slow machine): wait for the point itself.
    const point = () =>
      page.evaluate(() => {
        const app = (window as any).__app;
        const box = document.getElementById('map')!.getBoundingClientRect();
        // A dot under the side panel or a control cannot be hovered: take one the pointer can really reach.
        for (const f of app.map.queryRenderedFeatures(undefined, { layers: ['fleet-dots'] })) {
          const p = app.map.project(f.geometry.coordinates);
          const x = box.left + p.x;
          const y = box.top + p.y;
          const top = document.elementFromPoint(x, y);
          if (top && document.getElementById('map')!.contains(top) && x > 0 && y > 0) return { x, y };
        }
        return null;
      });
    await expect.poll(point, { timeout: 8000 }).not.toBeNull();
    // The dots move every few seconds, so keep pointing at where one is now until the label shows.
    await expect
      .poll(
        async () => {
          const pt = await point();
          if (pt) await page.mouse.move(pt.x, pt.y, { steps: 3 });
          return page.locator('.train-popup .maplibregl-popup-content').count();
        },
        { timeout: 30000, intervals: [500] },
      )
      .toBeGreaterThan(0);
    expect(await text('.train-popup .maplibregl-popup-content')).not.toMatch(CJK);
    await page.close();
  });

  it('Chinese: no kana in the panel or the trip card', async () => {
    const page = await open(`#trip=${THROUGH_ID}`, NOW, undefined, 'zh-CN');
    await page.waitForSelector('#trip-card .trip');
    const all = (await page.locator('#panel').allTextContents()).join(' ');
    expect(all).not.toMatch(/[぀-ヿ]/);
    await page.close();
  });
});

const SECTION_STATUS = { source: 'test', updatedAt: '2026-11-25T05:40:00Z', lines: [{ line: 'tokaido', kind: 'suspended', from: '名古屋', to: '京都', since: '2026-11-25T05:00:00Z' }] };
const reportsOf = (p: Page) => (p as Page & { reports: Reports }).reports;

describe('a suspension of only part of a line', () => {
  it('stops the train that was in front of the section, not the ones past it or still far away', async () => {
    const stopped = await open('#trip=tokaido-down-1300', NOW, SECTION_STATUS);
    await stopped.waitForSelector('#trip-card .pill');
    expect(await stopped.locator('#trip-card .pill').textContent()).toBe('運転見合わせ');
    expect(await stopped.locator('#disruption .alert').textContent()).toContain('名古屋〜京都間');
    await stopped.close();
    // Already through the section: nothing at all.
    const past = await open('#trip=tokaido-down-1100', NOW, SECTION_STATUS);
    await past.waitForSelector('#trip-card .pill');
    expect(await past.locator('#trip-card .pill').textContent()).not.toBe('運転見合わせ');
    expect(await past.locator('#disruption .alert').count()).toBe(0);
    await past.close();
    // Has not even left yet: it runs, and the notice warns of the section ahead.
    const ahead = await open('#trip=tokaido-down-1430', NOW, SECTION_STATUS);
    await ahead.waitForSelector('#trip-card .pill');
    expect(await ahead.locator('#trip-card .pill').textContent()).not.toBe('運転見合わせ');
    expect(await ahead.locator('#disruption .alert').count()).toBe(1);
    await ahead.close();
  });

  it('in the all-trains view some trains halt and the rest keep moving', async () => {
    const page = await open('', NOW, SECTION_STATUS);
    await expect.poll(() => page.evaluate(() => (window as any).__app.fleet()?.halted ?? 0)).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as any).__app.fleet().moving)).toBeGreaterThan(0);
    await page.close();
  });
});

describe('suspension reported by users', () => {
  const shared = (reports: number) => ({ updatedAt: '2026-11-25T05:40:00Z', trains: {}, suspensions: [{ line: 'tokaido', from: '名古屋', to: '京都', reports, since: '2026-11-25T05:00:00Z' }] });

  it('applies when enough users agree, and says it comes from them', async () => {
    const page = await open('#trip=tokaido-down-1300', NOW, undefined, 'ja-JP', { delays: shared(4) });
    await page.waitForSelector('#trip-card .pill');
    expect(await page.locator('#trip-card .pill').textContent()).toBe('運転見合わせ');
    expect(await page.locator('#disruption .alert').textContent()).toContain('利用者の報告 4件');
    await page.close();
  });
  it('is ignored with too few reports', async () => {
    const page = await open('#trip=tokaido-down-1300', NOW, undefined, 'ja-JP', { delays: shared(2) });
    await page.waitForSelector('#trip-card .pill');
    expect(await page.locator('#trip-card .pill').textContent()).not.toBe('運転見合わせ');
    await page.close();
  });
});

describe('sending reports', () => {
  it('sends the delay the user set, with a device token, and confirms', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.waitForSelector('#report-box .report');
    await page.click('#report-box summary');
    await page.click('[data-report="delay"]'); // nothing set yet
    await expect.poll(() => page.locator('#report-msg').textContent()).toContain('先に');
    expect(reportsOf(page)).toHaveLength(0);
    await page.click('[data-delay="+5"]');
    await page.click('[data-report="delay"]');
    await expect.poll(() => reportsOf(page).length).toBe(1);
    expect(reportsOf(page)[0]!.body).toEqual({ kind: 'delay', trainId: 'tokaido-down-1430', delayMin: 5 });
    expect(reportsOf(page)[0]!.device).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    await expect.poll(() => page.locator('#report-msg').textContent()).toContain('報告しました');
    await page.close();
  });

  it('sends a suspended section on the right line, and a withdrawal', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.click('#report-box summary');
    await page.selectOption('#rs-from', '名古屋');
    await page.selectOption('#rs-to', '京都');
    await page.click('[data-report="suspend"]');
    await expect.poll(() => reportsOf(page).length).toBe(1);
    expect(reportsOf(page)[0]!.body).toEqual({ kind: 'suspension', line: 'tokaido', from: '名古屋', to: '京都' });
    await page.click('[data-report="clear"]');
    await expect.poll(() => reportsOf(page).length).toBe(2);
    expect(reportsOf(page)[1]!.body.clear).toBe(true);
    await page.close();
  });

  it('refuses the same station twice and says when the backend is busy or down', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.click('#report-box summary');
    await page.selectOption('#rs-from', '名古屋');
    await page.selectOption('#rs-to', '名古屋');
    await page.click('[data-report="suspend"]');
    await expect.poll(() => page.locator('#report-msg').textContent()).toContain('同じ');
    expect(reportsOf(page)).toHaveLength(0);
    await page.close();
    for (const [status, text] of [[429, '多すぎ'], [500, '送信できません']] as const) {
      const p = await open('#trip=tokaido-down-1430', NOW, undefined, 'ja-JP', { reportStatus: status });
      await p.click('#report-box summary');
      await p.selectOption('#rs-from', '名古屋');
      await p.selectOption('#rs-to', '京都');
      await p.click('[data-report="suspend"]');
      await expect.poll(() => p.locator('#report-msg').textContent()).toContain(text);
      await p.close();
    }
  });

  it('the report box is in the current language', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW, undefined, 'en-US');
    expect(await page.locator('#report-box summary').textContent()).toBe('Share a report');
    expect(await page.locator('#report-box').textContent()).not.toMatch(/[぀-ヿ]/);
    await page.close();
  });
});

describe('timetable files', () => {
  const base = () => {
    const t = JSON.parse(FIXTURE_TT) as Timetable;
    t.illustrative = false;
    return t;
  };
  const withDate = (date: string) => JSON.stringify({ ...base(), date });

  it('shows the one that is for today, even when it is the older name (pre) and the newer one is for tomorrow', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { timetable: withDate('2026-11-26'), pre: withDate('2026-11-25') });
    await expect.poll(() => page.locator('.data-date').textContent(), { timeout: 8000 }).toContain('2026-11-25');
    expect(await page.locator('#fresh .demo').count()).toBe(0);
    await page.close();
  });

  it("shows timetable.json when that is today's", async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { timetable: withDate('2026-11-25'), pre: withDate('2026-11-24') });
    await expect.poll(() => page.locator('.data-date').textContent(), { timeout: 8000 }).toContain('2026-11-25');
    expect(await page.locator('#fresh .demo').count()).toBe(0);
    await page.close();
  });

  it('with only timetable.json (a first publish), it works and no pre is needed', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { timetable: withDate('2026-11-25') });
    await expect.poll(() => page.locator('.data-date').textContent(), { timeout: 8000 }).toContain('2026-11-25');
    expect(await page.locator('#filter .chip').count()).toBeGreaterThan(0);
    await page.close();
  });

  it('a broken file is skipped and the other one is used; an older day is flagged', async () => {
    for (const pre of ['{"source":1}', 'not json', JSON.stringify({ ...JSON.parse(withDate('2026-11-25')), schemaVersion: 99 })]) {
      const page = await open('', NOW, undefined, 'ja-JP', { timetable: withDate('2026-11-20'), pre });
      await expect.poll(() => page.locator('.data-date').textContent(), { timeout: 8000 }).toContain('2026-11-20');
      await page.waitForSelector('#fresh .demo'); // the older day is flagged
      await page.close();
    }
  });
});

describe('the "you are here" guide', () => {
  const near = async (page: Page) => {
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 35.18, longitude: 136.89 }); // about 1.3 km from Nagoya
    await page.click('#near-btn');
    await page.locator('.near-st').waitFor({ state: 'attached' });
  };

  it('marks where you are, labels the nearest station with distance and walk, draws the way, and frames both', async () => {
    const page = await open();
    await near(page);
    expect(await page.locator('.you span').textContent()).toBe('現在地');
    const label = (await page.locator('.near-st span').textContent())!;
    expect(label).toContain('名古屋');
    expect(label).toMatch(/\d+(\.\d)? ?(m|km)/);
    expect(label).toContain('徒歩約');
    await expect.poll(() => page.evaluate(() => (window as any).__app.near()?.lineCoords)).toBe(2);
    expect(await page.evaluate(() => (window as any).__app.near().hasLayer)).toBe(true);
    await expect.poll(() => page.evaluate(() => {
      const a = (window as any).__app;
      const n = a.near();
      const b = a.map.getBounds();
      return b.contains(n.you) && b.contains(n.station);
    }), { timeout: 5000 }).toBe(true);
    await page.close();
  });

  it('is in the current language, and goes when its board is closed', async () => {
    const page = await open('', NOW, undefined, 'en-US');
    await near(page);
    expect(await page.locator('.you span').textContent()).toBe('You are here');
    expect(await page.locator('.near-st span').textContent()).toContain('min walk');
    await page.click('#lang [data-lang=zh]');
    await expect.poll(() => page.locator('.you span').textContent()).toBe('你在这里');
    expect(await page.locator('.near-st span').textContent()).toContain('步行约');
    await page.click('#board-back');
    expect(await page.locator('.you').count()).toBe(0);
    expect(await page.locator('.near-st').count()).toBe(0);
    expect(await page.evaluate(() => (window as any).__app.near())).toBeNull();
    await page.close();
  });

  it('stays while a train from its board is looked at, and goes when another station is opened', async () => {
    const page = await open();
    await near(page);
    await page.locator('#board-body .dep').first().click();
    await page.waitForSelector('#trip-card .trip');
    expect(await page.locator('.you').count()).toBe(1);
    await page.click('#back');
    expect(await page.locator('#board-body .board-near').count()).toBe(1);
    await page.click('#board-back');
    await openBoard(page, '東京');
    expect(await page.locator('.you').count()).toBe(0);
    expect(await page.locator('#board-body .board-near').count()).toBe(0);
    await page.close();
  });
});

describe('no leaks when things are opened and closed again and again', () => {
  // A leak is something left behind each time: a listener, a node, a marker. Those are counted exactly (no heap sizes, which
  // wobble), so a few rounds are enough: one listener left per round is +4 over four rounds. The page asks for reduced motion,
  // so the camera jumps instead of flying: the same code runs, without waiting for animations (slow with software WebGL on CI).
  it('markers, listeners and DOM nodes return to where they started', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { reducedMotion: true });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('HeapProfiler.enable');
    const counters = async () => {
      await cdp.send('HeapProfiler.collectGarbage'); // nodes that are gone are only uncounted once collected
      const c = (await cdp.send('Memory.getDOMCounters')) as { nodes: number; jsEventListeners: number };
      return { nodes: c.nodes, listeners: c.jsEventListeners };
    };
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 35.18, longitude: 136.89 });
    // Everything the panel opens and closes: a train (markers, 3D model, labels), near me (markers, a board), more rows, the filter,
    // the time controls, the search.
    const cycle = async () => {
      await page.evaluate(() => (location.hash = '#trip=tokaido-down-1430'));
      await page.waitForSelector('#trip-card .trip');
      await page.click('#back'); // still zoomed in: every train near the centre becomes a 3D model with a label
      await page.evaluate(() => (window as any).__app.map.jumpTo({ zoom: 5.1 })); // out: models and labels are removed
      await page.click('#near-btn');
      await page.locator('.near-st').waitFor({ state: 'attached' });
      await page.click('#board-body [data-more]');
      await page.click('#board-back');
      await page.click('#filter [data-line=tohoku]');
      await page.click('#filter [data-line=""]');
      await page.click('#clock-btn');
      await page.click('#clock-btn');
      await page.fill('#search', 'の');
      await page.fill('#search', '');
    };
    // The first rounds build caches and styles once; only growth that keeps going after that is a leak.
    await cycle();
    const base = await counters();
    for (let i = 0; i < 4; i++) await cycle();
    const mid = await counters();
    for (let i = 0; i < 4; i++) await cycle();
    const end = await counters();
    expect(await page.locator('.maplibregl-marker').count()).toBe(0);
    expect(await page.evaluate(() => (window as any).__app.tagCount())).toBe(0);
    expect(await page.evaluate(() => (window as any).__app.stationLngLats().length)).toBe(0);
    // Same number of rounds twice: a leak adds the same again each time; what is drawn anew settles.
    expect(end.listeners - mid.listeners, `listeners ${base.listeners} -> ${mid.listeners} -> ${end.listeners}`).toBeLessThan(3);
    expect(end.nodes - mid.nodes, `nodes ${base.nodes} -> ${mid.nodes} -> ${end.nodes}`).toBeLessThan(10);
    expect(errorsOf(page)).toEqual([]);
    await page.close();
  }, 240_000); // ~15 s on a laptop; CI has been up to 6 times slower on this one
});

describe('base map look', () => {
  const bg = (page: Page) => page.evaluate(() => (window as any).__app.map.getStyle().layers.find((l: any) => l.id === 'bg').paint['background-color']);
  const ours = (page: Page) => page.evaluate(() => { const m = (window as any).__app.map; return ['lines', 'lines-glow', 'fleet-dots', 'route', 'body', 'near-line'].every((id) => !!m.getLayer(id)); });

  it('starts dark, and the button cycles dark > light > city > dark, keeping our lines each time', async () => {
    const page = await open();
    expect(await bg(page)).toBe('#080b12');
    expect(await page.evaluate(() => document.documentElement.dataset.map)).toBe('dark');
    const seen: string[] = [];
    for (const want of ['#f2f2f2', '#e8e0d0', '#080b12']) {
      await page.click('#style-btn');
      await expect.poll(() => bg(page), { timeout: 8000 }).toBe(want);
      await expect.poll(() => ours(page), { timeout: 8000 }).toBe(true);
      seen.push(await page.evaluate(() => (window as any).__app.basemap()));
    }
    expect(seen).toEqual(['light', 'city', 'dark']);
    expect(errorsOf(page)).toEqual([]);
    await page.close();
  });

  it('light maps are marked for the page, and the choice is remembered after a reload', async () => {
    const page = await open();
    await page.click('#style-btn');
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.map)).toBe('light');
    await page.reload();
    await page.waitForSelector('#filter .chip', { state: 'attached' });
    await expect.poll(() => bg(page)).toBe('#f2f2f2');
    expect(await page.evaluate(() => (window as any).__app.basemap())).toBe('light');
    await page.close();
  });

  it('the trains, the selected route and the near-me line are drawn again on the new map', async () => {
    const page = await open('#trip=tokaido-down-1430');
    await page.waitForSelector('#trip-card .trip');
    const route = await page.evaluate(() => (window as any).__app.routeColor());
    await page.click('#style-btn');
    await expect.poll(() => ours(page), { timeout: 8000 }).toBe(true);
    expect(await page.evaluate(() => (window as any).__app.routeColor())).toBe(route);
    await expect.poll(() => page.evaluate(() => { const m = (window as any).__app.map; const src = m.getSource('route'); return !!src && m.getLayer('route').visibility !== 'none'; })).toBe(true);
    await page.click('#back');
    await expect.poll(() => page.evaluate(() => (window as any).__app.renderedDotCount()), { timeout: 8000 }).toBeGreaterThan(0);
    await page.click('#style-btn'); // switch again with trains showing
    await expect.poll(() => page.evaluate(() => (window as any).__app.renderedDotCount()), { timeout: 8000 }).toBeGreaterThan(0);
    await page.close();
  });

  it('the button says which look is on, in the current language', async () => {
    const page = await open('', NOW, undefined, 'en-US');
    expect(await page.locator('#style-btn').getAttribute('aria-label')).toBe('Change the map look (now: Dark)');
    await page.click('#lang [data-lang=zh]');
    expect(await page.locator('#style-btn').getAttribute('aria-label')).toBe('切换地图样式（当前：深色）');
    await page.click('#style-btn');
    expect(await page.locator('#style-btn').getAttribute('aria-label')).toBe('切换地图样式（当前：浅色）');
    expect(await page.locator('#style-btn').textContent()).toBe('☀');
    await page.close();
  });

  it('fits on a phone next to the other top-bar buttons', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { viewport: { width: 390, height: 844 } });
    const box = await page.evaluate(() => { const r = document.getElementById('style-btn')!.getBoundingClientRect(); return { left: r.left, right: r.right, w: innerWidth, h: r.height }; });
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(box.w);
    expect(box.h).toBeGreaterThanOrEqual(36);
    await page.close();
  });
});

describe('a simpler panel', () => {
  it('starts with the search, the trains on the map and the line filter; no station or time controls', async () => {
    const page = await open();
    expect(await page.locator('#search').isVisible()).toBe(true);
    expect(await page.locator('#filter .chip').first().isVisible()).toBe(true);
    expect(await page.locator('#home-hint').isVisible()).toBe(true);
    expect(await page.locator('#board').isHidden()).toBe(true);
    expect(await page.locator('#timebar').isHidden()).toBe(true);
    expect(await page.locator('#panel select, #panel input[type=range]').count()).toBe(0); // no drop-down, no slider in the panel
    await page.close();
  });

  it('while searching only the results show; a station found opens its board and clears the search', async () => {
    const page = await open();
    await page.fill('#search', '名古');
    await page.waitForSelector('#search-results [data-hit-station]');
    expect(await page.locator('#home-main').isHidden()).toBe(true);
    await page.locator('#search-results [data-hit-station]').first().click();
    await page.waitForSelector('#board-body .board-h');
    expect(await page.locator('#board-body .board-h').textContent()).toBe('名古屋駅を出る列車');
    await page.click('#board-back');
    expect(await page.locator('#search').inputValue()).toBe('');
    expect(await page.locator('#search-results').isHidden()).toBe(true);
    expect(await page.locator('#home-main').isVisible()).toBe(true);
    await page.close();
  });

  it('finds stations by their English and Chinese names too, and trains in the same list', async () => {
    const en = await open('', NOW, undefined, 'en-US');
    await en.fill('#search', 'nagoya');
    await en.waitForSelector('#search-results [data-hit-station]');
    expect(await en.locator('#search-results [data-hit-station]').first().textContent()).toContain('Nagoya');
    await en.close();
    const zh = await open('', NOW, undefined, 'zh-CN');
    await zh.fill('#search', '东京');
    await zh.waitForSelector('#search-results [data-hit-station]');
    expect(await zh.locator('#search-results [data-hit-station]').first().textContent()).toContain('东京');
    await zh.fill('#search', 'nozomi');
    await zh.waitForSelector('#search-results [data-train]');
    await zh.close();
  });

  it('the near-me button is an icon with a name for screen readers, in each language', async () => {
    for (const [locale, name] of [['ja-JP', '現在地の近くの駅'], ['en-US', 'Stations near me'], ['zh-CN', '附近的车站']] as const) {
      const page = await open('', NOW, undefined, locale);
      expect(await page.locator('#near-btn').getAttribute('aria-label'), locale).toBe(name);
      expect(await page.locator('#near-btn').textContent()).toBe('⌖');
      await page.close();
    }
  });
});

describe('the credit', () => {
  it('says the timetable is static, credits the open-source map, and never names the timetable source', async () => {
    const tt = JSON.parse(FIXTURE_TT) as Timetable;
    tt.illustrative = false;
    tt.date = '2026-11-25';
    tt.source = 'SOURCE-SITE-NAME 2026-11-25'; // present in the data file, never shown
    for (const [locale, now, maps] of [['ja-JP', '静的に生成した時刻表です。最新の状況とは異なる場合があります。', '地図: OpenStreetMap contributors · OpenFreeMap · MapLibre GL'], ['en-US', 'A statically generated timetable. It may not be the latest.', 'Map: OpenStreetMap contributors · OpenFreeMap · MapLibre GL'], ['zh-CN', '静态生成的时刻表，可能不是最新状态。', '地图：OpenStreetMap contributors · OpenFreeMap · MapLibre GL']] as const) {
      const warning = { 'ja-JP': '⚠️ 警告: このページのデータを商用目的で使用しないでください。本プロジェクトは学習および個人の趣味のためのものです。', 'en-US': '⚠️ Warning: do not use the data on this page for commercial purposes. This project is for study and personal hobby use only.', 'zh-CN': '⚠️ 警告：请勿将本页面的数据用于商业用途。本项目仅供学习和个人兴趣爱好使用。' }[locale];
      const page = await open('', NOW, undefined, locale, { timetable: JSON.stringify(tt) });
      await expect.poll(() => page.locator('.data-credit >> nth=0').textContent(), { timeout: 4000 }).toBe(now);
      expect(await page.locator('.data-credit >> nth=1').textContent()).toBe(maps);
      expect(await page.locator('.data-credit >> nth=0').isVisible()).toBe(true);
      expect(await page.locator('#notes .data-warning').isVisible(), locale).toBe(true); // the non-commercial warning, never folded
      expect(await page.locator('#notes .data-warning').textContent(), locale).toBe(warning);
      await page.locator('#notes summary').click(); // even the folded notes
      const all = ((await page.locator('#notes').textContent()) ?? '').toLowerCase();
      expect(all, locale).not.toMatch(/SOURCE-SITE-NAME/);
      await page.close();
    }
  });
});

describe('the stops in the trip card', () => {
  const times = (p: Page) => p.locator('#trip-card .stops li.stop time').allTextContents();
  const names = (p: Page) => p.locator('#trip-card .stops li.stop').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.stop));
  const open19 = () => open('#trip=tokaido-down-1430');

  it('starts folded to the stops that matter, with the first and the last stop, and says how many there are', async () => {
    const page = await open19();
    await page.locator('#trip-card .stops li.stop').first().waitFor();
    const all = await page.evaluate(() => (window as any).__app.stationLngLats().length);
    const shown = await names(page);
    expect(all).toBeGreaterThan(8);
    expect(shown.length).toBeLessThan(all);
    expect(shown.length).toBeGreaterThanOrEqual(3);
    expect(new Set(shown).size).toBe(shown.length);
    expect(await page.locator('#trip-card .stops-h').textContent()).toContain(String(all));
    expect(await page.locator('#trip-card .stops li.next').count()).toBe(1);
    expect(await page.locator('#trip-card .stops li.stop.first').count()).toBe(1);
    expect(await page.locator('#trip-card .stops li.stop.last').count()).toBe(1);
    expect(await page.locator('#trip-card .stop-gap').count()).toBeGreaterThan(0);
    await page.close();
  });

  it('one tap opens every stop (each once, in order, passed then next then upcoming), another folds them again', async () => {
    const page = await open19();
    await page.locator('#trip-card .stops-toggle').click();
    await expect.poll(() => page.locator('#trip-card .stops li.stop').count()).toBe(await page.evaluate(() => (window as any).__app.stationLngLats().length));
    const states = await page.locator('#trip-card .stops li.stop').evaluateAll((els) => els.map((e) => ['passed', 'next', 'upcoming'].findIndex((c) => e.classList.contains(c))));
    expect(states).toEqual([...states].sort((a, b) => a - b));
    expect(states.every((x) => x >= 0)).toBe(true);
    expect(await page.locator('#trip-card .stop-gap').count()).toBe(0);
    expect(await page.locator('#trip-card .stops-toggle').getAttribute('aria-expanded')).toBe('true');
    expect((await times(page)).every((t) => /^\d{1,2}:\d{2}$/.test(t))).toBe(true);
    await page.waitForTimeout(1300); // the once-a-second redraw must not fold it again
    expect(await page.locator('#trip-card .stops-toggle').getAttribute('aria-expanded')).toBe('true');
    await page.locator('#trip-card .stops-toggle').click();
    await expect.poll(() => page.locator('#trip-card .stop-gap').count()).toBeGreaterThan(0);
    await page.close();
  });

  it('a folded stretch ("N stops") opens the list too', async () => {
    const page = await open19();
    await page.locator('#trip-card .stop-gap button').first().click();
    await expect.poll(() => page.locator('#trip-card .stop-gap').count()).toBe(0);
    await page.close();
  });

  it('another train starts folded again', async () => {
    const page = await open19();
    await page.locator('#trip-card .stops-toggle').click();
    await expect.poll(() => page.locator('#trip-card .stop-gap').count()).toBe(0);
    await page.click('#back');
    await page.evaluate(() => (location.hash = '#trip=tokaido-down-1220'));
    await page.locator('#trip-card .stops li.stop').first().waitFor();
    expect(await page.locator('#trip-card .stop-gap').count()).toBeGreaterThan(0);
    await page.close();
  });

  it('is readable: the text is not the colour of its background', async () => {
    const page = await open19();
    await page.locator('#trip-card .stops li.stop').first().waitFor();
    await page.locator('#trip-card .stops-toggle').click();
    const c = await page.evaluate(() => {
      const lum = (rgb: string) => {
        const [r, g, b] = (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => { const x = Number(v) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const bg = lum('rgb(14, 18, 27)'); // the panel is dark glass
      const ratio = (el: Element | null) => (el ? (Math.max(lum(getComputedStyle(el).color), bg) + 0.05) / (Math.min(lum(getComputedStyle(el).color), bg) + 0.05) : 99);
      return ['passed', 'next', 'upcoming'].map((k) => ratio(document.querySelector(`#trip-card .stops li.${k} .nm`))).concat([ratio(document.querySelector('#trip-card .stops-toggle')), ratio(document.querySelector('#trip-card .stop-gap button'))]);
    });
    for (const ratio of c) expect(ratio).toBeGreaterThan(2.5);
    await page.close();
  });

  it('clicking a stop (or pressing Enter on it) moves the map there', async () => {
    const page = await open19();
    const last = page.locator('#trip-card .stops li.stop').last();
    await last.waitFor();
    const centre = () => page.evaluate(() => JSON.stringify((window as any).__app.map.getCenter()));
    const before = await centre();
    await last.click();
    await expect.poll(centre, { timeout: 6000 }).not.toBe(before);
    const mid = await centre();
    await page.locator('#trip-card .stops li.stop').first().focus();
    await page.keyboard.press('Enter');
    await expect.poll(centre, { timeout: 6000 }).not.toBe(mid);
    expect(page.errors).toEqual([]);
    await page.close();
  });

  it('follows the language', async () => {
    const page = await open19();
    await page.locator('#trip-card .stops li.stop').first().waitFor();
    const ja = await page.locator('#trip-card .stops li.stop .nm').first().textContent();
    await page.click('#lang [data-lang=en]');
    await expect.poll(() => page.locator('#trip-card .stops-h').textContent()).toMatch(/Stops.*Show all \d+ stops/);
    const en = await page.locator('#trip-card .stops li.stop .nm').first().textContent();
    expect(en).not.toBe(ja);
    expect(en).toMatch(/^[\x20-\x7e]+$/);
    await page.click('#lang [data-lang=zh]');
    await expect.poll(() => page.locator('#trip-card .stops-h').textContent()).toMatch(/显示全部/);
    await page.close();
  });

  it('a delay moves every clock time by that many minutes, and reset puts them back', async () => {
    const page = await open19();
    await page.locator('#trip-card .stops li.stop').first().waitFor();
    const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h! * 60 + m!; };
    const before = (await times(page)).map(mins);
    await page.click('[data-delay="+5"]');
    await expect.poll(async () => (await times(page)).map(mins)[0]).toBe(before[0]! + 5);
    expect((await times(page)).map(mins)).toEqual(before.map((m) => m + 5));
    await page.click('[data-delay="reset"]');
    await expect.poll(async () => (await times(page)).map(mins)).toEqual(before);
    await page.close();
  });
});

describe('one scroll, not boxes inside boxes', () => {
  const scrollers = (page: Page) =>
    page.evaluate(() => {
      const out: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>('#panel *')) {
        const o = getComputedStyle(el).overflowY;
        if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1 && el.offsetParent !== null) out.push(el.id ? `#${el.id}` : el.className);
      }
      return out;
    });

  it('with a train open and every stop shown, only the panel body scrolls', async () => {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 640 }, { width: 390, height: 780 }]) {
      const page = await open('#trip=tokaido-down-1430', NOW, undefined, 'ja-JP', { viewport });
      await page.locator('#trip-card .stops-toggle').click();
      await page.locator('#trip-card .stops li.stop').nth(10).waitFor();
      const s = await scrollers(page);
      expect(s.length, JSON.stringify({ viewport, s })).toBeLessThanOrEqual(1);
      if (s.length === 1) expect(s[0]).toBe('#panel-body');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.close();
    }
  });

  it('the stop list itself never scrolls', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW, undefined, 'ja-JP', { viewport: { width: 1280, height: 640 } });
    await page.locator('#trip-card .stops-toggle').click();
    const r = await page.evaluate(() => { const l = document.querySelector('#trip-card .stops') as HTMLElement; return { s: l.scrollHeight, c: l.clientHeight, o: getComputedStyle(l).overflowY }; });
    expect(r.s).toBeLessThanOrEqual(r.c + 1);
    expect(r.o).toBe('visible');
    await page.close();
  });

  it('a long station board scrolls in the panel body too, and the clock stays on screen above it', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { viewport: { width: 1280, height: 640 } });
    await openBoard(page, '東京');
    await page.click('#board-body [data-more]');
    const s = await scrollers(page);
    expect(s).toEqual(['#panel-body']);
    await page.evaluate(() => { const b = document.getElementById('panel-body')!; b.scrollTop = b.scrollHeight; });
    const c = await page.evaluate(() => document.getElementById('clock-btn')!.getBoundingClientRect().top);
    expect(c).toBeGreaterThanOrEqual(0);
    await page.close();
  });
});

describe('the panel keeps out of the way', () => {
  it('on a desktop it is only as tall as its content, so a short panel leaves the map free below it', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { viewport: { width: 1440, height: 1100 } });
    const box = () => page.evaluate(() => { const r = document.getElementById('panel')!.getBoundingClientRect(); return { h: r.height, bottom: r.bottom, vh: window.innerHeight }; });
    const idle = await box();
    expect(idle.bottom).toBeLessThan(idle.vh - 200); // nothing chosen yet: plenty of the map is free below the panel
    await page.evaluate(() => (location.hash = '#trip=tokaido-down-1430'));
    await page.locator('#trip-card .stops-toggle').click();
    await page.locator('#trip-card .stops li.stop').nth(10).waitFor();
    const full = await box();
    expect(full.h).toBeGreaterThan(idle.h); // it grows with what it shows...
    expect(full.bottom).toBeLessThanOrEqual(full.vh - 16 + 1); // ...but never past the bottom margin
    await page.close();
  });

  it('the camera keeps clear of the side panel on a desktop', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { viewport: { width: 1440, height: 900 } });
    const pad = await page.evaluate(() => ({ p: (window as any).__app.padding(), right: document.getElementById('panel')!.getBoundingClientRect().right }));
    expect(pad.p.left).toBe(Math.round(pad.right));
    expect(pad.p.bottom).toBe(0);
    await page.close();
  });

  it('a train that is selected is centred in the part of the map the panel does not cover (desktop)', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { viewport: { width: 1440, height: 900 } });
    await page.evaluate(() => (location.hash = '#trip=tokaido-down-1430'));
    await page.waitForSelector('#trip-card .trip');
    const off = () => page.evaluate(() => {
      const a = (window as any).__app;
      const t = a.meLngLat();
      const p = a.map.project([t.lng, t.lat]);
      const right = document.getElementById('panel')!.getBoundingClientRect().right;
      return { dx: Math.abs(p.x - (right + window.innerWidth) / 2), canvasMiddle: window.innerWidth / 2, middleOfVisible: (right + window.innerWidth) / 2 };
    });
    expect((await off()).middleOfVisible - (await off()).canvasMiddle).toBeGreaterThan(100); // the two middles really are far apart
    await expect.poll(async () => (await off()).dx, { timeout: 10000 }).toBeLessThan(30);
    await page.close();
  });

  it('on a phone the camera keeps clear of the bottom sheet, and follows it when it is folded', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { viewport: { width: 390, height: 780 } });
    const open_ = await page.evaluate(() => ({ p: (window as any).__app.padding(), top: document.getElementById('panel')!.getBoundingClientRect().top }));
    expect(open_.p.bottom).toBe(Math.round(780 - open_.top));
    expect(open_.p.left).toBe(0);
    await page.click('#panel .sheet-handle');
    await expect.poll(() => page.evaluate(() => (window as any).__app.padding().bottom)).toBeLessThan(open_.p.bottom);
    await page.close();
  });

  it('a train that is selected on a phone is centred in the map above the sheet, not behind it', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { viewport: { width: 390, height: 780 } });
    await page.evaluate(() => (location.hash = '#trip=tokaido-down-1430'));
    await page.waitForSelector('#trip-card .trip');
    const off = () => page.evaluate(() => {
      const a = (window as any).__app;
      const t = a.meLngLat();
      const p = a.map.project([t.lng, t.lat]);
      const top = document.getElementById('panel')!.getBoundingClientRect().top;
      const visibleMiddle = (110 + top) / 2;
      return { dy: Math.abs(p.y - visibleMiddle), gap: Math.abs(window.innerHeight / 2 - visibleMiddle), above: p.y < top };
    });
    expect((await off()).gap).toBeGreaterThan(40); // the two middles really are apart
    await expect.poll(async () => (await off()).dy, { timeout: 10000 }).toBeLessThan(30);
    expect((await off()).above).toBe(true);
    await page.close();
  });
});

describe('the operator\'s words in the alert', () => {
  it('a line notice shows its text in the trip card, readable, in the original language', async () => {
    const text = '地震災害の影響で、下り線の一部列車に運転変更が出ています。';
    const status = { source: 'operation info', updatedAt: '2026-11-25T05:40:00Z', lines: [{ line: 'tokaido', kind: 'delay', detail: text }] };
    const page = await open('#trip=tokaido-down-1430', NOW, status);
    const d = page.locator('#disruption .alert-detail');
    await d.waitFor();
    expect(await d.textContent()).toBe(text);
    expect(await page.locator('#disruption .alert b').textContent()).toBeTruthy();
    const fits = await page.evaluate(() => { const e = document.querySelector('#disruption .alert-detail') as HTMLElement; return e.scrollWidth <= e.clientWidth + 1; });
    expect(fits).toBe(true);
    await page.click('#lang [data-lang=en]');
    expect(await d.textContent()).toBe(text); // not translated, and not lost
    await page.close();
  });
});

describe('the data on a separate site', () => {
  const PORT2 = PORT + 1;
  const DATA = 'https://data.example.test';
  let server2: ChildProcess;

  beforeAll(async () => {
    server2 = spawn('npx', ['vite', '--port', String(PORT2), '--strictPort', '--bypass-lock'], // Vite 8 refuses a second dev server for the same project unless told otherwise
       { stdio: 'ignore', env: { ...process.env, VITE_DATA_URL: DATA } });
    for (let i = 0; i < 80; i++) {
      try {
        if ((await fetch(`http://localhost:${PORT2}/`)).ok) return;
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('second dev server did not start');
  });
  afterAll(() => void server2?.kill());

  it('reads the timetable, its network and the status from there, and nothing from the page\'s own folder', async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const asked: string[] = [];
    page.on('request', (r) => asked.push(r.url()));
    const cors = { 'access-control-allow-origin': '*' };
    await page.route(/tiles\.openfreemap\.org\/styles\//, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#080b12' } }] }) }));
    await page.route(`${DATA}/timetable.json`, (r) => r.fulfill({ contentType: 'application/json', headers: cors, body: FIXTURE_TT }));
    await page.route(`${DATA}/pre-timetable.json`, (r) => r.fulfill({ status: 404, headers: cors, body: 'no' }));
    await page.route(`${DATA}/network.json`, (r) => r.fulfill({ contentType: 'application/json', headers: cors, body: readFileSync('public/data/network.json', 'utf8') }));
    await page.route(`${DATA}/pre-network.json`, (r) => r.fulfill({ status: 404, headers: cors, body: 'no' }));
    await page.route(`${DATA}/status.json`, (r) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ source: 'test', updatedAt: '2026-11-25T05:40:00Z', lines: [{ line: 'tokaido', kind: 'delay', detail: 'from the data site' }] }) }));
    await page.route(`${DATA}/delays.json`, (r) => r.fulfill({ status: 404, headers: cors, body: 'no' }));
    await page.clock.setFixedTime(NOW);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://localhost:${PORT2}/#trip=tokaido-down-1430`);
    await page.waitForSelector('#trip-card .trip');
    await expect.poll(() => page.locator('#disruption .alert-detail').textContent(), { timeout: 8000 }).toBe('from the data site'); // the status came from there too
    expect(asked.some((u) => u === `${DATA}/timetable.json`)).toBe(true);
    expect(asked.some((u) => u === `${DATA}/pre-timetable.json`)).toBe(true); // both files are read, and the one for today is used
    expect(asked.some((u) => u === `${DATA}/network.json`)).toBe(true); // the network the timetable was made with
    expect(asked.filter((u) => u.startsWith(`http://localhost:${PORT2}/data/`))).toEqual([]); // the sample next to the page is not used
    expect(errors).toEqual([]);
    await page.close();
  });
});

describe('a page that stays open follows the data', () => {
  const EMPTY = { source: 'operation info', updatedAt: '2026-11-25T05:40:00Z', lines: [] };
  const withDelay = (detail: string) => ({ source: 'operation info', updatedAt: '2026-11-25T05:44:00Z', lines: [{ line: 'tokaido', kind: 'delay', detail, at: '2026-11-25T05:30:00Z' }] });
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: typeof body === 'string' ? body : JSON.stringify(body) });
  /** Tell the page its tab is in front again (what happens when someone comes back to it) and wait for the files to be read. */
  async function comeBack(page: Page) {
    const read = page.waitForResponse((r) => r.url().endsWith('/data/status.json'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await read;
  }
  const mark = (page: Page) => page.evaluate(() => ((window as any).__kept = 1));
  const marked = (page: Page) => page.evaluate(() => (window as any).__kept === 1);

  it('a changed status is shown without reloading the page', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW, EMPTY);
    expect(await page.locator('#disruption .alert-detail').count()).toBe(0);
    await mark(page);
    await page.route('**/data/status.json', (r) => r.fulfill(json(withDelay('a new notice'))));
    await comeBack(page);
    await expect.poll(() => page.locator('#disruption .alert-detail').textContent(), { timeout: 8000 }).toContain('a new notice');
    expect(await marked(page)).toBe(true); // the same page: nothing was lost
    await page.close();
  });

  it('nothing is done when nothing has changed, and a status that cannot be read does not clear the one shown', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW, withDelay('still here') as StatusBody);
    await page.locator('#disruption .alert-detail').waitFor();
    await mark(page);
    await comeBack(page); // the same files again
    expect(await marked(page)).toBe(true);
    await page.route('**/data/status.json', (r) => r.fulfill(json('down', 500)));
    await comeBack(page);
    await page.waitForTimeout(400);
    expect(await marked(page)).toBe(true);
    expect(await page.locator('#disruption .alert-detail').textContent()).toContain('still here');
    expect(errorsOf(page)).toEqual([]);
    await page.close();
  });

  it('a timetable published meanwhile reloads the page, and the open train is still open', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW);
    await mark(page);
    const newer = { ...JSON.parse(FIXTURE_TT), updatedAt: '2026-11-25T05:44:00.000Z' };
    await page.route('**/data/timetable.json', (r) => r.fulfill(json(newer)));
    await comeBack(page);
    await expect.poll(() => marked(page), { timeout: 8000 }).toBe(false); // reloaded
    await page.waitForSelector('#trip-card .trip');
    await page.close();
  });

  it('a page left open past midnight (JST) reloads, so the new day is worked out again', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW);
    await mark(page);
    await page.clock.setFixedTime(new Date('2026-11-25T15:05:00Z')); // 00:05 on the 26th in Japan
    await comeBack(page);
    await expect.poll(() => marked(page), { timeout: 8000 }).toBe(false);
    await page.close();
  });

  it('does it only when the tab is in front', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW);
    let asked = 0;
    page.on('request', (r) => r.url().endsWith('/data/status.json') && asked++);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange')); // the tab goes to the back: nothing to look at
    });
    await page.waitForTimeout(600);
    expect(asked).toBe(0);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(() => asked, { timeout: 8000 }).toBe(1); // back in front: looked once
    await page.close();
  });
});

describe('when the data cannot be loaded at all', () => {
  async function broken(lang: string) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, locale: lang });
    await page.route(/tiles\.openfreemap\.org\/styles\//, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 8, sources: {}, layers: [] }) }));
    await page.route('**/data/timetable.json', (r) => r.fulfill({ status: 500, body: 'down' }));
    await page.route('**/data/pre-timetable.json', (r) => r.fulfill({ status: 404, body: 'no' }));
    await page.goto(URL_);
    await page.waitForSelector('#startup-error');
    return page;
  }

  it('says so, in the visitor\'s language, instead of an empty page', async () => {
    for (const [locale, word] of [['ja-JP', '読み込めませんでした'], ['en-US', 'could not be loaded'], ['zh-CN', '无法加载']] as const) {
      const page = await broken(locale);
      expect(await page.locator('#startup-error').textContent()).toContain(word);
      await page.close();
    }
  });

  it('has a button that tries again', async () => {
    const page = await broken('en-US');
    await page.evaluate(() => ((window as any).__kept = 1));
    await page.route('**/data/timetable.json', (r) => r.fulfill({ contentType: 'application/json', body: FIXTURE_TT })); // the data is back
    await page.click('#startup-reload');
    await page.waitForSelector('#filter .chip', { state: 'attached', timeout: 15000 });
    expect(await page.locator('#startup-error').count()).toBe(0);
    await page.close();
  });
});

describe('small things that were missing', () => {
  it('the alert box is announced politely and is not rebuilt on every tick', async () => {
    const page = await open('#trip=tokaido-down-1430', NOW, { source: 'operation info', updatedAt: '2026-11-25T05:44:00Z', lines: [{ line: 'tokaido', kind: 'delay', detail: 'text', at: '2026-11-25T05:30:00Z' }] } as StatusBody);
    const box = page.locator('#disruption');
    expect(await box.getAttribute('role')).toBe('status');
    expect(await box.getAttribute('aria-live')).toBe('polite');
    await box.locator('.alert-detail').waitFor();
    await page.evaluate(() => ((document.querySelector('#disruption .alert-detail') as HTMLElement).dataset.same = '1'));
    await page.waitForTimeout(900); // several ticks
    expect(await page.locator('#disruption .alert-detail[data-same="1"]').count()).toBe(1);
    await page.close();
  });

  it('a station board follows the clock: the next minute, the times count down', async () => {
    const page = await open();
    await openBoard(page, '東京');
    const firstRow = () => page.locator('#board-body .dep >> nth=0').textContent();
    const before = await firstRow();
    await page.clock.setFixedTime(new Date(NOW.getTime() + 60_000));
    await expect.poll(firstRow, { timeout: 4000 }).not.toBe(before);
    await page.close();
  });

  it('keyboard focus stays on the same control when the panel is redrawn', async () => {
    const page = await open();
    await openBoard(page, '東京');
    const id = await page.locator('#board-body .dep >> nth=1').getAttribute('data-train');
    await page.locator('#board-body .dep >> nth=1').focus();
    await page.clock.setFixedTime(new Date(NOW.getTime() + 60_000)); // the board is drawn again
    await expect.poll(() => page.locator('#board-body .dep >> nth=0').textContent(), { timeout: 4000 }).toContain('あと');
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.train)).toBe(id);
    await page.keyboard.press('Enter');
    await page.waitForSelector('#trip-card .trip');
    await page.locator('#delay-box [data-delay="+1"]').focus();
    await page.keyboard.press('Enter'); // the delay box is drawn again with the new value
    await expect.poll(() => page.locator('#delay-box .delay-v').textContent()).toContain('1');
    expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.delay)).toBe('+1');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.locator('#delay-box .delay-v').textContent()).toContain('2');
    await page.close();
  });

  it('the clock is a real button: Enter and Space open and close the time controls', async () => {
    const page = await open('', NOW, undefined, 'ja-JP', { viewport: { width: 390, height: 780 } });
    const c = page.locator('#clock-btn');
    expect(await c.evaluate((e) => e.tagName)).toBe('BUTTON');
    await c.focus();
    await page.keyboard.press('Enter');
    expect(await c.getAttribute('aria-expanded')).toBe('true');
    expect(await page.locator('#timebar').isVisible()).toBe(true);
    await page.keyboard.press('Space');
    expect(await c.getAttribute('aria-expanded')).toBe('false');
    expect(await page.locator('#timebar').isHidden()).toBe(true);
    await page.close();
  });

  it('choosing a line fits the whole line into the part of the map the panel leaves', async () => {
    const page = await open();
    await page.click('#filter [data-line=tohoku]');
    await page.waitForFunction(() => !(window as any).__app.map.isMoving(), null, { timeout: 8000 });
    await page.waitForTimeout(1500);
    await expect.poll(() => page.evaluate(() => !(window as any).__app.map.isMoving()), { timeout: 8000 }).toBe(true);
    const r = await page.evaluate(async () => {
      const app = (window as any).__app;
      const panel = document.getElementById('panel')!.getBoundingClientRect();
      const box = document.getElementById('map')!.getBoundingClientRect();
      const net = await (await fetch('/data/network.json')).json();
      const path: [number, number][] = net.lines.find((l: any) => l.id === 'tohoku').path;
      const xs = path.map((p) => app.map.project(p).x + box.left);
      return { n: xs.length, minX: Math.min(...xs), midX: (Math.min(...xs) + Math.max(...xs)) / 2, panelRight: panel.right, width: box.right };
    });
    expect(r.n).toBeGreaterThan(10);
    expect(r.minX).toBeGreaterThanOrEqual(r.panelRight - 1); // no point of the line is behind the panel
    expect(Math.abs(r.midX - (r.panelRight + r.width) / 2)).toBeLessThan(20); // and the line is centred in the part that is left
    await page.close();
  });
});

describe('tunnels and viaducts', () => {
  // Two neighbouring stations of the Tokaido line whose midpoint is inside a tunnel, and two whose midpoint is on a viaduct (from the
  // sample network file, which is a real one). A train between them is half way at the middle of its run: at NOW (14:45:00).
  const net = JSON.parse(readFileSync('public/data/network.json', 'utf8')) as { lines: { id: string; stations: { name: string; dist: number }[]; tunnels?: [number, number][]; viaducts?: [number, number][] }[] };
  const tokaido = net.lines.find((l) => l.id === 'tokaido')!;
  const inside = (rs: [number, number][] | undefined, d: number) => (rs ?? []).some((r) => d >= r[0] && d <= r[1]);
  const pairWhere = (want: 'tunnel' | 'viaduct') => {
    for (let i = 0; i + 1 < tokaido.stations.length; i++) {
      const a = tokaido.stations[i]!;
      const b = tokaido.stations[i + 1]!;
      const mid = (a.dist + b.dist) / 2;
      if (want === 'tunnel' ? inside(tokaido.tunnels, mid) : inside(tokaido.viaducts, mid) && !inside(tokaido.tunnels, mid)) return [a.name, b.name] as const;
    }
    throw new Error(`no ${want} between two stations`);
  };
  const runs = (id: string, from: string, to: string) => ({ id, line: 'tokaido', dir: 'down', name: id, kind: 'hikari', no: '999', days: '毎日', stops: [{ station: from, arr: 52800, dep: 52800 }, { station: to, arr: 53400, dep: 53400 }] });
  const withRuns = () => JSON.stringify({ ...JSON.parse(FIXTURE_TT), trains: [...JSON.parse(FIXTURE_TT).trains, runs('tanna', ...pairWhere('tunnel')), runs('viaduct', ...pairWhere('viaduct'))] });

  it('the lines are drawn in stretches: a tunnel dashed, the rest solid', async () => {
    const page = await open();
    await expect.poll(() => page.evaluate(() => (window as any).__app.map.querySourceFeatures('lines').length), { timeout: 8000 }).toBeGreaterThan(0);
    const r = await page.evaluate(() => {
      const map = (window as any).__app.map;
      const places = new Set<string>(map.querySourceFeatures('lines').map((f: any) => f.properties.place));
      return { places: [...places].sort(), layers: ['lines', 'lines-tunnel', 'lines-glow', 'route-tunnel', 'body', 'body-tunnel'].map((id) => !!map.getLayer(id)), dash: map.getPaintProperty('lines-tunnel', 'line-dasharray') };
    });
    expect(r.places).toEqual(expect.arrayContaining(['ground', 'tunnel']));
    expect(r.layers).toEqual([true, true, true, true, true, true]);
    expect(r.dash).toBeTruthy();
    expect(errorsOf(page)).toEqual([]);
    await page.close();
  });

  it('a train inside a tunnel says so in its card and its cars are drawn faint', async () => {
    const page = await open('#trip=tanna', NOW, undefined, 'ja-JP', { timetable: withRuns() });
    await page.waitForSelector('#trip-card .place-tunnel');
    expect(await page.locator('#trip-card .place-tunnel').textContent()).toBe('トンネル内');
    await expect.poll(() => page.evaluate(() => (window as any).__app.bodyFeatures()?.features.some((f: any) => f.properties.under) ?? false), { timeout: 8000 }).toBe(true);
    const faint = await page.evaluate(() => (window as any).__app.map.getPaintProperty('body-tunnel', 'fill-extrusion-opacity'));
    expect(faint).toBeLessThan(0.5);
    await page.click('#lang [data-lang=en]');
    expect(await page.locator('#trip-card .place-tunnel').textContent()).toBe('In a tunnel');
    await page.close();
  });

  it('a train on a viaduct says so, and its cars are drawn as on the ground', async () => {
    const page = await open('#trip=viaduct', NOW, undefined, 'ja-JP', { timetable: withRuns() });
    await page.waitForSelector('#trip-card .place-viaduct');
    expect(await page.locator('#trip-card .place-viaduct').textContent()).toBe('高架');
    await expect.poll(() => page.evaluate(() => (window as any).__app.bodyFeatures()?.features.length ?? 0), { timeout: 8000 }).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as any).__app.bodyFeatures().features.some((f: any) => f.properties.under))).toBe(false);
    await page.close();
  });

  it('the picked train\'s own route is drawn in stretches too, and the legend is on the page in each language', async () => {
    const page = await open('#trip=tanna', NOW, undefined, 'ja-JP', { timetable: withRuns() });
    await page.waitForSelector('#trip-card .trip');
    const placesOf = () => page.evaluate(() => [...new Set((window as any).__app.map.querySourceFeatures('route').map((f: any) => f.properties.place))].sort());
    await expect.poll(placesOf, { timeout: 8000 }).toContain('tunnel');
    // and the dashed layer really shows it (the train is inside the tunnel, so the middle of the map is that stretch)
    await expect.poll(() => page.evaluate(() => (window as any).__app.map.queryRenderedFeatures(undefined, { layers: ['route-tunnel'] }).length), { timeout: 12000 }).toBeGreaterThan(0);
    expect(await page.locator('#legend').textContent()).toContain('トンネル');
    await page.click('#lang [data-lang=en]');
    expect(await page.locator('#legend').textContent()).toContain('Tunnel');
    await page.click('#lang [data-lang=zh]');
    expect(await page.locator('#legend').textContent()).toContain('隧道');
    await page.close();
  });
});
