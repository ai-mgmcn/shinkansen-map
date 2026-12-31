import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

type Handler = (e: any) => void;

function load(opts: { fetchImpl?: (req: any) => Promise<any>; store?: Map<string, any>; keys?: string[] } = {}) {
  const handlers = new Map<string, Handler>();
  const store = opts.store ?? new Map<string, any>();
  const deleted: string[] = [];
  const k = (r: any): string => (typeof r === 'string' ? r : r.url);
  const cache = {
    match: async (r: any) => store.get(k(r)),
    put: async (r: any, res: any) => void store.set(k(r), res),
    keys: async () => [...store.keys()].map((url) => ({ url })),
    delete: async (r: any) => store.delete(k(r)),
  };
  const self = {
    location: { origin: 'https://app.test' },
    addEventListener: (t: string, h: Handler) => handlers.set(t, h),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => {}) },
  };
  const sandbox = {
    self,
    URL,
    Response: { error: () => 'ERROR' },
    caches: { open: async () => cache, keys: async () => opts.keys ?? [], delete: async (k: string) => void deleted.push(k) },
    fetch: opts.fetchImpl ?? (async () => ({ ok: true, clone() { return this; }, body: 'net' })),
  };
  vm.runInNewContext(readFileSync('public/sw.js', 'utf8'), sandbox);
  const waited: Promise<unknown>[] = [];
  const run = async (url: string, method = 'GET', mode = 'cors') => {
    let out: Promise<any> | undefined;
    handlers.get('fetch')!({ request: { url, method, mode }, respondWith: (p: Promise<any>) => (out = p), waitUntil: (p: Promise<unknown>) => waited.push(p) });
    return out === undefined ? 'not handled' : await out;
  };
  return { handlers, self, store, deleted, run, waited };
}

const res = (body: string, ok = true) => ({ ok, body, clone() { return this; } });

describe('service worker', () => {
  it('takes over immediately on install', () => {
    const { handlers, self } = load();
    handlers.get('install')!({});
    expect(self.skipWaiting).toHaveBeenCalled();
  });

  it('on activate removes old caches and claims the page', async () => {
    const { handlers, self, deleted } = load({ keys: ['shinkansen-v1', 'shinkansen-v0', 'other'] });
    let p: Promise<unknown> = Promise.resolve();
    handlers.get('activate')!({ waitUntil: (x: Promise<unknown>) => (p = x) });
    await p;
    expect(deleted).toEqual(['shinkansen-v0', 'other']);
    expect(self.clients.claim).toHaveBeenCalled();
  });

  it('treats the timetable, network, status and delays files of a separate data site like its own data (network first, offline copy)', async () => {
    let online = true;
    const { run } = load({ fetchImpl: async () => { if (!online) throw new Error('offline'); return { ok: true, clone() { return this; }, body: 'fresh' }; } });
    for (const u of ['timetable', 'pre-timetable', 'network', 'pre-network', 'status', 'delays'].map((n) => `https://data.example.pages.dev/${n}.json`)) {
      online = true;
      expect((await run(u)).body).toBe('fresh');
      online = false;
      expect((await run(u)).body).toBe('fresh'); // the copy kept from the last visit
    }
  });

  it('leaves everything else on another origin alone, even a json file', async () => {
    const { run } = load();
    expect(await run('https://data.example.pages.dev/index.json')).toBe('not handled');
    expect(await run('https://other.example/data/x.json')).toBe('not handled');
    expect(await run('https://data.example.pages.dev/app.js')).toBe('not handled');
  });

  it('ignores non-GET requests and other origins (map tiles)', async () => {
    const { run } = load();
    expect(await run('https://app.test/data/x.json', 'POST')).toBe('not handled');
    expect(await run('https://tiles.openfreemap.org/a.pbf')).toBe('not handled');
  });

  it('data files: network first and remembered', async () => {
    const { run, store } = load({ fetchImpl: async () => res('fresh') });
    expect((await run('https://app.test/data/timetable.json')).body).toBe('fresh');
    expect(store.get('https://app.test/data/timetable.json').body).toBe('fresh');
  });

  it('data files: the last copy is used when offline, and the error shows when there is none', async () => {
    const store = new Map([['https://app.test/data/timetable.json', res('old')]]);
    const offline = load({ store, fetchImpl: async () => { throw new Error('offline'); } });
    expect((await offline.run('https://app.test/data/timetable.json')).body).toBe('old');
    const empty = load({ fetchImpl: async () => { throw new Error('offline'); } });
    await expect(empty.run('https://app.test/data/network.json')).rejects.toThrow('offline');
  });

  it('data files: an error response is not stored', async () => {
    const { run, store } = load({ fetchImpl: async () => res('boom', false) });
    await run('https://app.test/data/status.json');
    expect(store.size).toBe(0);
  });

  it('data files: a 5xx response falls back to the cached copy when present', async () => {
    const store = new Map([['https://app.test/data/status.json', res('cached')]]);
    const failing = load({ store, fetchImpl: async () => ({ ok: false, status: 503, body: 'unavailable', clone() { return this; } }) });
    expect((await failing.run('https://app.test/data/status.json')).body).toBe('cached');
    const empty = load({ fetchImpl: async () => ({ ok: false, status: 503, body: 'unavailable', clone() { return this; } }) });
    expect((await empty.run('https://app.test/data/status.json')).status).toBe(503);
    expect(empty.store.size).toBe(0);
  });

  it('other files: the cached copy is served at once and refreshed', async () => {
    const store = new Map([['https://app.test/assets/a.js', res('cached')]]);
    const { run } = load({ store, fetchImpl: async () => res('newer') });
    expect((await run('https://app.test/assets/a.js')).body).toBe('cached');
    await new Promise((r) => setTimeout(r, 0));
    expect(store.get('https://app.test/assets/a.js')!.body).toBe('newer');
  });

  it('other files: fetched and stored when not cached yet; a failed refresh keeps the old copy', async () => {
    const first = load({ fetchImpl: async () => res('js') });
    expect((await first.run('https://app.test/assets/b.js')).body).toBe('js');
    expect(first.store.size).toBe(1);
    const bad = load({ fetchImpl: async () => res('x', false) });
    expect((await bad.run('https://app.test/assets/c.js')).ok).toBe(false);
    const offline = load({ fetchImpl: async () => { throw new Error('offline'); } });
    expect(await offline.run('https://app.test/assets/d.js')).toBe('ERROR');
  });

  it('keeps the worker alive until the background refresh of a page or script is stored', async () => {
    const { run, waited, store } = load({ fetchImpl: async () => res('new') });
    store.set('https://app.test/assets/a.js', res('old'));
    expect((await run('https://app.test/assets/a.js')).body).toBe('old'); // the cached copy is answered at once
    expect(waited).toHaveLength(1);
    await Promise.all(waited);
    expect(store.get('https://app.test/assets/a.js').body).toBe('new');
  });

  it('keeps one copy of a page whatever its query string', async () => {
    const { run, store } = load({ fetchImpl: async () => res('page') });
    await run('https://app.test/?a=1', 'GET', 'navigate');
    await run('https://app.test/?a=2', 'GET', 'navigate');
    expect([...store.keys()]).toEqual(['https://app.test/']);
    expect((await run('https://app.test/?a=3', 'GET', 'navigate')).body).toBe('page');
  });

  it('does not grow for ever: past a limit the oldest entries are dropped', async () => {
    const { run, store, waited } = load({ fetchImpl: async () => res('x') });
    for (let i = 0; i < 90; i++) await run(`https://app.test/assets/f${i}.js`);
    await Promise.all(waited);
    expect(store.size).toBeLessThanOrEqual(80);
    expect(store.has('https://app.test/assets/f89.js')).toBe(true);
    expect(store.has('https://app.test/assets/f0.js')).toBe(false);
  });
});
