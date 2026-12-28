// Browser checks for /studio/builder/, with real mouse and touch input in Chrome.
// Build and serve the site first, then:
//   node tests/builder.browser.mjs http://127.0.0.1:4317 [screenshot dir]
// PLAYWRIGHT_CORE names the playwright-core package to use (any recent version).
import { createRequire } from 'node:module';
// Set CHROME_PATH to use a Chromium executable instead of installed Chrome.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const base = (process.argv[2] || 'http://127.0.0.1:4317').replace(/\/$/, '');
const shots = process.argv[3];
const URL_ = base + '/studio/builder/';
const H = 2 - Math.SQRT2, L = 1 - Math.SQRT2; // the cup's flap height and step 2's landing x
const errors = [];
let fail = 0;
const check = (label, ok, got = '') => { if (!ok) fail++; console.log(ok ? 'ok  ' : 'FAIL', label, got === '' ? '' : '→ ' + JSON.stringify(got)); };

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, channel: 'chrome', args: ['--no-proxy-server'] });
async function open(opts = {}, url = URL_) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...opts });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  if (url.startsWith(URL_)) await page.waitForSelector('.builder:not([hidden])');
  return page;
}

// Paper coordinates → client pixels, read fresh because the view re-fits after each fold.
const screen = (page, v) => page.evaluate(([x, y]) => {
  const c = document.querySelector('.b-canvas'), p = new DOMPoint(x * 100, -y * 100).matrixTransform(c.getScreenCTM());
  return [p.x, p.y];
}, v);
const state = page => page.evaluate(() => ({
  steps: document.querySelectorAll('.b-strip li').length - 1,
  branches: [...document.querySelectorAll('.b-branches button')].map(b => b.firstChild.textContent + (b.getAttribute('aria-current') ? '*' : '')),
  status: document.querySelector('.b-status').textContent,
  refused: document.querySelector('.b-status').classList.contains('refused'),
  hash: location.hash,
}));
// Compare by what's drawn: the crease pattern lines and the paper polygons.
const drawn = page => page.evaluate(() => [...document.querySelectorAll('.b-pattern line, .b-canvas polygon')]
  .map(e => e.getAttribute('class') + ':' + (e.getAttribute('points') || ['x1', 'y1', 'x2', 'y2'].map(a => e.getAttribute(a)).join(','))).join(' '));
const cupPattern = page => page.evaluate(async () => {
  const m = await import('/assets/js/studio/builder-model.js'), f = await import('/assets/js/studio/flatfold.js');
  const k = st => JSON.stringify(f.creasePattern(st).map(c => [c.t, ...c.a, ...c.b].map(x => (typeof x === 'number' ? +x.toFixed(6) : x))).sort());
  return k(m.build(m.decode(new URLSearchParams(location.hash.slice(1)).get('s')))) === k(m.build(m.starts.cup.ops));
});

// One drag from paper point a to b: mouse, or touch through CDP (touch has no drag in playwright).
async function drag(page, a, b, touch) {
  await page.$eval('.b-canvas', c => { const r = c.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) c.scrollIntoView({ block: 'center', behavior: 'instant' }); });
  const [x0, y0] = await screen(page, a), [x1, y1] = (await screen(page, b)).map((v, i) => v + (i ? -3 : 2)); // a few px off
  if (!touch) {
    await page.mouse.move(x0 + 1, y0 + 1); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * i / 8);
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const at = (x, y) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(x0, y0) });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * i / 8) });
  // Release at rest. With a 30 ms hold Chrome suppressed the next tap as a fling stop, at 100 ms it clicked.
  await page.waitForTimeout(100);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
const press = (page, sel, touch) => (touch ? page.tap(sel) : page.click(sel));
async function foldCup(page, touch, shotAt) {
  await drag(page, [0, -1], [0, 1], touch);
  await drag(page, [1, 0], [L, H], touch);
  await drag(page, [-1, 0], [-L, H], touch);
  if (shotAt) await page.screenshot({ path: shotAt });
  await press(page, '[data-layers="top"]', touch);
  await drag(page, [0, 1], [0, 2 * H - 1], touch);
  await press(page, '[data-act="flip"]', touch);
  await press(page, '[data-layers="all"]', touch);
  await drag(page, [0, 1], [0, 2 * H - 1], touch);
}

try {
  // ---- Screenshots: a blank start and the blintz in 3D, at 1440 and 390 ----
  if (shots) for (const [w, h, opts] of [[1440, 900, {}], [390, 844, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }]]) {
    const page = await open({ viewport: { width: w, height: h }, ...opts });
    await page.screenshot({ path: `${shots}/blank-${w}.png` });
    await page.goto(URL_ + '#start=blintz'); await page.waitForTimeout(300);
    if (w < 720) { await page.tap('[data-view="3d"]'); await page.waitForTimeout(600); }
    else await page.$eval('.b-3d', e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.screenshot({ path: `${shots}/blintz-3d-${w}.png` });
    await page.close();
  }

  // ---- Fold the cup by hand: desktop mouse and phone touch ----
  for (const [name, opts, touch] of [['desktop', {}, false], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, true]]) {
    const page = await open(opts);
    await foldCup(page, touch, shots && `${shots}/mid-build-${name === 'desktop' ? 1440 : 390}.png`);
    const s = await state(page);
    check(`${name}: cup folded by hand has 6 steps`, s.steps === 6, s.steps);
    check(`${name}: its crease pattern is the cup's exactly`, await cupPattern(page));
    check(`${name}: no refusals on the way`, !s.refused, s.status);

    // fork at step 2, then switch between branches
    await press(page, '.b-strip [data-at="2"]', touch);
    await drag(page, [-1, 0], [0, 1], touch);
    let f = await state(page);
    check(`${name}: folding at step 2 forks a branch`, f.branches.length === 2 && f.branches[1].endsWith('*') && f.steps === 3, f);
    if (shots) await page.screenshot({ path: `${shots}/forked-${name === 'desktop' ? 1440 : 390}.png`, fullPage: name !== 'desktop' });
    await press(page, '.b-branches [data-branch="0"]', touch);
    f = await state(page);
    check(`${name}: switching back shows the 6-step cup`, f.steps === 6 && f.branches[0].endsWith('*'), f);
    check(`${name}: and the link follows the branch`, await cupPattern(page));
    await press(page, '.b-branches [data-branch="1"]', touch);
    check(`${name}: and forward again`, (await state(page)).steps === 3);
    await page.close();
  }

  // ---- Edit step 1: an identical refold replays; a different one moves later steps to a new branch ----
  {
    const page = await open({}, URL_ + '#start=cup');
    await page.click('.b-strip [data-at="1"]');
    await page.click('[data-act="edit"]');
    await drag(page, [0, -1], [0, 1]);
    let s = await state(page);
    check('edit step 1, same fold: later steps replay in place', s.steps === 6 && s.branches.length === 1 && /replayed/.test(s.status), s);
    await page.click('.b-strip [data-at="1"]');
    await page.click('[data-act="edit"]');
    await drag(page, [0, 1], [0, -1]); // top corner down instead
    s = await state(page);
    const kept = /no longer fits/.test(s.status);
    check('edit step 1, other fold: replayed or moved, nothing lost', kept ? s.branches.length === 2 && s.steps < 6 : s.steps === 6, s);
    if (kept) { await page.click('.b-branches [data-branch="0"]'); check('  the original cup is still whole', await cupPattern(page)); }
    await page.close();
  }

  // ---- Edit has its own Cancel beside it, and brings the paper into view ----
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const mobile = width < 720, page = await open({ viewport: { width, height }, ...(mobile && { hasTouch: true, isMobile: true }) }, URL_ + '#start=cup');
    await press(page, '.b-strip [data-at="3"]', mobile);
    await press(page, '[data-act="edit"]', mobile);
    await page.waitForTimeout(700); // smooth scroll
    const s = await page.evaluate(() => { const c = document.querySelector('.b-canvas').getBoundingClientRect(), x = document.querySelector('.b-cancel-edit');
      return { cancel: !!x?.offsetParent && x.textContent, canvasInView: c.top < innerHeight && c.bottom > 0 }; });
    check(`${width}: Edit this step shows Cancel edit beside it and scrolls the paper into view`, s.cancel === 'Cancel edit' && s.canvasInView, s);
    if (s.cancel) await press(page, '.b-cancel-edit', mobile);
    check(`${width}:   and Cancel edit ends the edit`, await page.evaluate(() => document.querySelector('.b-editing').hidden && !!document.querySelector('[data-act="edit"]').offsetParent));
    await page.close();
  }

  // ---- Lists say where you are ----
  {
    const page = await open({}, URL_ + '#start=cup');
    check('the loaded recipe is marked current', await page.$eval('[data-start="cup"]', b => b.getAttribute('aria-current')) === 'true');
    await page.click('.b-strip [data-at="2"]');
    check('  and the current branch says which step is shown', /at step 2 of 6/.test(await page.textContent('.b-branches [aria-current]')));
    await drag(page, [-1, 0], [0, 1]);
    await page.click('[data-start="blank"]');
    await drag(page, [0, -1], [0, 1]);
    await page.click('.b-strip [data-at="0"]');
    await drag(page, [-1, 0], [1, 0]);
    const metas = await page.$$eval('.b-branches button span', s => s.map(x => x.textContent));
    check('a branch from the blank square says "from the start"', metas.some(m => /from the start/.test(m)) && !metas.some(m => /step 0/.test(m)), metas);
    await page.close();
  }

  // ---- Refused folds say why, inline, and add nothing ----
  {
    const page = await open({}, URL_ + '#start=cup');
    await page.click('.b-strip [data-at="3"]');
    await page.click('[data-kind="M"]'); await page.click('[data-layers="top"]');
    await page.$eval('.b-canvas', c => c.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const [x0, y0] = await screen(page, [0, 1]), [x1, y1] = await screen(page, [0, 2 * H - 1]);
    await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 4 });
    check('a refused fold line is drawn in ink with an × where it would land', await page.evaluate(() =>
      !!document.querySelector('.b-canvas .b-x') && getComputedStyle(document.querySelector('.b-canvas .b-line.refused')).stroke === 'rgb(180, 50, 26)'));
    await page.mouse.up();
    const s = await state(page);
    check('a fold through another layer is refused inline', s.refused && /through another layer/.test(s.status) && s.branches.length === 1, s);
    await page.close();
  }

  // ---- Share: Copy link, then open it fresh ----
  {
    const page = await open();
    await foldCup(page, false);
    await page.click('.b-strip [data-at="2"]');
    await drag(page, [-1, 0], [0, 1]); // a forked branch, so the link must carry the current one
    await page.click('[data-act="copy"]');
    await page.waitForSelector('.toast:not([hidden])');
    const toast = await page.textContent('.toast'), link = await page.evaluate(() => navigator.clipboard.readText());
    check('Copy link copies the address and toasts', toast === 'Link copied' && link.includes('#s='), [toast, link.length]);
    const before = await drawn(page), fresh = await open({}, link);
    check('the link opens the same paper and crease pattern', (await drawn(fresh)) === before);
    check('  with the same 3 steps', (await state(fresh)).steps === 3);
    const len = link.split('#s=')[1].length;
    check('the link stays short', len < 120, len);
    await fresh.close(); await page.close();
  }

  // ---- Start from kite and blintz, directly and from the Studio links ----
  for (const [start, name, steps] of [['kite', 'Kite base', 4], ['blintz', 'Blintz base', 8]]) {
    const page = await open({}, URL_ + '#start=' + start);
    let s = await state(page);
    check(`#start=${start} loads the ${name}`, s.branches[0] === name + '*' && s.steps === steps, s);
    await page.goto(base + '/studio/');
    await page.click(`.branches [value="${start}"]`);
    await page.click('.fold-build a');
    await page.waitForSelector('.builder:not([hidden])');
    s = await state(page);
    check(`Studio's ${name} link opens the builder there`, s.branches[0] === name + '*' && s.steps === steps, s);
    await page.close();
  }
  {
    const page = await open({}, base + '/studio/');
    await page.click('.studio-actions a[href$="/studio/builder/"]');
    await page.waitForSelector('.builder:not([hidden])');
    check('Studio\'s "Fold it yourself" opens a blank square', (await state(page)).steps === 0);
    check('the nav keeps one Studio item', (await page.$$eval('.site-nav a', as => as.filter(a => /studio/i.test(a.textContent)).length)) === 1);
    check('the nav marks Studio current on /studio/builder/', (await page.$$eval('.site-nav a[aria-current="page"]', as => as.map(a => a.textContent))).join() === 'Studio');
    await page.close();
  }

  // ---- Keyboard: fold with keys alone, with a visible focus ring ----
  {
    const page = await open();
    await page.focus('[data-layers="top"]');
    for (let i = 0; i < 6 && !(await page.evaluate(() => document.activeElement.classList.contains('b-canvas'))); i++) await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => { const c = getComputedStyle(document.activeElement); return document.activeElement.classList.contains('b-canvas') && c.outlineStyle + ' ' + c.outlineWidth; });
    check('Tab reaches the paper and shows a focus ring', ring === 'solid 3px', ring);
    await page.keyboard.press('Enter'); // picks up the bottom corner
    for (let i = 0; i < 50; i++) await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    const s = await state(page);
    check('arrow keys and Enter fold the bottom corner up', s.steps === 1 && !s.refused, s);
    await page.keyboard.press('Enter'); await page.keyboard.press('Escape');
    check('Escape cancels a pick-up', (await state(page)).steps === 1);
    await page.close();
  }

  // ---- A blank sheet suggests the first fold and fits the first screen ----
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [360, 740]]) {
    const mobile = width < 720;
    const page = await open({ viewport: { width, height }, ...(mobile && { hasTouch: true, isMobile: true }) });
    const s = await page.evaluate(() => ({ bottom: document.querySelector('.b-canvas polygon').getBoundingClientRect().bottom,
      cue: !!document.querySelector('.b-cue') && !!document.querySelector('.b-suggest'),
      hintAbove: document.querySelector('.b-hint').getBoundingClientRect().bottom <= document.querySelector('.b-canvas').getBoundingClientRect().top,
      hint: document.querySelector('.b-hint').textContent }));
    check(`${width}×${height}: the blank square is in view, with the first-fold cue and its hint above`, s.bottom <= height && s.cue && s.hintAbove && /^Step 1/.test(s.hint), s);
    await drag(page, [0, -1], [0, 1], mobile);
    check(`${width}×${height}: the cue goes once the first fold is made`, !(await page.$('.b-cue')));
    const hint = await page.textContent('.b-hint');
    check(`${width}×${height}: ${mobile ? 'touch hints leave out' : 'mouse hints mention'} Shift`, /Shift/.test(hint) !== mobile, hint);
    await page.close();
  }

  // ---- Holding Shift mid-drag folds freely and adds no keyboard cursor or focus ring ----
  {
    const page = await open();
    await page.$eval('.b-canvas', c => c.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const [x0, y0] = await screen(page, [0, -1]), [x1, y1] = await screen(page, [0.1, 0.6]);
    await page.mouse.move(x0, y0); await page.mouse.down();
    await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2);
    await page.keyboard.down('Shift');
    await page.mouse.move(x1, y1);
    const mid = await page.evaluate(() => ({ cursor: !!document.querySelector('.b-canvas .b-cursor'),
      ring: getComputedStyle(document.querySelector('.b-canvas')).outlineStyle, hint: document.querySelector('.b-hint').textContent }));
    check('Shift mid-drag adds no keyboard cursor and no focus ring', !mid.cursor && mid.ring === 'none', mid);
    check('  and folds freely', /^Free fold/.test(mid.hint), mid.hint);
    await page.keyboard.up('Shift'); await page.mouse.up();
    await page.close();
  }

  // ---- Reduced motion stops the fold animation ----
  for (const motion of ['no-preference', 'reduce']) {
    const page = await open({ reducedMotion: motion });
    await drag(page, [0, -1], [0, 1]);
    const a = await page.$eval('.b-model', e => e.innerHTML); await page.waitForTimeout(250);
    const b = await page.$eval('.b-model', e => e.innerHTML);
    check(`prefers-reduced-motion: ${motion} → ${motion === 'reduce' ? 'no animation' : 'animates'}`, (a === b) === (motion === 'reduce'));
    await page.close();
  }

  // ---- 3D preview: framed to the paper at rest, flat bases stay flat, orbit turns it ----
  {
    const page = await open();
    await drag(page, [0, -1], [0, 1]);
    await page.waitForTimeout(1000); // the fold animation is 700 ms
    const settled = await page.$eval('.b-model', e => e.getAttribute('viewBox'));
    const fresh = await open({}, page.url());
    const atLoad = await fresh.$eval('.b-model', e => e.getAttribute('viewBox'));
    check('after the fold animation the 3D view refits to the paper at rest', settled === atLoad, [settled, atLoad]);
    await fresh.close(); await page.close();
    const blintz = await open({}, URL_ + '#start=blintz');
    const box = () => blintz.$eval('.b-model', svg => { // the drawn paper's extent, in viewBox units
      const b = [...svg.querySelectorAll('polygon')].map(p => p.getBBox());
      const x0 = Math.min(...b.map(r => r.x)), x1 = Math.max(...b.map(r => r.x + r.width));
      const y0 = Math.min(...b.map(r => r.y)), y1 = Math.max(...b.map(r => r.y + r.height));
      return { w: x1 - x0, h: y1 - y0 };
    });
    const zspan = await blintz.evaluate(async () => {
      const m = await import('/assets/js/studio/builder-model.js'), f = await import('/assets/js/studio/flatfold.js');
      if (!f.heights) return Infinity; // an engine without ranked heights
      const z = [...f.heights(m.build(m.starts.blintz.ops).polys).values()];
      return Math.max(...z) - Math.min(...z);
    });
    const b = await box();
    check('the blintz lies flat in 3D: layers ranked, a thin z-span', zspan < 0.05 && b.h / b.w < 0.75, { zspan, ratio: +(b.h / b.w).toFixed(3) });
    const before = await blintz.$eval('.b-model', e => e.innerHTML);
    if (await blintz.$('[data-turn="45"]')) await blintz.click('[data-turn="45"]');
    check('the orbit buttons turn the 3D view', (await blintz.$eval('.b-model', e => e.innerHTML)) !== before);
    await blintz.close();
  }

  // ---- Phones: 44px touch targets; only pills and the current item are bold ----
  {
    const page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, URL_ + '#start=cup');
    await page.tap('.b-strip [data-at="2"]'); await page.tap('[data-act="edit"]'); // shows the edit bar's Cancel
    const small = await page.$$eval('.builder button', bs => bs.filter(b => b.offsetParent && b.getBoundingClientRect().height < 44)
      .map(b => `${b.textContent.trim() || b.getAttribute('aria-label')}: ${b.getBoundingClientRect().height}`));
    check('390: every visible builder button is at least 44px tall', !small.length, small);
    const weights = await page.evaluate(() => [...document.querySelectorAll('.b-list button')].map(b => `${b.getAttribute('aria-current') ? '*' : ''}${getComputedStyle(b).fontWeight}`));
    check('  list buttons are regular weight, the current ones bold', weights.every(w => w === '500' || w === '*700') && weights.includes('*700'), weights);
    check('  the step caption isn\'t repeated under the strip, which lists every caption', await page.evaluate(() => { const e = document.querySelector('.b-step-cap'); return !!e && getComputedStyle(e).display === 'none'; }));
    await page.close();
  }

  // ---- Structure, no-JS, widths, contrast ----
  {
    const page = await open({}, URL_ + '#start=cup');
    const heads = await page.$$eval('h1, h2, h3, h4', hs => hs.map(h => +h.tagName[1]));
    check('one h1 and no skipped heading levels', heads.filter(h => h === 1).length === 1 && heads.every((h, i) => !i || h <= heads[i - 1] + 1), heads.join(''));
    const low = await page.evaluate(() => {
      const lum = c => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const bg = e => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\(.*, 0\)|transparent/.test(c)) return c; } return 'rgb(250, 248, 239)'; };
      const out = [];
      for (const e of document.querySelectorAll('main *')) {
        if (e.closest('svg') || !e.offsetParent || ![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
        const cs = getComputedStyle(e), a = lum(cs.color), b = lum(bg(e)), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const large = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && +cs.fontWeight >= 700);
        if (ratio < (large ? 3 : 4.5) && !e.matches(':disabled, :disabled *')) out.push(`${e.className || e.tagName}: ${ratio.toFixed(2)}`);
      }
      return out;
    });
    check('text meets WCAG AA contrast', !low.length, low);
    for (const width of [320, 360, 390, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(100);
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      check(`no horizontal scroll at ${width}`, w <= width, w);
    }
    await page.close();
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const nojs = await ctx.newPage();
    await nojs.goto(URL_);
    check('without JavaScript, a fallback message and no dead controls', await nojs.evaluate(() =>
      getComputedStyle(document.querySelector('.builder')).display === 'none' && document.querySelector('noscript') !== null));
    await ctx.close();
  }
  check('no console errors anywhere', !errors.length, errors);
} finally {
  await browser.close();
}
console.log(fail ? `${fail} failed` : 'all browser checks pass');
process.exit(fail ? 1 : 0);
