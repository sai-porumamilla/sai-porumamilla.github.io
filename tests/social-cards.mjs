// Makes the link-preview card for each case study from its own page. Run it after changing a title or cover:
// node tests/social-cards.mjs http://127.0.0.1:4317 assets/img/social
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const [base, out] = process.argv.slice(2);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(base + '/');
const studies = await page.$$eval('.palette [data-href]', items => items.map(item => item.dataset.href).filter(href => /^\/.*\/$/.test(href)));
for (const path of new Set(studies)) {
  await page.goto(new URL(path, base).href);
  const id = await page.evaluate(async () => {
    const cover = document.querySelector('.gatefold-cover');
    if (!cover) return;
    const title = document.querySelector('.gatefold-notes h1').textContent;
    const line = document.querySelector('.gatefold-notes .lede').textContent;
    const { src } = cover.querySelector('img');
    const { backgroundColor } = getComputedStyle(cover);
    document.body.innerHTML = `<div style="position:fixed;inset:0;display:grid;grid-template-columns:1fr 600px;background:var(--card)">
      <div style="padding:64px 40px 56px 64px;display:flex;flex-direction:column;justify-content:center">
        <h1 style="font-size:64px;line-height:1.1;margin:0 0 24px"></h1>
        <p style="font-size:27px;line-height:1.4;margin:0 0 36px"></p>
        <p style="font-weight:700;font-size:23px;margin:0;color:var(--award-ink)">Sai Porumamilla</p>
      </div>
      <div style="display:grid;place-items:center;background:${backgroundColor}"><img src="${src}" alt="" style="width:100%"></div>
    </div>`;
    document.querySelector('h1').textContent = title;
    document.querySelector('p').textContent = line;
    await Promise.all([document.fonts.ready, document.querySelector('img').decode()]);
    return cover.dataset.project;
  });
  if (id) await page.screenshot({ path: `${out}/${id}.jpg`, type: 'jpeg', quality: 85 });
}
await browser.close();
