import { CARS, BIKES, COLOR_LIST } from './data.js';

export const NOW = new Date().getFullYear();
export const FUEL_NAME = { P: 'Petrol', D: 'Diesel', C: 'CNG', E: 'Electric' };
export const TRANS_NAME = { M: 'Manual', A: 'Automatic' };

const FUEL_PRICE = { P: 102, D: 92, C: 85 }; // Rs per litre (CNG: per kg)
const EV_PER_KM = { car: 1.2, bike: 0.25 };
const KM_YEAR = { car: { P: 9000, D: 13000, C: 13000, E: 8000 }, bike: { P: 7000, E: 6000 } };
const DEPR = { car: { first: 0.88, decay: 0.93 }, bike: { first: 0.85, decay: 0.92 } };
const COLOR_BY_KEY = Object.fromEntries(COLOR_LIST.map((c) => [c.key, c]));

export const keyOf = (r) => `${r.kind}|${r.name}|${r.year}|${r.fuel}|${r.trans}`;

function bsOf(year, fuel) {
  if (fuel === 'E') return 'EV';
  if (year >= 2023) return 'BS6 Ph-2';
  if (year >= 2020) return 'BS6';
  return 'BS4';
}

function buildRows() {
  const out = [];
  for (const v of [...CARS, ...BIKES]) {
    const from = Math.max(v.y0, 2016);
    const to = Math.min(v.y1 || NOW, NOW);
    for (let year = from; year <= to; year++) {
      for (const f of v.fuels) {
        if ((f.from && year < f.from) || (f.to && year > f.to)) continue;
        for (const trans of v.trans) {
          if (f.code === 'C' && trans === 'A') continue;
          const age = NOW - year;
          const perYear = KM_YEAR[v.kind][f.code];
          const row = {
            kind: v.kind, make: v.make, model: v.model, name: `${v.make} ${v.model}`,
            cat: v.cat, year, age, fuel: f.code, trans, cc: v.cc || 0,
            newPrice: v.price, resale: v.resale, mileage: v.mil[f.code] || 0,
            colors: v.colors.map((k) => COLOR_BY_KEY[k]),
            typicalKm: age === 0 ? 2500 : Math.max(3000, Math.round((age * perYear) / 500) * 500),
            bs: bsOf(year, f.code),
          };
          row.key = keyOf(row);
          out.push(row);
        }
      }
    }
  }
  return out;
}

export const rows = buildRows();
const byKey = new Map(rows.map((r) => [r.key, r]));
export const rowByKey = (k) => byKey.get(k);

// Price in Rs lakh for a given odometer reading and owner count.
export function estimate(r, km, owner = 1) {
  const dep = DEPR[r.kind];
  let base = r.newPrice;
  if (r.kind === 'car') {
    if (r.fuel === 'D') base *= 1.14;
    else if (r.fuel === 'C') base *= 1.09;
    if (r.trans === 'A' && r.fuel !== 'E') base *= 1.08;
  }
  const then = base * Math.max(0.75, 1 - 0.025 * r.age);
  const res = r.age === 0 ? 0.92 : dep.first * Math.pow(dep.decay, r.age - 1);
  const resAdj = Math.min(0.97, Math.max(0.15, res * r.resale));
  const kf = Math.min(1.18, Math.max(0.8, 1 + 0.18 * (r.typicalKm - km) / Math.max(r.typicalKm, 5000)));
  const ownerF = owner >= 3 ? 0.87 : owner === 2 ? 0.93 : 1;
  const v = then * resAdj * kf * ownerF;
  return r.kind === 'car' ? Math.round(v * 20) / 20 : Math.round(v * 100) / 100;
}

export function emi(priceLakh, downPct = 20, rate = 9.5, years = 4) {
  const p = priceLakh * 100000 * (1 - downPct / 100);
  const n = years * 12;
  const i = rate / 1200;
  if (p <= 0) return { emi: 0, total: 0, interest: 0 };
  const m = i === 0 ? p / n : (p * i * Math.pow(1 + i, n)) / (Math.pow(1 + i, n) - 1);
  return { emi: m, total: m * n, interest: m * n - p };
}

export function runCostPer1000(r) {
  if (r.fuel === 'E') return EV_PER_KM[r.kind] * 1000;
  return r.mileage ? (FUEL_PRICE[r.fuel] / r.mileage) * 1000 : 0;
}

// Delhi NCR bans diesel older than 10 years and petrol/CNG older than 15.
export const ncrUntil = (r) => (r.fuel === 'E' ? null : r.year + (r.fuel === 'D' ? 10 : 15));

export function kmFor(r, maxKm) {
  if (!maxKm) return { ok: true, km: r.typicalKm, capped: false };
  if (maxKm < r.typicalKm * 0.4) return { ok: false };
  return { ok: true, km: Math.min(r.typicalKm, maxKm), capped: maxKm < r.typicalKm };
}

export function enrich(r, km, owner, capped = false) {
  const price = estimate(r, km, owner);
  const lo = Math.min(price, estimate(r, km * 1.4, owner) * 0.96);
  const hi = Math.max(price, estimate(r, Math.max(km * 0.6, 1000), owner) * 1.04);
  return {
    ...r, km, capped, price, lo, hi,
    emi: emi(price).emi, run: runCostPer1000(r), ncr: ncrUntil(r),
  };
}

export function search(f) {
  const terms = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const maxKm = +f.maxKm || 0;
  const minB = parseFloat(f.minB);
  const maxB = parseFloat(f.maxB);
  const yearFrom = +f.yearFrom || 0;
  const owner = +f.owner || 1;
  const colors = new Set(f.colors);
  const brands = new Set(f.brands || []);
  const out = [];

  for (const r of rows) {
    if (r.kind !== f.kind) continue;
    if (brands.size && !brands.has(r.make)) continue;
    if (terms.length && !terms.every((t) => `${r.name} ${r.cat}`.toLowerCase().includes(t))) continue;
    if (f.bs === 'bs6' && r.bs === 'BS4') continue;
    if (f.bs === 'bs6p2' && r.bs !== 'BS6 Ph-2' && r.bs !== 'EV') continue;
    if (f.fuel && r.fuel !== f.fuel) continue;
    if (f.trans && r.trans !== f.trans) continue;
    if (f.cat && r.cat !== f.cat) continue;
    if (yearFrom && r.year < yearFrom) continue;
    if (colors.size && !r.colors.some((c) => colors.has(c.key))) continue;

    const k = kmFor(r, maxKm);
    if (!k.ok) continue;
    const e = enrich(r, k.km, owner, k.capped);
    if (!Number.isNaN(minB) && e.price < minB) continue;
    if (!Number.isNaN(maxB) && e.price > maxB) continue;
    out.push(e);
  }

  const sorts = {
    new: (a, b) => b.year - a.year || a.price - b.price,
    plow: (a, b) => a.price - b.price,
    phigh: (a, b) => b.price - a.price,
    km: (a, b) => a.km - b.km || b.year - a.year,
  };
  return out.sort(sorts[f.sort] || sorts.new);
}

// Direct listing-page URL patterns, checked against the live sites. Models a portal does not list are skipped.
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const SKIP = {
  cardekho: new Set(['Toyota Urban Cruiser Hyryder']),
  carwale: new Set(['Maruti Suzuki Brezza']),
  spinny: new Set(['Mahindra XUV300']),
};
// BikeWale model slugs; '' means the brand page (BikeWale has no page for that model).
const BIKEWALE = {
  'Hero Splendor Plus': 'splendor', 'Hero HF Deluxe': 'hf-deluxe', 'Hero Glamour': 'glamour',
  'Hero Xtreme 160R': 'xtreme', 'Hero Xpulse 200': 'xpulse', 'Honda Shine': 'shine', 'Honda Unicorn': 'unicorn',
  'Honda CB Hornet 160R': 'cb', "Honda CB350 H'ness": '', 'Bajaj Platina': 'platina', 'Bajaj Pulsar 150': 'pulsar',
  'Bajaj Pulsar NS200': 'pulsar', 'TVS Apache RTR 160': 'apache', 'TVS Apache RTR 200 4V': 'apache',
  'TVS Raider 125': 'raider-125', 'Yamaha R15': '', 'Yamaha FZ-S': 'fz', 'Yamaha MT-15': 'mt',
  'KTM Duke 200': 'duke', 'KTM Duke 390': 'duke', 'KTM Adventure 390': 'adventure', 'Suzuki Gixxer': 'gixxer',
  'Royal Enfield Classic 350': 'classic', 'Royal Enfield Bullet 350': 'bullet', 'Royal Enfield Meteor 350': 'meteor',
  'Royal Enfield Hunter 350': 'hunter-350', 'Royal Enfield Himalayan': 'himalayan',
  'Royal Enfield Interceptor 650': 'interceptor-650', 'Royal Enfield Continental GT 650': 'continental-gt',
  'Jawa 42': '42', 'Triumph Speed 400': 'speed', 'Honda Activa': 'activa', 'TVS Jupiter': 'jupiter',
  'Suzuki Access 125': 'access', 'Yamaha Fascino 125': 'fascino', 'TVS Ntorq 125': 'ntorq', 'Aprilia SR 160': 'sr',
  'Ola S1 Pro': 's1', 'Ather 450X': '', 'TVS iQube': 'iqube', 'Bajaj Chetak': 'chetak',
};
const CITY_SLUGS = {
  'Delhi NCR': { cars24: 'delhi-ncr', spinny: 'delhi-ncr', cardekho: 'new-delhi', carwale: 'delhi', bikewale: 'delhi', bikedekho: 'delhi' },
  Bengaluru: { all: 'bangalore' },
};
const citySlug = (portal, city) => {
  const o = CITY_SLUGS[city];
  return (o && (o[portal] || o.all)) || slug(city);
};
const BIKEDEKHO_MAKES = new Set(['Hero', 'Honda', 'Bajaj', 'TVS', 'Yamaha', 'Royal Enfield', 'KTM', 'Suzuki', 'Aprilia']);

// Each link: `url` is the model page. Optional `best` (year page) and `base` (city page) are checked at click time.
export function listingLinks(r, city) {
  if (r.kind === 'car') {
    const mk = r.make === 'Maruti Suzuki' ? 'maruti' : slug(r.make);
    const md = slug(r.model);
    const c = (p) => citySlug(p, city);
    const out = [{
      id: 'cars24', label: 'Cars24',
      url: `https://www.cars24.com/buy-used-${mk}-${md}-cars-${c('cars24')}/`,
      best: `https://www.cars24.com/buy-used-${mk}-${md}-${r.year}-cars-${c('cars24')}/`,
      base: `https://www.cars24.com/buy-used-cars-${c('cars24')}/`,
    }];
    if (!SKIP.spinny.has(r.name)) {
      out.push({ id: 'spinny', label: 'Spinny', url: `https://www.spinny.com/used-${mk}-${md}-cars-in-${c('spinny')}/s/` });
    }
    if (!SKIP.cardekho.has(r.name)) {
      out.push({ id: 'cardekho', label: 'CarDekho', url: `https://www.cardekho.com/used-${mk}-${md}+cars+in+${c('cardekho')}` });
    }
    if (!SKIP.carwale.has(r.name)) {
      out.push({ id: 'carwale', label: 'CarWale', url: `https://www.carwale.com/used/${c('carwale')}/${slug(r.make)}-${md}/` });
    }
    return out;
  }
  const bw = `${r.make.toLowerCase().replace(/[^a-z0-9]/g, '')}${BIKEWALE[r.name] ? `-${BIKEWALE[r.name]}` : ''}`;
  return [
    { id: 'bikewale', label: 'BikeWale', url: `https://www.bikewale.com/used/${bw}-bikes-in-${citySlug('bikewale', city)}/` },
    ...(BIKEDEKHO_MAKES.has(r.make)
      ? [{ id: 'bikedekho', label: 'BikeDekho', url: `https://www.bikedekho.com/used-${slug(r.make)}+bikes+in+${citySlug('bikedekho', city)}` }]
      : []),
  ];
}

export function fmtL(v) {
  if (v < 1) return `\u20B9${(Math.round(v * 100) * 1000).toLocaleString('en-IN')}`;
  if (v >= 100) return `\u20B9${(v / 100).toFixed(2)} Cr`;
  return `\u20B9${v.toFixed(2)} L`;
}
export const fmtKm = (n) => `${Math.round(n).toLocaleString('en-IN')} km`;
export const fmtRs = (n) => `\u20B9${Math.round(n).toLocaleString('en-IN')}`;
