# Changelog

## Unreleased

- 3D map of the Shinkansen lines. It opens on every train in the country, moving; a line filter narrows it to one line. Tap a train to follow it; zoom in and every train is a 3D model with a floating label.
- Positions are estimates computed from the day's timetable (not GPS). Through trains (e.g. Hakata → Tokyo) are one train on one route.
- Track and stations from OpenStreetMap; gaps in the track are joined, and tunnels (dashed, train drawn faint inside) and viaducts are shown, with "In a tunnel" / "On a viaduct" in the train card.
- Station departure board: tap a station on the map (or search for it) for the next trains leaving it on every line; a through train is shown on the line it leaves on.
- Replay from the clock: pick a time, play the day (×1 … ×3600) or return to live; the clock shows when it is not live. The camera keeps up with the train at every speed.
- Delay adjustment per train, kept for the day on the device; suspensions (whole line or a section) stop only the trains that use them.
- Line status notices, with the issue time; stale status is ignored.
- Stale timetable guard: a timetable for another day shows a warning and only trains that run every day.
- A page left open picks up a new day, a newly published timetable and changed status by itself.
- Search by name in any language, number or end station; "near me" opens the board of the closest station (the location stays in the browser).
- Japanese, English and Chinese UI; phone layout with a bottom sheet; installable, works offline with the last data; keyboard and screen reader friendly (focus stays on a control when the panel is redrawn).
- The winter spur Echigo-Yuzawa - Gala-Yuzawa (Joetsu line): its trains are shown, through from Tokyo.
- The network (track and stations) is read from the data site with each timetable, not built into the page: a new or seasonal station
  arrives with the timetable that needs it, without a new version of the page. Each timetable is shown only with the network it was
  made with. The repository keeps a sample pair (`public/data/`) for local runs and the tests.
- Footer notice: the data on the page is not for commercial use; the project is for study and personal hobby use only.
- Shared delay / suspension reports are planned but **not available yet**.
- Unit tests (100% of the lines that are measured) and browser tests; GitHub Actions CI runs the types, the unit tests with the coverage gate, the build and then the browser tests.
