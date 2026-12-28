// Run against a built site: node tests/tree.browser.mjs http://127.0.0.1:4321
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
// Set CHROME_PATH to use a Chromium executable instead of installed Chrome.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const url = (process.argv[2] || 'http://127.0.0.1:4321').replace(/\/$/, '') + '/studio/';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, channel: 'chrome' });
const errors = [];
async function open({ hash = '', width = 1440, height = 1000, show = true, ...options } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, ...options });
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url + hash, { waitUntil: 'domcontentloaded' });
  if (options.javaScriptEnabled === false) return page;
  await page.waitForSelector('.fold-scrub:not([hidden])');
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  if (show) await page.locator('.fold-view').evaluate(view => view.scrollIntoView({ block: 'center' }));
  return page;
}
const state = page => page.evaluate(() => ({
  text: document.querySelector('.fold-scrub input').getAttribute('aria-valuetext'),
  at: Number(document.querySelector('.fold-scrub input').value),
  max: Number(document.querySelector('.fold-scrub input').max),
  paper: [...document.querySelectorAll('.facet')].map(f => f.getAttribute('d')).join(),
  onPath: [...document.querySelectorAll('.branches .on-path > button')].map(b => b.value).join(),
  current: document.querySelector('.branches [aria-current]').value,
  yaw: parseInt(document.querySelector('.fold-yaw').textContent),
  pitch: parseInt(document.querySelector('.fold-pitch').textContent)
}));
const text = (page, wanted) => page.waitForFunction(
  wanted => document.querySelector('.fold-scrub input').getAttribute('aria-valuetext') === wanted, wanted);
const still = async page => {
  let before, now = (await state(page)).paper;
  while (before !== now) { await page.waitForTimeout(120); before = now; now = (await state(page)).paper; }
};
const center = async locator => {
  const box = await locator.boundingBox();
  return { ...box, x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
// Records the slider, the paper's branch and the paper on every frame.
const record = page => page.evaluate(() => {
  window.frames_ = [];
  const slider = document.querySelector('.fold-scrub input'), start = performance.now();
  const watch = () => {
    window.frames_.push({
      time: performance.now() - start, at: Number(slider.value),
      onPath: [...document.querySelectorAll('.branches .on-path > button')].map(b => b.value).join()
    });
    requestAnimationFrame(watch);
  };
  watch();
});
const recorded = page => page.evaluate(() => window.frames_);

async function firstView() {
  const page = await open({ width: 1440, height: 420, show: false });
  assert.equal((await state(page)).text, 'Flat sheet');
  await page.waitForTimeout(400);
  assert.equal((await state(page)).text, 'Flat sheet', 'it waits until the stage is in view');
  await record(page);
  await page.locator('.fold-model').evaluate(stage => stage.scrollIntoView({ block: 'center' }));
  await text(page, 'Crane');
  const seen = (await recorded(page)).map(frame => frame.at);
  assert.ok(seen.every((at, i) => !i || at >= seen[i - 1] - 1e-6), 'the sheet folds one way');
  for (const n of [0, 1, 2]) assert.ok(seen.some(at => at > n + 0.05 && at < n + 0.95), 'it passes through fold ' + (n + 1));
  assert.equal((await state(page)).onPath, 'square,bird,crane');
  // Only once.
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(150);
  await page.locator('.fold-model').evaluate(stage => stage.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(250);
  assert.equal((await state(page)).text, 'Crane');
  await page.close();
}

async function scrubbing() {
  const page = await open();
  await text(page, 'Crane');
  const slider = await center(page.locator('.fold-scrub input'));
  const left = slider.x - slider.width / 2 + 12, span = slider.width - 24;
  await page.mouse.move(left + span, slider.y);
  await page.mouse.down();
  const seen = [];
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(left + span * (1 - i / 12), slider.y);
    await page.waitForTimeout(40);
    seen.push(await state(page));
  }
  assert.ok(seen.every((s, i) => Math.abs(s.at - 3 * (1 - (i + 1) / 12)) < 0.03), 'the thumb follows the pointer');
  assert.equal(new Set(seen.map(s => s.paper)).size, 12, 'every position is its own shape');
  assert.equal(seen.at(-1).text, 'Flat sheet');
  assert.equal(seen.at(-1).onPath, '');
  assert.equal(seen.at(-1).current, 'crane', 'scrubbing keeps the selection');
  await still(page);
  const flat = (await state(page)).paper;
  await page.mouse.move(left + span / 2, slider.y, { steps: 6 });
  await still(page);
  const middle = await state(page);
  assert.match(middle.text, /^Square base to bird base, 50%$/);
  assert.equal(middle.onPath, 'square,bird');
  await page.mouse.move(left, slider.y, { steps: 6 });
  await page.mouse.up();
  await still(page);
  assert.equal((await state(page)).paper, flat, 'unfolding is the same path back');

  // Stops and keys.
  await page.getByRole('button', { name: 'Fold to Bird base' }).click();
  await text(page, 'Bird base');
  await page.locator('.fold-scrub input').focus();
  await page.keyboard.press('ArrowRight');
  await text(page, 'Bird base to crane, 10%');
  await page.keyboard.press('PageDown');
  await text(page, 'Bird base');
  await page.keyboard.press('PageDown');
  await text(page, 'Square base');
  await page.keyboard.press('Home');
  await text(page, 'Flat sheet');
  await page.keyboard.press('End');
  await text(page, 'Crane');
  // Choosing the selected fold again folds it back up.
  await page.keyboard.press('Home');
  await text(page, 'Flat sheet');
  await page.click('.branches [value="crane"]');
  await text(page, 'Crane');
  await page.close();
}

async function retargeting() {
  const page = await open();
  await text(page, 'Crane');
  await still(page);
  await record(page);
  await page.click('.branches [value="swan"]');
  await text(page, 'Swan');
  const paths = (await recorded(page)).map(frame => frame.onPath);
  const order = paths.filter((path, i) => path !== paths[i - 1]);
  assert.deepEqual(order, ['square,bird,crane', 'square,bird', 'square', '', 'kite', 'kite,swan'], 'it unfolds flat, then folds the new branch');

  // A sibling only goes back to the shape both share.
  await page.click('.branches [value="crane"]');
  await text(page, 'Crane');
  await page.evaluate(() => { window.frames_.length = 0; });
  await page.click('.branches [value="flapping"]');
  await text(page, 'Flapping bird');
  assert.ok((await recorded(page)).every(frame => frame.onPath.startsWith('square,bird')), 'the bird base stays folded');

  // Change course while it moves, twice, then take the slider.
  await page.click('.branches [value="lotus"]');
  await page.waitForTimeout(120);
  await page.click('.branches [value="tulip"]');
  await page.waitForTimeout(90);
  assert.equal((await state(page)).current, 'tulip');
  const slider = await center(page.locator('.fold-scrub input'));
  const quarter = slider.x - slider.width / 2 + 12 + (slider.width - 24) / 4;
  await page.mouse.move(quarter, slider.y);
  await page.mouse.down();
  await still(page);
  const caught = await state(page);
  assert.match(caught.text, /^Flat sheet to waterbomb base, (4[5-9]|5[0-5])%$/);
  assert.equal(caught.onPath, 'waterbomb', 'the paper reached the new branch and stopped under the thumb');
  await page.mouse.up();
  await page.waitForTimeout(200);
  assert.equal((await state(page)).text, caught.text, 'letting go leaves it there');

  // Back and forward, and a hash that names no fold.
  await page.goBack();
  await text(page, 'Lotus');
  await page.goForward();
  await text(page, 'Tulip');
  await page.evaluate(() => { location.hash = 'main'; });
  await page.waitForTimeout(100);
  assert.equal((await state(page)).current, 'tulip');
  await page.close();
}

async function turning() {
  const page = await open();
  await text(page, 'Crane');
  await still(page);
  const stage = await center(page.locator('.fold-model'));
  const start = await state(page);
  await page.mouse.move(stage.x, stage.y);
  await page.mouse.down();
  await page.mouse.move(stage.x + 60, stage.y, { steps: 6 });
  await page.waitForTimeout(150);
  const once = await state(page);
  assert.ok(once.yaw < start.yaw - 15, 'dragging right brings the left side round');
  assert.equal(once.pitch, start.pitch);
  assert.notEqual(once.paper, start.paper);
  await page.mouse.move(stage.x, stage.y, { steps: 6 });
  await page.waitForTimeout(150);
  assert.equal((await state(page)).yaw, start.yaw, 'dragging back returns it exactly');
  await page.mouse.move(stage.x, stage.y + 500, { steps: 6 });
  await page.waitForTimeout(150);
  assert.equal((await state(page)).pitch, 80, 'the tilt stops at the top');
  await page.mouse.up();
  await still(page);

  // A flick carries on after release, and a press catches it.
  await page.mouse.move(stage.x - 100, stage.y);
  await page.mouse.down();
  await page.mouse.move(stage.x + 100, stage.y, { steps: 5 });
  await page.mouse.up();
  const released = await state(page);
  await page.waitForTimeout(80);
  assert.notEqual((await state(page)).yaw, released.yaw, 'it keeps turning');
  await page.mouse.down();
  await page.waitForTimeout(60);
  const held = (await state(page)).yaw;
  await page.waitForTimeout(150);
  assert.equal((await state(page)).yaw, held, 'a press stops it');
  await page.mouse.up();
  await still(page);
  assert.equal((await state(page)).yaw, held);

  // The buttons and the arrow keys do the same without dragging.
  const near = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180) <= 1;
  await page.click('[data-turn="60"]');
  await still(page);
  assert.ok(near((await state(page)).yaw, held + 60));
  await page.focus('.fold-model');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  await still(page);
  assert.ok(near((await state(page)).yaw, held + 45));
  assert.equal((await state(page)).pitch, 72);

  // Pointing at the paper marks the same panel on the sheet, and the other way round.
  await page.click('.branches [value="blintz"]');
  await text(page, 'Blintz base');
  await still(page);
  await page.mouse.move(stage.x, stage.y + 10);
  await page.waitForFunction(() => document.querySelector('.facet.lit') && document.querySelector('.fold-spot').getAttribute('d'));
  await page.mouse.move(5, 5);
  await page.waitForFunction(() => !document.querySelector('.facet.lit') && !document.querySelector('.fold-spot').getAttribute('d'));
  const sheet = await page.locator('.fold-pattern').boundingBox();
  await page.mouse.move(sheet.x + 8, sheet.y + 8);
  await page.waitForFunction(() => document.querySelector('.fold-spot').getAttribute('d')?.includes('0 0L'));
  await page.close();
}

async function touch() {
  const page = await open({ width: 390, height: 844, hasTouch: true, isMobile: true });
  await text(page, 'Crane');
  await still(page);
  const cdp = await page.context().newCDPSession(page), stage = await center(page.locator('.fold-model'));
  const swipe = async (dx, dy) => {
    const points = (x, y) => [{ x, y }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(stage.x, stage.y) });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(stage.x + dx * i / 8, stage.y + dy * i / 8) });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const start = await state(page), top = await page.evaluate(() => scrollY);
  await swipe(90, 10);
  await still(page);
  assert.notEqual((await state(page)).yaw, start.yaw, 'a sideways drag turns the paper');
  assert.equal(await page.evaluate(() => scrollY), top);
  const turned = (await state(page)).yaw;
  await swipe(4, -120);
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => scrollY) > top + 60, 'a vertical swipe scrolls the page');
  assert.equal((await state(page)).yaw, turned, 'and does not turn the paper');
  // A tap lights a panel on the paper and on the pattern, and it stays lit.
  await page.evaluate(() => scrollTo({ top: document.querySelector('.fold-view').offsetTop, behavior: 'instant' }));
  const spot = await center(page.locator('.fold-model'));
  await page.touchscreen.tap(spot.x, spot.y);
  await page.waitForTimeout(150);
  assert.ok(await page.locator('.facet.lit').count() && await page.getAttribute('.fold-spot', 'd'), 'a tap shows where a panel sits on the sheet');
  assert.equal(await page.locator('.fold-pattern').evaluate(node => getComputedStyle(node).touchAction), 'pan-y', 'the pattern lets the page scroll');
  // A second finger never takes over from the first.
  await page.evaluate(() => scrollTo({ top: document.querySelector('.fold-view').offsetTop, behavior: 'instant' }));
  const at = await center(page.locator('.fold-model'));
  const fingers = (type, ...xs) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((x, id) => ({ x: at.x + x, y: at.y, id })) });
  await fingers('touchStart', -50); await fingers('touchMove', -35); await fingers('touchMove', -20);
  await fingers('touchStart', -20, 60);
  await page.waitForTimeout(100);
  const one = (await state(page)).yaw;
  await fingers('touchMove', -20, 85); await fingers('touchMove', -20, 110);
  await page.waitForTimeout(100);
  assert.equal((await state(page)).yaw, one, 'a second finger leaves the turn alone');
  await fingers('touchEnd');
  // The accordion follows the selection, not the slider.
  assert.equal(await page.getAttribute('.branches [value="square"]', 'aria-expanded'), 'true');
  await page.locator('.fold-stops button').first().tap();
  await text(page, 'Flat sheet');
  assert.ok(await page.locator('.branches [value="bird"]').isVisible());
  await page.locator('.branches [value="kite"]').tap();
  await text(page, 'Kite base');
  assert.ok(await page.locator('.branches [value="bird"]').isHidden());
  assert.ok(await page.locator('.branches [value="swan"]').isVisible());
  await page.close();
}

async function strayInput() {
  // Clicking the heading on the way down doesn't use up the first showing.
  const small = await open({ width: 1280, height: 600, show: false });
  await small.locator('#fold-title').click();
  await small.locator('.fold-model').scrollIntoViewIfNeeded();
  await text(small, 'Crane');
  // The tulip's stem is a second sheet, so it has no place on the pattern.
  await small.locator('.branches [value="tulip"]').click();
  await text(small, 'Tulip');
  await still(small);
  const stem = await small.evaluate(() => {
    const parts = [...document.querySelectorAll('.facet')].filter(f => /^rgb\((\d+), (\d+)/.exec(f.style.color)?.slice(1).map(Number).reduce((r, g) => g > r + 30));
    parts.forEach(f => f.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' })));
    return parts.length;
  });
  assert.ok(stem > 0);
  await small.waitForTimeout(100);
  assert.equal(await small.getAttribute('.fold-spot', 'd') || '', '');
  await small.close();
  const page = await open({ reducedMotion: 'reduce', hash: '#constructor' });
  await text(page, 'Crane'); // names no fold
  assert.ok(await page.locator('.branches [value="swan"]').isEnabled());
  const stage = page.locator('.fold-model');
  await stage.evaluate(node => node.addEventListener('gotpointercapture', event => node.releasePointerCapture(event.pointerId), { once: true }));
  const { x, y } = await center(stage);
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 10, y);
  await page.mouse.move(5, 5); await page.mouse.up(); await page.mouse.move(x, y);
  await page.waitForTimeout(80);
  const { yaw } = await state(page);
  await page.mouse.move(x + 70, y);
  await page.waitForTimeout(80);
  assert.equal((await state(page)).yaw, yaw, 'a drag that lost its pointer ends');
  await page.close();
}

async function reducedMotion() {
  const page = await open({ reducedMotion: 'reduce', hash: '#swan' });
  const { text, onPath } = await state(page);
  assert.deepEqual([text, onPath], ['Swan', 'kite,swan'], 'the finished model shows at once');
  await record(page);
  await page.click('.branches [value="crane"]');
  await page.waitForTimeout(150);
  assert.deepEqual([...new Set((await recorded(page)).map(frame => frame.at))], [2, 3], 'no frame in between');
  const before = (await state(page)).yaw;
  await page.click('[data-turn="60"]');
  await page.waitForTimeout(60);
  assert.equal((await state(page)).yaw, before + 60, 'the button turns it 60 degrees at once');
  const stage = await center(page.locator('.fold-model'));
  await page.mouse.move(stage.x, stage.y);
  await page.mouse.down();
  await page.mouse.move(stage.x + 80, stage.y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(40);
  const yaw = (await state(page)).yaw;
  await page.waitForTimeout(150);
  assert.equal((await state(page)).yaw, yaw, 'no inertia');
  await page.close();
}

async function layout() {
  await Promise.all([[320, 640], [390, 844], [1440, 1000]].map(async ([width, height]) => {
    const page = await open({ width, height, hash: '#flapping', reducedMotion: 'reduce' });
    await page.evaluate(() => document.fonts.ready);
    const seen = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
      const stops = [...document.querySelectorAll('.fold-stops button')].map(stop => stop.getBoundingClientRect().toJSON());
      const view = box('.fold-view'), track = box('.fold-scrub input');
      return { view, track, stops, wide: document.querySelector('.fold-tree').scrollWidth, model: box('.fold-model'), scrub: box('.fold-scrub') };
    });
    assert.ok(seen.wide <= width, `${width}: no sideways scroll`);
    assert.ok(seen.scrub.bottom - seen.view.top < height - 40, `${width}: stage and slider fit one screen`);
    assert.ok(seen.model.height > 190, `${width}: the paper has room, ${seen.model.height}`);
    seen.stops.forEach((stop, i) => {
      assert.ok(stop.left >= seen.view.left && stop.right <= seen.view.right, `${width}: stop ${i} inside the stage`);
      if (i) assert.ok(stop.left >= seen.stops[i - 1].right - 0.5, `${width}: stops ${i - 1} and ${i} do not overlap`);
      if (width < 540) assert.ok(stop.height >= 44, `${width}: stop ${i} is easy to tap`);
      const mark = seen.track.left + 12 + (seen.track.width - 24) * i / 3;
      if (i && i < 3) assert.ok(Math.abs((stop.left + stop.right) / 2 - mark) < 8, `${width}: stop ${i} sits under its mark`);
    });
    await page.close();
  }));
}

async function idleAndFallback() {
  const page = await open();
  await text(page, 'Crane');
  await still(page);
  // Nothing redraws while nothing moves.
  const drawn = await page.evaluate(() => new Promise(done => {
    let changes = 0;
    const watch = new MutationObserver(list => { changes += list.length; });
    watch.observe(document.querySelector('.fold-tree'), { subtree: true, attributes: true, childList: true, characterData: true });
    setTimeout(() => done(changes), 400);
  }));
  assert.equal(drawn, 0);
  const plain = await open({ javaScriptEnabled: false });
  assert.equal(await plain.locator('.fold-faces polygon').count(), 21);
  assert.ok(await plain.locator('.fold-scrub').isHidden());
  assert.ok(await plain.locator('.fold-nojs').isVisible());
  await Promise.all([page.close(), plain.close()]);
}

const checks = [firstView, scrubbing, retargeting, turning, touch, strayInput, reducedMotion, layout, idleAndFallback];
// Separate contexts, a few at a time so that animations still get their frames.
const queue = [...checks], failed = [];
await Promise.all([1, 2, 3].map(async () => {
  for (let check; (check = queue.shift());) {
    try { await check(); console.log('ok', check.name); }
    catch (error) { failed.push(check.name); console.error('FAIL', check.name, error.stack); }
  }
}));
await browser.close();
assert.deepEqual(errors, []);
assert.deepEqual(failed, []);
console.log('Fold tree browser checks pass');
