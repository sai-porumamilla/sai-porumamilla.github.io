// Browser checks for /studio/builder/, with real mouse and touch input in Chrome.
// Build and serve the site first, then:
//   node tests/builder.browser.mjs http://127.0.0.1:4317 [screenshot dir]
// PART=1/4 runs every fourth block from the first, so four processes can share the suite.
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

const [part, parts] = (process.env.PART || '1/1').split('/').map(Number);
let block = 0;
const mine = () => block++ % parts === part - 1;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, channel: 'chrome', args: ['--no-proxy-server'] });
async function open(opts = {}, url = URL_, init) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...opts });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  if (init) await page.addInitScript(init);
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
// Pick up the corner at a with the mouse and take it to b; returns a function that moves it on.
async function hold(page, a, b) {
  await page.$eval('.b-canvas', c => c.scrollIntoView({ block: 'center', behavior: 'instant' }));
  let from = await screen(page, a);
  await page.mouse.move(...from); await page.mouse.down();
  const move = async v => { const to = await screen(page, v); for (let i = 1; i <= 6; i++) await page.mouse.move(...from.map((x, j) => x + (to[j] - x) * i / 6)); from = to; };
  await move(b);
  return move;
}
// Everything a gesture could disturb: committed drawing, 3D view, what's still moving, the link.
const SNAPSHOT = () => ({ drawn: [...document.querySelectorAll('.b-pattern line, .b-canvas polygon')].map(e => e.getAttribute('class') + (e.getAttribute('points') || ['x1', 'y1', 'x2', 'y2'].map(a => e.getAttribute(a)).join())).join(' '),
  model: document.querySelector('.b-model').getAttribute('viewBox') + document.querySelector('.b-model').innerHTML, moving: document.querySelector('.b-moving').children.length, hash: location.hash });
// Wait for the paper to stop moving (the moving layer empties when it does).
const rested = page => page.waitForFunction(() => !document.querySelector('.b-moving').children.length);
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
  if (mine()) for (const [name, opts, touch] of [['desktop', {}, false], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, true]]) {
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
  if (mine()) {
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
  if (mine()) for (const [width, height] of [[1440, 900], [390, 844]]) {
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
  if (mine()) {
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
  if (mine()) {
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
  if (mine()) {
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
  if (mine()) for (const [start, name, steps] of [['kite', 'Kite base', 4], ['blintz', 'Blintz base', 8]]) {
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
  if (mine()) {
    const page = await open({}, base + '/studio/');
    await page.click('.studio-actions a[href$="/studio/builder/"]');
    await page.waitForSelector('.builder:not([hidden])');
    check('Studio\'s "Fold it yourself" opens a blank square', (await state(page)).steps === 0);
    check('the nav keeps one Studio item', (await page.$$eval('.site-nav a', as => as.filter(a => /studio/i.test(a.textContent)).length)) === 1);
    check('the nav marks Studio current on /studio/builder/', (await page.$$eval('.site-nav a[aria-current="page"]', as => as.map(a => a.textContent))).join() === 'Studio');
    await page.close();
  }

  // ---- Keyboard: fold with keys alone, with a visible focus ring ----
  if (mine()) {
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
  if (mine()) for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [360, 740]]) {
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
  if (mine()) {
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
  if (mine()) for (const motion of ['no-preference', 'reduce']) {
    const page = await open({ reducedMotion: motion });
    await drag(page, [0, -1], [0, 1]);
    const a = await page.$eval('.b-model', e => e.innerHTML); await page.waitForTimeout(250);
    const b = await page.$eval('.b-model', e => e.innerHTML);
    check(`prefers-reduced-motion: ${motion} → ${motion === 'reduce' ? 'no animation' : 'animates'}`, (a === b) === (motion === 'reduce'));
    await page.close();
  }

  // ---- Interrupted replays, other buttons and lost pointers leave nothing stuck ----
  if (mine()) {
    const page = await open({}, URL_ + '#start=cup');
    const reel = () => page.textContent('.b-reel');
    await page.click('.b-reel'); await page.waitForTimeout(200);
    await page.click('[data-start="kite"]');
    check('loading a start stops the replay, and its button says so', (await reel()) === 'Play', await reel());
    await page.click('.b-reel'); await page.waitForTimeout(200);
    await page.click('[data-act="undo"]');
    check('  and so does Undo', (await reel()) === 'Play', await reel());
    await page.click('[data-start="blank"]');
    await page.$eval('.b-canvas', c => c.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const low = await screen(page, [0, -1]), high = await screen(page, [0, 1]);
    await page.mouse.click(...low);
    await page.mouse.click(...high, { button: 'right' });
    check('a right-click never folds a picked-up corner', (await state(page)).steps === 0);
    await page.keyboard.press('Escape');
    const loseCapture = sel => page.$eval(sel, c => c.addEventListener('gotpointercapture', e => c.releasePointerCapture(e.pointerId), { once: true }));
    await page.waitForTimeout(400);
    await loseCapture('.b-canvas');
    await page.mouse.move(...low); await page.mouse.down(); await page.mouse.move(low[0], low[1] - 60, { steps: 4 });
    await page.waitForTimeout(500);
    check('a drag that loses its pointer lets the corner go', !(await page.$('.b-canvas.holding')));
    await page.mouse.up();
    check('  and folds nothing', (await state(page)).steps === 0);
    const b = await page.locator('.b-model').boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
    await loseCapture('.b-model');
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 5, y); await page.mouse.move(5, 5); await page.mouse.up();
    await page.mouse.move(x, y); await page.waitForTimeout(700);
    const before = await page.$eval('.b-model', m => m.innerHTML);
    await page.mouse.move(x + 60, y); await page.waitForTimeout(100);
    check('  and the 3D view stops turning too', (await page.$eval('.b-model', m => m.innerHTML)) === before);
    await page.close();
  }

  // ---- Reduced motion, from the start or switched on part way: replay ends on the last step ----
  if (mine()) {
    const page = await open({ reducedMotion: 'reduce' });
    await page.click('[data-act="flip"]');
    await page.click('.b-reel');
    await page.waitForFunction(() => document.querySelector('.b-reel').textContent === 'Play');
    check('reduced motion: a replay ends on the last step', /after step 1 of 1/.test(await page.getAttribute('.b-canvas', 'aria-label')));
    await page.click('[data-act="flip"]');
    check('  and folding on adds a step', (await state(page)).steps === 2);
    await page.close();
    const late = await open({}, URL_ + '#start=cup');
    await late.emulateMedia({ reducedMotion: 'reduce' });
    await late.locator('.b-film').scrollIntoViewIfNeeded();
    const r = await late.locator('.b-film').boundingBox();
    await late.mouse.move(r.x + r.width * 0.41, r.y + r.height / 2); await late.mouse.down();
    await late.waitForTimeout(100);
    check('reduced motion switched on: the slider moves in whole steps', /after step 2 of 6/.test(await late.getAttribute('.b-canvas', 'aria-label')), await late.inputValue('.b-film'));
    await late.mouse.up(); await late.close();
    const blank = await open();
    await blank.waitForTimeout(600);
    await blank.emulateMedia({ reducedMotion: 'reduce' });
    await blank.waitForTimeout(150);
    const before = await blank.$eval('.b-canvas', c => c.innerHTML);
    await blank.waitForTimeout(400);
    check('  and the first-visit cue holds still', (await blank.$eval('.b-canvas', c => c.innerHTML)) === before);
    await blank.close();
  }

  // ---- 3D preview: framed to the paper at rest, flat bases stay flat, orbit turns it ----
  if (mine()) {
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

  // ---- Holding a corner: the 3D view folds along, the marks are the legal landings, Esc puts it back ----
  if (mine()) for (const [kind, layers] of [['V', 'all'], ['M', 'top']]) {
    const page = await open({}, URL_ + '#start=cup');
    await page.click('.b-strip [data-at="3"]');
    await page.click(`[data-kind="${kind}"]`); await page.click(`[data-layers="${layers}"]`);
    await rested(page);
    const before = await page.evaluate(SNAPSHOT);
    const move = await hold(page, [0, 1], [0.05, 0.75]);
    await page.waitForTimeout(250);
    const marks = await page.$$eval('.b-mark', ms => ms.map(m => [+m.getAttribute('cx') / 100, -m.getAttribute('cy') / 100].map(x => (Math.abs(x) < 1e-6 ? 0 : x).toFixed(4)).join()).sort());
    const legal = await page.evaluate(async ([kind, layers]) => { // folded here from the requirement: corner onto point, by its bisector
      const m = await import('/assets/js/studio/builder-model.js'), st = m.build(m.starts.cup.ops.slice(0, 3)), yes = [], no = [];
      for (const v of m.landmarks(st)) {
        const d = [v[0], v[1] - 1], n = Math.hypot(...d);
        if (n < 1e-6) continue;
        let ok = true;
        try { m.tryFold(st, { p: [v[0] / 2, (v[1] + 1) / 2], d: [-d[1] / n, d[0] / n], side: 1, kind, layers, grab: [0, 1] }); } catch { ok = false; }
        (ok ? yes : no).push(v.map(x => (Math.abs(x) < 1e-6 ? 0 : x).toFixed(4)).join());
      }
      return { yes: yes.sort(), no };
    }, [kind, layers]);
    check(`${kind} ${layers}: the marks are exactly the corners and midpoints it can fold to`, marks.join(' ') === legal.yes.join(' ') && (kind === 'V' ? marks.length > 5 : legal.no.length > 5), { marks: marks.length, legal: legal.yes.length, illegal: legal.no.length });
    if (kind === 'V') {
      const a = await page.$eval('.b-model', e => e.innerHTML);
      await move([0.1, 0.5]); await page.waitForTimeout(200);
      const mid = await page.evaluate(SNAPSHOT);
      check('  the 3D view folds along while the corner is held', a !== before.model && mid.model !== a);
      check('  the committed paper and the link stay as they were', mid.drawn === before.drawn && mid.hash === before.hash);
      const off = await page.evaluate(() => { const g = document.querySelector('.b-grab').getBoundingClientRect(); return [g.x + g.width / 2, g.y + g.height / 2]; });
      const want = await screen(page, [0.1, 0.5]);
      check('  the corner stays under the pointer', Math.hypot(off[0] - want[0], off[1] - want[1]) < 1.5, [off, want]);
      const still = await page.evaluate(async () => { const n = window.requestAnimationFrame; let k = 0; window.requestAnimationFrame = f => { k++; return n(f); }; await new Promise(r => setTimeout(r, 200)); window.requestAnimationFrame = n; return k; });
      check('  and holding it still runs no animation frames', still === 0, still);
      await page.keyboard.press('Escape');
    }
    await rested(page);
    if (kind === 'V') { await page.mouse.up(); await page.mouse.move(5, 5);
      const after = await page.evaluate(SNAPSHOT);
      check('  Escape puts everything back as it was', after.model === before.model && after.drawn === before.drawn && after.moving === 0 && (await state(page)).steps === 6); }
    await page.close();
  }

  // ---- A refused fold springs back; a snap eases and can be redirected ----
  if (mine()) {
    const page = await open({}, URL_ + '#start=cup');
    await page.click('.b-strip [data-at="3"]'); await page.click('[data-kind="M"]'); await page.click('[data-layers="top"]');
    await rested(page);
    const before = await page.evaluate(SNAPSHOT);
    await hold(page, [0, 1], [0, 2 * H - 1]);
    await page.mouse.up();
    const s = await state(page);
    await rested(page); await page.mouse.move(5, 5);
    const after = await page.evaluate(SNAPSHOT);
    check('a refused fold says why and ends back at rest, nothing added', s.refused && after.model === before.model && after.drawn === before.drawn && after.moving === 0 && after.hash === before.hash, s.status);
    await page.close();

    const blank = await open();
    const move = await hold(blank, [0, -1], [0.3, 0.6]);
    await blank.waitForTimeout(250);
    // every frame's flap tip, while the pointer goes to a corner's snap and straight on to a midpoint's
    await blank.evaluate(() => { window.tips = []; const f = () => { const q = document.querySelector('.b-moving .face.front'); if (q) window.tips.push(q.getAttribute('d').slice(1, -1).split('L').map(v => v.split(',').map(Number)).reduce((a, b) => (b[1] < a[1] ? b : a))); window.tipRaf = requestAnimationFrame(f); }; f(); });
    await move([0, 0.97]); await blank.waitForTimeout(40); await move([0.5, 0.48]); await blank.waitForTimeout(300);
    const tips = await blank.evaluate(() => { cancelAnimationFrame(window.tipRaf); return window.tips; });
    const between = tips.filter(t => [[0, -100], [50, -50]].every(v => Math.hypot(t[0] - v[0], t[1] - v[1]) > 1)).length;
    check('a snap redirected on the way eases through and lands on the new target', between > 3 && Math.hypot(tips.at(-1)[0] - 50, tips.at(-1)[1] + 50) < 0.5, { between, end: tips.at(-1) });
    await blank.mouse.up();
    await blank.close();
  }

  // ---- A new drag while the last fold is still pressing down keeps both ----
  if (mine()) {
    const page = await open(), slow = await open();
    for (const [p, wait] of [[page, false], [slow, true]]) {
      await drag(p, [0, -1], [0, 1]); if (wait) await rested(p);
      await drag(p, [1, 0], [0, 1]); if (wait) await rested(p);
      await drag(p, [-1, 0], [0, 1]);
      await p.mouse.move(5, 5);
    }
    const rushed = await state(page);
    await rested(page); await rested(slow);
    const [a, b] = [await page.evaluate(SNAPSHOT), await slow.evaluate(SNAPSHOT)];
    check('three folds in a rush give the same model as three with pauses', rushed.steps === 3 && a.hash === b.hash && a.drawn === b.drawn && a.model === b.model && a.moving === 0, rushed);
    // undo in the middle of a press-down
    await drag(page, [0, 1], [0, 0]);
    await page.click('[data-act="undo"]');
    const u = await page.evaluate(SNAPSHOT);
    check('Undo during the press-down goes straight to the step before', u.hash === b.hash && u.drawn === b.drawn && u.moving === 0);
    await page.close(); await slow.close();
  }

  // ---- The replay runs through every step and rests on whole ones ----
  if (mine()) {
    const page = await open();
    check('a blank sheet has no replay', !(await page.isVisible('.b-replay')));
    await page.goto(URL_ + '#start=blintz'); await page.reload(); await page.waitForSelector('.builder:not([hidden])');
    const clicked = [];
    for (const k of [6, 7]) { await page.click(`.b-strip [data-at="${k}"]`); await rested(page); clicked[k] = await page.evaluate(SNAPSHOT); }
    const bar = await page.locator('.b-film').boundingBox(), x = v => bar.x + 12 + (bar.width - 24) * v / 8, y = bar.y + bar.height / 2;
    const at = () => page.evaluate(() => ({ value: +document.querySelector('.b-film').value, current: document.querySelector('.b-strip [aria-current]').dataset.at,
      text: document.querySelector('.b-film').getAttribute('aria-valuetext'), moving: document.querySelector('.b-moving').innerHTML, model: document.querySelector('.b-model').innerHTML }));
    await page.mouse.move(x(7), y); await page.mouse.down();
    await page.mouse.move(x(6.6), y); await page.waitForTimeout(60);
    const a = await at();
    await page.mouse.move(x(6.4), y); await page.waitForTimeout(60);
    const b = await at();
    check('scrubbing folds within a step, on the canvas and in 3D', a.moving && b.moving && a.moving !== b.moving && a.model !== b.model && a.value % 1 !== 0, [a.value, b.value]);
    check('  the strip and the spoken value follow', a.current === '7' && b.current === '6' && b.text === 'Step 6 of 8: Fold the right corner to the center', [a.current, b.current, b.text]);
    await page.mouse.up(); await rested(page);
    let s = await page.evaluate(SNAPSHOT);
    check('  dropping it rests on the nearest step, the same as clicking that step', s.drawn === clicked[6].drawn && s.model === clicked[6].model && s.moving === 0 && (await at()).value === 6);
    await page.mouse.click(x(2), y); await rested(page);
    check('  a quick click on the track goes there', (await at()).value === 2 && (await at()).current === '2', (await at()).value);
    await page.click('.b-strip [data-at="6"]'); await rested(page);
    await page.focus('.b-film'); await page.keyboard.press('ArrowRight'); await rested(page);
    s = await page.evaluate(SNAPSHOT);
    check('  arrow keys move one whole step', s.drawn === clicked[7].drawn && s.model === clicked[7].model && (await at()).value === 7);
    await page.keyboard.press('End'); await rested(page);
    await page.click('.b-reel');
    check('Play starts over from the end and offers Pause', (await page.textContent('.b-reel')) === 'Pause' && +(await at()).current < 2);
    await page.waitForTimeout(1500);
    // folding mid-replay starts from the step it was on, and forks like any earlier step
    await page.click('.b-reel'); await rested(page);
    const p = await at();
    check('  Pause rests on a whole step', p.value % 1 === 0 && p.value > 0 && !p.moving && p.current === String(p.value), p.value);
    check('  replaying changes neither the link nor the steps', (await state(page)).steps === 8 && (await page.evaluate(SNAPSHOT)).hash === clicked[6].hash);
    await page.close();

    // browsers sometimes give two frames the same timestamp; that must not stop the loop short
    const twin = await open({}, URL_ + '#start=blintz');
    await twin.evaluate(() => { let n = 0, t = 0; const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = f => raf(now => f(++n % 2 ? (t = now) : t)); });
    await twin.click('.b-strip [data-at="6"]');
    check('a repeated frame timestamp doesn\'t strand the replay between steps', await rested(twin).then(() => true, () => false));
    await twin.close();

    const calm = await open({ reducedMotion: 'reduce' }, URL_ + '#start=cup');
    await calm.focus('.b-film'); await calm.keyboard.press('ArrowLeft');
    check('reduced motion: the replay moves in whole steps', await calm.evaluate(() => document.querySelector('.b-film').step === '1' && !document.querySelector('.b-moving').children.length
      && document.querySelector('.b-strip [aria-current]').dataset.at === '5'));
    const track = await calm.locator('.b-film').boundingBox();
    await calm.mouse.move(track.x + track.width * 0.4, track.y + 22); await calm.mouse.down(); await calm.mouse.move(track.x + track.width * 0.45, track.y + 22);
    check('  also under the pointer', await calm.evaluate(() => document.querySelector('.b-film').value % 1 === 0 && !document.querySelector('.b-moving').children.length));
    await calm.mouse.up(); await calm.close();
  }

  // ---- Hover and the first-visit hint ----
  if (mine()) for (const motion of ['no-preference', 'reduce']) {
    const page = await open({ reducedMotion: motion });
    await page.waitForTimeout(700);
    const lifted = () => page.$$eval('.b-moving > *', k => k.length);
    check(`first visit, ${motion}: the corner ${motion === 'reduce' ? 'stays still' : 'lifts by itself'}`, (await lifted() > 0) === (motion !== 'reduce'));
    const [x, y] = await screen(page, [1, 0]);
    await page.mouse.move(x + 2, y + 2);
    check('  hovering a corner shows it can be picked up', await page.evaluate(() => document.querySelectorAll('.b-handle.on').length === 1 && getComputedStyle(document.querySelector('.b-canvas')).cursor === 'grab'));
    await page.click('h1'); await page.waitForTimeout(100);
    check('  and the first press anywhere ends the hint', await lifted() === 0);
    await page.close();
  }

  // ---- Touch: the paper folds, everything round it scrolls the page ----
  if (mine()) {
    const page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await page.evaluate(() => { window.ticks = 0; navigator.vibrate = () => { window.ticks++; return true; }; });
    const swipe = async ([x, y], by) => {
      const cdp = await page.context().newCDPSession(page), at = (px, py) => [{ x: px, y: py, id: 1, radiusX: 4, radiusY: 4, force: 1 }], from = await page.evaluate(() => scrollY);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(x, y) });
      for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(x, y + by * i / 8) }); await page.waitForTimeout(16); }
      await page.waitForTimeout(100);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(500);
      return (await page.evaluate(() => scrollY)) - from;
    };
    const box = await page.locator('.b-canvas').boundingBox();
    const moved = await swipe([box.x + 14, box.y + box.height - 20], -150);
    check('390: a swipe beside the paper scrolls the page', moved > 80 && (await state(page)).steps === 0, moved);
    await page.evaluate(() => scrollTo(0, 200));
    const corner = await screen(page, [0, -1]), top = await screen(page, [0, 1]);
    const held = await swipe(corner, top[1] - corner[1]);
    check('  a swipe from a corner folds and leaves the page where it is', held === 0 && (await state(page)).steps === 1, held);
    check('  with a tick on the way into a snap', await page.evaluate(() => window.ticks) > 0);
    await page.tap('[data-view="3d"]');
    const model = await page.locator('.b-model').boundingBox(), was = await page.$eval('.b-model', e => e.innerHTML);
    const over = await swipe([model.x + model.width / 2, model.y + model.height / 2], -120);
    check('  a vertical swipe over the 3D view scrolls the page', over > 60, over);
    const c = await page.locator('.b-model').boundingBox();
    await page.mouse.move(c.x + 150, c.y + 150); await page.mouse.down(); await page.mouse.move(c.x + 200, c.y + 150, { steps: 3 }); await page.mouse.up();
    check('  and a sideways drag orbits it', (await page.$eval('.b-model', e => e.innerHTML)) !== was);
    await page.close();
  }

  // ---- Phones: 44px touch targets; only pills and the current item are bold ----
  if (mine()) {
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

  // ---- Coming back from the 3D view keeps branches, step and Undo/Redo ----
  if (mine()) {
    const sessionState = page => page.evaluate(() => ({
      branches: [...document.querySelectorAll('.b-branches button')].map(b => b.firstChild.textContent),
      at: document.querySelector('.b-strip [aria-current]')?.dataset.at,
      steps: document.querySelectorAll('.b-strip li').length - 1,
      undo: !document.querySelector('[data-act="undo"]').disabled,
      redo: !document.querySelector('[data-act="redo"]').disabled,
    }));
    const forked = async page => { // the cup at step 1, then a different fold: Branch 2 with 2 steps
      await page.click('.b-strip [data-at="1"]');
      await drag(page, [-1, 0], [0, 1]);
      await rested(page);
      return sessionState(page);
    };
    for (const way of ['link', 'browser back']) {
      const page = await open({}, URL_ + '#start=cup');
      const before = await forked(page);
      check(`${way}: forked before leaving`, before.branches.length === 2 && before.at === '2' && before.steps === 2 && before.undo && !before.redo, before);
      await page.click('.b-sim');
      await page.waitForURL('**/studio/simulator/**');
      if (way === 'link') { await page.waitForSelector('.sim-back:not([hidden])', { state: 'visible' }); await page.click('.sim-back'); }
      else await page.goBack();
      await page.waitForSelector('.builder:not([hidden])');
      const back = await sessionState(page);
      check(`${way}: both branches, their names and the step are kept`, JSON.stringify(back.branches) === JSON.stringify(before.branches) && back.at === before.at && back.steps === before.steps && back.undo && !back.redo, back);
      if (back.undo) await page.click('[data-act="undo"]');
      const undone = await sessionState(page);
      check(`${way}: Undo still works`, back.undo && undone.at === '1' && undone.steps === 6 && undone.branches.length === 1 && undone.redo, undone);
      if (undone.redo) await page.click('[data-act="redo"]');
      const redone = await sessionState(page);
      check(`${way}: Redo brings Branch 2 back`, redone.at === '2' && redone.steps === 2 && redone.branches.length === 2 && redone.undo && !redone.redo, redone);
      await page.close();
    }
    {
      const page = await open({}, URL_ + '#start=cup');
      const cupHash = await page.evaluate(() => location.hash); // the cup's steps as a share link
      await forked(page);
      await page.goto(URL_ + cupHash);
      await page.waitForSelector('.builder:not([hidden])');
      let s = await state(page);
      check('a different shared link in the same tab loads that link, not the old session', s.branches.length === 1 && s.branches[0].startsWith('Shared model') && s.steps === 6, s);
      await page.goto(URL_ + '#start=blintz');
      await page.waitForSelector('.builder:not([hidden])');
      s = await state(page);
      check('  and a recipe link does too', s.branches.length === 1 && s.branches[0].startsWith('Blintz base') && s.steps === 8, s);
      await page.close();
    }
    for (const [label, stored] of [['garbage', 'not json'], ['wrong shape', '{"doc":{"branches":"nope"},"past":[],"future":[]}']]) {
      const errMark = errors.length;
      const page = await open({}, URL_ + '#start=cup', `sessionStorage.setItem('studio-builder-session', ${JSON.stringify(stored)})`);
      const s = await state(page);
      check(`corrupted session (${label}): the cup loads normally, no console error`, s.steps === 6 && s.branches[0] === 'Cup*' && errors.length === errMark, [s, errors.slice(errMark)]);
      await page.close();
    }
    {
      const page = await open({}, URL_ + '#start=cup');
      await forked(page);
      await page.context().addInitScript(() => { // a stored step whose fold line misses the paper
        try {
          const s = JSON.parse(sessionStorage.getItem('studio-builder-session'));
          s.past[0].branches[0].ops = [{ p: [5, 5], d: [1, 0], side: 1 }];
          sessionStorage.setItem('studio-builder-session', JSON.stringify(s));
        } catch {}
      });
      const errMark = errors.length;
      await page.reload();
      await page.waitForSelector('.builder:not([hidden])');
      const s = await state(page);
      check('a stored step that will not build: falls back to the link, no console error', s.steps === 2 && s.branches.length === 1 && errors.length === errMark, [s, errors.slice(errMark)]);
      await page.close();
    }
    {
      const errMark = errors.length;
      const page = await open({}, URL_ + '#start=cup', () => {
        const boom = () => { throw new Error('storage blocked'); };
        Storage.prototype.getItem = boom; Storage.prototype.setItem = boom;
      });
      const blocked = await page.evaluate(() => { try { sessionStorage.getItem('x'); return false; } catch { return true; } });
      check('throwing sessionStorage: storage really is blocked', blocked);
      const before = await forked(page);
      check('throwing sessionStorage: the page still folds, no console error', before.branches.length === 2 && before.steps === 2 && errors.length === errMark, [before, errors.slice(errMark)]);
      await page.close();
    }
  }

  // ---- Structure, no-JS, widths, contrast ----
  if (mine()) {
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
