# Roger

A personal media diary: track the games you play and the films and series you watch.
Dark, art-first "cinematic shelf" (a poster grid) on the outside; warm serif journal
pages on the inside; and a year-in-review stats page.

Roger is self-hosted. Data lives in your browser by default, and optional Firebase
sync keeps it across your devices. The "add with live search" feature (cover art,
creator, and genres) runs through your own Cloudflare Worker that proxies TMDB and
RAWG, so the API keys stay server-side. Nothing in this repository points at anyone
else's servers, data, or API quota. See [SETUP.md](SETUP.md) to set it up.

## Screenshots

Sample data.

| Shelf | Journal | Stats |
|---|---|---|
| ![Shelf](docs/screenshots/shelf.png) | ![Journal](docs/screenshots/journal.png) | ![Stats](docs/screenshots/stats.png) |

## Features

- Shelf: poster grid grouped by status (Now / Watchlist / Finished / Dropped),
  filterable by media type and genre, sortable by recent / rating / year / title, with
  a hero backdrop of what you're currently playing or watching.
- Journal: a diary-style timeline of everything you've rated or reviewed, with a serif
  per-entry review page.
- Stats: pick any year for finished counts, watchlist size, average rating, by-month and
  by-type charts, top genres, and a highest-rated shelf — plus a "Wrapped" year-in-review.
- Add with live search: metadata, cover art, creator, and genres auto-filled via the
  Worker proxy (films and series from TMDB, games from RAWG; a keyless TVmaze fallback
  for series if the proxy is unreachable).
- Duplicate guard, JSON export/import, "copy review as markdown", and an installable
  PWA with an offline app shell.

## Tech stack

| Layer | Tech |
|---|---|
| UI | Vanilla JS and CSS, one static `index.html`, no build |
| Storage | Browser `localStorage`, with optional Firebase Auth + Firestore sync |
| Metadata | Cloudflare Worker proxying TMDB (films/series) and RAWG (games) |
| Offline | Service worker app shell (PWA) |

## Run it

```bash
# locally
npx serve -p 3000 .
```

It works immediately with local storage. To enable cross-device sync and live search,
configure Firebase and the Worker — see [SETUP.md](SETUP.md).

## Security

- Firestore rules scope every document to its signed-in owner (`request.auth.uid`).
- Firebase web API keys are public by design; protection is the rules plus the list of
  authorized domains. Restrict the keys by referrer as well.
- TMDB and RAWG keys live only in the Worker's secrets, never in this repo.
- `ALLOWED_ORIGINS` in `roger-worker/index.js` must list only your own origins.
