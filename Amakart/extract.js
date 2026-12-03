// Pure parsers shared by the popup (fetched HTML) and tab scraping (live page document).
const num = (s) => {
  const m = String(s ?? '').replace(/,/g, '').match(/\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
};

function parseCount(s) {
  const m = String(s ?? '').replace(/[(),\s]/g, '').match(/^(\d+(?:\.\d+)?)([kKlLmM]?)$/);
  if (!m) return null;
  const mult = { k: 1e3, l: 1e5, m: 1e6 }[m[2].toLowerCase()] || 1;
  return Math.round(parseFloat(m[1]) * mult);
}

function imgSrc(img) {
  if (!img) return '';
  for (const attr of ['src', 'data-src']) {
    const v = img.getAttribute(attr) || '';
    if (v.startsWith('https://')) return v;
  }
  const first = (img.getAttribute('srcset') || '').trim().split(/\s+/)[0];
  return first.startsWith('https://') ? first : '';
}

export function parseAmazon(doc) {
  if (doc.querySelector('form[action*="validateCaptcha"]')) {
    throw new Error('Amazon is asking for a captcha. Open amazon.in once and solve it.');
  }
  const items = [];
  doc.querySelectorAll('div[data-component-type="s-search-result"][data-asin]').forEach((el) => {
    const asin = el.getAttribute('data-asin');
    if (!asin || el.querySelector('.puis-sponsored-label-text, [aria-label="Sponsored"]')) return;
    const title = (el.querySelector('h2')?.textContent || '').replace(/\s+/g, ' ').trim();
    const price = num(el.querySelector('.a-price:not(.a-text-price) .a-offscreen')?.textContent);
    if (!title || !price) return;
    const mrp = num(el.querySelector('.a-price.a-text-price .a-offscreen')?.textContent);
    const rating = num(el.querySelector('.a-icon-alt')?.textContent);
    const reviews = parseCount(el.querySelector('a[href*="customerReviews"] span, span.s-underline-text')?.textContent);
    items.push({
      store: 'amazon', title, price, mrp: mrp > price ? mrp : null,
      rating: rating && rating <= 5 ? rating : null, reviews,
      image: imgSrc(el.querySelector('img.s-image')),
      link: `https://www.amazon.in/dp/${asin}`,
      badge: el.querySelector('i.a-icon-prime') ? 'Prime' : '',
    });
  });
  if (!items.length) throw new Error('No products could be read from Amazon.');
  return items;
}

const FK_PRODUCT = 'a[href*="/p/itm"]';
const FK_SKIP_LEAF = /compare|sponsored|assured|bestseller|^ad$|off$|^free|delivery|^\d/i;

function fkLink(href) {
  const u = new URL(href, 'https://www.flipkart.com');
  const pid = u.searchParams.get('pid');
  return { path: u.pathname, url: `https://www.flipkart.com${u.pathname}${pid ? `?pid=${pid}` : ''}` };
}

function fkCard(a) {
  const key = fkLink(a.getAttribute('href')).path;
  let el = a;
  for (let i = 0; i < 8 && el.parentElement; i++) {
    const keys = new Set([...el.parentElement.querySelectorAll(FK_PRODUCT)].map((x) => fkLink(x.getAttribute('href')).path));
    if (keys.size > 1 || (keys.size === 1 && !keys.has(key))) break;
    el = el.parentElement;
  }
  return el;
}

// Reads the JSON blob Flipkart embeds in the page, which is more stable than its CSS classes.
function fkFromState(doc) {
  const text = [...doc.scripts].map((s) => s.textContent).find((t) => t.includes('__INITIAL_STATE__'));
  if (!text) return [];
  const start = text.indexOf('{', text.indexOf('__INITIAL_STATE__'));
  if (start < 0) return [];
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { end = i + 1; break; }
  }
  if (end < 0) return [];
  const root = JSON.parse(text.slice(start, end));
  const items = [];
  const seen = new Set();
  const walk = (o, d) => {
    if (!o || typeof o !== 'object' || d > 40) return;
    const v = o.productInfo?.value;
    if (v && v.baseUrl && v.titles && v.pricing) {
      try {
        const link = fkLink(v.baseUrl);
        const price = num(v.pricing.finalPrice?.value);
        if (price && !seen.has(link.path)) {
          seen.add(link.path);
          const mrp = Math.max(0, ...(v.pricing.prices || []).map((p) => num(p.value) || 0));
          const base = String(v.titles.newTitle || v.titles.title || '').trim();
          const brand = String(v.productBrand || '').trim();
          const title = brand && !base.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${base}` : base;
          const img = (v.media?.images?.[0]?.url || '').replace('{@width}', '400').replace('{@height}', '400').replace('{@quality}', '70');
          if (title) {
            items.push({
              store: 'flipkart', title, price, mrp: mrp > price ? mrp : null,
              rating: num(v.rating?.average) || null, reviews: num(v.rating?.count) || null,
              image: img.startsWith('https://') ? img : '', link: link.url,
              badge: v.availability?.displayState === 'in_stock' && v.flipkartAssured ? 'Assured' : '',
            });
          }
        }
      } catch { /* skip malformed product */ }
    }
    for (const k in o) walk(o[k], d + 1);
  };
  walk(root, 0);
  return items;
}

function fkFromDom(doc) {
  const seen = new Set();
  const items = [];
  doc.querySelectorAll(FK_PRODUCT).forEach((a) => {
    let link;
    try { link = fkLink(a.getAttribute('href')); } catch { return; }
    if (seen.has(link.path)) return;
    seen.add(link.path);

    const card = fkCard(a);
    const leaves = [...card.querySelectorAll('*')]
      .filter((e) => !e.children.length && !/^(script|style)$/i.test(e.tagName))
      .map((e) => e.textContent.trim())
      .filter(Boolean);

    const prices = leaves.filter((t) => /^₹\s*[\d,]+$/.test(t)).map(num).filter(Boolean);
    if (!prices.length) return;
    const price = Math.min(...prices);
    const mrp = Math.max(...prices);

    let title = [...card.querySelectorAll(FK_PRODUCT)].map((x) => x.getAttribute('title')).find(Boolean)
      || [...card.querySelectorAll('img[alt]')].map((i) => i.getAttribute('alt')).find((t) => t && t.length > 8 && !/assured/i.test(t))
      || leaves.filter((t) => !t.startsWith('₹')).sort((x, y) => y.length - x.length)[0]
      || '';
    title = title.replace(/\s+/g, ' ').trim();
    if (!title) return;

    const brandLeaf = leaves[0];
    if (brandLeaf && brandLeaf.length >= 2 && brandLeaf.length <= 25 && !FK_SKIP_LEAF.test(brandLeaf)
      && !title.toLowerCase().startsWith(brandLeaf.toLowerCase())) {
      title = `${brandLeaf} ${title}`;
    }

    const ratingLeaf = leaves.find((t) => /^[1-5](\.\d)?$/.test(t));
    const countText = card.textContent.match(/([\d,]+)\s+Ratings/i)?.[1]
      || leaves.map((t) => t.match(/^\(\s*([\d,.]+[kKlL]?)\s*\)$/)?.[1]).find(Boolean);
    const image = imgSrc([...card.querySelectorAll('img')].find((i) => /rukminim|flixcart/.test(i.getAttribute('src') || '') && !/fa_/.test(i.getAttribute('src') || ''))
      || card.querySelector('img'));

    items.push({
      store: 'flipkart', title, price, mrp: mrp > price ? mrp : null,
      rating: ratingLeaf ? parseFloat(ratingLeaf) : null, reviews: parseCount(countText),
      image, link: link.url,
      badge: card.querySelector('img[src*="fa_62673a"], img[alt*="ssured"]') ? 'Assured' : '',
    });
  });
  return items;
}

export function parseFlipkart(doc) {
  let items = [];
  try { items = fkFromState(doc); } catch { /* fall back to markup */ }
  if (!items.length) items = fkFromDom(doc);
  if (!items.length) throw new Error('No products could be read from Flipkart.');
  return items;
}

export const PARSERS = { amazon: parseAmazon, flipkart: parseFlipkart };
