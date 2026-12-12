import { describe, expect, it } from 'vitest';
import { HALTED_COLOR, fleetGeoJSON, fleetLabel, fleetSnapshot, fleetSummary, nearestTrains, trainTag } from '../src/fleet';
import { setLang } from '../src/i18n';
import { renderTrainTag } from '../src/view';
import { indexLine } from '../src/position';
import type { StatusFile, Timetable } from '../src/types';
import { fixtureLine, fixtureTrain, fixtureUpTrain } from './fixtures';

const idxL = indexLine(fixtureLine());
const idxM = indexLine({ ...fixtureLine(), id: 'M', name: 'もの新幹線', color: '#00ff00' });
const indices = new Map([['L', idxL], ['M', idxM]]);

// 14:45 JST = 53100 s. Fixture trains run 1000..2000 s, so build ones that are in service at 53100.
const NOW = new Date('2026-11-25T05:45:00Z');
const NOW_SEC = 14 * 3600 + 45 * 60;
const run = (id: string, line: string, dep: number, dir: 'down' | 'up' = 'down') => {
  const base = dir === 'down' ? fixtureTrain() : fixtureUpTrain();
  return { ...base, id, line, dir, stops: base.stops.map((s) => ({ ...s, arr: s.arr - 1000 + dep, dep: s.dep - 1000 + dep })) };
};

const tt = (trains: Timetable['trains']): Timetable => ({ source: 's', updatedAt: '', illustrative: true, trains });
const status = (lines: StatusFile['lines'], updatedAt = '2026-11-25T05:40:00Z'): StatusFile => ({ source: 's', updatedAt, lines });
const none = status([]);

describe('fleetSnapshot', () => {
  it('lists only the trains in service right now', () => {
    const s = fleetSnapshot(tt([run('a', 'L', NOW_SEC - 300), run('past', 'L', NOW_SEC - 5000), run('future', 'L', NOW_SEC + 5000)]), indices, none, NOW);
    expect(s.trains.map((t) => t.train.id)).toEqual(['a']);
    expect(s.moving).toBe(1);
    expect(s.halted).toBe(0);
    expect(s.unknown).toBe(0);
  });

  it('is empty when nothing is running', () => {
    const s = fleetSnapshot(tt([]), indices, none, NOW);
    expect(s.trains).toEqual([]);
    expect(s.moving).toBe(0);
  });

  it('puts each train at the position the timetable gives it', () => {
    const s = fleetSnapshot(tt([run('a', 'L', NOW_SEC - 250)]), indices, none, NOW);
    const p = s.trains[0]!.pos;
    expect(p.state).toBe('running');
    expect(p.lat).toBeCloseTo(35, 6);
    expect(p.lng).toBeGreaterThan(139);
    expect(p.lng).toBeLessThan(139.5);
  });

  it('moves every train forward as time passes', () => {
    const t = tt([run('a', 'L', NOW_SEC - 300)]);
    const a = fleetSnapshot(t, indices, none, NOW).trains[0]!.pos.dist;
    const b = fleetSnapshot(t, indices, none, new Date(NOW.getTime() + 60_000)).trains[0]!.pos.dist;
    expect(b).toBeGreaterThan(a);
  });

  it('includes trains of both directions and different lines', () => {
    const s = fleetSnapshot(tt([run('d', 'L', NOW_SEC - 300), run('u', 'L', NOW_SEC - 300, 'up'), run('m', 'M', NOW_SEC - 300)]), indices, none, NOW);
    expect(s.trains).toHaveLength(3);
  });

  it('can be limited to one line', () => {
    const t = tt([run('l', 'L', NOW_SEC - 300), run('m', 'M', NOW_SEC - 300)]);
    expect(fleetSnapshot(t, indices, none, NOW, 'M').trains.map((x) => x.train.id)).toEqual(['m']);
    expect(fleetSnapshot(t, indices, none, NOW, null).trains).toHaveLength(2);
  });

  it('skips trains of a line it knows nothing about', () => {
    expect(fleetSnapshot(tt([run('x', 'Z', NOW_SEC - 300)]), indices, none, NOW).trains).toEqual([]);
  });

  describe('suspended lines', () => {
    const since = '2026-11-25T05:35:00Z'; // 14:35 JST, ten minutes before NOW
    const susp = (extra: Record<string, unknown> = {}) => status([{ line: 'L', kind: 'suspended', ...extra }]);
    const sinceSec = NOW_SEC - 600;

    it('freezes a train where it was when the suspension began', () => {
      const t = tt([run('a', 'L', NOW_SEC - 700)]); // left 100 s before the suspension
      const s = fleetSnapshot(t, indices, susp({ since }), NOW);
      expect(s.halted).toBe(1);
      expect(s.moving).toBe(0);
      const frozen = s.trains[0]!;
      expect(frozen.halted).toBe(true);
      const at = fleetSnapshot(t, indices, none, new Date(NOW.getTime() - 600_000)).trains[0]!;
      expect(frozen.pos.dist).toBe(at.pos.dist);
    });

    it('does not move frozen trains as time passes', () => {
      const t = tt([run('a', 'L', NOW_SEC - 700)]);
      const a = fleetSnapshot(t, indices, susp({ since }), NOW).trains[0]!.pos.dist;
      const b = fleetSnapshot(t, indices, susp({ since }), new Date(NOW.getTime() + 120_000)).trains[0]!.pos.dist;
      expect(b).toBe(a);
    });

    it('leaves out trains that had not left when the suspension began', () => {
      const t = tt([run('late', 'L', sinceSec + 60)]);
      expect(fleetSnapshot(t, indices, susp({ since }), NOW).trains).toEqual([]);
    });

    it('counts, but does not draw, trains whose stopping place is unknown', () => {
      const t = tt([run('a', 'L', NOW_SEC - 700), run('b', 'L', NOW_SEC - 100)]);
      const s = fleetSnapshot(t, indices, susp(), NOW);
      expect(s.trains).toEqual([]);
      expect(s.unknown).toBe(2);
    });

    it('does not count out-of-service trains as unknown', () => {
      const t = tt([run('past', 'L', NOW_SEC - 9000)]);
      expect(fleetSnapshot(t, indices, susp(), NOW).unknown).toBe(0);
    });

    it('only affects the suspended line', () => {
      const t = tt([run('l', 'L', NOW_SEC - 700), run('m', 'M', NOW_SEC - 300)]);
      const s = fleetSnapshot(t, indices, susp({ since }), NOW);
      expect(s.halted).toBe(1);
      expect(s.moving).toBe(1);
    });

    it('ignores a status file that is too old', () => {
      const t = tt([run('a', 'L', NOW_SEC - 300)]);
      const old = status([{ line: 'L', kind: 'suspended', since }], '2026-11-25T00:00:00Z');
      expect(fleetSnapshot(t, indices, old, NOW).moving).toBe(1);
    });

    it('does not treat a mere delay as a suspension', () => {
      const t = tt([run('a', 'L', NOW_SEC - 300)]);
      expect(fleetSnapshot(t, indices, status([{ line: 'L', kind: 'delay' }]), NOW).moving).toBe(1);
    });
  });
});

describe('fleetGeoJSON', () => {
  const t = tt([run('a', 'L', NOW_SEC - 300), run('b', 'M', NOW_SEC - 300)]);
  const snap = fleetSnapshot(t, indices, none, NOW);

  it('makes one point per train at its position', () => {
    const g = fleetGeoJSON(snap);
    expect(g.features).toHaveLength(2);
    expect(g.features[0]!.geometry.coordinates).toEqual([snap.trains[0]!.pos.lng, snap.trains[0]!.pos.lat]);
  });
  it('colours each train by its line and carries what a click needs', () => {
    const f = fleetGeoJSON(snap).features;
    expect(f[0]!.properties).toMatchObject({ id: 'a', line: 'L', color: '#ff0000', halted: false });
    expect(f[1]!.properties).toMatchObject({ id: 'b', line: 'M', color: '#00ff00' });
  });
  it('paints halted trains grey', () => {
    const s = fleetSnapshot(tt([run('a', 'L', NOW_SEC - 700)]), indices, status([{ line: 'L', kind: 'suspended', since: '2026-11-25T05:35:00Z' }]), NOW);
    expect(fleetGeoJSON(s).features[0]!.properties).toMatchObject({ halted: true, color: HALTED_COLOR });
  });
  it('is empty for an empty snapshot', () => {
    expect(fleetGeoJSON(fleetSnapshot(tt([]), indices, none, NOW)).features).toEqual([]);
  });
});

describe('nearestTrains', () => {
  const t = tt([run('far', 'L', NOW_SEC - 100), run('mid', 'L', NOW_SEC - 300), run('near', 'L', NOW_SEC - 500)]);
  const snap = fleetSnapshot(t, indices, none, NOW);
  const centre = { lng: snap.trains.find((x) => x.train.id === 'near')!.pos.lng, lat: 35 };

  it('returns the closest first', () => {
    expect(nearestTrains(snap, centre, 3).map((x) => x.train.id)[0]).toBe('near');
  });
  it('limits how many it returns', () => {
    expect(nearestTrains(snap, centre, 2)).toHaveLength(2);
    expect(nearestTrains(snap, centre, 0)).toEqual([]);
    expect(nearestTrains(snap, centre, -3)).toEqual([]);
    expect(nearestTrains(snap, centre, 99)).toHaveLength(3);
  });
  it('orders by distance', () => {
    const ordered = nearestTrains(snap, { lng: 139, lat: 35 }, 3).map((x) => x.pos.lng);
    expect(ordered).toEqual([...ordered].sort((a, b) => a - b));
  });
  it('does not reorder the snapshot itself', () => {
    const before = snap.trains.map((x) => x.train.id);
    nearestTrains(snap, centre, 3);
    expect(snap.trains.map((x) => x.train.id)).toEqual(before);
  });
});

describe('labels', () => {
  const snap = fleetSnapshot(tt([run('a', 'L', NOW_SEC - 300), run('b', 'M', NOW_SEC - 300)]), indices, none, NOW);

  it('invites the user to show trains when it is off or there is no data', () => {
    expect(fleetLabel(snap, false)).toBe('全列車を表示');
    expect(fleetLabel(null, true)).toBe('全列車を表示');
  });
  it('shows the live count when on', () => {
    expect(fleetLabel(snap, true)).toBe('全列車 2');
  });
  it('summarises moving, halted and unknown trains, omitting zeros', () => {
    expect(fleetSummary({ trains: [], moving: 5, halted: 0, unknown: 0 })).toBe('走行中 5');
    expect(fleetSummary({ trains: [], moving: 5, halted: 2, unknown: 0 })).toBe('走行中 5 ・ 停止 2');
    expect(fleetSummary({ trains: [], moving: 5, halted: 2, unknown: 3 })).toBe('走行中 5 ・ 停止 2 ・ 位置不明 3');
    expect(fleetSummary({ trains: [], moving: 0, halted: 0, unknown: 4 })).toBe('走行中 0 ・ 位置不明 4');
  });
});

describe('trainTag', () => {
  const tagAt = (dep: number, over: Partial<{ halted: boolean; status: StatusFile }> = {}, now = NOW) => {
    const snap = fleetSnapshot(tt([run('a', 'L', dep)]), indices, over.status ?? none, now);
    return trainTag(snap.trains[0]!);
  };
  // run(): A at dep, B arrives dep+500 (leaves dep+560), C at dep+1000.

  it('says which train it is and where it is between two stations', () => {
    const t = tagAt(NOW_SEC - 250);
    expect(t.title).toBe('テスト新幹線 C行き');
    expect(t.phase).toBe('running');
    expect(t.status).toBe('走行中');
    expect(t.where).toBe('A → B を走行中');
    expect(t.next).toMatch(/^次はB · /);
  });
  it('reports a train that is standing in a station', () => {
    const t = tagAt(NOW_SEC - 530); // B at +500, leaves +560
    expect(t.phase).toBe('stopped');
    expect(t.status).toBe('停車中');
    expect(t.where).toBe('Bに停車中');
    expect(t.next).toMatch(/^次はC/);
  });
  it('reports a train just after leaving a station as running', () => {
    expect(tagAt(NOW_SEC - 700).where).toBe('B → C を走行中');
  });
  it('reports a suspended train as halted between stations, with no next stop', () => {
    const status_ = status([{ line: 'L', kind: 'suspended', since: '2026-11-25T05:35:00Z' }]);
    const t = tagAt(NOW_SEC - 700, { status: status_ }); // 100 s into A..B? left 100 s before the suspension
    expect(t.phase).toBe('suspended');
    expect(t.status).toBe('運転見合わせ');
    expect(t.where).toBe('A → B の間で停止');
    expect(t.next).toBeNull();
  });
  it('reports a suspended train that was standing at a station by that station', () => {
    const status_ = status([{ line: 'L', kind: 'suspended', since: '2026-11-25T05:35:00Z' }]);
    expect(tagAt(NOW_SEC - 600 - 530, { status: status_ }).where).toBe('Bに停車中');
  });
  it('speaks the current language', () => {
    setLang('en');
    const t = tagAt(NOW_SEC - 250);
    expect(t.status).toBe('Running');
    expect(t.where).toBe('Running A → B');
    expect(t.next).toMatch(/^Next: B · in /);
    setLang('zh');
    expect(tagAt(NOW_SEC - 250).where).toBe('A → B 运行中');
    setLang('ja');
  });
  it('handles a train past its last stop and one before its first', () => {
    const ft = fleetSnapshot(tt([run('a', 'L', NOW_SEC - 250)]), indices, none, NOW).trains[0]!;
    expect(trainTag({ ...ft, at: NOW_SEC + 5000 }).where).toBe('Cに停車中');
    expect(trainTag({ ...ft, at: NOW_SEC - 400 }).where).toBe('Aに停車中');
  });
});

describe('renderTrainTag', () => {
  const base = { title: 'T', phase: 'running' as const, status: 'S', where: 'W', next: 'N' };
  it('shows title, status, place and next stop', () => {
    const h = renderTrainTag(base, '#123456');
    for (const x of ['T', 'S', 'W', 'N', '--c:#123456']) expect(h).toContain(x);
  });
  it('marks a suspended train and omits the next line when there is none', () => {
    const h = renderTrainTag({ ...base, phase: 'suspended', next: null }, '#000');
    expect(h).toContain('pill bad');
    expect(h).not.toContain('tag-n');
  });
  it('escapes everything', () => {
    const h = renderTrainTag({ ...base, title: '<img onerror=x>', where: '"><script>' }, '#000');
    expect(h).not.toContain('<img');
    expect(h).not.toContain('<script>');
  });
});

describe('through trains', () => {
  const route = { ...fixtureLine(), id: 'L+M', members: ['L', 'M'] };
  const idxR = indexLine(route);
  const idx2 = new Map([['L', idxL], ['M', idxM], ['L+M', idxR]]);
  const through = (id: string) => ({ ...run(id, 'L', NOW_SEC - 300), line: 'L+M', lines: ['L', 'M'] });
  const suspend = (line: string) => status([{ line, kind: 'suspended', since: '2026-11-25T05:35:00Z' }]);

  it('is placed on its route', () => {
    const s = fleetSnapshot(tt([through('x')]), idx2, none, NOW);
    expect(s.trains).toHaveLength(1);
    expect(s.trains[0]!.idx.line.id).toBe('L+M');
  });
  it('shows under either of its lines when a line is chosen', () => {
    const t = tt([through('x')]);
    expect(fleetSnapshot(t, idx2, none, NOW, 'L').trains).toHaveLength(1);
    expect(fleetSnapshot(t, idx2, none, NOW, 'M').trains).toHaveLength(1);
    expect(fleetSnapshot(t, idx2, none, NOW, 'Z').trains).toHaveLength(0);
  });
  it('halts when ANY of its lines is suspended', () => {
    const t = tt([run('x', 'L', NOW_SEC - 700)].map((x) => ({ ...x, line: 'L+M', lines: ['L', 'M'] })));
    expect(fleetSnapshot(t, idx2, suspend('M'), NOW).halted).toBe(1);
    expect(fleetSnapshot(t, idx2, suspend('L'), NOW).halted).toBe(1);
    expect(fleetSnapshot(t, idx2, none, NOW).halted).toBe(0);
  });
  it('keeps trains that share a line but not the other line apart', () => {
    const t = tt([{ ...through('x'), ...run('x', 'L', NOW_SEC - 700), line: 'L+M', lines: ['L', 'M'] }, run('y', 'L', NOW_SEC - 700)]);
    const s = fleetSnapshot(t, idx2, suspend('M'), NOW);
    expect(s.halted).toBe(1); // only the through train touches M
    expect(s.moving).toBe(1);
  });
});

describe('delays', () => {
  const t = tt([run('a', 'L', NOW_SEC - 600), run('b', 'L', NOW_SEC - 600)]);
  const distOf = (s: ReturnType<typeof fleetSnapshot>, id: string) => s.trains.find((x) => x.train.id === id)!.pos.dist;

  it('puts a late train where the timetable had it some minutes ago', () => {
    const late = fleetSnapshot(t, indices, none, NOW, null, (id) => (id === 'a' ? 300 : 0));
    const onTime = fleetSnapshot(t, indices, none, NOW);
    expect(distOf(late, 'a')).toBeLessThan(distOf(onTime, 'a'));
    const back = fleetSnapshot(t, indices, none, new Date(NOW.getTime() - 300_000));
    expect(distOf(late, 'a')).toBe(distOf(back, 'a'));
  });
  it('leaves every other train where it is', () => {
    const late = fleetSnapshot(t, indices, none, NOW, null, (id) => (id === 'a' ? 300 : 0));
    expect(distOf(late, 'b')).toBe(distOf(fleetSnapshot(t, indices, none, NOW), 'b'));
  });
  it('records the delay and the time looked up on each train', () => {
    const s = fleetSnapshot(t, indices, none, NOW, null, (id) => (id === 'a' ? 300 : 0));
    expect(s.trains.find((x) => x.train.id === 'a')).toMatchObject({ delaySec: 300, at: NOW_SEC - 300 });
    expect(s.trains.find((x) => x.train.id === 'b')).toMatchObject({ delaySec: 0, at: NOW_SEC });
  });
  it('keeps a train that is late at the station it has not yet left', () => {
    const waiting = tt([run('w', 'L', NOW_SEC - 100)]); // due to leave 100 s ago
    expect(fleetSnapshot(waiting, indices, none, NOW).trains).toHaveLength(1);
    expect(fleetSnapshot(waiting, indices, none, NOW, null, () => 400).trains).toHaveLength(0); // not yet in service
  });
  it('shifts a frozen train too', () => {
    const since = '2026-11-25T05:35:00Z';
    const sus = status([{ line: 'L', kind: 'suspended', since }]);
    const frozen = fleetSnapshot(tt([run('a', 'L', NOW_SEC - 700)]), indices, sus, NOW, null, () => 60);
    expect(frozen.halted).toBe(1);
    expect(frozen.trains[0]!.at).toBe(NOW_SEC - 600 - 60);
  });
  it('counts a late train on a suspended line with an unknown stop as unknown', () => {
    const s = fleetSnapshot(tt([run('a', 'L', NOW_SEC - 700)]), indices, status([{ line: 'L', kind: 'suspended' }]), NOW, null, () => 60);
    expect(s.unknown).toBe(1);
  });
  it('shows the delayed position in the floating label', () => {
    const s = fleetSnapshot(tt([run('a', 'L', NOW_SEC - 520)]), indices, none, NOW, null, () => 120);
    expect(trainTag(s.trains[0]!).where).toBe('A → B を走行中'); // on time it would already be in station B
  });
});
