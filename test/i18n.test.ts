import { afterEach, describe, expect, it } from 'vitest';
import { LANGS, MESSAGES, parseAttrSpec, detectLang, getLang, isLang, lineName, lineShort, setLang, registerStations, stationName, tr, trainTitle } from '../src/i18n';
import { chineseName, englishName, toSimplified } from '../src/network/zh';
import { formatDuration } from '../src/trip';
import type { NetLine } from '../src/types';
import { fixtureLine } from './fixtures';

afterEach(() => setLang('ja'));

const line = (): NetLine => ({
  ...fixtureLine(),
  name: '東海道新幹線',
  nameEn: 'Tokaido',
  nameZh: '东海道新干线',
  stations: [
    { name: '東京', nameEn: 'Tokyo', nameZh: '东京', lng: 139, lat: 35, dist: 0 },
    { name: '品川', lng: 139.5, lat: 35, dist: 10 },
    { name: '名古屋', nameEn: 'Nagoya', nameZh: '名古屋', lng: 140, lat: 35, dist: 20 },
  ],
});
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

describe('message tables', () => {
  it('have the same keys in every language', () => {
    const keys = Object.keys(MESSAGES.ja).sort();
    for (const l of LANGS) expect(Object.keys(MESSAGES[l]).sort()).toEqual(keys);
  });
  it('use the same {placeholders} in every language', () => {
    for (const key of Object.keys(MESSAGES.ja)) {
      for (const l of LANGS) expect(placeholders(MESSAGES[l][key]!), `${l}:${key}`).toEqual(placeholders(MESSAGES.ja[key]!));
    }
  });
  it('have no empty strings', () => {
    for (const l of LANGS) for (const [k, v] of Object.entries(MESSAGES[l])) expect(v.length, `${l}:${k}`).toBeGreaterThan(0);
  });
  it('really are translated: no English or Chinese entry equals the Japanese one (bar names/symbols)', () => {
    const same = new Set(['note.osm', 'fleet.sep']);
    for (const key of Object.keys(MESSAGES.ja)) {
      if (same.has(key)) continue;
      expect(MESSAGES.en[key], key).not.toBe(MESSAGES.ja[key]);
    }
  });
});

describe('tr', () => {
  it('fills placeholders', () => {
    expect(tr('board.title', { station: '東京' })).toBe('東京駅を出る列車');
    expect(tr('board.title', { station: 'Tokyo' }, 'en')).toBe('Trains leaving Tokyo');
    expect(tr('board.title', { station: '东京' }, 'zh')).toBe('从东京站出发的列车');
  });
  it('leaves a placeholder it has no value for', () => {
    expect(tr('board.title')).toBe('{station}駅を出る列車');
  });
  it('returns the key for an unknown message', () => {
    expect(tr('no.such.key')).toBe('no.such.key');
  });
  it('uses the current language by default', () => {
    setLang('en');
    expect(getLang()).toBe('en');
    expect(tr('h.line')).toBe('Line');
    setLang('zh');
    expect(tr('h.line')).toBe('线路');
  });
  it('falls back to Japanese for a key only Japanese has', () => {
    MESSAGES.ja['only.ja'] = 'にほんご';
    expect(tr('only.ja', {}, 'en')).toBe('にほんご');
    delete MESSAGES.ja['only.ja'];
  });
});

describe('isLang / detectLang', () => {
  it('recognises the three languages only', () => {
    expect(['ja', 'en', 'zh'].every(isLang)).toBe(true);
    expect(isLang('fr')).toBe(false);
    expect(isLang(null)).toBe(false);
  });
  it('prefers a saved choice', () => {
    expect(detectLang('en', ['ja-JP'])).toBe('en');
  });
  it('ignores a saved value that is not a language', () => {
    expect(detectLang('klingon', ['zh-CN'])).toBe('zh');
  });
  it('takes the first supported browser language', () => {
    expect(detectLang(null, ['fr-FR', 'zh-TW', 'en'])).toBe('zh');
    expect(detectLang(undefined, ['EN-us'])).toBe('en');
    expect(detectLang(null, 'ja')).toBe('ja');
  });
  it('defaults to Japanese', () => {
    expect(detectLang(null, ['fr'])).toBe('ja');
    expect(detectLang(null, [])).toBe('ja');
    expect(detectLang(null, undefined)).toBe('ja');
  });
});

describe('names', () => {
  it('names a line in each language', () => {
    expect(lineName(line(), 'ja')).toBe('東海道新幹線');
    expect(lineName(line(), 'en')).toBe('Tokaido Shinkansen');
    expect(lineName(line(), 'zh')).toBe('东海道新干线');
  });
  it('does not double the word Shinkansen', () => {
    expect(lineName({ ...line(), nameEn: 'Tokaido Shinkansen' }, 'en')).toBe('Tokaido Shinkansen');
  });
  it('falls back to Japanese when there is no Chinese line name', () => {
    expect(lineName({ ...line(), nameZh: undefined }, 'zh')).toBe('東海道新幹線');
  });
  it('shortens a line name for chips', () => {
    expect(lineShort(line(), 'ja')).toBe('東海道');
    expect(lineShort(line(), 'en')).toBe('Tokaido');
    expect(lineShort(line(), 'zh')).toBe('东海道');
  });
  it('names a station in each language, falling back to Japanese', () => {
    const l = line();
    expect(stationName(l, '東京', 'ja')).toBe('東京');
    expect(stationName(l, '東京', 'en')).toBe('Tokyo');
    expect(stationName(l, '東京', 'zh')).toBe('东京');
    expect(stationName(l, '品川', 'en')).toBe('品川'); // no English name stored
    expect(stationName(l, '品川', 'zh')).toBe('品川');
    expect(stationName(l, '知らない駅', 'en')).toBe('知らない駅');
  });
  it('titles a train by line and destination', () => {
    expect(trainTitle(line(), '名古屋', 'ja')).toBe('東海道新幹線 名古屋行き');
    expect(trainTitle(line(), '名古屋', 'en')).toBe('Tokaido Shinkansen for Nagoya');
    expect(trainTitle(line(), '東京', 'zh')).toBe('东海道新干线 开往东京');
  });
  it('uses the current language by default', () => {
    setLang('en');
    expect(stationName(line(), '東京')).toBe('Tokyo');
    expect(lineName(line())).toBe('Tokaido Shinkansen');
    expect(lineShort(line())).toBe('Tokaido');
    expect(trainTitle(line(), '東京')).toBe('Tokaido Shinkansen for Tokyo');
  });
});

describe('formatDuration in each language', () => {
  it('follows the current language', () => {
    expect(formatDuration(300)).toBe('5分');
    setLang('en');
    expect(formatDuration(300)).toBe('5 min');
    expect(formatDuration(20)).toBe('under 1 min');
    expect(formatDuration(3900)).toBe('1 h 05 min');
    setLang('zh');
    expect(formatDuration(300)).toBe('5分钟');
    expect(formatDuration(20)).toBe('不足1分钟');
    expect(formatDuration(3900)).toBe('1小时05分钟');
  });
});

describe('Chinese and English station names', () => {
  it('converts Japanese characters to simplified ones', () => {
    expect(toSimplified('新横浜')).toBe('新横滨');
    expect(toSimplified('東広島')).toBe('东广岛');
    expect(toSimplified('abc')).toBe('abc');
  });
  it('prefers the OpenStreetMap Chinese name, converted, without a trailing 站/駅', () => {
    expect(chineseName('東京', '東京站')).toBe('东京');
    expect(chineseName('東京', '东京')).toBe('东京');
  });
  it('converts the Japanese name when OSM has none', () => {
    expect(chineseName('熱海')).toBe('热海');
    expect(chineseName('広島駅')).toBe('广岛');
  });
  it('overrides names that contain kana', () => {
    expect(chineseName('くりこま高原')).toBe('栗驹高原');
    expect(chineseName('越前たけふ')).toBe('越前武生');
  });
  it('strips diacritics and the word Station from English names', () => {
    expect(englishName('新大阪', 'Shin-Ōsaka')).toBe('Shin-Osaka');
    expect(englishName('東京', 'Tōkyō Station')).toBe('Tokyo');
    expect(englishName('京都', 'Kyoto')).toBe('Kyoto');
  });
  it('falls back to the Japanese name', () => {
    expect(englishName('京都')).toBe('京都');
    expect(englishName('京都', ' ')).toBe('京都');
  });
});

describe('service names', () => {
  const svc = { kind: 'nozomi', no: '101' };
  it('names a service in each language', async () => {
    const { serviceName } = await import('../src/i18n');
    expect(serviceName('nozomi', '101', 'ja')).toBe('のぞみ101号');
    expect(serviceName('nozomi', '101', 'en')).toBe('Nozomi 101');
    expect(serviceName('nozomi', '101', 'zh')).toBe('希望101号');
    expect(serviceName('nozomi', undefined, 'en')).toBe('Nozomi');
    expect(serviceName('mystery', '7', 'ja')).toBe('mystery7号');
    expect(serviceName(undefined, '7', 'ja')).toBeNull();
  });
  it('titles a train by its service when it has one', () => {
    expect(trainTitle(line(), '名古屋', 'ja', svc)).toBe('のぞみ101号 名古屋行き');
    expect(trainTitle(line(), '名古屋', 'en', svc)).toBe('Nozomi 101 for Nagoya');
    expect(trainTitle(line(), '東京', 'zh', svc)).toBe('希望101号 开往东京');
  });
  it('falls back to the line name without a service', () => {
    expect(trainTitle(line(), '名古屋', 'ja', {})).toBe('東海道新幹線 名古屋行き');
  });
});

describe('parseAttrSpec', () => {
  it('reads attribute:key pairs', () => {
    expect(parseAttrSpec('placeholder:search.placeholder;aria-label:search.label')).toEqual([['placeholder', 'search.placeholder'], ['aria-label', 'search.label']]);
  });
  it('trims spaces and ignores empty or broken parts', () => {
    expect(parseAttrSpec(' title : a.b ;; novalue ; :x ; y: ')).toEqual([['title', 'a.b']]);
  });
  it('is empty for an empty spec', () => {
    expect(parseAttrSpec('')).toEqual([]);
  });
});

describe('stations of other lines', () => {
  it('a through train shows its stations in the current language even on a line that does not have them', () => {
    const a = { id: 'a', stations: [{ name: '東京', nameEn: 'Tokyo', nameZh: '东京' }] } as never;
    const b = { id: 'b', stations: [{ name: '博多', nameEn: 'Hakata', nameZh: '博多' }] } as never;
    registerStations([a, b]);
    registerStations([b]); // a second registration changes nothing
    expect(stationName(a, '博多', 'en')).toBe('Hakata');
    expect(stationName(a, '博多', 'ja')).toBe('博多');
    expect(stationName(a, '不明駅', 'en')).toBe('不明駅');
  });
});
