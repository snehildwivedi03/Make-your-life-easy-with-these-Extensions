import { BRAND_WORDS } from './rank.js';

const PRODUCTS = [
  'watch', 'smart watch', 'analog watch', 'digital watch', 'pants', 'cargo pants', 'track pants', 'trousers', 'jeans',
  'jacket', 'jackets', 'leather jacket', 'denim jacket', 'bomber jacket', 'puffer jacket', 'shirt', 't-shirt',
  'polo t-shirt', 'hoodie', 'sweatshirt', 'shorts', 'joggers', 'kurta', 'saree', 'dress', 'top', 'shoes',
  'sneakers', 'running shoes', 'formal shoes', 'sandals', 'slippers', 'backpack', 'handbag', 'wallet', 'belt',
  'sunglasses', 'headphones', 'earbuds', 'bluetooth speaker', 'mobile', 'smartphone', 'laptop', 'tablet', 'charger',
  'power bank', 'mouse', 'keyboard', 'tv', 'smart tv', 'refrigerator', 'washing machine', 'air conditioner', 'fan',
  'mixer grinder', 'water bottle', 'trimmer', 'perfume', 'face wash', 'moisturizer', 'mattress', 'bedsheet',
  'school bag', 'trolley bag', 'camera', 'monitor', 'printer', 'air cooler', 'microwave', 'yoga mat', 'dumbbells',
  'office chair', 'study table', 'led bulb', 'socks', 'innerwear', 'cap', 'gloves', 'muffler', 'sweater',
];
const MODS = ['for men', 'for women', 'for boys', 'for girls', 'for kids', 'under 500', 'under 1000', 'under 2000', 'under 5000'];
const EXTRA = ['best', 'cheap', 'branded', 'combo', 'pack of 2', 'wireless', 'casual', 'formal', 'slim fit'];

const PHRASES = [
  ...PRODUCTS,
  ...PRODUCTS.flatMap((p) => MODS.map((m) => `${p} ${m}`)),
  ...['men', 'women'].flatMap((g) => PRODUCTS.slice(0, 30).map((p) => `${g} ${p}`)),
];

const KNOWN_WORDS = [
  'iphone', 'ipad', 'macbook', 'airpods', 'galaxy', 'pixel', 'oneplus', 'smartwatch', 'earphones', 'headset',
  'tshirt', 'tshirts', 'jeans', 'pants', 'jackets', 'shoes', 'phones', 'mobiles', 'laptops', 'watches',
];
const VOCAB = new Set(
  [...PRODUCTS, ...MODS, ...EXTRA].flatMap((p) => p.split(' ')).concat(BRAND_WORDS, KNOWN_WORDS)
);

export const POPULAR = ['watch', 'jeans for men', 'jackets', 'pants', 'sneakers', 'headphones', 'smartphone', 'backpack'];

// Optimal-string-alignment edit distance (counts swapped letters as one edit).
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// Only fixes same-length slips (swapped or wrong letter) and one missing letter, so unknown product names stay untouched.
function fixToken(t) {
  if (t.length < 5 || /\d/.test(t) || VOCAB.has(t)) return t;
  let best = t;
  let bestD = 2;
  for (const v of VOCAB) {
    if (v.length !== t.length && v.length !== t.length + 1) continue;
    const dist = distance(t, v);
    if (dist < bestD) { best = v; bestD = dist; }
  }
  return best;
}

export function autocorrect(raw) {
  const original = raw.trim().replace(/\s+/g, ' ');
  const text = original.split(' ').map((w) => fixToken(w.toLowerCase())).join(' ');
  return { text, corrected: text !== original.toLowerCase() };
}

export function suggest(raw, history = [], limit = 8) {
  const q = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!q) return history.slice(0, limit);
  const fixed = autocorrect(q).text;
  const out = [];
  const add = (s) => { if (s !== q && !out.includes(s)) out.push(s); };
  history.filter((h) => h.toLowerCase().startsWith(q)).forEach(add);
  PHRASES.filter((p) => p.startsWith(q)).forEach(add);
  if (fixed !== q) {
    add(fixed);
    PHRASES.filter((p) => p.startsWith(fixed)).forEach(add);
  }
  const tokens = fixed.split(' ');
  if (out.length < limit) PHRASES.filter((p) => tokens.every((t) => p.includes(t))).forEach(add);
  return out.slice(0, limit);
}

export async function remoteSuggest(raw, signal) {
  const q = raw.trim();
  if (q.length < 2) return [];
  const url = `https://completion.amazon.in/api/2017/suggestions?mid=A21TJRUUN4KGV&alias=aps&prefix=${encodeURIComponent(q)}`;
  const res = await fetch(url, { credentials: 'omit', signal });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.suggestions || []).map((s) => String(s.value || '').toLowerCase()).filter(Boolean);
}
