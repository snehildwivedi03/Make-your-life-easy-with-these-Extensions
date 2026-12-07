export const BRAND_NAMES = [
  "levi's", 'wrangler', 'lee', 'pepe jeans', 'flying machine', 'roadster', 'hrx', 'puma', 'nike', 'adidas', 'reebok',
  'skechers', 'u.s. polo', 'us polo', 'allen solly', 'van heusen', 'peter england', 'louis philippe', 'raymond',
  'park avenue', 'arrow', 'jack & jones', 'being human', 'spykar', 'killer', 'numero uno', 'ucb',
  'united colors of benetton', 'h&m', 'zara', 'tommy hilfiger', 'calvin klein', 'fabindia', 'biba', 'libas',
  'campus', 'bata', 'woodland', 'red tape', 'crocs', 'asics', 'new balance', 'under armour', 'sparx', 'paragon',
  'liberty', 'wildcraft', 'skybags', 'american tourister', 'safari', 'fastrack', 'titan', 'casio', 'timex', 'fossil',
  'sonata', 'seiko', 'citizen', 'g-shock', 'daniel wellington', 'noise', 'boat', 'fire-boltt', 'amazfit', 'apple',
  'samsung', 'oneplus', 'realme', 'redmi', 'xiaomi', 'oppo', 'vivo', 'poco', 'motorola', 'nokia', 'sony', 'jbl',
  'bose', 'sennheiser', 'lg', 'panasonic', 'philips', 'hp', 'dell', 'lenovo', 'asus', 'acer', 'canon', 'nikon',
  'godrej', 'bajaj', 'havells', 'prestige', 'pigeon', 'usha', 'crompton', 'orient', 'whirlpool', 'ifb', 'bosch',
  'voltas', 'daikin', 'blue star', 'hitachi', 'borosil', 'milton', 'cello', 'nivea', 'dove', 'lakme', 'maybelline',
  "l'oreal", 'himalaya', 'mamaearth', 'boult', 'ptron', 'zebronics', 'mivi', 'marshall', 'anker', 'ambrane',
  'tp-link', 'seagate', 'sandisk', 'kingston', 'infinix', 'tecno', 'lava', 'iqoo', 'nothing', 'google', 'jockey',
  'wrogn', 'highlander', 'dennis lingo', 'metronaut', 'lee cooper', 'john players', 'blackberrys', 'indian terrain',
  'monte carlo', 'duke', 'mufti', 'celio', 'gant', 'superdry', 'diesel', 'guess', 'armani exchange',
];

const norm = (s) => s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const BRAND_MAP = new Map(BRAND_NAMES.map((b) => [norm(b), b]));
const BRAND_RE = new RegExp(
  `(?:^| )(${[...BRAND_MAP.keys()].sort((a, b) => b.length - a.length).map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?= |$)`
);
export const BRAND_WORDS = [...BRAND_MAP.keys()].flatMap((b) => b.split(' '));

export function detectBrand(title) {
  const head = norm(title).split(' ').slice(0, 6).join(' ');
  const m = head.match(BRAND_RE);
  return m ? BRAND_MAP.get(m[1]) : '';
}

export const SORTS = [
  ['deals', 'Best deals'],
  ['cheapest', 'Cheapest first'],
  ['rated', 'Best rated'],
  ['discount', 'Biggest discount'],
  ['relevance', 'Most relevant'],
];

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];

const DEVICE_WORDS = new Set([
  'iphone', 'ipad', 'phone', 'phones', 'smartphone', 'mobile', 'mobiles', 'samsung', 'galaxy', 'oneplus', 'realme',
  'redmi', 'xiaomi', 'oppo', 'vivo', 'poco', 'iqoo', 'motorola', 'pixel', 'nokia', 'tablet', 'laptop', 'macbook',
]);
const ACCESSORY_RE = /\b(case|cover|covers|tempered|protector|screen guard|charger|cable|adapter|adaptor|holder|pouch|sticker|skin|stand|tripod|mount|cleaner|strap|camera guard|lens guard)\b/i;
const STORAGE_RE = /\b\d+\s?(gb|tb)\b/i;

// For phone/laptop searches, drops cases, chargers and other add-ons unless the search asks for them.
export function onlyRelevant(items, query) {
  const tokens = norm(query).split(' ');
  if (!tokens.some((t) => DEVICE_WORDS.has(t))) return items;
  const wantsAccessory = tokens.some((t) => ACCESSORY_RE.test(t));
  if (wantsAccessory) return items;
  return items.filter((it) => !ACCESSORY_RE.test(it.title) || STORAGE_RE.test(it.title));
}

// Adds brand, discount, quality and value scores plus budget/suspicious flags.
export function enrich(items) {
  if (!items.length) return items;
  const prices = items.map((i) => i.price).sort((a, b) => a - b);
  const median = percentile(prices, 0.5);
  const budgetCap = percentile(prices, 0.4);
  items.forEach((it) => {
    const n = it.reviews || 0;
    // Position in the store's own ranking, so cheap look-alikes don't outrank the real product.
    const pos = (it.rank % 100) + 20 * Math.floor(it.rank / 100);
    it.brand = detectBrand(it.title);
    it.discount = it.mrp ? Math.round((1 - it.price / it.mrp) * 100) : 0;
    it.quality = it.rating ? (it.rating * n + 3.8 * 30) / (n + 30) : 3.3;
    it.value = (Math.max(it.quality - 3, 0.05) ** 2 / it.price ** 0.35) / (1 + pos / 30);
    it.budget = it.price <= budgetCap;
    it.suspicious = items.length >= 8 && it.price < median * 0.2;
  });
  return items;
}

export function filterAndSort(items, f) {
  const out = items.filter((it) => {
    if (f.store !== 'all' && it.store !== f.store) return false;
    if (f.branded && !it.brand) return false;
    if (f.budget && !it.budget) return false;
    if (f.quality && !(it.rating >= 4 && (it.reviews || 0) >= 100)) return false;
    if (f.maxPrice && it.price > f.maxPrice) return false;
    return true;
  });
  const by = {
    deals: (a, b) => b.value - a.value,
    cheapest: (a, b) => a.price - b.price,
    rated: (a, b) => b.quality - a.quality || (b.reviews || 0) - (a.reviews || 0),
    discount: (a, b) => b.discount - a.discount,
    relevance: (a, b) => a.rank - b.rank || (a.store < b.store ? -1 : 1),
  };
  return out.sort(by[f.sort] || by.deals);
}

// Picks the highlights shown as ribbons on cards.
export function highlights(list) {
  const ok = list.filter((i) => !i.suspicious);
  const lowest = ok.filter((i) => i.quality >= 3.5).sort((a, b) => a.price - b.price)[0];
  const top = [...ok].sort((a, b) => b.value - a.value)[0];
  return { lowest, top };
}
