import { describe, expect, it } from 'vitest';
import { indexLine } from '../src/position';
import { departuresFrom, tripInfo, type Departure } from '../src/trip';
import { setLang } from '../src/i18n';
import { formatDistance, renderDelayControl, renderDepartures, renderFreshness, renderLineChips, renderNearby, renderSearchResults, renderSourceNote, renderStationOptions, renderTripCard, speedLabel , renderReportBox } from '../src/view';
import type { NetLine, Timetable } from '../src/types';
import { fixtureLine, fixtureTrain } from './fixtures';

const line = fixtureLine();
const idx = indexLine(line);
const train = fixtureTrain();

describe('renderLineChips', () => {
  const lines = [line, { ...line, id: 'M', name: 'もの新幹線', color: '#00ff00' }];
  it('renders a chip per line with its colour and strips the 新幹線 suffix', () => {
    const html = renderLineChips(lines, null);
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).toContain('--c:#ff0000');
    expect(html).toContain('テスト</button>');
    expect(html).not.toContain('新幹線</button>');
  });
  it('marks only the selected chip', () => {
    const html = renderLineChips(lines, 'M');
    expect(html.match(/class="chip on"/g)).toHaveLength(1);
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
  });
  it('escapes dynamic values', () => {
    const html = renderLineChips([{ ...line, id: '"><x>', name: '<b>', color: '"><y>' }], null);
    expect(html).not.toContain('<x>');
    expect(html).not.toContain('<y>');
    expect(html).toContain('&lt;b&gt;');
  });
});

describe('renderStationOptions', () => {
  it('asks for a line first when none is selected', () => {
    expect(renderStationOptions(undefined, null)).toContain('先に路線を選択');
  });
  it('lists every station and selects the chosen one', () => {
    const html = renderStationOptions(line, 'B');
    expect(html.match(/<option/g)).toHaveLength(4); // placeholder + 3 stations
    expect(html).toContain('value="B" selected');
    expect(html).not.toContain('<option value="" selected>');
  });
  it('selects the placeholder when nothing is chosen', () => {
    expect(renderStationOptions(line, null)).toContain('<option value="" selected>');
  });
  it('escapes station names', () => {
    const l = { ...line, stations: [{ ...line.stations[0]!, name: '<i>' }, line.stations[1]!] };
    expect(renderStationOptions(l, null)).toContain('&lt;i&gt;');
  });
});

describe('renderDepartures', () => {
  const dep = (id: string, depSec: number, stops = train.stops): Departure => ({ train: { ...train, id, stops }, dep: depSec, dest: 'C' });

  it('shows a friendly message when empty', () => {
    expect(renderDepartures([], 0, null)).toContain('列車はありません');
  });
  it('shows a countdown for upcoming trains', () => {
    const html = renderDepartures([dep('t1', 1300)], 1000, null);
    expect(html).toContain('tag soon');
    expect(html).toContain('あと5分');
    expect(html).toContain('C行き');
  });
  it('shows running trains as in service and finished ones as ended', () => {
    expect(renderDepartures([dep('t1', 900)], 1000, null)).toContain('tag live');
    expect(renderDepartures([dep('t1', 900)], 9999, null)).toContain('tag done');
  });
  it('treats a train with no stops as running rather than crashing', () => {
    expect(renderDepartures([dep('t1', 900, [])], 1000, null)).toContain('tag live');
  });
  it('marks the selected train and carries its id and line colour', () => {
    const html = renderDepartures([dep('t1', 1300), dep('t2', 1400)], 1000, 't2', '#123456');
    expect(html.match(/class="dep on"/g)).toHaveLength(1);
    expect(html).toContain('data-train="t2"');
    expect(html).toContain('--c:#123456');
  });
  it('uses the default colour and escapes ids', () => {
    const html = renderDepartures([dep('"><x>', 1300)], 1000, null);
    expect(html).not.toContain('<x>');
    expect(html).toContain('--c:#888');
  });
  it('works with real timetable data', () => {
    const tt: Timetable = { source: 's', updatedAt: '', illustrative: false, trains: [train] };
    expect(renderDepartures(departuresFrom(tt, 'L', 'A'), 500, null)).toContain('0:16'); // 1000 s after midnight
  });
});

describe('renderTripCard: where the train is', () => {
  const run = (l: NetLine) => renderTripCard(tripInfo(train, indexLine(l), 1250)!, l, train.name);
  it('says so while the train is in a tunnel or on a viaduct, and nothing on the ground', () => {
    expect(run({ ...line, tunnels: [[0, line.length]] })).toContain('class="place place-tunnel">トンネル内');
    expect(run({ ...line, viaducts: [[0, line.length]] })).toContain('class="place place-viaduct">高架');
    expect(run(line)).not.toContain('place-');
  });
  it('says nothing about it when the train is somewhere else on the line, is not moving, or its place is unknown', () => {
    expect(run({ ...line, tunnels: [[line.length * 0.9, line.length]] })).not.toContain('place-');
    const suspended = renderTripCard(tripInfo(train, indexLine({ ...line, tunnels: [[0, line.length]] }), 1250, { suspended: true, freezeAtSec: 1250 })!, { ...line, tunnels: [[0, line.length]] }, train.name);
    expect(suspended).not.toContain('place-');
    const unknown = renderTripCard({ ...tripInfo(train, idx, 1250)!, marker: null }, { ...line, tunnels: [[0, line.length]] }, train.name);
    expect(unknown).not.toContain('place-');
  });
  it('is said in each language', () => {
    const l = { ...line, tunnels: [[0, line.length]] as [number, number][] };
    setLang('en');
    expect(run(l)).toContain('In a tunnel');
    setLang('zh');
    expect(run(l)).toContain('隧道内');
    setLang('ja');
  });
});

describe('renderTripCard', () => {
  it('shows progress, next stop and arrival times for a running trip', () => {
    const html = renderTripCard(tripInfo(train, idx, 1250)!, line, train.name);
    expect(html).toContain('走行中');
    expect(html).toContain('次の停車駅');
    expect(html).toContain('<b>B</b>');
    expect(html).toContain('4分'); // 250 s to the next stop
    expect(html).toContain('width:');
    expect(html.match(/class="sd /g)).toHaveLength(3);
    expect(html).toContain('--c:#ff0000');
  });
  it('shows the right phase label for each phase', () => {
    expect(renderTripCard(tripInfo(train, idx, 900)!, line, 'x')).toContain('発車前');
    expect(renderTripCard(tripInfo(train, idx, 1530)!, line, 'x')).toContain('停車中');
    expect(renderTripCard(tripInfo(train, idx, 1250)!, line, 'x')).toContain('走行中');
  });
  it('reports arrival when there is no next stop', () => {
    const html = renderTripCard(tripInfo(train, idx, 2500)!, line, 'x');
    expect(html).toContain('到着');
    expect(html).toContain('終着駅に到着しました');
    expect(html).toContain('width:100%');
  });
  it('escapes the train name and route', () => {
    const t = fixtureTrain({ name: '<script>' });
    expect(renderTripCard(tripInfo(t, idx, 1250)!, line, t.name)).not.toContain('<script>');
  });
  it('places station dots from 0% to 100%', () => {
    const html = renderTripCard(tripInfo(train, idx, 1250)!, line, 'x');
    expect(html).toContain('left:0.00%');
    expect(html).toContain('left:100.00%');
  });
  it('handles a single known stop without dividing by zero', () => {
    const info = tripInfo(train, idx, 1250)!;
    const html = renderTripCard({ ...info, stops: [info.stops[0]!] }, line, 'x');
    expect(html).toContain('left:0.00%');
  });
});

describe('renderTripCard while suspended', () => {
  const susp = (freeze: number | null) => tripInfo(train, idx, 1500, { suspended: true, freezeAtSec: freeze })!;

  it('says the service is suspended and styles the card accordingly', () => {
    const html = renderTripCard(susp(1250), line, 'x');
    expect(html).toContain('運転見合わせ');
    expect(html).toContain('class="pill bad"');
    expect(html).toContain('trip suspended');
  });
  it('does not count down to an arrival', () => {
    const html = renderTripCard(susp(1250), line, 'x');
    expect(html).toContain('運転再開後に確定');
    expect(html).not.toContain('到着まで');
    expect(html).not.toContain('終着まで');
  });
  it('says the position is unknown when there is no start time', () => {
    expect(renderTripCard(susp(null), line, 'x')).toContain('現在位置');
    expect(renderTripCard(susp(null), line, 'x')).toContain('不明');
  });
  it('does not claim the position is unknown when it is known', () => {
    expect(renderTripCard(susp(1250), line, 'x')).not.toContain('不明');
  });
  it('still names the next stop, and omits it when the train is on its last leg after arrival', () => {
    expect(renderTripCard(susp(1250), line, 'x')).toContain('次の停車駅');
    const normal = renderTripCard(tripInfo(train, idx, 1250)!, line, 'x');
    expect(normal).not.toContain('pill bad');
    expect(normal).not.toContain('trip suspended');
  });
  it('shows no next-stop row when a suspended train has no next stop', () => {
    const info = { ...susp(1250), nextStop: null };
    expect(renderTripCard(info, line, 'x')).not.toContain('次の停車駅');
  });
});

describe('renderSourceNote', () => {
  it('warns loudly when the timetable is illustrative', () => {
    const html = renderSourceNote(true, 'ST');
    expect(html).toContain('デモ用の仮ダイヤ');
    expect(html).toContain('ST'); // the status source
    expect(html).toContain('OpenStreetMap');
  });
  it('keeps the detailed notes in a collapsible block so they do not crowd the panel', () => {
    const html = renderSourceNote(false, 'ST');
    expect(html).toContain('<details>');
    expect(html).toContain('データについて');
    expect(html.indexOf('<details>')).toBeLessThan(html.indexOf('運行情報: ST')); // the status line is inside the fold
    expect(html.indexOf('<details>')).toBeGreaterThan(html.indexOf('data-credit')); // the static note and map credit stay outside it
  });
  it('always shows the non-commercial warning, last and outside the fold, in every language', () => {
    const want = { ja: 'このページのデータを商用目的で使用しないでください。本プロジェクトは学習および個人の趣味のためのものです。', en: 'do not use the data on this page for commercial purposes. This project is for study and personal hobby use only.', zh: '请勿将本页面的数据用于商业用途。本项目仅供学习和个人兴趣爱好使用。' } as const;
    for (const lang of ['ja', 'en', 'zh'] as const) {
      setLang(lang);
      for (const illustrative of [true, false]) {
        const html = renderSourceNote(illustrative, 'ST');
        expect(html, lang).toContain(want[lang]);
        expect(html.indexOf('data-warning'), lang).toBeGreaterThan(html.indexOf('</details>')); // the very last thing
        expect(html.trim().endsWith('</div>'), lang).toBe(true);
        expect(html, lang).toContain('⚠️');
      }
    }
    setLang('ja');
  });
  it('has no demo warning for a real timetable', () => {
    expect(renderSourceNote(false, 'ST')).not.toContain('デモ用');
  });
  it('always states that positions are estimates', () => {
    expect(renderSourceNote(false, 'b')).toContain('推定');
  });
  it('escapes sources', () => {
    expect(renderSourceNote(false, '<i>')).not.toContain('<i>');
  });
});

describe('delay, search, nearby and freshness views', () => {
  const L: NetLine = { ...fixtureLine(), name: '東海道新幹線', color: '#3B82F6', stations: [{ name: 'A', nameEn: 'Alpha', lng: 0, lat: 0, dist: 0 }, { name: 'B', lng: 1, lat: 1, dist: 10 }] };
  const hit = (over: Record<string, unknown> = {}): any => ({
    train: { id: 'nozomi101', line: 'L', dir: 'down', name: 'x', kind: 'nozomi', no: '101', stops: [] },
    score: 100, origin: 'A', dest: 'B', depSec: 36000, endSec: 40000, state: 'upcoming', ...over,
  });

  describe('formatDistance / speedLabel', () => {
    it('writes metres under a kilometre and kilometres above', () => {
      expect(formatDistance(850.4)).toBe('850 m');
      expect(formatDistance(999)).toBe('999 m');
      expect(formatDistance(1000)).toBe('1.0 km');
      expect(formatDistance(2449)).toBe('2.4 km');
    });
    it('writes the replay speed', () => {
      expect(speedLabel(1)).toBe('×1');
      expect(speedLabel(60)).toBe('×60');
    });
  });

  describe('renderDelayControl', () => {
    it('says on time when there is no delay, with the hint', () => {
      const h = renderDelayControl({ min: 0, source: 'none', reports: 0 });
      expect(h).toContain('定刻');
      expect(h).toContain('実際の遅れを入れると');
      expect(h).toContain('data-source="none"');
    });
    it('shows a manual delay', () => {
      const h = renderDelayControl({ min: 7, source: 'manual', reports: 0 });
      expect(h).toContain('+7分');
      expect(h).toContain('手動で設定');
    });
    it('shows a shared delay with the number of reports', () => {
      const h = renderDelayControl({ min: 5, source: 'shared', reports: 3 });
      expect(h).toContain('他の利用者の報告 3件');
      expect(h).toContain('data-source="shared"');
    });
    it('has buttons to move the delay and to reset it', () => {
      const h = renderDelayControl({ min: 0, source: 'none', reports: 0 });
      for (const step of ['-5', '-1', '+1', '+5', 'reset']) expect(h).toContain(`data-delay="${step}"`);
      expect(h).toContain('type="button"');
    });
    it('speaks the current language', () => {
      setLang('en');
      expect(renderDelayControl({ min: 4, source: 'manual', reports: 0 })).toContain('+4 min');
      setLang('ja');
    });
  });

  describe('renderTripCard delay row', () => {
    const info = tripInfo(fixtureTrain(), indexLine(fixtureLine()), 1200)!;
    it('shows the delay only when there is one', () => {
      expect(renderTripCard(info, fixtureLine(), 'x', 5)).toContain('+5分');
      expect(renderTripCard(info, fixtureLine(), 'x', 0)).not.toContain('遅れ');
      expect(renderTripCard(info, fixtureLine(), 'x')).not.toContain('+0');
    });
  });

  describe('renderSearchResults', () => {
    const lineOf = (id: string) => (id === 'L' ? L : undefined);
    it('says when nothing was found', () => {
      expect(renderSearchResults([], lineOf, 0)).toContain('見つかりませんでした');
    });
    it('lists each train with its service, its ends and when it leaves', () => {
      const h = renderSearchResults([hit()], lineOf, 35000);
      expect(h).toContain('data-train="nozomi101"');
      expect(h).toContain('のぞみ101号 B行き');
      expect(h).toContain('10:00');
      expect(h).toContain('A → B');
      expect(h).toContain('tag soon');
      expect(h).toContain('--c:#3B82F6');
    });
    it('marks running and finished trains', () => {
      expect(renderSearchResults([hit({ state: 'running' })], lineOf, 0)).toContain('tag live');
      expect(renderSearchResults([hit({ state: 'finished' })], lineOf, 0)).toContain('tag done');
    });
    it('uses the language of the interface for names', () => {
      setLang('en');
      const h = renderSearchResults([hit()], lineOf, 0);
      expect(h).toContain('Nozomi 101 for B');
      expect(h).toContain('Alpha → B');
      setLang('ja');
    });
    it('copes with a train whose line is not known', () => {
      const h = renderSearchResults([hit({ train: { ...hit().train, line: 'gone', name: 'Fallback' } })], lineOf, 0);
      expect(h).toContain('Fallback');
      expect(h).toContain('--c:#888');
      expect(h).toContain('A → B');
    });
    it('escapes everything', () => {
      const h = renderSearchResults([hit({ train: { ...hit().train, id: '"onmouseover="x', line: 'gone', name: '<script>x' } })], lineOf, 0);
      expect(h).not.toContain('<script>');
      expect(h).not.toContain('"onmouseover');
      expect(h).toContain('&quot;onmouseover');
    });
  });

  describe('renderNearby', () => {
    const dep = { train: fixtureTrain(), dep: 1000, dest: 'C' };
    it('names the station and how far away it is, then lists the departures', () => {
      const h = renderNearby('A', 850, [dep], 500, L);
      expect(h).toContain('A駅（約850 m）の次の列車');
      expect(h).toContain('data-train');
    });
    it('says when there are no more trains', () => {
      expect(renderNearby('A', 2500, [], 0, L)).toContain('次の列車はありません');
      expect(renderNearby('A', 2500, [], 0, L)).toContain('2.5 km');
    });
    it('works without a line', () => {
      expect(renderNearby('A', 10, [dep], 0)).toContain('A駅');
    });
    it('writes station names in the current language', () => {
      setLang('en');
      expect(renderNearby('A', 100, [], 0, L)).toContain('Next trains at Alpha (about 100 m)');
      setLang('ja');
    });
  });

  describe('renderFreshness', () => {
    it('warns about an old timetable', () => {
      const h = renderFreshness({ state: 'old', date: '2026-11-18', days: 7 });
      expect(h).toContain('2026-11-18');
      expect(h).toContain('demo');
    });
    it('warns about one from the future', () => {
      expect(renderFreshness({ state: 'future', date: '2026-12-01', days: -2 })).toContain('今日より先');
    });
    it('says nothing when the timetable is today\'s or its day is unknown', () => {
      expect(renderFreshness({ state: 'ok', date: '2026-11-25', days: 0 })).toBe('');
      expect(renderFreshness({ state: 'unknown', date: null, days: 0 })).toBe('');
    });
    it('copes with a missing date', () => {
      expect(renderFreshness({ state: 'old', date: null, days: 1 })).toContain('demo');
      expect(renderFreshness({ state: 'future', date: null, days: -1 })).toContain('demo');
    });
  });
});


describe('renderSourceNote date', () => {
  it('always shows which day the timetable is for, in the current language', () => {
    setLang('en');
    expect(renderSourceNote(false, 'b', '2026-11-25')).toContain('Timetable date: 2026-11-25');
    setLang('zh');
    expect(renderSourceNote(false, 'b', '2026-11-25')).toContain('时刻表日期：2026-11-25');
    setLang('ja');
    expect(renderSourceNote(false, 'b', '2026-11-25')).toContain('時刻表の日付: 2026-11-25');
    expect(renderSourceNote(false, 'b')).not.toContain('data-date');
  });
});

describe('renderReportBox', () => {
  it('lists the stations in both selects (first and last preselected), escaped, with the three actions', () => {
    setLang('en');
    const html = renderReportBox([{ value: 'A', label: 'Tokyo' }, { value: 'B', label: '<b>' }, { value: 'C', label: 'Osaka' }]);
    expect(html).toContain('Share a report');
    expect(html).toMatch(/id="rs-from"[^>]*><option value="A" selected>/);
    expect(html).toMatch(/<option value="C" selected>Osaka<\/option><\/select><\/label><div class="report-btns">/);
    expect(html).not.toContain('<b></option>');
    for (const a of ['delay', 'suspend', 'clear']) expect(html).toContain(`data-report="${a}"`);
    setLang('ja');
  });
});

import { nearStationLabel } from '../src/view';

describe('near me labels', () => {
  it('names the station with the distance, and the walk only when there is one', () => {
    setLang('en');
    expect(nearStationLabel('Nagoya', 850, 11)).toBe('Nagoya · 850 m · ~11 min walk');
    expect(nearStationLabel('Nagoya', 5200, null)).toBe('Nagoya · 5.2 km');
    setLang('ja');
    expect(nearStationLabel('名古屋', 850, 11)).toContain('徒歩約11分');
  });
  it('the heading has a button to hide the location again', () => {
    setLang('en');
    const html = renderNearby('A', 100, [], 0);
    expect(html).toContain('data-near="clear"');
    expect(html).toContain('Hide my location');
    setLang('ja');
  });
});

import { renderStationHits } from '../src/view';

describe('renderStationHits', () => {
  it('one button per station with its line, in the current language, escaped', () => {
    setLang('en');
    const line = { id: 'tokaido', name: '東海道新幹線', nameEn: 'Tokaido', color: '#00f', stations: [{ name: '名古屋', nameEn: '<Nagoya>' }] } as never;
    const html = renderStationHits([{ line, station: { name: '名古屋', nameEn: '<Nagoya>' } as never }]);
    expect(html).toContain('data-hit-station="名古屋"');
    expect(html).toContain('data-hit-line="tokaido"');
    expect(html).toContain('&lt;Nagoya&gt;');
    expect(html).not.toContain('<Nagoya>');
    expect(html).toContain('Tokaido Shinkansen');
    expect(html).toContain('>Station<');
    expect(renderStationHits([])).toBe('');
    setLang('ja');
  });
});



describe('the notes under the panel', () => {
  it('says the timetable is static and may not be the latest, and credits the open-source map, in every language', () => {
    for (const [lang, now, maps] of [['ja', '静的に生成した時刻表', '地図: OpenStreetMap contributors'], ['en', 'statically generated timetable', 'Map: OpenStreetMap contributors'], ['zh', '静态生成的时刻表', '地图：OpenStreetMap contributors']] as const) {
      setLang(lang);
      const html = renderSourceNote(false, 'ST', '2026-12-04');
      expect(html, lang).toContain(now);
      expect(html, lang).toContain(maps);
      expect(html, lang).toContain('OpenFreeMap');
      expect(html, lang).toContain('MapLibre GL');
    }
    setLang('ja');
  });
  it('never names where the timetable came from', () => {
    for (const lang of ['ja', 'en', 'zh'] as const) {
      setLang(lang);
      expect((renderSourceNote(false, 'ST', '2026-12-04').match(/data-credit/g) ?? []).length, lang).toBe(2); // the static-timetable line and the map credit; no line about where the data came from
    }
    setLang('ja');
  });
});

import { STOPS_ALWAYS_ALL, renderStopList, visibleStops } from '../src/view';

describe('the stops of a train', () => {
  const rows = (html: string) => [...html.matchAll(/<li class="([^"]*)" data-stop="([^"]*)"[^>]*><i><\/i><span class="nm">([^<]*)(?:<small>([^<]*)<\/small>)?<\/span><time>([^<]*)<\/time>/g)].map((m) => ({ cls: m[1]!.split(' '), station: m[2]!, name: m[3]!, note: m[4], time: m[5]! }));

  it('lists every stop, in order, with the first one showing when it leaves and the others when they arrive', () => {
    const r = rows(renderStopList(tripInfo(train, idx, 1250)!, line));
    expect(r.map((x) => x.station)).toEqual(['A', 'B', 'C']);
    expect(r.map((x) => x.time)).toEqual(['0:16', '0:25', '0:33']); // 1000 s, 1500 s, 2000 s
    expect(r[0]!.cls).toContain('first');
    expect(r[2]!.cls).toContain('last');
  });
  it('greys what is behind, lights the next stop and says so', () => {
    const r = rows(renderStopList(tripInfo(train, idx, 1250)!, line));
    expect(r.map((x) => x.cls[1])).toEqual(['passed', 'next', 'upcoming']);
    expect(r[1]!.note).toBe('次');
    expect(r[0]!.note).toBeUndefined();
    expect(r.some((x) => x.cls.includes('here'))).toBe(false);
  });
  it('marks the stop the train is standing at', () => {
    const r = rows(renderStopList(tripInfo(train, idx, 1530)!, line));
    expect(r[1]!.cls).toEqual(expect.arrayContaining(['passed', 'here']));
    expect(r[1]!.note).toBe('停車中');
    expect(r[2]!.cls).toContain('next');
    expect(r.filter((x) => x.cls.includes('here'))).toHaveLength(1);
  });
  it('shows the real clock times when the train is late', () => {
    const r = rows(renderStopList(tripInfo(train, idx, 1250)!, line, 5));
    expect(r.map((x) => x.time)).toEqual(['0:21', '0:30', '0:38']); // each plus 300 s
  });
  it('is in the current language, escaped, and says how many stops there are', () => {
    setLang('en');
    const en = { ...line, stations: line.stations.map((s) => ({ ...s, nameEn: s.name === 'B' ? '<Bee>' : s.name })) };
    const html = renderStopList(tripInfo(train, idx, 1250)!, en);
    expect(html).toContain('Stops (3)');
    expect(html).toContain('&lt;Bee&gt;');
    expect(html).not.toContain('<Bee>');
    expect(html).toContain('>Next<');
    setLang('ja');
  });
  it('the trip card carries the list, and its arrival clock times include the delay', () => {
    const card = renderTripCard(tripInfo(train, idx, 1250)!, line, 'x', 5);
    expect(card).toContain('class="stops"');
    expect(card).toContain('0:30着'); // next stop B: 1500 s + 5 min
    expect(card).toContain('0:38着'); // terminus C: 2000 s + 5 min
    expect(renderTripCard(tripInfo(train, idx, 1250)!, line, 'x')).toContain('0:25着');
  });
});

describe('a long run is folded to the stops that matter', () => {
  const states = (n: number, next: number) => Array.from({ length: n }, (_, i) => (i < next ? 'passed' : i === next ? 'next' : 'upcoming')) as ('passed' | 'next' | 'upcoming')[];

  it('visibleStops: first, last, the one just passed, the next and the three after it', () => {
    expect(visibleStops(states(19, 7))).toEqual([0, 6, 7, 8, 9, 10, 18]);
  });
  it('near the start or the end it does not run off the list, and has no duplicates', () => {
    expect(visibleStops(states(19, 0))).toEqual([0, 1, 2, 3, 18]);
    expect(visibleStops(states(19, 1))).toEqual([0, 1, 2, 3, 4, 18]);
    expect(visibleStops(states(19, 17))).toEqual([0, 16, 17, 18]);
    expect(visibleStops(states(10, 8))).toEqual([0, 7, 8, 9]);
  });
  it('once it has arrived (nothing is next) it shows the end of the run', () => {
    expect(visibleStops(states(19, 19)).at(-1)).toBe(18);
    expect(visibleStops(states(19, 19))).toContain(17);
  });

  const many = (n: number) => {
    const stations = Array.from({ length: n }, (_, i) => ({ ...fixtureLine().stations[0]!, name: `S${i}`, dist: i * 1000 }));
    const l = { ...fixtureLine(), stations };
    const t = { ...train, stops: stations.map((s, i) => ({ station: s.name, arr: 1000 + i * 300, dep: 1000 + i * 300 + 60 })) };
    return { l, t, idx: indexLine(l) };
  };
  const rowsOf = (html: string) => [...html.matchAll(/data-stop="([^"]*)"/g)].map((m) => m[1]);

  it('a short run (up to eight stops) is always shown in full, with no toggle', () => {
    const { l, t, idx: ix } = many(STOPS_ALWAYS_ALL);
    const html = renderStopList(tripInfo(t, ix, 2000)!, l);
    expect(rowsOf(html)).toHaveLength(STOPS_ALWAYS_ALL);
    expect(html).not.toContain('stops-toggle');
    expect(html).not.toContain('stop-gap');
  });
  it('a long run is folded: the key stops, one "N stops" row per folded stretch, and a button to show all', () => {
    const { l, t, idx: ix } = many(19);
    const html = renderStopList(tripInfo(t, ix, 1000 + 7 * 300 - 100)!, l); // next stop is S7
    expect(rowsOf(html)).toEqual(['S0', 'S6', 'S7', 'S8', 'S9', 'S10', 'S18']);
    expect(html.match(/class="stop-gap"/g)).toHaveLength(2);
    expect(html).toContain('5駅を省略'); // S1..S5
    expect(html).toContain('7駅を省略'); // S11..S17
    expect(html).toContain('全19駅を表示');
    expect(html).toContain('data-stops="all"');
    expect(html).toContain('aria-expanded="false"');
  });
  it('opened, it shows every stop, no folded rows, and the button folds it again', () => {
    const { l, t, idx: ix } = many(19);
    const html = renderStopList(tripInfo(t, ix, 3000)!, l, 0, true);
    expect(rowsOf(html)).toHaveLength(19);
    expect(html).not.toContain('stop-gap');
    expect(html).toContain('折りたたむ');
    expect(html).toContain('data-stops="fewer"');
    expect(html).toContain('aria-expanded="true"');
  });
  it('the next stop and the one it stands at are always among the folded list\'s rows', () => {
    const { l, t, idx: ix } = many(19);
    const html = renderStopList(tripInfo(t, ix, 1000 + 12 * 300 + 30)!, l); // standing at S12
    expect(html).toMatch(/class="stop passed here[^"]*" data-stop="S12"/);
    expect(rowsOf(html)).toContain('S13');
  });
  it('is in the current language', () => {
    setLang('en');
    const { l, t, idx: ix } = many(19);
    const html = renderStopList(tripInfo(t, ix, 3000)!, l);
    expect(html).toContain('Show all 19 stops');
    expect(html).toMatch(/\d+ stops<\/button>/);
    setLang('zh');
    expect(renderStopList(tripInfo(t, ix, 3000)!, l)).toContain('显示全部 19 站');
    setLang('ja');
  });
  it('the trip card passes the choice on', () => {
    const { l, t, idx: ix } = many(19);
    const info = tripInfo(t, ix, 3000)!;
    expect(renderTripCard(info, l, 'x')).toContain('data-stops="all"');
    expect(renderTripCard(info, l, 'x', 0, true)).toContain('data-stops="fewer"');
  });
});
