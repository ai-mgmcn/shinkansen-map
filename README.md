# Shinkansen 3D

A 3D map of the Shinkansen lines in service. Pick a **line → departure station → departure time**, or search
for a train, and the map follows that one train with a "you are here" marker. Zoom in and every train becomes a
3D model with a floating label (which train, where it is, what is next). The UI is in Japanese, English and Chinese.

[![Shinkansen 3D demo: picking a line, a station and a time, following one train, zooming in to the 3D models, and the tunnel stretches](docs/demo.gif)](docs/demo.gif)

> **Positions are estimates computed from the timetable, not GPS.** A train is shown where the timetable says it
> should be at that moment. If it is really late, correct it with the delay buttons (see below).

> **Warning: do not use this for commercial purposes.**

## Features

- **Follow a train** or **show all trains** (moving dots, 3D models when zoomed in, floating info labels).
- **Through trains** (e.g. Hakata → Tokyo) are one train on one route, not two.
- **Search** by service name in any language (`のぞみ`, `nozomi`, `希望`), number (`101`), or an end station.
- **Stations near me**: the next trains at the closest station (location is used in the browser only, never sent).
- **Time bar**: replay the day (×1 … ×3600) or return to live.
- **Delay adjustment**: only the train you correct moves. Your setting is kept for the day on your device.
  (Delays confirmed by several users shown to everyone are planned, not available yet: `docs/crowd-delays.md`.)
- **Suspensions**, whole line or just a section ("A to B"), freeze only the trains that use it, where they were when it began.
- **Reports** (a delay or a suspended section, shared with other users): **not available yet**. There is no reports server, so the map has no report box (`docs/crowd-delays.md`).
- **Stale timetable guard**: if the timetable is not for today, only trains that run every day are shown, with a warning.
- **Tunnels and viaducts**: tunnel stretches are dashed, and the train card says when the train is in a tunnel or on a viaduct.
- **Left open**: a page that stays open picks up a new day, a newly published timetable and changed line status by itself.
- **Phones**: compact top bar and a bottom sheet. **Offline**: installable; the last data is used without a network.
- Accessible: keyboard focus outlines, labelled controls, `prefers-reduced-motion` respected.

## How the position works

- Track and stations come from OpenStreetMap (`public/data/network.json`, © OpenStreetMap contributors, ODbL).
  Where OSM has a gap in the track the line is joined across it (a stretch the data really lacks, at most a kilometre,
  is bridged with a short straight line); the build prints a warning for any leg it cannot follow along the track.
  Tunnels and viaducts come from the same data (`tunnel` / `bridge` tags): tunnels are drawn dashed and the train is drawn
  faint inside them, and the train card says "in a tunnel" / "on a viaduct". OSM does not tag every viaduct, so a viaduct
  can be missing; a tunnel mark is reliable.
- The timetable (`timetable.json`) is a statically generated timetable of the day. It is produced and checked
  (direction, speeds, station order, train numbers, through routes) outside this repo, which only displays it.
- Position = f(JST clock, timetable). Reloading shows where the train is *now*. A delay of *d* minutes means the
  train is where the timetable had it *d* minutes ago. The chosen trip is kept in the URL (`#trip=…`).
- Line status (delay/suspension) comes from `status.json`. A file older
  than a day (by the time the operator issued it, `at`) is ignored rather than shown as current; a notice also says when it
  was issued. Only a suspension issued within the last two hours stops trains on the map.
- The timetable is for **one day**. About 80% of trains run every day; the rest are date-specific (extra trains,
  weekend-only). See `docs/timetable-days.md`.

## Data files

The daily files are not in this repo. The page reads them from the address in `VITE_DATA_URL` at build time
(unset = the `public/data/` folder next to the page, git-ignored, for local development). Formats: `src/types.ts`.

| File | What it is |
|---|---|
| `public/data/network.json` | OpenStreetMap track and stations (in this repo) |
| `timetable.json` | The newest day's timetable, with through-train routes |
| `pre-timetable.json` | The day before: the page uses whichever of the two is for today, and the other if one is broken |
| `status.json` | Line status |
| `delays.json` | Optional: delays confirmed by several users (absent = none) |

## Commands

```
npm install
npm run dev                  # http://localhost:5173
npm test                     # unit tests
npm run coverage             # coverage gate: 95% (src/main.ts is DOM glue and is excluded)
npm run test:e2e             # browser tests in real Chrome (set CHROME_PATH if not the macOS default)
npm run build                # type-check + production build into dist/

node scripts/fetch-osm.mjs         # line geometry and stations: OSM -> data-raw/ (gitignored)
node scripts/fetch-structures.mjs  # which stretches are tunnels or viaducts: OSM -> data-raw/ (one request)
npx tsx scripts/build-network.ts   # -> public/data/network.json (warns where the track data has a gap)
```

The track is drawn from OpenStreetMap, so it is only as good as the data there: pieces of track that stop a few metres short of
each other are joined, and a stretch the data really lacks (at most a kilometre) is bridged with a straight line, never a
whole leg. The build prints a warning for every leg it could not follow along the track. Tunnels are drawn dashed and the cars
inside them faint; a viaduct is marked in the train card (the line itself stays on the ground of the map).

## Deploying

It is a static site. See `docs/deployment.md` (hosting options, headers, the data files).

## Other docs

- `docs/crowd-delays.md`: how shared delay reports work and the `delays.json` contract.
- `docs/timetable-days.md`: how the timetable varies by day and how this project copes.
- `docs/community-rfc.md`: a draft for discussing a fully dynamic version with the community.

Tile style: OpenFreeMap (no API key). Map: MapLibre GL.
Livery colours are approximate and not checked against official specifications.

## Reports (not available yet)

Shared delay and suspended-section reports need a server, and there is none at the moment. The map is complete without it: it only
talks to one when built with `VITE_REPORT_URL`, and shows no report box otherwise. `docs/crowd-delays.md` describes the planned contract.

## License

The code is under the [MIT License](LICENSE).

`public/data/network.json` (the track and stations) is derived from OpenStreetMap and stays under the
[Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/), © OpenStreetMap contributors; keep that credit if you reuse it.
Map tiles and styles come from OpenFreeMap / OpenStreetMap and MapLibre GL is BSD-licensed; their credits are shown on the page.
Positions on the map are estimates from a timetable, not live GPS.

**Warning: do not use this for commercial purposes.**
