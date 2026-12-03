import { STORES, isTrustedUrl, searchStore } from './providers.js';
import { SORTS, enrich, filterAndSort, highlights } from './rank.js';
import { POPULAR, autocorrect, remoteSuggest, suggest } from './suggest.js';
import { cartCount, cartFields, h, inr, loadCart, saveCart } from './util.js';

const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;

if (new URLSearchParams(location.search).has('tab')) document.documentElement.classList.add('tab');

const state = {
  query: '',
  searched: false,
  items: [],
  status: {},
  history: [],
  cart: [],
  prefs: { store: 'all', sort: 'deals', branded: false, budget: false, quality: false, maxPrice: 0 },
  searchId: 0,
};

const savePrefs = () => store.set({ prefs: state.prefs });

function removeHistory(term) {
  state.history = state.history.filter((x) => x !== term);
  store.set({ history: state.history });
}

function updateCartBadge() {
  const n = cartCount(state.cart);
  const badge = $('cartCount');
  badge.textContent = String(n);
  badge.hidden = !n;
}

function toggleCart(it, btn) {
  const i = state.cart.findIndex((c) => c.link === it.link);
  if (i >= 0) state.cart.splice(i, 1);
  else state.cart.push(cartFields(it));
  saveCart(state.cart);
  updateCartBadge();
  paintCartBtn(btn, i < 0);
}

function paintCartBtn(btn, inCart) {
  btn.setAttribute('aria-pressed', String(inCart));
  btn.textContent = inCart ? '✓ In cart' : '+ Add to cart';
}

/* ---------- Suggestions ---------- */
const input = $('q');
const sugg = $('sugg');
let suggItems = [];
let active = -1;
let suggAbort;

function paintSuggestions(list) {
  suggItems = list;
  active = -1;
  sugg.replaceChildren();
  const q = input.value.trim().toLowerCase();
  list.forEach((s, i) => {
    const isHist = state.history.includes(s);
    const li = h('li', { role: 'option', id: `s${i}`, class: isHist ? 'hist' : '' });
    if (q && s.startsWith(q)) li.append(h('b', { text: q }), s.slice(q.length));
    else li.append(s);
    if (isHist) {
      li.append(h('button', {
        type: 'button', class: 'x', title: 'Remove from history', 'aria-label': `Remove ${s} from history`,
        onmousedown: (e) => { e.preventDefault(); e.stopPropagation(); removeHistory(s); onType(); },
        text: '×',
      }));
    }
    li.addEventListener('mousedown', (e) => { e.preventDefault(); input.value = s; startSearch(s); });
    sugg.append(li);
  });
  sugg.hidden = !list.length;
  input.setAttribute('aria-expanded', String(!sugg.hidden));
}

function setActive(i) {
  const items = [...sugg.children];
  items.forEach((li, idx) => li.setAttribute('aria-selected', String(idx === i)));
  active = i;
  if (items[i]) {
    items[i].scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', items[i].id);
  }
}

let suggTimer;
function onType() {
  const v = input.value;
  $('clear').hidden = !v;
  const local = suggest(v, state.history);
  paintSuggestions(local);
  clearTimeout(suggTimer);
  suggAbort?.abort();
  if (v.trim().length < 2) return;
  suggTimer = setTimeout(async () => {
    suggAbort = new AbortController();
    const timer = setTimeout(() => suggAbort.abort(), 2000);
    try {
      const remote = await remoteSuggest(v, suggAbort.signal);
      if (input.value !== v || document.activeElement !== input) return;
      paintSuggestions([...new Set([...local, ...remote])].slice(0, 8));
    } catch { /* offline or blocked: local suggestions remain */ }
    clearTimeout(timer);
  }, 150);
}

input.addEventListener('input', onType);
input.addEventListener('focus', onType);
input.addEventListener('blur', () => { sugg.hidden = true; input.setAttribute('aria-expanded', 'false'); });
input.addEventListener('keydown', (e) => {
  if (sugg.hidden) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); setActive((active + 1) % suggItems.length); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((active - 1 + suggItems.length) % suggItems.length); }
  else if (e.key === 'Escape') { sugg.hidden = true; }
  else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); input.value = suggItems[active]; startSearch(input.value); }
});
$('clear').addEventListener('click', () => { input.value = ''; $('clear').hidden = true; input.focus(); });
$('searchForm').addEventListener('submit', (e) => { e.preventDefault(); startSearch(input.value); });
$('openTab').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('popup.html?tab=1') }));
$('cartBtn').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('summary.html') }));
chrome.storage.onChanged.addListener((changes) => {
  if (changes.cart) { state.cart = changes.cart.newValue || []; updateCartBadge(); if (state.searched) render(); }
});

/* ---------- Search ---------- */
async function startSearch(raw, { keepOriginal = false } = {}) {
  const trimmed = raw.trim();
  if (!trimmed) return;
  const fix = keepOriginal ? { text: trimmed.toLowerCase(), corrected: false } : autocorrect(trimmed);
  const q = fix.text;
  input.value = q;
  sugg.hidden = true;
  input.blur();

  const id = ++state.searchId;
  Object.assign(state, { query: q, searched: true, items: [], status: { amazon: { s: 'load' }, flipkart: { s: 'load' } } });
  state.history = [q, ...state.history.filter((x) => x !== q)].slice(0, 10);
  store.set({ history: state.history });

  const notice = $('notice');
  notice.replaceChildren();
  notice.hidden = !fix.corrected;
  if (fix.corrected) {
    notice.append(`Showing results for "${q}" instead of "${trimmed}". `,
      h('button', { type: 'button', onclick: () => startSearch(trimmed, { keepOriginal: true }), text: `Search "${trimmed}" instead` }));
  }
  render();

  await Promise.all(Object.keys(STORES).map(async (key) => {
    try {
      const found = (await searchStore(key, q)).filter((it) => isTrustedUrl(it.link));
      found.forEach((it, i) => { it.rank = i; });
      if (id !== state.searchId) return;
      state.items.push(...found);
      state.status[key] = { s: 'ok', n: found.length, min: Math.min(...found.map((it) => it.price)) };
    } catch (err) {
      if (id !== state.searchId) return;
      state.status[key] = { s: 'err', msg: err.message };
    }
    render();
  }));
}

/* ---------- Rendering ---------- */
function renderStores() {
  const nav = $('stores');
  nav.replaceChildren(
    ...[{ id: 'all', name: 'Both stores', color: '#ffe500' }, ...Object.values(STORES)].map((s) =>
      h('button', {
        type: 'button', class: `store ${s.id}`, style: `--c:${s.color}`, 'aria-pressed': String(state.prefs.store === s.id),
        onclick: () => { state.prefs.store = s.id; savePrefs(); renderStores(); render(); },
      }, h('i'), s.name)
    )
  );
}

function card(it, hl) {
  const s = STORES[it.store];
  const ratingClass = it.rating >= 4 ? '' : it.rating >= 3 ? 'mid' : 'low';
  const img = it.image
    ? h('img', { src: it.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.replaceWith(h('span', { class: 'noimg', text: '🛍' })) })
    : h('span', { class: 'noimg', text: '🛍' });
  const cartBtn = h('button', { type: 'button', class: 'cart-add', onclick: (e) => toggleCart(it, e.currentTarget) });
  paintCartBtn(cartBtn, state.cart.some((c) => c.link === it.link));
  return h('article', { class: 'card', style: `--c:${s.color}` },
    h('a', { class: 'thumb', href: it.link, target: '_blank', rel: 'noopener noreferrer', 'aria-label': it.title }, img),
    h('span', { class: `store-tag ${s.id}`, text: s.name }),
    hl.lowest === it ? h('span', { class: 'ribbon', text: 'Lowest price' })
      : hl.top === it ? h('span', { class: 'ribbon top', text: 'Top pick' }) : null,
    h('div', { class: 'body' },
      h('a', { class: 'title', href: it.link, target: '_blank', rel: 'noopener noreferrer', title: it.title, text: it.title }),
      h('div', { class: 'meta' },
        it.rating ? h('span', { class: `rating ${ratingClass}`, text: `${it.rating.toFixed(1)} ★` }) : h('span', { text: 'No rating' }),
        it.reviews ? h('span', { text: `(${it.reviews.toLocaleString('en-IN')})` }) : null,
        it.badge ? h('span', { class: 'tag', text: it.badge }) : null,
        it.brand ? h('span', { class: 'tag brand', text: 'Branded' }) : null,
        it.budget ? h('span', { class: 'tag budget', text: 'Budget' }) : null,
        it.suspicious ? h('span', { class: 'tag warn', title: 'Priced far below similar products. Verify the seller.', text: 'Verify seller' }) : null),
      h('div', { class: 'price' },
        h('b', { text: inr(it.price) }),
        it.mrp ? h('s', { text: inr(it.mrp) }) : null,
        it.discount ? h('span', { text: `${it.discount}% off` }) : null),
      h('div', { class: 'actions' },
        h('a', { class: `buy ${it.store}`, href: it.link, target: '_blank', rel: 'noopener noreferrer', text: `View on ${s.name}` }),
        h('button', {
          class: 'copy', type: 'button', title: 'Copy link', 'aria-label': 'Copy link',
          onclick: async (e) => { await navigator.clipboard.writeText(it.link); e.target.textContent = '✓'; setTimeout(() => { e.target.textContent = '🔗'; }, 1200); },
          text: '🔗',
        })),
      cartBtn));
}

function homeView() {
  return h('div', { class: 'home' },
    h('h2', { text: 'Find the best price, fast' }),
    h('p', { text: 'Type a product, pick a suggestion and compare Amazon and Flipkart side by side.' }),
    h('div', { class: 'chips' }, POPULAR.map((p) => h('button', { type: 'button', class: 'chip', onclick: () => startSearch(p), text: p }))),
    state.history.length ? [
      h('h3', {}, 'Recent searches ', h('button', { type: 'button', class: 'linkbtn', onclick: () => { state.history = []; store.set({ history: [] }); render(); }, text: 'Clear all' })),
      h('div', { class: 'chips' }, state.history.map((p) => h('span', { class: 'chip hist-chip' },
        h('button', { type: 'button', class: 'chip-main', onclick: () => startSearch(p), text: p }),
        h('button', { type: 'button', class: 'x', title: 'Remove from history', 'aria-label': `Remove ${p} from history`, onclick: () => { removeHistory(p); render(); }, text: '×' }))))] : null);
}

function render() {
  const grid = $('grid');
  const status = $('status');
  const p = state.prefs;
  grid.replaceChildren();
  status.replaceChildren();

  if (!state.searched) { grid.append(homeView()); return; }

  const live = Object.keys(STORES);
  const loading = live.some((k) => state.status[k]?.s === 'load');

  status.append(h('span', {}, 'Results for ', h('strong', { text: `"${state.query}"` })));
  for (const k of live) {
    const st = state.status[k];
    const label = STORES[k].name;
    if (!st || st.s === 'load') status.append(h('span', { class: 'pill load', text: `${label}: searching…` }));
    else if (st.s === 'ok') status.append(h('span', { class: 'pill ok', text: `${label}: ${st.n} found, from ${inr(st.min)}` }));
    else {
      status.append(h('span', { class: 'pill err', title: st.msg, text: `${label}: ${st.msg.slice(0, 70)}` }),
        h('a', { class: 'pill', href: STORES[k].url(state.query), target: '_blank', rel: 'noopener noreferrer', text: `Open ${label} ↗` }));
    }
  }

  enrich(state.items);
  const list = filterAndSort(state.items, p);
  const hl = highlights(list);
  grid.append(...list.map((it) => card(it, hl)));

  if (loading && !list.length) grid.append(...Array.from({ length: 6 }, () => h('div', { class: 'skel' })));
  else if (!list.length) {
    grid.append(h('div', { class: 'empty' },
      h('p', { text: state.items.length ? 'No products match these filters.' : 'No products found. Try a different search.' }),
      state.items.length ? h('button', { type: 'button', onclick: resetFilters, text: 'Reset filters' }) : null));
  }
}

/* ---------- Filters ---------- */
function syncFilterUi() {
  const p = state.prefs;
  $('sort').value = p.sort;
  $('maxPrice').value = p.maxPrice || '';
  document.querySelectorAll('[data-toggle]').forEach((b) => b.setAttribute('aria-pressed', String(!!p[b.dataset.toggle])));
}

function resetFilters() {
  Object.assign(state.prefs, { store: 'all', branded: false, budget: false, quality: false, maxPrice: 0 });
  savePrefs(); syncFilterUi(); renderStores(); render();
}

$('sort').replaceChildren(...SORTS.map(([v, l]) => h('option', { value: v, text: l })));
$('sort').addEventListener('change', (e) => { state.prefs.sort = e.target.value; savePrefs(); render(); });
$('maxPrice').addEventListener('input', (e) => { state.prefs.maxPrice = Math.max(0, Number(e.target.value) || 0); savePrefs(); render(); });
document.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.toggle;
  state.prefs[k] = !state.prefs[k];
  savePrefs(); syncFilterUi(); render();
}));

/* ---------- Init ---------- */
(async () => {
  const saved = await store.get(['prefs', 'history']);
  state.cart = await loadCart();
  updateCartBadge();
  Object.assign(state.prefs, saved.prefs);
  if (!['all', ...Object.keys(STORES)].includes(state.prefs.store)) state.prefs.store = 'all';
  if (!['all', ...Object.keys(STORES)].includes(state.prefs.store)) state.prefs.store = 'all';
  state.history = saved.history || [];
  syncFilterUi();
  renderStores();
  render();
  input.focus();
})();
