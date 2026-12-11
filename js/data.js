'use strict';
/* Shelf · data — schema, persistence (local or Firestore), migration from v1, backups, API client.

   Firestore layout (one document per record, so devices merge record by record):
     users/{uid}                      { v2: true, cfg2: {...settings}, entries: <v1 snapshot, read-only> }
     users/{uid}/works/{workId}       Work
     users/{uid}/logs/{logId}         Log (a dated diary entry about one work)
     users/{uid}/backups/{id}         { at, works, logs, parts }  + /parts/{n} { data: <json chunk> }

   Work: { id, type, title, creator, year, cover, backdrop, genres[], status, sid, rank, lists[],
           platform, platforms[], prog{s,e,pages,hours,text}, meta{seasons[],lastEp,nextEp,showStatus,runtime,pages,len},
           started, finished, rating, providers{at,data}, progAt, epAt, bfTried, createdAt, updatedAt }
   Log:  { id, workId, date(YYYY-MM-DD), kind: done|again|started|note|season|dropped, rating, note, season, createdAt, updatedAt } */

const S = {
  works: new Map(), logs: new Map(), cfg: {},
  mode: 'local',          // 'local' (this browser only) | 'cloud' (Firestore)
  ready: false, user: null, ref: null, unsub: [],
};
const LS = { works: 'shelf_works', logs: 'shelf_logs', cfg: 'shelf_cfg' };
const BACKUP_KEEP = 14;
const CHUNK = 800000; // chars per backup part, under Firestore's 1 MiB document limit
let db = null;

/* ================= reads / derived ================= */
const allWorks = () => [...S.works.values()];
const allLogs = () => [...S.logs.values()];
function byLogOrder(a, b) { return (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''); }
function logsOf(workId) { return allLogs().filter(l => l.workId === workId).sort(byLogOrder); }
/* The same work already on the shelf: same source id, or same type with a shared title key (core.js titleKeys)
   and a release year that isn't far off. Used by search, quick log, imports and suggestions alike. */
function findExisting(r) {
  const all = allWorks();
  return (r.sid && all.find(w => w.sid === String(r.sid))) ||
    all.find(w => w.type === r.type && sameWork(w.title, w.year, r.title, r.year));
}
function allLists() {
  const c = {};
  allWorks().forEach(w => (w.lists || []).forEach(l => { c[l] = (c[l] || 0) + 1; }));
  return Object.entries(c).sort((a, b) => a[0].localeCompare(b[0])).map(([name, n]) => ({ name, n }));
}
function allGenres() {
  const s = new Set();
  allWorks().forEach(w => (w.genres || []).forEach(g => g && s.add(g)));
  return [...s].sort((a, b) => a.localeCompare(b));
}

/* Work-level rating and finished date are derived from its diary so sorting and stats stay simple. */
function recompute(w) {
  const ls = logsOf(w.id);
  const rated = ls.find(l => l.rating > 0);
  const fin = ls.find(l => l.kind === 'done' || l.kind === 'again');
  w.rating = rated ? rated.rating : 0;
  w.finished = fin ? fin.date : '';
  return w;
}

/* ---- progress model ---- */
function seasonsOf(w) { return ((w.meta && w.meta.seasons) || []).slice().sort((a, b) => a.n - b.n); }
function epIndex(w, s, e) {
  if (!s) return 0;
  return seasonsOf(w).filter(x => x.n < s).reduce((t, x) => t + x.eps, 0) + (e || 0);
}
function airedCount(w) {
  const se = seasonsOf(w); if (!se.length) return 0;
  const last = w.meta && w.meta.lastEp;
  return last ? epIndex(w, last.s, last.e) : se.reduce((t, x) => t + x.eps, 0);
}
function watchedCount(w) { return epIndex(w, (w.prog || {}).s, (w.prog || {}).e); }
function nextEpOf(w) {
  const se = seasonsOf(w); if (!se.length) return null;
  const p = w.prog || {};
  let nxt;
  if (!p.s) nxt = { s: se[0].n, e: 1 };
  else {
    const cur = se.find(x => x.n === p.s);
    if (cur && (p.e || 0) < cur.eps) nxt = { s: p.s, e: (p.e || 0) + 1 };
    else { const ns = se.find(x => x.n > p.s); nxt = ns ? { s: ns.n, e: 1 } : null; }
  }
  if (nxt && airedCount(w) && epIndex(w, nxt.s, nxt.e) > airedCount(w)) return null;
  return nxt;
}
function hasNewEpisode(w) {
  if (w.type !== 'series' || !(w.status === 'active' || w.status === 'done')) return false;
  const last = w.meta && w.meta.lastEp;
  const seen = watchedCount(w);
  return !!(last && last.date && seen > 0 && airedCount(w) > seen && last.date > String(w.progAt || w.updatedAt || '').slice(0, 10));
}
function progressInfo(w) {
  const p = w.prog || {}, m = w.meta || {};
  if (w.type === 'series' && seasonsOf(w).length) {
    const cur = seasonsOf(w).find(x => x.n === p.s);
    const aired = airedCount(w), seen = watchedCount(w);
    return { label: p.s ? `S${p.s} · E${p.e || 0}${cur ? ` of ${cur.eps}` : ''}` : 'Not started', pct: aired ? seen / aired : 0, bar: true };
  }
  if (w.type === 'book' && (p.pages || m.pages)) {
    return { label: `p. ${p.pages || 0}${m.pages ? ` of ${m.pages}` : ''}`, pct: m.pages ? (p.pages || 0) / m.pages : 0, bar: !!m.pages };
  }
  if (w.type === 'game' && (p.hours || m.len)) {
    return { label: `${hoursTxt(p.hours || 0)} played${m.len ? ` of ~${m.len} h` : ''}`, pct: m.len ? (p.hours || 0) / m.len : 0, bar: !!m.len };
  }
  return { label: p.text || '', pct: 0, bar: false };
}

/* ================= writes ================= */
function clean(o) { return JSON.parse(JSON.stringify(o)); }
function putWork(w, opts = {}) {
  if (opts.touch !== false) w.updatedAt = nowIso();
  if (!w.createdAt) w.createdAt = nowIso();
  S.works.set(w.id, w);
  commit([['w', w]]);
}
function putLog(l) {
  l.updatedAt = nowIso();
  if (!l.createdAt) l.createdAt = l.updatedAt;
  S.logs.set(l.id, l);
  commit([['l', l]]);
}
function delLog(id) { S.logs.delete(id); commit([['-l', id]]); }
function delWork(id) {
  const ls = logsOf(id);
  S.works.delete(id);
  ls.forEach(l => S.logs.delete(l.id));
  commit([['-w', id], ...ls.map(l => ['-l', l.id])]);
}
/* Bulk upsert (imports, migration, restore). Timestamps are kept as given. */
function putMany(works = [], logs = [], dels = []) {
  works.forEach(w => { w.updatedAt = w.updatedAt || nowIso(); w.createdAt = w.createdAt || w.updatedAt; S.works.set(w.id, w); });
  logs.forEach(l => { l.updatedAt = l.updatedAt || nowIso(); l.createdAt = l.createdAt || l.updatedAt; S.logs.set(l.id, l); });
  dels.forEach(([k, id]) => (k === '-w' ? S.works : S.logs).delete(id));
  return commit([...works.map(w => ['w', w]), ...logs.map(l => ['l', l]), ...dels]);
}
function commit(ops) {
  scheduleRender();
  if (S.mode === 'demo') return Promise.resolve();
  if (S.mode === 'cloud') return cloudWrite(ops);
  saveLocalSoon();
  return Promise.resolve();
}
async function cloudWrite(ops) {
  for (let i = 0; i < ops.length; i += 450) {
    const b = db.batch();
    ops.slice(i, i + 450).forEach(([k, x]) => {
      if (k === 'w') b.set(S.ref.works.doc(x.id), clean(x));
      else if (k === 'l') b.set(S.ref.logs.doc(x.id), clean(x));
      else if (k === '-w') b.delete(S.ref.works.doc(x));
      else if (k === '-l') b.delete(S.ref.logs.doc(x));
    });
    try { await b.commit(); } catch (e) { console.warn('cloud write failed', e); toast('Could not save to the cloud. Changes stay on this device and retry when online.'); }
  }
}
function saveCfg() {
  if (S.mode === 'demo') return;
  localStorage.setItem(LS.cfg, JSON.stringify(S.cfg));
  if (S.mode === 'cloud' && S.ref) S.ref.root.set({ cfg2: clean(S.cfg) }, { merge: true }).catch(e => console.warn('cfg save failed', e));
}

/* ================= local mode ================= */
let _saveT = null;
function saveLocalSoon() { clearTimeout(_saveT); _saveT = setTimeout(saveLocalNow, 150); }
function saveLocalNow() {
  localStorage.setItem(LS.works, JSON.stringify(allWorks()));
  localStorage.setItem(LS.logs, JSON.stringify(allLogs()));
}
function startLocal() {
  S.mode = 'local';
  S.cfg = jparse(localStorage.getItem(LS.cfg), {});
  let works = jparse(localStorage.getItem(LS.works), null), logs = jparse(localStorage.getItem(LS.logs), []);
  if (!works) {
    ({ works, logs } = convertV1(jparse(localStorage.getItem('roger_entries'), [])));
    S.works = new Map(works.map(w => [w.id, w])); S.logs = new Map(logs.map(l => [l.id, l]));
    saveLocalNow();
  } else {
    S.works = new Map(works.map(w => [w.id, w])); S.logs = new Map(logs.map(l => [l.id, l]));
  }
  markReady();
}

/* ================= demo mode ================= */
async function startDemo() {
  S.mode = 'demo';
  S.cfg = {};
  try {
    const d = await (await fetch('demo/library.json')).json();
    S.works = new Map((d.works || []).map(w => [w.id, w]));
    S.logs = new Map((d.logs || []).map(l => [l.id, l]));
    S.demoRecCache = d.recCache || {};
    // Series are baked into the demo too (it can't reach the Worker), stamped fresh so they never expire mid-visit.
    Object.entries(d.seriesCache || {}).forEach(([k, v]) => { _serMem[k] = { at: nowIso(), ...v }; });
  } catch (e) { console.warn('demo library unavailable', e); }
  markReady();
}

/* ================= cloud mode ================= */
async function startCloud(user) {
  S.mode = 'cloud'; S.user = user;
  const root = db.collection('users').doc(user.uid);
  S.ref = { root, works: root.collection('works'), logs: root.collection('logs'), backups: root.collection('backups') };
  let snap;
  try { snap = await root.get(); }
  catch (e) {
    if (e && e.code === 'permission-denied') return showPrivate(user);
    throw e;
  }
  const d = snap.exists ? snap.data() : {};
  S.cfg = { ...jparse(localStorage.getItem(LS.cfg), {}), ...(d.cfg2 || {}) };
  if (!d.v2) await migrateCloud(root, d);
  subscribe();
}
function subscribe() {
  S.unsub.forEach(u => u()); S.unsub = [];
  const got = { w: false, l: false };
  const apply = (map, key) => snap => {
    snap.docChanges().forEach(ch => { if (ch.type === 'removed') map.delete(ch.doc.id); else map.set(ch.doc.id, ch.doc.data()); });
    got[key] = true;
    if (got.w && got.l && !S.ready) markReady(); else scheduleRender();
  };
  const onErr = e => { console.warn('sync error', e); if (e && e.code === 'permission-denied') showPrivate(S.user); };
  S.unsub.push(S.ref.works.onSnapshot(apply(S.works, 'w'), onErr));
  S.unsub.push(S.ref.logs.onSnapshot(apply(S.logs, 'l'), onErr));
}
function stopCloud() {
  S.unsub.forEach(u => u()); S.unsub = [];
  S.works = new Map(); S.logs = new Map(); S.ready = false; S.ref = null; S.user = null;
}

/* ================= v1 → v2 migration ================= */
function parseV1Progress(type, txt) {
  const t = String(txt || ''), p = { text: t };
  let m;
  if (type === 'series' && (m = t.match(/S\s*(\d+)\D{0,4}E\s*(\d+)/i))) { p.s = +m[1]; p.e = +m[2]; }
  if ((m = t.match(/(?:page|p\.)\s*(\d+)/i))) p.pages = +m[1];
  if ((m = t.match(/(\d+(?:[.,]\d+)?)\s*h(?:ours?)?\b/i))) p.hours = num(m[1]);
  return p;
}
function convertV1(entries) {
  const works = [], logs = [];
  (Array.isArray(entries) ? entries : []).forEach(e => {
    if (!e || !e.id || !e.title || !TYPES[e.type]) return;
    const stamp = (e.updated || today()) + 'T12:00:00.000Z';
    works.push({
      id: e.id, type: e.type, title: e.title, creator: e.creator || '', year: String(e.year || ''),
      cover: e.cover || '', backdrop: e.backdrop || '', genres: e.genres || [],
      // Roger v1 also had "backlog" (want to, not started). Anything unknown is safest as Up next, never Continue.
      status: STATUS_LABEL[e.status] ? e.status : 'watchlist', sid: '', rank: 0, lists: [],
      platform: '', platforms: [], prog: parseV1Progress(e.type, e.progress), meta: {},
      started: '', finished: e.finished || '', rating: e.rating || 0, createdAt: stamp, updatedAt: stamp,
    });
    if (e.rating || e.review || e.finished) {
      logs.push({
        id: 'm-' + e.id, workId: e.id, date: e.finished || e.updated || today(),
        kind: e.status === 'done' ? 'done' : e.status === 'dropped' ? 'dropped' : 'note',
        rating: e.rating || 0, note: e.review || '', createdAt: stamp, updatedAt: stamp,
      });
    }
  });
  works.filter(w => w.status === 'watchlist').forEach((w, i) => { w.rank = (i + 1) * 10; });
  return { works, logs };
}
/* Idempotent: ids are derived from v1 ids, so a re-run after a partial failure just overwrites.
   The original v1 `entries` field is left untouched as a permanent fallback. */
async function migrateCloud(root, d) {
  let v1 = jparse(d.entries || '[]', []);
  if (!v1.length) v1 = jparse(localStorage.getItem('roger_entries'), []);
  const { works, logs } = convertV1(v1);
  if (works.length) {
    toast(`Upgrading your library to Shelf v2 (${works.length} titles)…`);
    const ops = [...works.map(w => ['w', w]), ...logs.map(l => ['l', l])];
    for (let i = 0; i < ops.length; i += 450) {
      const b = db.batch();
      ops.slice(i, i + 450).forEach(([k, x]) => b.set((k === 'w' ? S.ref.works : S.ref.logs).doc(x.id), clean(x)));
      await b.commit();
    }
    await writeBackup('pre-v2', works, logs);
  }
  await root.set({ v2: true, v2At: firebase.firestore.FieldValue.serverTimestamp(), cfg2: clean(S.cfg) }, { merge: true });
}

/* ================= backups ================= */
async function writeBackup(id, works = allWorks(), logs = allLogs()) {
  if (S.mode === 'demo') return;
  const data = JSON.stringify({ app: 'shelf', version: 2, works, logs });
  if (S.mode !== 'cloud') {
    localStorage.setItem('shelf_bk_' + id, data);
    Object.keys(localStorage).filter(k => k.startsWith('shelf_bk_')).sort().reverse().slice(3).forEach(k => localStorage.removeItem(k));
    return;
  }
  const doc = S.ref.backups.doc(id);
  const parts = Math.max(1, Math.ceil(data.length / CHUNK));
  for (let i = 0; i < parts; i++) await doc.collection('parts').doc(String(i)).set({ data: data.slice(i * CHUNK, (i + 1) * CHUNK) });
  await doc.set({ at: nowIso(), works: works.length, logs: logs.length, parts });
}
async function listBackups() {
  if (S.mode === 'demo') return [];
  if (S.mode !== 'cloud') {
    return Object.keys(localStorage).filter(k => k.startsWith('shelf_bk_')).sort().reverse()
      .map(k => { const d = jparse(localStorage.getItem(k), {}); return { id: k.slice(9), works: (d.works || []).length, logs: (d.logs || []).length }; });
  }
  const snap = await S.ref.backups.get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.at || '').localeCompare(a.at || ''));
}
async function readBackup(id) {
  if (S.mode !== 'cloud') return jparse(localStorage.getItem('shelf_bk_' + id), null);
  const doc = S.ref.backups.doc(id);
  const meta = (await doc.get()).data() || {};
  let s = '';
  for (let i = 0; i < (meta.parts || 1); i++) s += ((await doc.collection('parts').doc(String(i)).get()).data() || {}).data || '';
  return jparse(s, null);
}
async function deleteBackup(id) {
  const doc = S.ref.backups.doc(id);
  const parts = await doc.collection('parts').get();
  await Promise.all(parts.docs.map(p => p.ref.delete()));
  await doc.delete();
}
async function dailyBackup() {
  if (S.mode === 'demo') return;
  const id = today();
  if (S.cfg.lastBackup === id || !S.works.size) return;
  try {
    await writeBackup(id);
    S.cfg.lastBackup = id; saveCfg();
    if (S.mode === 'cloud') {
      const dated = (await listBackups()).filter(b => /^\d{4}-\d{2}-\d{2}$/.test(b.id));
      for (const b of dated.slice(BACKUP_KEEP)) await deleteBackup(b.id);
    }
  } catch (e) { console.warn('backup failed', e); }
}
async function restoreBackup(id) {
  const d = await readBackup(id);
  if (!d || !Array.isArray(d.works)) { toast('That backup could not be read'); return; }
  await writeBackup(today() + '-before-restore');
  const keepW = new Set(d.works.map(w => w.id)), keepL = new Set((d.logs || []).map(l => l.id));
  const dels = [...allWorks().filter(w => !keepW.has(w.id)).map(w => ['-w', w.id]), ...allLogs().filter(l => !keepL.has(l.id)).map(l => ['-l', l.id])];
  await putMany(d.works, d.logs || [], dels);
  toast(`Restored ${d.works.length} titles from ${id}`);
}

/* ================= API (Cloudflare Worker) ================= */
async function authHeaders() {
  const u = S.mode === 'cloud' && typeof firebase !== 'undefined' && firebase.auth().currentUser;
  return u ? { Authorization: 'Bearer ' + await u.getIdToken() } : {};
}
async function api(path, params, ms = 15000) {
  const res = await fetchT(`${WORKER_URL}${path}?${new URLSearchParams(params)}`, ms, { headers: await authHeaders() });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || `${path} ${res.status}`);
  return data;
}
const searchVia = (type, q) => api('/search', { type, q }).then(d => d.results || []);
const detailsVia = (type, id) => api('/details', { type, id: String(id) }, 12000);

/* Rushed and 100% times from IGDB are player averages; a few joke entries can wreck them, so keep only plausible ones. */
function lenExtras(m) {
  const len = m.len || 0, r = m.lenRush || 0, f = m.lenFull || 0;
  return { lenRush: r && r <= len * 0.9 && r >= len / 6 ? r : 0, lenFull: f && f >= len && f <= len * 5 ? f : 0 };
}

/* Copy details onto a work, filling blanks only (never overwrites what you typed). */
function applyDetails(w, d, overwriteArt) {
  if (!d) return false;
  let ch = false;
  const set = (k, v) => { if (v && (!w[k] || (Array.isArray(w[k]) && !w[k].length))) { w[k] = v; ch = true; } };
  if (d.sid && w.sid !== d.sid) { w.sid = String(d.sid); ch = true; }
  set('creator', d.creator); set('year', d.year); set('backdrop', d.backdrop);
  set('genres', Array.isArray(d.genres) && d.genres.length ? d.genres : null);
  set('platforms', Array.isArray(d.platforms) && d.platforms.length ? d.platforms : null);
  if (d.cover && (!w.cover || overwriteArt)) { if (w.cover !== d.cover) { w.cover = d.cover; ch = true; } }
  w.meta = w.meta || {};
  ['seasons', 'lastEp', 'nextEp', 'showStatus', 'runtime', 'pages'].forEach(k => {
    if (d[k] != null && d[k] !== '' && JSON.stringify(w.meta[k]) !== JSON.stringify(d[k])) { w.meta[k] = d[k]; ch = true; }
  });
  // Game length (IGDB players' average): fills a blank, and keeps itself current, but a length you typed (lenAuto false) stays.
  if (d.len && (!w.meta.len || w.meta.lenAuto)) {
    const nl = { len: d.len, ...lenExtras(d), lenAuto: true };
    if (Object.keys(nl).some(k => w.meta[k] !== nl[k])) { Object.assign(w.meta, nl); ch = true; }
  }
  // Release dates move, so the source's latest wins, unless you set the date yourself (meta.releaseManual).
  if (!w.meta.releaseManual && (d.release || d.releaseText)) {
    const rel = d.release || '', txt = d.release ? '' : (d.releaseText || '');
    if (rel !== (w.meta.release || '') || txt !== (w.meta.releaseText || '')) { w.meta.release = rel; w.meta.releaseText = txt; ch = true; }
  }
  return ch;
}
