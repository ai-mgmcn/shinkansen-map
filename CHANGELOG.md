# Changelog

## Unreleased

- 3D map of the Shinkansen lines: pick a line, a departure station and a time (or search a train), and the map follows one train; zoom in and every train is a 3D model with a floating label.
- Positions are estimates computed from the day's timetable (not GPS). Through trains (e.g. Hakata → Tokyo) are one train on one route.
- Track and stations from OpenStreetMap; gaps in the track are joined, and tunnels (dashed, train drawn faint inside) and viaducts are shown, with "In a tunnel" / "On a viaduct" in the train card.
- Time bar: replay the day (×1 … ×3600) or return to live. The camera keeps up with the train at every speed.
- Delay adjustment per train, kept for the day on the device; suspensions (whole line or a section) stop only the trains that use them.
- Line status notices, with the issue time; stale status is ignored.
- Stale timetable guard: a timetable for another day shows a warning and only trains that run every day.
- A page left open picks up a new day, a newly published timetable and changed status by itself.
- Search by name in any language, number or end station; stations near me (the location stays in the browser).
- Japanese, English and Chinese UI; phone layout with a bottom sheet; installable, works offline with the last data; keyboard and screen reader friendly.
- Footer notice: the data on the page is not for commercial use; the project is for study and personal hobby use only.
- Shared delay / suspension reports are planned but **not available yet**.
- Unit tests (100% of the lines that are measured) and browser tests; GitHub Actions CI runs the types, the unit tests with the coverage gate, the build and then the browser tests.
