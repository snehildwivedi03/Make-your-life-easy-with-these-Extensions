import { COLOR_LIST, CITIES } from './data.js';
import {
  rows, NOW, FUEL_NAME, TRANS_NAME, search, enrich, estimate, emi, listingLinks, kmFor,
  fmtL, fmtKm, fmtRs, rowByKey,
} from './engine.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DEFAULTS = {
  kind: 'car', minB: '', maxB: '', maxKm: '', q: '', brands: [], bs: 'bs6', fuel: '', trans: '', cat: '',
  yearFrom: '', colors: [], owner: '1', sort: 'plow', city: 'Delhi NCR', theme: 'dark', favs: [],
};
const PAGE = 30;
const CATS = { car: ['Hatchback', 'Sedan', 'SUV', 'MPV'], bike: ['Commuter', 'Sports', 'Cruiser', 'Adventure', 'Scooter', 'Electric'] };
const FUELS = { car: ['P', 'D', 'C', 'E'], bike: ['P', 'E'] };
const PRESETS = {
  car: [['Under 3L', '', 3], ['3 - 6L', 3, 6], ['6 - 10L', 6, 10], ['10 - 20L', 10, 20], ['20L+', 20, '']],
  bike: [['Under 0.5L', '', 0.5], ['0.5 - 1L', 0.5, 1], ['1 - 1.5L', 1, 1.5], ['1.5 - 2.5L', 1.5, 2.5], ['2.5L+', 2.5, '']],
};
const KM_OPTS = [['', 'Any'], [10000, '10,000 km'], [25000, '25,000 km'], [40000, '40,000 km'], [60000, '60,000 km'], [80000, '80,000 km'], [100000, '1,00,000 km']];
const CHECKLIST = [
  'RC shows fuel norm "BS VI" and registration after April 2020 (BS6 Phase-2 / OBD-II from April 2023).',
  'Chassis and engine numbers on the RC match the vehicle.',
  'Odometer matches service records; look for tampering signs.',
  'Insurance is valid; ask about claims and No-Claim Bonus.',
  'Check pending challans and loan / hypothecation status on Parivahan.',
  'Look for accident repairs: uneven panel gaps, repainted parts, fresh welds.',
  'Check tyres, brakes, clutch, suspension and any oil leaks.',
  'Take a test ride or drive; listen for engine and gearbox noise.',
  'Delhi NCR: diesel is allowed for 10 years and petrol for 15 years.',
  'Get a mechanic or the portal inspection report before paying any token.',
];

let state = { ...DEFAULTS };
let limit = PAGE;
let results = [];

const store = {
  async load() { try { return (await chrome.storage.local.get('carike')).carike || {}; } catch { return {}; } },
  save() {
    const { theme, favs, ...rest } = state;
    try { chrome.storage.local.set({ carike: { ...rest, theme, favs } }); } catch { /* storage unavailable */ }
  },
};

function fill(sel, items, value) {
  sel.innerHTML = items.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  if (value !== undefined && items.some(([v]) => String(v) === String(value))) sel.value = value;
}

/* ---------- Filters UI ---------- */

function buildKindOptions() {
  const isCar = state.kind === 'car';
  fill($('fFuel'), [['', 'Any fuel'], ...FUELS[state.kind].map((f) => [f, FUEL_NAME[f]])], state.fuel);
  fill($('fTrans'), [['', 'Any'], ['M', 'Manual'], ['A', 'Automatic']], state.trans);
  fill($('fCat'), [['', 'Any'], ...CATS[state.kind].map((c) => [c, c])], state.cat);
  $('transWrap').hidden = !isCar;
  $('catLabel').textContent = isCar ? 'Body type' : 'Category';
  renderBrands();
  $('presets').innerHTML = PRESETS[state.kind]
    .map(([l, a, b]) => `<button type="button" class="chip" data-min="${a}" data-max="${b}">${l}</button>`).join('');
  document.querySelectorAll('#kindSeg button').forEach((b) => b.classList.toggle('on', b.dataset.kind === state.kind));
}

function buildStaticOptions() {
  fill($('fKm'), KM_OPTS);
  const years = [['', 'Any']];
  for (let y = NOW; y >= 2016; y--) years.push([y, String(y)]);
  fill($('fYear'), years);
  fill($('fCity'), CITIES.map((c) => [c, c]));
  $('colorChips').innerHTML = COLOR_LIST.map((c) =>
    `<button type="button" class="chip color" data-color="${c.key}" aria-pressed="false"><i class="dot" style="background:${c.hex}"></i>${esc(c.name)}</button>`).join('');
  $('checklist').innerHTML = CHECKLIST.map((t) => `<li><label><input type="checkbox"> <span>${esc(t)}</span></label></li>`).join('');
}

function syncForm() {
  $('fMin').value = state.minB;
  $('fMax').value = state.maxB;
  $('fKm').value = state.maxKm;
  $('fBs').value = state.bs;
  $('fQ').value = state.q;
  $('fFuel').value = state.fuel;
  $('fTrans').value = state.trans;
  $('fCat').value = state.cat;
  $('fYear').value = state.yearFrom;
  $('fOwner').value = state.owner;
  $('fCity').value = state.city;
  $('fSort').value = state.sort;
  syncColorChips();
}

const MAX_BRANDS = 4;
const allBrands = (kind) => [...new Set(rows.filter((r) => r.kind === kind).map((r) => r.make))].sort();

function renderBrands() {
  const left = allBrands(state.kind).filter((b) => !state.brands.includes(b));
  $('brands').innerHTML = left.map((b) => `<option value="${esc(b)}"></option>`).join('');
  $('brandChips').innerHTML = state.brands
    .map((b) => `<button type="button" class="chip on" data-brand="${esc(b)}" aria-label="Remove ${esc(b)}">${esc(b)} &times;</button>`).join('');
  const full = state.brands.length >= MAX_BRANDS;
  $('fBrand').disabled = full;
  $('fBrand').placeholder = full ? 'Maximum 4 brands' : 'Add a brand, e.g. Honda, Maruti';
}

// Exact match always adds; loose match (Enter / leaving the field) accepts a unique prefix.
function addBrand(loose) {
  const input = $('fBrand');
  const v = input.value.trim().toLowerCase();
  if (!v || state.brands.length >= MAX_BRANDS) return;
  const all = allBrands(state.kind).filter((b) => !state.brands.includes(b));
  let hit = all.find((b) => b.toLowerCase() === v);
  if (!hit && loose) {
    const starts = all.filter((b) => b.toLowerCase().startsWith(v));
    if (starts.length === 1) [hit] = starts;
  }
  if (!hit) return;
  state.brands = [...state.brands, hit];
  input.value = '';
  renderBrands();
  refresh();
}

function syncColorChips() {
  document.querySelectorAll('#colorChips .chip').forEach((b) => {
    const on = state.colors.includes(b.dataset.color);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

function readForm() {
  state.minB = $('fMin').value;
  state.maxB = $('fMax').value;
  state.maxKm = $('fKm').value;
  state.bs = $('fBs').value;
  state.q = $('fQ').value;
  state.fuel = $('fFuel').value;
  state.trans = $('fTrans').value;
  state.cat = $('fCat').value;
  state.yearFrom = $('fYear').value;
  state.owner = $('fOwner').value;
  state.city = $('fCity').value;
  state.sort = $('fSort').value;
}

/* ---------- Cards ---------- */

const bsClass = (bs) => ({ 'BS6 Ph-2': 'p2', BS6: 'b6', EV: 'ev', BS4: 'b4' }[bs]);

function cardHtml(r) {
  const sel = new Set(state.colors);
  const found = listingLinks(r, state.city);
  const links = found
    .map((l) => `<a class="link" href="${esc(l.url)}" ${l.best ? `data-best="${esc(l.best)}" data-base="${esc(l.base)}" ` : ''}target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join('');
  const faved = state.favs.includes(r.key);
  const dots = r.colors.map((c) =>
    `<i class="dot${sel.has(c.key) ? ' hit' : ''}" style="background:${c.hex}" title="${esc(c.name)}"></i>`).join('');
  const meta = [FUEL_NAME[r.fuel], r.kind === 'car' ? TRANS_NAME[r.trans] : (r.cc ? `${r.cc} cc` : null), r.cat]
    .filter(Boolean).map(esc).join(' &middot; ');
  const kmText = `${r.capped ? '&le; ' : '&asymp; '}${fmtKm(r.km)}`;
  return `
  <article class="card" data-key="${esc(r.key)}" tabindex="0" role="link" aria-label="Find a ${r.year} ${esc(r.name)} on ${esc(found[0].label)}">
    <div class="card-head">
      <h3>${r.year} ${esc(r.name)}</h3>
      <button type="button" class="save${faved ? ' on' : ''}" data-fav="${esc(r.key)}" aria-pressed="${faved}">${faved ? 'Saved' : 'Save'}</button>
    </div>
    <p class="meta"><span class="badge ${bsClass(r.bs)}">${esc(r.bs === 'EV' ? 'EV' : r.bs)}</span>${meta}</p>
    <p class="price"><strong>${fmtL(r.price)}</strong> <span class="muted">usually ${fmtL(r.lo)} to ${fmtL(r.hi)}</span></p>
    <dl class="facts">
      <div><dt>Km driven</dt><dd>${kmText}</dd></div>
      <div><dt>EMI</dt><dd>${fmtRs(r.emi)}/mo</dd></div>
      <div><dt>Fuel cost</dt><dd>${r.run ? `${fmtRs(r.run)}/1000 km` : 'n/a'}</dd></div>
      <div><dt>Delhi NCR</dt><dd>${r.ncr ? `till ${r.ncr}` : 'exempt'}</dd></div>
    </dl>
    <div class="card-foot">
      <span class="dots" aria-label="Colours offered">${dots}</span>
      <span class="links">${links}<button type="button" class="link" data-all="${esc(r.key)}">Open all</button></span>
    </div>
  </article>`;
}

function renderResults() {
  results = search(state);
  $('count').textContent = `${results.length} match${results.length === 1 ? '' : 'es'}`;
  const el = $('results');
  if (!results.length) {
    el.innerHTML = '<div class="empty">No vehicles match. Try a higher budget or km limit, or relax the BS6 / colour filters.</div>';
    return;
  }
  const shown = results.slice(0, limit);
  el.innerHTML = shown.map(cardHtml).join('') +
    (results.length > limit ? `<button type="button" id="more" class="btn ghost full-row">Show more (${results.length - limit} left)</button>` : '');
}

function renderSaved() {
  const owner = +state.owner || 1;
  const items = state.favs.map(rowByKey).filter(Boolean).map((r) => {
    const k = kmFor(r, +state.maxKm || 0);
    return k.ok ? enrich(r, k.km, owner, k.capped) : enrich(r, r.typicalKm, owner);
  });
  $('savedList').innerHTML = items.length
    ? items.map(cardHtml).join('')
    : '<div class="empty">No saved vehicles yet. Tap the star on any result to shortlist it.</div>';
}

function updateFavCount() { $('favCount').textContent = state.favs.length; }

function refresh() {
  limit = PAGE;
  renderResults();
  store.save();
}

/* ---------- Export ---------- */

function csvCell(v) { return `"${String(v).replace(/"/g, '""')}"`; }

function exportCsv() {
  if (!results.length) return;
  const head = ['Vehicle', 'Year', 'Fuel', 'Gearbox', 'Type', 'Emission', 'Est km', 'Est price (INR)', 'Low (INR)', 'High (INR)', 'EMI (INR/mo)', 'Colours'];
  const lines = results.map((r) => [
    r.name, r.year, FUEL_NAME[r.fuel], r.kind === 'car' ? TRANS_NAME[r.trans] : '', r.cat, r.bs, Math.round(r.km),
    Math.round(r.price * 100000), Math.round(r.lo * 100000), Math.round(r.hi * 100000), Math.round(r.emi),
    r.colors.map((c) => c.name).join('/'),
  ].map(csvCell).join(','));
  const blob = new Blob([[head.map(csvCell).join(','), ...lines].join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Carike-${state.kind}s.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function copyList() {
  const text = results.slice(0, 50).map((r) =>
    `${r.year} ${r.name} (${FUEL_NAME[r.fuel]}, ${r.bs}) - ${fmtL(r.price)}, ~${fmtKm(r.km)}`).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    $('copy').textContent = 'Copied';
    setTimeout(() => { $('copy').textContent = 'Copy list'; }, 1200);
  } catch { /* clipboard unavailable */ }
}

/* ---------- Tools ---------- */

function dealSetup(level) {
  const kind = $('dKind').value;
  const byKind = rows.filter((r) => r.kind === kind);
  if (level <= 0) {
    fill($('dModel'), [...new Set(byKind.map((r) => r.name))].sort().map((n) => [n, n]));
  }
  const byModel = byKind.filter((r) => r.name === $('dModel').value);
  if (level <= 1) {
    fill($('dYear'), [...new Set(byModel.map((r) => r.year))].sort((a, b) => b - a).map((y) => [y, String(y)]));
  }
  const byYear = byModel.filter((r) => r.year === +$('dYear').value);
  if (level <= 2) {
    fill($('dFuel'), [...new Set(byYear.map((r) => r.fuel))].map((f) => [f, FUEL_NAME[f]]));
  }
  const byFuel = byYear.filter((r) => r.fuel === $('dFuel').value);
  fill($('dTrans'), [...new Set(byFuel.map((r) => r.trans))].map((t) => [t, TRANS_NAME[t]]));
  $('dTransWrap').hidden = kind === 'bike';
}

function dealCheck(e) {
  e.preventDefault();
  const r = rows.find((x) => x.kind === $('dKind').value && x.name === $('dModel').value &&
    x.year === +$('dYear').value && x.fuel === $('dFuel').value && x.trans === $('dTrans').value);
  const out = $('dealOut');
  if (!r) return;
  const km = +$('dKm').value;
  const ask = parseFloat($('dPrice').value);
  const fair = estimate(r, km, +$('dOwner').value);
  const ratio = ask / fair;
  let cls = 'good';
  let verdict = 'Fair price';
  if (ratio < 0.7) { cls = 'warn'; verdict = 'Suspiciously low - verify papers and condition carefully'; }
  else if (ratio < 0.92) { verdict = 'Good deal'; }
  else if (ratio <= 1.08) { verdict = 'Fair price'; }
  else if (ratio <= 1.2) { cls = 'warn'; verdict = 'Slightly high - negotiate'; }
  else { cls = 'bad'; verdict = 'Overpriced'; }
  const bsNote = r.bs === 'BS4' ? '<p class="bad-text">This model year is BS4. It is not BS6 compliant.</p>' : '';
  out.hidden = false;
  out.className = `deal ${cls}`;
  out.innerHTML = `<strong>${esc(verdict)}</strong>
    <p>Estimated fair price: <b>${fmtL(fair)}</b> (typical range ${fmtL(fair * 0.92)} &ndash; ${fmtL(fair * 1.08)})</p>
    <p>Your ask is ${Math.round(ratio * 100)}% of the estimate. Emission: ${esc(r.bs)}.</p>${bsNote}`;
}

function emiCalc() {
  const price = parseFloat($('ePrice').value) || 0;
  const res = emi(price, +$('eDown').value || 0, +$('eRate').value || 0, +$('eYears').value || 1);
  $('emiOut').innerHTML = `<strong>${fmtRs(res.emi)} / month</strong>
    <p>Total interest ${fmtRs(res.interest)} &middot; Total payable ${fmtRs(res.total)}</p>`;
}

/* ---------- Opening listings ---------- */

// Walks year page -> model page -> city page and opens the first one that exists.
async function urlExists(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    ctl.abort();
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveLink(l) {
  if (!l.best && !l.base) return l.url;
  for (const u of [l.best, l.url]) {
    if (u && await urlExists(u)) return u;
  }
  return l.base || l.url;
}

async function openUrls(urls) {
  // Background tabs first: the popup closes as soon as a tab takes focus.
  await Promise.all(urls.slice(1).map((url) => chrome.tabs.create({ url, active: false })));
  await chrome.tabs.create({ url: urls[0] });
}

async function openCard(key) {
  const r = rowByKey(key);
  if (!r) return;
  const [first] = listingLinks(r, state.city);
  openUrls([await resolveLink(first)]);
}

async function openAll(key) {
  const r = rowByKey(key);
  if (!r) return;
  openUrls(await Promise.all(listingLinks(r, state.city).map(resolveLink)));
}

/* ---------- Wiring ---------- */

function showTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
  if (name === 'saved') renderSaved();
}

function applyTheme() { document.documentElement.dataset.theme = state.theme; }

function bind() {
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));

  $('kindSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.kind === state.kind) return;
    state.kind = b.dataset.kind;
    Object.assign(state, { fuel: '', trans: '', cat: '', q: '', brands: [], minB: '', maxB: '' });
    buildKindOptions();
    syncForm();
    refresh();
  });

  $('fBrand').addEventListener('input', (e) => { e.stopPropagation(); addBrand(false); });
  $('fBrand').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addBrand(true); }
  });
  $('fBrand').addEventListener('change', () => addBrand(true));
  $('brandChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-brand]');
    if (!b) return;
    state.brands = state.brands.filter((x) => x !== b.dataset.brand);
    renderBrands();
    refresh();
  });

  $('filters').addEventListener('input', () => { readForm(); refresh(); });
  $('fSort').addEventListener('change', () => { state.sortSet = true; readForm(); refresh(); });
  $('filters').addEventListener('submit', (e) => e.preventDefault());

  $('presets').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    state.minB = b.dataset.min;
    state.maxB = b.dataset.max;
    syncForm();
    refresh();
  });

  $('colorChips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    const k = b.dataset.color;
    state.colors = state.colors.includes(k) ? state.colors.filter((c) => c !== k) : [...state.colors, k];
    syncColorChips();
    refresh();
  });

  $('reset').addEventListener('click', () => {
    const keep = { kind: state.kind, city: state.city, theme: state.theme, favs: state.favs };
    state = { ...DEFAULTS, ...keep };
    buildKindOptions();
    syncForm();
    refresh();
  });

  document.addEventListener('click', (e) => {
    const fav = e.target.closest('[data-fav]');
    if (fav) {
      const k = fav.dataset.fav;
      state.favs = state.favs.includes(k) ? state.favs.filter((f) => f !== k) : [...state.favs, k];
      store.save();
      updateFavCount();
      if (!$('tab-saved').hidden) renderSaved();
      else document.querySelectorAll('[data-fav]').forEach((b) => {
        const on = state.favs.includes(b.dataset.fav);
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
        b.textContent = on ? 'Saved' : 'Save';
      });
      return;
    }
    if (e.target.id === 'more') { limit += PAGE; renderResults(); return; }

    const all = e.target.closest('[data-all]');
    if (all) { openAll(all.dataset.all); return; }

    const a = e.target.closest('a.link');
    if (a) {
      if (a.dataset.best && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        resolveLink({ url: a.href, best: a.dataset.best, base: a.dataset.base }).then((url) => openUrls([url]));
      }
      return;
    }

    const card = e.target.closest('.card[data-key]');
    if (card) openCard(card.dataset.key);
  });

  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card[data-key]')) {
      e.preventDefault();
      openCard(e.target.dataset.key);
    }
  });

  $('csv').addEventListener('click', exportCsv);
  $('copy').addEventListener('click', copyList);

  $('theme').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    store.save();
  });

  $('pop').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('popup.html?full=1') });
    window.close();
  });

  $('dKind').addEventListener('change', () => dealSetup(0));
  $('dModel').addEventListener('change', () => dealSetup(1));
  $('dYear').addEventListener('change', () => dealSetup(2));
  $('dFuel').addEventListener('change', () => dealSetup(3));
  $('dealForm').addEventListener('submit', dealCheck);
  $('emiForm').addEventListener('input', emiCalc);
}

async function init() {
  if (new URLSearchParams(location.search).has('full')) {
    document.body.classList.add('full');
    $('pop').hidden = true;
  }
  const saved = await store.load();
  state = { ...DEFAULTS, ...saved };
  if (!saved.sortSet) state.sort = DEFAULTS.sort;
  if (!Array.isArray(state.colors)) state.colors = [];
  if (!Array.isArray(state.brands)) state.brands = [];
  if (!Array.isArray(state.favs)) state.favs = [];
  applyTheme();
  buildStaticOptions();
  buildKindOptions();
  syncForm();
  dealSetup(0);
  emiCalc();
  bind();
  updateFavCount();
  renderResults();
}

init();
