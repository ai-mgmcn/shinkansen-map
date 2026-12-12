// Three UI languages. The current language is module state so the pure view builders stay simple;
// tests run in Japanese (the default) unless they switch.
import type { NetLine } from './types';

export const LANGS = ['ja', 'en', 'zh'] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_LABEL: Record<Lang, string> = { ja: '日本語', en: 'English', zh: '中文' };
export const STORAGE_KEY = 'shinkansen.lang';

type Dict = Record<string, string>;

const ja: Dict = {
  'fleet.show': '全列車を表示',
  'fleet.count': '全列車 {n}',
  'fleet.moving': '走行中 {n}',
  'fleet.halted': '停止 {n}',
  'fleet.unknown': '位置不明 {n}',
  'fleet.sep': ' ・ ',
  'h.line': '路線',
  'h.station': '出発駅',
  'h.time': '発車時刻',
  'station.needLine': '先に路線を選択',
  'station.choose': '出発駅を選択',
  'deps.none': 'この駅からの列車はありません',
  'deps.pick': '路線と出発駅を選んでください',
  'deps.idle': '路線を選ぶか、上で列車・駅を検索してください',
  'search.station': '駅',
  'panel.fold': 'パネルを折りたたむ／開く',
  'dep.to': '{dest}行き',
  'dep.in': 'あと{d}',
  'dep.done': '運行終了',
  'dep.live': '運行中',
  'phase.waiting': '発車前',
  'phase.running': '走行中',
  'phase.stopped': '停車中',
  'phase.arrived': '到着',
  'phase.suspended': '運転見合わせ',
  'trip.progress': '進行',
  'trip.next': '次の停車駅',
  'trip.eta': '到着まで',
  'trip.etaValue': '{d}（{t}着）',
  'trip.remain': '終着まで',
  'trip.arrivedAll': '終着駅に到着しました',
  'trip.arrivalLater': '到着見込み',
  'trip.afterResume': '運転再開後に確定',
  'trip.position': '現在位置',
  'trip.unknown': '不明',
  'trip.back': '‹ 列車を選び直す',
  'trip.stops': '停車駅（{n}駅）',
  'trip.stopHere': '停車中',
  'trip.stopNext': '次',
  'trip.stopsAll': '全{n}駅を表示',
  'trip.stopsFewer': '折りたたむ',
  'trip.stopsHidden': '{n}駅を省略',
  'trip.follow': '現在地を追従',
  'me.here': 'あなたはここ',
  'me.stopped': '停車中',
  'me.halted': '停止位置（推定）',
  'alert.suspended': '運転見合わせ',
  'alert.at': '（{t} 発表）',
  'error.data': 'ダイヤのデータを読み込めませんでした。しばらくしてから、もう一度開いてください。',
  'error.reload': '再読み込み',
  'place.tunnel': 'トンネル内',
  'place.viaduct': '高架',
  'legend.structures': '破線＝トンネル区間（車体も薄く表示）。高架は実線のまま、車次カードに「高架」と表示します。',
  'alert.delay': '遅延',
  'train.title': '{line} {dest}行き',
  'train.service': '{name} {dest}行き',
  'tag.at': '{a}に停車中',
  'tag.between': '{a} → {b} を走行中',
  'tag.haltedAt': '{a} → {b} の間で停止',
  'tag.next': '次は{a}',
  'tag.eta': '{d}後',
  'note.demo': 'デモ用の仮ダイヤです。実際の時刻表ではありません。',
  'note.title': 'データについて',
  'note.date': '時刻表の日付: {date}',
  'note.static': '静的に生成した時刻表です。最新の状況とは異なる場合があります。',
  'note.maps': '地図: OpenStreetMap contributors · OpenFreeMap · MapLibre GL',
  'note.warning': '⚠️ 警告: このページのデータを商用目的で使用しないでください。本プロジェクトは学習および個人の趣味のためのものです。',
  'note.status': '運行情報: {s}',
  'note.estimate': '位置は時刻表からの推定です。遅れは手動またはユーザー報告で補正できます。運休は運行情報に基づきます。',
  'note.osm': 'Map data © OpenStreetMap contributors',
  'note.stale': '（未接続/古い）',
  'dur.min': '{m}分',
  'dur.under': '1分未満',
  'dur.hourMin': '{h}時間{m}分',
  'delay.title': '遅れ',
  'delay.none': '定刻',
  'delay.min': '+{m}分',
  'delay.manual': '手動で設定',
  'delay.shared': '他の利用者の報告 {n}件',
  'delay.reset': 'リセット',
  'delay.hint': '実際の遅れを入れると、この列車の位置を補正します',
  'alert.section': '{from}〜{to}間',
  'report.title': '共有・報告',
  'report.delay': '現在の遅れを報告',
  'report.need': '先に上の遅れを設定してください',
  'report.susp': '運転見合わせを報告',
  'report.from': '起点',
  'report.to': '終点',
  'report.send': '報告する',
  'report.clear': '取り消す',
  'report.same': '起点と終点が同じです',
  'report.sent': '報告しました。ありがとうございます',
  'report.limited': '報告が多すぎます。しばらくしてからもう一度',
  'report.failed': '送信できませんでした',
  'alert.shared': '利用者の報告 {n}件',
  'search.placeholder': '列車・駅を検索（例: のぞみ101）',
  'search.none': '見つかりませんでした',
  'search.label': '列車を検索',
  'near.button': '現在地の近くの駅',
  'near.heading': '{station}駅（約{d}）の次の列車',
  'near.denied': '位置情報を使えませんでした',
  'near.none': '次の列車はありません',
  'style.label': '地図の表示を切り替え（現在: {name}）',
  'style.dark': 'ダーク',
  'style.light': 'ライト',
  'style.city': '3D都市',
  'near.you': '現在地',
  'near.walk': '徒歩約{m}分',
  'near.clear': '現在地の表示を消す',
  'time.live': 'ライブ',
  'time.replay': 'リプレイ',
  'time.label': '時刻',
  'time.speed': '速度',
  'fresh.old': 'この時刻表は{date}のものです。毎日運転の列車のみ表示しています（臨時列車は含みません）。',
  'fresh.future': 'この時刻表は{date}のものです（今日より先の日付）。毎日運転の列車のみ表示しています。',
  'sheet.toggle': 'パネルを開閉',
  'map.label': '新幹線の地図',
  'lang.label': '言語',
};

const en: Dict = {
  'fleet.show': 'Show all trains',
  'fleet.count': 'All trains {n}',
  'fleet.moving': 'Running {n}',
  'fleet.halted': 'Halted {n}',
  'fleet.unknown': 'Unknown {n}',
  'fleet.sep': ' · ',
  'h.line': 'Line',
  'h.station': 'Departure station',
  'h.time': 'Departure time',
  'station.needLine': 'Choose a line first',
  'station.choose': 'Choose a station',
  'deps.none': 'No trains leave from this station',
  'deps.pick': 'Choose a line and a station',
  'deps.idle': 'Pick a line, or search for a train or station above',
  'search.station': 'Station',
  'panel.fold': 'Fold or open the panel',
  'dep.to': 'for {dest}',
  'dep.in': 'in {d}',
  'dep.done': 'Finished',
  'dep.live': 'Running',
  'phase.waiting': 'Not departed',
  'phase.running': 'Running',
  'phase.stopped': 'At a station',
  'phase.arrived': 'Arrived',
  'phase.suspended': 'Suspended',
  'trip.progress': 'Progress',
  'trip.next': 'Next stop',
  'trip.eta': 'Arrives in',
  'trip.etaValue': '{d} (at {t})',
  'trip.remain': 'To terminus',
  'trip.arrivedAll': 'Arrived at the terminus',
  'trip.arrivalLater': 'Arrival',
  'trip.afterResume': 'Set once service resumes',
  'trip.position': 'Position',
  'trip.unknown': 'Unknown',
  'trip.back': '‹ Choose another train',
  'trip.stops': 'Stops ({n})',
  'trip.stopHere': 'Stopped here',
  'trip.stopNext': 'Next',
  'trip.stopsAll': 'Show all {n} stops',
  'trip.stopsFewer': 'Show fewer',
  'trip.stopsHidden': '{n} stops',
  'trip.follow': 'Follow my train',
  'me.here': 'You are here',
  'me.stopped': 'At a station',
  'me.halted': 'Stopped (estimated)',
  'alert.suspended': 'Suspended',
  'alert.at': '(issued {t})',
  'error.data': 'The timetable data could not be loaded. Please try again in a moment.',
  'error.reload': 'Reload',
  'place.tunnel': 'In a tunnel',
  'place.viaduct': 'On a viaduct',
  'legend.structures': 'Dashed = tunnel (the train is drawn faint there). A viaduct stays a solid line; the train card says "On a viaduct".',
  'alert.delay': 'Delayed',
  'train.title': '{line} for {dest}',
  'train.service': '{name} for {dest}',
  'tag.at': 'Stopped at {a}',
  'tag.between': 'Running {a} → {b}',
  'tag.haltedAt': 'Halted between {a} and {b}',
  'tag.next': 'Next: {a}',
  'tag.eta': 'in {d}',
  'note.demo': 'Demo timetable, not the real one.',
  'note.title': 'About the data',
  'note.date': 'Timetable date: {date}',
  'note.static': 'A statically generated timetable. It may not be the latest.',
  'note.maps': 'Map: OpenStreetMap contributors · OpenFreeMap · MapLibre GL',
  'note.warning': '⚠️ Warning: do not use the data on this page for commercial purposes. This project is for study and personal hobby use only.',
  'note.status': 'Service status: {s}',
  'note.estimate': 'Positions are estimated from the timetable. Delays can be corrected by hand or by user reports; suspensions follow the status feed.',
  'note.osm': 'Map data © OpenStreetMap contributors',
  'note.stale': ' (not connected / old)',
  'dur.min': '{m} min',
  'dur.under': 'under 1 min',
  'dur.hourMin': '{h} h {m} min',
  'delay.title': 'Delay',
  'delay.none': 'On time',
  'delay.min': '+{m} min',
  'delay.manual': 'Set by you',
  'delay.shared': '{n} reports from other users',
  'delay.reset': 'Reset',
  'delay.hint': 'Enter the real delay to correct this train\'s position',
  'alert.section': '{from} – {to}',
  'report.title': 'Share a report',
  'report.delay': 'Report this delay',
  'report.need': 'Set the delay above first',
  'report.susp': 'Report a suspension',
  'report.from': 'From',
  'report.to': 'To',
  'report.send': 'Report',
  'report.clear': 'Withdraw',
  'report.same': 'Pick two different stations',
  'report.sent': 'Sent, thank you',
  'report.limited': 'Too many reports, try again later',
  'report.failed': 'Could not send',
  'alert.shared': '{n} user reports',
  'search.placeholder': 'Search trains or stations',
  'search.none': 'Nothing found',
  'search.label': 'Search trains',
  'near.button': 'Stations near me',
  'near.heading': 'Next trains at {station} (about {d})',
  'near.denied': 'Could not get your location',
  'near.none': 'No more trains',
  'style.label': 'Change the map look (now: {name})',
  'style.dark': 'Dark',
  'style.light': 'Light',
  'style.city': '3D city',
  'near.you': 'You are here',
  'near.walk': '~{m} min walk',
  'near.clear': 'Hide my location',
  'time.live': 'Live',
  'time.replay': 'Replay',
  'time.label': 'Time',
  'time.speed': 'Speed',
  'fresh.old': 'This timetable is for {date}. Only trains that run every day are shown (extra trains are not).',
  'fresh.future': 'This timetable is for {date} (a later day than today). Only trains that run every day are shown.',
  'sheet.toggle': 'Open or close the panel',
  'map.label': 'Shinkansen map',
  'lang.label': 'Language',
};

const zh: Dict = {
  'fleet.show': '显示全部列车',
  'fleet.count': '全部列车 {n}',
  'fleet.moving': '运行中 {n}',
  'fleet.halted': '停运 {n}',
  'fleet.unknown': '位置不明 {n}',
  'fleet.sep': ' · ',
  'h.line': '线路',
  'h.station': '出发站',
  'h.time': '发车时间',
  'station.needLine': '请先选择线路',
  'station.choose': '选择出发站',
  'deps.none': '本站没有发出的列车',
  'deps.pick': '请选择线路和出发站',
  'deps.idle': '选择线路，或在上方搜索列车、车站',
  'search.station': '车站',
  'panel.fold': '折叠或展开面板',
  'dep.to': '开往{dest}',
  'dep.in': '{d}后',
  'dep.done': '已结束',
  'dep.live': '运行中',
  'phase.waiting': '未发车',
  'phase.running': '运行中',
  'phase.stopped': '停靠中',
  'phase.arrived': '已到达',
  'phase.suspended': '暂停运行',
  'trip.progress': '进度',
  'trip.next': '下一停靠站',
  'trip.eta': '距到达',
  'trip.etaValue': '{d}（{t}到）',
  'trip.remain': '距终点',
  'trip.arrivedAll': '已到达终点站',
  'trip.arrivalLater': '预计到达',
  'trip.afterResume': '恢复运行后确定',
  'trip.position': '当前位置',
  'trip.unknown': '不明',
  'trip.back': '‹ 重新选择列车',
  'trip.stops': '停靠站（{n}站）',
  'trip.stopHere': '正在停靠',
  'trip.stopNext': '下一站',
  'trip.stopsAll': '显示全部 {n} 站',
  'trip.stopsFewer': '收起',
  'trip.stopsHidden': '省略 {n} 站',
  'trip.follow': '跟随当前位置',
  'me.here': '你在这里',
  'me.stopped': '停靠中',
  'me.halted': '停止位置（估计）',
  'alert.suspended': '暂停运行',
  'alert.at': '（{t} 发布）',
  'error.data': '无法加载时刻表数据，请稍后再试。',
  'error.reload': '重新加载',
  'place.tunnel': '隧道内',
  'place.viaduct': '高架桥上',
  'legend.structures': '虚线＝隧道区间（列车也会变淡）。高架保持实线，车次卡片会显示“高架桥上”。',
  'alert.delay': '延误',
  'train.title': '{line} 开往{dest}',
  'train.service': '{name} 开往{dest}',
  'tag.at': '停靠于{a}',
  'tag.between': '{a} → {b} 运行中',
  'tag.haltedAt': '在{a}与{b}之间停运',
  'tag.next': '下一站：{a}',
  'tag.eta': '{d}后',
  'note.demo': '这是演示用的虚构时刻表，并非真实时刻表。',
  'note.title': '关于数据',
  'note.date': '时刻表日期：{date}',
  'note.static': '静态生成的时刻表，可能不是最新状态。',
  'note.maps': '地图：OpenStreetMap contributors · OpenFreeMap · MapLibre GL',
  'note.warning': '⚠️ 警告：请勿将本页面的数据用于商业用途。本项目仅供学习和个人兴趣爱好使用。',
  'note.status': '运行信息：{s}',
  'note.estimate': '位置根据时刻表估算。晚点可手动或按用户报告校正；停运依据运行信息。',
  'note.osm': 'Map data © OpenStreetMap contributors',
  'note.stale': '（未连接/已过期）',
  'dur.min': '{m}分钟',
  'dur.under': '不足1分钟',
  'dur.hourMin': '{h}小时{m}分钟',
  'delay.title': '晚点',
  'delay.none': '准点',
  'delay.min': '+{m}分钟',
  'delay.manual': '你的设置',
  'delay.shared': '其他用户的报告 {n} 条',
  'delay.reset': '重置',
  'delay.hint': '输入实际的晚点时间，可校正这趟车的位置',
  'alert.section': '{from}～{to}之间',
  'report.title': '共享报告',
  'report.delay': '报告当前晚点',
  'report.need': '请先在上面设置晚点',
  'report.susp': '报告停运',
  'report.from': '起点',
  'report.to': '终点',
  'report.send': '报告',
  'report.clear': '撤销',
  'report.same': '起点和终点不能相同',
  'report.sent': '已提交，谢谢',
  'report.limited': '报告过于频繁，请稍后再试',
  'report.failed': '发送失败',
  'alert.shared': '用户报告 {n} 条',
  'search.placeholder': '搜索列车或车站',
  'search.none': '没有找到',
  'search.label': '搜索列车',
  'near.button': '附近的车站',
  'near.heading': '{station}站（约{d}）的下一班车',
  'near.denied': '无法获取你的位置',
  'near.none': '没有后续列车',
  'style.label': '切换地图样式（当前：{name}）',
  'style.dark': '深色',
  'style.light': '浅色',
  'style.city': '3D 城市',
  'near.you': '你在这里',
  'near.walk': '步行约{m}分钟',
  'near.clear': '隐藏我的位置',
  'time.live': '实时',
  'time.replay': '回放',
  'time.label': '时间',
  'time.speed': '速度',
  'fresh.old': '这份时刻表是 {date} 的，仅显示每天都运行的列车（不含临时列车）。',
  'fresh.future': '这份时刻表是 {date} 的（比今天晚），仅显示每天都运行的列车。',
  'sheet.toggle': '展开或收起面板',
  'map.label': '新干线地图',
  'lang.label': '语言',
};

export const MESSAGES: Record<Lang, Dict> = { ja, en, zh };
export type MessageKey = keyof typeof ja;

let current: Lang = 'ja';
export const getLang = (): Lang => current;
export function setLang(l: Lang): void {
  current = l;
}
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v);

/** Language to start in: a saved choice first, then the browser's, else Japanese. */
export function detectLang(saved: string | null | undefined, browser: readonly string[] | string | undefined): Lang {
  if (isLang(saved)) return saved;
  const list = typeof browser === 'string' ? [browser] : (browser ?? []);
  for (const tag of list) {
    const p = tag.toLowerCase().split('-')[0];
    if (isLang(p)) return p;
  }
  return 'ja';
}

/** Translate `key` into the current language, filling {placeholders}. Unknown keys return the key. */
export function tr(key: MessageKey | string, params: Record<string, string | number> = {}, lang: Lang = current): string {
  const text = MESSAGES[lang][key] ?? MESSAGES.ja[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

// ---- names ----
export function lineName(l: NetLine, lang: Lang = current): string {
  return lang === 'en' ? (/Shinkansen$/.test(l.nameEn) ? l.nameEn : `${l.nameEn} Shinkansen`) : lang === 'zh' ? (l.nameZh ?? l.name) : l.name;
}

/** Line name without the trailing "Shinkansen" word, for compact chips. */
export function lineShort(l: NetLine, lang: Lang = current): string {
  return lineName(l, lang).replace(/新幹線$|新干线$|\s*Shinkansen$/, '');
}

type Station = NetLine['stations'][number];
const cache = new WeakMap<NetLine, Map<string, Station>>();
// Every station of every line: a through train shows stations of lines other than the one being viewed.
const everyStation = new Map<string, Station>();
export function registerStations(lines: NetLine[]): void {
  for (const l of lines) for (const s of l.stations) if (!everyStation.has(s.name)) everyStation.set(s.name, s);
}
/** A station's name in the current language; `ja` is the Japanese name used as the key everywhere. */
export function stationName(l: NetLine, ja: string, lang: Lang = current): string {
  if (lang === 'ja') return ja;
  let m = cache.get(l);
  if (!m) cache.set(l, (m = new Map(l.stations.map((s) => [s.name, s]))));
  const s = m.get(ja) ?? everyStation.get(ja);
  return (lang === 'en' ? s?.nameEn : s?.nameZh) ?? ja;
}

/** Names of the service types: Japanese, English, Chinese. */
export const SERVICES: Record<string, [string, string, string]> = {
  nozomi: ['のぞみ', 'Nozomi', '希望'],
  hikari: ['ひかり', 'Hikari', '光'],
  kodama: ['こだま', 'Kodama', '回声'],
  mizuho: ['みずほ', 'Mizuho', '瑞穗'],
  sakura: ['さくら', 'Sakura', '樱花'],
  tsubame: ['つばめ', 'Tsubame', '燕'],
  hayabusa: ['はやぶさ', 'Hayabusa', '隼'],
  hayate: ['はやて', 'Hayate', '疾风'],
  yamabiko: ['やまびこ', 'Yamabiko', '山彦'],
  nasuno: ['なすの', 'Nasuno', '那须野'],
  komachi: ['こまち', 'Komachi', '小町'],
  tsubasa: ['つばさ', 'Tsubasa', '翼'],
  toki: ['とき', 'Toki', '朱鹭'],
  tanigawa: ['たにがわ', 'Tanigawa', '谷川'],
  kagayaki: ['かがやき', 'Kagayaki', '光辉'],
  hakutaka: ['はくたか', 'Hakutaka', '白鹰'],
  asama: ['あさま', 'Asama', '浅间'],
  tsurugi: ['つるぎ', 'Tsurugi', '剑'],
  kamome: ['かもめ', 'Kamome', '海鸥'],
};

/** "のぞみ101号" / "Nozomi 101" / "希望101号"; null when the train has no service type. */
export function serviceName(kind: string | undefined, no: string | undefined, lang: Lang = current): string | null {
  if (!kind) return null;
  const names = SERVICES[kind];
  const name = names ? names[LANGS.indexOf(lang)]! : kind;
  if (!no) return name;
  return lang === 'en' ? `${name} ${no}` : `${name}${no}号`;
}

/** "のぞみ101号 新大阪行き" when the service is known, else "東海道新幹線 新大阪行き". */
/** "placeholder:search.placeholder;aria-label:search.label" -> [["placeholder","search.placeholder"], ["aria-label","search.label"]] */
export function parseAttrSpec(spec: string): [string, string][] {
  return spec
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p.includes(':'))
    .map((p) => {
      const i = p.indexOf(':');
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()] as [string, string];
    })
    .filter(([a, k]) => a !== '' && k !== '');
}

export function trainTitle(l: NetLine, destJa: string, lang: Lang = current, svc?: { kind?: string; no?: string }): string {
  const dest = stationName(l, destJa, lang);
  const name = serviceName(svc?.kind, svc?.no, lang);
  if (name) return tr('train.service', { name, dest }, lang);
  return tr('train.title', { line: lineName(l, lang), dest }, lang);
}
