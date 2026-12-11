'use strict';
/* Shelf · views — hash router and page renderers. Renderers only read state (S) and return HTML. */

const F = { q: '', type: 'all', status: 'all', list: 'all', genre: 'all', sort: 'recent', open: false };   // library filters
const J = { q: '', type: 'all', all: false };                                                          // diary filters
const W = { type: 'all' };                                                                             // wishlist filter
let statsYear = new Date().getFullYear();

/* ================= router ================= */
function parseRoute() {
  const h = (location.hash || '#/').slice(1);
  const [, a, b] = h.split('/');
  if (a === 'w' && b) return { name: 'work', arg: decodeURIComponent(b), top: '', key: h };
  if (a === 'library') return { name: 'library', top: 'library', key: h };
  if (a === 'wishlist') return { name: 'wishlist', top: 'wishlist', key: h };
  if (a === 'diary' || a === 'journal') return { name: 'journal', top: 'journal', key: '/diary' };
  if (a === 'stats') return { name: 'stats', top: 'stats', key: h };
  if (a === 'wrapped') return { name: 'wrapped', arg: b || String(statsYear), top: 'stats', key: h };
  if (a === 'settings') return { name: 'settings', top: 'settings', key: h };
  if (a === 'foryou' || a === 'discover') return { name: 'discover', top: 'discover', key: '/foryou' };
  return { name: 'home', top: 'home', key: '/' };
}
function go(hash) { if (location.hash === hash || (hash === '#/' && !location.hash)) render(); else location.hash = hash; }
function openWork(id) { go('#/w/' + encodeURIComponent(id)); }
function keyOpen(ev, id) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openWork(id); } }

let _lastKey = null, _renderQueued = false, _morph = null;
/* Sync and background saves arrive in bursts (one per record); redraw once, after the burst. */
function scheduleRender() {
  if (_renderQueued) return;
  _renderQueued = true;
  setTimeout(() => { _renderQueued = false; render(); }, 180);
}
// The cover you clicked grows into the title page's cover (View Transitions, where the browser has them).
document.addEventListener('click', e => { const p = e.target.closest && e.target.closest('.poster,.pcard,.rel,.tl-entry,.pal-item'); _morph = p ? p.querySelector('img') : null; }, true);
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');

const VIEWS = { home: viewHome, library: viewLibrary, wishlist: viewWishlist, work: viewWork, journal: viewJournal, stats: viewStats,
  wrapped: viewWrapped, settings: viewSettings, discover: viewDiscover };
function render() {
  const r = parseRoute();
  document.querySelectorAll('[data-top]').forEach(b => b.classList.toggle('on', b.dataset.top === r.top));
  const nav = r.key !== _lastKey; _lastKey = r.key;
  const paint = () => {
    // Data can change under you (sync); keep focus, caret and scroll when the route didn't change.
    const ae = document.activeElement;
    const fid = ae && ae.id && $('main').contains(ae) ? ae.id : null;
    const caret = fid && typeof ae.selectionStart === 'number' ? [ae.selectionStart, ae.selectionEnd] : null;
    const y = window.scrollY;
    $('main').innerHTML = S.ready ? `<div class="wrap${nav ? ' page' : ' calm'}">${VIEWS[r.name](r.arg)}</div>` : `<div class="loading">Loading your shelf…</div>`;
    if (nav) window.scrollTo({ top: 0, behavior: 'instant' });
    else {
      window.scrollTo({ top: y, behavior: 'instant' });
      const el = fid && $(fid);
      if (el) { el.focus(); if (caret) try { el.setSelectionRange(caret[0], caret[1]); } catch (e) { /* not a text input */ } }
    }
    if (nav) countUp();
    requestAnimationFrame(railSync);
  };
  const morph = nav && r.name === 'work' && _morph && _morph.isConnected && document.startViewTransition && !REDUCED.matches;
  if (morph) { _morph.style.viewTransitionName = 'cover'; document.startViewTransition(paint); }
  else paint();
  _morph = null;
  if (!S.ready) return;
  if (r.name === 'work') afterWorkRender(r.arg);
  if (r.name === 'settings' && nav) refreshBackups();
}

/* Numbers marked data-count roll up from zero when a page opens. */
function countUp() {
  if (REDUCED.matches) return;
  document.querySelectorAll('[data-count]').forEach(el => {
    const end = parseFloat(el.dataset.count), dec = (el.dataset.count.split('.')[1] || '').length;
    if (!isFinite(end) || !end) return;
    const t0 = performance.now(), dur = 700;
    const step = t => {
      const k = Math.min(1, (t - t0) / dur), v = end * (1 - Math.pow(1 - k, 3));
      el.textContent = v.toFixed(dec);
      if (k < 1) requestAnimationFrame(step);
    };
    el.textContent = (0).toFixed(dec); requestAnimationFrame(step);
  });
}

/* ================= shared pieces ================= */
function coverFail(img) {
  if (img.src.includes('library_600x900')) { img.src = img.src.replace('library_600x900.jpg', 'header.jpg'); return; }
  const p = img.closest('.poster');
  if (p) { p.classList.remove('ldg'); p.querySelectorAll('.cov-fill').forEach(x => x.remove()); img.remove(); }
  else img.style.visibility = 'hidden';
}
/* Covers seen once in this session redraw instantly: no shimmer, no fade, so a redraw looks like nothing happened. */
const _imgOk = new Set();
function imgLoaded(img) { _imgOk.add(img.getAttribute('src')); img.classList.add('ld'); const p = img.closest('.poster'); if (p) p.classList.remove('ldg'); }
function provLogos(w, n) {
  const d = w.providers && w.providers.data;
  const a = d ? [...(d.flatrate || []), ...(d.free || [])].filter(p => p.logo).slice(0, n) : [];
  return a.length ? a.map(p => `<img src="${esc(p.logo)}" alt="${esc(p.name)}" title="${esc(p.name)}" style="width:16px;height:16px;border-radius:4px">`).join('') : '';
}
/* Cover art for a 2:3 tile, over a titled placeholder that shows if there is no art (or it fails to load).
   Album art is square, so it sits centred on a blurred fill of itself. */
function posterArt(w) {
  const ph = `<div class="ph">${icon(TYPE_ICON[w.type])}<span class="t">${esc(w.title)}</span></div>`;
  if (!w.cover) return ph;
  const ok = _imgOk.has(w.cover);
  const img = cls => `<img class="${[cls, ok ? 'ld' : ''].filter(Boolean).join(' ')}" src="${esc(w.cover)}" alt="" loading="lazy" decoding="async" onload="imgLoaded(this)" onerror="coverFail(this)">`;
  if (w.type === 'music') return ph + `<div class="cov-fill" style="background-image:url('${cssUrl(w.cover)}')"></div>` + img('cov-sq');
  return ph + img('');
}
const posterCls = w => `poster${w.type === 'music' ? ' sq' : ''}${w.cover && !_imgOk.has(w.cover) ? ' ldg' : ''}`;
const tc = w => `--tc:${TYPE_COLORS[w.type]}`;
const lenTxt = h => h ? `~${h} h` : '';
function ratingTxt(r) { return r ? `<span class="st">★ ${fmtRating(r)}</span>` : ''; }
/* What the caption under a tile says, depending on where the title is in your life. */
function tileMeta(w) {
  const bits = [];
  if (w.status === 'active') bits.push(esc(progressInfo(w).label || VERB[w.type].active));
  else if (w.status === 'watchlist') {
    const ri = releaseInfo(w);
    if (ri.soon) bits.push(esc(ri.label));
    else { bits.push(esc(w.creator || w.year || '')); if (w.type === 'game') bits.push(lenTxt((w.meta || {}).len)); }
  }
  else { if (w.rating) bits.push(ratingTxt(w.rating)); bits.push(esc(w.year || w.creator || '')); }
  return `${icon(TYPE_ICON[w.type])}${bits.filter(Boolean).join('<span>·</span>')}`;
}
function tile(w, i) {
  const id = jsq(w.id), pi = w.status === 'active' ? progressInfo(w) : null;
  let tag = '';
  if (w.status === 'watchlist') {
    const ri = releaseInfo(w);
    if (ri.soon) tag = `<span class="tag soon">${icon('calendar')}${esc(ri.count || ri.label)}</span>`;
    else if (ri.fresh) tag = `<span class="tag out">${esc(ri.label)}</span>`;
  }
  if (hasNewEpisode(w)) tag = '<span class="newdot">New episode</span>';
  return `<div class="tile" style="--i:${(i || 0) % 24};${tc(w)}">
    <div class="${posterCls(w)}" role="link" tabindex="0" aria-label="${esc(w.title)}" onclick="openWork('${id}')" onkeydown="keyOpen(event,'${id}')">${posterArt(w)}${tag}
      ${pi && pi.bar ? `<div class="pb"><i style="width:${Math.round(clamp(pi.pct, 0, 1) * 100)}%"></i></div>` : ''}</div>
    <div class="cap" onclick="openWork('${id}')"><div class="ct" title="${esc(w.title)}">${esc(w.title)}</div><div class="cm">${tileMeta(w)}</div></div></div>`;
}
function railNav(dir) { return `<button class="rail-nav ${dir}" aria-label="Scroll ${dir}">${icon(dir === 'left' ? 'back' : 'next')}</button>`; }
function railOf(inner, cls = 'rail') { return `<div class="railwrap">${railNav('left')}<div class="${cls}">${inner}</div>${railNav('right')}</div>`; }
function secHead(title, n, desc, end = '') {
  return `<div class="sec-h"><h2>${title}${n != null ? ` <span class="n">${n}</span>` : ''}</h2>${desc ? `<span class="d">${desc}</span>` : ''}${end ? `<span class="end">${end}</span>` : ''}</div>`;
}
function emptyBox(ic, title, text, actions) {
  return `<div class="empty rise"><div class="ei">${icon(ic)}</div><h3>${title}</h3><p>${text}</p>${actions || ''}</div>`;
}
function quickActionLabel(w) {
  const n = w.type === 'series' && nextEpOf(w);
  if (n) return `Watched S${n.s} E${n.e}`;
  if (w.type === 'book') return 'Update page';
  if (w.type === 'game') return 'Add time';
  return `Log it`;
}
function ring(pct) {
  const p = clamp(pct, 0, 1);
  return `<div class="ringw"><svg viewBox="0 0 48 48"><circle class="bgc" cx="24" cy="24" r="18"/><circle class="fgc" cx="24" cy="24" r="18" style="stroke-dashoffset:${(113.1 * (1 - p)).toFixed(1)}"/></svg><span>${Math.round(p * 100)}%</span></div>`;
}
function progCard(w, i) {
  const id = jsq(w.id), pi = progressInfo(w), touched = (w.progAt || w.updatedAt || '').slice(0, 10);
  return `<div class="pcard rise" style="--i:${i};${tc(w)}" role="link" tabindex="0" aria-label="${esc(w.title)}" onclick="openWork('${id}')" onkeydown="keyOpen(event,'${id}')">
    ${w.cover ? `<img class="pc-cover" src="${esc(w.cover)}" alt="" loading="lazy" onerror="coverFail(this)">` : `<div class="pc-cover">${icon(TYPE_ICON[w.type])}</div>`}
    <div class="pc-b"><div class="pc-t">${esc(w.title)}</div>
      <div class="pc-m">${icon(TYPE_ICON[w.type])}${esc(pi.label || VERB[w.type].active)}</div>
      ${touched ? `<div class="pc-s">Last updated ${timeAgo(touched)}</div>` : ''}
      <button class="pc-act" onclick="event.stopPropagation();quickAction('${id}')">${icon('plus')}${esc(quickActionLabel(w))}</button></div>
    ${pi.bar ? ring(pi.pct) : ''}${hasNewEpisode(w) ? '<span class="newdot">New episode</span>' : ''}</div>`;
}
function chipRow(opts, cur, fn, cls = '') {
  return `<div class="chips ${cls}">` + opts.map(([v, label, n, ic]) =>
    `<button class="${cur === v ? 'on' : ''}" onclick="${fn}('${v}')">${ic ? icon(ic) : ''}${label}${n != null ? ` <span class="k">${n}</span>` : ''}</button>`).join('') + `</div>`;
}
function typeOpts(list) {
  const c = {}; list.forEach(w => { c[w.type] = (c[w.type] || 0) + 1; });
  return [['all', 'All', list.length], ...Object.keys(TYPES).filter(t => c[t]).map(t => [t, TYPE_PL[t], c[t], TYPE_ICON[t]])];
}
const byRank = (a, b) => (a.rank || 0) - (b.rank || 0) || (a.createdAt || '').localeCompare(b.createdAt || '');
const byTouched = (a, b) => (b.progAt || b.updatedAt || '').localeCompare(a.progAt || a.updatedAt || '');

/* ================= wishlist helpers ================= */
function wishSplit(list) {
  const out = [], soon = [];
  list.forEach(w => { const ri = releaseInfo(w); (ri.soon ? soon : out).push({ w, ri }); });
  out.sort((a, b) => (b.ri.fresh ? 1 : 0) - (a.ri.fresh ? 1 : 0) || byRank(a.w, b.w));
  soon.sort((a, b) => a.ri.sort.localeCompare(b.ri.sort) || a.w.title.localeCompare(b.w.title));
  return { out: out.map(x => x.w), soon };
}
function relGroup(ri) {
  if (ri.sort === '9999-12-31') return 'No date yet';
  if (ri.exact && ri.days <= 31) return 'Next 30 days';
  const y = ri.sort.slice(0, 4);
  return y === today().slice(0, 4) ? 'Later this year' : y;
}
function relCount(ri) {
  if (ri.exact) return { txt: ri.days === 1 ? 'tomorrow' : `in ${ri.days} days`, cls: ri.days <= 31 ? 'near' : '' };
  if (ri.sort === '9999-12-31') return { txt: 'TBA', cls: 'tba' };
  const m = Math.max(1, Math.round(daysBetween(today(), ri.sort) / 30.4));
  return { txt: m >= 12 ? `~${Math.round(m / 12 * 10) / 10} yr` : `~${m} mo`, cls: '' };
}
function relRow(x, i) {
  const { w, ri } = x, id = jsq(w.id), c = relCount(ri);
  const sub = [w.platform || (w.platforms || []).slice(0, 3).join(', ') || w.creator, ...(w.lists || []).slice(0, 1)].filter(Boolean).map(esc).join(' · ');
  return `<div class="rel" style="--i:${i % 20};${tc(w)}" role="link" tabindex="0" onclick="openWork('${id}')" onkeydown="keyOpen(event,'${id}')">
    ${w.cover ? `<img class="rc" src="${esc(w.cover)}" alt="" loading="lazy" onerror="coverFail(this)">` : `<div class="rc">${icon(TYPE_ICON[w.type])}</div>`}
    <div class="rb"><div class="rt">${esc(w.title)}</div><div class="rm">${icon(TYPE_ICON[w.type])}${TYPES[w.type]}${sub ? ' · ' + sub : ''}</div></div>
    <div class="rd"><div class="d1">${ri.sort === '9999-12-31' && /^tba$/i.test(ri.label) ? 'Not announced' : esc(ri.label)}</div>${ri.exact ? `<div class="d2">${new Date(w.meta.release + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long' })}</div>` : ''}</div>
    <span class="cnt ${c.cls}">${c.txt}</span></div>`;
}

/* ================= home ================= */
function greeting() {
  const h = new Date().getHours(), part = h < 5 ? 'evening' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
  const name = ((S.user && S.user.displayName) || '').split(' ')[0];
  return `Good ${part}${name ? `, <em>${esc(name)}</em>` : ''}`;
}
function viewHome() {
  const works = allWorks();
  if (!works.length) {
    return emptyBox('library', 'Your shelf is empty', "Log the film you watched last night, the game you're playing, the book on your nightstand. Or bring your history in from Letterboxd or Goodreads.",
      `<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button class="btn primary" onclick="openAdd()">${icon('plus')}Log something</button><button class="btn ghost" onclick="go('#/settings')">Import history</button></div>`);
  }
  const t = today(), ym = t.slice(0, 7), yr = t.slice(0, 4);
  const fin = allLogs().filter(l => (l.kind === 'done' || l.kind === 'again') && S.works.has(l.workId));
  const finM = fin.filter(l => (l.date || '').startsWith(ym)).length, finY = fin.filter(l => (l.date || '').startsWith(yr)).length;
  const rated = allLogs().filter(l => l.rating > 0 && (l.date || '').startsWith(yr));
  const avg = rated.length ? (rated.reduce((s, l) => s + l.rating, 0) / rated.length).toFixed(1) : '';
  const act = works.filter(w => w.status === 'active').sort(byTouched);
  const wish = wishSplit(works.filter(w => w.status === 'watchlist'));
  const soonMonth = wish.soon.filter(x => x.ri.exact && x.ri.days <= 31).length;
  const recent = works.filter(w => w.status === 'done' && w.finished).sort((a, b) => b.finished.localeCompare(a.finished)).slice(0, 14);
  const lastLog = allLogs().sort(byLogOrder)[0];
  const summary = [act.length ? `${act.length} in progress` : '', wish.out.length + wish.soon.length ? `${wish.out.length + wish.soon.length} on your wishlist` : '',
    soonMonth ? `${soonMonth} coming out in the next month` : '', lastLog ? `last logged ${timeAgo(lastLog.date)}` : ''].filter(Boolean).join(' · ');
  const metric = (ic, label, val, sub, href, i) => `<div class="metric rise" style="--i:${i}" role="link" tabindex="0" onclick="go('${href}')">
    <div class="mh">${icon(ic)}${label}</div><div class="mv">${val}</div><div class="ms">${sub}</div></div>`;
  let h = `<div class="hello rise"><h1>${greeting()}</h1><p>${summary || 'Here is where everything stands.'}</p></div>
    <div class="metrics">
      ${metric('check', 'This month', `<span data-count="${finM}">${finM}</span>`, `finished in ${MONTHS[+ym.slice(5) - 1]}`, '#/diary', 0)}
      ${metric('trophy', 'This year', `<span data-count="${finY}">${finY}</span>`, `finished in ${yr}`, '#/stats', 1)}
      ${metric('star', 'Average rating', avg ? `<span data-count="${avg}">${avg}</span><small>/ 5</small>` : '—', rated.length ? `from ${rated.length} ${rated.length === 1 ? 'rating' : 'ratings'} in ${yr}` : `no ratings in ${yr} yet`, '#/stats', 2)}
      ${metric('wish', 'Wishlist', `<span data-count="${wish.out.length + wish.soon.length}">${wish.out.length + wish.soon.length}</span>`, wish.soon.length ? `${wish.soon.length} not out yet` : 'all out now', '#/wishlist', 3)}
    </div>`;
  if (act.length) {
    h += `<section class="sec">${secHead('In progress', act.length, "What you're in the middle of. The button logs your next step.")}
      <div class="pgrid">${act.map(progCard).join('')}</div></section>`;
  }
  const wishN = wish.out.length + wish.soon.length;
  h += `<section class="sec">${secHead('Wishlist', wishN || null, wishN ? 'What you want to get to next. Release dates update on their own.' : '', wishN ? `<button class="linkbtn" onclick="go('#/wishlist')">See all${icon('next')}</button>` : '')}`;
  if (!wishN) h += `<div class="empty-note">Nothing here yet. Add anything you want to play, watch, read or listen to, including games that aren't out yet. <button class="lnk" onclick="openAdd()">Add something</button></div>`;
  if (wish.soon.length) h += `<div class="relgrp">Coming soon</div><div class="rels">${wish.soon.slice(0, 4).map(relRow).join('')}</div>`;
  if (wish.out.length) h += `${wish.soon.length ? '<div class="relgrp" style="margin-top:22px">Out now</div>' : ''}${railOf(wish.out.slice(0, 16).map(tile).join(''))}`;
  h += `</section>`;
  h += recSection('all');
  if (recent.length) {
    h += `<section class="sec">${secHead('Recently finished', null, '', `<button class="linkbtn" onclick="F.status='done';F.sort='finished';go('#/library')">All finished${icon('next')}</button>`)}${railOf(recent.map(tile).join(''))}</section>`;
  }
  return h;
}

/* ================= library ================= */
function filteredWorks() {
  let f = allWorks();
  if (F.type !== 'all') f = f.filter(w => w.type === F.type);
  if (F.list !== 'all') f = f.filter(w => (w.lists || []).includes(F.list));
  if (F.genre !== 'all') f = f.filter(w => (w.genres || []).includes(F.genre));
  const q = normTitle(F.q);
  if (q) {
    const inNotes = new Set(allLogs().filter(l => normTitle(l.note).includes(q)).map(l => l.workId));
    f = f.filter(w => normTitle(`${w.title} ${w.creator || ''}`).includes(q) || inNotes.has(w.id));
  }
  return f;
}
function sortWorks(list, how) {
  const r = list.slice(), upd = (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '');
  if (how === 'rating') r.sort((a, b) => (b.rating || 0) - (a.rating || 0) || upd(a, b));
  else if (how === 'year') r.sort((a, b) => String(b.year || '').localeCompare(String(a.year || '')) || upd(a, b));
  else if (how === 'title') r.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  else if (how === 'finished') r.sort((a, b) => (b.finished || '').localeCompare(a.finished || '') || upd(a, b));
  else r.sort(upd);
  return r;
}
function setLib(k, v) { F[k] = v; render(); }
function refreshLib() { const el = $('lib-body'); if (el) { el.innerHTML = libBody(); requestAnimationFrame(railSync); } }
const SORTS = [['recent', 'Recently updated'], ['finished', 'Recently finished'], ['rating', 'Highest rated'], ['year', 'Release year'], ['title', 'Title A–Z']];

function viewLibrary() {
  const all = allWorks();
  if (!all.length) return viewHome();
  const lists = allLists(), genres = allGenres();
  const base = filteredWorks(), sc = s => base.filter(w => w.status === s).length;
  const statusOpts = [['all', 'Everything', base.length], ['active', 'In progress', sc('active')], ['watchlist', 'Wishlist', sc('watchlist')], ['done', 'Finished', sc('done')], ['dropped', 'Dropped', sc('dropped')]];
  const sel = (id, k, opts, label) => `<div><label for="${id}">${label}</label><select id="${id}" onchange="setLib('${k}',this.value)">` +
    opts.map(([v, l]) => `<option value="${esc(v)}"${F[k] === v ? ' selected' : ''}>${esc(l)}</option>`).join('') + `</select></div>`;
  const active = [
    F.list !== 'all' ? ['list', `List: ${F.list}`] : null,
    F.genre !== 'all' ? ['genre', `Genre: ${F.genre}`] : null,
    F.sort !== 'recent' ? ['sort', `Sorted by ${SORTS.find(s => s[0] === F.sort)[1].toLowerCase()}`] : null,
  ].filter(Boolean);
  return `<div class="phead"><div><h1>Library</h1><p class="lede">Everything you've logged: ${all.length} ${all.length === 1 ? 'title' : 'titles'}, ${S.logs.size} diary entries.</p></div></div>
    <div class="toolbar">
      <div class="search">${icon('search')}<input id="lib-q" type="search" placeholder="Search titles, creators and your notes" value="${esc(F.q)}" oninput="F.q=this.value;refreshLib()" aria-label="Search library"></div>
      ${chipRow(typeOpts(all), F.type, "setLib.bind(null,'type')")}
      <button class="btn ${F.open || active.length ? 'primary' : 'ghost'} sm" onclick="setLib('open',${!F.open})" aria-expanded="${F.open}">${icon('filter')}Filters${active.length ? ` · ${active.length}` : ''}</button>
    </div>
    ${F.open ? `<div class="fpanel">
      ${sel('lib-sort', 'sort', SORTS, 'Sort by')}
      ${lists.length ? sel('lib-list', 'list', [['all', 'All lists'], ...lists.map(l => [l.name, `${l.name} (${l.n})`])], 'List') : ''}
      ${genres.length ? sel('lib-genre', 'genre', [['all', 'All genres'], ...genres.map(g => [g, g])], 'Genre') : ''}</div>` : ''}
    ${active.length ? `<div class="active-f">${active.map(([k, l]) => `<button onclick="setLib('${k}','${k === 'sort' ? 'recent' : 'all'}')" aria-label="Remove filter">${esc(l)}${icon('x')}</button>`).join('')}</div>` : ''}
    ${chipRow(statusOpts, F.status, "setLib.bind(null,'status')", 'status')}
    <div id="lib-body">${libBody()}</div>`;
}
function libBody() {
  let f = filteredWorks();
  if (F.status !== 'all') f = f.filter(w => w.status === F.status);
  if (!f.length) return `<div class="empty-note" style="padding:40px 0">${F.q.trim() ? `Nothing matches "${esc(F.q)}".` : 'Nothing here for this filter yet.'}</div>`;
  if (F.q.trim() || F.status !== 'all') {
    const sorted = F.status === 'watchlist' && F.sort === 'recent' ? f.sort(byRank) : F.status === 'active' && F.sort === 'recent' ? f.sort(byTouched)
      : sortWorks(f, F.sort === 'recent' && F.status === 'done' ? 'finished' : F.sort);
    return `<section class="sec" style="margin-top:22px">${secHead(F.q.trim() ? 'Results' : STATUS_LABEL[F.status], f.length)}<div class="tiles">${sorted.map(tile).join('')}</div></section>`;
  }
  const recent = F.sort === 'recent';
  const act = f.filter(w => w.status === 'active').sort(byTouched);
  const up = f.filter(w => w.status === 'watchlist').sort(byRank);
  const done = sortWorks(f.filter(w => w.status === 'done'), recent ? 'finished' : F.sort);
  const dropped = sortWorks(f.filter(w => w.status === 'dropped'), recent ? 'updated' : F.sort);
  const more = (n, s) => `<button class="linkbtn" onclick="setLib('status','${s}')">See all ${n}${icon('next')}</button>`;
  let h = '';
  if (act.length) h += `<section class="sec">${secHead('In progress', act.length)}<div class="tiles">${act.map(tile).join('')}</div></section>`;
  if (up.length) h += `<section class="sec">${secHead('Wishlist', up.length, '', `<button class="linkbtn" onclick="go('#/wishlist')">Open wishlist${icon('next')}</button>`)}${railOf(up.map(tile).join(''))}</section>`;
  if (done.length) h += `<section class="sec">${secHead('Finished', done.length, '', done.length > 30 ? more(done.length, 'done') : '')}<div class="tiles">${done.slice(0, 30).map(tile).join('')}</div></section>`;
  if (dropped.length) h += `<section class="sec">${secHead('Dropped', dropped.length)}<div class="tiles">${dropped.map(tile).join('')}</div></section>`;
  return h;
}

/* ================= wishlist ================= */
function setWishType(t) { W.type = t; render(); }
function viewWishlist() {
  const all = allWorks().filter(w => w.status === 'watchlist');
  const list = W.type === 'all' ? all : all.filter(w => w.type === W.type);
  const { out, soon } = wishSplit(list);
  let h = `<div class="phead"><div><h1>Wishlist</h1><p class="lede">What you want to play, watch, read and listen to. Titles that aren't out yet count down to their release, and the dates keep themselves up to date.</p></div>
    <div class="acts"><button class="btn ghost sm" onclick="openListImport()">${icon('list')}Add a list</button>${all.length > 1 ? `<button class="btn ghost sm" onclick="openReorder()">${icon('sort')}Reorder</button>` : ''}<button class="btn primary sm" onclick="openAdd()">${icon('plus')}Add</button></div></div>`;
  if (!all.length) {
    return h + emptyBox('wish', 'Your wishlist is empty', 'Add anything you want to get to, including games and films that are only announced. Search for one, or paste a whole list (say, from a spreadsheet).',
      `<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button class="btn primary" onclick="openAdd()">${icon('plus')}Add a title</button><button class="btn ghost" onclick="openListImport()">${icon('list')}Paste a list</button></div>`);
  }
  h += `<div class="toolbar">${chipRow(typeOpts(all), W.type, 'setWishType')}</div>`;
  h += `<section class="sec">${secHead('Out now', out.length, out.length ? 'Released and ready whenever you are, in your order.' : '')}
    ${out.length ? `<div class="tiles">${out.map(tile).join('')}</div>` : '<div class="empty-note">Nothing here is out yet.</div>'}</section>`;
  if (soon.length) {
    let g = '', rows = '';
    soon.forEach((x, i) => { const k = relGroup(x.ri); if (k !== g) { g = k; rows += `<div class="relgrp">${esc(k)}</div>`; } rows += relRow(x, i); });
    h += `<section class="sec">${secHead('Coming soon', soon.length, "Sorted by release date. Exact dates count down; rough ones (\"Summer 2027\") sit where they'll most likely land.")}<div class="rels">${rows}</div></section>`;
  }
  return h;
}

/* ================= title page ================= */
function kindLabel(l, type) {
  return ({ done: VERB[type].done, again: VERB[type].again, started: 'Started', note: 'Note', dropped: 'Dropped',
    season: `Finished season ${l.season || ''}`.trim() })[l.kind] || 'Note';
}
function viewWork(id) {
  const w = S.works.get(id);
  if (!w) return emptyBox('x', 'Not on your shelf', 'This title has been deleted.', `<button class="btn ghost" onclick="go('#/library')">Back to the library</button>`);
  const ls = logsOf(id), m = w.meta || {}, id_ = jsq(w.id), ri = releaseInfo(w);
  const art = w.backdrop || w.cover;
  const facts = [
    w.creator ? `<span>${esc(w.creator)}</span>` : '',
    ri.soon ? `<span>${icon('calendar')}${esc(ri.label)}</span>` : w.year ? `<span>${esc(w.year)}</span>` : '',
    w.type === 'game' && m.len ? `<span>${icon('clock')}${lenTxt(m.len)} to beat</span>` : '',
    m.runtime ? `<span>${icon('clock')}${Math.floor(m.runtime / 60) ? Math.floor(m.runtime / 60) + ' h ' : ''}${m.runtime % 60} min</span>` : '',
    w.type === 'series' && seasonsOf(w).length ? `<span>${seasonsOf(w).length} ${seasonsOf(w).length === 1 ? 'season' : 'seasons'}</span>` : '',
    m.pages ? `<span>${m.pages} pages</span>` : '',
    w.platform ? `<span>${icon('game')}${esc(w.platform)}</span>` : '',
  ].filter(Boolean).join('');
  const pills = [...(w.lists || []).map(l => `<button class="pill list" onclick="F.list='${jsq(l)}';F.status='all';go('#/library')">${esc(l)}</button>`),
    ...(w.genres || []).slice(0, 4).map(g => `<span class="pill">${esc(g)}</span>`)].join('');
  const sb = (s, ic, label) => `<button class="${w.status === s ? 'on' : ''}" onclick="setStatus('${id_}','${s}')" aria-pressed="${w.status === s}">${icon(ic)}${label}</button>`;
  const primary = {
    active: `<button class="btn primary" onclick="openLog('${id_}','done')">${icon('check')}${VERB[w.type].done}</button>`,
    watchlist: ri.soon ? '' : `<button class="btn primary" onclick="startWork('${id_}')">${icon('play')}Start ${w.type === 'book' ? 'reading' : w.type === 'game' ? 'playing' : w.type === 'music' ? 'listening' : 'watching'}</button>`,
    done: `<button class="btn primary" onclick="openLog('${id_}','done')">${icon('refresh')}Log again</button>`,
    dropped: `<button class="btn primary" onclick="startWork('${id_}')">${icon('play')}Pick it back up</button>`,
  }[w.status];
  return `<div class="hero" style="${tc(w)}">
      ${art ? `<div class="hero-bg${w.backdrop ? ' sharp' : ''}" style="background-image:url('${cssUrl(art)}')"></div>` : ''}
      <div class="hero-in">
        ${w.cover ? `<img class="hero-cover" src="${esc(w.cover)}" alt="" onerror="coverFail(this)">` : `<div class="hero-cover">${icon(TYPE_ICON[w.type])}</div>`}
        <div class="hero-t"><button class="linkbtn" style="margin:0 0 10px -8px" onclick="history.length>1?history.back():go('#/')">${icon('back')}Back</button>
          <div class="kind">${icon(TYPE_ICON[w.type])}${TYPES[w.type]}</div>
          <h1>${esc(w.title)}</h1><div class="facts">${facts}</div>${pills ? `<div class="genres">${pills}</div>` : ''}</div></div></div>
    <div class="wbar">
      <div class="statusbar" role="group" aria-label="Status" style="${tc(w)}">${sb('watchlist', 'wish', 'Wishlist')}${sb('active', 'play', 'In progress')}${sb('done', 'check', 'Finished')}${sb('dropped', 'x', 'Dropped')}</div>
      ${w.rating ? `<span class="myrate" onclick="openLog('${id_}','note')" title="Your rating"><span class="s">${starsTxt(w.rating)}</span><b>${fmtRating(w.rating)}</b></span>` : ''}
      <span style="flex:1"></span>
      ${primary || ''}
      <button class="btn ghost" onclick="openLog('${id_}','note')">${icon('note')}Note</button>
      <button class="btn ghost" onclick="openEditor('${id_}')">Edit</button>
      <button class="btn ghost" onclick="openLists('${id_}')">${icon('list')}Lists</button>
    </div>
    <div class="wgrid" style="${tc(w)}">
      <div>${releaseCard(w, ri)}${linkCard(w)}${progressCard(w)}${diaryCard(w, ls)}</div>
      <div>${detailsCard(w, ri)}${providersCard(w)}</div>
    </div>
    <div id="series-sec">${seriesSection(w)}</div>
    <div class="morebar">
      ${ls.some(l => l.note) ? `<button class="btn quiet sm" onclick="copyReview('${id_}')">Copy review as markdown</button>` : ''}
      <button class="btn danger sm" style="margin-left:auto" onclick="deleteWork('${id_}')">${icon('trash')}Delete from shelf</button></div>`;
}
/* "In this series": every entry, oldest first; yours show their status, the rest are one tap from your wishlist. */
function seriesSection(w) {
  const sr = seriesOf(w);
  if (!sr || sr.items.length < 2) return '';
  const all = allWorks();
  window._ser = sr.items;
  let finished = 0;
  const tiles = sr.items.map((it, i) => {
    const ids = [it.id, ...(it.alt || [])];
    const mine = all.find(x => x.type === it.type && x.sid && ids.includes(x.sid)) || findExisting({ ...it, sid: it.id });
    const here = mine && mine.id === w.id || ids.includes(w.sid);
    if (mine && mine.status === 'done') finished++;
    const ri = releaseInfo({ year: it.year, meta: { release: it.release, releaseText: it.releaseText } });
    const art = { ...it, cover: (mine && mine.cover) || it.cover, title: it.title };
    if (mine) {
      const st = mine.status === 'done' ? (mine.rating ? `<span class="st">★ ${fmtRating(mine.rating)}</span>` : '<span class="ok">Finished</span>')
        : `<span class="ok">${STATUS_LABEL[mine.status]}</span>`;
      return `<div class="tile${here ? ' here' : ''}" style="${tc(mine)}">
        <div class="${posterCls(art)}" role="link" tabindex="0" aria-label="${esc(mine.title)}" onclick="openWork('${jsq(mine.id)}')" onkeydown="keyOpen(event,'${jsq(mine.id)}')">${posterArt(art)}
          ${here ? '<span class="tag here">You are here</span>' : ''}</div>
        <div class="cap" onclick="openWork('${jsq(mine.id)}')"><div class="ct" title="${esc(it.title)}">${esc(it.title)}</div><div class="cm">${st}<span>·</span>${esc(it.year || '')}</div></div></div>`;
    }
    return `<div class="tile miss" style="--tc:${TYPE_COLORS[it.type]}">
      <div class="${posterCls(art)}" role="button" tabindex="0" aria-label="${esc(it.title)}: log or add" onclick="openSeriesItem(${i})" onkeydown="if(event.key==='Enter'){event.preventDefault();openSeriesItem(${i})}">${posterArt(art)}
        ${ri.soon ? `<span class="tag soon">${icon('calendar')}${esc(ri.count || ri.label)}</span>` : ''}
        <div class="racts"><button class="add" aria-label="Add ${esc(it.title)} to your wishlist" title="Add to wishlist" onclick="event.stopPropagation();seriesAdd(${i})">${icon('plus')}</button></div></div>
      <div class="cap" onclick="openSeriesItem(${i})"><div class="ct" title="${esc(it.title)}">${esc(it.title)}</div><div class="cm">${ri.soon ? esc(ri.label) : `Not ${VERB[it.type].done.toLowerCase()} yet${it.year ? ` <span>·</span>${esc(it.year)}` : ''}`}</div></div></div>`;
  });
  const n = sr.items.length;
  return `<section class="sec">${secHead('In this series', null, `${esc(sr.name)} · you've finished ${finished} of ${n}`)}${railOf(tiles.join(''))}</section>`;
}
function releaseCard(w, ri) {
  if (!ri.soon) return '';
  const big = ri.exact ? `<div class="big" data-count="${ri.days}">${ri.days}</div><div class="sub2">${ri.days === 1 ? 'day' : 'days'} until ${esc(ri.label)}</div>`
    : `<div class="big" style="font-size:30px">${esc(ri.label)}</div><div class="sub2">${ri.sort === '9999-12-31' ? 'No release date announced yet' : 'Expected release, no exact day yet'}</div>`;
  return `<div class="card relcard" style="--i:0">${big}<div class="prog-meta">${(w.meta || {}).releaseManual ? 'You set this date. Edit to change it.' : 'Updates by itself as the date firms up.'}</div></div>`;
}
function detailsCard(w, ri) {
  const m = w.meta || {};
  const rows = [
    ['Type', TYPES[w.type]],
    w.creator ? [{ movie: 'Director', series: 'Created by', game: 'Studio', book: 'Author', music: 'Artist' }[w.type] || 'Creator', esc(w.creator)] : null,
    ri.soon ? ['Release', esc(ri.label)] : m.release ? ['Released', fmtDate(m.release)] : w.year ? ['Year', esc(w.year)] : null,
    w.type === 'game' && m.len ? ['Length', `${lenTxt(m.len)}${m.lenAuto && (m.lenRush || m.lenFull) ? `<div class="muted" style="font-size:12.5px">${[m.lenRush ? `${m.lenRush} h rushed` : '', m.lenFull ? `${m.lenFull} h for 100%` : ''].filter(Boolean).join(' · ')}</div>` : ''}`] : null,
    (w.platforms || []).length ? ['Platforms', w.platforms.map(esc).join(', ')] : null,
    m.showStatus ? ['Status', esc(m.showStatus)] : null,
    w.started ? ['Started', fmtDate(w.started)] : null,
    w.finished ? ['Finished', fmtDate(w.finished)] : null,
    w.createdAt ? ['Added', fmtDate(w.createdAt.slice(0, 10))] : null,
  ].filter(Boolean);
  return `<div class="card" style="--i:1"><h4>Details</h4><dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`;
}
function linkCard(w) {
  if (w.sid || !['movie', 'series', 'game', 'book'].includes(w.type)) return '';
  const what = { movie: 'where to watch it', series: 'episode tracking and where to watch it', game: 'platforms, box art and release dates', book: 'page counts' }[w.type];
  return `<div class="card"><h4>${icon('search')}Not linked yet</h4><div class="prog-meta" style="margin-top:0">Link this title to its database entry to get ${what}.</div>
    <div style="margin-top:12px"><button class="btn primary sm" onclick="linkWork('${jsq(w.id)}')">Find it</button></div></div>`;
}
function progressCard(w) {
  const id = jsq(w.id), p = w.prog || {}, m = w.meta || {}, pi = progressInfo(w);
  if (w.status === 'watchlist' && !p.s && !p.pages && !p.hours) return '';
  const bar = pi.bar ? `<div class="pbar"><i style="width:${Math.round(clamp(pi.pct, 0, 1) * 100)}%"></i></div>` : '';
  if (w.type === 'series' && seasonsOf(w).length) {
    const se = seasonsOf(w), cur = se.find(x => x.n === p.s) || se[0], nxt = nextEpOf(w);
    const aired = airedCount(w), seen = watchedCount(w);
    const upcoming = m.nextEp ? ` · Next: S${m.nextEp.s} E${m.nextEp.e}${m.nextEp.date ? ' on ' + fmtDate(m.nextEp.date) : ''}` : /ended|canceled/i.test(m.showStatus || '') ? ' · Series has ended' : '';
    return `<div class="card"><h4>${icon('series')}Progress <small>${esc(pi.label)}</small></h4>
      <div class="prog-row">
        <select id="p-s" aria-label="Season" onchange="setEpisode('${id}',+this.value,0)">${se.map(x => `<option value="${x.n}"${x.n === cur.n ? ' selected' : ''}>Season ${x.n}</option>`).join('')}</select>
        <select id="p-e" aria-label="Episode" onchange="setEpisode('${id}',+$('p-s').value,+this.value)">${Array.from({ length: cur.eps + 1 }, (_, i) =>
          `<option value="${i}"${p.s === cur.n && (p.e || 0) === i ? ' selected' : ''}>${i ? 'Episode ' + i : 'Not started'}</option>`).join('')}</select>
        ${nxt ? `<button class="btn primary sm" onclick="nextEpisode('${id}')">${icon('check')}Watched S${nxt.s} E${nxt.e}</button>` : `<span class="muted">You're caught up</span>`}
      </div>${bar}<div class="prog-meta">${seen} of ${aired} aired episodes watched${upcoming}</div></div>`;
  }
  if (w.type === 'book') {
    return `<div class="card"><h4>${icon('book')}Progress <small>${esc(pi.label)}</small></h4><div class="prog-row">
      <label class="muted" for="p-pages">Page</label><input id="p-pages" type="number" inputmode="numeric" min="0" value="${p.pages || ''}">
      <span class="muted">of</span><input id="p-total" type="number" inputmode="numeric" min="0" value="${m.pages || ''}" placeholder="total" aria-label="Total pages">
      <button class="btn primary sm" onclick="savePages('${id}')">Update</button></div>${bar}</div>`;
  }
  if (w.type === 'game') {
    return `<div class="card"><h4>${icon('clock')}Time played <small>${esc(pi.label)}</small></h4><div class="prog-row">
      <button class="btn ghost sm" onclick="addHours('${id}',0.5)">+30 min</button><button class="btn ghost sm" onclick="addHours('${id}',1)">+1 h</button><button class="btn ghost sm" onclick="addHours('${id}',2)">+2 h</button>
      <input id="p-hours" type="number" inputmode="decimal" min="0" step="0.5" value="${p.hours || ''}" aria-label="Hours played" placeholder="hours">
      <input id="p-len" type="number" inputmode="decimal" min="0" value="${m.len || ''}" aria-label="Expected length in hours" placeholder="length (h)">
      <button class="btn primary sm" onclick="saveHours('${id}')">Save</button></div>${bar}
      ${m.len ? `<div class="prog-meta">${m.lenAuto ? `${lenTxt(m.len)} is how long players typically take (IGDB). Type your own length to override it.` : 'You set this length yourself.'}</div>` : ''}</div>`;
  }
  return p.text ? `<div class="card"><h4>Progress</h4><div class="prog-meta" style="margin-top:0">${esc(p.text)}</div></div>` : '';
}
function providersCard(w) {
  if (!(w.type === 'movie' || w.type === 'series') || !/^\d+$/.test(w.sid || '') || releaseInfo(w).soon) return '';
  const d = w.providers && w.providers.data;
  if (!d) return `<div class="card"><h4>${icon('eye')}Where to watch <small>Hungary</small></h4><div class="muted">Checking…</div></div>`;
  const grp = (label, a) => a && a.length ? `<div class="prov-sub">${label}</div><div class="provs-row">${a.map(x =>
    `<span class="prov">${x.logo ? `<img src="${esc(x.logo)}" alt="">` : ''}${esc(x.name)}</span>`).join('')}</div>` : '';
  const any = ['flatrate', 'free', 'rent', 'buy'].some(k => (d[k] || []).length);
  return `<div class="card"><h4>${icon('eye')}Where to watch <small>Hungary · JustWatch</small></h4>
    ${any ? grp('Stream', d.flatrate) + grp('Free', d.free) + grp('Rent', d.rent) + grp('Buy', d.buy) : '<div class="muted">Not available to stream, rent or buy in Hungary right now.</div>'}
    ${d.link ? `<div class="prov-sub"><a href="${esc(safeUrl(d.link))}" target="_blank" rel="noopener">All options on TMDB / JustWatch</a></div>` : ''}</div>`;
}
function diaryCard(w, ls) {
  const rows = ls.map(l => `<div class="dlog"><div class="dh"><span class="dk">${esc(kindLabel(l, w.type))}</span><span>${fmtDate(l.date)}</span>
      ${l.rating ? `<span class="dst">${starsTxt(l.rating)} ${fmtRating(l.rating)}</span>` : ''}<button class="de" onclick="openLogEdit('${jsq(l.id)}')">Edit</button></div>
    ${l.note ? `<div class="dr">${esc(l.note)}</div>` : ''}</div>`).join('');
  return `<div class="card" style="--i:2"><h4>${icon('diary')}Diary <small>${ls.length} ${ls.length === 1 ? 'entry' : 'entries'}</small></h4>
    ${rows ? `<div class="tlw">${rows}</div>` : `<div class="muted">No diary entries yet. Log it whenever you watch, play, read or listen.</div>`}</div>`;
}

/* ================= diary ================= */
function setJournalType(t) { J.type = t; render(); }
function refreshJournal() { const el = $('jr-body'); if (el) el.innerHTML = journalBody(); }
function viewJournal() {
  const ws = allLogs().filter(l => S.works.has(l.workId) && l.kind !== 'started').map(l => S.works.get(l.workId));
  return `<div class="phead"><div><h1>Diary</h1><p class="lede">Everything you've logged, newest first, with your ratings and thoughts.</p></div></div>
    <div class="toolbar"><div class="search">${icon('search')}<input id="jr-q" type="search" placeholder="Search your diary and reviews" value="${esc(J.q)}" oninput="J.q=this.value;J.all=false;refreshJournal()" aria-label="Search diary"></div>
    ${chipRow(typeOpts(ws).map(o => [o[0], o[1], null, o[3]]), J.type, 'setJournalType')}</div>
    <div id="jr-body" style="max-width:860px">${journalBody()}</div>`;
}
function highlight(text, raw) {
  const t = esc(text), q = String(raw || '').trim();
  if (!q) return t;
  const re = new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return t.replace(re, m => `<mark>${m}</mark>`);
}
function journalBody() {
  const q = normTitle(J.q);
  let ls = allLogs().filter(l => S.works.has(l.workId) && l.kind !== 'started');
  if (J.type !== 'all') ls = ls.filter(l => S.works.get(l.workId).type === J.type);
  if (q) ls = ls.filter(l => { const w = S.works.get(l.workId); return normTitle(l.note).includes(q) || normTitle(`${w.title} ${w.creator || ''}`).includes(q); });
  ls.sort(byLogOrder);
  if (!ls.length) return q ? `<div class="empty-note" style="padding:40px 0">No entries match "${esc(J.q)}".</div>`
    : emptyBox('diary', 'Your diary is empty', 'Every time you log something it lands here, dated, with your rating and thoughts.');
  const cap = J.all ? ls.length : 150;
  let h = '', month = '';
  ls.slice(0, cap).forEach((l, i) => {
    const w = S.works.get(l.workId), mk = (l.date || '').slice(0, 7), d = l.date ? new Date(l.date + 'T00:00:00') : null;
    if (mk !== month) { month = mk; h += `<h2 class="month">${mk ? monthLabel(mk) : 'Undated'}</h2>`; }
    h += `<div class="tl-entry" style="--i:${i % 12};${tc(w)}" role="link" tabindex="0" aria-label="${esc(w.title)}" onclick="openWork('${jsq(w.id)}')" onkeydown="keyOpen(event,'${jsq(w.id)}')">
      <div class="tl-day">${d ? `<b>${d.getDate()}</b><span>${d.toLocaleDateString('en-GB', { weekday: 'short' })}</span>` : ''}</div>
      ${w.cover ? `<img src="${esc(w.cover)}" alt="" loading="lazy" onerror="coverFail(this)">` : '<div class="ph"></div>'}
      <div style="min-width:0"><div class="tl-t">${esc(w.title)}</div>
        <div class="tl-d">${icon(TYPE_ICON[w.type])}${esc(kindLabel(l, w.type))}${w.creator ? ` · ${esc(w.creator)}` : ''}${l.rating ? ` · <span class="st">${starsTxt(l.rating)} ${fmtRating(l.rating)}</span>` : ''}</div>
        ${l.note ? `<div class="tl-x">${highlight(l.note, J.q)}</div>` : ''}</div></div>`;
  });
  if (ls.length > cap) h += `<div style="text-align:center;margin-top:24px"><button class="btn ghost" onclick="J.all=true;refreshJournal()">Show all ${ls.length} entries</button></div>`;
  return h;
}

/* ================= stats ================= */
function statsYears() {
  const ys = new Set(allLogs().map(l => (l.date || '').slice(0, 4)).filter(y => /^\d{4}$/.test(y)));
  ys.add(String(new Date().getFullYear()));
  return [...ys].sort((a, b) => b.localeCompare(a));
}
function yearData(yr) {
  yr = String(yr);
  const inYr = allLogs().filter(l => (l.date || '').startsWith(yr) && S.works.has(l.workId));
  const fin = inYr.filter(l => l.kind === 'done' || l.kind === 'again');
  const rated = inYr.filter(l => l.rating > 0);
  const avg = rated.length ? (rated.reduce((s, l) => s + l.rating, 0) / rated.length).toFixed(1) : '—';
  const mc = Array(12).fill(0);
  fin.forEach(l => { const m = +l.date.slice(5, 7) - 1; if (m >= 0 && m < 12) mc[m]++; });
  const finWorks = [...new Set(fin.map(l => l.workId))].map(id => S.works.get(id));
  const byType = Object.keys(TYPES).map(t => ({ t, n: fin.filter(l => S.works.get(l.workId).type === t).length })).filter(x => x.n);
  const gc = {};
  finWorks.forEach(w => (w.genres || []).forEach(g => { gc[g] = (gc[g] || 0) + 1; }));
  const genres = Object.entries(gc).map(([g, n]) => ({ g, n })).sort((a, b) => b.n - a.n);
  const filmMin = fin.filter(l => S.works.get(l.workId).type === 'movie').reduce((s, l) => s + ((S.works.get(l.workId).meta || {}).runtime || 0), 0);
  const spans = finWorks.filter(w => w.started && w.finished && w.finished >= w.started && w.finished.startsWith(yr)).map(w => daysBetween(w.started, w.finished));
  const topRated = [...new Map(rated.slice().sort((a, b) => b.rating - a.rating).map(l => [l.workId, S.works.get(l.workId)])).values()];
  const busy = Math.max(...mc) ? MONTHS[mc.indexOf(Math.max(...mc))] : '';
  const perDay = {}; inYr.forEach(l => { perDay[l.date] = (perDay[l.date] || 0) + 1; });
  return { yr, inYr, fin, rated, avg, mc, byType, genres, filmHours: Math.round(filmMin / 60), spans, topRated, busy, perDay, rewatches: fin.filter(l => l.kind === 'again').length };
}
function barRows(rows, max) {
  return rows.map((x, i) => `<div class="bar-row" role="button" tabindex="0" onclick="${x.on}"><div class="bl">${x.ic ? icon(x.ic) : ''}${esc(x.label)}</div><div class="bt"><div class="bar" style="background:${x.color || 'var(--acc)'};width:${Math.round(x.n / max * 100)}%;animation-delay:${i * 50}ms"></div></div><div class="bn">${x.n}</div></div>`).join('');
}
function heatmap(d) {
  const start = new Date(+d.yr, 0, 1), end = new Date(+d.yr, 11, 31), t = today();
  let cells = '';
  for (let i = 0; i < (start.getDay() + 6) % 7; i++) cells += '<i class="fut"></i>';
  for (let x = new Date(start); x <= end; x.setDate(x.getDate() + 1)) {
    const k = isoDay(x), n = d.perDay[k] || 0;
    cells += `<i class="${k > t ? 'fut' : n ? 'l' + Math.min(4, n) : ''}"${n ? ` data-d="${k}"` : ''} title="${fmtDate(k)}: ${n} ${n === 1 ? 'entry' : 'entries'}"></i>`;
  }
  return `<div class="heat" onclick="if(event.target.dataset.d)statsDrill('day',event.target.dataset.d)">${cells}</div><div class="heat-legend">Less <i style="background:var(--bg3)"></i><i class="l1" style="background:rgba(143,124,255,.3)"></i><i style="background:rgba(143,124,255,.55)"></i><i style="background:rgba(143,124,255,.8)"></i><i style="background:var(--acc2)"></i> More
    <span style="margin-left:auto">${Object.keys(d.perDay).length} active days</span></div>`;
}
function viewStats() {
  const d = yearData(statsYear), isCur = d.yr === String(new Date().getFullYear());
  _sd = d;
  const busyM = d.busy ? MONTHS.indexOf(d.busy) : -1;
  const cards = [
    [d.fin.length, isCur ? 'finished this year' : 'finished in ' + d.yr, d.rewatches ? `${d.rewatches} of them again` : '', "statsDrill('fin')"],
    [d.avg, 'average rating', '', "statsDrill('rated')"],
    [Object.keys(d.perDay).length, 'days with a diary entry', '', "statsDrill('all')"],
    [d.filmHours || '—', 'hours of film', '', "statsDrill('film')"],
    [d.busy ? d.busy.slice(0, 3) : '—', 'busiest month', '', busyM >= 0 ? `statsDrill('month',${busyM})` : ''],
    [d.spans.length ? Math.round(d.spans.reduce((a, b) => a + b, 0) / d.spans.length) : '—', 'days from start to finish, on average', '', "statsDrill('span')"],
  ];
  const mmax = Math.max(1, ...d.mc);
  const bins = Array(10).fill(0); d.rated.forEach(l => { bins[clamp(Math.round(l.rating * 2) - 1, 0, 9)]++; });
  const bmax = Math.max(1, ...bins);
  const num = v => /^\d+(\.\d+)?$/.test(String(v)) ? `<span data-count="${v}">${v}</span>` : esc(v);
  return `<div class="phead"><div><h1>Stats</h1><p class="lede">How your ${esc(d.yr)} is going, from your diary.</p></div>
      <div class="acts"><select aria-label="Year" onchange="statsYear=+this.value;render()" style="width:auto">${statsYears().map(y => `<option value="${y}"${y === d.yr ? ' selected' : ''}>${y}</option>`).join('')}</select>
      ${d.fin.length ? `<button class="btn primary" onclick="go('#/wrapped/${d.yr}')">${icon('trophy')}${d.yr} Wrapped</button>` : ''}</div></div>
    <div class="stats-grid">${cards.map((c, i) => `<div class="stat${c[3] && c[0] !== '—' && c[0] !== 0 ? ' click' : ''}" ${c[3] && c[0] !== '—' && c[0] !== 0 ? `role="button" tabindex="0" onclick="${c[3]}"` : ''}><div class="n">${num(c[0])}</div><div class="l">${c[1]}${c[2] ? ` · ${c[2]}` : ''}</div></div>`).join('')}</div>
    <div class="panels">
      <div class="panel wide" style="--i:0"><h3>Activity <small>every diary entry in ${esc(d.yr)}</small></h3>${heatmap(d)}</div>
      <div class="panel" style="--i:1"><h3>Finished by month</h3><div class="mbars">${d.mc.map((n, i) =>
        `<div class="mb${n ? ' click' : ''}" title="${MONTHS[i]}: ${n}"${n ? ` onclick="statsDrill('month',${i})"` : ''}><b>${n || ''}</b><i class="${n ? '' : 'z'}" style="--i:${i};height:${n ? Math.max(6, Math.round(n / mmax * 100)) : 3}%"></i><span>${MONTHS[i][0]}</span></div>`).join('')}</div></div>
      <div class="panel" style="--i:2"><h3>Your ratings <small>${d.rated.length} in ${esc(d.yr)}</small></h3>${d.rated.length ? `<div class="mbars">${bins.map((n, i) =>
        `<div class="mb${n ? ' click' : ''}" title="${(i + 1) / 2} stars: ${n}"${n ? ` onclick="statsDrill('rating',${(i + 1) / 2})"` : ''}><b>${n || ''}</b><i class="${n ? '' : 'z'}" style="--i:${i};height:${n ? Math.max(6, Math.round(n / bmax * 100)) : 3}%;${n ? 'background:linear-gradient(180deg,#ffd98a,#e0a83a)' : ''}"></i><span>${i % 2 ? (i + 1) / 2 + '★' : '½'}</span></div>`).join('')}</div>` : '<div class="muted">No ratings yet this year.</div>'}</div>
      ${d.byType.length ? `<div class="panel" style="--i:3"><h3>By type <small>finished</small></h3>${barRows(d.byType.map(x => ({ label: TYPE_PL[x.t], n: x.n, color: TYPE_COLORS[x.t], ic: TYPE_ICON[x.t], on: `statsDrill('type','${x.t}')` })), Math.max(1, ...d.byType.map(x => x.n)))}</div>` : ''}
      ${d.genres.length ? `<div class="panel" style="--i:4"><h3>Top genres <small>finished</small></h3>${barRows(d.genres.slice(0, 7).map(x => ({ label: x.g, n: x.n, on: `statsDrill('genre','${jsq(x.g)}')` })), d.genres[0].n)}</div>` : ''}
    </div>
    ${d.topRated.length ? `<section class="sec">${secHead('Highest rated', null, `in ${esc(d.yr)}`)}<div class="tiles">${d.topRated.slice(0, 7).map(tile).join('')}</div></section>` : ''}
    ${!d.inYr.length ? `<div class="empty-note" style="margin-top:20px">Nothing logged in ${esc(d.yr)} yet.</div>` : ''}`;
}

/* Every number on Stats opens the diary entries (or titles) behind it. */
let _sd = null;
function statsDrill(kind, arg) {
  const d = _sd; if (!d) return;
  const W_ = l => S.works.get(l.workId), byDate = (a, b) => (b.date || '').localeCompare(a.date || '');
  const isFin = l => l.kind === 'done' || l.kind === 'again';
  let title, sub = '', logs = null, rows = null;
  if (kind === 'fin') { title = `Finished in ${d.yr}`; logs = d.fin; }
  else if (kind === 'month') { title = `Finished in ${MONTHS[arg]} ${d.yr}`; logs = d.fin.filter(l => +l.date.slice(5, 7) - 1 === arg); }
  else if (kind === 'rated') { title = `Your ratings in ${d.yr}`; sub = `Average ${d.avg} from ${d.rated.length}`; logs = d.rated.slice().sort((a, b) => b.rating - a.rating || byDate(a, b)); }
  else if (kind === 'rating') { title = `Rated ${fmtRating(arg)} in ${d.yr}`; logs = d.rated.filter(l => Math.round(l.rating * 2) / 2 === arg); }
  else if (kind === 'type') { title = `${TYPE_PL[arg]} finished in ${d.yr}`; logs = d.fin.filter(l => W_(l).type === arg); }
  else if (kind === 'genre') { title = `${arg} in ${d.yr}`; sub = 'Finished titles in this genre'; logs = d.fin.filter(l => (W_(l).genres || []).includes(arg)); }
  else if (kind === 'day') { title = fmtDate(arg); logs = d.inYr.filter(l => l.date === arg); }
  else if (kind === 'all') { title = `Every diary entry in ${d.yr}`; sub = `${d.inYr.length} entries on ${Object.keys(d.perDay).length} days`; logs = d.inYr; }
  else if (kind === 'film') {
    title = `Films in ${d.yr}`; sub = `${d.filmHours} hours in total`;
    logs = d.fin.filter(l => W_(l).type === 'movie');
  } else if (kind === 'span') {
    title = `Start to finish in ${d.yr}`; sub = 'How long each one took you';
    rows = [...new Set(d.fin.map(l => l.workId))].map(id => S.works.get(id))
      .filter(w => w.started && w.finished && w.finished >= w.started && w.finished.startsWith(d.yr))
      .map(w => ({ w, right: `${daysBetween(w.started, w.finished)} days`, line: `${fmtDate(w.started)} → ${fmtDate(w.finished)}` }))
      .sort((a, b) => parseInt(b.right, 10) - parseInt(a.right, 10));
  }
  if (logs) rows = logs.slice().sort(kind === 'rated' ? () => 0 : byDate).map(l => {
    const w = W_(l), m = w.meta || {};
    const right = kind === 'film' && m.runtime ? `${Math.floor(m.runtime / 60)} h ${m.runtime % 60} min` : l.rating ? `<span style="color:var(--star)">★ ${fmtRating(l.rating)}</span>` : '';
    return { w, right, line: `${esc(kindLabel(l, w.type))} · ${fmtDate(l.date)}${l.note ? ` · <span class="muted">“${esc(l.note.length > 60 ? l.note.slice(0, 58) + '…' : l.note)}”</span>` : ''}` };
  });
  rows = rows || [];
  showModal(`${X_BTN}<h3>${esc(title)}</h3>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}
    <div class="results" style="max-height:62vh">${rows.length ? rows.map((r, i) => `<div class="r" role="link" tabindex="0" onclick="closeModal();openWork('${jsq(r.w.id)}')" onkeydown="if(event.key==='Enter'){closeModal();openWork('${jsq(r.w.id)}')}">
      ${r.w.cover ? `<img src="${esc(r.w.cover)}" alt="" loading="lazy" onerror="coverFail(this)">` : `<div class="nopic" style="${tc(r.w)}">${icon(TYPE_ICON[r.w.type])}</div>`}
      <div class="ri"><div class="rt">${esc(r.w.title)}</div><div class="rs">${r.line}</div></div>
      ${r.right ? `<span style="font-size:13px;white-space:nowrap">${r.right}</span>` : ''}</div>`).join('') : '<div class="empty-note">Nothing here.</div>'}</div>`);
}

/* ================= wrapped ================= */
function viewWrapped(yr) {
  const d = yearData(yr);
  const back = `<button class="btn ghost sm" onclick="go('#/stats')">${icon('back')}Stats</button>`;
  if (!d.fin.length) return `${back}<div class="empty-note">Nothing finished in ${esc(d.yr)} yet.</div>`;
  const top = d.topRated[0], art = top ? (top.backdrop || top.cover) : '';
  const typeLine = d.byType.map(x => `${x.n} ${(x.n === 1 ? TYPES[x.t] : TYPE_PL[x.t]).toLowerCase()}`).join(' · ');
  const topNote = top ? (logsOf(top.id).find(l => l.note && (l.date || '').startsWith(d.yr)) || {}).note : '';
  return `<div class="hero" style="padding-top:56px">
      ${art ? `<div class="hero-bg" style="background-image:url('${cssUrl(art)}')"></div>` : ''}
      <div class="hero-in"><div class="hero-t">
        <div class="kind" style="color:var(--acc2)">${icon('trophy')}Your ${esc(d.yr)} on Shelf</div>
        <h1><span data-count="${d.fin.length}">${d.fin.length}</span> ${d.fin.length === 1 ? 'title' : 'titles'} finished</h1>
        <div class="facts"><span>${typeLine}</span>${d.rated.length ? `<span>${icon('star')}${d.avg} average</span>` : ''}</div>
        <div class="wbar" style="margin-top:18px">${back}<button class="btn primary sm" onclick="shareWrapped('${esc(d.yr)}')">${icon('upload')}Save as image</button></div></div></div></div>
    <div class="stats-grid">
      <div class="stat"><div class="n">${d.fin.length}</div><div class="l">finished</div></div>
      <div class="stat" style="--i:1"><div class="n">${d.avg}</div><div class="l">average rating</div></div>
      <div class="stat" style="--i:2"><div class="n">${esc((d.busy || '—').slice(0, 3))}</div><div class="l">busiest month</div></div>
      ${d.filmHours ? `<div class="stat" style="--i:3"><div class="n">${d.filmHours} h</div><div class="l">of film</div></div>` : ''}
      ${d.genres[0] ? `<div class="stat" style="--i:4"><div class="n" style="font-size:21px;line-height:1.3">${esc(d.genres[0].g)}</div><div class="l">favourite genre</div></div>` : ''}
    </div>
    ${d.topRated.length ? `<section class="sec">${secHead('Your podium', null, 'your three highest rated')}<div class="tiles" style="max-width:560px">${d.topRated.slice(0, 3).map(tile).join('')}</div></section>` : ''}
    ${top && topNote ? `<section class="sec">${secHead(`What you said about ${esc(top.title)}`)}<div class="card"><div class="dlog" style="padding:0"><div class="dr" style="margin:0">${esc(topNote)}</div></div></div></section>` : ''}`;
}

/* ================= settings ================= */
function listImportForm() {
  return `<label for="imp-list-txt">Titles, one per line</label>
    <textarea id="imp-list-txt" rows="7" placeholder="Persona 6&#10;Injustice 3 | 2027-05-20&#10;BioShock (remake) | Early 2028"></textarea>
    <p class="hint" style="margin-top:6px">Paste a column straight from a spreadsheet. To set a release date yourself, add it after a <b>|</b>: an exact date (2027-05-20) or words like Summer 2027 or TBA. Otherwise Shelf looks it up.</p>
    <label>They are</label>${segInput('iltype', Object.entries(TYPE_PL), _seg.iltype || 'game')}
    <label for="imp-list-name">Put them on a list <span class="muted">(optional)</span></label><input id="imp-list-name" placeholder="Game Awards 2026">`;
}
function openListImport() {
  showModal(`${X_BTN}<h3>Add a list to your wishlist</h3><p class="sub">Everything goes on your wishlist. You'll see what was found before anything is added, and titles already on your shelf are skipped.</p>
    ${listImportForm()}<div class="mfoot"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="importList()">Find them</button></div>`);
  setTimeout(() => $('imp-list-txt') && $('imp-list-txt').focus(), 60);
}
function viewSettings() {
  const miss = allWorks().filter(needsBackfill).length;
  const lists = allLists();
  const card = (i, ic, title, body) => `<div class="set-card" style="--i:${i}"><h3>${icon(ic)}${title}</h3>${body}</div>`;
  return `<div style="max-width:780px"><div class="phead"><div><h1>Settings</h1><p class="lede">Imports, lists, backups and where the data comes from.</p></div></div>
  ${card(0, 'eye', 'Account', `<p>${S.mode === 'demo' ? 'You are looking at the demo: a sample library that lives only in this tab. Change anything you like; a reload puts it back. <a href="/">Open your own shelf</a>.' : S.mode === 'cloud' ? `Signed in as <span style="color:var(--text)">${esc((S.user && S.user.email) || '')}</span>. Every title and diary entry syncs on its own, so edits from your phone and laptop merge instead of overwriting each other.` : 'Local mode: everything is stored in this browser only.'}</p>
    ${S.mode === 'cloud' ? `<div class="acts"><button class="btn ghost sm" onclick="signOutUser()">Sign out</button></div>` : ''}`)}

  ${card(1, 'wish', 'Add a list to your wishlist', `<p>Paste titles (from a spreadsheet, a "most anticipated" article, anywhere) and Shelf finds each one and adds it to your wishlist, with release dates for the ones that aren't out yet.</p>
    ${listImportForm()}<div class="acts"><button class="btn primary sm" onclick="importList()">Find them</button></div>`)}

  ${card(2, 'upload', 'Import your history', `<p><strong>Letterboxd</strong>: export your data (letterboxd.com → Settings → Import &amp; Export), unzip it, and pick any of <em>diary.csv, watched.csv, ratings.csv, reviews.csv, watchlist.csv</em>. Tags become lists, rewatches become extra diary entries.</p>
    <div class="acts"><button class="btn ghost sm" onclick="$('imp-lb').click()">Choose Letterboxd files</button><input id="imp-lb" type="file" accept=".csv" multiple hidden onchange="importLetterboxd(this)"></div>
    <p style="margin-top:16px"><strong>Goodreads</strong>: My Books → Import and export → Export library, then pick the CSV.</p>
    <div class="acts"><button class="btn ghost sm" onclick="$('imp-gr').click()">Choose Goodreads CSV</button><input id="imp-gr" type="file" accept=".csv" hidden onchange="importGoodreads(this)"></div>
    <p style="margin-top:16px"><strong>Shelf backup</strong>: a JSON export from this app.</p>
    <div class="acts"><button class="btn ghost sm" onclick="$('imp-json').click()">Choose JSON</button><input id="imp-json" type="file" accept=".json" hidden onchange="importJSON(this)"></div>
    <p class="hint">Imports only ever add. Titles already on your shelf keep their status, progress and dates.</p>`)}

  ${card(3, 'refresh', 'Fill in missing details', `<p>Looks up covers, creators, genres, episode lists, page counts, platforms and release dates for titles that are missing them, and links them to their database entry. It only fills blanks. ${miss ? `<span style="color:var(--text)">${miss} ${miss === 1 ? 'title needs' : 'titles need'} attention.</span>` : 'Everything looks complete.'}</p>
    <div class="acts">${miss ? `<button class="btn primary sm" onclick="backfill()">Fill in ${miss} ${miss === 1 ? 'title' : 'titles'}</button>` : `<button class="btn ghost sm" onclick="backfill(null,true)">Re-check everything</button>`}</div>`)}

  ${card(4, 'list', 'Lists', lists.length ? lists.map(l => `<div class="ls-row"><span>${esc(l.name)}</span><span class="muted">${l.n}</span><span class="x">
      <button class="btn ghost sm" onclick="renameList('${jsq(l.name)}')">Rename</button><button class="btn danger sm" onclick="deleteList('${jsq(l.name)}')">Delete</button></span></div>`).join('')
      : '<p>No lists yet. Open any title and use <em>Lists</em> to create one, like "date night" or "comfort rewatches".</p>')}

  ${card(5, 'foryou', 'Suggestions', `<p>"For you" is built from your own ratings: what your favourite titles have in common on TMDB, IGDB, Google Books and Deezer. It runs on this device; nothing about your taste is stored anywhere else. ${(S.cfg.recHide || []).length ? `You've hidden ${S.cfg.recHide.length}.` : ''}</p>
    <div class="acts"><label class="chk"><input type="checkbox" ${S.cfg.recOff ? '' : 'checked'} onchange="toggleRecs(this.checked)"> Show suggestions on Home</label>
      <button class="btn ghost sm" onclick="go('#/foryou')">Open For you</button>
      ${(S.cfg.recHide || []).length ? `<button class="btn ghost sm" onclick="S.cfg.recHide=[];saveCfg();_rec.clear();render();toast('Hidden suggestions cleared')">Clear hidden</button>` : ''}</div>`)}

  ${card(6, 'upload', 'Backups', `<p>${S.mode === 'cloud' ? `A snapshot of your whole library is saved to the cloud once a day (the last ${BACKUP_KEEP} are kept), plus one taken right before the v2 upgrade.` : 'A snapshot is saved in this browser once a day.'}</p>
    <div id="bk-list" style="margin-top:10px"><span class="muted">Loading…</span></div>
    <div class="acts"><button class="btn ghost sm" onclick="backupNow()">Back up now</button><button class="btn ghost sm" onclick="exportJSON()">Download JSON</button></div>`)}

  ${card(7, 'search', 'Sources', `<p>Films and series: TMDB (where-to-watch data from JustWatch). Games: IGDB, with Steam as a fallback. Books: Google Books, with Open Library as a fallback. Albums: Deezer, then Discogs and iTunes. All lookups go through Shelf's own proxy, so no keys live in the app.</p>`)}

  <p class="muted" style="margin:26px 0 0;font-size:12.5px">Shelf ${APP_VERSION} · ${S.works.size} titles · ${S.logs.size} diary entries · <kbd>Ctrl K</kbd> search · <kbd>N</kbd> log something</p></div>`;
}
async function refreshBackups() {
  const el = $('bk-list'); if (!el) return;
  try {
    const bs = await listBackups();
    el.innerHTML = bs.length ? bs.map(b => `<div class="bk-row"><span>${esc(/^\d{4}-\d{2}-\d{2}$/.test(b.id) ? fmtDate(b.id) : b.id)}</span>
      <span class="muted">${b.works || 0} titles · ${b.logs || 0} entries</span>
      <span class="x"><button class="btn ghost sm" onclick="confirmRestore('${jsq(b.id)}')">Restore</button></span></div>`).join('')
      : '<span class="muted">No backups yet. The first one is made automatically today.</span>';
  } catch (e) { el.innerHTML = '<span class="muted">Backups could not be loaded.</span>'; }
}

/* ================= command palette (Ctrl K) ================= */
let _pal = { items: [], i: 0 };
const PAGES = [['Home', '#/', 'home'], ['Library', '#/library', 'library'], ['Wishlist', '#/wishlist', 'wish'], ['Diary', '#/diary', 'diary'],
  ['Stats', '#/stats', 'stats'], ['For you', '#/foryou', 'foryou'], ['Settings', '#/settings', 'settings']];
function openPalette() {
  if (!S.ready) return;
  showModal(`<div class="pal-in">${icon('search')}<input id="pal-q" placeholder="Search your shelf, jump to a page, or add something" autocomplete="off" spellcheck="false"
      oninput="palDraw()" onkeydown="palKey(event)" aria-label="Search"><kbd>Esc</kbd></div>
    <div class="pal-list" id="pal-list" role="listbox"></div>
    <div class="pal-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span style="margin-left:auto"><kbd>N</kbd> log something</span></div>`, 'pal');
  palDraw();
  setTimeout(() => $('pal-q') && $('pal-q').focus(), 30);
}
function palDraw() {
  const raw = (($('pal-q') || {}).value || '').trim(), q = normTitle(raw), items = [];
  const shut = fn => () => { closeModal(); fn(); };
  if (q) {
    allWorks().filter(w => normTitle(`${w.title} ${w.creator || ''}`).includes(q))
      .sort((a, b) => (normTitle(a.title).startsWith(q) ? 0 : 1) - (normTitle(b.title).startsWith(q) ? 0 : 1) || byTouched(a, b)).slice(0, 7)
      .forEach(w => items.push({ g: 'On your shelf', w, run: shut(() => openWork(w.id)) }));
    items.push({ g: 'Add', ic: 'plus', t: `Find "${raw}" to log or add`, s: 'Searches films, series, games, books and albums', run: () => openAdd(raw) });
  } else {
    allWorks().sort(byTouched).slice(0, 5).forEach(w => items.push({ g: 'Recent', w, run: shut(() => openWork(w.id)) }));
    items.push({ g: 'Actions', ic: 'plus', t: 'Log something', k: 'N', run: () => openAdd() });
    items.push({ g: 'Actions', ic: 'list', t: 'Add a list of titles to your wishlist', run: () => openListImport() });
  }
  PAGES.filter(p => !q || normTitle(p[0]).includes(q)).forEach(p => items.push({ g: 'Go to', ic: p[2], t: p[0], run: shut(() => go(p[1])) }));
  _pal = { items, i: 0 };
  let g = '', h = '';
  items.forEach((it, i) => {
    if (it.g !== g) { g = it.g; h += `<div class="pal-g">${esc(g)}</div>`; }
    const w = it.w;
    const pic = w ? (w.cover ? `<img src="${esc(w.cover)}" alt="" onerror="coverFail(this)">` : `<div class="pi" style="${tc(w)}">${icon(TYPE_ICON[w.type])}</div>`) : `<div class="pi sq">${icon(it.ic)}</div>`;
    const t = w ? esc(w.title) : esc(it.t), s = w ? `${TYPES[w.type]} · ${STATUS_LABEL[w.status]}${w.creator ? ' · ' + esc(w.creator) : ''}` : esc(it.s || '');
    h += `<div class="pal-item${i === 0 ? ' on' : ''}" role="option" data-i="${i}" onmousemove="palSel(${i})" onclick="palRun(${i})">${pic}<div style="min-width:0"><div class="pt">${t}</div>${s ? `<div class="ps">${s}</div>` : ''}</div>${it.k ? `<kbd class="pk">${it.k}</kbd>` : ''}</div>`;
  });
  $('pal-list').innerHTML = h;
}
function palSel(i) {
  if (i === _pal.i) return;
  _pal.i = i;
  document.querySelectorAll('.pal-item').forEach(el => el.classList.toggle('on', +el.dataset.i === i));
  const el = document.querySelector(`.pal-item[data-i="${i}"]`); if (el) el.scrollIntoView({ block: 'nearest' });
}
function palRun(i) { const it = _pal.items[i]; if (it) it.run(); }
function palKey(e) {
  if (e.key === 'ArrowDown') { e.preventDefault(); palSel(Math.min(_pal.items.length - 1, _pal.i + 1)); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); palSel(Math.max(0, _pal.i - 1)); }
  else if (e.key === 'Enter') { e.preventDefault(); palRun(_pal.i); }
}

/* ================= rails (mouse affordances) ================= */
function railSync() {
  document.querySelectorAll('.railwrap').forEach(w => {
    const r = w.querySelector('.rail'); if (!r) return;
    const pad = parseFloat(getComputedStyle(r).paddingLeft) || 0, max = r.scrollWidth - r.clientWidth - 1;
    const l = w.querySelector('.rail-nav.left'), rt = w.querySelector('.rail-nav.right');
    if (l) l.toggleAttribute('data-off', r.scrollLeft <= pad + 2);
    if (rt) rt.toggleAttribute('data-off', r.scrollLeft >= max);
  });
}
