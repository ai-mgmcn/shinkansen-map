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
npm run dev            # http://localhost:5173, with the sample data in public/data/
npm test               # unit tests
npm run coverage       # must pass: 95% gate
npm run test:e2e       # browser tests in real Chrome (set CHROME_PATH if it is not the macOS default)
npm run build          # type-check + production build
```

The real data files are not part of this repo. `public/data/` holds a sample pair (`timetable.json`, a demo timetable, and
`network.json`) that `npm run dev` and the browser tests use; with it the page shows a "Demo timetable" notice. `VITE_DATA_URL` points
a build at the real data (a build with it leaves the sample out). Real files for local development can go in `public/data-local/`
(git-ignored): `VITE_DATA_URL=./data-local/ npm run dev`.

## Where things go

| Change | Place | Test |
|---|---|---|
| Position of a train, stops, phases | `src/position.ts`, `src/train.ts`, `src/trip.ts` | `test/position.test.ts`, `test/train.test.ts`, `test/trip.test.ts` |
| Distances along the track, through routes | `src/network/geo.ts`, `src/network/route.ts` | `test/geo.test.ts`, `test/route.test.ts` |
| Drawing tunnels and viaducts | `src/structure.ts` | `test/structure.test.ts` |
| What the panel shows (cards, notes, alerts) | `src/view.ts`, `src/alerts.ts` | `test/view.test.ts`, `test/alerts.test.ts` |
| A station's departure board, the tappable stations | `src/board.ts` | `test/board.test.ts` |
| Keeping keyboard focus when the panel is redrawn | `src/focus.ts` | `test/focus.test.ts` |
| Text in the three languages | `src/i18n.ts` | `test/i18n.test.ts` |
| Camera, panel layout | `src/layout.ts`, `src/follow.ts` | `test/layout.test.ts`, `test/follow.test.ts` |
| Reading the data files (each timetable with its network), reloading on a new day | `src/data.ts`, `src/timetable-source.ts`, `src/refresh.ts` | matching `test/*.test.ts` |
| Wiring things to the page and the map | `src/main.ts` (thin glue, excluded from the coverage gate) | `e2e/app.e2e.test.ts` |

Keep logic in small pure modules and keep `src/main.ts` as glue, so it can be unit tested.

### Track data

The network (track, stations, tunnels, viaducts; from OpenStreetMap, © OpenStreetMap contributors, ODbL) is not built in this repo: it
is published with each timetable, and a new or seasonal station is added to it from OpenStreetMap when a timetable needs it. This repo
displays whatever network comes with the timetable (`src/types.ts`, `Network`), and keeps a copy as the sample (`public/data/network.json`)
for local runs and the tests; the sample is not updated with the real one. If track is wrong, fixing it in OpenStreetMap helps
everybody and is the best fix.

A short spur that is run as part of a line (the winter Echigo-Yuzawa - Gala-Yuzawa spur) names that line (`branchOf`): it looks and
counts as that line in the panel, and trains run on through it.

## Pull requests

- One topic per PR; explain the *why*.
- CI runs types, unit tests with the coverage gate and the build, and then the browser tests (`npm run test:e2e`, in the Chrome that the GitHub runner has; allow several minutes). Run them locally too when you touch what is on screen, so you do not wait for CI to find out.
- Add a line to [CHANGELOG.md](CHANGELOG.md) under "Unreleased".

By contributing you agree your work is released under the [MIT License](LICENSE).
