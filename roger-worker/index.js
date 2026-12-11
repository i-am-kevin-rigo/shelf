const ALLOWED_ORIGINS = [
  'https://YOUR-PROJECT.web.app',
  'https://YOUR-PROJECT.firebaseapp.com',
  'http://localhost:5000',
];

function corsHeaders(req) {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
  };
}

// ---- Auth: Firebase ID token check ----
// CORS only stops browsers; without this anyone could use the Worker as a free
// TMDB/IGDB/Google Books proxy. The app sends its Firebase ID token as a Bearer
// header. ALLOWED_EMAILS (secret, comma-separated) limits it to you.
// ENFORCE_AUTH=true rejects anonymous calls; until then they are only counted,
// so the old (v1) prod app keeps working during the switch.
const FB_PROJECTS = ['YOUR-PROJECT'];
let _jwks = null; // { keys, exp }
async function googleKeys() {
  if (_jwks && Date.now() < _jwks.exp) return _jwks.keys;
  const r = await fetchT('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com', 5000);
  if (!r.ok) throw new Error('jwks ' + r.status);
  const m = (r.headers.get('Cache-Control') || '').match(/max-age=(\d+)/);
  const d = await r.json();
  _jwks = { keys: d.keys || [], exp: Date.now() + (m ? +m[1] : 3600) * 1000 };
  return _jwks.keys;
}
function b64u(s) {
  const b = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(b), c => c.charCodeAt(0));
}
async function verifyUser(req, env) {
  const h = req.headers.get('Authorization') || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  const parts = tok.split('.');
  if (parts.length !== 3) return null;
  try {
    const dec = x => JSON.parse(new TextDecoder().decode(b64u(x)));
    const head = dec(parts[0]);
    const p = dec(parts[1]);
    const now = Math.floor(Date.now() / 1000);
    if (head.alg !== 'RS256' || !FB_PROJECTS.includes(p.aud) || p.iss !== 'https://securetoken.google.com/' + p.aud) return null;
    if (!(p.exp > now) || !(p.iat <= now + 300) || !p.sub) return null;
    const allowed = String(env.ALLOWED_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
    if (allowed.length && !(p.email_verified && allowed.includes(String(p.email || '').toLowerCase()))) return null;
    const jwk = (await googleKeys()).find(k => k.kid === head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(parts[2]),
      new TextEncoder().encode(parts[0] + '.' + parts[1]));
    return ok ? p : null;
  } catch (e) { return null; }
}

// Upstreams can hang: during a RAWG outage every call sat ~20s before failing,
// which looked like an infinite spinner in the app. Fail fast instead.
function fetchT(url, ms = 7000, opts = {}) {
  return fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });
}

// ---- TMDB (films + series) ----
async function tmdbSearch(env, kind, q) {
  const r = await fetchT(`https://api.themoviedb.org/3/search/${kind}?api_key=${env.TMDB_KEY}&query=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error('tmdb ' + r.status);
  const d = await r.json();
  return (d.results || []).slice(0, 8).map(x => ({
    id: x.id,
    type: kind === 'tv' ? 'series' : 'movie',
    title: x.title || x.name || '',
    year: ((x.release_date || x.first_air_date) || '').slice(0, 4),
    release: x.release_date || x.first_air_date || '',
    cover: x.poster_path ? `https://image.tmdb.org/t/p/w342${x.poster_path}` : '',
    backdrop: x.backdrop_path ? `https://image.tmdb.org/t/p/w1280${x.backdrop_path}` : '',
  }));
}
async function tmdbDetails(env, kind, id) {
  const r = await fetchT(`https://api.themoviedb.org/3/${kind}/${id}?api_key=${env.TMDB_KEY}&append_to_response=credits`);
  if (!r.ok) throw new Error('tmdb ' + r.status);
  const d = await r.json();
  let creator = '';
  if (kind === 'movie') {
    const dir = ((d.credits && d.credits.crew) || []).find(c => c.job === 'Director');
    creator = dir ? dir.name : '';
  } else {
    creator = (d.created_by || []).map(c => c.name).filter(Boolean)[0]
      || ((d.networks || [])[0] || {}).name || '';
  }
  const ep = x => x ? { s: x.season_number, e: x.episode_number, date: x.air_date || '' } : null;
  const runs = d.episode_run_time || [];
  return {
    sid: String(d.id || id),
    creator,
    year: ((d.release_date || d.first_air_date) || '').slice(0, 4),
    release: d.release_date || d.first_air_date || '',
    cover: d.poster_path ? `https://image.tmdb.org/t/p/w342${d.poster_path}` : '',
    backdrop: d.backdrop_path ? `https://image.tmdb.org/t/p/w1280${d.backdrop_path}` : '',
    genres: (d.genres || []).map(g => g.name),
    // v2 progress data. runtime = minutes (film, or typical episode).
    runtime: kind === 'movie' ? (d.runtime || 0)
      : (runs.length ? Math.round(runs.reduce((a, b) => a + b, 0) / runs.length) : ((d.last_episode_to_air || {}).runtime || 0)),
    ...(kind === 'tv' ? {
      seasons: (d.seasons || []).filter(s => s.season_number > 0 && s.episode_count > 0)
        .map(s => ({ n: s.season_number, eps: s.episode_count, air: s.air_date || '' })),
      showStatus: d.status || '',
      lastEp: ep(d.last_episode_to_air),
      nextEp: ep(d.next_episode_to_air),
    } : {}),
  };
}
// Where to watch, via TMDB's JustWatch data. Country defaults to Hungary.
async function tmdbProviders(env, kind, id, country) {
  const r = await fetchT(`https://api.themoviedb.org/3/${kind}/${encodeURIComponent(id)}/watch/providers?api_key=${env.TMDB_KEY}`);
  if (!r.ok) throw new Error('tmdb ' + r.status);
  const c = ((await r.json()).results || {})[country] || {};
  const map = a => (a || []).slice().sort((x, y) => (x.display_priority || 0) - (y.display_priority || 0))
    .map(p => ({ name: p.provider_name, logo: p.logo_path ? `https://image.tmdb.org/t/p/w92${p.logo_path}` : '' }));
  return { country, link: c.link || '', flatrate: map(c.flatrate), free: map([...(c.free || []), ...(c.ads || [])]), rent: map(c.rent), buy: map(c.buy) };
}

// ---- IGDB (games, primary) ----
// Covers every platform (console exclusives included) and serves true 2:3 box
// art, unlike RAWG which only had landscape screenshots. Auth is a Twitch
// client-credentials token, cached in the isolate until shortly before expiry.
let _igdbTok = null; // { token, exp }
async function igdbToken(env) {
  if (!env.IGDB_CLIENT_ID || !env.IGDB_CLIENT_SECRET) throw new Error('igdb not configured');
  if (_igdbTok && Date.now() < _igdbTok.exp) return _igdbTok.token;
  const url = `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(env.IGDB_CLIENT_ID)}`
    + `&client_secret=${encodeURIComponent(env.IGDB_CLIENT_SECRET)}&grant_type=client_credentials`;
  const r = await fetchT(url, 6000, { method: 'POST' });
  if (!r.ok) throw new Error('igdb auth ' + r.status);
  const d = await r.json();
  if (!d.access_token) throw new Error('igdb auth: no token');
  // Refresh a day early rather than risk racing the expiry.
  _igdbTok = { token: d.access_token, exp: Date.now() + Math.max(60, (d.expires_in || 3600) - 86400) * 1000 };
  return _igdbTok.token;
}
async function igdbQuery(env, body, ms = 6000, endpoint = 'games') {
  const token = await igdbToken(env);
  const r = await fetchT(`https://api.igdb.com/v4/${endpoint}`, ms, {
    method: 'POST',
    headers: { 'Client-ID': env.IGDB_CLIENT_ID, Authorization: `Bearer ${token}`, Accept: 'application/json' },
    body,
  });
  if (r.status === 401) { _igdbTok = null; throw new Error('igdb 401'); } // token rejected — force refresh next call
  // IGDB allows ~4 req/sec; a bulk backfill can clip it. One short retry is
  // enough to ride out a burst instead of falling through to Steam.
  if (r.status === 429) {
    await new Promise(res => setTimeout(res, 1100));
    const again = await fetchT(`https://api.igdb.com/v4/${endpoint}`, ms, {
      method: 'POST',
      headers: { 'Client-ID': env.IGDB_CLIENT_ID, Authorization: `Bearer ${token}`, Accept: 'application/json' },
      body,
    });
    if (!again.ok) throw new Error('igdb ' + again.status);
    return again.json();
  }
  if (!r.ok) throw new Error('igdb ' + r.status);
  return r.json();
}
const IGDB_COVER = id => `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${id}.jpg`;
const IGDB_WIDE = id => `https://images.igdb.com/igdb/image/upload/t_1080p/${id}.jpg`;
const IGDB_FIELDS = 'name,first_release_date,release_dates.human,release_dates.date,category,cover.image_id,artworks.image_id,screenshots.image_id,follows,total_rating_count';
// 1 = DLC, 2 = expansion, 3 = bundle, 5 = mod, 7 = season, 13 = pack, 14 = update
const IGDB_SKIP = new Set([1, 2, 3, 5, 7, 13, 14]);
// Unreleased games often have only a rough date. IGDB's human-readable form says how exact it is:
// "Jan 28, 2027" is a day, anything else ("Q3 2027", "2028", "TBD") is kept as text.
function igdbRelease(x) {
  const rds = (x.release_dates || []).filter(r => r && r.human).sort((a, b) => (a.date || 9e12) - (b.date || 9e12));
  const iso = x.first_release_date ? new Date(x.first_release_date * 1000).toISOString().slice(0, 10) : '';
  if (rds[0] && !/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(rds[0].human)) return { release: '', releaseText: rds[0].human };
  return { release: iso, releaseText: iso ? '' : (rds[0] ? rds[0].human : '') };
}
function igdbMap(x) {
  const art = (x.artworks || [])[0] || (x.screenshots || [])[0];
  return {
    id: 'igdb:' + x.id,
    type: 'game',
    title: x.name || '',
    year: x.first_release_date ? new Date(x.first_release_date * 1000).getUTCFullYear().toString() : '',
    ...igdbRelease(x),
    cover: x.cover && x.cover.image_id ? IGDB_COVER(x.cover.image_id) : '',
    backdrop: art && art.image_id ? IGDB_WIDE(art.image_id) : '',
  };
}
// IGDB's `search` is fuzzy and ignores popularity, so a query for "hades"
// can surface an obscure 1995 game above Supergiant's. Re-rank ourselves:
// exact title beats prefix beats substring, then break ties on how many
// people follow/rate the game.
// Escapes are \u-encoded on purpose: literal combining marks in source are
// fragile through bundling/upload.
// NFD splits accented letters into base + combining mark; dropping every
// non-ASCII code unit then leaves the plain base letters. No escapes or
// literal accents in source, so bundling/upload cannot mangle it.
const asciiFold = s => [...String(s || '').normalize('NFD')].filter(c => c.charCodeAt(0) < 128).join('');
const normGame = s => asciiFold(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// IGDB titles sequels in roman numerals ("Baldur's Gate III") while people type digits, so compare both as digits.
const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12', xiii: '13' };
const normSeq = s => normGame(s).split(' ').map(t => ROMAN[t] || t).join(' ');
// Re-releases and bundles of the same game: rank them below the game itself.
const EDITION = /\b(edition|deluxe|collector s|collectors|bundle|soundtrack|season pass|upgrade|pack|dlc|demo|remaster(ed)?|definitive|goty|game of the year)\b/;
function igdbScore(x, nq) {
  const n = normSeq(x.name), q = normSeq(nq);
  let s = 0;
  if (n === q) s += 1e6;
  else if (n.startsWith(q)) s += 5e5;
  else if (n.includes(q)) s += 1e5;
  if (EDITION.test(n) && !EDITION.test(q)) s -= 4e5;
  const pop = (x.follows || 0) + (x.total_rating_count || 0);
  return s + Math.min(pop, 5e4);
}
async function igdbSearch(env, q) {
  // IGDB's index is romanized and non-ASCII in the query body comes back empty
  // ("pokemon" works, "pokemon" with an accent does not), so fold first. Keep
  // the raw term if folding would empty it (e.g. a fully non-Latin query).
  const folded = asciiFold(q).trim() || String(q);
  const body = `search "${folded.replace(/["\\]/g, ' ').replace(/[\r\n]+/g, ' ')}"; fields ${IGDB_FIELDS}; limit 50;`;
  const rows = await igdbQuery(env, body);
  const keep = rows.filter(x => !IGDB_SKIP.has(x.category));
  const pool = keep.length ? keep : rows;
  const nq = normGame(q);
  return pool
    .map(x => ({ x, s: igdbScore(x, nq) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 8)
    .map(r => igdbMap(r.x));
}
async function igdbDetails(env, id) {
  const body = `fields ${IGDB_FIELDS},genres.name,involved_companies.developer,involved_companies.publisher,`
    + `involved_companies.company.name,platforms.name,platforms.abbreviation; where id = ${parseInt(id, 10) || 0}; limit 1;`;
  const rows = await igdbQuery(env, body);
  const x = rows[0];
  if (!x) return {};
  const inv = x.involved_companies || [];
  const pick = inv.find(c => c.developer) || inv.find(c => c.publisher) || inv[0];
  const base = igdbMap(x);
  const ttb = await igdbTimeToBeat(env, x.id);
  return {
    ...ttb,
    sid: 'igdb:' + x.id,
    creator: (pick && pick.company && pick.company.name) || '',
    year: base.year,
    release: base.release,
    releaseText: base.releaseText,
    cover: base.cover,
    backdrop: base.backdrop,
    genres: (x.genres || []).map(g => g.name).filter(Boolean),
    platforms: (x.platforms || []).map(p => p.abbreviation || p.name).filter(Boolean),
  };
}

// ---- "In this series" ----
// The other entries of the series a game or film belongs to, oldest first. One shape for both sources:
// { name, items: [{ id, alt[], type, title, year, release, releaseText, cover }] }. alt = remasters, ports and editions of
// an entry, so owning "Uncharted 4 Remastered" counts as having played Uncharted 4. Empty items = not part of a series.
const IGDB_SERIES_KEEP = new Set([0, 4, 8]);       // main game, standalone expansion, remake (not "expanded" re-releases)
const IGDB_PHONE_WEB = new Set([34, 39, 55, 74, 82]); // Android, iOS, mobile, Windows Phone, browser: spin-offs, not series entries
const NO_SERIES = { name: '', items: [] };
async function igdbSeries(env, id) {
  const one = gid => igdbQuery(env, `fields name,version_parent,parent_game,collections.name,collections.games,collection.name,collection.games,`
    + `franchises.name,franchises.games; where id = ${parseInt(gid, 10) || 0}; limit 1;`);
  const [g] = await one(id);
  if (!g) return NO_SERIES;
  const groups = x => [...(x.collections || []), ...(x.collection && x.collection.games ? [x.collection] : [])].filter(c => c && (c.games || []).length >= 2);
  let cands = groups(g), base = g;
  if (!cands.length && (g.version_parent || g.parent_game)) {    // an edition or DLC: use the game it belongs to
    const [p] = await one(g.version_parent || g.parent_game);
    if (p) { cands = groups(p); base = p; }
  }
  // The most specific grouping wins ("Mario Tennis" over "Mario"); franchises only when there is no series at all.
  let pick = cands.sort((a, b) => a.games.length - b.games.length)[0];
  if (!pick) pick = (base.franchises || []).filter(f => (f.games || []).length >= 2 && f.games.length <= 80).sort((a, b) => a.games.length - b.games.length)[0];
  if (!pick) return NO_SERIES;
  const ids = pick.games.slice(0, 300), rows = [];
  for (let i = 0; i < ids.length; i += 100) {
    rows.push(...await igdbQuery(env, `fields ${IGDB_FIELDS},game_type,version_parent,remasters,ports,platforms; where id = (${ids.slice(i, i + 100).join(',')}); limit 100;`));
  }
  const alt = {};
  const addAlt = (k, v) => { (alt[k] = alt[k] || new Set()).add('igdb:' + v); };
  rows.forEach(x => {
    (x.remasters || []).forEach(r => addAlt(x.id, r));
    (x.ports || []).forEach(r => addAlt(x.id, r));
    if (x.version_parent) addAlt(x.version_parent, x.id);
  });
  let keep = rows.filter(x => {
    const t = x.game_type != null ? x.game_type : x.category, pl = x.platforms || [];
    return (t == null || IGDB_SERIES_KEEP.has(t)) && !x.version_parent && !/\bmultiplayer\b/i.test(x.name || '')
      && !(pl.length && pl.every(p => IGDB_PHONE_WEB.has(p)));
  });
  // The same game listed once per console ("Mario Tennis" 2000 on N64 and on Game Boy Color): one entry, the best known.
  const pop = x => (x.follows || 0) + (x.total_rating_count || 0);
  const seen = new Map();
  keep.sort((a, b) => pop(b) - pop(a)).forEach(x => {
    const k = normSeq(x.name) + '|' + (x.first_release_date ? new Date(x.first_release_date * 1000).getUTCFullYear() : '');
    const first = seen.get(k);
    if (!first) { seen.set(k, x); return; }
    addAlt(first.id, x.id); (alt[x.id] || []).forEach(a => (alt[first.id] = alt[first.id] || new Set()).add(a));
  });
  keep = [...seen.values()];
  if (keep.length > 40) keep = keep.sort((a, b) => ((b.follows || 0) + (b.total_rating_count || 0)) - ((a.follows || 0) + (a.total_rating_count || 0))).slice(0, 40);
  if (keep.length < 2) return NO_SERIES;
  keep.sort((a, b) => (a.first_release_date || 9e12) - (b.first_release_date || 9e12));
  return { name: pick.name || '', items: keep.map(x => ({ ...igdbMap(x), alt: [...(alt[x.id] || [])] })) };
}
async function tmdbSeries(env, id) {
  const r = await fetchT(`https://api.themoviedb.org/3/movie/${encodeURIComponent(id)}?api_key=${env.TMDB_KEY}`);
  if (!r.ok) throw new Error('tmdb ' + r.status);
  const c = (await r.json()).belongs_to_collection;
  if (!c) return NO_SERIES;
  const r2 = await fetchT(`https://api.themoviedb.org/3/collection/${c.id}?api_key=${env.TMDB_KEY}`);
  if (!r2.ok) throw new Error('tmdb ' + r2.status);
  const cc = await r2.json();
  const items = (cc.parts || []).map(x => ({
    id: String(x.id), alt: [], type: 'movie', title: x.title || '', year: (x.release_date || '').slice(0, 4), release: x.release_date || '', releaseText: '',
    cover: x.poster_path ? `https://image.tmdb.org/t/p/w342${x.poster_path}` : '',
  })).sort((a, b) => (a.release || '9999').localeCompare(b.release || '9999'));
  return items.length >= 2 ? { name: (cc.name || c.name || '').replace(/\s+collection$/i, ''), items } : NO_SERIES;
}

// How long a game takes, from IGDB players' submissions (seconds → hours, one decimal under 10 h).
// len = "main + some extras", the figure most people mean; lenRush / lenFull bracket it. Unreleased games have none.
// Never fatal: details still answer without it.
async function igdbTimeToBeat(env, gameId) {
  try {
    const rows = await igdbQuery(env, `fields hastily,normally,completely,count; where game_id = ${parseInt(gameId, 10) || 0}; limit 1;`, 5000, 'game_time_to_beats');
    const t = rows && rows[0];
    if (!t || !(t.normally || t.hastily)) return {};
    const h = sec => sec ? (sec < 36000 ? Math.round(sec / 360) / 10 : Math.round(sec / 3600)) : 0;
    // Player-submitted averages: a few joke entries can wreck them (5,650 h to 100% Baldur's Gate III). Keep only plausible ones.
    const len = h(t.normally || t.hastily), rush = h(t.hastily), full = h(t.completely);
    return { len, lenRush: rush && rush <= len * 0.9 && rush >= len / 6 ? rush : 0,
      lenFull: full && full >= len && full <= len * 5 ? full : 0, lenVotes: t.count || 0 };
  } catch (e) { return {}; }
}

// ---- Steam (games, keyless fallback when RAWG is down) ----
// Steam ids are namespaced `steam:<appid>` so /details knows which source to use.
const steamCover = id => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_600x900.jpg`;
const steamHeader = id => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`;

// Not every app has 2:3 box art; fall back to the landscape header when missing.
async function steamPoster(appid) {
  try {
    const r = await fetchT(steamCover(appid), 4000, { method: 'HEAD' });
    return r.ok ? steamCover(appid) : steamHeader(appid);
  } catch (e) { return steamHeader(appid); }
}
async function steamSearch(q) {
  const term = asciiFold(q).trim() || String(q);
  const r = await fetchT(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=english&cc=US`, 8000);
  if (!r.ok) throw new Error('steam ' + r.status);
  const d = await r.json();
  const items = (d.items || []).filter(x => x && x.id).slice(0, 8);
  return Promise.all(items.map(async x => ({
    id: 'steam:' + x.id,
    type: 'game',
    title: x.name || '',
    year: '',
    cover: await steamPoster(x.id),
    backdrop: steamHeader(x.id),
  })));
}
async function steamDetails(appid) {
  const r = await fetchT(`https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appid)}`, 8000);
  if (!r.ok) throw new Error('steam ' + r.status);
  const j = await r.json();
  const d = ((j || {})[String(appid)] || {}).data || {};
  const relRaw = (d.release_date && d.release_date.date) || '';
  const relYear = (String(relRaw).match(/\d{4}/) || [''])[0];
  const relDate = /\d{1,2}/.test(relRaw) && !isNaN(Date.parse(relRaw + ' UTC')) ? new Date(Date.parse(relRaw + ' UTC')).toISOString().slice(0, 10) : '';
  return {
    sid: 'steam:' + appid,
    release: relDate,
    releaseText: relDate ? '' : relRaw,
    creator: (d.developers || [])[0] || (d.publishers || [])[0] || '',
    year: relYear,
    cover: await steamPoster(appid),
    backdrop: d.header_image || steamHeader(appid),
    genres: (d.genres || []).map(g => g.description).filter(Boolean),
    platforms: ['PC'],
  };
}

// IGDB first (all platforms, real box art); fall back to Steam if IGDB is
// unconfigured, erroring, or slow. Steam is PC-only but keyless and reliable.
async function gameSearch(env, q) {
  try {
    const res = await igdbSearch(env, q);
    if (res.length) return res;
  } catch (e) { /* fall through to Steam */ }
  return steamSearch(q);
}
async function gameDetails(env, id) {
  const s = String(id);
  if (s.startsWith('steam:')) return steamDetails(s.slice(6));
  try {
    return await igdbDetails(env, s.startsWith('igdb:') ? s.slice(5) : s);
  } catch (e) {
    return {}; // don't fail the pick; the entry keeps whatever search gave it
  }
}

// ---- Books ----
// moly.hu would be the Hungarian-first primary, but their official API is
// currently disabled ("A Moly API-ja jelenleg nem elerheto"). Until it returns,
// Google Books (needs GOOGLE_BOOKS_KEY; the keyless quota is shared and already
// exhausted on Cloudflare IPs) is primary, with keyless Open Library as the
// fallback. To add moly later: write molySearch/molyDetails and put them first
// in bookSearch, and give their ids a `moly:` prefix in bookDetails.
function gbCover(info) {
  const l = (info && info.imageLinks) || {};
  const u = l.thumbnail || l.smallThumbnail || '';
  // Thumbnails arrive as http with a page-curl overlay; clean both up.
  return u ? u.replace(/^http:/, 'https:').replace(/&edge=curl/, '') : '';
}
const gbYear = info => (String((info && info.publishedDate) || '').match(/\d{4}/) || [''])[0];
const gbRelease = info => (/^\d{4}-\d{2}-\d{2}$/.test((info && info.publishedDate) || '') ? info.publishedDate : '');
async function gbooksSearch(env, q) {
  if (!env.GOOGLE_BOOKS_KEY) throw new Error('gbooks not configured');
  const r = await fetchT(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=8&printType=books&country=US&key=${env.GOOGLE_BOOKS_KEY}`, 6000);
  if (!r.ok) throw new Error('gbooks ' + r.status);
  const d = await r.json();
  return (d.items || []).map(x => {
    const i = x.volumeInfo || {};
    return { id: 'gbooks:' + x.id, type: 'book', title: i.title || '', creator: (i.authors || [])[0] || '', year: gbYear(i), release: gbRelease(i), cover: gbCover(i), backdrop: '', pages: i.pageCount || 0 };
  }).filter(b => b.title);
}
async function gbooksDetails(env, id) {
  if (!env.GOOGLE_BOOKS_KEY) return {};
  const r = await fetchT(`https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(id)}?country=US&key=${env.GOOGLE_BOOKS_KEY}`, 6000);
  if (!r.ok) throw new Error('gbooks ' + r.status);
  const i = (await r.json()).volumeInfo || {};
  return { sid: 'gbooks:' + id, creator: (i.authors || []).join(', '), year: gbYear(i), release: gbRelease(i), cover: gbCover(i), backdrop: '', genres: (i.categories || []).slice(0, 4), pages: i.pageCount || 0 };
}
const olCover = id => id ? `https://covers.openlibrary.org/b/id/${id}-L.jpg` : '';
async function openlibSearch(q) {
  const r = await fetchT(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=8&fields=key,title,author_name,first_publish_year,cover_i,number_of_pages_median`, 7000);
  if (!r.ok) throw new Error('openlib ' + r.status);
  const d = await r.json();
  return (d.docs || []).map(x => ({
    id: 'openlib:' + x.key, type: 'book', title: x.title || '', creator: (x.author_name || [])[0] || '',
    year: x.first_publish_year ? String(x.first_publish_year) : '', cover: olCover(x.cover_i), backdrop: '',
    pages: x.number_of_pages_median || 0,
  })).filter(b => b.title);
}
async function openlibDetails(id) {
  const path = String(id).startsWith('/') ? id : '/' + id;
  const r = await fetchT(`https://openlibrary.org${path}.json`, 7000);
  if (!r.ok) throw new Error('openlib ' + r.status);
  const d = await r.json();
  const cover = (Array.isArray(d.covers) && d.covers[0] > 0) ? olCover(d.covers[0]) : '';
  return { creator: '', year: '', cover, backdrop: '', genres: (d.subjects || []).slice(0, 4) };
}
async function bookSearch(env, q) {
  // (moly.hu goes here first once its API returns)
  try {
    const res = await gbooksSearch(env, q);
    if (res.length) return res;
  } catch (e) { /* fall through to Open Library */ }
  return openlibSearch(q);
}
async function bookDetails(env, id) {
  const s = String(id);
  try {
    if (s.startsWith('gbooks:')) return await gbooksDetails(env, s.slice(7));
    if (s.startsWith('openlib:')) return await openlibDetails(s.slice(8));
  } catch (e) { /* keep whatever search gave us */ }
  return {};
}

// ---- Music (albums) ----
// Discogs is the deep catalog (Hungarian releases iTunes misses), but needs a
// free personal token. iTunes is keyless with crisp square art but weak on
// Hungarian. So: Discogs first when DISCOGS_TOKEN is set, iTunes fallback.
// Ids namespaced discogs:<masterId> / itunes:<collectionId>.
const UA = 'Shelf/2.1 (self-hosted media diary)';
const itCover = u => (u || '').replace(/\/\d+x\d+bb\.(jpg|png)/, '/600x600bb.$1');
async function itunesSearch(q) {
  const r = await fetchT(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=album&limit=8`, 7000);
  if (!r.ok) throw new Error('itunes ' + r.status);
  const d = await r.json();
  return (d.results || []).map(x => ({
    id: 'itunes:' + x.collectionId, type: 'music', title: x.collectionName || '',
    creator: x.artistName || '', year: (x.releaseDate || '').slice(0, 4), cover: itCover(x.artworkUrl100), backdrop: '',
  })).filter(a => a.title);
}
async function itunesDetails(id) {
  const r = await fetchT(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}`, 7000);
  if (!r.ok) throw new Error('itunes ' + r.status);
  const x = ((await r.json()).results || [])[0] || {};
  return { sid: 'itunes:' + id, creator: x.artistName || '', year: (x.releaseDate || '').slice(0, 4), cover: itCover(x.artworkUrl100), backdrop: '', genres: x.primaryGenreName ? [x.primaryGenreName] : [] };
}
const foldLower = s => asciiFold(String(s || '')).toLowerCase();
// Discogs master title is "Artist - Album"; score by how well the query matches
// the artist, tie-broken on popularity, so "Quimby" beats "Mr Quimby's Beard".
function discogsScore(x, fq, toks) {
  const t = foldLower(x.title);
  const artist = t.split(' - ')[0] || '';
  let s = 0;
  if (artist === fq) s += 100;
  else if (artist.startsWith(fq)) s += 50;
  for (const tok of toks) { if (artist.includes(tok)) s += 5; else if (t.includes(tok)) s += 1; }
  return s + Math.min(((x.community && x.community.have) || 0) / 500, 10);
}
async function discogsQuery(url) {
  let r = await fetchT(url, 7000, { headers: { 'User-Agent': UA } });
  if (r.status === 429) { await new Promise(res => setTimeout(res, 1100)); r = await fetchT(url, 7000, { headers: { 'User-Agent': UA } }); }
  if (!r.ok) throw new Error('discogs ' + r.status);
  return r.json();
}
async function discogsSearch(env, q) {
  if (!env.DISCOGS_TOKEN) throw new Error('discogs not configured');
  // Discogs search is romanized + fuzzy: accents return nothing, and results[0]
  // is often the wrong artist. Fold accents, then re-rank by artist match.
  const folded = asciiFold(q).trim() || String(q);
  const d = await discogsQuery(`https://api.discogs.com/database/search?q=${encodeURIComponent(folded)}&type=master&per_page=15&token=${env.DISCOGS_TOKEN}`);
  const fq = folded.toLowerCase();
  const toks = fq.split(/\s+/).filter(Boolean);
  return (d.results || [])
    .map(x => ({ x, s: discogsScore(x, fq, toks) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 8)
    .map(({ x }) => {
      const t = String(x.title || ''); const i = t.indexOf(' - ');
      return {
        id: 'discogs:' + x.id, type: 'music', title: i > 0 ? t.slice(i + 3) : t, creator: i > 0 ? t.slice(0, i) : '',
        year: x.year ? String(x.year) : '', cover: x.cover_image || x.thumb || '', backdrop: '',
      };
    }).filter(a => a.title);
}
async function discogsDetails(env, id) {
  if (!env.DISCOGS_TOKEN) return {};
  const r = await fetchT(`https://api.discogs.com/masters/${encodeURIComponent(id)}?token=${env.DISCOGS_TOKEN}`, 7000, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error('discogs ' + r.status);
  const d = await r.json();
  const img = (d.images || []).find(x => x.type === 'primary') || (d.images || [])[0];
  return {
    sid: 'discogs:' + id,
    creator: (d.artists || []).map(a => a.name).filter(Boolean).join(', '), year: d.year ? String(d.year) : '',
    cover: (img && img.uri) || '', backdrop: '', genres: [...(d.genres || []), ...(d.styles || [])].slice(0, 4),
  };
}
// Deezer: keyless, more generous limits than iTunes (which 429s from Cloudflare's
// shared egress IP). Album covers are square, up to 1000px.
async function deezerSearch(q) {
  const r = await fetchT(`https://api.deezer.com/search/album?q=${encodeURIComponent(q)}&limit=8`, 7000);
  if (!r.ok) throw new Error('deezer ' + r.status);
  const d = await r.json();
  if (d.error) throw new Error('deezer ' + (d.error.message || 'error'));
  return (d.data || []).map(x => ({
    id: 'deezer:' + x.id, type: 'music', title: x.title || '', creator: (x.artist || {}).name || '',
    year: '', cover: x.cover_xl || x.cover_big || x.cover_medium || '', backdrop: '',
  })).filter(a => a.title);
}
async function deezerDetails(id) {
  const r = await fetchT(`https://api.deezer.com/album/${encodeURIComponent(id)}`, 7000);
  if (!r.ok) throw new Error('deezer ' + r.status);
  const d = await r.json();
  return {
    sid: 'deezer:' + id,
    creator: (d.artist || {}).name || '', year: (d.release_date || '').slice(0, 4),
    cover: d.cover_xl || d.cover_big || '', backdrop: '', genres: (((d.genres || {}).data) || []).map(g => g.name).slice(0, 4),
  };
}
// Deezer is the reliable primary (keyless, survives Cloudflare's shared IP, and
// covers Hungarian well by artist). Discogs — deeper, but rate-limited per-IP so
// it 429s from the shared Worker IP under load — is a gap-filler only, which also
// keeps its call volume low enough to actually succeed when Deezer misses. iTunes
// last (429s from the shared IP too).
async function musicSearch(env, q) {
  try { const res = await deezerSearch(q); if (res.length) return res; } catch (e) { /* next */ }
  try { const res = await discogsSearch(env, q); if (res.length) return res; } catch (e) { /* next */ }
  return itunesSearch(q);
}
async function musicDetails(env, id) {
  const s = String(id);
  try {
    if (s.startsWith('discogs:')) return await discogsDetails(env, s.slice(8));
    if (s.startsWith('deezer:')) return await deezerDetails(s.slice(7));
    if (s.startsWith('itunes:')) return await itunesDetails(s.slice(7));
  } catch (e) { /* keep whatever search gave us */ }
  return {};
}

// ---- Recommendations: each source's own "people who liked X also liked" data ----
// The app combines these per seed title and does the ranking itself (see js/recommend.js).
const TMDB_GENRES = { 28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama',
  10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance', 878: 'Science Fiction',
  10770: 'TV Movie', 53: 'Thriller', 10752: 'War', 37: 'Western', 10759: 'Action & Adventure', 10762: 'Kids', 10763: 'News',
  10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10766: 'Soap', 10767: 'Talk', 10768: 'War & Politics' };
async function tmdbRecommend(env, kind, id) {
  const get = async path => {
    const r = await fetchT(`https://api.themoviedb.org/3/${kind}/${encodeURIComponent(id)}/${path}?api_key=${env.TMDB_KEY}`);
    return r.ok ? ((await r.json()).results || []) : [];
  };
  let rows = await get('recommendations');
  if (rows.length < 6) rows = rows.concat(await get('similar'));
  const seen = new Set();
  return rows.filter(x => x.poster_path && !seen.has(x.id) && seen.add(x.id)).slice(0, 20).map(x => ({
    id: String(x.id), type: kind === 'tv' ? 'series' : 'movie', title: x.title || x.name || '',
    year: ((x.release_date || x.first_air_date) || '').slice(0, 4),
    cover: `https://image.tmdb.org/t/p/w342${x.poster_path}`,
    backdrop: x.backdrop_path ? `https://image.tmdb.org/t/p/w1280${x.backdrop_path}` : '',
    genres: (x.genre_ids || []).map(g => TMDB_GENRES[g]).filter(Boolean), score: x.vote_average || 0, votes: x.vote_count || 0,
  }));
}
async function igdbRecommend(env, id) {
  const f = 'name,first_release_date,category,cover.image_id,artworks.image_id,screenshots.image_id,genres.name,total_rating,total_rating_count';
  const body = `fields ${f.split(',').map(x => 'similar_games.' + x).join(',')}; where id = ${parseInt(id, 10) || 0}; limit 1;`;
  const x = (await igdbQuery(env, body))[0] || {};
  return (x.similar_games || []).filter(g => g.cover && !IGDB_SKIP.has(g.category)).map(g => ({
    ...igdbMap(g), genres: (g.genres || []).map(z => z.name), score: (g.total_rating || 0) / 10, votes: g.total_rating_count || 0,
  }));
}
async function bookRecommend(env, id) {
  if (!env.GOOGLE_BOOKS_KEY) return [];
  const vid = String(id).slice(7);
  const v = ((await (await fetchT(`https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(vid)}?key=${env.GOOGLE_BOOKS_KEY}`, 6000)).json()).volumeInfo) || {};
  // Categories look like "Fiction / Science Fiction / Hard Science Fiction". The top level ("Fiction") is too broad to mean
  // anything, so search the most specific level, plus the level above it when that one isn't the generic root.
  const path = (v.categories || []).map(c => c.split('/').map(s => s.trim()).filter(Boolean)).sort((a, b) => b.length - a.length)[0] || [];
  const subjects = path.length > 1 ? [...new Set(path.slice(1).slice(-2))] : [];
  const author = (v.authors || [])[0];
  const qs = [author && `inauthor:"${author}"`, ...subjects.map(s => `subject:"${s}"`)].filter(Boolean);
  const lang = /^[a-z]{2}$/.test(v.language || '') ? `&langRestrict=${v.language}` : '';
  const pages = await Promise.all(qs.map(q => fetchT(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=20&printType=books&orderBy=relevance${lang}&key=${env.GOOGLE_BOOKS_KEY}`, 6000)
    .then(r => (r.ok ? r.json() : {})).catch(() => ({}))));
  // Same book in another edition ("X (Deluxe Edition)", "X: A Novel") would otherwise crowd out real suggestions.
  const base = t => normGame(String(t || '').replace(/\s*[([].*$/, '').replace(/:.*$/, ''));
  const seed = base(v.title), ids = new Set([vid]), titles = new Set([seed]), out = [];
  pages.flatMap(d => d.items || []).forEach(x => {
    const i = x.volumeInfo || {}, nt = base(i.title);
    if (ids.has(x.id) || titles.has(nt) || (seed && nt.includes(seed)) || !gbCover(i)) return;
    if (v.language && i.language && i.language !== v.language) return;   // langRestrict alone is not reliable
    ids.add(x.id); titles.add(nt);
    out.push({ id: 'gbooks:' + x.id, type: 'book', title: i.title || '', creator: (i.authors || [])[0] || '', year: gbYear(i), cover: gbCover(i), backdrop: '',
      genres: (i.categories || []).slice(0, 3), score: (i.averageRating || 0) * 2, votes: i.ratingsCount || 0, pages: i.pageCount || 0 });
  });
  return out.slice(0, 16);
}
async function musicRecommend(id) {
  const al = await (await fetchT(`https://api.deezer.com/album/${encodeURIComponent(String(id).slice(7))}`, 6000)).json();
  const aid = al && al.artist && al.artist.id;
  if (!aid) return [];
  const rel = await (await fetchT(`https://api.deezer.com/artist/${aid}/related?limit=10`, 6000)).json();
  const picks = await Promise.all((rel.data || []).slice(0, 10).map(a => fetchT(`https://api.deezer.com/artist/${a.id}/albums?limit=8`, 6000)
    .then(r => r.json()).then(d => {
      const list = (d.data || []).filter(x => x.record_type === 'album');
      const p = list.sort((x, y) => (y.fans || 0) - (x.fans || 0))[0];
      return p ? { id: 'deezer:' + p.id, type: 'music', title: p.title || '', creator: a.name || '', year: (p.release_date || '').slice(0, 4),
        cover: p.cover_xl || p.cover_big || '', backdrop: '', genres: [], score: 0, votes: a.nb_fan || 0 } : null;
    }).catch(() => null)));
  return picks.filter(Boolean);
}

// ---- Steam library import (needs STEAM_KEY) ----
async function steamLibrary(env, user) {
  if (!env.STEAM_KEY) throw new Error('steam not configured');
  let id = String(user || '').trim();
  const m = id.match(/steamcommunity\.com\/(?:id|profiles)\/([^/?#]+)/i);
  if (m) id = m[1];
  if (!/^\d{17}$/.test(id)) {
    const r = await fetchT(`https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key=${env.STEAM_KEY}&vanityurl=${encodeURIComponent(id)}`, 8000);
    const d = r.ok ? await r.json() : {};
    if (!d.response || d.response.success !== 1) throw new Error('Steam profile not found');
    id = d.response.steamid;
  }
  const r = await fetchT(`https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${env.STEAM_KEY}&steamid=${id}&include_appinfo=1&include_played_free_games=1&format=json`, 10000);
  if (!r.ok) throw new Error('steam ' + r.status);
  const games = ((await r.json()).response || {}).games;
  if (!games) throw new Error('Steam library is private or empty (Steam privacy: Game details = Public)');
  const h = mins => Math.round((mins || 0) / 6) / 10;
  return {
    steamid: id,
    games: games.map(g => ({
      appid: g.appid, title: g.name || '', hours: h(g.playtime_forever), recent: h(g.playtime_2weeks),
      last: g.rtime_last_played ? new Date(g.rtime_last_played * 1000).toISOString().slice(0, 10) : '',
      cover: steamCover(g.appid), backdrop: steamHeader(g.appid),
    })).sort((a, b) => b.hours - a.hours),
  };
}

// ---- Image proxy (CORS-enabled) so the app can draw covers onto a canvas
// for the shareable Wrapped image. Only known cover hosts, images only. ----
const IMG_HOSTS = [/(^|\.)tmdb\.org$/, /(^|\.)igdb\.com$/, /(^|\.)google\.com$/, /(^|\.)googleusercontent\.com$/,
  /(^|\.)openlibrary\.org$/, /(^|\.)archive\.org$/, /(^|\.)dzcdn\.net$/, /(^|\.)discogs\.com$/, /(^|\.)mzstatic\.com$/,
  /(^|\.)steamstatic\.com$/, /(^|\.)tvmaze\.com$/];
async function imgProxy(raw) {
  let u; try { u = new URL(raw); } catch (e) { return null; }
  const allowed = x => x.protocol === 'https:' && IMG_HOSTS.some(re => re.test(x.hostname));
  if (!allowed(u)) return null;
  const r = await fetchT(u.toString(), 8000);
  // Redirects are followed, so check where we ended up too: an allowed host must not bounce the proxy elsewhere.
  if (!allowed(new URL(r.url || u.toString()))) return null;
  const ct = r.headers.get('Content-Type') || '';
  if (!r.ok || !/^image\/(jpeg|png|webp|gif|avif)/.test(ct)) return null;   // no SVG: it can carry script
  return new Response(r.body, { headers: { 'Content-Type': ct, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=604800',
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
}

let _anon = 0; // anonymous calls seen by this isolate (visible in logs before enforcing)

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = corsHeaders(req);
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: cors });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405);

    if (url.pathname !== '/') {
      const user = await verifyUser(req, env);
      // One word per request for `wrangler tail`: proves real tokens verify before ENFORCE_AUTH is switched on. No identity logged.
      console.log(`auth=${user ? 'ok' : req.headers.get('Authorization') ? 'bad' : 'none'} ${url.pathname}`);
      if (!user) {
        if (env.ENFORCE_AUTH === 'true') return json({ error: 'sign in required' }, 401);
        _anon++;
      }
    }

    if (url.pathname === '/providers') {
      const type = url.searchParams.get('type');
      const id = (url.searchParams.get('id') || '').trim();
      const country = /^[A-Z]{2}$/.test(url.searchParams.get('country') || '') ? url.searchParams.get('country') : 'HU';
      if (!/^\d+$/.test(id) || (type !== 'movie' && type !== 'series')) return json({ error: 'bad request' }, 400);
      try { return json(await tmdbProviders(env, type === 'series' ? 'tv' : 'movie', id, country)); }
      catch (e) { return json({ error: String((e && e.message) || e) }, 502); }
    }

    if (url.pathname === '/recommend') {
      const type = url.searchParams.get('type'), id = (url.searchParams.get('id') || '').trim();
      try {
        let results = [];
        if ((type === 'movie' || type === 'series') && /^\d+$/.test(id)) results = await tmdbRecommend(env, type === 'series' ? 'tv' : 'movie', id);
        else if (type === 'game' && id.startsWith('igdb:')) results = await igdbRecommend(env, id.slice(5));
        else if (type === 'book' && id.startsWith('gbooks:')) results = await bookRecommend(env, id);
        else if (type === 'music' && id.startsWith('deezer:')) results = await musicRecommend(id);
        else return json({ error: 'bad request' }, 400);
        return json({ results });
      } catch (e) { return json({ error: String((e && e.message) || e) }, 502); }
    }

    if (url.pathname === '/series') {
      const type = url.searchParams.get('type'), id = (url.searchParams.get('id') || '').trim();
      try {
        if (type === 'game' && /^igdb:\d+$/.test(id)) return json(await igdbSeries(env, id.slice(5)));
        if (type === 'movie' && /^\d+$/.test(id)) return json(await tmdbSeries(env, id));
        return json(NO_SERIES);
      } catch (e) { return json({ error: String((e && e.message) || e) }, 502); }
    }

    if (url.pathname === '/steam') {
      try { return json(await steamLibrary(env, url.searchParams.get('user'))); }
      catch (e) { return json({ error: String((e && e.message) || e) }, 502); }
    }

    if (url.pathname === '/img') {
      try { const res = await imgProxy(url.searchParams.get('u') || ''); if (res) return res; } catch (e) { /* below */ }
      return json({ error: 'image not allowed or unavailable' }, 404);
    }

    // Normalized metadata search — keeps TMDB/RAWG keys server-side.
    if (url.pathname === '/search') {
      const type = (url.searchParams.get('type') || '').trim();
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return json({ results: [] });
      try {
        let results;
        if (type === 'game') results = await gameSearch(env, q);
        else if (type === 'movie') results = await tmdbSearch(env, 'movie', q);
        else if (type === 'series') results = await tmdbSearch(env, 'tv', q);
        else if (type === 'book') results = await bookSearch(env, q);
        else if (type === 'music') results = await musicSearch(env, q);
        else return json({ error: 'unknown type' }, 400);
        return json({ results });
      } catch (e) {
        return json({ error: String((e && e.message) || e) }, 502);
      }
    }

    // Enriched details for one picked result (director / creator / developer, backdrop).
    if (url.pathname === '/details') {
      const type = (url.searchParams.get('type') || '').trim();
      const id = (url.searchParams.get('id') || '').trim();
      if (!id) return json({});
      try {
        let det;
        if (type === 'game') det = await gameDetails(env, id);
        else if (type === 'movie') det = await tmdbDetails(env, 'movie', id);
        else if (type === 'series') det = await tmdbDetails(env, 'tv', id);
        else if (type === 'book') det = await bookDetails(env, id);
        else if (type === 'music') det = await musicDetails(env, id);
        else return json({ error: 'unknown type' }, 400);
        return json(det);
      } catch (e) {
        return json({ error: String((e && e.message) || e) }, 502);
      }
    }

    return new Response(JSON.stringify({ ok: true, service: 'roger-worker' }), { headers: cors });
  },
};
