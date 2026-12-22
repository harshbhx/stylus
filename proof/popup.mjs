import {mkdirSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {createServer} from 'node:https';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {execSync} from 'node:child_process';
const USW = 'https://userstyles.world/api/index/uso-format';
const live = await fetch(USW).then(async (r) => ({status: r.status, text: await r.text()}), (e) => ({status: String(e), text: ''}));
const usable = live.status === 200 && live.text.length > 1e6;
console.log('userstyles.world answers this runner:', live.status, 'length', live.text.length, usable ? '' : JSON.stringify(live.text.slice(0, 160)));
const extra = [];
if (!usable) { // serve the copy saved today so that only the archive URL differs between the two runs
  execSync('openssl req -x509 -newkey rsa:2048 -nodes -keyout /tmp/k.pem -out /tmp/c.pem -days 2 -subj /CN=userstyles.world', {stdio: 'ignore'});
  const body = gunzipSync(readFileSync('proof/usw.json.gz'));
  createServer({key: readFileSync('/tmp/k.pem'), cert: readFileSync('/tmp/c.pem')}, (q, r) => { const ok = q.url.startsWith('/api/index'); r.writeHead(ok ? 200 : 404, {'content-type': 'application/json'}); r.end(ok ? body : ''); }).listen(8443);
  extra.push('--host-resolver-rules=MAP userstyles.world:443 127.0.0.1:8443', '--ignore-certificate-errors');
  console.log('using the saved userstyles.world index, bytes', body.length);
}
const ext = resolve(process.argv[2], 'dist'), out = resolve('proof/out');
mkdirSync(out, {recursive: true});
const ctx = await chromium.launchPersistentContext(mkdtempSync(tmpdir() + '/p-'), {channel: 'chromium', args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, ...extra]});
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
  await popup.setViewportSize({width: 300, height: 620});
  await popup.screenshot({path: `${out}/${host}.png`});
  const ids = new Set();
  const grab = () => popup.evaluate(() => [...document.querySelectorAll('[id^="search-result-"]')].map((e) => e.id));
  const total = await popup.evaluate(() => document.querySelector('.search-results-nav [data-type="num"]')?.textContent);
  for (let page = 0; page < 40; page++) {
    (await grab()).forEach((i) => ids.add(i));
    if (!await popup.evaluate(() => { const b = document.querySelector('.search-results-nav [data-type="next"]'); return b && !b.disabled && (b.click(), true); })) break;
    await popup.waitForTimeout(700);
  }
  const count = (k) => [...ids].filter((i) => i.includes(k)).length;
  const error = await popup.evaluate(() => { const e = document.querySelector('#search-results-error'); return e && !e.hidden ? `${e.textContent} | ${e.title}` : ''; });
  console.log(`${host} | popup is for: ${target} | total shown: ${total} | from the archive: ${count('-uso-')} | from userstyles.world: ${count('-usw-')} | error: ${error || 'none'}`);
  if (!count('-usw-')) { console.log('harness problem: userstyles.world styles are missing'); bad++; }
  if (!count('-uso-')) bad++;
  await popup.close(); await site.close();
}
await ctx.close();
process.exit(bad ? 1 : 0);
