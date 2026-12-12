# Shared reports: delays and suspensions

> **Not available yet.** This feature is not provided at the moment: there is no reports server, so the map shows no report box.
> This page only describes the planned contract between the map and such a server.

Goal: when something is really wrong, people looking at the affected trains see it, and **only the affected
trains change**. The backend would be a separate project (not part of this repo and not released).
This page is the contract between it and the map.

## What users can report

| Report | Subject | Who it affects |
|---|---|---|
| Delay "this train is N min late" | one train | only that train |
| Suspension "no trains between A and B" (or the whole line) | a stretch of one line | only trains that use that stretch |

The map shows the report box only when `VITE_REPORT_URL` is set at build time (e.g. `https://reports.example.workers.dev`).
The map then reads `GET <url>/delays.json` and sends `POST <url>/report`. Without it, the map reads an optional
`data/delays.json` file next to the site and never sends anything.

## Browser side (implemented and tested)

- A user's own delay is stored on the device for the day (`src/delay.ts`) and always wins for them.
- The file is polled every 60 s. A shared delay applies to a train only with **≥ 2 devices** and data **≤ 45 min** old.
- A shared suspension applies only with **≥ 3 devices** (`MIN_SUSPENSION_REPORTS`), data ≤ 45 min old, and **not when
  the official status explicitly says the line is normal**.
- A delay of d minutes = look the train up at `now − d`. Other trains are untouched.
- A suspension covering a section (`src/section.ts`): a train already past the section is unaffected; a train in or
  approaching it stops where it was at the start, or at the last station before the section if it had not reached it.
  A suspension with no start time leaves the position unknown (the train is left out / shown as unknown).

## `delays.json` (GET)

```json
{
  "updatedAt": "2026-11-25T05:40:00Z",
  "trains": { "tokaido-down-1430": { "delayMin": 8, "reports": 3 } },
  "suspensions": [ { "line": "tokaido", "from": "名古屋", "to": "京都", "reports": 4, "since": "2026-11-25T05:00:00Z" } ]
}
```
`from`/`to` are Japanese station names of that line (either order); both missing = the whole line.
`suspensions` is optional. A missing or invalid file means no shared information.

## `POST /report`

Header `X-Device: <random token>` (created on the device, never an identity). Body one of
`{"kind":"delay","trainId":"…","delayMin":5}` · `{"kind":"suspension","line":"tokaido","from":"名古屋","to":"京都"}` ·
`{"kind":"suspension","line":"tokaido","clear":true}`. `204` ok, `400` invalid, `429` too many.

## Why it is hard to abuse

- One vote per device per subject; a device's newer report replaces its older one; reports expire after 45 min.
- Delay: median of distinct devices, outliers dropped. Suspension: votes are counted **per stretch between two
  adjacent stations**, so slightly different reports converge on the stretch most people agree on.
- Rate limits per device and per IP. No location, no identity stored.
- Honest limit: a device token can be regenerated, so the real protection is the IP rate limit and the higher
  threshold for suspensions. Nothing here can stop a determined person with many IPs; it only makes it costly.

