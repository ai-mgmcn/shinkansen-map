// DOM + MapLibre glue. All decisions are made by the tested modules; this file only wires them up
// (and is therefore excluded from the coverage gate).
// The side panel and clock never wait for the map: tiles can be slow, the UI must not be.
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { framed, samePad, viewPadding, type Pad } from './layout';
import { SHOW_MAX_AGE_MIN, escapeHtml, formatClock, isStale, renderAlerts } from './alerts';
import { trainFreeze } from './section';
import { loadDelays, loadStatus } from './data';
import { createClock, MAX_SPEED } from './clock';
import { effectiveDelay, loadLocalDelays, saveLocalDelay, shiftedSec, withSharedSuspensions, type RemoteDelays } from './delay';
import { deviceToken, sectionLine, sendReport } from './report';
import { timetableFreshness, trainsForDay } from './freshness';
import { dataBaseUrl, jstDate, loadBestPair, type LoadedData } from './timetable-source';
import { REFRESH_EVERY_MS, needsReload, statusChanged } from './refresh';
import { startupErrorHtml, startupLang } from './startup';
import type { Network, StatusFile } from './types';
import { followPlan } from './follow';
import { motionMs } from './motion';
import { nearGuide, nearestStations, searchStations, searchTrains, walkMinutes } from './search';
import { findStation, linesAtStation, mainLines, stationBoard, stationPoints } from './board';
import { focusSelector } from './focus';
import { MODEL_ZOOM, buildTrainModel, crossScale, isModelVisible, signOf } from './train';
import { indexLine, segmentAt, type LineIndex } from './position';
import { routeSegments } from './network/route';
import { parseTripHash, routeFeatures, tripHash, tripInfo } from './trip';
import { placeFeatures } from './structure';
import { fleetGeoJSON, fleetSnapshot, nearestTrains, trainTag, type FleetSnapshot, type FleetTrain } from './fleet';
import { nearStationLabel, renderBoard, renderDelayControl, renderFleetInfo, renderFreshness, renderLegend, renderLineFilter, renderReportBox, renderSearchResults, renderSourceNote, renderStationHits, renderTrainTag, renderTripCard, speedLabel } from './view';
import { BASEMAP_KEY, basemapOf, nextBasemap, parseBasemap, type BasemapId } from './basemap';
import { registerStations, LANGS, LANG_LABEL, STORAGE_KEY, detectLang, getLang, lineName, setLang, stationName, tr, trainTitle, type Lang } from './i18n';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const readStorage = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const writeStorage = (key: string, value: string): void => {
  try { localStorage.setItem(key, value); } catch { /* storage blocked or full */ }
};
const base = import.meta.env.BASE_URL;

// Where reports go (the shared backend). Not set = no reporting, and shared data comes from a file next to the site.
const REPORT_URL = (import.meta.env.VITE_REPORT_URL as string | undefined) || '';
// The data (each timetable with its network, the status) is published apart from the site: VITE_DATA_URL (unset = the sample in data/).
const dataBase = dataBaseUrl(import.meta.env.VITE_DATA_URL as string | undefined, base);
const delaysUrl = REPORT_URL ? `${REPORT_URL.replace(/\/$/, '')}/delays.json` : `${dataBase}delays.json`;

let loadedFile: LoadedData, status: StatusFile, initialRemote: RemoteDelays | null;
try {
  [loadedFile, status, initialRemote] = await Promise.all([loadBestPair(dataBase, new Date()), loadStatus(`${dataBase}status.json`), loadDelays(delaysUrl)]);
} catch (err) {
  // The data cannot be had at all (the data site is down, or there is no address for it): say so, in the visitor's language.
  document.body.insertAdjacentHTML('beforeend', startupErrorHtml(startupLang(readStorage(STORAGE_KEY), navigator.languages)));
  document.getElementById('startup-reload')?.addEventListener('click', () => location.reload());
  throw err;
}
const network: Network = loadedFile.network; // the network this timetable was made with
const startDay = jstDate(new Date());

const clock = createClock();
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const motion = (ms: number) => motionMs(ms, reduceMotion);
const loadedTimetable = loadedFile.timetable;
if (loadedFile.skipped.length) console.warn('timetable: fell back after', loadedFile.skipped);
const freshness = timetableFreshness(loadedTimetable, new Date());
// Another day's timetable is wrong for today: keep only the trains whose label says they also run today (see trainsForDay).
const timetable = freshness.state === 'old' || freshness.state === 'future' ? trainsForDay(loadedTimetable, jstDate(new Date())) : loadedTimetable;
let remoteDelays: RemoteDelays | null = initialRemote;
let localDelays = loadLocalDelays(localStorage, new Date());
// Official status plus the suspensions several users agree on.
const liveStatus = () => withSharedSuspensions(status, remoteDelays, clock.now(), (n) => tr('alert.shared', { n }));
const delayOf = (id: string) => effectiveDelay(id, localDelays, remoteDelays, clock.now());
const delaySecOf = (id: string) => delayOf(id).min * 60;
const isNarrow = () => window.matchMedia('(max-width: 720px)').matches;
const fitPadding = () => (syncMapPadding(), framed(lastPad ?? { top: 72, right: 0, bottom: 0, left: 0 })); // the part of the map the panel leaves, with some air (measured now: the panel may just have changed)

// The camera's padding follows the panel: whatever the panel covers is not "the middle of the map" any more, so a train or station
// that is flown to ends up in the part that is still visible (beside the panel on a desktop, above the sheet on a phone).
let lastPad: Pad | null = null;
function syncMapPadding() {
  const r = $('panel').getBoundingClientRect();
  const pad = viewPadding(r, { width: window.innerWidth, height: window.innerHeight }, isNarrow());
  if (!lastPad || !samePad(lastPad, pad)) lastPad = pad;
}
// (map.setPadding would stop a flight in progress, so the padding is handed to each camera move instead.)
const clearOfPanel = () => (syncMapPadding(), lastPad ? { padding: lastPad } : {});

// Lines, plus the through routes some trains run on (a train that crosses from one line to the next stays one train).
const indices = new Map<string, LineIndex>([...network.lines, ...(timetable.routes ?? [])].map((l) => [l.id, indexLine(l)]));
// A through train is coloured by the line under it, so each route needs to know where one line hands over to the next.
{
  const byId = (id: string) => network.lines.find((l) => l.id === id);
  for (const r of timetable.routes ?? []) {
    const idx = indices.get(r.id);
    const segs = routeSegments(r, byId);
    if (idx && segs) idx.segments = segs;
  }
}
const trains = new Map(timetable.trains.map((t) => [t.id, t]));
const lineNames = () => new Map(network.lines.map((l) => [l.id, lineName(l)]));

registerStations(network.lines);
setLang(detectLang(readStorage(STORAGE_KEY), navigator.languages));

// What the panel shows: home (search, the line filter), one station's departures (board), or one train (trip).
type View = 'home' | 'board' | 'trip';
const state = {
  view: 'home' as View,
  from: 'home' as Exclude<View, 'trip'>, // where "back" goes from a train
  lineId: null as string | null, // the line filter (null = all lines)
  station: null as string | null, // the station of the board
  trainId: null as string | null,
};
const BOARD_ROWS = 12;
let boardLimit = BOARD_ROWS;
let boardNear: { distM: number; walkMin: number | null } | null = null; // the board was opened by "near me"

/** Replace a part of the panel, keeping the keyboard focus on the same control (found again by its data attribute). */
function swapHtml(el: HTMLElement, html: string) {
  const a = document.activeElement as HTMLElement | null;
  const sel = a && a !== el && el.contains(a) ? focusSelector(a.dataset) : null;
  el.innerHTML = html;
  if (sel) el.querySelector<HTMLElement>(sel)?.focus();
}
const empty = { type: 'FeatureCollection', features: [] } as GeoJSON.FeatureCollection;

let basemap: BasemapId = parseBasemap(readStorage(BASEMAP_KEY));
document.documentElement.dataset.map = basemapOf(basemap).light ? 'light' : 'dark';

const map = new maplibregl.Map({
  container: 'map',
  style: basemapOf(basemap).url,
  center: [137.5, 36.4],
  zoom: 5.1,
  pitch: 35,
  bearing: -6,
  attributionControl: { compact: true },
});
// Bottom-right: the top-right corner belongs to the clock.
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
syncMapPadding();
new ResizeObserver(syncMapPadding).observe($('panel')); // the panel opens, folds, grows: the camera keeps clear of it
window.addEventListener('resize', syncMapPadding);
// Yield camera control when the user manually pans the map while following a train.
map.on('dragstart', (e) => {
  const follow = document.getElementById('follow') as HTMLInputElement | null;
  if (e.originalEvent && state.trainId && follow?.checked) follow.checked = false;
});

// Test hook for the browser tests (stripped from production builds).
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__app = {
    map,
    stationLngLats: () => stationMarkers.map((s) => ({ name: s.name, ...s.marker.getLngLat() })),
    meLngLat: () => me?.getLngLat() ?? null,
    bodyFeatures: () => lastBody,
    fleetDotCount: () => lastFleetGeo?.features.length ?? 0,
    renderedDotCount: () => (window as any).__app.map.queryRenderedFeatures(undefined, { layers: ['fleet-dots'] }).length,
    fleet: () => (lastFleet ? { count: lastFleet.trains.length, moving: lastFleet.moving, halted: lastFleet.halted, unknown: lastFleet.unknown, ids: lastFleet.trains.map((t) => t.train.id), points: lastFleet.trains.map((t) => ({ id: t.train.id, lng: t.pos.lng, lat: t.pos.lat })) } : null),
    tagCount: () => tagMarkers.size,
    basemap: () => basemap,
    near: () => (youMarker && nearStMarker ? { you: youMarker.getLngLat(), station: nearStMarker.getLngLat(), label: nearStMarker.getElement().textContent, lineCoords: ((nearData as GeoJSON.Feature).geometry as GeoJSON.LineString | undefined)?.coordinates.length ?? 0, hasLayer: !!map.getLayer('near-line') } : null),
    routeColor: () => (routeData as GeoJSON.FeatureCollection).features?.[0]?.properties?.color ?? null,
    padding: () => lastPad,
    stationLngLat: (name: string) => { const s = findStation(network.lines, name)?.station; return s ? { lng: s.lng, lat: s.lat } : null; },
  };
}

// ---------- map layers (added once the style is ready) ----------
let layersReady = false;
let routeData: GeoJSON.Feature | GeoJSON.FeatureCollection = empty;
let nearData: GeoJSON.Feature | GeoJSON.FeatureCollection = empty;
// What was last drawn, so a new base map can be given the same trains again.
let lastFleetGeo: GeoJSON.FeatureCollection | null = null;
let lastBody: GeoJSON.FeatureCollection | null = null;
const source = (id: string) => map.getSource(id) as maplibregl.GeoJSONSource | undefined;

function initLayers() {
  if (layersReady) return;
  // Lines go under the map's own labels (place names stay readable); trains and the 3D bodies go on top.
  const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  const line = (id: string, src: string, paint: maplibregl.LineLayerSpecification['paint'], filter?: maplibregl.FilterSpecification, cap: 'round' | 'butt' = 'round') =>
    map.addLayer({ id, type: 'line', source: src, layout: { 'line-cap': cap, 'line-join': 'round' }, paint, ...(filter ? { filter } : {}) }, firstLabel);

  map.addSource('lines', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: network.lines.flatMap((l) => placeFeatures(l, { id: l.branchOf ?? l.id, color: l.color })), // a tunnel is a stretch of its own: it is drawn dashed; a spur goes with its main line
    },
  });
  map.addSource('stations', { type: 'geojson', data: stationPoints(network.lines) });
  map.addSource('fleet', { type: 'geojson', data: lastFleetGeo ?? empty });
  map.addSource('route', { type: 'geojson', data: routeData });
  map.addSource('body', { type: 'geojson', data: lastBody ?? empty });
  map.addSource('near', { type: 'geojson', data: nearData });

  const overGround: maplibregl.FilterSpecification = ['!=', ['get', 'place'], 'tunnel'];
  const underGround: maplibregl.FilterSpecification = ['==', ['get', 'place'], 'tunnel'];
  const lineWidth: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 4, 1.6, 10, 4];
  line('lines-glow', 'lines', { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 4, 10, 14], 'line-blur': 6, 'line-opacity': 0.35 }, overGround);
  line('lines', 'lines', { 'line-color': ['get', 'color'], 'line-width': lineWidth, 'line-opacity': 0.9 }, overGround);
  // A tunnel: dashed, with no glow, so it does not look like a track on the ground (the page also says so in words).
  line('lines-tunnel', 'lines', { 'line-color': ['get', 'color'], 'line-width': lineWidth, 'line-opacity': 0.9, 'line-dasharray': [1.6, 1.6] }, underGround, 'butt');
  // Stations: small rings that can be tapped (their names come from the base map). Hidden at country scale, where they would pile up.
  map.addLayer({
    id: 'stations',
    type: 'circle',
    source: 'stations',
    minzoom: 6,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 2.5, 12, 6],
      'circle-color': '#ffffff',
      'circle-stroke-color': ['get', 'color'],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 6, 1.5, 12, 3],
    },
  });
  // Fleet dots fade out as the 3D models fade in.
  // Trains outside the focused line are faded. MapLibre wants the zoom expression at the top, with the data expression inside its stops.
  const fadeDim: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], MODEL_ZOOM - 0.6, ['case', ['get', 'off'], 0.28, 1], MODEL_ZOOM, 0];
  map.addLayer({ id: 'fleet-halo', type: 'circle', source: 'fleet', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 7, 12, 14], 'circle-color': ['get', 'color'], 'circle-blur': 1, 'circle-opacity': fadeDim }});
  map.addLayer({ id: 'fleet-dots', type: 'circle', source: 'fleet', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3, 12, 6], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.2, 'circle-opacity': fadeDim, 'circle-stroke-opacity': fadeDim }});
  line('route-glow', 'route', { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 8, 10, 22], 'line-blur': 8, 'line-opacity': 0.7 }, overGround);
  line('route', 'route', { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 3, 10, 7] }, overGround);
  line('route-tunnel', 'route', { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 3, 10, 7], 'line-dasharray': [1.4, 1.4] }, underGround, 'butt');
  // The cars on the ground, and the cars inside a tunnel (faint: they are not on the surface).
  for (const [id, under, opacity] of [['body', false, 1], ['body-tunnel', true, 0.28]] as const) {
    map.addLayer({
      id,
      type: 'fill-extrusion',
      source: 'body',
      filter: ['==', ['get', 'under'], under],
      paint: {
        'fill-extrusion-color': ['get', 'color'],
        'fill-extrusion-base': ['get', 'base'],
        'fill-extrusion-height': ['get', 'height'],
        'fill-extrusion-opacity': opacity,
        'fill-extrusion-vertical-gradient': true,
      },
    });
  }

  // The way from the user to the nearest station: a bright dashed line.
  line('near-line', 'near', { 'line-color': '#38bdf8', 'line-width': 3, 'line-dasharray': [1.2, 1.6] });
  layersReady = true;
  focusLines();
}
// 'style.load' fires when the style is parsed; 'load' would also wait for every visible tile.
if (map.isStyleLoaded()) initLayers();
else map.once('style.load', initLayers);

// Station names only make sense once zoomed in; at country scale they pile up.
const syncZoom = () => {
  $('map').classList.toggle('far', map.getZoom() < 7.5);
  $('map').classList.toggle('near', map.getZoom() >= MODEL_ZOOM); // the 3D train is visible: hide the dot
};
map.on('zoom', syncZoom);
syncZoom();

function focusLines() {
  if (!layersReady) return;
  const trip = state.trainId !== null;
  // A train is open: every line steps back behind its route. Otherwise the filtered line stands out, or every line is shown.
  const on = (a: number, b: number, c: number): maplibregl.ExpressionSpecification | number =>
    trip ? a : state.lineId ? ['case', ['==', ['get', 'id'], state.lineId], b, c] : b;
  map.setPaintProperty('lines', 'line-opacity', on(0.3, 1, 0.14));
  map.setPaintProperty('lines-tunnel', 'line-opacity', on(0.3, 1, 0.14));
  map.setPaintProperty('lines-glow', 'line-opacity', on(0.12, state.lineId ? 0.45 : 0.35, 0.05));
}

function setRoute(data: GeoJSON.Feature | GeoJSON.FeatureCollection) {
  routeData = data;
  source('route')?.setData(data);
}

// ---------- side panel ----------
function showView(v: View) {
  state.view = v;
  $('home').hidden = v !== 'home';
  $('board').hidden = v !== 'board';
  $('trip').hidden = v !== 'trip';
  $('panel').classList.toggle('has-trip', v === 'trip');
  $('panel-body').scrollTop = 0;
}

let lastFilterHtml = '';
function renderHome() {
  const html = renderLineFilter(mainLines(network.lines), state.lineId);
  if (html !== lastFilterHtml) swapHtml($('filter'), (lastFilterHtml = html));
  const searching = $<HTMLInputElement>('search').value.trim() !== '';
  $('home-main').hidden = searching;
}

$('filter').addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-line]')?.dataset.line;
  if (id === undefined) return;
  state.lineId = id === '' || id === state.lineId ? null : id;
  renderHome();
  focusLines();
  renderFleet();
  const line = network.lines.find((l) => l.id === state.lineId);
  if (line) {
    const b = line.path.reduce((acc, p) => acc.extend(p), new maplibregl.LngLatBounds(line.path[0], line.path[0]));
    map.fitBounds(b, { padding: fitPadding(), pitch: 40, duration: motion(1200) });
  } else if (map.getZoom() > 7) {
    map.flyTo({ center: [137.5, 36.4], zoom: 5.4, pitch: 35, bearing: -6, duration: motion(1200), ...clearOfPanel() });
  }
});

// ---------- one station: its next trains on every line ----------
let lastBoardKey = '';
function renderBoardView(force = false) {
  if (state.view !== 'board' || !state.station) return;
  const nowSec = clock.daySec();
  // Redrawn when the minute changes (the "in 5 min" counts down), or when something it shows changed.
  const key = [state.station, Math.floor(nowSec / 60), boardLimit, getLang(), boardNear?.distM ?? ''].join('|');
  if (!force && key === lastBoardKey) return;
  lastBoardKey = key;
  const rows = stationBoard(timetable, network.lines, state.station, nowSec, boardLimit + 1);
  swapHtml($('board-body'), renderBoard(state.station, linesAtStation(network.lines, state.station), rows.slice(0, boardLimit), nowSec, { ...(boardNear ?? {}), more: rows.length > boardLimit }));
}

/** Show a station's departures and go there. `near` = it was found by "near me" (the guide on the map stays). */
function openStation(name: string, near: { distM: number; walkMin: number | null } | null = null) {
  const at = findStation(network.lines, name);
  if (!at) return;
  if (!near) clearNear();
  if (state.trainId) clearTrip(false, false);
  state.station = name;
  boardLimit = BOARD_ROWS;
  boardNear = near;
  showView('board');
  renderBoardView(true);
  setSheet(true);
  if (!near) map.flyTo({ center: [at.station.lng, at.station.lat], zoom: Math.max(map.getZoom(), 10), pitch: 40, duration: motion(1200), ...clearOfPanel() });
}

function closeBoard() {
  clearNear();
  state.station = null;
  showView('home');
  renderHome();
}

$('board-body').addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  if (t.closest('[data-more]')) {
    boardLimit += BOARD_ROWS;
    renderBoardView(true);
    return;
  }
  const id = t.closest<HTMLElement>('[data-train]')?.dataset.train;
  if (id) selectTrain(id, true);
});
$('board-back').addEventListener('click', closeBoard);
$('back').addEventListener('click', () => clearTrip(true));
window.addEventListener('hashchange', () => {
  const id = parseTripHash(location.hash);
  if (id && id !== state.trainId && trains.has(id)) selectTrain(id, false);
  else if (!id && state.trainId) clearTrip(false);
});

// ---------- selected trip ----------
let stationMarkers: { el: HTMLElement; name: string; marker: maplibregl.Marker }[] = [];
let me: maplibregl.Marker | null = null;
let meLabel: HTMLElement | null = null;

function clearMarkers() {
  stationMarkers.forEach((s) => s.marker.remove());
  stationMarkers = [];
  me?.remove();
  me = null;
  syncTags([]);
}

/** Close the open train. `goBack`: show what was there before it (the station it was picked from, or home). */
function clearTrip(updateHash: boolean, goBack = true) {
  state.trainId = null;
  clearMarkers();
  model = null;
  lastBody = null;
  setRoute(empty);
  source('body')?.setData(empty);
  if (updateHash && location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (goBack) {
    if (state.from === 'board' && state.station) {
      showView('board');
      renderBoardView(true);
    } else {
      showView('home');
      renderHome();
    }
  }
  setFleet(true); // with no train open, every train is on the map
  focusLines();
}

function selectTrain(id: string, updateHash: boolean) {
  const train = trains.get(id);
  const idx = train && indices.get(train.line);
  if (!train || !idx) return;
  if (fleetOn) setFleet(false);
  if (state.view !== 'trip') state.from = state.view === 'board' ? 'board' : 'home';
  if (state.from !== 'board') clearNear();
  clearMarkers();
  state.trainId = id;
  if (updateHash) history.replaceState(null, '', tripHash(id));

  const color = idx.line.color;
  const f0 = trainFreeze(liveStatus(), train, idx.line.stations, clock.now(), clock.daySec());
  setRoute({ type: 'FeatureCollection', features: routeFeatures(train, idx, { color: f0.suspended ? '#fb7185' : color }) });

  const now0 = clock.now();
  const fz0 = trainFreeze(liveStatus(), train, idx.line.stations, now0, clock.daySec());
  const info = tripInfo(train, idx, shiftedSec(clock.daySec(), delaySecOf(id)), { suspended: fz0.suspended, freezeAtSec: fz0.freezeAtSec })!;
  for (const s of info.stops) {
    const el = document.createElement('div');
    el.className = `st ${s.state}`;
    el.style.setProperty('--c', color);
    el.innerHTML = `<i></i><span>${escapeHtml(stationName(idx.line, s.name))}</span>`;
    stationMarkers.push({ el, name: s.name, marker: new maplibregl.Marker({ element: el }).setLngLat([s.lng, s.lat]).addTo(map) });
  }

  const meEl = document.createElement('div');
  meEl.className = 'me';
  meEl.style.setProperty('--c', color);
  meLabel = document.createElement('div');
  meLabel.className = 'me-label';
  meLabel.textContent = tr('me.here');
  meEl.appendChild(meLabel);
  const start = info.marker ?? { lng: info.stops[0]!.lng, lat: info.stops[0]!.lat, bearing: 0, dist: null };
  me = new maplibregl.Marker({ element: meEl }).setLngLat([start.lng, start.lat]).addTo(map);

  renderReport();
  showView('trip');
  focusLines();
  tick(); // fill the card now instead of waiting for the next second
  map.flyTo({ center: [start.lng, start.lat], zoom: MODEL_ZOOM + 0.6, pitch: 62, bearing: start.bearing, duration: motion(1600), ...clearOfPanel() });
  lastFollow = Date.now(); // let the opening flight finish before follow-mode ticks take over
  collapseSheetOnPhone();
}

// ---------- all trains ----------
let fleetOn = false;
let lastFleet: FleetSnapshot | null = null;
const MAX_MODELS = 40;
const MAX_TAGS = 12; // floating labels only for the trains nearest the centre, or they pile up

// ---------- floating train labels (zoomed in) ----------
const tagMarkers = new Map<string, { marker: maplibregl.Marker; el: HTMLElement; html: string }>();

function syncTags(list: FleetTrain[]) {
  const keep = new Set(list.map((t) => t.train.id));
  for (const [id, t] of tagMarkers) {
    if (!keep.has(id)) {
      t.marker.remove();
      tagMarkers.delete(id);
    }
  }
  for (const ft of list) {
    const html = renderTrainTag(trainTag(ft), segmentAt(ft.idx, ft.pos.dist).color);
    let t = tagMarkers.get(ft.train.id);
    if (!t) {
      const el = document.createElement('div');
      el.className = 'train-tag';
      el.dataset.train = ft.train.id;
      el.addEventListener('click', () => state.trainId !== ft.train.id && selectTrain(ft.train.id, true));
      t = { el, html: '', marker: new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -20] }).setLngLat([ft.pos.lng, ft.pos.lat]).addTo(map) };
      tagMarkers.set(ft.train.id, t);
    }
    if (t.html !== html) t.el.innerHTML = t.html = html;
    t.marker.setLngLat([ft.pos.lng, ft.pos.lat]);
  }
}

function setFleet(on: boolean) {
  fleetOn = on;
  if (!on) {
    lastFleet = null;
    lastFleetGeo = null;
    syncTags([]);
    source('fleet')?.setData(empty);
    if (!state.trainId) {
      lastBody = null;
      source('body')?.setData(empty);
    }
  }
  renderFleet();
}

function renderFleet() {
  if (!fleetOn) return;
  const snap = fleetSnapshot(timetable, indices, liveStatus(), clock.now(), state.lineId, delaySecOf);
  lastFleet = snap;
  const info = renderFleetInfo(snap, network.lines.find((l) => l.id === state.lineId));
  if ($('fleet-info').textContent !== info) $('fleet-info').textContent = info;
  lastFleetGeo = fleetGeoJSON(snap, state.lineId);
  source('fleet')?.setData(lastFleetGeo);

  // Zoomed in: the nearest trains become 3D models. Further out they stay moving dots.
  const zoom = map.getZoom();
  if (isModelVisible(zoom)) {
    const c = map.getCenter();
    const features = nearestTrains(snap, { lng: c.lng, lat: c.lat }, MAX_MODELS).flatMap(
      (t) => buildTrainModel(t.idx, t.pos.dist, signOf(t.train.dir), 1, t.idx.line.livery, undefined, crossScale(zoom, t.pos.lat)).features,
    );
    lastBody = { type: 'FeatureCollection', features };
    source('body')?.setData(lastBody);
    syncTags(nearestTrains(snap, { lng: c.lng, lat: c.lat }, MAX_TAGS));
  } else {
    syncTags([]);
    if (lastBody) {
      lastBody = null;
      source('body')?.setData(empty);
    }
  }
}

// A tap on the map: a train opens that train, a station opens its departures. A train wins where both are under the finger.
const TAP_PX = 10;
map.on('click', (e) => {
  if (!layersReady) return;
  const box: [maplibregl.PointLike, maplibregl.PointLike] = [[e.point.x - TAP_PX, e.point.y - TAP_PX], [e.point.x + TAP_PX, e.point.y + TAP_PX]];
  const hit = map.queryRenderedFeatures(box, { layers: ['fleet-dots', 'stations'] });
  const train = hit.find((f) => f.layer.id === 'fleet-dots')?.properties?.id as string | undefined;
  if (train) return selectTrain(train, true);
  const station = hit.find((f) => f.layer.id === 'stations')?.properties?.name as string | undefined;
  if (station) openStation(station);
});
map.on('mouseenter', 'stations', () => (map.getCanvas().style.cursor = 'pointer'));
map.on('mouseleave', 'stations', () => (map.getCanvas().style.cursor = ''));
const fleetPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'train-popup', offset: 12 });
map.on('mousemove', 'fleet-dots', (e) => {
  const f = e.features?.[0];
  if (!f) return;
  map.getCanvas().style.cursor = 'pointer';
  fleetPopup.setLngLat(e.lngLat).setHTML(`<b>${escapeHtml(String(f.properties?.name))}</b>`).addTo(map);
});
map.on('mouseleave', 'fleet-dots', () => {
  map.getCanvas().style.cursor = '';
  fleetPopup.remove();
});

// ---------- clock-driven refresh ----------
const renderFresh = () => ($('fresh').innerHTML = renderFreshness(freshness));
const renderNotes = () => ($('notes').innerHTML = renderSourceNote(timetable.illustrative, `${status.source}${isStale(status.updatedAt, new Date(), SHOW_MAX_AGE_MIN) ? tr('note.stale') : ''}`, timetable.date));

let lastFollow = 0;
let lastCard = '';
let lastDisHtml = '';
let stopsExpanded = false; // the folded stop list of the selected train is opened (reset for another train)
let lastStopsTrain = '';
let lastDelayHtml = '';
let model: { idx: LineIndex; dist: number; sign: 1 | -1; lat: number } | null = null;

/** Draw the 3D train, but only once zoomed in: further out it is just the moving dot. */
function drawTrain() {
  const zoom = map.getZoom();
  if (fleetOn) return; // the fleet draws its own models
  if (!model || !isModelVisible(zoom)) {
    if (lastBody) source('body')?.setData(empty);
    lastBody = null;
    return;
  }
  lastBody = buildTrainModel(model.idx, model.dist, model.sign, 1, model.idx.line.livery, undefined, crossScale(zoom, model.lat));
  source('body')?.setData(lastBody);
}
map.on('zoom', drawTrain);

function tick() {
  const now = clock.now();
  const nowSec = clock.daySec();
  const clockText = formatClock(nowSec);
  if ($('clock').textContent !== clockText) $('clock').textContent = clockText;
  syncTimeBar(nowSec);
  // Lists that say "in 5 min" count down with the clock (they used to stay as they were until the next click).
  renderBoardView();
  runSearch();

  const train = state.trainId ? trains.get(state.trainId) : undefined;
  const idx = train && indices.get(train.line);
  if (!train || !idx) return;

  const fz = trainFreeze(liveStatus(), train, idx.line.stations, now, nowSec);
  const dis = fz.dis;
  const delay = delayOf(train.id);
  const at = shiftedSec(nowSec, delay.min * 60);
  const info = tripInfo(train, idx, at, { suspended: fz.suspended, freezeAtSec: fz.freezeAtSec });
  if (!info) return;

  if (lastStopsTrain !== train.id) stopsExpanded = false; // another train: the stop list starts folded again
  lastStopsTrain = train.id;
  const cardHtml = renderTripCard(info, idx.line, trainTitle(idx.line, info.dest, undefined, train), delay.min, stopsExpanded);
  if (cardHtml !== lastCard) swapHtml($('trip-card'), (lastCard = cardHtml)); // redrawn when anything in it changes; a focused stop keeps its focus
  const delayHtml = renderDelayControl(delay);
  if (delayHtml !== lastDelayHtml) swapHtml($('delay-box'), (lastDelayHtml = delayHtml));
  const disHtml = dis ? renderAlerts({ ...status, updatedAt: now.toISOString(), lines: [dis] }, lineNames(), now, (id, ja) => { const l = network.lines.find((x) => x.id === id); return l ? stationName(l, ja) : ja; }) : '';
  if (disHtml !== lastDisHtml) $('disruption').innerHTML = lastDisHtml = disHtml; // not rebuilt every tick: a selection in it survives, and a screen reader hears it once

  for (const sm of stationMarkers) {
    const s = info.stops.find((x) => x.name === sm.name);
    if (s) sm.el.className = `st ${s.state}`;
  }

  const m = info.marker;
  if (me) {
    me.getElement().style.display = m ? '' : 'none'; // unknown place (suspended, no start time): show nothing
    me.getElement().classList.toggle('halted', info.suspended);
  }
  if (m && me) {
    me.setLngLat([m.lng, m.lat]);
    model = m.dist === null ? null : { idx, dist: m.dist, sign: signOf(train.dir), lat: m.lat };
    syncTags(info.position && isModelVisible(map.getZoom()) ? [{ train, idx, pos: info.position, halted: info.suspended, at, delaySec: delay.min * 60 }] : []);
    drawTrain();
    if (meLabel) {
      // Positions come from the timetable, so on a suspended line say plainly where the estimate comes from.
      meLabel.textContent = info.suspended ? tr('me.halted') : info.phase === 'stopped' ? tr('me.stopped') : tr('me.here');
    }
    // Do not keep dragging the camera for a train that is not moving.
    const plan = !info.suspended && $<HTMLInputElement>('follow').checked ? followPlan(clock.speed(), Date.now() - lastFollow) : null;
    if (plan) {
      lastFollow = Date.now();
      const camera = { center: [m.lng, m.lat] as [number, number], ...clearOfPanel() };
      if (plan.duration === 0) map.jumpTo(camera);
      else map.easeTo({ ...camera, duration: motion(plan.duration), easing: (t) => t });
    }
  } else {
    model = null;
    lastBody = null;
    source('body')?.setData(empty);
  }
}

// ---------- language ----------
function renderLangButtons() {
  $('lang').innerHTML = LANGS.map((l) => `<button type="button" data-lang="${l}" aria-pressed="${l === getLang()}">${LANG_LABEL[l]}</button>`).join('');
}
function applyLang() {
  document.documentElement.lang = getLang();
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => (el.textContent = tr(el.dataset.i18n!)));
  $('tb-live').querySelector('span')!.textContent = tr('time.live');
  $('lang').setAttribute('aria-label', tr('lang.label'));
  renderLangButtons();
  lastFilterHtml = '';
  renderHome();
  renderBoardView(true);
  $('legend').innerHTML = renderLegend();
  renderNotes();
  renderFleet();
  lastCard = '';
  lastDelayHtml = '';
  renderStyleButton();
  labelNear();
  renderReport();
  renderFresh();
  renderSpeeds();
  document.querySelectorAll<HTMLElement>('[data-i18n-attr]').forEach((el) => {
    for (const pair of el.dataset.i18nAttr!.split(';')) {
      const [attr, key] = pair.split(':');
      if (attr && key) el.setAttribute(attr, tr(key));
    }
  });
  runSearch(true);
  const open = state.trainId ? trains.get(state.trainId) : undefined;
  const line = open ? indices.get(open.line)?.line : undefined;
  if (line) for (const sm of stationMarkers) sm.el.querySelector('span')!.textContent = stationName(line, sm.name);
  tagMarkers.forEach((t) => (t.html = '')); // re-render the labels in the new language
  tick();
}
$('lang').addEventListener('click', (e) => {
  const l = (e.target as HTMLElement).closest<HTMLElement>('[data-lang]')?.dataset.lang as Lang | undefined;
  if (!l || l === getLang()) return;
  setLang(l);
  writeStorage(STORAGE_KEY, l);
  applyLang();
});

// ---------- delay adjustment ----------
$('delay-box').addEventListener('click', (e) => {
  const step = (e.target as HTMLElement).closest<HTMLElement>('[data-delay]')?.dataset.delay;
  const id = state.trainId;
  if (!step || !id) return;
  const cur = delayOf(id).min;
  const next = step === 'reset' ? 0 : cur + Number(step);
  localDelays = saveLocalDelay(localStorage, new Date(), id, next);
  // Clearing to zero (via reset or stepping down) must also override a shared delay, or the button would seem to do nothing.
  if ((step === 'reset' || next <= 0) && delayOf(id).min !== 0) {
    localDelays.set(id, 0);
  }
  lastDelayHtml = '';
  lastCard = '';
  tick();
});
// Shared delay reports (optional file written by a backend): refresh once a minute.
setInterval(async () => {
  const r = await loadDelays(delaysUrl);
  if (r) remoteDelays = r;
}, 60_000);

// A page that stays open keeps up with the data: a new day or a newly published timetable reloads it (the open train is in the
// address, so it is still there), a changed status is swapped in place. Looked at every few minutes and when the tab comes back.
let refreshing = false;
async function refreshData() {
  if (refreshing) return;
  refreshing = true;
  try {
    const [file, st] = await Promise.all([loadBestPair(dataBase, new Date()), loadStatus(`${dataBase}status.json`)]);
    if (needsReload(loadedFile.timetable, file.timetable, startDay, jstDate(new Date()))) {
      location.reload();
      return;
    }
    if (st.source !== 'unavailable' && statusChanged(status, st)) {
      status = st;
      renderNotes();
      lastDelayHtml = '';
      lastCard = '';
      tick();
    }
  } catch {
    // offline or the site is down for the moment: what is shown stays, and the next look tries again
  } finally {
    refreshing = false;
  }
}
setInterval(refreshData, REFRESH_EVERY_MS);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void refreshData());
window.addEventListener('online', () => void refreshData());

// ---------- search and stations near me ----------
const lineOfTrain = (id: string) => indices.get(id)?.line;
let lastSearchKey = '';
/** The results of the search box. Redrawn when the text changes, and every minute (they say "running" / "in 5 min"). */
function runSearch(force = false) {
  const q = $<HTMLInputElement>('search').value;
  const box = $('search-results');
  const nowSec = clock.daySec();
  const key = `${q}|${Math.floor(nowSec / 60)}|${getLang()}`;
  if (!force && key === lastSearchKey) return;
  lastSearchKey = key;
  $('home-main').hidden = q.trim() !== '';
  if (q.trim() === '') {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.hidden = false;
  const stations = searchStations(network.lines, q);
  const trainsFound = searchTrains(timetable.trains, lineOfTrain, q, nowSec);
  swapHtml(box, stations.length + trainsFound.length === 0 ? renderSearchResults([], lineOfTrain, nowSec) : renderStationHits(stations) + (trainsFound.length ? renderSearchResults(trainsFound, lineOfTrain, nowSec) : ''));
}
$('search').addEventListener('input', () => runSearch(true));
$('search-results').addEventListener('click', (e) => {
  const hit = (e.target as HTMLElement).closest<HTMLElement>('[data-hit-station]');
  if (hit) {
    // the board takes the place of the search: back from it is the plain home view (a train keeps its results, to pick another)
    $<HTMLInputElement>('search').value = '';
    runSearch(true);
    return openStation(hit.dataset.hitStation!);
  }
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-train]')?.dataset.train;
  if (id) selectTrain(id, true);
});
// Where the user is and where the nearest station lies: a marker, a dashed line and a labelled station.
let youMarker: maplibregl.Marker | null = null;
let nearStMarker: maplibregl.Marker | null = null;
let nearInfo: { name: string; distM: number } | null = null;

function clearNear() {
  youMarker?.remove();
  nearStMarker?.remove();
  youMarker = null;
  nearStMarker = null;
  nearInfo = null;
  nearData = empty;
  source('near')?.setData(empty);
  boardNear = null;
  $('near-msg').hidden = true;
}
function labelNear() {
  if (youMarker) youMarker.getElement().querySelector('span')!.textContent = tr('near.you');
  if (nearStMarker && nearInfo) nearStMarker.getElement().querySelector('span')!.textContent = nearStationLabel(stationLabelOf(nearInfo.name), nearInfo.distM, walkMinutes(nearInfo.distM));
}
function stationLabelOf(ja: string) {
  const l = network.lines.find((x) => x.stations.some((s) => s.name === ja));
  return l ? stationName(l, ja) : ja;
}

$('near-btn').addEventListener('click', () => {
  const fail = () => {
    $('near-msg').hidden = false;
    $('near-msg').textContent = tr('near.denied');
  };
  if (!navigator.geolocation) return fail();
  navigator.geolocation.getCurrentPosition(
    (p) => {
      const here = { lng: p.coords.longitude, lat: p.coords.latitude };
      const [n] = nearestStations(network.lines, here.lng, here.lat, 1);
      if (!n) return fail();
      clearNear();
      openStation(n.station.name, { distM: n.distM, walkMin: walkMinutes(n.distM) }); // its departures, with how far it is

      const you = document.createElement('div');
      you.className = 'you';
      you.innerHTML = `<i></i><span>${escapeHtml(tr('near.you'))}</span>`;
      youMarker = new maplibregl.Marker({ element: you }).setLngLat([here.lng, here.lat]).addTo(map);
      const st = document.createElement('div');
      st.className = 'near-st';
      st.style.setProperty('--c', n.line.color);
      st.innerHTML = '<i></i><span></span>';
      nearStMarker = new maplibregl.Marker({ element: st }).setLngLat([n.station.lng, n.station.lat]).addTo(map);
      nearInfo = { name: n.station.name, distM: n.distM };
      labelNear();

      const g = nearGuide(here, n.station);
      nearData = g.line;
      source('near')?.setData(g.line);
      map.fitBounds(g.bounds, { padding: fitPadding(), maxZoom: 15, duration: motion(1200) });
    },
    fail,
    { timeout: 8000, maximumAge: 60_000 },
  );
});

// ---------- time (replay): opened from the clock ----------
const SPEEDS = [1, 60, 600, MAX_SPEED];
function renderSpeeds() {
  swapHtml($('tb-speeds'), SPEEDS.map((n) => `<button type="button" data-speed="${n}" aria-pressed="${clock.speed() === n && !clock.isLive()}">${speedLabel(n)}</button>`).join(''));
}
function syncTimeBar(nowSec: number) {
  const live = clock.isLive();
  const hm = formatClock(nowSec).slice(0, 5);
  if ($('tb-time').textContent !== hm) $('tb-time').textContent = hm;
  $('tb-live').classList.toggle('on', live);
  $('tb-live').setAttribute('aria-pressed', String(live));
  // The clock says when it is not the real time: paused, or replaying at a speed.
  const mode = live ? '' : clock.speed() === 0 ? '⏸' : speedLabel(clock.speed());
  if ($('clock-mode').textContent !== mode) $('clock-mode').textContent = mode;
  $('clock-mode').hidden = live;
  $('clock-btn').classList.toggle('replay', !live);
  const slider = $<HTMLInputElement>('tb-slider');
  if (document.activeElement !== slider) slider.value = String(Math.min(nowSec, 86340));
}
const timeChanged = () => {
  renderSpeeds();
  renderBoardView(true);
  runSearch(true);
};
$('tb-slider').addEventListener('input', (e) => {
  clock.goTo(Number((e.target as HTMLInputElement).value));
  clock.setSpeed(0);
  timeChanged();
});
$('tb-speeds').addEventListener('click', (e) => {
  const n = (e.target as HTMLElement).closest<HTMLElement>('[data-speed]')?.dataset.speed;
  if (n === undefined) return;
  clock.setSpeed(Number(n));
  renderSpeeds();
});
$('tb-live').addEventListener('click', () => {
  clock.live();
  timeChanged();
});
function setTimebar(open: boolean) {
  $('timebar').hidden = !open;
  $('clock-btn').setAttribute('aria-expanded', String(open));
}
$('clock-btn').addEventListener('click', () => setTimebar($('clock-btn').getAttribute('aria-expanded') !== 'true'));
// Closed again by Escape, or by a tap anywhere else.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('timebar').hidden) {
    setTimebar(false);
    $('clock-btn').focus();
  }
});
document.addEventListener('pointerdown', (e) => {
  const t = e.target as Node;
  if (!$('timebar').hidden && !$('timebar').contains(t) && !$('clock-btn').contains(t)) setTimebar(false);
});

// ---------- bottom sheet (phones) ----------
function collapseSheetOnPhone() {
  if (isNarrow()) setSheet(false);
}
function setSheet(open: boolean) {
  $('panel').classList.toggle('collapsed', !open);
  $('sheet-handle').setAttribute('aria-expanded', String(open));
}
$('sheet-handle').addEventListener('click', () => setSheet($('panel').classList.contains('collapsed')));

// ---------- start (last: everything above must be defined first) ----------
applyLang();
setFleet(true); // the first screen already has every train moving (a train in the address is opened just below)
// 4 times a second so moving dots and trains glide instead of jumping once a second.
setInterval(() => {
  tick();
  if (fleetOn) renderFleet();
}, 250);
map.on('zoom', () => fleetOn && renderFleet());

const fromHash = parseTripHash(location.hash);
if (fromHash && trains.has(fromHash)) selectTrain(fromHash, false);


// Offline support: only in the built site (the dev server must always serve fresh files).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(`${base}sw.js`).catch(() => {});
}

// ---------- reports to the shared backend (only when VITE_REPORT_URL is set) ----------
function renderReport() {
  const box = $('report-box');
  const train = state.trainId ? trains.get(state.trainId) : undefined;
  const idx = train && indices.get(train.line);
  if (!REPORT_URL || !train || !idx) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = renderReportBox(train.stops.map((s) => ({ value: s.station, label: stationName(idx.line, s.station) })));
}
const reportMsg = (key: string) => {
  const el = document.getElementById('report-msg');
  if (el) el.textContent = tr(key);
};
$('report-box').addEventListener('click', async (e) => {
  const action = (e.target as HTMLElement).closest<HTMLElement>('[data-report]')?.dataset.report;
  const train = state.trainId ? trains.get(state.trainId) : undefined;
  if (!action || !train) return;
  const token = deviceToken(localStorage);
  const result = (r: string) => reportMsg(r === 'sent' ? 'report.sent' : r === 'limited' ? 'report.limited' : 'report.failed');
  if (action === 'delay') {
    const d = delayOf(train.id);
    if (d.source !== 'manual') return reportMsg('report.need');
    return result(await sendReport(REPORT_URL, token, { kind: 'delay', trainId: train.id, delayMin: d.min }));
  }
  const from = $<HTMLSelectElement>('rs-from').value;
  const to = $<HTMLSelectElement>('rs-to').value;
  if (from === to) return reportMsg('report.same');
  const line = sectionLine(network.lines, train, from, to);
  if (!line) return reportMsg('report.failed');
  result(await sendReport(REPORT_URL, token, { kind: 'suspension', line, from, to, ...(action === 'clear' ? { clear: true } : {}) }));
});

// ---------- base map look ----------
function renderStyleButton() {
  const styleBtn = $('style-btn');
  const b = basemapOf(basemap);
  styleBtn.textContent = b.icon;
  const label = tr('style.label', { name: tr(`style.${b.id}`) });
  styleBtn.setAttribute('aria-label', label);
  styleBtn.title = label;
}
$('style-btn').addEventListener('click', () => {
  basemap = nextBasemap(basemap);
  writeStorage(BASEMAP_KEY, basemap);
  document.documentElement.dataset.map = basemapOf(basemap).light ? 'light' : 'dark';
  layersReady = false; // a new style starts empty: our lines, trains and route are added again once it has loaded
  map.once('style.load', initLayers);
  map.setStyle(basemapOf(basemap).url, { diff: false });
  renderStyleButton();
});

// A stop in the list of the selected train: fly to that station.
function flyToStop(name: string) {
  const m = stationMarkers.find((x) => x.name === name);
  if (!m) return;
  $<HTMLInputElement>('follow').checked = false; // looking around: stop dragging the camera back to the train
  const c = m.marker.getLngLat();
  map.flyTo({ center: [c.lng, c.lat], zoom: Math.max(map.getZoom(), 9), duration: motion(900), ...clearOfPanel() });
}
$('trip-card').addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const fold = t.closest<HTMLElement>('[data-stops]')?.dataset.stops;
  if (fold) {
    // open / fold the stop list: redraw at once, and keep what the user was looking at on screen
    stopsExpanded = fold === 'all';
    lastCard = '';
    tick();
    return;
  }
  const name = t.closest<HTMLElement>('[data-stop]')?.dataset.stop;
  if (name) flyToStop(name);
});
$('trip-card').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const name = (e.target as HTMLElement).closest<HTMLElement>('[data-stop]')?.dataset.stop;
  if (name) {
    e.preventDefault();
    flyToStop(name);
  }
});
