'use strict';
/* Shelf · imports & exports — Letterboxd, Goodreads, a pasted list, JSON, backups, and the shareable Wrapped image. */

/* ================= CSV ================= */
function parseCSV(text) {
  text = String(text || '').replace(/^﻿/, '');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const head = (rows.shift() || []).map(h => h.trim());
  return rows.filter(r => r.some(x => x !== '')).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}
const readFile = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(f); });
function htmlToText(s) {
  const t = document.createElement('textarea');
  t.innerHTML = String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
  return t.value.trim();
}

/* ================= import plan (shared by every source) ================= */
/* items: [{ type, title, year, creator, sid, cover, backdrop, status, lists, prog, meta, platform, platforms, started,
            logs:[{date, kind, rating, note}] }] → new works, new logs, existing works that change.
   What you entered by hand always wins: a title already on the shelf keeps its status and progress.
   An import can only add to it (lists, diary entries it doesn't have yet). */
function buildImportPlan(items) {
  const works = [], logs = [], updated = new Map();
  let dupLogs = 0;
  items.forEach(it => {
    let w = findExisting(it) || works.find(x => x.type === it.type && matchTitle(x.title) === matchTitle(it.title) && String(x.year || '') === String(it.year || ''));
    const isNew = !w || works.includes(w);
    if (!w) {
      w = { id: uid(), type: it.type, title: it.title, creator: it.creator || '', year: String(it.year || ''), cover: it.cover || '', backdrop: it.backdrop || '',
        genres: [], status: it.status, sid: it.sid || '', rank: 0, lists: it.lists || [], platform: it.platform || '', platforms: it.platforms || [],
        prog: it.prog || {}, meta: it.meta || {}, started: it.started || '', finished: '', rating: 0, createdAt: nowIso() };
      works.push(w);
    } else if (!isNew) {
      const before = JSON.stringify(w);
      w = JSON.parse(before);
      w.lists = [...new Set([...(w.lists || []), ...(it.lists || [])])];
      if (JSON.stringify(w) !== before) updated.set(w.id, w);
    }
    const have = new Set([...logsOf(w.id), ...logs.filter(l => l.workId === w.id)].map(l => l.kind + '|' + l.date));
    (it.logs || []).forEach(l => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(l.date || '')) return;
      const k = l.kind + '|' + l.date;
      if (have.has(k)) { dupLogs++; return; }
      have.add(k);
      logs.push({ id: uid(), workId: w.id, date: l.date, kind: l.kind, rating: l.rating || 0, note: l.note || '' });
      if (!isNew && !updated.has(w.id)) updated.set(w.id, JSON.parse(JSON.stringify(w)));
    });
  });
  return { works, logs, updated: [...updated.values()], dupLogs };
}
function previewImport(source, plan) {
  window._imp = plan;
  const nW = plan.works.length, nL = plan.logs.length, nU = plan.updated.length;
  if (!nW && !nL && !nU) { showModal(`${X_BTN}<h3>Import from ${esc(source)}</h3><p class="sub">Nothing new: everything in this file is already on your shelf.</p>`); return; }
  showModal(`${X_BTN}<h3>Import from ${esc(source)}</h3>
    <p class="sub">${nW} new ${nW === 1 ? 'title' : 'titles'} and ${nL} diary ${nL === 1 ? 'entry' : 'entries'}${nU ? `; ${nU} ${nU === 1 ? 'title' : 'titles'} already on your shelf get updated` : ''}${plan.dupLogs ? ` (${plan.dupLogs} entries you already have are skipped)` : ''}.</p>
    ${nW ? `<div class="imp-list">${plan.works.slice(0, 250).map(w => `<div class="imp-row">${w.cover ? `<img src="${esc(w.cover)}" alt="" loading="lazy">` : ''}<span>${esc(w.title)}</span>
      <span class="h">${w.status === 'watchlist' && releaseInfo(w).soon ? (releaseInfo(w).count === 'TBA' ? 'Release date TBA' : 'Out ' + esc(releaseInfo(w).label)) : `${esc(w.year || '')}${w.year ? ' · ' : ''}${STATUS_LABEL[w.status]}`}${w.sid ? '' : ' · <span style="color:var(--warn)">not found, added as typed</span>'}</span></div>`).join('')}
      ${nW > 250 ? `<div class="imp-row muted">…and ${nW - 250} more</div>` : ''}</div>` : ''}
    <p class="sub" style="margin-top:12px">Covers, genres and other details are looked up automatically right after.</p>
    <div class="mfoot"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="commitImport()">Import</button></div>`);
}
function commitImport() {
  const p = window._imp; if (!p) return;
  window._imp = null;
  p.logs.forEach(l => S.logs.set(l.id, l));
  let rank = nextRank();
  const all = [...p.works, ...p.updated];
  all.forEach(w => { if (w.status === 'watchlist' && !w.rank) { w.rank = rank; rank += 10; } recompute(w); });
  putMany(all, p.logs);
  closeModal();
  toast(`Imported ${p.works.length} ${p.works.length === 1 ? 'title' : 'titles'}`);
  const needs = p.works.filter(isIncomplete).map(w => w.id);
  if (needs.length) setTimeout(() => backfill(needs), 400);
}

/* ================= Letterboxd ================= */
async function importLetterboxd(inp) {
  const files = [...inp.files]; inp.value = '';
  if (!files.length) return;
  const csv = {};
  for (const f of files) csv[f.name.toLowerCase().replace(/\.csv$/, '').replace(/^.*[\\/]/, '')] = parseCSV(await readFile(f));
  if (!['diary', 'watched', 'ratings', 'reviews', 'watchlist'].some(k => csv[k])) { toast('Pick the CSV files from your Letterboxd export'); return; }
  const films = new Map();
  const keyOf = r => matchTitle(r.Name) + '|' + (r.Year || '');
  const film = r => {
    const k = keyOf(r);
    if (!films.has(k)) films.set(k, { title: r.Name, year: r.Year || '', logs: [], tags: new Set(), watched: false, watchlist: false });
    return films.get(k);
  };
  const tags = r => (r.Tags || '').split(',').map(s => s.trim()).filter(Boolean);
  const reviews = new Map((csv.reviews || []).map(r => [keyOf(r) + '|' + (r['Watched Date'] || r.Date), r]));
  (csv.diary || []).forEach(r => {
    const f = film(r), date = r['Watched Date'] || r.Date, rv = reviews.get(keyOf(r) + '|' + date);
    f.watched = true; tags(r).forEach(t => f.tags.add(t));
    f.logs.push({ date, kind: r.Rewatch === 'Yes' ? 'again' : 'done', rating: num(r.Rating), note: rv ? rv.Review : '' });
    if (rv) reviews.delete(keyOf(r) + '|' + date);
  });
  reviews.forEach(r => { const f = film(r); f.watched = true; f.logs.push({ date: r['Watched Date'] || r.Date, kind: r.Rewatch === 'Yes' ? 'again' : 'done', rating: num(r.Rating), note: r.Review || '' }); });
  (csv.ratings || []).forEach(r => {
    const f = film(r); f.watched = true;
    if (!f.logs.length) f.logs.push({ date: r.Date, kind: 'done', rating: num(r.Rating), note: '' });
    else if (!f.logs.some(l => l.rating)) f.logs.sort((a, b) => b.date.localeCompare(a.date))[0].rating = num(r.Rating);
  });
  (csv.watched || []).forEach(r => { const f = film(r); f.watched = true; if (!f.logs.length) f.logs.push({ date: r.Date, kind: 'done', rating: 0, note: '' }); });
  (csv.watchlist || []).forEach(r => { film(r).watchlist = true; });
  const items = [...films.values()].map(f => ({ type: 'movie', title: f.title, year: f.year, status: f.watched ? 'done' : 'watchlist', lists: [...f.tags], logs: f.logs }));
  previewImport('Letterboxd', buildImportPlan(items));
}

/* ================= Goodreads ================= */
async function importGoodreads(inp) {
  const f = inp.files[0]; inp.value = '';
  if (!f) return;
  const rows = parseCSV(await readFile(f));
  if (!rows.length || !('Exclusive Shelf' in rows[0])) { toast("That doesn't look like a Goodreads export"); return; }
  const day = s => (s || '').replace(/\//g, '-');
  const items = rows.map(r => {
    const shelf = r['Exclusive Shelf'];
    const status = shelf === 'read' ? 'done' : shelf === 'currently-reading' ? 'active' : shelf === 'to-read' ? 'watchlist' : 'dropped';
    const added = day(r['Date Added']);
    const logs = status === 'done' ? [{ date: day(r['Date Read']) || added, kind: 'done', rating: +r['My Rating'] || 0, note: htmlToText(r['My Review']) }]
      : status === 'active' ? [{ date: added, kind: 'started' }] : [];
    return { type: 'book', title: r.Title, creator: r.Author, year: r['Original Publication Year'] || r['Year Published'] || '', status, logs,
      lists: (r.Bookshelves || '').split(',').map(s => s.trim()).filter(s => s && !['read', 'to-read', 'currently-reading'].includes(s)),
      meta: { pages: +r['Number of Pages'] || 0 }, started: status === 'active' ? added : '' };
  });
  previewImport('Goodreads', buildImportPlan(items));
}

/* ================= a pasted list (to the wishlist) =================
   One title per line, e.g. a column copied from a spreadsheet. A line may add its release after a "|":
   "Persona 6 | TBA", "Injustice 3 | 2027-05-20". Each title is looked up; nothing is added until the preview is confirmed. */
async function importList() {
  const type = _seg.iltype || 'game', list = ($('imp-list-name').value || '').trim();
  const lines = [...new Set(($('imp-list-txt').value || '').split(/\r?\n/).map(l => l.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, '').trim()).filter(Boolean))].slice(0, 100);
  if (!lines.length) { toast('Paste at least one title'); return; }
  showModal(`${X_BTN}<h3>Finding ${lines.length} ${lines.length === 1 ? 'title' : 'titles'}</h3><div class="pbar" style="height:8px"><i id="il-bar" style="width:0"></i></div><p class="sub" id="il-st" style="margin-top:10px">Starting…</p>`);
  const items = [];
  for (const [i, line] of lines.entries()) {
    const [rawTitle, rawRel = ''] = line.split('|').map(x => x.trim());
    const rel = /^\d{4}-\d{2}-\d{2}$/.test(rawRel) ? rawRel : '', relTxt = rel ? '' : rawRel;
    const relYear = ((rel || relTxt).match(/20\d{2}/) || [])[0] || '';
    let hit = null;   // a remake due in 2028 must not be linked to the 2007 original
    try { hit = (await searchVia(type, rawTitle)).find(r => sameWork(rawTitle, '', r.title, '') && (!relYear || !r.year || sameRelease(r.year, relYear))) || null; } catch (e) { /* added as typed */ }
    const meta = rel || relTxt ? { release: rel, releaseText: relTxt, releaseManual: true }
      : hit && (hit.release || hit.releaseText) ? { release: hit.release || '', releaseText: hit.release ? '' : (hit.releaseText || '') } : {};
    items.push({ type, title: rawTitle, year: hit ? hit.year || '' : (rel || relTxt).match(/20\d{2}/)?.[0] || '', creator: '', sid: hit ? sidOf(hit) : '',
      cover: hit ? hit.cover || '' : '', backdrop: hit ? hit.backdrop || '' : '', status: 'watchlist', lists: list ? [list] : [], meta, logs: [] });
    if ($('il-bar')) { $('il-bar').style.width = Math.round((i + 1) / lines.length * 100) + '%'; $('il-st').textContent = `${i + 1} of ${lines.length}: ${rawTitle}`; }
    await sleep(200);
  }
  previewImport('your list', buildImportPlan(items));
}

/* ================= JSON ================= */
function exportJSON() {
  const data = JSON.stringify({ app: 'shelf', version: 2, exportedAt: nowIso(), works: allWorks(), logs: allLogs() }, null, 2);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = `shelf-export-${today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function importJSON(inp) {
  const f = inp.files[0]; inp.value = '';
  if (!f) return;
  const d = jparse(await readFile(f), null);
  let works, logs;
  if (Array.isArray(d)) ({ works, logs } = convertV1(d));
  else if (d && Array.isArray(d.works)) { works = d.works; logs = d.logs || []; }
  else { toast('Not a Shelf or Roger export'); return; }
  const nw = works.filter(w => w && w.id && w.title && TYPES[w.type] && !S.works.has(w.id));
  const ids = new Set(nw.map(w => w.id));
  const nl = logs.filter(l => l && l.id && !S.logs.has(l.id) && (S.works.has(l.workId) || ids.has(l.workId)));
  if (!nw.length && !nl.length) { toast('Nothing new in that file'); return; }
  putMany(nw, nl);
  toast(`Imported ${nw.length} titles and ${nl.length} diary entries`);
}

/* ================= backups (UI) ================= */
async function backupNow() {
  try { await writeBackup(today()); S.cfg.lastBackup = today(); saveCfg(); toast('Backup saved'); refreshBackups(); }
  catch (e) { console.warn(e); toast('Backup failed'); }
}
function confirmRestore(id) {
  showModal(`${X_BTN}<h3>Restore this backup?</h3>
    <p class="sub">Your library will be replaced with the snapshot "${esc(id)}". The current state is backed up first, so you can switch back.</p>
    <div class="mfoot"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="closeModal();restoreBackup('${jsq(id)}').then(refreshBackups)">Restore</button></div>`);
}

/* ================= shareable Wrapped image (1080×1920) ================= */
async function loadImg(url) {
  try {
    const r = await fetchT(`${WORKER_URL}/img?u=${encodeURIComponent(url)}`, 12000, { headers: await authHeaders() });
    return r.ok ? await createImageBitmap(await r.blob()) : null;
  } catch (e) { return null; }
}
function drawCover(x, img, dx, dy, dw, dh) {
  const s = Math.max(dw / img.width, dh / img.height), sw = dw / s, sh = dh / s;
  x.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, dx, dy, dw, dh);
}
function fitText(x, t, max) {
  if (x.measureText(t).width <= max) return t;
  while (t.length > 1 && x.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}
async function shareWrapped(yr) {
  const d = yearData(yr);
  toast('Making your image…');
  await document.fonts.ready;
  const W = 1080, H = 1920, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#0b0c12'; x.fillRect(0, 0, W, H);
  const podium = d.topRated.slice(0, 3);
  const [bg, ...covers] = await Promise.all([podium[0] ? loadImg(podium[0].backdrop || podium[0].cover) : null, ...podium.map(w => w.cover ? loadImg(w.cover) : null)]);
  if (bg) { x.save(); x.filter = 'blur(36px) brightness(0.42) saturate(1.2)'; drawCover(x, bg, -80, -80, W + 160, 1100); x.restore(); }
  const g = x.createLinearGradient(0, 300, 0, 1050); g.addColorStop(0, 'rgba(11,12,18,0.1)'); g.addColorStop(1, '#0b0c12');
  x.fillStyle = g; x.fillRect(0, 0, W, 1100);
  x.textAlign = 'center';
  x.fillStyle = '#b6aaff'; x.font = '500 34px Geist'; x.fillText(`YOUR ${d.yr} ON SHELF`, W / 2, 190);
  x.fillStyle = '#eef0f7'; x.font = '600 190px Geist'; x.fillText(String(d.fin.length), W / 2, 420);
  x.font = '400 64px "Instrument Serif"'; x.fillText(d.fin.length === 1 ? 'title finished' : 'titles finished', W / 2, 500);
  x.fillStyle = '#a7acbf'; x.font = '300 36px Geist';
  x.fillText(fitText(x, d.byType.map(t => `${t.n} ${(t.n === 1 ? TYPES[t.t] : TYPE_PL[t.t]).toLowerCase()}`).join(' · '), 960), W / 2, 570);
  const cw = 270, ch = 405, gap = 42, x0 = (W - (cw * podium.length + gap * (podium.length - 1))) / 2;
  podium.forEach((w, i) => {
    const px = x0 + i * (cw + gap), py = 680;
    x.save(); x.beginPath(); x.roundRect(px, py, cw, ch, 22); x.clip();
    if (covers[i]) drawCover(x, covers[i], px, py, cw, ch); else { x.fillStyle = '#24242e'; x.fillRect(px, py, cw, ch); }
    x.restore();
    x.fillStyle = '#b6aaff'; x.font = '600 34px Geist'; x.fillText(String(i + 1), px + cw / 2, py + ch + 56);
    x.fillStyle = '#eef0f7'; x.font = '400 28px Geist'; x.fillText(fitText(x, w.title, cw + 20), px + cw / 2, py + ch + 100);
    x.fillStyle = '#ffc857'; x.font = '400 26px Geist'; x.fillText(`★ ${fmtRating(w.rating)}`, px + cw / 2, py + ch + 140);
  });
  const tiles = [[d.avg + (d.rated.length ? '★' : ''), 'average rating'], [d.busy || '—', 'busiest month'],
    [d.genres[0] ? d.genres[0].g : '—', 'favourite genre'], [d.filmHours ? d.filmHours + ' h' : String(d.rewatches), d.filmHours ? 'of film' : 'rewatches']];
  tiles.forEach(([v, l], i) => {
    const tx = 90 + (i % 2) * 465, ty = 1340 + Math.floor(i / 2) * 210;
    x.fillStyle = '#151823'; x.beginPath(); x.roundRect(tx, ty, 435, 180, 26); x.fill();
    x.strokeStyle = '#262630'; x.lineWidth = 2; x.stroke();
    x.textAlign = 'left';
    x.fillStyle = '#b6aaff'; x.font = '600 52px Geist'; x.fillText(fitText(x, String(v), 380), tx + 32, ty + 88);
    x.fillStyle = '#a7acbf'; x.font = '300 28px Geist'; x.fillText(l, tx + 32, ty + 138);
  });
  x.textAlign = 'center'; x.fillStyle = '#8f7cff'; x.font = '400 48px "Instrument Serif"'; x.fillText('Shelf', W / 2, 1840);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
  const file = new File([blob], `shelf-wrapped-${d.yr}.jpg`, { type: 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: `My ${d.yr} on Shelf` }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Image saved');
}
