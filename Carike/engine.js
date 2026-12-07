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
  const out = [];

  for (const r of rows) {
    if (r.kind !== f.kind) continue;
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

const PORTALS = {
  car: [['Cars24', 'cars24.com'], ['Spinny', 'spinny.com'], ['CarDekho', 'cardekho.com'], ['OLX', 'olx.in']],
  bike: [['Droom', 'droom.in'], ['BikeDekho', 'bikedekho.com'], ['BikeWale', 'bikewale.com'], ['OLX', 'olx.in']],
};

export function portalLinks(r, city, colorName = '') {
  const fuel = r.fuel === 'P' ? '' : FUEL_NAME[r.fuel];
  const q = `used ${r.year} ${r.name} ${fuel} ${colorName} ${city}`.replace(/\s+/g, ' ').trim();
  return PORTALS[r.kind].map(([label, site]) => ({
    label,
    url: `https://www.google.com/search?q=${encodeURIComponent(`${q} site:${site}`)}`,
  }));
}

export function fmtL(v) {
  if (v < 1) return `\u20B9${(Math.round(v * 100) * 1000).toLocaleString('en-IN')}`;
  if (v >= 100) return `\u20B9${(v / 100).toFixed(2)} Cr`;
  return `\u20B9${v.toFixed(2)} L`;
}
export const fmtKm = (n) => `${Math.round(n).toLocaleString('en-IN')} km`;
export const fmtRs = (n) => `\u20B9${Math.round(n).toLocaleString('en-IN')}`;
