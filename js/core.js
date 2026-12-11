'use strict';
/* Shelf · core — constants, pure helpers and small UI primitives shared by every module. */

const APP_VERSION = '2.1.3';
const WORKER_URL = 'https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev';

const TYPES = { movie: 'Film', series: 'Series', game: 'Game', book: 'Book', music: 'Album' };
const TYPE_PL = { movie: 'Films', series: 'Series', game: 'Games', book: 'Books', music: 'Albums' };
const TYPE_COLORS = { movie: 'var(--movie)', series: 'var(--series)', game: 'var(--game)', book: 'var(--book)', music: 'var(--music)' };
const STATUS_LABEL = { active: 'In progress', watchlist: 'Wishlist', done: 'Finished', dropped: 'Dropped' };
const VERB = {
  movie: { done: 'Watched', active: 'Watching', watchlist: 'Want to watch', again: 'Rewatched' },
  series: { done: 'Watched', active: 'Watching', watchlist: 'Want to watch', again: 'Rewatched' },
  game: { done: 'Played', active: 'Playing', watchlist: 'Want to play', again: 'Replayed' },
  book: { done: 'Read', active: 'Reading', watchlist: 'Want to read', again: 'Reread' },
  music: { done: 'Listened', active: 'On repeat', watchlist: 'Want to listen', again: 'Revisited' },
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PROVIDER_TTL_DAYS = 7;

/* ---------- tiny helpers ---------- */
const $ = id => document.getElementById(id);
/* ?demo: a sample library held in memory only. Nothing is read from or written to the cloud or this browser's storage. */
const DEMO = new URLSearchParams(location.search).has('demo');
const sleep = ms => new Promise(r => setTimeout(r, ms));
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function jsq(s) { return esc(String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")); }
/* URLs from APIs or user edits: only web URLs may become links or images (no javascript:, data: etc.). */
function safeUrl(u) { const s = String(u || '').trim(); return /^https?:\/\//i.test(s) ? s : ''; }
/* For style="background-image:url('…')": HTML-decodes before CSS parses, so quotes, brackets and backslashes are percent-encoded. */
function cssUrl(u) { return esc(safeUrl(u).replace(/['"()\\\s]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
function jparse(s, fallback) { try { const v = JSON.parse(s); return v == null ? fallback : v; } catch (e) { return fallback; } }
function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
function num(v) { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : 0; }

/* Local calendar dates (not UTC): logging at 00:30 in Budapest is still "today". */
function today() { return isoDay(new Date()); }
function isoDay(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function nowIso() { return new Date().toISOString(); }
function fmtDate(day) {
  if (!day) return '';
  const d = new Date(String(day).slice(0, 10) + 'T00:00:00');
  return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}
function fmtShort(day) {
  if (!day) return '';
  const d = new Date(String(day).slice(0, 10) + 'T00:00:00');
  return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
function monthLabel(ym) { const [y, m] = ym.split('-'); return MONTHS[+m - 1] + ' ' + y; }
function daysBetween(a, b) { return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5); }
/* "today", "yesterday", "3 days ago", "2 weeks ago", "4 months ago" */
function timeAgo(day) {
  if (!day) return '';
  const d = daysBetween(String(day).slice(0, 10), today());
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  if (d < 365) return `${Math.round(d / 30)} months ago`;
  const y = Math.round(d / 365); return `${y} ${y === 1 ? 'year' : 'years'} ago`;
}
function ageDays(iso) { return iso ? (Date.now() - new Date(iso).getTime()) / 864e5 : Infinity; }

/* Accent-insensitive matching: NFD splits "ő" into "o" + mark, then marks are dropped,
   so Hungarian titles compare by their letters instead of losing them. */
function fold(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function normTitle(s) { return fold(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim(); }
/* Roman numerals as digits ("Baldur's Gate III" = "Baldur's Gate 3"); a lone "i" or "x" stays a word. */
const ROMAN_NUM = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16 };
function matchTitle(s) {
  return normTitle(String(s || '').replace(/\s*\([^)]*#\s*\d+[^)]*\)\s*$/, '')).split(' ').map(t => ROMAN_NUM[t] || t).join(' ');
}
/* Every key a title can be recognised by, so the same work spelled differently is still the same work:
   - the full title, without a leading "The"                                     "The Last of Us" = "Last of Us"
   - the part before a subtitle, when that part ends in a number or the subtitle
     only names an edition                                      "The Witcher 3: Wild Hunt" = "The Witcher 3"
                                                                "Disco Elysium – The Final Cut" = "Disco Elysium"
   - the initials of a long name ending in a number             "Grand Theft Auto VI" = "GTA 6" = "GTA VI"
   A bare name before a subtitle is NOT a key, so "Dune" never swallows "Dune: Part Two". */
const EDITION_SUB = /^(the )?((digital |special |collectors? |ultimate |deluxe |complete |definitive |enhanced |anniversary |directors? |extended |final |gold |goty |game of the year |remastered )+(edition|cut|version)|remaster(ed)?|goty|game of the year)$/;
const _titleKeys = new Map();
function titleKeys(s) {
  const raw = String(s || '');
  let hit = _titleKeys.get(raw);
  if (!hit) { if (_titleKeys.size > 20000) _titleKeys.clear(); _titleKeys.set(raw, hit = computeTitleKeys(raw)); }
  return hit;
}
function computeTitleKeys(raw) {
  const keys = new Set();
  const add = t => {
    const k = matchTitle(t).replace(/^the /, ''); if (!k) return;
    keys.add(k);
    const words = k.split(' '), last = words[words.length - 1];
    if (/^\d+$/.test(last) && words.length >= 4) keys.add(words.slice(0, -1).map(w => w[0]).join('') + ' ' + last);
  };
  add(raw);
  const m = raw.match(/^(.+?)\s*(?::|\s[-–—]\s)\s*(.+)$/);
  if (m) {
    const base = matchTitle(m[1]);
    if (/\d$/.test(base) || EDITION_SUB.test(matchTitle(m[2]))) add(m[1]);
  }
  const ed = raw.match(/^(.+?)\s+\(?((?:\w+ )*(?:edition|remastered|remaster|goty))\)?$/i);   // "Skyrim Special Edition"
  if (ed && EDITION_SUB.test(matchTitle(ed[2]))) add(ed[1]);
  return [...keys];
}
/* Two years are "the same release" unless they are far apart (dates slip; a remake decades later is a different work). */
function sameRelease(a, b) { return !a || !b || Math.abs(+String(a).slice(0, 4) - +String(b).slice(0, 4)) <= 3; }
/* Same work? They share a title key. When the full titles are identical the years must also agree, which keeps
   same-name remakes apart (Resident Evil 4, 2005 vs 2023); an edition or subtitle match needs no year check
   (Skyrim → Skyrim Special Edition five years later). */
function sameWork(aTitle, aYear, bTitle, bYear) {
  const a = titleKeys(aTitle), b = titleKeys(bTitle);
  if (a[0] && a[0] === b[0]) return sameRelease(aYear, bYear);
  return a.some(k => b.includes(k));
}
function starsTxt(r) { return r ? '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '') : ''; }
function fmtRating(r) { return r ? String(+(+r).toFixed(1)) : ''; }
function hoursTxt(h) { return h ? (h < 10 ? +h.toFixed(1) : Math.round(h)) + ' h' : '0 h'; }

function fetchT(url, ms = 15000, opts = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  return fetch(url, { ...opts, signal: c.signal }).finally(() => clearTimeout(t));
}

/* ---------- toast (optionally with an action, e.g. Undo) ---------- */
function toast(msg, act) {
  const t = $('toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (act ? `<button class="tact" id="toast-act">${esc(act.label)}</button>` : '');
  if (act) $('toast-act').onclick = () => { t.classList.remove('show'); act.fn(); };
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), act ? 7000 : 2600);
}

/* ---------- modal / bottom sheet ---------- */
function showModal(html, cls) { $('modal').className = 'modal' + (cls ? ' ' + cls : ''); $('modal').innerHTML = html; $('overlay').classList.add('show'); }
function closeModal() { $('overlay').classList.remove('show'); $('modal').innerHTML = ''; }
function modalOpen() { return $('overlay').classList.contains('show'); }
const X_BTN = `<button class="xbtn" onclick="closeModal()" aria-label="Close">×</button>`;

/* ---------- tap-to-rate stars (half stars: tap the left half of a star) ---------- */
const _stars = {};
function starsInput(key, v) {
  _stars[key] = +v || 0;
  let h = `<div class="starin" id="si-${key}" role="slider" tabindex="0" aria-label="Rating" aria-valuemin="0" aria-valuemax="5" aria-valuenow="${_stars[key]}" onkeydown="starKey(event,'${key}')">`;
  for (let n = 1; n <= 5; n++) h += `<button type="button" tabindex="-1" aria-hidden="true" class="st${starCls(_stars[key], n)}" onclick="starClick(event,'${key}',${n})">★</button>`;
  return h + `<span class="sv" id="sv-${key}">${fmtRating(_stars[key])}</span></div>`;
}
function starCls(v, n) { return v >= n ? ' full' : v >= n - 0.5 ? ' half' : ''; }
function starPaint(key) {
  const el = $('si-' + key); if (!el) return;
  const v = _stars[key];
  el.querySelectorAll('.st').forEach((s, i) => { s.className = 'st' + starCls(v, i + 1); });
  el.setAttribute('aria-valuenow', v);
  $('sv-' + key).textContent = fmtRating(v);
}
function starClick(ev, key, n) {
  const r = ev.currentTarget.getBoundingClientRect();
  const v = ev.clientX && (ev.clientX - r.left) < r.width / 2 ? n - 0.5 : n;
  _stars[key] = _stars[key] === v ? 0 : v;
  starPaint(key);
}
function starKey(ev, key) {
  const d = { ArrowRight: 0.5, ArrowUp: 0.5, ArrowLeft: -0.5, ArrowDown: -0.5 }[ev.key];
  if (d == null) return;
  ev.preventDefault();
  _stars[key] = clamp((_stars[key] || 0) + d, 0, 5);
  starPaint(key);
}

/* ---------- segmented control ---------- */
const _seg = {};
function segInput(key, options, value, onchange) {
  _seg[key] = value;
  return `<div class="seg" id="seg-${key}" role="radiogroup">` + options.map(([v, label]) =>
    `<button type="button" role="radio" data-v="${esc(v)}" aria-checked="${v === value}" class="${v === value ? 'on' : ''}" onclick="segSet('${key}','${v}');${onchange || ''}">${esc(label)}</button>`).join('') + `</div>`;
}
function segSet(key, v) {
  _seg[key] = v;
  const el = $('seg-' + key); if (!el) return;
  el.querySelectorAll('button').forEach(b => {
    const on = b.dataset.v === v;
    b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
  });
}

/* ---------- release dates (wishlist) ----------
   meta.release = exact day (YYYY-MM-DD); meta.releaseText = the rough wording when that's all there is ("Summer 2027", "Q3 2027", "TBA").
   → { soon, exact, sort, days, label }. Rough dates sort by their likely month; unknown ones sort last. */
const ROUGH_MONTH = { early: 3, q1: 3, spring: 5, h1: 5, q2: 6, mid: 7, summer: 8, q3: 9, h2: 10, fall: 10, autumn: 10, q4: 12, late: 12, winter: 12, holiday: 12 };
function releaseInfo(w) {
  const m = w.meta || {}, t = today();
  if (/^\d{4}-\d{2}-\d{2}$/.test(m.release || '')) {
    const d = daysBetween(t, m.release);
    if (d > 0) return { soon: true, exact: true, sort: m.release, days: d, label: fmtDate(m.release), count: d === 1 ? 'Tomorrow' : `${d} days` };
    return { soon: false, exact: true, sort: m.release, days: d, label: d === 0 ? 'Out today' : d >= -30 ? `Out ${timeAgo(m.release)}` : '', fresh: d >= -30 };
  }
  const txt = String(m.releaseText || '').trim();
  if (txt) {
    const y = (txt.match(/\b(20\d{2})\b/) || [])[1];
    const k = Object.keys(ROUGH_MONTH).find(s => new RegExp('\\b' + s + '\\b', 'i').test(txt));
    const sort = y ? `${y}-${String(k ? ROUGH_MONTH[k] : 12).padStart(2, '0')}-28` : '9999-12-31';
    if (y && sort < t) return { soon: false, label: '' };   // a rough date that has passed: most likely out
    return { soon: true, exact: false, sort, label: txt, count: y ? '' : 'TBA' };
  }
  if (+w.year > new Date().getFullYear()) return { soon: true, exact: false, sort: `${w.year}-12-28`, label: String(w.year), count: '' };
  return { soon: false, label: '' };
}

/* ---------- icons (24px line icons, drawn with currentColor) ---------- */
const ICONS = {
  home: 'M5 12H3l9-9 9 9h-2M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7M10 21v-5a2 2 0 0 1 4 0v5',
  library: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  wish: 'M19.5 12.6 12 20l-7.5-7.4A5 5 0 1 1 12 6a5 5 0 1 1 7.5 6.6z',
  diary: 'M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 4v16M13 8h3M13 12h3',
  stats: 'M3 13h5v7H3zM10 4h5v16h-5zM17 9h5v11h-5z',
  foryou: 'M16 18a2 2 0 0 1 2 2 2 2 0 0 1 2-2 2 2 0 0 1-2-2 2 2 0 0 1-2 2zM16 6a2 2 0 0 1 2 2 2 2 0 0 1 2-2 2 2 0 0 1-2-2 2 2 0 0 1-2 2zM9 18a6 6 0 0 1 6-6 6 6 0 0 1-6-6 6 6 0 0 1-6 6 6 6 0 0 1 6 6z',
  settings: 'M4 6h8M16 6h4M4 12h2M10 12h10M4 18h10M18 18h2M14 4v4M8 10v4M16 16v4',
  search: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-6-6',
  plus: 'M12 5v14M5 12h14',
  movie: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM8 4v16M16 4v16M4 8h4M4 16h4M4 12h16M16 8h4M16 16h4',
  series: 'M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM16 3l-4 4-4-4',
  game: 'M6 8h12a4 4 0 0 1 3.9 4.9l-.9 4a2.4 2.4 0 0 1-4.3.9L15 16H9l-1.7 1.8a2.4 2.4 0 0 1-4.3-.9l-.9-4A4 4 0 0 1 6 8zM8 11v3M6.5 12.5h3M15 12h.01M17 13.5h.01',
  book: 'M3 19a9 9 0 0 1 9 0 9 9 0 0 1 9 0M3 6a9 9 0 0 1 9 0 9 9 0 0 1 9 0M3 6v13M12 6v13M21 6v13',
  music: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM7 12a5 5 0 0 1 5-5M12 17a5 5 0 0 0 5-5',
  star: 'M12 17.8 5.8 21l1.2-6.9-5-4.9 6.9-1L12 2l3.1 6.2 6.9 1-5 4.9 1.2 6.9z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 3',
  check: 'M5 12l5 5L20 7',
  play: 'M7 4v16l13-8z',
  x: 'M18 6 6 18M6 6l12 12',
  filter: 'M4 5h16M7 12h10M10 19h4',
  back: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  calendar: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM16 3v4M8 3v4M4 11h16',
  note: 'M4 20h4L18.5 9.5a2.8 2.8 0 1 0-4-4L4 16v4M13.5 6.5l4 4',
  list: 'M9 6h11M9 12h11M9 18h11M5 6v.01M5 12v.01M5 18v.01',
  trash: 'M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3',
  sort: 'M3 9l4-4 4 4M7 5v14M21 15l-4 4-4-4M17 19V5',
  refresh: 'M20 11A8.1 8.1 0 0 0 4.5 9M4 5v4h4M4 13a8.1 8.1 0 0 0 15.5 2M20 19v-4h-4',
  upload: 'M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2M7 9l5-5 5 5M12 4v12',
  flame: 'M12 12c2-3 0-7-1-8 0 3-1.8 4.7-3 6-1.2 1.3-2 3.2-2 5a6 6 0 1 0 12 0c0-1.5-1-3.9-2-5-1.8 3-2.8 3-4 2z',
  trophy: 'M8 21h8M12 17v4M7 4h10v8a5 5 0 0 1-10 0zM7 9H5a2 2 0 0 1 0-4h2M17 9h2a2 2 0 0 0 0-4h-2',
  pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};
function icon(name, cls = '') { return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name] || ''}"/></svg>`; }
const TYPE_ICON = { movie: 'movie', series: 'series', game: 'game', book: 'book', music: 'music' };

/* ---------- shared SVG ---------- */
const LOGO_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#151726"/>
  <rect x="13" y="17" width="7" height="30" rx="2.5" fill="#8f7cff"/><rect x="22" y="22" width="6" height="25" rx="2.5" fill="#3ddbb8"/>
  <rect x="30" y="14" width="8" height="33" rx="2.5" fill="#c4b8ff"/><rect x="40" y="20" width="6" height="27" rx="2.5" fill="#ff9e6d"/>
  <rect x="45.5" y="21" width="6" height="26" rx="2.5" fill="#ff7eb3" transform="rotate(14 48.5 47)"/>
  <rect x="10" y="47" width="44" height="4" rx="2" fill="#5b4fd6"/></svg>`;
