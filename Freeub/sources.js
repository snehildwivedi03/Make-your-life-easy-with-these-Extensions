const DAY = 86400000;
const RSS2JSON = 'https://api.rss2json.com/v1/api.json?rss_url=';

const TRUSTED_HOSTS = [
  'steampowered.com', 'steamcommunity.com', 'epicgames.com', 'gog.com', 'humblebundle.com',
  'ubisoft.com', 'ea.com', 'itch.io', 'play.google.com', 'apps.apple.com', 'microsoft.com',
  'xbox.com', 'playstation.com', 'nintendo.com', 'gaming.amazon.com', 'fanatical.com',
  'indiegala.com', 'greenmangaming.com', 'legacygames.com', 'battle.net', 'blizzard.com',
  'rockstargames.com', 'stove.com', 'kobo.com', 'barnesandnoble.com', 'smashwords.com',
  'gutenberg.org', 'openlibrary.org', 'audible.com', 'adobe.com', 'github.com', 'udemy.com',
  'reddit.com', 'gamerpower.com', 'cheapshark.com', 'target.com', 'walmart.com',
  'bestbuy.com', 'starbucks.com', 'dominos.com', 'mcdonalds.com', 'samsung.com', 'google.com',
  'slickdeals.net', 'bensbargains.com', 'hip2save.com', 'thefreebieguy.com', 'freebiesglobal.com',
  'costco.com', 'homedepot.com', 'lowes.com', 'newegg.com', 'nike.com', 'woot.com', 'ebay.com',
  'flipkart.com', 'myntra.com', 'nykaa.com', 'ajio.com', 'croma.com'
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
  { sub: 'BoardGameExchange', cat: 'swap', maxAgeDays: 30 },
  { sub: 'deals', cat: null, maxAgeDays: 4 },
  { sub: 'GameDeals', cat: null, games: true, maxAgeDays: 4 }
];

const RSS_FEEDS = [
  { name: 'Slickdeals', url: 'https://slickdeals.net/newsearch.php?mode=frontpage&searcharea=deals&searchin=first&rss=1', maxAgeDays: 3 },
  { name: 'Slickdeals', url: 'https://slickdeals.net/newsearch.php?mode=popdeals&searcharea=deals&searchin=first&rss=1', maxAgeDays: 3 },
  { name: "Ben's Bargains", url: 'https://www.bensbargains.net/rss/', maxAgeDays: 3 },
  { name: 'Hip2Save', url: 'https://hip2save.com/feed', maxAgeDays: 4 },
  { name: 'The Freebie Guy', url: 'https://www.thefreebieguy.com/feed', maxAgeDays: 5 },
  { name: 'Freebies Global', url: 'https://www.freebiesglobal.com/feed', maxAgeDays: 5 }
];

const CHEAPSHARK_STORES = {
  1: 'Steam', 2: 'GamersGate', 3: 'GreenManGaming', 7: 'GOG', 8: 'Origin', 11: 'Humble Store',
  13: 'Uplay', 15: 'Fanatical', 21: 'WinGameStore', 23: 'GameBillet', 25: 'Epic Games', 27: 'Gamesplanet',
  28: 'Gamesload', 29: '2Game', 30: 'IndieGala', 31: 'Blizzard Shop', 33: 'DLGamer', 34: 'Noctre', 35: 'DreamGame'
};

// Approximate conversion to USD so one "cheap" limit works across currencies.
const FX = { '$': 1, 'us$': 1, '£': 1.27, '€': 1.08, '₹': 0.012, 'rs': 0.012, 'rs.': 0.012 };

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

const IN_TEXT = /₹|\brs\.?\s?\d|\binr\b|\bindia\b|\bindians?\b|\b(delhi|mumbai|bangalore|bengaluru|hyderabad|chennai|kolkata|pune)\b|amazon\.in|flipkart|myntra|swiggy|zomato|paytm|phonepe|\bjio\b|airtel|nykaa|ajio|croma|bigbasket|blinkit|zepto|meesho|irctc|bookmyshow|\bupi\b|\btata\b|reliance|\b(hdfc|icici|sbi)\b|lenskart/i;
const IN_HOST = /(^|\.)(amazon\.in|flipkart\.com|myntra\.com|swiggy\.com|zomato\.com|paytm\.com|nykaa\.com|ajio\.com|croma\.com|bigbasket\.com|blinkit\.com|meesho\.com|irctc\.co\.in|bookmyshow\.com|jio\.com)$|\.in$/;
const OTHER_CS = /\b(?:US|USA|U\.S\.A?|UK|CA|EU|AU)\b(?:[\s-]*(?:only|residents?))|\[\s*(?:USA?|UK|CA|EU|AU)\b/;
const OTHER_CI = /\b(canada|canadian|australia|us residents|walmart|costco|kroger|publix|chick-fil-a|dunkin|panera|popeyes|krispy kreme|sam'?s club|lowe'?s|home depot|best buy|cvs|walgreens|kohl'?s|macy'?s|dollar general|target\.com)\b/i;
const GLOBAL_SOURCE = /^(GamerPower|Epic Games|CheapShark|Freebies Global|r\/FreeGameFindings|r\/GameDeals)$/;
const US_AMAZON = /(^|\.)amazon\.(com|ca|co\.uk|com\.au|de)$/;

// Heuristic: 'in' = India-specific, 'global' = online and usable from India, 'other' = tied elsewhere.
export function regionOf(item) {
  const text = item.title + ' ' + (item.note || '');
  const host = hostOf(item.url);
  if (IN_TEXT.test(text) || IN_HOST.test(host)) return 'in';
  if (OTHER_CS.test(text) || OTHER_CI.test(text)) return 'other';
  if (item.category === 'books') return US_AMAZON.test(host) ? 'other' : 'global';
  if (item.category === 'games' || GLOBAL_SOURCE.test(item.source)) return 'global';
  return 'other';
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };
export function decode(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const stripHtml = s => decode(String(s ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

async function getJson(url, timeout = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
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
  const t = Date.parse(String(s).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? '' : 'Z'));
  return Number.isNaN(t) ? null : t;
};

export function parsePrice(text) {
  const t = text
    .replace(/\((?:reg|was|orig|list|msrp)[^)]*\)/gi, ' ')
    .replace(/\b(?:reg|was|orig|list|msrp)\.?:?\s*(?:US\$|\$|£|€|₹)\s?[\d,.]+/gi, ' ');
  const re = /(US\$|\$|£|€|₹|\bRs\.?)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/gi;
  let m;
  while ((m = re.exec(t))) {
    const before = t.slice(Math.max(0, m.index - 14), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 12);
    if (/^\s*(off|back|credit|cash ?back|gift ?card)/i.test(after)) continue;
    if (/(save|extra|take|up to|over|spend|min\.?|orders?|of)\s*$/i.test(before)) continue;
    const val = parseFloat(m[2].replace(/,/g, '') + (m[3] ? '.' + m[3] : ''));
    const rate = FX[m[1].toLowerCase()] ?? 1;
    return Math.round(val * rate * 100) / 100;
  }
  return null;
}

const FREE_NOISE = /\bfree\s+(shipping|s&h|ship|delivery|returns?|trial|pickup|gift with|2-day|w\/ prime)|\+\s*free\b|\bfree\s+(on|w\/|with)\s+\$|\bbuy\b[^.]*\bget\b[^.]*\bfree\b|\bbogo\b|free\s*&\s*more|& more/gi;
const COUPON_WORD = /\b(coupons?|promo\s?codes?|voucher|discount code|codes?)\b/i;
const CODE_RE = /\b(?:code|coupon|promo)(?:\s*code)?[:\s]+["'“]?([A-Z0-9]{4,20})["'”]?/;

export function classifyDeal(title, extra = '') {
  const text = decode(title);
  const hay = text + ' ' + extra;
  const code = (CODE_RE.exec(hay)?.[1]) || null;
  const price = parsePrice(text);
  const cleaned = text.replace(FREE_NOISE, ' ');
  if (/\bfree\b|100%\s*off/i.test(cleaned) && !(price && price > 0 && /\bfrom\b/i.test(cleaned))) {
    return { category: 'freebies', price: 0, code };
  }
  if (code || COUPON_WORD.test(text)) return { category: 'coupons', price, code };
  if (price != null) return { category: 'deals', price, code: null };
  return null;
}

function categorize(feed, title, extra, cats = '') {
  if (feed.cat) return { category: feed.cat, price: feed.cat === 'swap' ? null : 0, code: null };
  const c = classifyDeal(title, extra);
  if (!c) return null;
  if (c.category === 'freebies') {
    if (/ebook|kindle|audiobook/i.test(cats + ' ' + title)) c.category = 'books';
    else if (feed.games) c.category = 'games';
  }
  return c;
}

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
        price: 0,
        code: null,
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
      price: 0,
      code: null,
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
      price: 0,
      code: null,
      endsAt: null,
      published: (Number(d.lastChange) || 0) * 1000 || now,
      note: 'via CheapShark',
      trust: 'verified'
    }))
    .filter(i => now - i.published < 7 * DAY);
}

const badTitle = t => SCAM_WORDS.test(t) || /\b(expired|ended)\b/i.test(t) || /meeting of the minds|megathread|feedback and suggestion|monthly (thread|discussion)|community rules/i.test(t);

export function parseReddit(json, feed, now = Date.now()) {
  const kids = json?.data?.children;
  if (!Array.isArray(kids)) return [];
  const out = [];
  for (const { data: d } of kids) {
    if (!d || d.over_18 || d.stickied || d.removed_by_category || d.score < 0) continue;
    const published = d.created_utc * 1000;
    if (now - published > feed.maxAgeDays * DAY) continue;
    if (DEAD_FLAIR.test(d.link_flair_text || '') || badTitle(d.title)) continue;
    const c = categorize(feed, d.title, '');
    if (!c) continue;
    const thread = 'https://www.reddit.com' + d.permalink;
    const external = !d.is_self && c.category !== 'swap' && /^https?:\/\//.test(d.url_overridden_by_dest || d.url || '')
      ? (d.url_overridden_by_dest || d.url) : null;
    const url = external && !hostOf(external).endsWith('redd.it') ? external : thread;
    const prev = d.preview?.images?.[0]?.source?.url;
    out.push({
      id: 'rd:' + d.name,
      title: decode(d.title).replace(/\s+/g, ' ').trim(),
      category: c.category,
      source: 'r/' + d.subreddit,
      url,
      discussion: url === thread ? null : thread,
      image: httpsOnly(prev) || httpsOnly(d.thumbnail),
      worth: null,
      price: c.price,
      code: c.code,
      endsAt: null,
      published,
      note: d.link_flair_text || '',
      trust: trustOf(url)
    });
  }
  return out;
}

const firstImg = html => {
  const m = /<img[^>]+src=["']([^"']+)["']/i.exec(html || '');
  return m ? httpsOnly(decode(m[1])) : null;
};

const cleanLink = u => {
  try {
    const x = new URL(u);
    [...x.searchParams.keys()].filter(k => /^utm_/i.test(k)).forEach(k => x.searchParams.delete(k));
    x.hash = '';
    return x.toString();
  } catch { return u; }
};

// Parses rss2json output for both site feeds and Reddit .rss fallbacks.
export function parseRss(json, feed, now = Date.now()) {
  if (json?.status !== 'ok' || !Array.isArray(json.items)) return [];
  const out = [];
  for (const it of json.items) {
    const published = utc(it.pubDate) || now;
    if (now - published > feed.maxAgeDays * DAY) continue;
    const title = decode(it.title).replace(/\s+/g, ' ').trim();
    if (!title || !it.link || badTitle(title)) continue;
    const cats = Array.isArray(it.categories) ? it.categories.join(' ') : '';
    const desc = stripHtml(it.description || it.content);
    const isReddit = !!feed.sub;
    const c = categorize(feed, title, isReddit ? '' : desc, cats);
    if (!c) continue;
    if (!isReddit && /udemy|free courses?/i.test(cats) && c.category !== 'books') c.category = 'freebies';
    const url = cleanLink(it.link);
    const enc = it.enclosure?.link && /image|jpe?g|png|webp/i.test((it.enclosure.type || '') + it.enclosure.link) ? it.enclosure.link : null;
    out.push({
      id: (isReddit ? 'rd:' : 'rss:') + (it.guid || url),
      title,
      category: c.category,
      source: isReddit ? 'r/' + feed.sub : feed.name,
      url,
      discussion: null,
      image: httpsOnly(it.thumbnail) || httpsOnly(enc) || firstImg(it.description) || firstImg(it.content),
      worth: null,
      price: c.price,
      code: c.code,
      endsAt: null,
      published,
      note: isReddit ? '' : desc.slice(0, 110),
      trust: trustOf(url)
    });
  }
  return out;
}

const normTitle = t => String(t).toLowerCase().replace(/\([^)]*\)/g, '').replace(/\b(giveaway|free|steam|epic|gog|games?|store|key)\b/g, '').replace(/[^a-z0-9]/g, '');

export function dedupe(items) {
  const seen = new Set();
  return items.filter(i => {
    const key = /^(gp|epic|cs):/.test(i.id) ? i.category + ':' + normTitle(i.title) : i.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const viaRss = url => getJson(RSS2JSON + encodeURIComponent(url));

export async function fetchAll({ skipDirect = false } = {}) {
  const direct = [];
  const track = p => p.then(v => { direct.push(true); return v; }, e => { direct.push(false); throw e; });

  const jobs = [];
  if (!skipDirect) {
    jobs.push({ name: 'Epic Games', direct: true, run: () => track(getJson('https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US', 6000)).then(parseEpic) });
    jobs.push({ name: 'CheapShark', direct: true, run: () => track(getJson('https://www.cheapshark.com/api/1.0/deals?upperPrice=0&onSale=1&pageSize=30&sortBy=recent', 6000)).then(parseCheapShark) });
  }
  jobs.push({ name: 'GamerPower', run: () => getJson('https://www.gamerpower.com/api/giveaways?sort-by=date').then(parseGamerPower) });

  for (const f of REDDIT_FEEDS) {
    jobs.push({
      name: 'r/' + f.sub,
      run: async () => {
        if (!skipDirect) {
          try {
            const j = await track(getJson(`https://www.reddit.com/r/${f.sub}/new.json?limit=50&raw_json=1`, 6000));
            return parseReddit(j, f);
          } catch { /* fall back to the RSS gateway */ }
        }
        return parseRss(await viaRss(`https://www.reddit.com/r/${f.sub}/new/.rss`), f);
      }
    });
  }
  for (const f of RSS_FEEDS) {
    jobs.push({ name: f.name, run: async () => parseRss(await viaRss(f.url), f) });
  }

  const results = await Promise.allSettled(jobs.map(j => j.run()));
  const directBlocked = direct.length ? direct.every(ok => !ok) : null;
  const items = [];
  const failed = [];
  let ok = 0;
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') { ok++; items.push(...r.value); return; }
    if (jobs[i].direct && directBlocked) return;
    if (!failed.includes(jobs[i].name)) failed.push(jobs[i].name);
  });
  return {
    items: dedupe(items).sort((a, b) => b.published - a.published),
    failed,
    ok,
    directBlocked
  };
}
