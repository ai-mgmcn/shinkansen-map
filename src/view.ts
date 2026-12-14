// HTML builders for the side panel. Pure functions: easy to test, and every dynamic string is escaped.
import { escapeHtml as e } from './alerts';
import type { Delay } from './delay';
import type { Freshness } from './freshness';
import { lineName, lineShort, stationName, tr, trainTitle } from './i18n';
import { fleetSummary } from './fleet';
import type { BoardRow } from './board';
import type { FleetSnapshot, TrainTag } from './fleet';
import type { StationHit, SearchHit } from './search';
import { formatDuration, formatHm, type TripInfo } from './trip';
import { placeAt } from './structure';
import type { NetLine } from './types';





const phaseLabel = (p: TripInfo['phase']) => tr(`phase.${p}`);

const kv = (k: string, v: string) => `<div class="kv"><span>${e(k)}</span><b>${e(v)}</b></div>`;

/** "In a tunnel" / "On a viaduct" while the train is on such a stretch (nothing on the ground, or when its place is unknown). */
function placePill(info: TripInfo, line: NetLine): string {
  const d = info.marker?.dist;
  if (info.suspended || d === null || d === undefined) return '';
  const place = placeAt(line, d);
  return place === 'ground' ? '' : `<span class="place place-${place}">${e(tr(`place.${place}`))}</span>`;
}

export function renderTripCard(info: TripInfo, line: NetLine, trainName: string, delayMin = 0, stopsExpanded = false): string {
  const nm = (ja: string) => stationName(line, ja);
  const late = delayMin * 60; // the clock times shown are the real ones: the timetable's plus the delay
  const pct = Math.round(info.progress * 100);
  const dots = info.stops
    .map((s, i) => {
      const left = info.stops.length === 1 ? 0 : (i / (info.stops.length - 1)) * 100;
      return `<i class="sd ${s.state}" style="left:${left.toFixed(2)}%" title="${e(nm(s.name))}"></i>`;
    })
    .join('');

  let rows: string;
  if (info.suspended) {
    // Nothing moves and no arrival can be promised: say so instead of counting down.
    rows =
      kv(tr('trip.arrivalLater'), tr('trip.afterResume')) +
      (info.marker ? '' : kv(tr('trip.position'), tr('trip.unknown'))) +
      (info.nextStop ? kv(tr('trip.next'), nm(info.nextStop.name)) : '');
  } else {
    rows =
      (info.nextStop
        ? kv(tr('trip.next'), nm(info.nextStop.name)) +
          kv(tr('trip.eta'), tr('trip.etaValue', { d: formatDuration(info.etaSec ?? 0), t: formatHm(info.nextStop.arr + late) }))
        : `<div class="kv"><span>${e(tr('trip.arrivedAll'))}</span><b></b></div>`) +
      kv(tr('trip.remain'), tr('trip.etaValue', { d: formatDuration(info.remainingSec ?? 0), t: formatHm(info.endSec + late) }));
  }

  return (
    `<div class="trip${info.suspended ? ' suspended' : ''}" style="--c:${e(line.color)}">` +
    `<div class="trip-h"><span class="pill${info.suspended ? ' bad' : ''}">${e(phaseLabel(info.phase))}</span>${placePill(info, line)}<b>${e(trainName)}</b></div>` +
    `<div class="route"><span>${e(nm(info.origin))}</span><i>→</i><span>${e(nm(info.dest))}</span></div>` +
    `<div class="bar"><div class="fill" style="width:${pct}%"></div>${dots}</div>` +
    kv(tr('trip.progress'), `${pct}%`) +
    (delayMin > 0 ? kv(tr('delay.title'), tr('delay.min', { m: delayMin })) : '') +
    rows +
    renderStopList(info, line, delayMin, stopsExpanded) +
    `</div>`
  );
}

/** Up to this many stops are always shown in full. */
export const STOPS_ALWAYS_ALL = 8;

/**
 * Which stops to show while the list is folded: the first and the last stop, the one just passed, the next one and the
 * three after it. Everything else is folded into a "N stops" row. Sorted, no duplicates.
 */
export function visibleStops(states: ('passed' | 'next' | 'upcoming')[]): number[] {
  const n = states.length;
  const next = states.indexOf('next');
  const anchor = next >= 0 ? next : n - 1; // arrived: the end of the run
  const keep = new Set<number>([0, n - 1]);
  for (let i = anchor - 1; i <= anchor + 3; i++) if (i >= 0 && i < n) keep.add(i);
  return [...keep].sort((x, y) => x - y);
}

/**
 * The stops of the train as a vertical timeline: passed ones greyed, the next one (or the one it is standing at) lit,
 * each with its clock time (the first stop shows its departure). A row is clickable: the page flies to it.
 * A long run is folded to the stops that matter now and can be opened with one tap; the list never scrolls by itself,
 * so the panel is the only thing that scrolls.
 */
export function renderStopList(info: TripInfo, line: NetLine, delayMin = 0, expanded = false): string {
  const late = delayMin * 60;
  const total = info.stops.length;
  const foldable = total > STOPS_ALWAYS_ALL;
  const show = !foldable || expanded ? info.stops.map((_, i) => i) : visibleStops(info.stops.map((s) => s.state));
  const row = (i: number) => {
    const s = info.stops[i]!;
    // While it dwells at a station that station is already "passed" (its arrival is behind us) and the next one is the stop after it.
    const here = info.phase === 'stopped' && s.state === 'passed' && info.stops[i + 1]?.state === 'next';
    const cls = `stop ${s.state}${here ? ' here' : ''}${i === 0 ? ' first' : ''}${i === total - 1 ? ' last' : ''}`;
    const note = here ? tr('trip.stopHere') : s.state === 'next' ? tr('trip.stopNext') : '';
    const time = formatHm((i === 0 ? s.dep : s.arr) + late);
    return `<li class="${cls}" data-stop="${e(s.name)}" tabindex="0"><i></i><span class="nm">${e(stationName(line, s.name))}${note ? `<small>${e(note)}</small>` : ''}</span><time>${e(time)}</time></li>`;
  };
  const items: string[] = [];
  show.forEach((i, k) => {
    const hidden = k === 0 ? 0 : i - show[k - 1]! - 1;
    if (hidden > 0) items.push(`<li class="stop-gap"><i></i><button type="button" data-stops="all">${e(tr('trip.stopsHidden', { n: hidden }))}</button></li>`);
    items.push(row(i));
  });
  const title = tr('trip.stops', { n: total });
  const toggle = foldable ? `<button type="button" class="stops-toggle" data-stops="${expanded ? 'fewer' : 'all'}" aria-expanded="${expanded}">${e(expanded ? tr('trip.stopsFewer') : tr('trip.stopsAll', { n: total }))}</button>` : '';
  return `<div class="stops-h"><span>${e(title)}</span>${toggle}</div><ol class="stops" aria-label="${e(title)}">${items.join('')}</ol>`;
}

/** The notes under the panel: the day of the timetable, that it is static, the open-source map credit (details folded) and, last, the non-commercial warning. */
export function renderSourceNote(illustrative: boolean, statusSource: string, date?: string): string {
  const warn = illustrative ? `<div class="demo">${e(tr('note.demo'))}</div>` : '';
  return (
    warn +
    (date ? `<div class="data-date">${e(tr('note.date', { date }))}</div>` : '') +
    `<div class="data-credit">${e(tr('note.static'))}</div>` +
    `<div class="data-credit">${e(tr('note.maps'))}</div>` +
    `<details><summary>${e(tr('note.title'))}</summary>` +
    `<div>${e(tr('note.status', { s: statusSource }))}</div>` +
    `<div>${e(tr('note.estimate'))}</div>` +
    `<div>${e(tr('note.osm'))}</div>` +
    '</details>' +
    `<div class="data-warning" role="note">${e(tr('note.warning'))}</div>`
  );
}

/** Floating label above a train in the zoomed-in map. */
export function renderTrainTag(tag: TrainTag, color: string): string {
  return (
    `<div class="tag-card ${e(tag.phase)}" style="--c:${e(color)}">` +
    `<div class="tag-h"><b>${e(tag.title)}</b><span class="pill${tag.phase === 'suspended' ? ' bad' : ''}">${e(tag.status)}</span></div>` +
    `<div class="tag-w">${e(tag.where)}</div>` +
    (tag.next ? `<div class="tag-n">${e(tag.next)}</div>` : '') +
    `</div>`
  );
}

/** "850 m" / "2.4 km". */
export function formatDistance(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

/** "×1", "×60": the replay speed. */
export const speedLabel = (n: number): string => `×${n}`;

/** The delay of the selected train, with buttons to correct it. */
export function renderDelayControl(d: Delay): string {
  const value = d.min > 0 ? tr('delay.min', { m: d.min }) : tr('delay.none');
  const source = d.source === 'manual' ? tr('delay.manual') : d.source === 'shared' ? tr('delay.shared', { n: d.reports }) : tr('delay.hint');
  const btn = (step: string, label: string) => `<button type="button" data-delay="${e(step)}" aria-label="${e(`${tr('delay.title')} ${label}`)}">${e(label)}</button>`;
  return (
    `<div class="delay" data-source="${e(d.source)}">` +
    `<div class="delay-h"><b>${e(tr('delay.title'))}</b><span class="delay-v">${e(value)}</span></div>` +
    `<div class="delay-src">${e(source)}</div>` +
    `<div class="delay-btns">${btn('-5', '−5')}${btn('-1', '−1')}${btn('+1', '+1')}${btn('+5', '+5')}` +
    `<button type="button" data-delay="reset">${e(tr('delay.reset'))}</button></div>` +
    `</div>`
  );
}

/** Results of a train search, in the same look as the list of departures. */
export function renderSearchResults(hits: SearchHit[], lineOf: (id: string) => NetLine | undefined, nowSec: number): string {
  if (hits.length === 0) return `<div class="empty">${e(tr('search.none'))}</div>`;
  return hits
    .map((h) => {
      const line = lineOf(h.train.line);
      const nm = (ja: string) => (line ? stationName(line, ja) : ja);
      const title = line ? trainTitle(line, h.dest, undefined, h.train) : h.train.name;
      const badge =
        h.state === 'running' ? `<span class="tag live">${e(tr('dep.live'))}</span>`
        : h.state === 'finished' ? `<span class="tag done">${e(tr('dep.done'))}</span>`
        : `<span class="tag soon">${e(tr('dep.in', { d: formatDuration(h.depSec - nowSec) }))}</span>`;
      return (
        `<button class="dep" data-train="${e(h.train.id)}" style="--c:${e(line?.color ?? '#888')}">` +
        `<b>${e(formatHm(h.depSec))}</b>` +
        `<span>${e(title)}<small>${e(nm(h.origin))} → ${e(nm(h.dest))}</small></span>${badge}</button>`
      );
    })
    .join('');
}


/** A warning when the timetable is not today's; nothing otherwise. */
export function renderFreshness(f: Freshness): string {
  if (f.state === 'old') return `<div class="demo">${e(tr('fresh.old', { date: f.date ?? '' }))}</div>`;
  if (f.state === 'future') return `<div class="demo">${e(tr('fresh.future', { date: f.date ?? '' }))}</div>`;
  return '';
}

/** Buttons to share what the user sees (a delay, or a suspended section). Station labels are already translated. */
export function renderReportBox(stations: { value: string; label: string }[]): string {
  const opts = (sel: number) => stations.map((s, i) => `<option value="${e(s.value)}"${i === sel ? ' selected' : ''}>${e(s.label)}</option>`).join('');
  return (
    `<details class="report"><summary>${e(tr('report.title'))}</summary>` +
    `<button type="button" class="ghost" data-report="delay">${e(tr('report.delay'))}</button>` +
    `<div class="report-sus"><b>${e(tr('report.susp'))}</b>` +
    `<label>${e(tr('report.from'))}<select id="rs-from" aria-label="${e(tr('report.from'))}">${opts(0)}</select></label>` +
    `<label>${e(tr('report.to'))}<select id="rs-to" aria-label="${e(tr('report.to'))}">${opts(stations.length - 1)}</select></label>` +
    `<div class="report-btns"><button type="button" data-report="suspend">${e(tr('report.send'))}</button><button type="button" data-report="clear">${e(tr('report.clear'))}</button></div></div>` +
    `<div id="report-msg" class="report-msg" role="status"></div></details>`
  );
}

/** Label on the nearest station: name, distance, and a walking time when it is close. */
export function nearStationLabel(name: string, distM: number, walkMin: number | null): string {
  return [name, formatDistance(distM), walkMin === null ? null : tr('near.walk', { m: walkMin })].filter(Boolean).join(' · ');
}

/** Station matches of a search: choosing one opens its line and station in the picker. */
export function renderStationHits(hits: StationHit[]): string {
  return hits
    .map(
      (h) =>
        `<button class="dep" data-hit-station="${e(h.station.name)}" data-hit-line="${e(h.line.id)}" style="--c:${e(h.line.color)}">` +
        `<b class="pin">${e(tr('search.station'))}</b><span>${e(stationName(h.line, h.station.name))}<small>${e(lineName(h.line))}</small></span></button>`,
    )
    .join('');
}

/** The line filter: "all" first, then one button per line. The chosen one is pressed. Buttons wrap (no sideways scrolling). */
export function renderLineFilter(lines: NetLine[], selected: string | null): string {
  const btn = (id: string, label: string, color: string | null) => {
    const on = (selected ?? '') === id;
    return `<button type="button" class="chip${on ? ' on' : ''}" data-line="${e(id)}"${color ? ` style="--c:${e(color)}"` : ''} aria-pressed="${on}">${color ? '<i></i>' : ''}${e(label)}</button>`;
  };
  return btn('', tr('filter.all'), null) + lines.map((l) => btn(l.id, lineShort(l), l.color)).join('');
}

/** One line above the filter: which lines are shown and how many trains run on them now. */
export function renderFleetInfo(snap: FleetSnapshot, line?: NetLine): string {
  return `${e(line ? lineShort(line) : tr('fleet.scope.all'))}${e(tr('fleet.sep'))}${e(fleetSummary(snap))}`;
}

/** A station's departure board: its name and lines, how far the user is (after "near me"), then the next trains on every line. */
export function renderBoard(station: string, lines: NetLine[], rows: BoardRow[], nowSec: number, o: { distM?: number; walkMin?: number | null; more?: boolean } = {}): string {
  const nameLine = lines[0];
  const name = nameLine ? stationName(nameLine, station) : station;
  const chips = lines.map((l) => `<span class="line-tag" style="--c:${e(l.color)}"><i></i>${e(lineShort(l))}</span>`).join('');
  const nearText = o.distM === undefined ? null : [tr('board.near', { d: formatDistance(o.distM) }), o.walkMin == null ? null : tr('near.walk', { m: o.walkMin })].filter(Boolean).join(' · ');
  const near = nearText ? `<p class="board-near">${e(nearText)}</p>` : '';
  const head = `<h2 class="board-h">${e(tr('board.title', { station: name }))}</h2><div class="line-tags">${chips}</div>${near}`;
  if (rows.length === 0) return head + `<div class="empty">${e(tr('board.none'))}</div>`;
  const manyLines = lines.length > 1; // at a one-line station the line name on every row says nothing new
  const list = rows
    .map((r) => {
      const title = trainTitle(r.line, r.dest, undefined, r.train);
      return (
        `<button type="button" class="dep" data-train="${e(r.train.id)}" style="--c:${e(r.line.color)}">` +
        `<b>${e(formatHm(r.dep))}</b><span>${e(title)}${manyLines ? `<small>${e(lineShort(r.line))}</small>` : ''}</span>` +
        `<span class="tag soon">${e(r.dep > nowSec ? tr('dep.in', { d: formatDuration(r.dep - nowSec) }) : tr('dep.now'))}</span></button>`
      );
    })
    .join('');
  return head + `<div class="deps">${list}</div>` + (o.more ? `<button type="button" class="ghost more" data-more="board">${e(tr('board.more'))}</button>` : '');
}

/** What the map's lines mean: a short key with a sample of each kind of line. */
export function renderLegend(): string {
  return `<span class="key"><i class="key-ground"></i>${e(tr('legend.ground'))}</span><span class="key"><i class="key-tunnel"></i>${e(tr('legend.tunnel'))}</span>`;
}
