<p align="center"><img src="icon-192.png" width="96" alt="Shelf logo"></p>

<h1 align="center">Shelf</h1>

<p align="center">A private diary for the films, series, games, books and albums you finish, and the ones you're in the middle of.</p>

<p align="center"><a href="https://shelf.kevinrigo.com/?demo"><b>Try the demo</b></a> · <a href="#using-shelf">How to use it</a> · <a href="#set-up-your-own-shelf">Set up your own</a> · <a href="#security">Security</a></p>

![Home](docs/screenshots/home.jpg)

Shelf is a single-user app: one person, signed in with Google, with their library synced across phone and laptop.
Add a title in two taps, rate it, keep a line of notes, track how far you are, and see your year at a glance.
It installs like an app on your phone and still opens offline.

## Try it

**[shelf.kevinrigo.com/?demo](https://shelf.kevinrigo.com/?demo)** opens a sample library of about 30 titles. The demo lives in your browser tab only:
change anything you like, and a reload puts it back. No account needed. (Searching for new titles needs a signed-in account, so the demo shows what's already there.)

## Using Shelf

### Log something

Press **+** (or `n` on a keyboard), pick a type, start typing. Choose the result and you get the quick log:

![Quick log](docs/screenshots/quick-log.jpg)

- **Watched / Watching / Want to watch** sets where it goes on your shelf. For games and books the words change to Played/Playing, Read/Reading.
- **Rating**: tap a star; tap the left half of a star for a half star. Optional.
- **Note**: a line or two, also optional. Notes are searchable later.
- **More details** opens the full editor: lists, platform, start date, progress, cover.

Logging something you've already finished adds a new dated entry ("Rewatched", "Replayed", "Reread") instead of overwriting the old one,
so the diary keeps every time you came back to it.

### Home

**Home** answers "where am I?": this month's and this year's finished count, your average rating, then everything **In progress**
(with a progress ring and a one-tap action: *Watched S2 E4* for series, *Update page* for books, *Add time* for games),
your **Wishlist**, suggestions **For you**, and what you **recently finished**.

### Wishlist

Everything you want to play, watch, read or listen to, including titles that are only announced. It splits into **Out now**
(in your order: use *Reorder*) and **Coming soon**, sorted by release date with a countdown ("in 48 days"). Rough dates
("Summer 2027", "TBA") sit where they'll most likely land. Dates come from TMDB / IGDB and update by themselves as they firm up;
set one by hand in *Edit* and Shelf leaves it alone. Games show how long they take (*~33 h*), so you can pick one that fits. **Add a list** takes a pasted column of titles (say, from a spreadsheet),
finds each one and adds them all, optionally onto a list.

![Wishlist](docs/screenshots/wishlist.jpg)

### Your library

The **Library** shows everything: filter by status, type, list or genre, sort it, or search. Search also looks inside your notes,
and ignores accents, so `egigero` finds *Égigérő*. Press **Ctrl K** anywhere to jump to any title or page, or to add something new.

| Library | Ctrl K |
|---|---|
| ![Library](docs/screenshots/library.jpg) | ![Command palette](docs/screenshots/palette.jpg) |

### A title's page

![Title page](docs/screenshots/title.jpg)

- **Progress**: for series, pick the season and episode or press *Watched S2 E4*; the bar counts aired episodes, and a **New episode** badge appears when one airs.
  Books track pages. Games track hours against how long players typically take (from IGDB, filled in by itself; type your own length to override it).
- **Where to watch**: streaming, rent and buy options in Hungary (data from JustWatch via TMDB), 
- **Diary**: every dated entry for this title. Edit or delete any of them (with undo).
- **Lists**: put titles on your own lists, like "date night" or "comfort rewatches", then filter the library by them.
- **In this series**: games and films that belong to a series list every entry, oldest first: yours with their status or rating,
  the ones you haven't played or seen greyed out with a **+** to add them to your wishlist, upcoming ones with their release date.
  Owning a remaster counts as having played the original; the same game on several consoles shows once.

![In this series](docs/screenshots/series.jpg)

### For you

![Suggestions](docs/screenshots/suggestions.jpg)

A row on Home, and a full page under *For you*. Suggestions come from your own ratings:

1. Every title you've finished, are playing or dropped gets a weight. Ratings count relative to **your** average, recent titles and rewatches count more, dropped ones count against.
2. Your strongest titles each fetch a "people who liked this also liked" list from their source: TMDB for films and series, IGDB for games, Google Books (same author, closest genre) for books, Deezer (related artists) for albums.
3. A title rises when several of your favourites point to it, when its genres match what you rate well, and slightly when it's widely well rated. Anything already on your shelf is left out.
4. Each suggestion says which of your titles led to it. **+** adds it to your *Wishlist*, **×** hides it for good, tapping the cover opens the quick log.

The scoring runs on your device; the source lists are cached there for 14 days.

### Diary, stats and your year

| Diary | Stats |
|---|---|
| ![Diary](docs/screenshots/journal.jpg) | ![Stats](docs/screenshots/stats.jpg) |

![Behind a stat](docs/screenshots/stats-drill.jpg)

- **Diary**: every diary entry by month, with search across titles and notes.
- **Stats**: pick a year: an activity heatmap, titles finished, average rating and how your ratings spread, busiest month, hours of film, finished by month, by type, top genres, how long things took you to finish. Everything is clickable: a number, a month or rating bar, a heatmap day, a type or a genre
  opens the titles and diary entries behind it.
- **Wrapped**: a "your year on Shelf" page with your podium, and **Save as image** makes a phone-sized picture to share.

![Wrapped](docs/screenshots/wrapped.jpg)

### On your phone

<p><img src="docs/screenshots/phone-library.jpg" width="280" alt="Home on a phone"> &nbsp; <img src="docs/screenshots/phone-title.jpg" width="280" alt="A title on a phone"></p>

Open the site on your phone and use **Add to Home Screen** (Safari share menu, or Chrome's menu). Shelf then opens full-screen like an app
and works offline; changes sync when you're back online.

### Bring your history

**Settings → Import your history**:

| From | How |
|---|---|
| **Letterboxd** | letterboxd.com → Settings → Import & Export → Export your data. Unzip, then choose any of `diary.csv`, `watched.csv`, `ratings.csv`, `reviews.csv`, `watchlist.csv`. Tags become lists, rewatches become extra diary entries. |
| **Goodreads** | My Books → Import and export → Export library, then choose the CSV. Shelves map to Read / Reading / Want to read. |
| **JSON** | A backup downloaded from Shelf (or the older Roger app). |

Every import shows a preview first and never duplicates. Titles already on your shelf keep the status and progress you gave them;
an import only adds lists and diary entries they don't have yet. Nothing goes into *In progress* unless you put it there.
**Fill in missing details** (also in Settings) looks up covers, genres, episode lists and page counts for titles that lack them.

### Backups

Shelf saves a snapshot of your whole library once a day and keeps the last 14. **Settings → Backups** lists them; **Restore** puts one back
(after first saving the current state, so a restore can itself be undone). **Download JSON** gives you a copy you own.

## Set up your own Shelf

Shelf is built to be run by one person for themselves. Setting up your own copy takes about 30 minutes and costs nothing on the free tiers.

**You need:** a Google account, a free [Cloudflare](https://dash.cloudflare.com/sign-up) account, [Node.js](https://nodejs.org) 18 or newer,
and Python 3 (only for local testing and icons).

### 1. Get the code

```sh
git clone https://github.com/<you>/shelf.git
cd shelf
```

### 2. Get the metadata keys (free)

| Key | Where | Needed for |
|---|---|---|
| `TMDB_KEY` | [themoviedb.org](https://www.themoviedb.org/settings/api) → API → "API Key" | films, series, where to watch, suggestions (required) |
| `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` | [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) → Register an application (category "Application Integration") | games (without it, Steam search is the fallback) |
| `GOOGLE_BOOKS_KEY` | [Google Cloud console](https://console.cloud.google.com/apis/library/books.googleapis.com) → enable Books API → Credentials → API key (restrict it to the Books API) | books (without it, Open Library is used) |
| `DISCOGS_TOKEN` | [discogs.com/settings/developers](https://www.discogs.com/settings/developers) → Generate token | extra album coverage (optional) |

### 3. Create the Firebase project

1. [console.firebase.google.com](https://console.firebase.google.com) → **Add project** (Analytics not needed).
2. **Build → Authentication → Get started → Google** → enable.
3. **Build → Firestore Database → Create database** → production mode, a region near you.
4. **Project settings → Your apps → Web (`</>`)** → register an app and copy the `firebaseConfig` values.

### 4. Point the code at your project

| File | Change |
|---|---|
| `js/main.js` | `FB_CFG`: paste your config (use the same one in both branches if you only have one project). `PROD_HOSTS`: your site's hostnames. |
| `firestore.rules` | Replace `you@example.com` with your Google account's email. |
| `.firebaserc` | Your project ID(s). |
| `roger-worker/index.js` | `ALLOWED_ORIGINS`: your site's URLs. `FB_PROJECTS`: your Firebase project ID(s). |
| `firebase.json` | In the Content-Security-Policy, replace the Worker URL in `connect-src` and the `*.firebaseapp.com` hosts in `frame-src` with yours. |

### 5. Deploy the metadata Worker (Cloudflare)

```sh
cd roger-worker
npx wrangler login
npx wrangler deploy                    # prints your Worker URL
printf '%s' 'YOUR_TMDB_KEY' | npx wrangler secret put TMDB_KEY
# …repeat for each key from step 2 you have, then lock the Worker to you:
printf '%s' 'you@gmail.com' | npx wrangler secret put ALLOWED_EMAILS
printf '%s' 'true' | npx wrangler secret put ENFORCE_AUTH
cd ..
```

Put the printed Worker URL into `WORKER_URL` in `js/core.js` (and the CSP in `firebase.json`).

### 6. Deploy the app

```sh
npx firebase-tools login
npx firebase-tools deploy --only hosting,firestore:rules
```

Open the Hosting URL it prints, sign in with Google, and you're in. On first sign-in Shelf creates your library.

**Optional, your own domain:** Firebase console → Hosting → Add custom domain, add the DNS record it shows at your DNS provider
(on Cloudflare: DNS only, grey cloud), then add the domain under Authentication → Settings → Authorised domains, to `PROD_HOSTS`, and to the Worker's `ALLOWED_ORIGINS`.

### Try changes locally

```sh
python -m http.server 5000
```

- `http://localhost:5000/?demo`: the sample library, nothing saved.
- `http://localhost:5000/?local`: your own library stored only in this browser, no sign-in.

## Security

- **Your data is yours only.** Firestore rules allow reading and writing `users/{uid}/…` only to that signed-in user, only with a verified email, and only for the emails listed in the rules.
- **The metadata Worker** holds every API key as a Cloudflare secret (none are in the app), only answers the app's own origins, and with `ENFORCE_AUTH` only answers requests carrying a valid Firebase sign-in token for an allowed email. Its image proxy only fetches images from known cover hosts.
- **The site** sends a strict Content-Security-Policy, HSTS, `X-Frame-Options: DENY`, `nosniff` and a referrer policy. The Firebase SDK is loaded with Subresource Integrity hashes, and everything shown on screen is escaped.
- The Firebase web config in `js/main.js` is public by design (every Firebase web app ships it). The protection is the rules above.
- Daily backups, restore with an automatic pre-restore snapshot, and JSON export.

## How it's built

| Layer | |
|---|---|
| App | Static HTML, CSS and vanilla JavaScript, no build step: `js/core.js` (helpers) → `data.js` (state, sync, backups) → `recommend.js` → `views.js` (pages) → `actions.js` → `imports.js` → `main.js` (sign-in, start-up) |
| Database | Cloud Firestore, one document per title (`users/{uid}/works/{id}`) and per diary entry (`users/{uid}/logs/{id}`), so edits from two devices merge instead of overwriting each other. Works offline. |
| Sign-in | Firebase Authentication with Google |
| Metadata | `roger-worker/`: a Cloudflare Worker for search, details (including release dates and game lengths), where to watch, suggestions, series and the image proxy. Sources: TMDB, IGDB, Steam, Google Books, Open Library, Deezer, Discogs, iTunes, TVmaze |
| Hosting | Firebase Hosting |

Maintenance scripts: `scripts/make_icons.py` (app icons), `scripts/build-demo.js` (rebuilds `demo/library.json`), `scripts/screenshots.js` (the images in this README).

## Credits

Film and series data from [TMDB](https://www.themoviedb.org) (this product uses the TMDB API but is not endorsed or certified by TMDB),
streaming data from [JustWatch](https://www.justwatch.com), game data from [IGDB](https://www.igdb.com), book data from Google Books and
Open Library, album data from Deezer, Discogs and Apple.
