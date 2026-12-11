/* Builds demo/library.json: the sample library behind ?demo (and the README screenshots).

   Runs the app's own modules (core, data, recommend, actions) in Node, so every title goes through the same
   search → details → enrichment path as the real app and the file always matches the current schema.
   Needs the metadata Worker to answer unauthenticated requests, i.e. run it before ENFORCE_AUTH is on,
   or locally with `npx wrangler dev` and WORKER_URL pointed at it.

   Usage (project root):  node scripts/build-demo.js
   Dates are relative to the day you build, so the demo's "this year" stats always look current. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const store = {};
const ctx = vm.createContext({
  console, fetch, URLSearchParams, AbortController, setTimeout, clearTimeout, crypto, TextEncoder, TextDecoder,
  location: { search: '', hostname: 'localhost' },
  localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  document: { getElementById: () => null },
  requestAnimationFrame: () => 0,
});
for (const f of ['core', 'data', 'recommend', 'actions']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
vm.runInContext('S.mode = "demo"; S.cfg = {}; var scheduleRender = () => {};', ctx);
const app = name => vm.runInContext(name, ctx);

const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return app('isoDay')(d); };

/* [type, search, year, status, {logs: [[daysAgo, kind, rating, note]], prog, lists, platform, started, id}]
   `id` pins a source id when search results are ambiguous (Google Books returns editions without covers). */
const LIBRARY = [
  ['movie', 'Arrival', '2016', 'done', { lists: ['comfort rewatches'], logs: [[400, 'done', 4.5, ''], [38, 'again', 5, 'Better the second time. Knowing the ending turns every scene with her daughter into something else.']] }],
  ['movie', 'Dune: Part Two', '2024', 'done', { logs: [[290, 'done', 4.5, 'Huge, loud, gorgeous. The arena scene in black and white is the one I keep thinking about.']] }],
  ['movie', 'Past Lives', '2023', 'done', { lists: ['date night'], logs: [[120, 'done', 5, 'Quietest film of the year and it wrecked me. That last walk to the taxi.']] }],
  ['movie', 'Anatomy of a Fall', '2023', 'done', { logs: [[205, 'done', 4, 'The courtroom scenes are better than most thrillers.']] }],
  ['movie', 'The Holdovers', '2023', 'done', { lists: ['comfort rewatches'], logs: [[340, 'done', 4, 'Warm without being sappy. Paul Giamatti is perfect.']] }],
  ['movie', 'Perfect Days', '2023', 'done', { logs: [[64, 'done', 4.5, 'A film about routines that made me want to keep a better one.']] }],
  ['movie', 'Oppenheimer', '2023', 'done', { logs: [[230, 'done', 3.5, 'Impressive, exhausting. The last hour drags.']] }],
  ['movie', 'Aftersun', '2022', 'done', { logs: [[160, 'done', 4.5, '']] }],
  ['movie', 'The Zone of Interest', '2023', 'watchlist', {}],
  ['movie', 'Conclave', '2024', 'watchlist', { lists: ['date night'] }],
  ['series', 'Severance', '2022', 'active', { prog: { s: 2, e: 3 }, started: 75, logs: [[75, 'started', 0, ''], [52, 'season', 0, 'Season one ends on the best cliffhanger in years.']] }],
  ['series', 'The Bear', '2022', 'done', { logs: [[180, 'done', 4, '"Fishes" is an hour of television I never want to sit through again, and I mean that as praise.']] }],
  ['series', 'Shōgun', '2024', 'done', { logs: [[250, 'done', 5, 'Patient, brutal, beautiful. Anna Sawai owns every scene.']] }],
  ['series', 'Slow Horses', '2022', 'active', { prog: { s: 1, e: 5 }, started: 12, logs: [[12, 'started', 0, '']] }],
  ['series', 'Andor', '2022', 'done', { logs: [[310, 'done', 4.5, 'The prison arc. Enough said.']] }],
  ['series', 'The Last of Us', '2023', 'watchlist', {}],
  ['game', 'Hades', '2020', 'done', { platform: 'Switch', logs: [[365, 'done', 4.5, 'Forty runs to the first clear. Worth every death.']] }],
  ['game', "Baldur's Gate 3", '2023', 'active', { platform: 'PC', prog: { hours: 64 }, started: 90, logs: [[90, 'started', 0, '']] }],
  ['game', 'Outer Wilds', '2019', 'done', { platform: 'PC', logs: [[140, 'done', 5, 'The best game I will never be able to play for the first time again.']] }],
  ['game', 'Balatro', '2024', 'active', { platform: 'Switch', prog: { hours: 22 }, started: 30, logs: [[30, 'started', 0, '']] }],
  ['game', 'Astro Bot', '2024', 'done', { platform: 'PS5', logs: [[48, 'done', 4, 'Pure joy, start to finish.']] }],
  ['game', 'Disco Elysium', '2019', 'watchlist', { platform: 'PC' }],
  ['book', 'Project Hail Mary', '2021', 'done', { id: 'gbooks:-Ff2DwAAQBAJ', logs: [[220, 'done', 5, 'Rocky. That is the review.']] }],
  ['book', 'Tomorrow, and Tomorrow, and Tomorrow', '2022', 'done', { logs: [[100, 'done', 4, '']] }],
  ['book', 'Klara and the Sun', '2021', 'active', { prog: { pages: 140 }, started: 9, logs: [[9, 'started', 0, '']] }],
  ['book', 'Piranesi', '2020', 'done', { logs: [[175, 'done', 4.5, 'Strange and calm and kind. Read it in two sittings.']] }],
  ['book', 'Az ajtó', '', 'done', { logs: [[270, 'done', 4, 'Szabó Magda, finally. Emerenc will stay with me.']] }],
  ['book', 'The Three-Body Problem', '2008', 'watchlist', {}],
  ['music', 'Quimby Kilégzés', '2003', 'done', { logs: [[330, 'done', 5, 'Égigérő fű, still.']] }],
  ['music', 'Frank Ocean Blond', '2016', 'done', { lists: ['comfort rewatches'], logs: [[260, 'done', 4.5, ''], [20, 'again', 5, 'Late-night walk album.']] }],
  ['music', 'Radiohead In Rainbows', '2007', 'done', { logs: [[150, 'done', 5, '']] }],
  ['music', 'Kendrick Lamar GNX', '2024', 'done', { logs: [[70, 'done', 4, '']] }],
  ['music', 'Billie Eilish Hit Me Hard and Soft', '2024', 'watchlist', {}],
];

async function build() {
  const { searchVia, detailedDraft, workFromDraft, recompute, uid, nowIso, api, S } = {
    searchVia: app('searchVia'), detailedDraft: app('detailedDraft'), workFromDraft: app('workFromDraft'), recompute: app('recompute'),
    uid: app('uid'), nowIso: app('nowIso'), api: app('api'), S: app('S'),
  };
  let rank = 0;
  for (const [type, q, year, status, o] of LIBRARY) {
    const res = o.id ? [{ type, id: o.id, title: q, year }] : await searchVia(type, q);
    // Prefer the exact title (music queries are "Artist Album", so "ends with"), then the right year, then one with art.
    const nq = app('normTitle')(q);
    const score = r => (nq.endsWith(app('normTitle')(r.title)) ? 4 : 0) + (!year || String(r.year) === year ? 2 : 0) + (r.cover ? 1 : 0);
    const hit = res.map((r, i) => [r, score(r) - i * 0.01]).sort((a, b) => b[1] - a[1]).map(x => x[0])[0];
    if (!hit) { console.warn('  no result:', type, q); continue; }
    const w = await workFromDraft(detailedDraft(hit));
    const stamp = nowIso();
    w.status = status; w.lists = o.lists || []; w.platform = o.platform || ''; w.createdAt = stamp; w.updatedAt = stamp;
    if (status === 'watchlist') w.rank = (rank += 10);
    if (o.started) w.started = ago(o.started);
    if (o.prog) { w.prog = { ...o.prog }; w.progAt = stamp; }
    if (status === 'done' && type === 'series' && w.meta.lastEp) w.prog = { s: w.meta.lastEp.s, e: w.meta.lastEp.e };
    (o.logs || []).forEach(([n, kind, rating, note]) => {
      const l = { id: uid(), workId: w.id, date: ago(n), kind, rating, note, createdAt: stamp, updatedAt: stamp };
      if (kind === 'season') l.season = 1;
      S.logs.set(l.id, l);
    });
    S.works.set(w.id, w);
    recompute(w);
    if ((status === 'watchlist' || status === 'active') && (type === 'movie' || type === 'series') && /^\d+$/.test(w.sid)) {
      try { w.providers = { at: stamp, data: await api('/providers', { type, id: w.sid, country: 'HU' }) }; } catch (e) { /* optional */ }
    }
    console.log(`  ${type.padEnd(6)} ${w.title}${w.cover ? '' : '  (no cover)'}`);
  }

  // Suggestion source lists for every title that can seed them, so ?demo needs no network for "You might like".
  const recCache = {};
  const prof = app('tasteProfile')();
  for (const w of S.works.values()) {
    if (!app('recSeedId')(w) || !((prof.weight.get(w.id) || 0) > 0)) continue;
    try {
      const d = await api('/recommend', { type: w.type, id: w.sid }, 20000);
      recCache[`${w.type}:${w.sid}`] = { at: '2999-01-01T00:00:00.000Z', results: (d.results || []).slice(0, 16).map(({ backdrop, ...r }) => r) };
    } catch (e) { console.warn('  no suggestions for', w.title); }
  }

  // "In this series" for every game and film, so title pages show it without the network.
  const seriesCache = {};
  for (const w of S.works.values()) {
    const k = app('seriesKey')(w);
    if (!k) continue;
    try { const d = await api('/series', { type: w.type, id: w.sid }, 20000); seriesCache[k] = { name: d.name || '', items: (d.items || []).slice(0, 40) }; }
    catch (e) { console.warn('  no series for', w.title); }
  }

  const out = { app: 'shelf', version: 2, demo: true, builtAt: nowIso(), works: [...S.works.values()], logs: [...S.logs.values()], recCache, seriesCache };
  fs.mkdirSync(path.join(ROOT, 'demo'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'demo', 'library.json'), JSON.stringify(out));
  console.log(`demo/library.json: ${out.works.length} titles, ${out.logs.length} diary entries, ${Object.keys(recCache).length} suggestion lists`);
}
build().catch(e => { console.error(e); process.exit(1); });
