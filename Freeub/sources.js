const DAY = 86400000;

const TRUSTED_HOSTS = [
  'steampowered.com', 'steamcommunity.com', 'epicgames.com', 'gog.com', 'humblebundle.com',
  'ubisoft.com', 'ea.com', 'itch.io', 'play.google.com', 'apps.apple.com', 'microsoft.com',
  'xbox.com', 'playstation.com', 'nintendo.com', 'gaming.amazon.com', 'fanatical.com',
  'indiegala.com', 'greenmangaming.com', 'legacygames.com', 'battle.net', 'blizzard.com',
  'rockstargames.com', 'stove.com', 'kobo.com', 'barnesandnoble.com', 'smashwords.com',
  'gutenberg.org', 'openlibrary.org', 'audible.com', 'adobe.com', 'github.com',
  'reddit.com', 'gamerpower.com', 'cheapshark.com', 'target.com', 'walmart.com',
  'bestbuy.com', 'starbucks.com', 'dominos.com', 'mcdonalds.com', 'samsung.com', 'google.com'
];

const SHORTENERS = [
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'cutt.ly', 'rb.gy', 'is.gd', 'ow.ly',
  'shorturl.at', 'adf.ly', 'bc.vc', 'ouo.io', 'shrinkme.io', 'tiny.cc'
];

const SCAM_WORDS = /survey|credit card required|bitcoin|crypto|\bnft\b|whatsapp|telegram|telegra\.ph|cashapp|venmo me|send me|gift ?card generator|hack/i;
const DEAD_FLAIR = /expired|ended|closed|sold|completed|claimed|not free|removed/i;

const REDDIT_FEEDS = [
  { sub: 'freebies', cat: 'freebies', maxAgeDays: 10 },
  { sub: 'FreeGameFindings', cat: 'games', maxAgeDays: 10 },
  { sub: 'FreeEBOOKS', cat: 'books', maxAgeDays: 7 },
  { sub: 'GameSwap', cat: 'swap', maxAgeDays: 30 },
  { sub: 'BookSwap', cat: 'swap', maxAgeDays: 30 }
];

const CHEAPSHARK_STORES = {
  1: 'Steam', 2: 'GamersGate', 3: 'GreenManGaming', 7: 'GOG', 8: 'Origin', 11: 'Humble Store',
  13: 'Uplay', 15: 'Fanatical', 21: 'WinGameStore', 23: 'GameBillet', 25: 'Epic Games', 27: 'Gamesplanet',
  28: 'Gamesload', 29: '2Game', 30: 'IndieGala', 31: 'Blizzard Shop', 33: 'DLGamer', 34: 'Noctre', 35: 'DreamGame'
};

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

export function trustOf(url) {
  let u;
  try { u = new URL(url); } catch { return 'risky'; }
  if (u.protocol !== 'https:') return 'risky';
  const h = u.hostname.toLowerCase().replace(/^www\./, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return 'risky';
  if (SHORTENERS.some(s => h === s)) return 'risky';
  if (TRUSTED_HOSTS.some(t => h === t || h.endsWith('.' + t))) return 'verified';
  if (/(^|\.)amazon\.[a-z.]{2,6}$/.test(h)) return 'verified';
  return 'unknown';
}

const httpsOnly = u => (typeof u === 'string' && u.startsWith('https://') ? u : null);

async function getJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, credentials: 'omit', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const utc = s => {
  if (!s || /n\/a/i.test(s)) return null;
  const t = Date.parse(String(s).replace(' ', 'T') + 'Z');
  return Number.isNaN(t) ? null : t;
};

export function parseGamerPower(json, now = Date.now()) {
  if (!Array.isArray(json)) return [];
  return json
    .filter(g => g && g.status === 'Active' && g.open_giveaway_url)
    .map(g => {
      const endsAt = utc(g.end_date);
      return {
        id: 'gp:' + g.id,
        title: String(g.title || '').replace(/\s*\((?:[^)]*)\)?\s*giveaway$/i, '').replace(/\s*giveaway$/i, '').trim(),
        category: 'games',
        source: 'GamerPower',
        url: g.open_giveaway_url,
        discussion: g.gamerpower_url || null,
        image: httpsOnly(g.image) || httpsOnly(g.thumbnail),
        worth: g.worth && !/n\/a/i.test(g.worth) ? g.worth : null,
        endsAt: endsAt && endsAt > now ? endsAt : endsAt ? -1 : null,
        published: utc(g.published_date) || now,
        note: [g.type, g.platforms].filter(Boolean).join(' · '),
        trust: trustOf(g.open_giveaway_url)
      };
    })
    .filter(i => i.endsAt !== -1);
}

export function parseEpic(json, now = Date.now()) {
  const els = json?.data?.Catalog?.searchStore?.elements;
  if (!Array.isArray(els)) return [];
  const out = [];
  for (const el of els) {
    const offer = el?.promotions?.promotionalOffers?.[0]?.promotionalOffers?.[0];
    if (!offer || el?.price?.totalPrice?.discountPrice !== 0) continue;
    const start = Date.parse(offer.startDate);
    const end = Date.parse(offer.endDate);
    if (start > now || end < now) continue;
    const slug = (el.productSlug || el.urlSlug || el.offerMappings?.[0]?.pageSlug || '').replace(/\/home$/, '');
    const url = slug && !/^\[/.test(slug)
      ? 'https://store.epicgames.com/en-US/p/' + slug
      : 'https://store.epicgames.com/en-US/free-games';
    const imgs = el.keyImages || [];
    const img = imgs.find(i => i.type === 'OfferImageWide') || imgs.find(i => i.type === 'Thumbnail') || imgs[0];
    out.push({
      id: 'epic:' + el.id,
      title: el.title,
      category: 'games',
      source: 'Epic Games',
      url,
      discussion: null,
      image: httpsOnly(img?.url),
      worth: el.price?.totalPrice?.fmtPrice?.originalPrice || null,
      endsAt: end,
      published: start,
      note: 'PC · Epic Games Store',
      trust: 'verified'
    });
  }
  return out;
}

export function parseCheapShark(json, now = Date.now()) {
  if (!Array.isArray(json)) return [];
  return json
    .filter(d => d && Number(d.salePrice) === 0 && Number(d.normalPrice) > 0 && d.dealID)
    .map(d => ({
      id: 'cs:' + d.dealID,
      title: d.title,
      category: 'games',
      source: CHEAPSHARK_STORES[d.storeID] || 'Game store',
      url: 'https://www.cheapshark.com/redirect?dealID=' + encodeURIComponent(d.dealID),
      discussion: null,
      image: d.steamAppID && d.steamAppID !== '0'
        ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${encodeURIComponent(d.steamAppID)}/header.jpg`
        : httpsOnly(d.thumb),
      worth: '$' + Number(d.normalPrice).toFixed(2),
      endsAt: null,
      published: (Number(d.lastChange) || 0) * 1000 || now,
      note: 'via CheapShark',
      trust: 'verified'
    }))
    .filter(i => now - i.published < 7 * DAY);
}

export function parseReddit(json, feed, now = Date.now()) {
  const kids = json?.data?.children;
  if (!Array.isArray(kids)) return [];
  const out = [];
  for (const { data: d } of kids) {
    if (!d || d.over_18 || d.stickied || d.removed_by_category || d.score < 0) continue;
    const published = d.created_utc * 1000;
    if (now - published > feed.maxAgeDays * DAY) continue;
    if (DEAD_FLAIR.test(d.link_flair_text || '') || /\b(expired|ended)\b/i.test(d.title)) continue;
    if (SCAM_WORDS.test(d.title)) continue;
    const thread = 'https://www.reddit.com' + d.permalink;
    const external = !d.is_self && feed.cat !== 'swap' && /^https?:\/\//.test(d.url_overridden_by_dest || d.url || '')
      ? (d.url_overridden_by_dest || d.url) : null;
    const url = external && !hostOf(external).endsWith('redd.it') ? external : thread;
    const prev = d.preview?.images?.[0]?.source?.url;
    out.push({
      id: 'rd:' + d.name,
      title: d.title.replace(/\s+/g, ' ').trim(),
      category: feed.cat,
      source: 'r/' + d.subreddit,
      url,
      discussion: url === thread ? null : thread,
      image: httpsOnly(prev) || httpsOnly(d.thumbnail),
      worth: null,
      endsAt: null,
      published,
      note: d.link_flair_text || '',
      trust: trustOf(url)
    });
  }
  return out;
}

const normTitle = t => String(t).toLowerCase().replace(/\([^)]*\)/g, '').replace(/\b(giveaway|free|steam|epic|gog|games?|store|key)\b/g, '').replace(/[^a-z0-9]/g, '');

export function dedupe(items) {
  const seen = new Set();
  return items.filter(i => {
    const key = i.source.startsWith('r/') ? i.url : i.category + ':' + normTitle(i.title);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function fetchAll() {
  const jobs = [
    ['Epic Games', () => getJson('https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US').then(parseEpic)],
    ['GamerPower', () => getJson('https://www.gamerpower.com/api/giveaways?sort-by=date').then(parseGamerPower)],
    ['CheapShark', () => getJson('https://www.cheapshark.com/api/1.0/deals?upperPrice=0&onSale=1&pageSize=30&sortBy=recent').then(parseCheapShark)],
    ...REDDIT_FEEDS.map(f => [
      'r/' + f.sub,
      () => getJson(`https://www.reddit.com/r/${f.sub}/new.json?limit=50&raw_json=1`).then(j => parseReddit(j, f))
    ])
  ];
  const results = await Promise.allSettled(jobs.map(([, run]) => run()));
  const items = [];
  const failed = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') items.push(...r.value);
    else failed.push(jobs[i][0]);
  });
  return {
    items: dedupe(items).sort((a, b) => b.published - a.published),
    failed,
    ok: results.length - failed.length
  };
}
