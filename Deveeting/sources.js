const DAY = 86400000;
const RADIUS_KM = 150;

const get = async (url, init = {}) => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
};

const HUB_LIST = [
  ['bengaluru', 'Bengaluru', 12.9716, 77.5946],
  ['mumbai', 'Mumbai', 19.076, 72.8777],
  ['delhi', 'Delhi NCR', 28.6139, 77.209],
  ['hyderabad', 'Hyderabad', 17.385, 78.4867],
  ['pune', 'Pune', 18.5204, 73.8567],
  ['chennai', 'Chennai', 13.0827, 80.2707],
  ['kolkata', 'Kolkata', 22.5726, 88.3639],
  ['ahmedabad', 'Ahmedabad', 23.0225, 72.5714]
];

export const QUICK = HUB_LIST.map(([name, label, lat, lon]) => ({ key: `q:${name}`, label, name, lat, lon, cc: 'IN' }));
export const ALL_INDIA = { key: 'in', label: 'All India', name: 'India', cc: 'IN', all: true, hubs: QUICK };

export function combineLocs(locs) {
  if (!locs.length || locs.some(l => l.all)) return ALL_INDIA;
  if (locs.length === 1) return locs[0];
  const same = new Set(locs.map(l => l.cc)).size === 1;
  return {
    key: locs.map(l => l.key).sort().join('+'),
    label: locs.map(l => l.label).join(' + '),
    name: locs[0].name,
    cc: same ? locs[0].cc : undefined,
    hubs: locs
  };
}

const ALIASES = [
  ['bengaluru', 'bangalore'],
  ['mumbai', 'bombay', 'navi mumbai', 'thane'],
  ['delhi', 'new delhi', 'noida', 'gurgaon', 'gurugram', 'ghaziabad', 'faridabad'],
  ['kolkata', 'calcutta', 'howrah', 'bidhannagar'],
  ['chennai', 'madras'],
  ['kochi', 'cochin', 'ernakulam'],
  ['pune', 'pimpri', 'chinchwad']
];

const terms = name => {
  const n = name.toLowerCase();
  return ALIASES.find(a => a.includes(n)) || [n];
};

const cityMatch = (loc, text) => {
  const t = (text || '').toLowerCase();
  return !!t && terms(loc.name).some(x => t.includes(x));
};

// Offline events only count when they fall in the chosen area; country text decides for "All India".
const placeMatch = (loc, text, country) => {
  if (loc.all) return !country || /^(india|in)$/i.test(country) || loc.hubs.some(h => cityMatch(h, text));
  return (loc.hubs || [loc]).some(h => cityMatch(h, text));
};

const km = (a, b) => {
  const r = Math.PI / 180;
  const dLat = (b.latitude - a.lat) * r;
  const dLon = (b.longitude - a.lon) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.latitude * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
};

const TECH = /\b(ai|ml|llms?|gen ?ai|agents?|agentic|dev|devs|developers?|devops|devfest|code|coding|coders?|hack\w*|python|java|javascript|typescript|rust|golang|react|node|cloud|aws|azure|gcp|kubernetes|docker|data|cyber\w*|security|blockchain|web3|crypto|startups?|founders?|saas|apis?|open ?source|github|software|engineers?|engineering|tech|deeptech|robotics|iot|automation|gdg|ctf|mlops|sql|linux|flutter|android|ios|build|builders?|buildathon|datathon|ideathon)\b/i;
const HACK = /hackathon|hack ?day|hack\w*thon|buildathon|datathon|ideathon|game ?jam|\bctf\b|\bhack\b/i;

const PERKS = [
  ['Swag', /\b(swag|goodies|goodie|merch(?:andise)?|t-?shirts?|stickers?|hampers?|gift (?:bags?|boxes?|cards?)|giveaways?|freebies?|hoodies?)\b/i],
  ['Food', /\b(lunch|dinner|snacks?|breakfast|pizza|refreshments?|high ?tea|brunch|free food|complimentary (?:food|meals?|drinks?|coffee)|meals? (?:provided|included))\b/i],
  ['Credits', /\b(?:free|cloud|aws|azure|gcp|api|google cloud|openai|gemini)\s+credits?\b|\bcredits? (?:worth|of)\b|\bvouchers?\b|\bcoupons?\b/i],
  ['Prizes', /\b(prizes?|prize pool|cash prize|rewards?)\b/i],
  ['Certificate', /\bcertificat(?:e|es|ion)\b/i]
];
const FREEBIE_PERKS = new Set(['Swag', 'Food', 'Credits']);

export const detectPerks = text => PERKS.filter(([, re]) => re.test(text)).map(([n]) => n);
export const isFreebie = e => e.perks.some(p => FREEBIE_PERKS.has(p));

const strip = s => String(s || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
const pmText = n => (!n ? '' : n.text ? n.text : (n.content || []).map(pmText).join(' '));
const httpsUrl = u => (u && u.startsWith('//') ? `https:${u}` : u);

export async function geocode(q) {
  const name = q.split(',')[0].trim();
  if (name.length < 2) return [];
  const j = await get(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: 6, language: 'en', format: 'json' })}`);
  return (j.results || []).map(r => ({
    key: `${r.latitude.toFixed(2)},${r.longitude.toFixed(2)}`,
    label: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
    name: r.name,
    lat: r.latitude,
    lon: r.longitude,
    cc: r.country_code
  }));
}

// ---------- Luma ----------
const LUMA = 'https://api.luma.com/discover/get-paginated-events';

async function lumaStream(pt, cat, pages) {
  const out = [];
  let cursor = '';
  for (let i = 0; i < pages; i++) {
    const q = new URLSearchParams({ latitude: pt.lat, longitude: pt.lon, pagination_limit: 40 });
    if (cat) q.set('discover_category_api_id', cat);
    if (cursor) q.set('pagination_cursor', cursor);
    const j = await get(`${LUMA}?${q}`);
    out.push(...(j.entries || []));
    if (!j.has_more || !j.next_cursor) break;
    cursor = j.next_cursor;
  }
  return out.map(entry => ({ entry, pt, cat }));
}

function lumaItem({ entry, pt, cat }) {
  const ev = entry.event;
  const t = entry.ticket_info || {};
  if (!ev || t.is_free === false || t.is_sold_out || (ev.visibility && ev.visibility !== 'public')) return null;
  const online = ev.location_type === 'online';
  if (!online && ev.coordinate && km(pt, ev.coordinate) > RADIUS_KM) return null;
  const end = Date.parse(ev.end_at);
  if (end < Date.now()) return null;
  const g = ev.geo_address_info || {};
  const venue = g.address && g.address !== g.city ? `${g.address}, ${g.city || ''}` : g.city || '';
  return {
    id: `luma:${entry.api_id}`,
    ref: entry.api_id,
    title: ev.name,
    url: `https://luma.com/${ev.url}`,
    start: Date.parse(ev.start_at),
    end,
    online,
    place: online ? 'Online' : venue.replace(/,\s*$/, ''),
    source: 'Luma',
    kind: HACK.test(ev.name) ? 'hackathon' : 'meetup',
    topic: cat || TECH.test(ev.name) ? 'tech' : 'other',
    perks: detectPerks(ev.name),
    going: entry.guest_count || 0,
    note: t.require_approval ? 'Approval needed' : ''
  };
}

async function luma(loc) {
  const deep = loc.hubs && !loc.all && loc.hubs.length <= 3;
  const jobs = loc.hubs
    ? loc.hubs.flatMap(h =>
        deep ? [lumaStream(h, 'cat-tech', 2), lumaStream(h, 'cat-ai', 2), lumaStream(h, '', 3)] : [lumaStream(h, 'cat-tech', 1), lumaStream(h, 'cat-ai', 1)]
      )
    : [lumaStream(loc, 'cat-tech', 2), lumaStream(loc, 'cat-ai', 2), lumaStream(loc, '', 3)];
  const res = await Promise.allSettled(jobs);
  if (res.every(r => r.status === 'rejected')) throw new Error('luma');
  return res
    .filter(r => r.status === 'fulfilled')
    .flatMap(r => r.value)
    .map(x => lumaItem({ ...x, cat: x.cat === 'cat-tech' || x.cat === 'cat-ai' ? x.cat : '' }))
    .filter(Boolean);
}

// ---------- Devfolio ----------
async function devfolio(loc) {
  const j = await get('https://api.devfolio.co/api/search/hackathons', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'application_open', from: 0, size: 100 })
  });
  const now = Date.now();
  const out = [];
  for (const { _source: d } of j.hits?.hits || []) {
    if (d.private) continue;
    const cfg = d.hackathon_setting || {};
    const deadline = Date.parse(cfg.reg_ends_at);
    const end = Date.parse(d.ends_at);
    if (end < now || deadline < now) continue;
    const text = [d.city, d.state, typeof d.location === 'string' ? d.location : ''].join(' ');
    const unknownPlace = d.country == null && !d.city;
    if (!d.is_online && !(unknownPlace ? !!loc.all : placeMatch(loc, text, d.country))) continue;
    const faqs = d.hackathon_faqs || [];
    const fee = faqs.find(f => /registration fee|entry fee|participation fee/i.test(f.question));
    if (fee && !/free|no (?:fee|cost|charge)|₹\s*0\b/i.test(fee.answer) && /₹|rs\.?\s?\d|\binr\b|\$\s?\d/i.test(fee.answer)) continue;
    const blob = [d.tagline, ...faqs.map(f => f.answer), String(d.desc || '').slice(0, 3000)].join(' ');
    out.push({
      id: `devfolio:${d.uuid}`,
      title: d.name,
      url: `https://${d.slug}.devfolio.co/`,
      start: Date.parse(d.starts_at),
      end,
      deadline,
      online: !!d.is_online,
      place: d.is_online ? 'Online' : [d.city, d.state || d.country].filter(Boolean).join(', ') || 'India',
      source: 'Devfolio',
      kind: 'hackathon',
      topic: 'tech',
      perks: detectPerks(blob),
      going: d.participants_count || 0,
      note: ''
    });
  }
  return out;
}

// ---------- Devpost ----------
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

function devpostRange(s) {
  const m = s.match(/([A-Za-z]{3})[a-z]* (\d{1,2})(?:, (\d{4}))? - (?:([A-Za-z]{3})[a-z]* )?(\d{1,2}), (\d{4})/);
  if (m) {
    const [, m1, d1, y1, m2, d2, y2] = m;
    const em = MON[(m2 || m1).toLowerCase()];
    const sm = MON[m1.toLowerCase()];
    const sy = y1 ? +y1 : sm > em ? +y2 - 1 : +y2;
    return { start: Date.UTC(sy, sm, +d1), end: Date.UTC(+y2, em, +d2, 23, 59) };
  }
  const one = s.match(/([A-Za-z]{3})[a-z]* (\d{1,2}), (\d{4})/);
  if (!one) return null;
  const day = Date.UTC(+one[3], MON[one[1].toLowerCase()], +one[2]);
  return { start: day, end: day + DAY - 60000 };
}

async function devpostPage(params) {
  const q = `status[]=open&status[]=upcoming&${params}`;
  const j = await get(`https://devpost.com/api/hackathons?${q}`);
  return j.hackathons || [];
}

async function devpost(loc) {
  const searches = loc.all ? ['india'] : (loc.hubs || [loc]).map(h => h.name);
  const jobs = [1, 2, 3].map(p => devpostPage(`challenge_type[]=online&order_by=recently-added&page=${p}`));
  for (const s of searches) jobs.push(devpostPage(`search=${encodeURIComponent(s)}&page=1`));
  const res = await Promise.allSettled(jobs);
  if (res.every(r => r.status === 'rejected')) throw new Error('devpost');
  const now = Date.now();
  const out = [];
  for (const h of res.filter(r => r.status === 'fulfilled').flatMap(r => r.value)) {
    const range = devpostRange(h.submission_period_dates || '');
    if (!range || range.end < now || h.invite_only) continue;
    const where = h.displayed_location?.location || '';
    const online = h.displayed_location?.icon === 'globe' || /^online$/i.test(where);
    if (!online && !placeMatch(loc, where, '')) continue;
    const prize = strip(h.prize_amount);
    const cash = prize && !/^\W*0\W*$/.test(prize);
    out.push({
      id: `devpost:${h.id}`,
      title: strip(h.title),
      url: h.url,
      start: range.start,
      end: range.end,
      online,
      place: online ? 'Online' : where,
      source: 'Devpost',
      kind: 'hackathon',
      topic: 'tech',
      perks: [],
      going: h.registrations_count || 0,
      note: cash ? `${prize} in prizes` : ''
    });
  }
  return out;
}

// ---------- HackerEarth ----------
async function hackerearth() {
  const j = await get('https://www.hackerearth.com/chrome-extension/events/');
  const now = Date.now();
  const out = [];
  for (const e of j.response || []) {
    if (!/ongoing|upcoming/i.test(e.status)) continue;
    const start = Date.parse(String(e.start_utc_tz).replace(' ', 'T'));
    const end = Date.parse(String(e.end_utc_tz).replace(' ', 'T'));
    if (!(end >= now)) continue;
    out.push({
      id: `he:${e.url}`,
      title: strip(e.title),
      url: e.url,
      start,
      end,
      online: true,
      place: 'Online',
      source: 'HackerEarth',
      kind: /\/hackathon\//.test(e.url) ? 'hackathon' : 'contest',
      topic: 'tech',
      perks: detectPerks(`${e.title} ${e.description}`),
      going: 0,
      note: e.college ? 'College only' : ''
    });
  }
  return out;
}

// ---------- GDG ----------
async function gdgSearch(name) {
  const q = new URLSearchParams({ status: 'Live', page_size: 30, search: name, fields: 'title,start_date,end_date,url,city,chapter_location' });
  const j = await get(`https://gdg.community.dev/api/event/?${q}`);
  return j.results || [];
}

async function gdg(loc) {
  const names = loc.all ? [...loc.hubs.map(h => h.name), 'bangalore', 'india'] : [...new Set((loc.hubs || [loc]).flatMap(h => terms(h.name)))];
  const res = await Promise.allSettled(names.map(gdgSearch));
  if (res.every(r => r.status === 'rejected')) throw new Error('gdg');
  const now = Date.now();
  const out = [];
  for (const r of res.filter(x => x.status === 'fulfilled').flatMap(x => x.value)) {
    const cc = (r.chapter_location || '').match(/\((\w{2})\)/)?.[1];
    if (loc.cc && cc && cc !== loc.cc) continue;
    const start = Date.parse(r.start_date);
    const end = Date.parse(r.end_date) || start;
    if (!(end >= now) || !r.url) continue;
    const online = /\b(virtual|online|webinar)\b/i.test(r.title);
    out.push({
      id: `gdg:${r.url}`,
      title: strip(r.title),
      url: r.url,
      start,
      end,
      online,
      place: online ? 'Online' : r.city || r.chapter_location || '',
      source: 'GDG',
      kind: HACK.test(r.title) ? 'hackathon' : 'meetup',
      topic: 'tech',
      perks: detectPerks(r.title),
      going: 0,
      note: ''
    });
  }
  return out;
}

const SOURCES = [
  { name: 'Luma', run: luma },
  { name: 'Devfolio', run: devfolio },
  { name: 'Devpost', run: devpost },
  { name: 'HackerEarth', run: hackerearth },
  { name: 'GDG', run: gdg }
];
export const SOURCE_NAMES = SOURCES.map(s => s.name);

const norm = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function dedupe(list) {
  const seen = new Map();
  for (const e of list) {
    const k = `${norm(e.title)}|${new Date(e.start).toISOString().slice(0, 10)}`;
    const x = seen.get(k);
    if (!x) {
      seen.set(k, { ...e });
      continue;
    }
    if (e.topic === 'tech') x.topic = 'tech';
    x.perks = [...new Set([...x.perks, ...e.perks])];
  }
  return [...seen.values()].sort((a, b) => a.start - b.start);
}

export async function loadEvents(loc, onUpdate) {
  const all = [];
  const status = {};
  await Promise.all(
    SOURCES.map(async s => {
      try {
        all.push(...(await s.run(loc)));
        status[s.name] = true;
      } catch {
        status[s.name] = false;
      }
      onUpdate(dedupe(all), { ...status });
    })
  );
  return { items: dedupe(all), status };
}

// Luma list responses carry no description, so perks are read from event details in the background.
export async function enrichPerks(items, { active, onProgress }) {
  const { perks: stored } = await chrome.storage.local.get('perks');
  const cache = stored || {};
  const todo = [];
  for (const it of items) {
    if (it.source !== 'Luma' || it.detailed) continue;
    if (cache[it.ref]) {
      it.perks = [...new Set([...it.perks, ...cache[it.ref]])];
      it.detailed = true;
    } else todo.push(it);
  }
  onProgress();
  const queue = todo.slice(0, 60);
  let i = 0;
  const worker = async () => {
    while (i < queue.length && active()) {
      const it = queue[i++];
      try {
        const j = await get(`https://api.luma.com/event/get?event_api_id=${encodeURIComponent(it.ref)}`);
        const found = detectPerks(`${it.title} ${pmText(j.description_mirror)}`);
        cache[it.ref] = found;
        it.perks = [...new Set([...it.perks, ...found])];
        it.detailed = true;
        onProgress();
      } catch {
        /* skip this event */
      }
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  const keys = Object.keys(cache);
  for (const k of keys.slice(0, Math.max(0, keys.length - 600))) delete cache[k];
  await chrome.storage.local.set({ perks: cache });
}
