'use strict';
/* Shelf · recommendations ("You might like").

   How a suggestion is chosen:
   1. Taste profile: every finished, in-progress or dropped title gets a weight.
      - Ratings count relative to YOUR average: your typical title weighs 1, each star above adds 1, each star below takes 1.
      - Unrated finished/in-progress titles count as mild positives; dropped titles count against.
      - Recent titles count more (half-life one year, floor 0.3); every rewatch adds 25% (up to three).
      The same weights, summed per genre, give a genre affinity in [-1, 1].
   2. Seeds: the strongest positive titles that are linked to a source (max 14, max 5 per type when showing all types).
      For each seed the Worker returns the source's own "people who liked this also liked" list
      (TMDB recommendations, IGDB similar games, Google Books by author and subject, Deezer related artists).
      Those lists are cached on this device for 14 days, so after the first run suggestions cost no network at all.
   3. Score: Σ over seeds that suggested it of (seed weight × position decay), plus genre affinity, plus a small
      community-rating term damped by vote count. Titles that several of your favourites point to rise to the top.
      Anything already on your shelf, or that you hid, is excluded.
   4. Diversity: when showing every type, each further pick of the same type is discounted slightly, so one prolific
      source can't fill the whole row.
   5. Explanation: each pick names the titles of yours that led to it. */

const REC = { ttlDays: 14, maxSeeds: 14, perType: 5, cacheKey: 'shelf_rec_cache', cacheMax: 120, hideMax: 500 };
const REC_SOURCE = { movie: /^\d+$/, series: /^\d+$/, game: /^igdb:\d+$/, book: /^gbooks:/, music: /^deezer:\d+$/ };
const _rec = new Map();          // scope ('all' | type) → { sig, list, seeds, loading }
const D = { type: 'all' };       // discover page filter

const recSeedId = w => (REC_SOURCE[w.type] && REC_SOURCE[w.type].test(w.sid || '') ? w.sid : '');
const recKey = r => `${r.type}:${r.id}`;

/* ---------- 1. taste profile ---------- */
function tasteProfile() {
  const works = allWorks(), rated = works.filter(w => w.rating > 0);
  const mean = rated.length >= 5 ? rated.reduce((a, w) => a + w.rating, 0) / rated.length : 3.5;
  const again = {};
  allLogs().forEach(l => { if (l.kind === 'again') again[l.workId] = (again[l.workId] || 0) + 1; });
  const weight = new Map(), genre = {};
  works.forEach(w => {
    let base;
    if (w.status === 'dropped') base = -1;
    else if (w.rating) base = w.rating - mean + 1;
    else if (w.status === 'active') base = 0.8;
    else if (w.status === 'done') base = 0.7;
    else return;                                   // the wishlist says nothing about taste yet
    const recency = Math.max(0.3, Math.pow(0.5, ageDays(w.finished || w.progAt || w.updatedAt || w.createdAt) / 365));
    const v = clamp(base, -2, 3) * recency * (1 + Math.min(again[w.id] || 0, 3) * 0.25);
    weight.set(w.id, v);
    (w.genres || []).forEach(g => { genre[g] = (genre[g] || 0) + v; });
  });
  const gmax = Math.max(1e-9, ...Object.values(genre).map(Math.abs));
  Object.keys(genre).forEach(g => { genre[g] /= gmax; });
  return { weight, genre, mean };
}

/* ---------- 2. seeds and their source lists ---------- */
function pickSeeds(scope, prof) {
  const cand = allWorks().filter(w => (scope === 'all' || w.type === scope) && recSeedId(w) && (prof.weight.get(w.id) || 0) > 0)
    .sort((a, b) => prof.weight.get(b.id) - prof.weight.get(a.id));
  const per = {}, out = [];
  for (const w of cand) {
    if (out.length >= REC.maxSeeds) break;
    per[w.type] = (per[w.type] || 0) + 1;
    if (scope === 'all' && per[w.type] > REC.perType) continue;
    out.push(w);
  }
  return out;
}
function recCacheLoad() { return S.mode === 'demo' ? S.demoRecCache || {} : jparse(localStorage.getItem(REC.cacheKey), {}); }
function recCacheSave(c) {
  if (S.mode === 'demo') return;
  const keep = Object.entries(c).filter(([, v]) => v && ageDays(v.at) < REC.ttlDays)
    .sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, REC.cacheMax);
  try { localStorage.setItem(REC.cacheKey, JSON.stringify(Object.fromEntries(keep))); } catch (e) { /* storage full: cache is optional */ }
}
async function seedList(seed, cache) {
  const k = `${seed.type}:${seed.sid}`, hit = cache[k];
  if (hit && ageDays(hit.at) < REC.ttlDays) return hit.results;
  const d = await api('/recommend', { type: seed.type, id: seed.sid }, 15000);
  cache[k] = { at: nowIso(), results: d.results || [] };
  return cache[k].results;
}

/* ---------- 3–5. score, diversify, explain ---------- */
function scoreRecs(scope, seeds, lists, prof) {
  const hidden = new Set(S.cfg.recHide || []);
  const top = Math.max(...seeds.map(s => prof.weight.get(s.id)));
  const pool = new Map();
  seeds.forEach((s, si) => {
    const sw = prof.weight.get(s.id) / top;
    (lists[si] || []).forEach((r, pos) => {
      if (!r || !r.id || !TYPES[r.type]) return;
      const key = recKey(r);
      if (hidden.has(key)) return;
      let c = pool.get(key);
      if (!c) {
        c = { key, id: String(r.id), type: r.type, title: r.title || '', creator: r.creator || '', year: r.year || '', cover: r.cover || '',
          backdrop: r.backdrop || '', genres: r.genres || [], pages: r.pages || 0, community: r.score || 0, votes: r.votes || 0, score: 0, because: [] };
        pool.set(key, c);
      }
      const add = sw / (1 + pos * 0.12);
      c.score += add;
      c.because.push({ title: s.title, add });
    });
  });
  /* Anything already on the shelf is never suggested, whatever its status (findExisting: source id, or the
     same work under another spelling: "GTA 6", "The Witcher 3", editions…). */
  const ranked = [];
  pool.forEach(c => {
    if (findExisting({ type: c.type, title: c.title, year: c.year, sid: c.id })) return;
    const gs = c.genres.filter(g => g in prof.genre);
    const affinity = gs.length ? gs.reduce((a, g) => a + prof.genre[g], 0) / gs.length : 0;
    const quality = (c.community / 10) * Math.min(1, Math.log10(c.votes + 1) / 3);
    c.score += 0.4 * affinity + 0.25 * quality;
    const why = c.because.sort((a, b) => b.add - a.add).map(b => b.title).filter((t, i, a) => a.indexOf(t) === i);
    c.why = `Because you liked ${why.slice(0, 2).join(' and ')}${why.length > 2 ? ` and ${why.length - 2} more` : ''}`;
    ranked.push(c);
  });
  ranked.sort((a, b) => b.score - a.score);
  if (scope !== 'all') return ranked.slice(0, 60);
  const out = [], n = {}, rest = ranked.slice(0, 200);
  while (out.length < 60 && rest.length) {
    let bi = 0, bv = -Infinity;
    rest.forEach((c, i) => { const v = c.score * Math.pow(0.9, n[c.type] || 0); if (v > bv) { bv = v; bi = i; } });
    const [c] = rest.splice(bi, 1);
    n[c.type] = (n[c.type] || 0) + 1;
    out.push(c);
  }
  return out;
}

/* ---------- state: compute lazily, re-run only when the inputs change ---------- */
function recState(scope) {
  const prof = tasteProfile(), seeds = pickSeeds(scope, prof);
  const sig = [S.works.size, (S.cfg.recHide || []).length, ...seeds.map(s => `${s.sid}:${prof.weight.get(s.id).toFixed(2)}`)].join('|');
  let st = _rec.get(scope);
  if (!st) { st = { sig: '', list: null, seeds: [], loading: false }; _rec.set(scope, st); }
  st.seeds = seeds;
  if (st.sig !== sig && !st.loading && seeds.length) computeRecs(scope, st, sig, seeds, prof);
  return st;
}
async function computeRecs(scope, st, sig, seeds, prof) {
  st.loading = true;
  const cache = recCacheLoad();
  const lists = new Array(seeds.length).fill(null);
  let next = 0, ok = 0;
  const worker = async () => {
    while (next < seeds.length) {
      const i = next++;
      try { lists[i] = await seedList(seeds[i], cache); ok++; } catch (e) { lists[i] = []; }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  recCacheSave(cache);
  st.loading = false;
  st.sig = ok ? sig : '';            // nothing reachable (offline): try again on the next render
  st.list = scoreRecs(scope, seeds, lists, prof);
  recRefresh();
}
function recRefresh() {
  const r = parseRoute(), el = $('rec-sec');
  if (r.name === 'discover') render();
  else if (el) { el.outerHTML = recSection(el.dataset.scope); requestAnimationFrame(railSync); }
}
function recFind(key) {
  for (const st of _rec.values()) { const c = (st.list || []).find(x => x.key === key); if (c) return c; }
  return null;
}
function recDrop(key) { _rec.forEach(st => { if (st.list) st.list = st.list.filter(x => x.key !== key); }); recRefresh(); }

/* ---------- actions ---------- */
function openRec(key) {
  const c = recFind(key); if (!c) return;
  openQuickLog(null, detailedDraft(c), 'watchlist');
}
async function recAdd(key) {
  const c = recFind(key); if (!c) return;
  recDrop(key);
  const w = await workFromDraft(detailedDraft(c));
  w.rank = nextRank(); w.updatedAt = nowIso();
  putMany([w], []);
  toast(`Added ${w.title} to your wishlist`, { label: 'Undo', fn: () => delWork(w.id) });
}
function recHide(key) {
  const c = recFind(key);
  S.cfg.recHide = [...(S.cfg.recHide || []).filter(k => k !== key), key].slice(-REC.hideMax);
  saveCfg();
  recDrop(key);
  toast(`Won't suggest ${c ? c.title : 'that'} again`, { label: 'Undo', fn: () => {
    S.cfg.recHide = (S.cfg.recHide || []).filter(k => k !== key); saveCfg(); _rec.forEach(st => { st.sig = ''; }); recRefresh();
  } });
}
function recReload(scope) {
  const cache = recCacheLoad();
  (_rec.get(scope) || { seeds: [] }).seeds.forEach(s => delete cache[`${s.type}:${s.sid}`]);
  recCacheSave(cache);
  _rec.delete(scope);
  render();
}
function setDiscType(t) { D.type = t; render(); }
function toggleRecs(on) { S.cfg.recOff = !on; saveCfg(); toast(on ? 'Suggestions are back on Home' : 'Suggestions hidden from Home'); }

/* ---------- views ---------- */
function recCard(c, i) {
  const k = jsq(c.key);
  return `<div class="tile" style="--i:${(i || 0) % 24};--tc:${TYPE_COLORS[c.type]}">
    <div class="${posterCls(c)}" role="button" tabindex="0" aria-label="${esc(c.title)}: log or add"
      onclick="openRec('${k}')" onkeydown="if(event.key==='Enter'){event.preventDefault();openRec('${k}')}">${posterArt(c)}
      <div class="racts"><button class="add" aria-label="Add ${esc(c.title)} to your wishlist" title="Add to wishlist" onclick="event.stopPropagation();recAdd('${k}')">${icon('plus')}</button><button class="no" aria-label="Not interested in ${esc(c.title)}" title="Not interested" onclick="event.stopPropagation();recHide('${k}')">${icon('x')}</button></div></div>
    <div class="cap" onclick="openRec('${k}')"><div class="ct" title="${esc(c.title)}">${esc(c.title)}</div>
      <div class="cm">${icon(TYPE_ICON[c.type])}${esc([c.creator, c.year].filter(Boolean).join(' · '))}</div>
      ${c.why ? `<div class="why">${esc(c.why)}</div>` : ''}</div></div>`;
}
const recSkeleton = n => Array.from({ length: n }, (_, i) => `<div class="tile" style="--i:${i}"><div class="poster ldg skelp"></div><div class="cap"><div class="ct">&nbsp;</div></div></div>`).join('');

/* The "For you" row on Home. */
function recSection(scope) {
  if (S.cfg.recOff) return '';
  const st = recState(scope);
  if (!st.seeds.length) return '';
  const head = secHead('For you', null, 'Picked from what your favourites have in common. + adds to your wishlist, × hides it.',
    `<button class="linkbtn" onclick="D.type='${scope}';go('#/foryou')">See all${icon('next')}</button>`);
  if (st.list && !st.list.length) return '';
  return `<section class="sec" id="rec-sec" data-scope="${esc(scope)}">${head}${railOf(st.list ? st.list.slice(0, 16).map(recCard).join('') : recSkeleton(8))}</section>`;
}

function viewDiscover() {
  const st = recState(D.type);
  const seeds = st.seeds.slice(0, 8).map(s => `<button class="pill list" onclick="openWork('${jsq(s.id)}')">${esc(s.title)}</button>`).join('');
  let body;
  if (!st.seeds.length) {
    body = emptyBox('foryou', 'Nothing to go on yet', `Rate a few ${D.type === 'all' ? 'titles' : TYPE_PL[D.type].toLowerCase()} you've finished (and make sure they're linked to their database entry: Settings → Fill in missing details), and suggestions will appear here.`);
  } else if (!st.list) body = `<div class="tiles">${recSkeleton(14)}</div>`;
  else if (!st.list.length) body = `<div class="empty-note">Nothing new to suggest right now. You've seen (or hidden) everything your favourites point to.</div>`;
  else body = `<div class="tiles">${st.list.map(recCard).join('')}</div>`;
  return `<div class="phead"><div><h1>For you</h1><p class="lede">Picked from what your highest-rated recent titles have in common, weighted by how much more you liked them than your average. Tap a cover to log it; + adds it to your wishlist; × hides it for good.</p></div>
      ${st.seeds.length ? `<div class="acts"><button class="btn ghost sm" onclick="recReload('${D.type}')">${icon('refresh')}Refresh</button></div>` : ''}</div>
    ${seeds ? `<div class="genres" style="align-items:center;margin-top:14px"><span class="muted" style="font-size:13px;margin-right:4px">Based on</span>${seeds}</div>` : ''}
    <div class="toolbar">${chipRow([['all', 'All'], ...Object.keys(TYPES).map(t => [t, TYPE_PL[t], null, TYPE_ICON[t]])], D.type, 'setDiscType')}</div>
    <section class="sec" style="margin-top:20px">${body}</section>`;
}
