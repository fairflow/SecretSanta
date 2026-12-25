// Reads the thing for sale from the page it runs in. The extension and the bookmark button share it (build.sh puts it in the page),
// so it must stand alone: nothing from outside the function.
function grab() {
  const all = (s, r = document) => [...r.querySelectorAll(s)], tidy = s => String(s || '').replace(/\s+/g, ' ').trim();
  const meta = (...n) => n.map(x => document.querySelector(`meta[property="${x}"],meta[name="${x}"]`)?.content).find(Boolean) || '';
  const aside = 'dialog,[role=dialog],aside,nav,header,footer,[aria-hidden=true]';
  // shops publish the product as JSON-LD, sometimes nested in @graph or a list
  let product = null;
  const look = o => { if (!o || typeof o !== 'object' || product) return; if ([].concat(o['@type'] || []).includes('Product') && o.name) { product = o; return; } Object.values(o).forEach(look); };
  for (const s of all('script[type="application/ld+json"]')) { try { look(JSON.parse(s.textContent)); } catch {} }
  // a heading counts only if the page's own title agrees with it: chat panels and pop-ups have headings too
  const named = meta('og:title', 'twitter:title'), titles = (named + ' ' + document.title).toLowerCase().replace(/\s+/g, ' ');
  const heading = all('#productTitle,h1').map(h => tidy(h.innerText)).find(t => t && titles.includes(t.toLowerCase().slice(0, 40)));
  const title = tidy(product?.name) || heading || tidy(named) || tidy(document.title);
  // the picture: what the shop says it is, else the biggest one near the top
  const first = v => { const x = [].concat(v || [])[0]; return typeof x === 'string' ? x : x?.url || x?.contentUrl || ''; };
  const main = document.querySelector('#landingImage,#imgBlkFront');
  const biggest = () => all('img').map(i => [i, i.getBoundingClientRect()]).filter(([i, r]) => r.width >= 120 && r.height >= 120 && r.top + scrollY < 1600 && !i.closest(aside))
    .sort((a, b) => b[1].width * b[1].height - a[1].width * a[1].height)[0]?.[0];
  let image = '';
  for (const src of [first(product?.image), main?.dataset.oldHires || main?.currentSrc, meta('og:image:secure_url', 'og:image', 'twitter:image'), biggest()?.currentSrc]) {
    try { const u = new URL(src || '', location.href); if (src && /^https?:$/.test(u.protocol)) { u.protocol = 'https:'; image = u.href; break; } } catch {}
  }
  const offers = [].concat(product?.offers || [])[0] || {}, spec = [].concat(offers.priceSpecification || [])[0] || {};
  const amount = offers.price ?? offers.lowPrice ?? spec.price ?? meta('product:price:amount', 'og:price:amount'), cur = offers.priceCurrency || spec.priceCurrency || meta('product:price:currency', 'og:price:currency');
  const shown = tidy(document.querySelector('#corePrice_feature_div .a-offscreen,#corePriceDisplay_desktop_feature_div .a-offscreen')?.textContent);
  return {
    title: title.slice(0, 200), url: location.href, image: image.length > 2000 ? '' : image, note: String(getSelection() || '').trim().slice(0, 1000),
    price: amount ? ({ GBP: '£', EUR: '€', USD: '$' }[cur] || (cur ? cur + ' ' : '')) + amount : shown.slice(0, 40),
  };
}
