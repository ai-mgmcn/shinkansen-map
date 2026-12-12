# Roadmap

Ideas and known gaps. 🟢 = good first issue. Nothing here is a promise.

## Experience

- 🟢 Open on the all-trains national view, so the first screen already has trains moving.
- 🟢 A visible "back to the train" button on the map after the camera stops following (dragging the map turns following off).
- 🟢 A clear fast-forward control next to the time, instead of speeds that only appear after tapping the time.
- 🟢 A "copy link" / share button for the open train (the address already carries `#trip=…`).
- 🟢 One-tap delay buttons (+5, +10, +30 min).
- A friendlier station search: kana, romaji, simplified / traditional Chinese, partial matches.
- A loading state while the first map and data arrive.
- Lighter drawing of all trains on low-end phones.

## Data

- Viaducts: OpenStreetMap does not tag every one, so some are missing (tunnels are reliable). Improving the tags in OSM fixes it for everyone.
- Public holidays: a weekday holiday is read as a normal weekday.
- Shared delay and suspension reports (see `docs/crowd-delays.md`): needs a small server that does not exist yet.

## Project

- 🟡 Move to MapLibre GL 6: `import * as maplibregl from 'maplibre-gl'` makes it compile and the unit tests pass, but 7 browser tests fail (the trains are not found by `queryRenderedFeatures`). Needs a look at what changed, and a check with the real tiles.

- Screenshots in more languages in the README.
- More browser-test coverage for the phone layout.
