# Setting up your own Roger

Roger is self-hosted. The diary itself works immediately with no backend — open
`index.html` (or `npx serve .`) and your data is saved in the browser's localStorage.

Two parts are optional:

- **Live title search + cover art** needs a small Cloudflare Worker that proxies TMDB and
  RAWG with **your own** API keys (so the keys never reach the browser).
- **Cross-device sync** needs your own Firebase project.

Nothing here uses anyone else's servers, data, or API keys.

---

## Part 1 — Search / metadata proxy (recommended)

The "add with live search" feature calls a Cloudflare Worker in `roger-worker/`.

1. Get API keys (both free for personal use):
   - TMDB (films + series): <https://www.themoviedb.org/settings/api>
   - RAWG (games): <https://rawg.io/apidocs>
2. Deploy the Worker:
   ```bash
   cd roger-worker
   npx wrangler login
   npx wrangler secret put TMDB_KEY
   npx wrangler secret put RAWG_KEY
   npx wrangler deploy
   ```
   See [`.dev.vars.example`](roger-worker/.dev.vars.example) for local `wrangler dev`.
3. Set `ALLOWED_ORIGINS` in [`roger-worker/index.js`](roger-worker/index.js) to your own
   site origin(s), then redeploy.
4. In [`index.html`](index.html), set `WORKER_URL` to your deployed `*.workers.dev` URL.

Without the Worker, the diary still works — you just add titles manually (the series
search has a keyless TVmaze fallback).

## Part 2 — Cross-device sync (optional)

To sync your diary across devices with Firebase:

1. Create a Firebase project at <https://console.firebase.google.com> and enable
   **Authentication → Google** and **Firestore**.
2. Deploy the shipped rules (per-user isolation):
   ```bash
   firebase login
   # edit .firebaserc → your project id
   firebase deploy --only firestore:rules
   ```
3. In [`index.html`](index.html), replace the `PASTE_YOUR_…` placeholders in `FB_CFG`
   (and `PROD_HOSTS`) with your Firebase web-app config.
4. Deploy hosting (`firebase deploy --only hosting`) and add your domain under
   **Authentication → Settings → Authorized domains**.

## Security notes

- TMDB/RAWG keys live only in the Worker's secrets; never commit them.
- Keep `ALLOWED_ORIGINS` limited to your own origins.
- Firestore rules scope every document to its signed-in owner — don't loosen them.
