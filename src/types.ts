// Shared data contract. Whatever produces status.json must match StatusFile.

/** Track and stations, from OpenStreetMap (© OpenStreetMap contributors, ODbL), published with each timetable on the data site. */
export interface NetStation {
  name: string; // Japanese name; also the key trains refer to
  nameEn?: string;
  nameZh?: string;
  lng: number; // snapped onto the track
  lat: number;
  dist: number; // metres from the start of the line's path
}

/** Paint scheme of a line's trains. Approximate: not checked against official colour specifications. */
export interface Livery {
  upper: string; // roof / upper body
  lower: string; // lower body
  stripe: string; // belt line under the windows
}

export interface NetLine {
  id: string;
  name: string;
  nameEn: string;
  nameZh?: string;
  color: string; // map line colour (UI)
  livery: Livery;
  path: [number, number][]; // [lng, lat], from the first to the last station
  length: number; // metres
  stations: NetStation[];
  /** Set on a through route made of several lines (e.g. Tokaido + Sanyo): the ids of those lines. */
  members?: string[];
  /** Set on a short spur that is run as part of another line (Echigo-Yuzawa - Gala-Yuzawa, part of the Joetsu line): the id of that
   *  line. It is drawn and its trains are placed on it, but it is not a line of its own in the panel (no filter button, no second tag). */
  branchOf?: string;
  /** Stretches (metres along `path`, from..to) that run in a tunnel / on a bridge or viaduct. Absent = unknown, drawn as ground. */
  tunnels?: [number, number][];
  viaducts?: [number, number][];
}

export interface Network {
  source: string;
  generatedAt: string; // ISO 8601
  /** Fingerprint of the lines: a timetable names the version it was made with (Timetable.networkVersion). */
  version?: string;
  lines: NetLine[];
}

export interface Stop {
  station: string; // NetStation.name within the train's line
  arr: number; // seconds since JST midnight (may exceed 86400 after midnight)
  dep: number;
}

export type Direction = 'down' | 'up'; // down = along the line's station order, up = reverse

export interface Train {
  id: string;
  line: string; // NetLine.id
  dir: Direction;
  name: string;
  /** For a train on a through route: the lines it runs on, in travel order. */
  lines?: string[];
  /** The timetable's own 下り (down) / 上り (up) for the whole run; `dir` is relative to the line or route. */
  way?: Direction;
  /** The timetable's 運転曜日: "毎日" = runs every day; anything else (or none) = only on some days. */
  days?: string;
  kind?: string; // service type key, e.g. "nozomi"
  no?: string; // service number, e.g. "101"
  stops: Stop[];
}

export interface Timetable {
  /** Format version of this file (see SCHEMA_VERSION in data.ts). */
  schemaVersion?: number;
  source: string; // shown in the UI
  updatedAt: string; // ISO 8601
  illustrative: boolean; // true = not a real timetable
  /** The day (YYYY-MM-DD, JST) this timetable is for; trains are placed by time of day, so it must be today. */
  date?: string;
  /** The version of the network it was made with: it is shown only with that network (see pairProblem in data.ts). */
  networkVersion?: string;
  trains: Train[];
  /** Through routes (virtual lines) that some trains run on. */
  routes?: NetLine[];
}

export type LineStatusKind = 'normal' | 'delay' | 'suspended' | 'unknown';

export interface LineStatus {
  line: string; // NetLine.id
  kind: LineStatusKind;
  cause?: string;
  detail?: string;
  /** A suspension of only part of the line: between these two stations (Japanese names, either order). */
  from?: string;
  to?: string;
  /** ISO 8601 time the disruption began. Lets the UI freeze trains where they were at that moment. */
  since?: string;
  /** ISO 8601 time this notice was issued by the operator. Without it the file's `updatedAt` stands in. */
  at?: string;
}

export interface StatusFile {
  source: string;
  updatedAt: string; // ISO 8601
  lines: LineStatus[];
}

export interface TrainPosition {
  id: string;
  name: string;
  line: string;
  dir: Direction;
  lng: number;
  lat: number;
  bearing: number; // degrees clockwise from north, direction of travel
  dist: number; // metres along the line's path
  state: 'running' | 'stopped';
}
