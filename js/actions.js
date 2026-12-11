'use strict';
/* Shelf · actions — everything that changes data: logging, editing, progress, lists, ordering, enrichment. */

/* ================= add: search → quick log ================= */
let _results = [], _searchSeq = 0, _liveT = null, _ql = null;

function openAdd(q) {
  const t = S.cfg.lastType && TYPES[S.cfg.lastType] ? S.cfg.lastType : 'movie';
  showModal(`${X_BTN}<h3>Log something</h3>
    <div class="typeseg">${segInput('addtype', Object.entries(TYPES), t, 'addTypeChanged()')}</div>
    <input id="s-q" type="search" placeholder="Search ${TYPE_PL[t].toLowerCase()}…" enterkeyhint="search" autocomplete="off"
      oninput="liveSearch()" onkeydown="if(event.key==='Enter'){event.preventDefault();doSearch()}" aria-label="Search title">
    <div class="results" id="s-results"></div>
    <div class="hint">Can't find it? <button class="lnk" onclick="openEditor(null,{type:_seg.addtype,title:$('s-q').value.trim()})">Add it manually</button></div>`);
  setTimeout(() => $('s-q') && $('s-q').focus(), 60);
  if (q) { $('s-q').value = q; doSearch(); }
}
function addTypeChanged() {
  S.cfg.lastType = _seg.addtype; saveCfg();
  const q = $('s-q'); if (!q) return;
  q.placeholder = `Search ${TYPE_PL[_seg.addtype].toLowerCase()}…`;
  if (q.value.trim()) doSearch();
  q.focus();
}
function liveSearch() {
  clearTimeout(_liveT);
  if ($('s-q').value.trim().length >= 2) _liveT = setTimeout(doSearch, 350);
}
async function doSearch() {
  const q = $('s-q').value.trim(), type = _seg.addtype, box = $('s-results');
  if (!q || !box) return;
  const seq = ++_searchSeq;
  box.innerHTML = '<div class="skel"></div><div class="skel"></div><div class="skel"></div>';
  try { _results = await searchVia(type, q); }
  catch (e) {
    if (seq !== _searchSeq) return;
    if (type === 'series') { try { _results = await searchTVmaze(q); } catch (e2) { _results = []; } }
    else { box.innerHTML = `<div class="empty-note">Search is unavailable right now. <button class="lnk" onclick="openEditor(null,{type:'${type}',title:'${jsq(q)}'})">Add "${esc(q)}" manually</button></div>`; return; }
  }
  if (seq !== _searchSeq || !$('s-results')) return;
  if (!_results.length) { box.innerHTML = `<div class="empty-note">No results. <button class="lnk" onclick="openEditor(null,{type:'${type}',title:'${jsq(q)}'})">Add "${esc(q)}" manually</button></div>`; return; }
  box.innerHTML = _results.map((r, i) => {
    const ex = findExisting({ ...r, sid: sidOf(r) });
    return `<div class="r" style="--i:${i}" role="button" tabindex="0" onclick="pickResult(${i})" onkeydown="if(event.key==='Enter'){event.preventDefault();pickResult(${i})}">
      ${r.cover ? `<img src="${esc(r.cover)}" alt="" loading="lazy">` : '<div class="nopic"></div>'}
      <div class="ri"><div class="rt">${esc(r.title)}</div><div class="rs">${esc(r.creator || '')}${r.year ? `${r.creator ? ' · ' : ''}${esc(r.year)}` : ''}</div></div>
      ${ex ? '<span class="on-shelf">On your shelf</span>' : ''}</div>`;
  }).join('');
}
function sidOf(r) { return r && r.id != null && r.id !== '' ? String(r.id) : ''; }
async function searchTVmaze(q) {
  const res = await fetchT(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(q)}`, 10000);
  return ((await res.json()) || []).slice(0, 8).map(({ show: s }) => ({
    type: 'series', title: s.name, creator: (s.network && s.network.name) || (s.webChannel && s.webChannel.name) || '',
    year: (s.premiered || '').slice(0, 4), cover: (s.image && s.image.medium) || '',
  }));
}
function pickResult(i) {
  const r = _results[i]; if (!r) return;
  const ex = findExisting({ ...r, sid: sidOf(r) });
  openQuickLog(ex ? ex.id : null, ex ? null : detailedDraft(r), ex && ex.status === 'done' ? 'done' : null);
}

/* ================= quick log ================= */
function openLog(workId, preset) { openQuickLog(workId, null, preset); }
function openQuickLog(workId, draft, preset) {
  const w = workId ? S.works.get(workId) : null, d = w || draft;
  if (!d) return;
  const t = d.type, prior = w ? logsOf(w.id) : [];
  const status = preset === 'note' ? 'note' : preset || (w ? (w.status === 'watchlist' ? 'active' : w.status === 'dropped' ? 'active' : w.status) : 'done');
  _ql = { workId: w ? w.id : null, draft: w ? null : draft };
  const opts = [['done', VERB[t].done], ['active', VERB[t].active], ['watchlist', VERB[t].watchlist]];
  if (w) opts.push(['note', 'Just a note']);
  const had = prior.some(l => l.kind === 'done' || l.kind === 'again');
  showModal(`${X_BTN}
    <div class="ql-head">${d.cover ? `<img src="${esc(d.cover)}" alt="">` : '<div class="ph"></div>'}
      <div><div class="qt">${esc(d.title)}</div><div class="qs">${TYPES[t]}${d.creator ? ' · ' + esc(d.creator) : ''}${d.year ? ' · ' + esc(d.year) : ''}</div></div></div>
    ${w ? `<div class="ql-note">On your shelf · ${STATUS_LABEL[w.status]}${prior.length ? ` · ${prior.length} diary ${prior.length === 1 ? 'entry' : 'entries'}` : ''}${had ? `. Logging it as finished adds a "${VERB[t].again.toLowerCase()}" entry.` : ''}</div>` : ''}
    ${segInput('qlstatus', opts, status, 'qlStatusChanged()')}
    <div class="ql-row" id="ql-daterow"><span class="lbl">Date</span><input type="date" id="ql-date" value="${today()}" max="${today()}">
      <button class="lnk" onclick="$('ql-date').value='${today()}'">Today</button></div>
    <div class="ql-row" id="ql-starrow"><span class="lbl">Rating</span>${starsInput('ql', 0)}</div>
    <textarea class="qnote" id="ql-note" rows="3" placeholder="A line or two, if you like"></textarea>
    <div class="mfoot"><button class="lnk" onclick="qlMore()">More details</button>
      <button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" id="ql-save" onclick="saveQuickLog()">Save</button></div>`);
  qlStatusChanged();
}
function qlStatusChanged() {
  const s = _seg.qlstatus;
  $('ql-daterow').style.display = s === 'watchlist' ? 'none' : '';
  $('ql-starrow').style.display = s === 'done' || s === 'note' ? '' : 'none';
}
/* A search result or suggestion ("draft") becomes a full work record, with its details filled in once they arrive. */
function detailedDraft(r) {
  const d = { type: r.type, title: r.title, creator: r.creator || '', year: String(r.year || ''), cover: r.cover || '', backdrop: r.backdrop || '',
    sid: sidOf(r), genres: [], meta: { ...(r.pages ? { pages: r.pages } : {}), ...(r.release || r.releaseText ? { release: r.release || '', releaseText: r.release ? '' : r.releaseText } : {}) } };
  d._details = d.sid ? detailsVia(d.type, d.sid).catch(() => null) : Promise.resolve(null);
  return d;
}
async function workFromDraft(d) {
  const w = { id: uid(), type: d.type, title: d.title, creator: d.creator, year: d.year, cover: d.cover, backdrop: d.backdrop,
    genres: [], status: 'watchlist', sid: d.sid || '', rank: 0, lists: [], platform: '', platforms: [], prog: {}, meta: { ...(d.meta || {}) },
    started: '', finished: '', rating: 0, createdAt: nowIso() };
  const det = await d._details;
  if (det) applyDetails(w, det, false);
  return w;
}
async function qlMaterialize() {
  return _ql.workId ? S.works.get(_ql.workId) : workFromDraft(_ql.draft);
}
async function saveQuickLog() {
  const btn = $('ql-save'); if (btn) btn.disabled = true;
  const w = await qlMaterialize();
  const s = _seg.qlstatus, date = ($('ql-date') && $('ql-date').value) || today();
  const rating = _stars.ql || 0, note = ($('ql-note').value || '').trim();
  const prior = logsOf(w.id), had = prior.some(l => l.kind === 'done' || l.kind === 'again');
  const logs = [];
  const mk = (kind, extra) => ({ id: uid(), workId: w.id, date, kind, rating: 0, note: '', ...extra });
  if (s === 'done') {
    logs.push(mk(had ? 'again' : 'done', { rating, note }));
    w.status = 'done';
    if (w.type === 'series' && w.meta && w.meta.lastEp) { w.prog = { ...(w.prog || {}), s: w.meta.lastEp.s, e: w.meta.lastEp.e }; w.progAt = nowIso(); }
  } else if (s === 'active') {
    if (w.status !== 'active') { logs.push(mk('started', {})); w.started = w.started || date; }
    if (note || rating) logs.push(mk('note', { rating, note }));
    w.status = 'active'; w.progAt = nowIso();
  } else if (s === 'watchlist') {
    if (w.status !== 'watchlist') w.rank = nextRank();
    w.status = 'watchlist';
    if (note) logs.push(mk('note', { note }));
  } else if (note || rating) {
    logs.push(mk('note', { rating, note }));
  } else { toast('Write a note or pick a rating first'); if (btn) btn.disabled = false; return; }
  const stamp = nowIso();
  logs.forEach(l => { l.createdAt = l.updatedAt = stamp; S.logs.set(l.id, l); });
  recompute(w);
  w.updatedAt = stamp;
  putMany([w], logs);
  closeModal();
  toast(s === 'watchlist' ? 'Added to your wishlist' : s === 'note' ? 'Note saved' : `Logged: ${w.title}`, { label: 'Open', fn: () => openWork(w.id) });
}
async function qlMore() {
  const w = await qlMaterialize();
  openEditor(_ql.workId, _ql.workId ? null : w);
}
function nextRank() { return Math.max(0, ...allWorks().filter(w => w.status === 'watchlist').map(w => w.rank || 0)) + 10; }

/* ================= status shortcuts ================= */
function startWork(id) {
  const w = S.works.get(id); if (!w) return;
  const l = { id: uid(), workId: id, date: today(), kind: 'started', rating: 0, note: '' };
  w.status = 'active'; w.started = w.started || today(); w.progAt = nowIso();
  putLog(l); putWork(w);
  toast(`${VERB[w.type].active}: ${w.title}`);
}
function dropWork(id) {
  const w = S.works.get(id); if (!w) return;
  const prev = w.status;
  w.status = 'dropped';
  const l = { id: uid(), workId: id, date: today(), kind: 'dropped', rating: 0, note: '' };
  putLog(l); putWork(w);
  toast(`Dropped ${w.title}`, { label: 'Undo', fn: () => { w.status = prev; delLog(l.id); putWork(w); } });
}
/* The status switch on a title page. Finishing goes through the log sheet (for the date, rating and thoughts). */
function setStatus(id, s) {
  const w = S.works.get(id); if (!w || w.status === s) return;
  if (s === 'active') return startWork(id);
  if (s === 'done') return openLog(id, 'done');
  if (s === 'dropped') return dropWork(id);
  const prev = w.status;
  w.status = 'watchlist'; w.rank = nextRank();
  putWork(w);
  toast(`Moved ${w.title} to your wishlist`, { label: 'Undo', fn: () => { w.status = prev; putWork(w); } });
}
function quickAction(id) {
  const w = S.works.get(id); if (!w) return;
  if (w.type === 'series' && nextEpOf(w)) return nextEpisode(id);
  if (w.type === 'book' || w.type === 'game') return openWork(id);
  openLog(id, 'done');
}

/* ================= progress ================= */
function setEpisode(id, s, e) {
  const w = S.works.get(id); if (!w) return;
  w.prog = { ...(w.prog || {}), s, e };
  w.progAt = nowIso();
  if (w.status === 'watchlist' || w.status === 'dropped') { w.status = 'active'; w.started = w.started || today(); }
  putWork(w);
}
function nextEpisode(id) {
  const w = S.works.get(id); if (!w) return;
  const nxt = nextEpOf(w);
  if (!nxt) { toast("You're caught up"); return; }
  setEpisode(id, nxt.s, nxt.e);
  const season = seasonsOf(w).find(x => x.n === nxt.s);
  const caughtUp = !nextEpOf(w);
  if (season && nxt.e === season.eps) putLog({ id: uid(), workId: id, date: today(), kind: 'season', season: nxt.s, rating: 0, note: '' });
  if (caughtUp && /ended|canceled/i.test((w.meta || {}).showStatus || '')) {
    toast(`That was the final episode of ${w.title}`, { label: 'Log it', fn: () => openLog(id, 'done') });
  } else toast(`Watched S${nxt.s} E${nxt.e}${season && nxt.e === season.eps ? ` · season ${nxt.s} done` : ''}`, { label: 'Undo', fn: () => undoEpisode(id, nxt) });
}
function undoEpisode(id, ep) {
  const w = S.works.get(id); if (!w) return;
  const prev = ep.e > 1 ? { s: ep.s, e: ep.e - 1 } : (() => { const ps = seasonsOf(w).filter(x => x.n < ep.s).pop(); return ps ? { s: ps.n, e: ps.eps } : { s: 0, e: 0 }; })();
  const seasonLog = logsOf(id).find(l => l.kind === 'season' && l.season === ep.s && l.date === today());
  if (seasonLog) delLog(seasonLog.id);
  w.prog = { ...(w.prog || {}), s: prev.s || undefined, e: prev.e || undefined };
  putWork(w);
}
function savePages(id) {
  const w = S.works.get(id); if (!w) return;
  const pages = Math.max(0, Math.round(num($('p-pages').value))), total = Math.max(0, Math.round(num($('p-total').value)));
  w.prog = { ...(w.prog || {}), pages }; w.meta = { ...(w.meta || {}), pages: total || (w.meta || {}).pages || 0 };
  w.progAt = nowIso();
  if (w.status !== 'active' && w.status !== 'done') { w.status = 'active'; w.started = w.started || today(); }
  putWork(w);
  if (total && pages >= total && w.status === 'active') toast('Last page!', { label: 'Log as read', fn: () => openLog(id, 'done') });
  else toast(`Page ${pages}`);
}
function addHours(id, h) {
  const w = S.works.get(id); if (!w) return;
  w.prog = { ...(w.prog || {}), hours: Math.round(((w.prog || {}).hours || 0) * 10 + h * 10) / 10 };
  w.progAt = nowIso();
  if (w.status === 'watchlist' || w.status === 'dropped') { w.status = 'active'; w.started = w.started || today(); }
  putWork(w); toast(`${hoursTxt(w.prog.hours)} played`);
}
function saveHours(id) {
  const w = S.works.get(id); if (!w) return;
  w.prog = { ...(w.prog || {}), hours: Math.max(0, num($('p-hours').value)) };
  const len = Math.max(0, num($('p-len').value)) || undefined, m = w.meta || {};
  w.meta = { ...m, len, lenAuto: len === m.len ? !!m.lenAuto : false };   // a length you type is yours: lookups leave it alone
  w.progAt = nowIso(); putWork(w); toast('Saved');
}

/* ================= full editor ================= */
function openEditor(id, draft) {
  const w = id ? S.works.get(id) : null;
  const e = w || { id: null, type: 'movie', title: '', creator: '', year: '', cover: '', genres: [], status: 'done', lists: [], platform: '', platforms: [], prog: {}, meta: {}, started: '', ...(draft || {}) };
  window._edraft = draft && !w ? draft : null;
  const p = e.prog || {}, m = e.meta || {};
  const typeOpts = Object.entries(TYPES).map(([k, v]) => `<option value="${k}"${e.type === k ? ' selected' : ''}>${v}</option>`).join('');
  const statusOpts = Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}"${e.status === k ? ' selected' : ''}>${v}</option>`).join('');
  showModal(`${X_BTN}<h3>${w ? 'Edit details' : 'New title'}</h3>
    <label for="f-title">Title</label><input id="f-title" value="${esc(e.title)}">
    <div class="row" style="margin:0"><div style="flex:1"><label for="f-type">Type</label><select id="f-type">${typeOpts}</select></div>
      <div style="flex:1"><label for="f-status">Status</label><select id="f-status">${statusOpts}</select></div></div>
    <div class="row" style="margin:0"><div style="flex:1.6"><label for="f-creator">Creator / studio / author / artist</label><input id="f-creator" value="${esc(e.creator || '')}"></div>
      <div style="flex:.7"><label for="f-year">Year</label><input id="f-year" inputmode="numeric" value="${esc(e.year || '')}"></div></div>
    <label for="f-cover">Cover image URL</label><input id="f-cover" value="${esc(e.cover || '')}" placeholder="https://…">
    <label for="f-genres">Genres <span class="muted">(comma-separated)</span></label><input id="f-genres" value="${esc((e.genres || []).join(', '))}">
    <label for="f-lists">Lists <span class="muted">(comma-separated)</span></label><input id="f-lists" value="${esc((e.lists || []).join(', '))}" placeholder="date night, comfort rewatches">
    <div class="row" style="margin:0"><div style="flex:1"><label for="f-platform">Platform <span class="muted">(games)</span></label><input id="f-platform" list="f-plats" value="${esc(e.platform || '')}">
      <datalist id="f-plats">${(e.platforms || []).map(x => `<option value="${esc(x)}">`).join('')}</datalist></div>
      <div style="flex:1"><label for="f-started">Started on</label><input id="f-started" type="date" value="${esc(e.started || '')}"></div></div>
    <div class="row" style="margin:0"><div style="flex:1"><label for="f-rel">Release date <span class="muted">(if it's not out yet)</span></label><input id="f-rel" type="date" value="${esc(m.release || '')}"></div>
      <div style="flex:1"><label for="f-reltxt">…or roughly</label><input id="f-reltxt" value="${esc(m.release ? '' : (m.releaseText || ''))}" placeholder="Summer 2027, TBA"></div></div>
    <label for="f-prog">Progress note <span class="muted">(free text, for anything episodes/pages/hours don't cover)</span></label><input id="f-prog" value="${esc(p.text || '')}">
    ${w ? '' : `<label>Rating</label>${starsInput('ed', 0)}<label for="f-note">Your thoughts</label><textarea id="f-note" rows="4" style="font-family:var(--serif);font-size:16px;line-height:1.6"></textarea>`}
    <div class="mfoot"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="saveEditor('${w ? jsq(w.id) : ''}')">Save</button></div>`);
}
function saveEditor(id) {
  const g = k => ($(k).value || '').trim();
  const title = g('f-title'); if (!title) { toast('Title is required'); return; }
  const type = $('f-type').value, status = $('f-status').value;
  const csv = k => g(k).split(',').map(s => s.trim()).filter(Boolean);
  let w = id ? S.works.get(id) : null;
  const isNew = !w;
  if (isNew) {
    const dup = findExisting({ type, title, year: g('f-year') });
    if (dup && !confirm(`"${dup.title}" is already on your shelf. Add it again anyway?`)) return;
    const base = window._edraft || {};
    w = { id: base.id || uid(), sid: base.sid || '', backdrop: base.backdrop || '', platforms: base.platforms || [], meta: base.meta || {}, prog: {}, rank: 0, rating: 0, finished: '', createdAt: nowIso() };
  }
  const prevStatus = w.status;
  Object.assign(w, { title, type, status, creator: g('f-creator'), year: g('f-year'), cover: g('f-cover'), genres: csv('f-genres'), lists: csv('f-lists'),
    platform: g('f-platform'), started: g('f-started') });
  w.prog = { ...(w.prog || {}), text: g('f-prog') };
  const rel = g('f-rel'), relTxt = rel ? '' : g('f-reltxt');
  w.meta = w.meta || {};
  if (rel !== (w.meta.release || '') || relTxt !== (w.meta.releaseText || '')) {
    w.meta.release = rel; w.meta.releaseText = relTxt; w.meta.releaseManual = !!(rel || relTxt);   // typed by hand: lookups won't overwrite it
  }
  if (status === 'watchlist' && prevStatus !== 'watchlist') w.rank = nextRank();
  if (status === 'active' && !w.started) w.started = today();
  if (isNew) {
    const rating = _stars.ed || 0, note = g('f-note');
    if (status === 'done' || rating || note) {
      const l = { id: uid(), workId: w.id, date: today(), kind: status === 'done' ? 'done' : 'note', rating, note };
      S.logs.set(l.id, l); putLog(l);
    }
  }
  recompute(w); putWork(w); closeModal();
  toast(isNew ? `Added ${w.title}` : 'Saved');
  if (isNew) openWork(w.id);
}

/* ================= diary entries ================= */
function openLogEdit(logId) {
  const l = S.logs.get(logId), w = l && S.works.get(l.workId); if (!l || !w) return;
  const kinds = [['done', VERB[w.type].done], ['again', VERB[w.type].again], ['started', 'Started'], ['note', 'Note'], ['season', 'Finished season'], ['dropped', 'Dropped']];
  showModal(`${X_BTN}<h3>Diary entry</h3><p class="sub">${esc(w.title)}</p>
    <div class="row" style="margin:0"><div style="flex:1"><label for="le-kind">What happened</label><select id="le-kind">${kinds.map(([k, v]) => `<option value="${k}"${l.kind === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
      <div style="flex:1"><label for="le-date">Date</label><input id="le-date" type="date" value="${esc(l.date || '')}"></div></div>
    <label>Rating</label>${starsInput('le', l.rating)}
    <label for="le-note">Note</label><textarea id="le-note" rows="5" style="font-family:var(--serif);font-size:16px;line-height:1.6">${esc(l.note || '')}</textarea>
    <div class="mfoot"><button class="btn danger" style="margin-right:auto" onclick="deleteLog('${jsq(l.id)}')">Delete entry</button>
      <button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="saveLogEdit('${jsq(l.id)}')">Save</button></div>`);
}
function saveLogEdit(logId) {
  const l = S.logs.get(logId); if (!l) return;
  Object.assign(l, { kind: $('le-kind').value, date: $('le-date').value || l.date, rating: _stars.le || 0, note: $('le-note').value.trim() });
  putLog(l);
  const w = S.works.get(l.workId); if (w) { recompute(w); putWork(w); }
  closeModal(); toast('Saved');
}
function deleteLog(logId) {
  const l = S.logs.get(logId); if (!l) return;
  const copy = { ...l };
  delLog(logId);
  const w = S.works.get(l.workId); if (w) { recompute(w); putWork(w); }
  closeModal();
  toast('Diary entry deleted', { label: 'Undo', fn: () => { S.logs.set(copy.id, copy); putLog(copy); if (w) { recompute(w); putWork(w); } } });
}
function copyReview(id) {
  const w = S.works.get(id); if (!w) return;
  const ls = logsOf(id).filter(l => l.note);
  const md = `## ${w.title}${w.year ? ` (${w.year})` : ''}\n*${TYPES[w.type]}${w.creator ? ` by ${w.creator}` : ''}*\n\n`
    + (w.rating ? `**Rating:** ${starsTxt(w.rating)} (${fmtRating(w.rating)}/5)\n\n` : '')
    + ls.map(l => (ls.length > 1 ? `*${fmtDate(l.date)}*\n\n` : '') + l.note).join('\n\n');
  navigator.clipboard.writeText(md).then(() => toast('Review copied as markdown'), () => toast('Copy failed'));
}

/* ================= delete with undo ================= */
function deleteWork(id) {
  const w = S.works.get(id); if (!w) return;
  const copyW = JSON.parse(JSON.stringify(w)), copyL = logsOf(id).map(l => JSON.parse(JSON.stringify(l)));
  delWork(id);
  go('#/');
  toast(`Deleted ${w.title}`, { label: 'Undo', fn: () => { putMany([copyW], copyL); toast('Restored'); } });
}

/* ================= lists ================= */
function openLists(id) {
  const w = S.works.get(id); if (!w) return;
  const mine = new Set(w.lists || []);
  window._listSel = new Set(mine);
  const names = [...new Set([...allLists().map(l => l.name), ...mine])].sort((a, b) => a.localeCompare(b));
  showModal(`${X_BTN}<h3>Lists</h3><p class="sub">${esc(w.title)}</p>
    <div class="lchips" id="lc">${names.map(n => `<button class="${mine.has(n) ? 'on' : ''}" data-n="${esc(n)}" onclick="toggleListChip(this)">${esc(n)}</button>`).join('') || '<span class="muted">No lists yet.</span>'}</div>
    <div class="row" style="margin-top:16px"><input id="lc-new" placeholder="New list, e.g. date night" onkeydown="if(event.key==='Enter')addListChip()"><button class="btn ghost" onclick="addListChip()">Add</button></div>
    <div class="mfoot"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="saveLists('${jsq(id)}')">Save</button></div>`);
}
function toggleListChip(b) { const n = b.dataset.n; b.classList.toggle('on'); if (window._listSel.has(n)) window._listSel.delete(n); else window._listSel.add(n); }
function addListChip() {
  const v = ($('lc-new').value || '').trim(); if (!v) return;
  if (!window._listSel.has(v)) {
    window._listSel.add(v);
    const lc = $('lc'); if (lc.querySelector('.muted')) lc.innerHTML = '';
    lc.insertAdjacentHTML('beforeend', `<button class="on" data-n="${esc(v)}" onclick="toggleListChip(this)">${esc(v)}</button>`);
  }
  $('lc-new').value = '';
}
function saveLists(id) {
  const w = S.works.get(id); if (!w) return;
  if (($('lc-new').value || '').trim()) addListChip();
  w.lists = [...window._listSel].sort((a, b) => a.localeCompare(b));
  putWork(w); closeModal(); toast('Lists updated');
}
function renameList(name) {
  showModal(`${X_BTN}<h3>Rename list</h3><input id="rl-name" value="${esc(name)}">
    <div class="mfoot"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="doRenameList('${jsq(name)}')">Rename</button></div>`);
}
function doRenameList(old) {
  const nn = ($('rl-name').value || '').trim(); if (!nn || nn === old) { closeModal(); return; }
  const ws = allWorks().filter(w => (w.lists || []).includes(old));
  ws.forEach(w => { w.lists = [...new Set(w.lists.map(l => l === old ? nn : l))]; });
  putMany(ws); if (F.list === old) F.list = nn;
  closeModal(); toast(`Renamed to ${nn}`);
}
function deleteList(name) {
  if (!confirm(`Delete the list "${name}"? Titles stay on your shelf.`)) return;
  const ws = allWorks().filter(w => (w.lists || []).includes(name));
  ws.forEach(w => { w.lists = w.lists.filter(l => l !== name); });
  putMany(ws); if (F.list === name) F.list = 'all';
  toast('List deleted');
}

/* ================= wishlist ordering ================= */
function openReorder() {
  window._ro = allWorks().filter(w => w.status === 'watchlist').sort(byRank).map(w => w.id);
  showModal(`${X_BTN}<h3>Reorder your wishlist</h3><p class="sub">Top of the list is what you want to get to first.</p><div class="ro-list" id="ro"></div>
    <div class="mfoot"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="saveReorder()">Save order</button></div>`);
  drawReorder();
}
function drawReorder() {
  $('ro').innerHTML = window._ro.map((id, i) => {
    const w = S.works.get(id);
    return `<div class="ro-row"><span class="n">${i + 1}</span>${w.cover ? `<img src="${esc(w.cover)}" alt="">` : ''}<span class="t">${esc(w.title)}</span>
      <button onclick="moveRo(${i},-${i})" aria-label="Move to top" title="Top">⤒</button><button onclick="moveRo(${i},-1)" aria-label="Move up">↑</button><button onclick="moveRo(${i},1)" aria-label="Move down">↓</button></div>`;
  }).join('');
}
function moveRo(i, d) {
  const a = window._ro, j = clamp(i + d, 0, a.length - 1);
  if (i === j) return;
  const [x] = a.splice(i, 1); a.splice(j, 0, x); drawReorder();
}
function saveReorder() {
  const ws = window._ro.map((id, i) => { const w = S.works.get(id); w.rank = (i + 1) * 10; return w; });
  putMany(ws); closeModal(); toast('Order saved');
}

/* ================= enrichment ================= */
const _inflight = new Set();
function afterWorkRender(id) {
  const w = S.works.get(id);
  if (w) { ensureProviders(w); ensureSeries(w); }
}

/* ================= "In this series" =================
   The series list for a title (Worker /series) is cached on this device: 14 days, 60 days when it isn't part of one. */
const SERIES_KEY = 'shelf_series_cache';
const _serMem = {};
function seriesKey(w) { return (w.type === 'game' && /^igdb:\d+$/.test(w.sid || '')) || (w.type === 'movie' && /^\d+$/.test(w.sid || '')) ? `${w.type}:${w.sid}` : ''; }
function seriesCache() { return S.mode === 'demo' ? _serMem : jparse(localStorage.getItem(SERIES_KEY), {}); }
function seriesOf(w) {
  const k = seriesKey(w), c = k && seriesCache()[k];
  return c && ageDays(c.at) < (c.items.length ? 14 : 60) ? c : null;
}
const _serLoading = new Set();
async function ensureSeries(w) {
  const k = seriesKey(w);
  if (!k || seriesOf(w) || _serLoading.has(k)) return;
  _serLoading.add(k);
  try {
    const d = await api('/series', { type: w.type, id: w.sid }, 20000);
    const c = seriesCache();
    c[k] = { at: nowIso(), name: d.name || '', items: (d.items || []).slice(0, 40) };
    if (S.mode !== 'demo') {
      const keep = Object.entries(c).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 150);
      try { localStorage.setItem(SERIES_KEY, JSON.stringify(Object.fromEntries(keep))); } catch (e) { /* cache is optional */ }
    }
    refreshSeries();
  } catch (e) { /* offline or not reachable: the section just stays hidden */ }
  finally { _serLoading.delete(k); }
}
function refreshSeries() {
  const r = parseRoute(), el = $('series-sec'), w = r.name === 'work' && S.works.get(r.arg);
  if (el && w) { el.innerHTML = seriesSection(w); requestAnimationFrame(railSync); }
}
function seriesItem(i) { return (window._ser || [])[i]; }
function openSeriesItem(i) { const it = seriesItem(i); if (it) openQuickLog(null, detailedDraft(it), 'watchlist'); }
/* The shelf title a series entry stands for. Entries carry exact source IDs (plus remasters and ports), so match on those;
   fall back to the name only for titles not linked to that source, and then only on the exact name: the loose matching
   search uses would make "Baldur's Gate III: The Black Hound" the same game as "Baldur's Gate III". */
function seriesMine(it) {
  const ids = [it.id, ...(it.alt || [])].map(String), all = allWorks();
  const linked = x => it.type === 'game' ? /^igdb:/.test(x.sid || '') : /^\d+$/.test(String(x.sid || ''));
  return all.find(x => x.type === it.type && x.sid && ids.includes(String(x.sid))) ||
    all.find(x => x.type === it.type && !linked(x) && matchTitle(x.title) === matchTitle(it.title)
      && (!x.year || !it.year || String(x.year) === String(it.year))) || null;
}
async function seriesAdd(i) {
  const it = seriesItem(i); if (!it) return;
  if (seriesMine(it)) { toast(`${it.title} is already on your shelf`); return; }
  const w = await workFromDraft(detailedDraft(it));
  w.rank = nextRank(); w.updatedAt = nowIso();
  putMany([w], []);
  toast(`Added ${w.title} to your wishlist`, { label: 'Undo', fn: () => delWork(w.id) });
}
async function ensureProviders(w) {
  if (S.mode === 'demo') return;
  if (!(w.type === 'movie' || w.type === 'series') || !/^\d+$/.test(w.sid || '')) return;
  if (w.providers && ageDays(w.providers.at) < PROVIDER_TTL_DAYS) return;
  if (_inflight.has('p' + w.id)) return;
  _inflight.add('p' + w.id);
  try {
    const data = await api('/providers', { type: w.type, id: w.sid, country: 'HU' });
    const cur = S.works.get(w.id);
    if (cur) { cur.providers = { at: nowIso(), data }; putWork(cur, { touch: false }); }
  } catch (e) { console.warn('providers', e); }
  finally { _inflight.delete('p' + w.id); }
}
/* Daily: refresh episode data for series being followed, release dates for wishlist titles that aren't out yet,
   details for new wishlist titles that arrived without them, and where-to-watch for the top of the wishlist. */
async function backgroundRefresh() {
  if (S.mode === 'demo') return;
  const series = allWorks().filter(w => w.type === 'series' && /^\d+$/.test(w.sid || '') && (w.status === 'active' || (w.status === 'done' && /returning/i.test((w.meta || {}).showStatus || ''))) && ageDays(w.epAt) > 0.8)
    .sort((a, b) => (a.epAt || '').localeCompare(b.epAt || '')).slice(0, 12);
  for (const w of series) {
    try {
      const d = await detailsVia('series', w.sid);
      const cur = S.works.get(w.id); if (!cur) continue;
      applyDetails(cur, d, false); cur.epAt = nowIso(); putWork(cur, { touch: false });
    } catch (e) { /* try again next session */ }
    await sleep(350);
  }
  const wish = allWorks().filter(w => w.status === 'watchlist');
  const dated = wish.filter(w => w.sid && !(w.meta || {}).releaseManual && releaseInfo(w).soon && ageDays(w.relAt) > 2.5).slice(0, 15);
  for (const w of dated) {
    try {
      const d = await detailsVia(w.type, w.sid);
      const cur = S.works.get(w.id); if (!cur) continue;
      applyDetails(cur, d, false); cur.relAt = nowIso(); putWork(cur, { touch: false });
    } catch (e) { /* next time */ }
    await sleep(300);
  }
  // Game lengths: every IGDB-linked game without one (or with a looked-up one), re-checked monthly as player data grows.
  const games = allWorks().filter(w => w.type === 'game' && /^igdb:/.test(w.sid || '') && (!(w.meta || {}).len || w.meta.lenAuto) && ageDays(w.lenAt) > 30).slice(0, 40);
  for (const w of games) {
    try {
      const d = await detailsVia('game', w.sid);
      const cur = S.works.get(w.id); if (!cur) continue;
      applyDetails(cur, d, false); cur.lenAt = nowIso(); putWork(cur, { touch: false });
    } catch (e) { /* next time */ }
    await sleep(400);
  }
  const bare = wish.filter(needsBackfill).map(w => w.id).slice(0, 25);
  if (bare.length) await backfill(bare, false, true);
  const up = wish.sort(byRank).slice(0, 8);
  for (const w of up) { await ensureProviders(w); await sleep(250); }
}

/* ---- link a title to its database entry ---- */
async function linkWork(id) {
  const w = S.works.get(id); if (!w) return;
  showModal(`${X_BTN}<h3>Which one is it?</h3><p class="sub">Searching for "${esc(w.title)}"…</p><div class="results" id="lk-results"><div class="skel"></div><div class="skel"></div></div>`);
  let rs = [];
  try { rs = await searchVia(w.type, w.title); } catch (e) { /* shown below */ }
  window._lk = rs;
  const box = $('lk-results'); if (!box) return;
  box.innerHTML = rs.length ? rs.map((r, i) => `<div class="r" role="button" tabindex="0" onclick="applyLink('${jsq(id)}',${i})">${r.cover ? `<img src="${esc(r.cover)}" alt="">` : '<div class="nopic"></div>'}
    <div class="ri"><div class="rt">${esc(r.title)}</div><div class="rs">${esc(r.creator || '')} ${esc(r.year || '')}</div></div></div>`).join('')
    : '<div class="empty-note">Nothing found. You can edit the title and try again.</div>';
}
async function applyLink(id, i) {
  const r = window._lk[i], w = S.works.get(id); if (!r || !w) return;
  w.sid = sidOf(r);
  try { applyDetails(w, await detailsVia(w.type, w.sid), !w.cover); } catch (e) { /* keep what we have */ }
  if (!w.cover && r.cover) w.cover = r.cover;
  delete w.bfTried; putWork(w); closeModal(); toast('Linked');
}

/* ---- backfill: fill blanks for many titles ---- */
function isLegacyCover(u) { return !!u && (/\/\/[^/]*rawg\.io\//i.test(u) || /steamstatic\.com\/.*\/header\.jpg/i.test(u)); }
function isIncomplete(w) {
  const m = w.meta || {};
  return !w.sid || !w.cover || isLegacyCover(w.cover) || !(w.genres && w.genres.length) || (w.type !== 'music' && !w.creator)
    || (w.type === 'series' && !(m.seasons && m.seasons.length)) || (w.type === 'movie' && !m.runtime);
}
function needsBackfill(w) { return isIncomplete(w) && !w.bfTried; }
let _bf = null;
async function backfill(ids, force, quiet) {
  if (_bf) { if (!quiet) showBackfillModal(); return; }
  const todo = (ids ? ids.map(id => S.works.get(id)).filter(Boolean) : allWorks()).filter(force ? isIncomplete : needsBackfill);
  if (!todo.length) { if (!quiet) toast('Everything already has details'); return; }
  _bf = { total: todo.length, done: 0, filled: 0, cancel: false, quiet };
  if (quiet) $('bgtask').classList.add('show'); else showBackfillModal();
  for (const w0 of todo) {
    if (_bf.cancel) break;
    const w = S.works.get(w0.id);
    if (w) {
      try {
        let sid = w.sid;
        if (!sid) {
          const rs = await searchVia(w.type, w.title.replace(/\s*\([^)]*#\s*\d+[^)]*\)\s*$/, ''));
          // Same work under any spelling; when the title carries a year, only a release within a few years of it counts,
          // so an announced remake never gets linked to the decades-old original.
          const same = rs.filter(r => sameWork(w.title, '', r.title, ''));
          const hit = w.year ? same.find(r => r.year && sameRelease(r.year, w.year)) : same[0];
          sid = hit ? sidOf(hit) : '';
          if (hit && !w.cover && hit.cover) w.cover = hit.cover;
        }
        const changed = sid ? applyDetails(w, await detailsVia(w.type, sid), !w.cover || isLegacyCover(w.cover)) : false;
        if (sid && !w.sid) w.sid = sid;
        if (changed || sid) { delete w.bfTried; _bf.filled++; } else w.bfTried = today();
        putWork(w, { touch: false });
      } catch (e) { /* transient: stays flagged and retries next time */ }
    }
    _bf.done++;
    updateBackfillUI();
    await sleep(450);
  }
  const msg = _bf.cancel ? `Stopped: ${_bf.filled} filled in` : `Done: filled in ${_bf.filled} of ${_bf.total}`;
  const quietRun = _bf.quiet;
  _bf = null; $('bgtask').classList.remove('show');
  if ($('bf-bar')) closeModal();
  if (!quietRun) toast(msg);   // background fills finish silently
}
function showBackfillModal() {
  if (!_bf) { $('bgtask').classList.remove('show'); return; }
  showModal(`<h3>Filling in details</h3><p class="sub">Looking up ${_bf.total} ${_bf.total === 1 ? 'title' : 'titles'}. You can close this and keep using Shelf; it carries on in the background.</p>
    <div class="pbar" style="height:8px"><i id="bf-bar" style="width:0"></i></div><div id="bf-status" class="prog-meta">Starting…</div>
    <div class="mfoot"><button class="btn ghost" onclick="_bf.cancel=true">Stop</button><button class="btn gold" onclick="closeModal();$('bgtask').classList.add('show')">Run in background</button></div>`);
  updateBackfillUI();
}
function updateBackfillUI() {
  if (!_bf) return;
  const pct = Math.round(_bf.done / _bf.total * 100);
  if ($('bf-bar')) $('bf-bar').style.width = pct + '%';
  if ($('bf-status')) $('bf-status').textContent = `${_bf.done} / ${_bf.total} checked · ${_bf.filled} filled in`;
  $('bgtask-txt').textContent = `Filling in details · ${pct}%`;
}
