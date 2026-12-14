# Deployment

The site is static (`npm run build` → `dist/`). Serve `dist/` from any static host.

## Static hosting

| Host | Notes |
|---|---|
| Cloudflare Pages | Free static hosting with a global CDN. `public/_headers` sets the cache rules. |
| GitHub Pages | Free for public repositories. You write the workflow yourself. |
| Vercel (Hobby) | The Hobby plan is for non-commercial use only. `vercel.json` sets the cache headers. |
| Netlify | Same idea. |

Check each provider's current free-tier limits and terms before relying on them; they change.

Cache headers (`public/_headers`, `vercel.json`): data files revalidate within a minute (so new data shows quickly),
hashed `assets/*` are immutable, `sw.js` is never cached.

## The daily data

The timetable and the line status are not part of the build. The page reads them from the address in `VITE_DATA_URL`
(set when you run `npm run build`; unset = the `public/data/` folder next to the page, which is git-ignored and meant for local development):

| File | Content |
|---|---|
| `timetable.json` + `network.json` | The newest day's timetable, and the network (track and stations) it was made with |
| `pre-timetable.json` + `pre-network.json` | The day before, with its network (a fallback; optional) |
| `status.json` | Line status (optional) |
| `delays.json` | Delays confirmed by several users (optional; absent = none) |

The formats are in `src/types.ts` and `docs/timetable-days.md`. The server that holds them must send
`Access-Control-Allow-Origin: *` (it is a different origin from the page). A new day's data, or a new station in the network,
never needs a rebuild.

`public/data/` in this repo is only a sample for local runs and the tests: a build with `VITE_DATA_URL` leaves it out.

## Build

```
npm ci && npm test
VITE_DATA_URL=https://<where-the-data-files-are> npm run build
```

Nothing is deployed from this repository: it has no deploy workflow and no secret, only its own checks (`.github/workflows/ci.yml`).
