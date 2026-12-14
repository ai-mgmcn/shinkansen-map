<div align="center">

# 🚄 Shinkansen 3D

**A 3D map of the Shinkansen, from Hokkaido to Kyushu.**<br>
Every train on the map, moving. Tap one and watch it run through tunnels, past stations, in 3D.

[![CI](https://github.com/ai-mgmcn/shinkansen-map/actions/workflows/ci.yml/badge.svg)](https://github.com/ai-mgmcn/shinkansen-map/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6)
![MapLibre GL](https://img.shields.io/badge/MapLibre-GL-396CB2)
![UI](https://img.shields.io/badge/UI-日本語%20·%20English%20·%20中文-lightgrey)
![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)

**[▶ Live demo](https://shinkansen-map.pages.dev)** · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md)

<a href="docs/demo.gif"><img src="docs/demo.gif" width="760" alt="Shinkansen 3D demo: every train on the national map, a line filter, a station's departure board, following one train in 3D, and replaying the day faster from the clock"></a>

</div>

> **Positions are estimates computed from the timetable, not GPS.** A train is shown where the timetable says it
> should be at that moment. If it is really late, correct it with the delay buttons.

## ✨ Highlights

| | |
|---|---|
| 🗾 **Every train at a glance** | The map opens on the whole country with every train moving. A line filter is there if you want one line only. |
| 🎯 **Tap a train or a station** | Tap a train to follow it. Tap a station (or search for one) to see the next trains leaving it, on every line, like the board in the station. |
| 🚆 **3D trains** | Zoom in and every train is a 3D model with a floating label: which train, where it is, what is next. |
| 🔀 **Through trains** | A Hakata → Tokyo train is one train on one route, not two. |
| 🕳️ **Tunnels and viaducts** | Tunnel stretches are dashed and the train is drawn faint inside; the card says "in a tunnel" or "on a viaduct". |
| ⏱️ **Replay the day** | Tap the clock: pick a time, play it from ×1 to ×3600, or go back to live. The camera keeps up at every speed. |
| ⏳ **Delays and suspensions** | Correct one train's delay by hand; a suspended line or section stops only the trains that use it. |
| 🔎 **Search** | By service name in any language (`のぞみ`, `nozomi`, `希望`), number (`101`) or end station. |
| 📍 **Stations near me** | Opens the board of the closest station, with the distance and the walk. The location is used in the browser only, never sent. |
| 🌐 **Three languages** | 日本語 · English · 中文. |
| 📱 **Phones and offline** | A bottom sheet on phones, down to 320 px wide; installable; the last data works without a network. |
| ♿ **Accessible** | Keyboard focus, labelled controls, `prefers-reduced-motion` respected. |

Also: a timetable that is not for today is flagged and only the trains that run every day are shown; a page left open picks up a new day,
a newly published timetable and changed line status by itself.

Not available yet: shared delay / suspension reports from other users (there is no reports server, so the map has no report box; see [`docs/crowd-delays.md`](docs/crowd-delays.md)).

## 🚀 Try it locally

```bash
git clone https://github.com/ai-mgmcn/shinkansen-map.git && cd shinkansen-map
npm install
cp e2e/fixtures/timetable.json public/data/timetable.json   # a demo timetable, so there are trains to see (git-ignored)
npm run dev                                                 # http://localhost:5173
```

With the demo timetable the page says "Demo timetable, not the real one". Real daily files are read from the address in `VITE_DATA_URL`
(see [Data files](#-data-files)).

## 🧭 How the position works

- **Track and stations** come from OpenStreetMap (`public/data/network.json`, © OpenStreetMap contributors, ODbL).
  Where OSM has a gap in the track the line is joined across it (a stretch the data really lacks, at most a kilometre,
  is bridged with a short straight line); the build prints a warning for any leg it cannot follow along the track.
- **Tunnels and viaducts** come from the same data (`tunnel` / `bridge` tags). OSM does not tag every viaduct, so a viaduct
  can be missing; a tunnel mark is reliable.
- **The timetable** (`timetable.json`) is a statically generated timetable of one day. It is produced and checked
  (direction, speeds, station order, train numbers, through routes) outside this repo, which only displays it.
- **Position = f(JST clock, timetable).** Reloading shows where the train is *now*. A delay of *d* minutes means the
  train is where the timetable had it *d* minutes ago. The chosen trip is kept in the address (`#trip=…`).
- **Line status** (delay / suspension) comes from `status.json`. A file older than a day is ignored rather than shown as current;
  a notice says when it was issued. Only a suspension issued within the last two hours stops trains on the map.
- The timetable is for **one day**. About 80% of trains run every day; the rest are date-specific. See [`docs/timetable-days.md`](docs/timetable-days.md).

## 📂 Data files

The daily files are not in this repo. The page reads them from the address in `VITE_DATA_URL` at build time
(unset = the `public/data/` folder next to the page, git-ignored, for local development). Formats: [`src/types.ts`](src/types.ts).

| File | What it is |
|---|---|
| `public/data/network.json` | OpenStreetMap track and stations (in this repo) |
| `timetable.json` | The newest day's timetable, with through-train routes |
| `pre-timetable.json` | The day before: the page uses whichever of the two is for today, and the other if one is broken |
| `status.json` | Line status |
| `delays.json` | Optional: delays confirmed by several users (absent = none) |

## 🛠️ Commands

```bash
npm run dev            # http://localhost:5173
npm test               # unit tests
npm run coverage       # coverage gate: 95% (src/main.ts is DOM glue and is excluded)
npm run test:e2e       # browser tests in real Chrome (set CHROME_PATH if it is not the macOS default); CI runs them too
npm run build          # type-check + production build into dist/

node scripts/fetch-osm.mjs         # line geometry and stations: OSM -> data-raw/ (git-ignored)
node scripts/fetch-structures.mjs  # which stretches are tunnels or viaducts: OSM -> data-raw/ (one request)
npx tsx scripts/build-network.ts   # -> public/data/network.json (warns where the track data has a gap)
```

The track is drawn from OpenStreetMap, so it is only as good as the data there. Pieces of track that stop a few metres short of
each other are joined; a stretch the data really lacks (at most a kilometre) is bridged with a straight line, never a whole leg.

## 🚢 Deploying

It is a static site: serve `dist/`. See [`docs/deployment.md`](docs/deployment.md) (hosting options, headers, the data files).

## 🤝 Contributing

Bug reports, track and station fixes, translations and ideas are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and
[ROADMAP.md](ROADMAP.md) (🟢 = good first issue). Security problems: see [SECURITY.md](SECURITY.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

More docs: [`docs/crowd-delays.md`](docs/crowd-delays.md) (planned shared reports and the `delays.json` contract),
[`docs/timetable-days.md`](docs/timetable-days.md) (how the timetable varies by day),
[`docs/community-rfc.md`](docs/community-rfc.md) (a draft for discussing a fully dynamic version).

## 📜 Credits and license

The code is under the [MIT License](LICENSE).

`public/data/network.json` (the track and stations) is derived from OpenStreetMap and stays under the
[Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/), © OpenStreetMap contributors; keep that credit if you reuse it.
Map tiles and styles come from [OpenFreeMap](https://openfreemap.org) / OpenStreetMap and [MapLibre GL](https://maplibre.org) is BSD-licensed; their credits are shown on the page.
More in [THIRD_PARTY.md](THIRD_PARTY.md). Livery colours are approximate and not checked against official specifications.

---

> ⚠️ **Warning: do not use the data shown on this page for commercial purposes. This project is for study and personal hobby use only.**
> (The code itself is under the MIT License, above; this is about the data.)
