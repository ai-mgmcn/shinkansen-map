// Static definition of the Shinkansen lines in service. Station names/order are public facts;
// coordinates and track geometry come from OpenStreetMap at build time.
// `avgKmh` and `headwayMin` are ILLUSTRATIVE values used only to generate a demo timetable.

import type { Livery } from '../types';

export interface LineDef {
  id: string;
  name: string; // Japanese
  nameEn: string;
  nameZh: string;
  color: string;
  livery: Livery; // approximate paint scheme for the 3D train; verify against official sources
  relationId?: number; // OSM route=railway relation
  wayIds?: number[]; // or, for a spur OSM has no relation for, its track ways in order (one track)
  branchOf?: string; // a spur run as part of that line (see NetLine.branchOf)
  stations: string[]; // in order from the "up" terminus to the "down" terminus
  avgKmh: number; // illustrative cruising speed between stops
  headwayMin: number; // illustrative gap between departures, per direction
  firstDep: number; // illustrative first departure, minutes since midnight
  lastDep: number; // illustrative last departure, minutes since midnight
}

export const LINES: LineDef[] = [
  {
    id: 'tokaido', name: '東海道新幹線', nameEn: 'Tokaido', nameZh: '东海道新干线', color: '#3B82F6', relationId: 5263977,
    livery: { upper: '#F2F4F8', lower: '#F2F4F8', stripe: '#1E50A2' },
    stations: ['東京', '品川', '新横浜', '小田原', '熱海', '三島', '新富士', '静岡', '掛川', '浜松', '豊橋', '三河安城', '名古屋', '岐阜羽島', '米原', '京都', '新大阪'],
    avgKmh: 230, headwayMin: 10, firstDep: 6 * 60, lastDep: 21 * 60,
  },
  {
    id: 'sanyo', name: '山陽新幹線', nameEn: 'Sanyo', nameZh: '山阳新干线', color: '#22D3EE', relationId: 1837932,
    livery: { upper: '#F2F4F8', lower: '#F2F4F8', stripe: '#1E50A2' },
    stations: ['新大阪', '新神戸', '西明石', '姫路', '相生', '岡山', '新倉敷', '福山', '新尾道', '三原', '東広島', '広島', '新岩国', '徳山', '新山口', '厚狭', '新下関', '小倉', '博多'],
    avgKmh: 220, headwayMin: 20, firstDep: 6 * 60, lastDep: 21 * 60,
  },
  {
    id: 'kyushu', name: '九州新幹線', nameEn: 'Kyushu', nameZh: '九州新干线', color: '#FB923C', relationId: 1565609,
    livery: { upper: '#F2F4F8', lower: '#F2F4F8', stripe: '#C8102E' },
    stations: ['博多', '新鳥栖', '久留米', '筑後船小屋', '新大牟田', '新玉名', '熊本', '新八代', '新水俣', '出水', '川内', '鹿児島中央'],
    avgKmh: 200, headwayMin: 30, firstDep: 6 * 60, lastDep: 21 * 60,
  },
  {
    id: 'nishi-kyushu', name: '西九州新幹線', nameEn: 'Nishi-Kyushu', nameZh: '西九州新干线', color: '#F87171', relationId: 7356208,
    livery: { upper: '#F2F4F8', lower: '#F2F4F8', stripe: '#E5321B' },
    stations: ['武雄温泉', '嬉野温泉', '新大村', '諫早', '長崎'],
    avgKmh: 110, headwayMin: 30, firstDep: 6 * 60, lastDep: 21 * 60,
  },
  {
    id: 'tohoku', name: '東北新幹線', nameEn: 'Tohoku', nameZh: '东北新干线', color: '#4ADE80', relationId: 1860622,
    livery: { upper: '#2E9B5A', lower: '#F2F4F8', stripe: '#E0457B' },
    stations: ['東京', '上野', '大宮', '小山', '宇都宮', '那須塩原', '新白河', '郡山', '福島', '白石蔵王', '仙台', '古川', 'くりこま高原', '一ノ関', '水沢江刺', '北上', '新花巻', '盛岡', 'いわて沼宮内', '二戸', '八戸', '七戸十和田', '新青森'],
    avgKmh: 220, headwayMin: 15, firstDep: 6 * 60, lastDep: 21 * 60,
  },
  {
    id: 'hokkaido', name: '北海道新幹線', nameEn: 'Hokkaido', nameZh: '北海道新干线', color: '#F472B6', relationId: 5947648,
    livery: { upper: '#F2F4F8', lower: '#F2F4F8', stripe: '#8A6BBE' },
    stations: ['新青森', '奥津軽いまべつ', '木古内', '新函館北斗'],
    avgKmh: 150, headwayMin: 90, firstDep: 6 * 60, lastDep: 20 * 60,
  },
  {
    id: 'joetsu', name: '上越新幹線', nameEn: 'Joetsu', nameZh: '上越新干线', color: '#FACC15', relationId: 1860557,
    livery: { upper: '#F2F4F8', lower: '#F2F4F8', stripe: '#4AA3DF' },
    stations: ['大宮', '熊谷', '本庄早稲田', '高崎', '上毛高原', '越後湯沢', '浦佐', '長岡', '燕三条', '新潟'],
    avgKmh: 200, headwayMin: 30, firstDep: 6 * 60, lastDep: 21 * 60,
  },
  {
    // The winter spur to the ski resort: in the timetable only in the ski season. OSM has the track (usage=branch) but no relation.
    id: 'joetsu-gala', name: '上越新幹線', nameEn: 'Joetsu', nameZh: '上越新干线', color: '#FACC15', wayIds: [401799150, 396229666, 396229668], branchOf: 'joetsu',
    livery: { upper: '#F2F4F8', lower: '#F2F4F8', stripe: '#4AA3DF' },
    stations: ['越後湯沢', 'ガーラ湯沢'],
    avgKmh: 60, headwayMin: 120, firstDep: 8 * 60, lastDep: 17 * 60,
  },
  {
    id: 'hokuriku', name: '北陸新幹線', nameEn: 'Hokuriku', nameZh: '北陆新干线', color: '#A78BFA', relationId: 1926393,
    livery: { upper: '#F2F4F8', lower: '#F2F4F8', stripe: '#B87333' },
    stations: ['高崎', '安中榛名', '軽井沢', '佐久平', '上田', '長野', '飯山', '上越妙高', '糸魚川', '黒部宇奈月温泉', '富山', '新高岡', '金沢', '小松', '加賀温泉', '芦原温泉', '福井', '越前たけふ', '敦賀'],
    avgKmh: 190, headwayMin: 30, firstDep: 6 * 60, lastDep: 21 * 60,
  },
  {
    id: 'yamagata', name: '山形新幹線', nameEn: 'Yamagata', nameZh: '山形新干线', color: '#38BDF8', relationId: 5361845,
    livery: { upper: '#E8E4F3', lower: '#F2F4F8', stripe: '#9B6BD1' },
    stations: ['福島', '米沢', '高畠', '赤湯', 'かみのやま温泉', '山形', '天童', 'さくらんぼ東根', '村山', '大石田', '新庄'],
    avgKmh: 90, headwayMin: 60, firstDep: 6 * 60, lastDep: 20 * 60,
  },
  {
    id: 'akita', name: '秋田新幹線', nameEn: 'Akita', nameZh: '秋田新干线', color: '#FB7185', relationId: 5361971,
    livery: { upper: '#D4143C', lower: '#F2F4F8', stripe: '#8C0C28' },
    stations: ['盛岡', '雫石', '田沢湖', '角館', '大曲', '秋田'],
    avgKmh: 90, headwayMin: 60, firstDep: 6 * 60, lastDep: 20 * 60,
  },
];

export const lineById = (id: string): LineDef | undefined => LINES.find((l) => l.id === id);
