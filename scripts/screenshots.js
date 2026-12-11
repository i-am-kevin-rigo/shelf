/* Captures the README screenshots from the demo library (docs/screenshots/*.jpg).

   Drives headless Microsoft Edge (or Chrome) over the DevTools protocol with Node built-ins only: no packages.
   1. Serve the project:   python -m http.server 5000
   2. Run:                 node scripts/screenshots.js
   Set BROWSER to another Chromium executable, BASE to another URL if needed. */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BROWSER = process.env.BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = process.env.BASE || 'http://localhost:5000/?demo';
const OUT = path.join(__dirname, '..', 'docs', 'screenshots');
const PORT = 9333;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const DESKTOP = { width: 1280, height: 800, deviceScaleFactor: 1.5, mobile: false };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };

/* A few announced games (no art yet) so the wishlist shows its countdowns. Dates are relative to today, so shots stay fresh. */
const UPCOMING = `const ahead = d => { const x = new Date(); x.setDate(x.getDate() + d); return isoDay(x); };
  [['Hollow Knight: Silksong II', { release: ahead(12) }, 'Team Cherry'], ['Ghost of Yotei: Legends', { release: ahead(54) }, 'Sucker Punch'],
   ['The Elder Scrolls VI', { releaseText: 'TBA' }, 'Bethesda'], ['Judas', { releaseText: 'Late ' + (new Date().getFullYear() + 1) }, 'Ghost Story Games']]
  .forEach(([title, meta, creator], i) => { const w = { id: 'up' + i, type: 'game', title, creator, year: '', cover: '', genres: [], status: 'watchlist',
    rank: 900 + i, lists: ['Most anticipated'], platform: '', platforms: ['PC', 'PS5'], prog: {}, meta, createdAt: nowIso(), updatedAt: nowIso() }; S.works.set(w.id, w); });
  render();`;

/* name, viewport, route, optional script run in the page (async, may return nothing) */
const SHOTS = [
  ['home', DESKTOP, '#/', UPCOMING + ' await sleep(1200); window.scrollTo(0, 0);'],
  ['wishlist', DESKTOP, '#/wishlist', UPCOMING + ' await sleep(600); window.scrollTo(0, 380);'],
  ['library', DESKTOP, '#/library', null],
  ['suggestions', DESKTOP, '#/foryou', null],
  ['title', DESKTOP, '#/', `openWork(allWorks().find(w => w.title === 'Severance').id); await sleep(1500);`],
  ['quick-log', DESKTOP, '#/', `openLog(allWorks().find(w => w.title === 'The Zone of Interest').id, 'done');
     _stars.ql = 4.5; starPaint('ql'); $('ql-note').value = 'Unbearable in the quietest possible way. The sound design does all the work.';`],
  ['palette', DESKTOP, '#/library', `openPalette(); $('pal-q').value = 'the'; palDraw();`],
  ['series', DESKTOP, '#/', `openWork(allWorks().find(w => w.title === "Baldur's Gate III").id); await sleep(1500);
     const el = $('series-sec'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 440);`],
  ['journal', DESKTOP, '#/diary', null],
  ['stats', DESKTOP, '#/stats', null],
  ['stats-drill', DESKTOP, '#/stats', `statsDrill('fin');`],
  ['wrapped', DESKTOP, `#/wrapped/${new Date().getFullYear()}`, null],
  ['settings', DESKTOP, '#/settings', `window.scrollTo(0, 0);`],
  ['phone-library', PHONE, '#/', null],
  ['phone-title', PHONE, '#/', `openWork(allWorks().find(w => w.title === 'Severance').id); await sleep(1500); window.scrollTo(0, 300);`],
];

async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { const { res, rej } = waiting.get(m.id); waiting.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; waiting.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  return { send, close: () => ws.close() };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-shots-'));
  const browser = spawn(BROWSER, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
  try {
    let pages;
    for (let i = 0; i < 40 && !pages; i++) {
      try { pages = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).filter(p => p.type === 'page'); } catch (e) { await sleep(250); }
    }
    if (!pages || !pages.length) throw new Error('browser did not start: ' + BROWSER);
    const page = await cdp(pages[0].webSocketDebuggerUrl);
    await page.send('Page.enable');
    // The first capture after a viewport change can come back tiled; take one throwaway frame first.
    await page.send('Emulation.setDeviceMetricsOverride', DESKTOP);
    await page.send('Page.navigate', { url: BASE + '#/' });
    await sleep(2500);
    await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 10 });
    for (const [name, vp, route, script] of SHOTS) {
      await page.send('Emulation.setDeviceMetricsOverride', vp);
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: vp.mobile });
      await page.send('Page.navigate', { url: 'about:blank' });
      await page.send('Page.navigate', { url: BASE + route });
      await sleep(3500);                                   // demo library, cover art, entrance animations
      await page.send('Runtime.evaluate', { expression: `document.getElementById('devbadge').style.display='none'`, awaitPromise: true });
      if (script) {
        const r = await page.send('Runtime.evaluate', { expression: `(async () => { ${script} })()`, awaitPromise: true });
        if (r.exceptionDetails) throw new Error(`${name}: ${r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text}`);
        await sleep(1800);
      }
      const shot = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
      const file = path.join(OUT, name + '.jpg');
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
      console.log(`  ${name.padEnd(14)} ${Math.round(fs.statSync(file).size / 1024)} KB`);
    }
    page.close();
  } finally {
    browser.kill();
    await sleep(500);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* browser may still hold files */ }
  }
}
main().catch(e => { console.error(e.message); process.exit(1); });
