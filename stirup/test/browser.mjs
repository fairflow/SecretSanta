// Drives the real page, the extension and the demo in Chromium.   ./build.sh && node stirup/test/browser.mjs [screenshot folder]
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = new URL('../', import.meta.url).pathname, shots = process.argv[2], tmp = mkdtempSync(join(tmpdir(), 'stirup-'));
const env = { ...process.env, STIRUP_DATA: join(tmp, 'data') }, app = 'http://127.0.0.1:8229/';
const php = spawn('php', ['-S', '127.0.0.1:8229', '-t', join(root, 'dist/site')], { env, stdio: 'ignore' });
const shop = createServer((q, r) => { r.setHeader('Content-Type', 'text/html; charset=utf-8'); r.end(q.url === '/bare' ? `<title>Blue teapot : Shop.example</title><div><h1>Chat history</h1></div><h1 id="productTitle"> Blue  teapot </h1><img src="//127.0.0.1:8239/small.png" width=40 height=40><img src="/big.png" width=300 height=300><div id="corePrice_feature_div"><span class="a-offscreen">£18.00</span></div>`
  : `<title>Shop</title><h1>Menu</h1><meta property="og:image" content="https://127.0.0.1:1/k.jpg"><script type="application/ld+json">{"@graph":[{"@type":"Product","name":"Copper kettle","offers":{"price":"39.50","priceCurrency":"GBP"}}]}</script>`); }).listen(8239);
const pw = execFileSync('php', [join(root, 'site/api.php'), 'create', 'Christmas 2027', 'Robin', 'robin@example.com', '2027'], { env }).toString().trim();
const ctx = await chromium.launchPersistentContext(join(tmp, 'profile'), { channel: 'chromium', viewport: { width: 1200, height: 900 }, args: [`--disable-extensions-except=${root}extension`, `--load-extension=${root}extension`] });
const errors = [], watch = p => { p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(e.message)); return p; };
const snap = (p, n) => shots && p.screenshot({ path: join(shots, n + '.png'), fullPage: true });
const login = async (p, who, password) => { await p.goto(app); await p.fill('#lWho', who); await p.fill('#lPw', password); await p.click('#fLogin button'); await p.waitForSelector('#app:not([hidden])'); };
try {
  const a = watch(await ctx.newPage());
  await a.goto(app); await a.fill('#lWho', 'Robin'); await a.fill('#lPw', 'nope'); await a.click('#fLogin button'); await a.waitForFunction(() => document.querySelector('#lErr').textContent.includes('do not match')); await snap(a, 'login');
  await login(a, 'Robin', pw);
  // the administrator adds people, one by email
  await a.click('#boss summary');
  const pws = {};
  for (const [n, mail] of [['Nan', 'nan@example.com'], ['Jo', '']]) {
    await a.click('#newP'); await a.fill('#pName', n); await a.fill('#pMail', mail); pws[n] = await a.inputValue('#pPw'); if (!mail) await a.uncheck('#pSend');
    await a.click('#pGo'); await a.waitForSelector(`#ppl >> text=${n}`);
  }
  assert(readFileSync(join(env.STIRUP_DATA, 'mail.log'), 'utf8').includes(pws.Nan));
  // a wish with an uploaded picture
  writeFileSync(join(tmp, 'p.png'), execFileSync('php', ['-r', '$i=imagecreatetruecolor(1600,900);imagefilledrectangle($i,0,0,1600,900,0x2f8a4c);imagepng($i);'], { maxBuffer: 1e8 }));
  await a.click('#add'); await a.fill('#wTitle', 'Green <i>scarf</i>'); await a.setInputFiles('#wFile', join(tmp, 'p.png')); await a.waitForSelector('#wPic:not([hidden])'); await a.click('#wSave');
  await a.waitForFunction(() => document.querySelector('#mine img')?.naturalWidth === 480);
  // the extension: connect on the site, then clip from a shop
  const id = await (async () => { const p = await ctx.newPage(); await p.goto('chrome://extensions'); const i = await p.evaluate(() => new Promise(r => chrome.developerPrivate.getExtensionsInfo({}, x => r(x.find(e => e.name.startsWith('Stir')).id)))); await p.close(); return i; })();
  const popup = async (from) => { // the popup as a tab: point its "active tab" at the page under test, and lend it the click's permission
    const p = watch(await ctx.newPage()); const got = await from.evaluate(src('popup.js', 'atHome')) || await from.evaluate(src('grab.js', 'grab'));
    await p.addInitScript(g => { chrome.tabs.query = async () => [{ id: 1 }]; chrome.scripting.executeScript = async () => [{ result: g }]; }, got);
    await p.goto(`chrome-extension://${id}/popup.html`); return p;
  };
  function src(file, name) { const s = readFileSync(join(root, 'extension', file), 'utf8'), i = s.indexOf(`function ${name}()`); return '(' + s.slice(i, s.indexOf('\n}\n', i) + 2) + ')()'; }
  let x = await popup(a); await x.click('#join'); assert.match(await x.textContent('#msg'), /Connected/); await x.close();
  const sp = await ctx.newPage(); await sp.goto('http://127.0.0.1:8239/kettle');
  x = await popup(sp); await x.waitForSelector('#f:not([hidden])'); assert.equal(await x.textContent('#h'), "Onto Robin's list"); assert.equal(await x.inputValue('#title'), 'Copper kettle'); assert.equal(await x.inputValue('#price'), '£39.5' + '0');
  await snap(x, 'extension'); await x.click('#go'); await x.waitForFunction(() => document.querySelector('#msg').textContent.includes("Robin's list")); await x.close();
  // the bookmark button, from the shop
  await a.reload(); await a.waitForSelector('#mine >> text=Copper kettle');
  const mark = decodeURIComponent((await a.getAttribute('#mark', 'href')).slice('javascript:'.length));
  const wish = async from => { const [w] = await Promise.all([ctx.waitForEvent('page'), from.evaluate(mark)]); watch(w); await w.waitForSelector('#dWish[open]'); return w; };
  let w = await wish(sp); assert.equal(await w.inputValue('#wTitle'), 'Copper kettle'); assert.equal(await w.inputValue('#wPrice'), '£39.50'); await w.click('#wNo'); await w.waitForEvent('close');
  // a page with a chat panel's heading first and no product data; the list already open gets the wish, and no tab is left behind
  await sp.goto('http://127.0.0.1:8239/bare'); const open = ctx.pages().length;
  w = await wish(sp); await snap(w, 'small'); assert.equal(await w.inputValue('#wTitle'), 'Blue teapot'); assert.equal(await w.inputValue('#wPrice'), '£18.00'); assert.equal(await w.getAttribute('#wPic', 'src'), 'https://127.0.0.1:8239/big.png');
  await Promise.all([w.waitForEvent('close'), w.click('#wSave')]); await a.waitForSelector('#mine >> text=Blue teapot', { timeout: 5000 }); assert.equal(ctx.pages().length, open);
  // Nan, on another device
  const other = await chromium.launch(), n = watch(await (await other.newContext({ viewport: { width: 390, height: 844 } })).newPage());
  await login(n, 'nan@example.com', pws.Nan); await n.click('[data-do=wish]'); await n.fill('#wTitle', 'Bed socks'); await n.click('#wSave'); await n.waitForSelector('#mine >> text=Bed socks');
  const kettle = n.locator('#list article', { hasText: 'kettle' }); await kettle.getByText('Comment').click(); await kettle.locator('input[id^=say]').fill('Robin has one already?'); await kettle.getByText('Post').click(); await n.waitForSelector('text=hidden from Robin');
  await kettle.getByText("I'll get this").click(); await n.waitForSelector("text=You've got this");
  await a.reload(); await a.waitForSelector('#mine article'); const txt = await a.innerText('body'); assert(!txt.includes('has one already') && !txt.includes('Someone has got'));
  // stir by dragging the spoon three times round
  await n.locator('#pic').scrollIntoViewIfNeeded(); const b = await n.locator('#pic').boundingBox(), cx = b.x + b.width / 2, cy = b.y + b.height / 2; await n.mouse.move(cx + 80, cy); await n.mouse.down(); for (let i = 1; i <= 80; i++) await n.mouse.move(cx + 80 * Math.cos(i * .25), cy + 80 * Math.sin(i * .25)); await n.mouse.up();
  await n.waitForSelector("text=You've stirred"); await snap(n, 'phone');
  await a.click('[data-do=stir]'); await a.waitForSelector("text=You've stirred"); await a.click('#boss summary'); await snap(a, 'admin');
  await a.click('#drawAny'); await a.click('#sureY'); await a.click('[data-do=show]'); await a.waitForSelector('.reveal strong'); await snap(a, 'drawn');
  assert(await n.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await a.click('#out'); await a.waitForSelector('#fLogin:not([hidden])');
  // the demo, start to finish
  const d = watch(await other.newPage({ viewport: { width: 1200, height: 900 } })); await d.goto('file://' + join(root, 'dist/demo.html')); await d.waitForSelector('#app:not([hidden])'); await snap(d, 'demo');
  await d.click('[data-do=stir]'); await d.click('[data-do=draw]'); await d.click('[data-do=show]'); await d.click('[data-do=go]'); await d.fill('#askQ', 'What size?'); await d.click('#fAsk button'); await d.waitForSelector('#fAsk >> text=No answer yet');
  const to = await d.textContent('.reveal strong'); await d.selectOption('#as', { label: to }); await d.waitForSelector('text=Your secret elf asks'); await d.emulateMedia({ colorScheme: 'dark' }); await snap(d, 'demo-dark'); await other.close();
  assert.deepEqual(errors, []); console.log('page, extension and demo work');
} finally { await ctx.close(); php.kill(); shop.close(); }
