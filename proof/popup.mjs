import {mkdirSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
const ext = resolve(process.argv[2], 'dist'), out = resolve('proof/out');
mkdirSync(out, {recursive: true});
const ctx = await chromium.launchPersistentContext(mkdtempSync(tmpdir() + '/p-'), {channel: 'chromium', args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`]});
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
console.log(ctx.browser()?.version() || '', sw.url());
let bad = 0;
for (const host of ['github.com', 'en.wikipedia.org']) {
  const site = await ctx.newPage();
  await site.goto(`https://${host}/`, {waitUntil: 'domcontentloaded'});
  await site.bringToFront();
  const [popup] = await Promise.all([ctx.waitForEvent('page'), sw.evaluate(() => chrome.tabs.create({url: 'popup.html', active: false}).then(() => 0))]);
  await popup.waitForFunction(() => document.querySelector('#write-style')?.textContent.trim(), null, {polling: 200, timeout: 30000});
  const target = await popup.evaluate(() => document.querySelector('#write-style').textContent.trim().replace(/\s+/g, ' ').slice(0, 120));
  await popup.bringToFront();
  await popup.evaluate(() => document.querySelector('#find-styles-btn').click());
  await popup.waitForFunction(() => document.querySelector('#pct')?.firstChild.style.opacity === '0', null, {polling: 300, timeout: 120000});
  await popup.waitForTimeout(2000);
  const res = await popup.evaluate(() => {
    const ids = [...document.querySelectorAll('[id^="search-result-"]')].map((e) => e.id);
    const err = document.querySelector('#search-results-error');
    return {total: document.querySelector('.search-results-nav [data-type="num"]')?.textContent,
      firstPage: {archive: ids.filter((i) => i.includes('-uso-')).length, usw: ids.filter((i) => i.includes('-usw-')).length},
      error: err && !err.hidden ? `${err.textContent} | ${err.title}` : ''};
  });
  console.log(host, '|', target, '|', JSON.stringify(res));
  await popup.screenshot({path: `${out}/${host}.png`});
  if (!res.firstPage.archive || res.error) bad++;
  await popup.close(); await site.close();
}
await ctx.close();
process.exit(bad ? 1 : 0);
