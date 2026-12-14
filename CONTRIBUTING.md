# Contributing to Shinkansen 3D

Thanks for helping. Bug reports, wrong or missing track and station data, translations, accessibility fixes and new ideas are all welcome.

Looking for something to work on? See [ROADMAP.md](ROADMAP.md); items marked 🟢 are good first issues.

## Ground rules

- **Never present estimates as GPS.** Positions are computed from the timetable. Wording, labels and docs must say so.
- **Three languages.** Everything a user reads goes through `src/i18n.ts` in Japanese, English and Chinese. A test fails if a key is missing.
- **Keep the credits.** OpenStreetMap contributors, OpenFreeMap and MapLibre GL stay visible on the page.
- **Do not name where a timetable came from** in the UI, the served data, the docs or the tests. Tests guard this.
- **No secrets and no personal data** in code, docs, tests, screenshots or issues. Use obviously fake values.
- **Tests with every change.** Unit coverage must stay at or above 95%; a bug fix needs a test that fails without the fix.

## Setup

```bash
git clone <your fork> && cd shinkansen-map
npm install                    # Node 22.12 or newer
cp e2e/fixtures/timetable.json public/data/timetable.json   # a demo timetable so the page has trains (git-ignored)
npm run dev            # http://localhost:5173
npm test               # unit tests
npm run coverage       # must pass: 95% gate
npm run test:e2e       # browser tests in real Chrome (set CHROME_PATH if it is not the macOS default)
npm run build          # type-check + production build
```

The real daily files are not part of this repo. `public/data/timetable*.json`, `status.json` and `delays.json` are git-ignored; with
the demo timetable above the page shows a "Demo timetable" notice. `VITE_DATA_URL` points a build at another place for the daily files.

## Where things go

| Change | Place | Test |
|---|---|---|
| Position of a train, stops, phases | `src/position.ts`, `src/train.ts`, `src/trip.ts` | `test/position.test.ts`, `test/train.test.ts`, `test/trip.test.ts` |
| Track, stations, tunnels, viaducts | `src/network/*`, `scripts/build-network.ts`, `scripts/fetch-*.mjs` | `test/graph.test.ts`, `test/structures.test.ts` |
| What the panel shows (cards, notes, alerts) | `src/view.ts`, `src/alerts.ts` | `test/view.test.ts`, `test/alerts.test.ts` |
| A station's departure board, the tappable stations | `src/board.ts` | `test/board.test.ts` |
| Keeping keyboard focus when the panel is redrawn | `src/focus.ts` | `test/focus.test.ts` |
| Text in the three languages | `src/i18n.ts` | `test/i18n.test.ts` |
| Camera, panel layout | `src/layout.ts`, `src/follow.ts` | `test/layout.test.ts`, `test/follow.test.ts` |
| Reading the daily files, reloading on a new day | `src/data.ts`, `src/timetable-source.ts`, `src/refresh.ts` | matching `test/*.test.ts` |
| Wiring things to the page and the map | `src/main.ts` (thin glue, excluded from the coverage gate) | `e2e/app.e2e.test.ts` |

Keep logic in small pure modules and keep `src/main.ts` as glue, so it can be unit tested.

### Track data

`public/data/network.json` is built from OpenStreetMap (© OpenStreetMap contributors, ODbL):

```bash
node scripts/fetch-osm.mjs          # line geometry and stations -> data-raw/ (git-ignored)
node scripts/fetch-structures.mjs   # tunnels and viaducts -> data-raw/
npx tsx scripts/build-network.ts    # -> public/data/network.json; it warns about every leg it could not follow
```

Those scripts query the public Overpass API: run them rarely, once per change, and be polite. If track is wrong, fixing it in
OpenStreetMap helps everybody and is usually the best fix.

Each line in `src/network/lines.ts` comes from one OSM relation (`relationId`). A short spur that OSM has no relation for (the winter
Echigo-Yuzawa - Gala-Yuzawa spur) lists its track ways instead (`wayIds`) and names the line it belongs to (`branchOf`): it looks and
counts as that line in the panel, and trains run on through it. A station that appears in the timetable but not in the network stops
the timetable from being published, so a new station or spur has to be added here first.

## Pull requests

- One topic per PR; explain the *why*.
- CI runs types, unit tests with the coverage gate and the build, and then the browser tests (`npm run test:e2e`, in the Chrome that the GitHub runner has; allow several minutes). Run them locally too when you touch what is on screen, so you do not wait for CI to find out.
- Add a line to [CHANGELOG.md](CHANGELOG.md) under "Unreleased".

By contributing you agree your work is released under the [MIT License](LICENSE).
