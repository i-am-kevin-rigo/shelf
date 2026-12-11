'use strict';
/* Shelf · main — boot, Firebase auth gate, global listeners. */

const PROD_HOSTS = ['YOUR-PROJECT.web.app', 'YOUR-PROJECT.firebaseapp.com'];   // plus your own domain, if you add one
const IS_PROD = PROD_HOSTS.includes(location.hostname);
const IS_LOCALHOST = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const LOCAL_ONLY = IS_LOCALHOST && new URLSearchParams(location.search).has('local');
// Firebase web config is public by design; access is enforced by firestore.rules and the Worker.
const FB_CFG = IS_PROD ? {
  apiKey: 'PASTE_YOUR_FIREBASE_API_KEY',
  authDomain: 'YOUR-PROJECT.firebaseapp.com',
  projectId: 'YOUR-PROJECT',
  storageBucket: 'YOUR-PROJECT.firebasestorage.app',
  messagingSenderId: 'PASTE_YOUR_SENDER_ID',
  appId: 'PASTE_YOUR_APP_ID',
} : {
  // A second (dev) project is optional: with only one, paste the same config here.
  apiKey: 'PASTE_YOUR_FIREBASE_API_KEY',
  authDomain: 'YOUR-PROJECT.firebaseapp.com',
  projectId: 'YOUR-PROJECT',
  storageBucket: 'YOUR-PROJECT.firebasestorage.app',
  messagingSenderId: 'PASTE_YOUR_SENDER_ID',
  appId: 'PASTE_YOUR_APP_ID',
};

/* ================= gate ================= */
function showGate(body) { $('gate').style.display = 'flex'; if (body != null) $('gate-body').innerHTML = body; }
function hideGate() { $('gate').style.display = 'none'; }
const SIGNIN_BTN = `<button onclick="signIn()" style="display:inline-flex;align-items:center;gap:12px;background:#fff;color:#1c1c1c;font-size:15px;font-weight:500;padding:13px 26px;border-radius:999px">
  <svg width="19" height="19" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.4 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.4 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.3-2.3 4.3-4.1 5.7l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>
  Sign in with Google</button>`;
const gateMsg = (msg, extra = '') => `<div class="tag">${msg}</div>${extra}`;

function signIn() {
  const p = new firebase.auth.GoogleAuthProvider();
  firebase.auth().signInWithPopup(p).catch(e => {
    if (e && ['auth/popup-blocked', 'auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) firebase.auth().signInWithRedirect(p);
    else showGate(SIGNIN_BTN + `<div style="color:#e26a6a;font-size:13px;margin-top:14px">${esc((e && e.message) || 'Sign-in failed')}</div>`);
  });
}
function signOutUser() { stopCloud(); firebase.auth().signOut(); }
function showPrivate(user) {
  stopCloud();
  showGate(gateMsg(`This Shelf is private.<br>You're signed in as ${esc((user && user.email) || 'an unknown account')}.`,
    `<button class="btn ghost" onclick="firebase.auth().signOut()">Use another account</button>`));
}
function markReady() {
  S.ready = true;
  hideGate();
  render();
  setTimeout(() => { dailyBackup(); backgroundRefresh(); }, 1500);
}

/* ================= boot ================= */
function boot() {
  $('brand-logo').innerHTML = LOGO_SVG; $('brand-logo-m').innerHTML = LOGO_SVG;
  document.querySelectorAll('[data-ic]').forEach(el => { el.outerHTML = icon(el.dataset.ic); });
  $('gate-logo').innerHTML = LOGO_SVG;
  window.addEventListener('hashchange', () => { if (modalOpen()) closeModal(); render(); });
  render();
  if (DEMO) { hideGate(); $('devbadge').textContent = 'DEMO · NOTHING IS SAVED'; $('devbadge').style.display = 'block'; startDemo(); return; }
  if (LOCAL_ONLY) { hideGate(); startLocal(); return; }
  if (typeof firebase === 'undefined') { showGate(gateMsg("Can't reach Shelf right now. Check your connection and reload.")); return; }
  if (!IS_PROD) $('devbadge').style.display = 'block';
  firebase.initializeApp(FB_CFG);
  db = firebase.firestore();
  db.enablePersistence({ synchronizeTabs: true }).catch(e => console.warn('offline cache unavailable:', e && e.code));
  firebase.auth().onAuthStateChanged(u => {
    if (!u) { stopCloud(); showGate(SIGNIN_BTN); return; }
    showGate(gateMsg('Opening your shelf…'));
    startCloud(u).catch(e => {
      console.error(e);
      showGate(gateMsg(`Couldn't open your shelf: ${esc((e && e.message) || 'unknown error')}`, `<button class="btn ghost" onclick="location.reload()">Try again</button>`));
    });
  });
}

/* ================= global listeners ================= */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && modalOpen()) { closeModal(); return; }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (modalOpen()) closeModal(); else openPalette(); return; }
  const tag = ((e.target && e.target.tagName) || '').toLowerCase();
  if (modalOpen() || ['input', 'textarea', 'select'].includes(tag) || e.metaKey || e.ctrlKey || e.altKey || !S.ready) return;
  if (e.key === '/') { e.preventDefault(); const s = $('lib-q') || $('jr-q'); if (s) s.focus(); else openPalette(); }
  else if (e.key === 'n') { e.preventDefault(); openAdd(); }
});
// Rails: hover arrows page them; a vertical wheel over a rail scrolls it sideways.
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('.rail-nav'); if (!b) return;
  const r = b.parentElement.querySelector('.rail'); if (!r) return;
  r.scrollLeft += (b.classList.contains('left') ? -1 : 1) * Math.round(r.clientWidth * 0.8);
  railSync();
});
document.addEventListener('scroll', e => { if (e.target instanceof Element && e.target.matches('.rail')) railSync(); }, true);
window.addEventListener('resize', railSync);
document.addEventListener('wheel', e => {
  const el = e.target && e.target.closest ? e.target.closest('.rail,.chips') : null;
  if (!el || el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
  el.scrollLeft += e.deltaY; e.preventDefault();
}, { passive: false });
if ('serviceWorker' in navigator && !IS_LOCALHOST) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

boot();
