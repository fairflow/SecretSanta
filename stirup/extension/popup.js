// Adds the page in front of you to your own list. To set it up, open it once while you're logged in to the Stir-up Sunday page.
const $ = i => document.getElementById(i);
const say = (t, bad) => { $('msg').textContent = t; $('msg').className = bad ? 'err' : ''; };
let page = null, home = null;

// Runs inside the page.
function grab() {
  const meta = (...n) => n.map(x => document.querySelector(`meta[property="${x}"],meta[name="${x}"]`)?.content).find(Boolean) || '';
  if (meta('stirup') === 'app') { let token = ''; try { token = localStorage.getItem('stirup') || ''; } catch {} return { app: location.href.split('#')[0].replace(/[^/]*$/, ''), token }; }
  // shops publish the product as JSON-LD, sometimes nested in @graph or a list
  let product = null;
  const look = o => { if (!o || typeof o !== 'object' || product) return; if ([].concat(o['@type'] || []).includes('Product')) { product = o; return; } Object.values(o).forEach(look); };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) { try { look(JSON.parse(s.textContent)); } catch {} }
  const offer = [].concat(product?.offers || [])[0] || {}, img = [].concat(product?.image || [])[0];
  const amount = offer.price ?? offer.lowPrice ?? meta('product:price:amount', 'og:price:amount'), cur = offer.priceCurrency || meta('product:price:currency', 'og:price:currency');
  const src = meta('og:image') || (typeof img === 'string' ? img : img?.url) || '';
  let image = ''; try { image = src && new URL(src, location.href).href; } catch {}
  return {
    title: String(product?.name || document.querySelector('h1')?.innerText || meta('og:title') || document.title).trim().slice(0, 200),
    url: location.href, image, price: amount ? ({ GBP: '£', EUR: '€', USD: '$' }[cur] || (cur ? cur + ' ' : '')) + amount : '',
    note: String(getSelection() || '').trim().slice(0, 1000),
  };
}
async function call(h, action, data = {}) {
  let r, j;
  try { r = await fetch(h.app + 'api.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, token: h.token, action }) }); j = await r.json(); }
  catch { throw Error("Can't reach the server. Try again in a moment."); }
  if (!r.ok) throw Error(j.login ? 'You have been logged out. Log in on the Stir-up Sunday page, then click this there once.' : j.error);
  return j;
}
const nameOf = s => s.people.find(p => p.id === s.me).name;

async function init() {
  home = (await chrome.storage.local.get('home')).home || null;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try { page = (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: grab }))[0].result; }
  catch { return say("This page can't be read. Try it on a shop's page.", true); }
  if (page.app) {
    if (!page.token) return say('Log in on this page first, then click here again.');
    const me = nameOf(await call(page, 'state'));
    $('join').textContent = `Connect to ${me}'s list`; $('join').hidden = false;
    $('join').onclick = async () => { await chrome.storage.local.set({ home: { app: page.app, token: page.token } }); $('join').hidden = true; say(`Connected. On a shop's page, click this to put the thing on ${me}'s list.`); };
    return;
  }
  if (!home) return say('First, open your Stir-up Sunday page, log in, and click this button there once.');
  const me = nameOf(await call(home, 'state'));
  $('h').textContent = `Onto ${me}'s list`;
  for (const k of ['title', 'price', 'note']) $(k).value = page[k];
  if (/^https:/.test(page.image)) { $('pic').src = page.image; $('pic').hidden = false; }
  $('f').hidden = false;
  $('f').onsubmit = async e => {
    e.preventDefault(); $('go').disabled = true; say('Saving…');
    try { await call(home, 'wish', { title: $('title').value, kind: $('kind').value, price: $('price').value, note: $('note').value, url: page.url, image: page.image }); $('f').hidden = true; say(`It's on ${me}'s list.`); }
    catch (x) { say(x.message, true); $('go').disabled = false; }
  };
}
init().catch(e => say(e.message, true));
