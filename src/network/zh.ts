// Japanese station names -> Simplified Chinese. OpenStreetMap has a Chinese name for only a few stations,
// so the rest are derived by mapping shinjitai/kanji to simplified characters. Machine-assisted and NOT
// proofread: have a Chinese reader check the result before publishing.

/** Characters that differ between the Japanese forms used in these names and Simplified Chinese. */
const CHARS: Record<string, string> = {
  東: '东',
  徳: '德',
  奧: '奥',
  稲: '稻',
  駅: '站',
  浜: '滨',
  岡: '冈',
  広: '广',
  島: '岛',
  鳥: '鸟',
  児: '儿',
  関: '关',
  戸: '户',
  館: '馆',
  長: '长',
  湯: '汤',
  沢: '泽',
  軽: '轻',
  後: '后',
  糸: '丝',
  魚: '鱼',
  黒: '黑',
  賀: '贺',
  掛: '挂',
  豊: '丰',
  橋: '桥',
  熱: '热',
  蔵: '藏',
  駒: '驹',
  宮: '宫',
  渋: '涩',
  発: '发',
  営: '营',
  実: '实',
  験: '验',
  桜: '樱',
  氷: '冰',
  辺: '边',
  恵: '惠',
  竜: '龙',
  継: '继',
  続: '续',
  薩: '萨',
  飯: '饭',
  諫: '谏',
  姫: '姬',
  倉: '仓',
};

/** Whole-name overrides for names containing kana, which no character map can handle. */
export const ZH_OVERRIDES: Record<string, string> = {
  かみのやま温泉: '上山温泉',
  くりこま高原: '栗驹高原',
  いわて沼宮内: '岩手沼宫内',
  さくらんぼ東根: '樱桃东根',
  越前たけふ: '越前武生',
  ガーラ湯沢: 'GALA汤泽', // the ski resort's own name, as Chinese guides write it
};

/** Map each character through the table (unknown characters are kept as they are). */
export function toSimplified(text: string): string {
  return [...text].map((c) => CHARS[c] ?? c).join('');
}

/**
 * Chinese name for a station: a name from OpenStreetMap when there is one, else an override, else the
 * Japanese name converted character by character. A trailing 駅/站 is dropped.
 */
export function chineseName(ja: string, osmZh?: string): string {
  const base = ZH_OVERRIDES[ja] ?? osmZh ?? ja;
  return toSimplified(base).replace(/[站駅]$/, '');
}

/** English name without diacritics ("Shin-Ōsaka" -> "Shin-Osaka"). Falls back to the Japanese name. */
export function englishName(ja: string, osmEn?: string): string {
  const name = (osmEn ?? ja).normalize('NFD').replace(/[̀-ͯ]/g, '');
  return name.replace(/ Station$/i, '').trim() || ja;
}
