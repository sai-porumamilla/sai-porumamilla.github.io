// Run against a built site: node tests/simulator.browser.mjs http://127.0.0.1:4317 [screenshot dir]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || '/Users/saiporumamilla/.t3/runtime/versions/0.1.17/node_modules/playwright-core');

const base = (process.argv[2] || 'http://127.0.0.1:4317').replace(/\/$/, '');
const url = base + '/studio/simulator/';
const shots = process.argv[3];
if (shots) await mkdir(shots, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-proxy-server', '--enable-unsafe-swiftshader'] });
const errors = [];
async function open({ width = 1440, height = 900, location = url, init, ...options } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, ...options });
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  if (init) await page.addInitScript(init);
  await page.goto(location, { waitUntil: 'domcontentloaded' });
  return page;
}
const ready = page => page.waitForFunction(() => document.querySelector('#angle')?.textContent.includes('°'));
const drawn = page => page.locator('canvas').screenshot();
const target = page => page.locator('#fold').inputValue();
const twoFrames = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function controls() {
  const p = await open({ reducedMotion: 'reduce' });
  await ready(p);
  assert.equal(await p.locator('h1').count(), 1);
  assert.equal(await p.locator('.sim-caption h2').textContent(), 'Waterbomb base');
  assert.equal(await p.locator('.sim-map > svg path.M').count(), 4);
  assert.equal(await p.locator('.sim-map > svg path.V').count(), 2);
  let still = false, initial = await drawn(p); // the flat sheet settles for a moment after loading, then must stay put
  for (let i = 0; i < 20 && !still; i++) {
    await p.waitForTimeout(250);
    const now = await drawn(p);
    still = initial.equals(now); initial = now;
  }
  assert.ok(still, 'no automatic orbit');
  assert.equal(await target(p), '0');
  const canvas = p.locator('canvas');
  await canvas.press('ArrowRight');
  assert.ok(await canvas.evaluate(c => c.matches(':focus-visible') && getComputedStyle(c).outlineStyle !== 'none'));
  const turned = await drawn(p);
  assert.ok(!turned.equals(initial), 'keyboard orbit');
  await p.getByRole('button', { name: /Orbit left/ }).click();
  const rotated = await drawn(p);
  assert.ok(!rotated.equals(turned), 'button orbit');
  const { x, y } = await canvas.boundingBox();
  await p.mouse.move(x + 80, y + 80);
  await p.mouse.down();
  await p.mouse.move(x + 180, y + 120, { steps: 6 });
  await p.mouse.up();
  assert.ok(!(await drawn(p)).equals(rotated), 'mouse orbit');
  await p.evaluate(() => {
    window.angles = [];
    const angle = document.querySelector('#angle');
    new MutationObserver(() => angles.push(parseFloat(angle.textContent))).observe(angle, { childList: true });
  });
  await p.getByRole('slider', { name: 'Fold', exact: true }).fill('65');
  await p.waitForFunction(() => parseFloat(document.querySelector('#angle').textContent) > 10);
  await p.waitForFunction(() => angles.some(a => a > 80));
  assert.ok(await p.evaluate(() => angles.some(a => a > 0 && a < 80)), 'paper eases to the target');
  assert.match(await p.locator('#strain').textContent(), /%$/);
  assert.equal(await p.locator('.sim-settings [aria-live]').count(), 0);
  await p.locator('#reset').click();
  assert.equal(await target(p), '0');
  await p.getByRole('button', { name: 'Play fold' }).click();
  await p.waitForFunction(() => document.querySelector('#fold').valueAsNumber > 1);
  await p.getByRole('button', { name: 'Pause fold' }).click();
  const paused = await target(p);
  await p.waitForTimeout(250);
  assert.equal(await target(p), paused);
  await p.locator('[value="hypar"]').click();
  await p.waitForSelector('.sim-caption h2:text("Hypar")');
  assert.equal(new URL(p.url()).hash, '#p=hypar');
  assert.equal(await target(p), '0');
  await p.locator('#fold').press('End');
  await p.waitForFunction(() => parseFloat(document.querySelector('#strain').textContent) > .1);
  await p.close();
}

async function touch() {
  const p = await open({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await ready(p);
  const canvas = p.locator('canvas');
  assert.equal(await canvas.evaluate(c => c.width / c.clientWidth), 2);
  const cdp = await p.context().newCDPSession(p);
  const box = await canvas.boundingBox();
  async function swipe(dx, dy) {
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    for (let i = 0; i <= 8; i++) await send(i ? 'touchMove' : 'touchStart',
      [{ x: box.x + 70 + i * dx / 8, y: box.y + 180 + i * dy / 8 }]);
    await send('touchEnd', []);
  }
  const before = await drawn(p);
  await swipe(120, 0);
  assert.ok(!before.equals(await drawn(p)), 'horizontal touch drag turns the paper');
  await swipe(0, -130);
  await p.waitForFunction(() => scrollY > 20);
  await p.close();
}

async function layout(width) {
  const height = width < 500 ? 844 : 900;
  const p = await open({ width, height, location: url + '#p=miura' });
  await ready(p);
  await p.waitForSelector('.plots polyline');
  assert.equal(await p.locator('.sim-caption h2').textContent(), 'Miura-ori');
  if (width === 390 || width === 1440) {
    for (const selector of ['canvas', '#fold']) {
      const box = await p.locator(selector).boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= height, width + ' first screen ' + selector);
    }
  }
  if (width < 500) {
    const small = await p.locator('.workbench button, main input, summary').evaluateAll(items =>
      items.filter(e => e.offsetHeight < 44 || e.offsetWidth < 44).map(e => e.outerHTML));
    assert.deepEqual(small, []);
  }
  await p.locator('#fold').fill('50');
  await p.waitForFunction(() => parseFloat(document.querySelector('#angle').textContent) > 40);
  const views = [];
  for (const mode of ['paper', 'strain', 'mv']) {
    await p.locator('[value="' + mode + '"]').click();
    assert.equal(await p.locator('.heat').isVisible(), mode === 'strain');
    await p.evaluate(() => { document.activeElement.blur(); scrollTo({ top: 0, behavior: 'instant' }); });
    await twoFrames(p);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('main .sheet, main canvas, main button')].every(e => e.getBoundingClientRect().right <= innerWidth + 1)),
    width + ' fits ' + mode);
    if (width >= 390) {
      if (shots) await p.screenshot({ path: shots + '/' + width + '-' + mode + '.png', fullPage: true });
      views.push(await drawn(p));
    }
  }
  assert.equal(new Set(views.map(v => v.toString('base64'))).size, views.length, 'three distinct views');
  await p.locator('summary').click();
  assert.ok(await p.evaluate(() => document.querySelector('table').getBoundingClientRect().right <= innerWidth));
  await p.close();
}

async function charts() {
  const p = await open();
  const data = await (await p.request.get(base + '/assets/js/studio/strain-data.json')).json();
  await p.waitForSelector('.plots polyline');
  assert.equal(await p.locator('.plots svg').count(), 2);
  for (const chart of await p.locator('.plots section').all()) {
    assert.equal(await chart.locator('polyline').count(), 3);
    const contrast = await chart.evaluate(box => {
      function luminance(css) {
        const [r, g, b] = css.match(/\d+/g).map(n => n / 255).map(c =>
          c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
        return .2126 * r + .7152 * g + .0722 * b;
      }
      const paper = luminance(getComputedStyle(box).backgroundColor);
      return [...box.querySelectorAll('polyline')].map(line => (paper + .05) / (luminance(getComputedStyle(line).stroke) + .05));
    });
    assert.ok(contrast.every(value => value >= 3), 'line contrast');
    for (const name of ['Waterbomb', 'Miura-ori', 'Hypar']) assert.ok(await chart.locator('svg').getByText(name).isVisible());
    await chart.locator('input').press('End');
    assert.match(await chart.locator('.reading').textContent(), /Fold 100%/);
    await chart.locator('svg').hover({ position: { x: 42, y: 100 } });
    assert.match(await chart.locator('.reading').textContent(), /Fold 0%/);
  }
  assert.match(await p.locator('.lab-notes').innerText(), /pass through itself/);
  assert.equal(await p.locator('.lab-notes a').getAttribute('href'), 'https://origamisimulator.org/');
  await p.locator('summary').click();
  const rows = await p.locator('tbody tr').evaluateAll(rows => rows.map(r => [...r.cells].map(c => c.textContent)));
  assert.equal(rows.length, 63);
  for (const [key, name] of Object.entries({ waterbomb: 'Waterbomb base', miura: 'Miura-ori', hypar: 'Hypar' })) {
    assert.deepEqual(rows.filter(row => row[1] === name), data[key].sweep.map(d =>
      [d.fold + '%', name, d.meanFoldDeg.toFixed(1) + '°', (100 * d.maxStrain).toFixed(2) + '%']));
  }
  await p.close();
}

async function links() {
  const p = await open({ location: base + '/studio/' });
  assert.equal(await p.getByRole('link', { name: 'Fold simulator' }).getAttribute('href'), '/studio/simulator/');
  assert.ok(await p.locator('.fold-sim').isHidden());
  await p.getByRole('button', { name: 'Waterbomb base' }).click();
  await p.getByRole('link', { name: 'See it fold' }).click();
  await ready(p);
  assert.equal(new URL(p.url()).hash, '#p=waterbomb');
  await p.goto(base + '/studio/builder/');
  await p.waitForSelector('.builder');
  assert.ok(await p.locator('.b-sim').isHidden());
  await p.locator('[data-act="flip"]').click();
  assert.ok(await p.locator('.b-sim').isHidden());
  await p.locator('[data-start="kite"]').click();
  const hash = new URL(p.url()).hash;
  await p.getByRole('link', { name: 'Shape in 3D' }).click();
  await ready(p);
  assert.equal(p.url(), url + hash);
  assert.match(await p.locator('.sim-caption').textContent(), /Builder/);
  assert.equal(await target(p), '100');
  await p.getByRole('link', { name: 'Back to the builder' }).click();
  await p.waitForSelector('.builder');
  assert.equal(new URL(p.url()).hash, hash);
  await p.goto(url + '#s=!bad');
  await p.waitForSelector('#sim-status:not(:empty)');
  await p.locator('[value="miura"]').click();
  await ready(p);
  await p.close();
}

async function lifecycle() {
  const p = await open({ init: () => {
    window.messages = [];
    window.draws = 0;
    const draw = WebGL2RenderingContext.prototype.drawArrays;
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      draws++;
      return draw.apply(this, args);
    };
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest) {
      window.messages.push(message.type);
      return post.call(this, message, ...rest);
    };
  } });
  await ready(p);
  await p.waitForFunction(() => draws > 0);
  await p.evaluate(() => document.fonts.ready);
  await twoFrames(p);
  const idle = await p.evaluate(() => draws);
  await p.waitForTimeout(250);
  assert.equal(await p.evaluate(() => draws), idle, 'no redraw while idle');
  await p.evaluate(() => {
    for (const hidden of [true, false]) {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });
  assert.deepEqual(await p.evaluate(() => messages.slice(-2)), ['pause', 'resume']);
  await p.setViewportSize({ width: 1024, height: 900 });
  await p.waitForFunction(() => {
    const canvas = document.querySelector('canvas');
    return canvas.width === canvas.clientWidth;
  });
  await p.evaluate(() => {
    window.loss = document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
    loss.loseContext();
  });
  await p.waitForSelector('#sim-status:not(:empty)');
  await p.evaluate(() => loss.restoreContext());
  await p.waitForSelector('#sim-status:empty', { state: 'attached' });
  const before = await drawn(p);
  await p.locator('canvas').press('ArrowUp');
  assert.ok(!before.equals(await drawn(p)), 'draws again after restoration');
  await p.close();
}

async function fallback(options, message) {
  const p = await open(options);
  await p.locator('main').getByText(message).first().waitFor();
  assert.ok(await p.locator('.workbench').isHidden());
  await p.close();
}

const checks = {
  controls, touch, links, charts, lifecycle,
  noJS: () => fallback({ javaScriptEnabled: false }, /Turn on JavaScript/),
  noGL: () => fallback({ init: () => { HTMLCanvasElement.prototype.getContext = () => null; } }, /needs WebGL2/),
  noWorker: () => fallback({ init: () => { window.Worker = undefined; } }, /supports module workers/),
  ...Object.fromEntries([320, 360, 390, 1024, 1440].map(width => [width, () => layout(width)]))
};
try {
  const queue = Object.entries(checks);
  async function run() {
    while (queue.length) {
      const [name, check] = queue.shift();
      try { await check(); console.log('ok', name); }
      catch (error) { console.error('FAIL', name, error); process.exitCode = 1; }
    }
  }
  await Promise.all(Array.from({ length: 4 }, run));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
