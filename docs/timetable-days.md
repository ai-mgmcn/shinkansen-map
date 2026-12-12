# Does the timetable change every day?

Measured by generating a Wednesday (2026-11-25, 1090 trains) and a Saturday (2026-12-05, 1138 trains) and comparing
train by train (same service name + number + direction):

| | trains |
|---|---|
| identical on both days | 1004 (about 92%) |
| same number, different times or stops | 26 |
| only on the weekday | 60 (21 labelled 平日, 39 unlabelled) |
| only on the Saturday | 108 (all unlabelled, mostly Nozomi and Hayabusa extras) |

So it is **not three day-types**. It is one large common base plus a small set of date-specific changes, and even
trains labelled "every day" can shift a little. About 82% of trains carry the label 毎日, about 16% have no label
(extra or date-specific runs), and a few carry 平日 / 平土. Public holidays were not generated yet.

What this project does about it:

- **Generate the next day's file** once a day, ahead of time. A file that fails the checks (direction, speeds, station order,
  train numbers, through routes) is never used.
- **Two files** on the data site: `timetable.json` = the newest day and `pre-timetable.json` = the day before (locally: `public/data/`).
  The page reads both and uses the one whose date is today; if neither is, the nearest day (flagged as old). A broken file is skipped.
- Every file carries its `date` and `schemaVersion`, and the page always shows which day it is showing
  ("時刻表の日付 / Timetable date / 时刻表日期").
- If the file is for another day, the page warns and keeps only trains whose label says they run on today's
  weekday (毎日; 平日 on Mon-Fri; 土休日 on Sat/Sun; ...). Unlabelled trains are dropped because they are date-specific.
  A public holiday on a weekday is not known, so it is read as that weekday.
- Pre-generating 365 days is not done: date-specific trains cannot be predicted from day-types, and one night's
  generating is cheap. The data site only ever holds the two newest days.
- A page that stays open follows the data: every few minutes and when its tab comes back to the front it looks at the files again;
  a new day or a newly published timetable reloads it (the open train is in the address, so it stays open), and a changed status is
  swapped in place.
