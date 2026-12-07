import { STORES, fetchPage, isTrustedUrl, searchStore } from './providers.js';
import { SORTS, enrich, filterAndSort, highlights, onlyRelevant } from './rank.js';
import { pairUp } from './match.js';
import { POPULAR, autocorrect, remoteSuggest, suggest } from './suggest.js';
import { cartCount, cartFields, h, inr, loadCart, saveCart } from './util.js';

const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;
const KEYS = Object.keys(STORES);
const FIRST_PAGE = 50;
const MORE_STEP = 30;

if (new URLSearchParams(location.search).has('tab')) document.documentElement.classList.add('tab');

const state = {
  query: '',
  searched: false,
  items: [],
  status: {},
  pages: {},
  done: {},
  limit: FIRST_PAGE,
  loadingMore: false,
  history: [],
  cart: [],
  prefs: { store: 'all', sort: 'deals', view: 'grid', branded: false, budget: false, quality: false, maxPrice: 0 },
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

const inCart = (it) => state.cart.some((c) => c.link === it.link);

function toggleCart(it, btn) {
  const i = state.cart.findIndex((c) => c.link === it.link);
  if (i >= 0) state.cart.splice(i, 1);
  else state.cart.push(cartFields(it));
  saveCart(state.cart);
  updateCartBadge();
  paintCartBtn(btn, i < 0);
}

function paintCartBtn(btn, added) {
  btn.setAttribute('aria-pressed', String(added));
  btn.textContent = added ? '✓ In cart' : '+ Cart';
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
// Adds unseen products; returns how many were new.
function addItems(key, found, page) {
  const seen = new Set(state.items.map((it) => it.link));
  const fresh = found.filter((it) => isTrustedUrl(it.link) && !seen.has(it.link) && seen.add(it.link));
  fresh.forEach((it, i) => { it.rank = (page - 1) * 100 + i; });
  state.items.push(...fresh);
  const mine = state.items.filter((it) => it.store === key);
  state.status[key] = { s: 'ok', n: mine.length, min: mine.length ? Math.min(...mine.map((it) => it.price)) : 0 };
  return fresh.length;
}

async function loadStore(key, q, id) {
  try {
    const first = await searchStore(key, q, 1);
    if (id !== state.searchId) return;
    addItems(key, first.items, 1);
    state.pages[key] = 1;
    render();
    // Extra pages load in parallel over fetch, or one after another through the hidden tab.
    if (first.via === 'fetch') {
      const rest = await Promise.allSettled([2, 3].map((p) => fetchPage(key, q, p)));
      if (id !== state.searchId) return;
      rest.forEach((r, i) => {
        if (r.status === 'fulfilled') { addItems(key, r.value, i + 2); state.pages[key] = i + 2; }
      });
    } else {
      for (const p of [2, 3]) {
        try {
          const r = await searchStore(key, q, p);
          if (id !== state.searchId) return;
          addItems(key, r.items, p);
          state.pages[key] = p;
          render();
        } catch { break; }
      }
    }
  } catch (err) {
    if (id !== state.searchId) return;
    state.status[key] = { s: 'err', msg: err.message };
  }
  render();
}

async function startSearch(raw, { keepOriginal = false } = {}) {
  const trimmed = raw.trim();
  if (!trimmed) return;
  const fix = keepOriginal ? { text: trimmed.toLowerCase(), corrected: false } : autocorrect(trimmed);
  const q = fix.text;
  input.value = q;
  sugg.hidden = true;
  input.blur();

  const id = ++state.searchId;
  Object.assign(state, {
    query: q, searched: true, items: [], pages: {}, done: {}, limit: FIRST_PAGE, loadingMore: false,
    status: Object.fromEntries(KEYS.map((k) => [k, { s: 'load' }])),
  });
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
  await Promise.all(KEYS.map((key) => loadStore(key, q, id)));
}

// Products after relevance cleanup, filters and sorting, as the current view would list them.
function currentList() {
  const pool = onlyRelevant(state.items, state.query);
  enrich(pool);
  return filterAndSort(pool, state.prefs.view === 'compare' ? { ...state.prefs, store: 'all' } : state.prefs);
}

async function fetchNext(key) {
  const page = (state.pages[key] || 1) + 1;
  try {
    const { items } = await searchStore(key, state.query, page);
    state.pages[key] = page;
    if (!addItems(key, items, page)) state.done[key] = true;
  } catch {
    state.done[key] = true;
  }
}

async function loadMore() {
  const id = state.searchId;
  state.limit += MORE_STEP;
  state.loadingMore = true;
  render();
  const compare = state.prefs.view === 'compare';
  // Fetch further pages only when the products already loaded can't fill the next batch.
  for (let i = 0; i < 3 && (currentList().length < state.limit || (compare && i === 0)); i++) {
    const keys = KEYS.filter((k) => state.status[k]?.s === 'ok' && !state.done[k]);
    if (!keys.length) break;
    await Promise.all(keys.map(fetchNext));
    if (id !== state.searchId) return;
    render();
  }
  state.loadingMore = false;
  render();
}

/* ---------- Rendering ---------- */
function renderStores() {
  $('stores').replaceChildren(
    ...[{ id: 'all', name: 'Both stores', color: '#ffe500' }, ...Object.values(STORES)].map((s) =>
      h('button', {
        type: 'button', class: `store ${s.id}`, style: `--c:${s.color}`, 'aria-pressed': String(state.prefs.store === s.id),
        onclick: () => { state.prefs.store = s.id; savePrefs(); renderStores(); render(); },
      }, h('i'), s.name)
    )
  );
}

function card(it, { ribbon, win } = {}) {
  const s = STORES[it.store];
  const ratingClass = it.rating >= 4 ? '' : it.rating >= 3 ? 'mid' : 'low';
  const noImg = () => h('span', { class: 'noimg', text: '🛍' });
  const img = it.image
    ? h('img', { src: it.image, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', onerror: (e) => e.target.replaceWith(noImg()) })
    : noImg();
  const cartBtn = h('button', { type: 'button', class: 'cart-add', onclick: (e) => toggleCart(it, e.currentTarget) });
  paintCartBtn(cartBtn, inCart(it));
  const copyBtn = h('button', {
    class: 'copy', type: 'button', title: 'Copy product link',
    onclick: async (e) => {
      const b = e.currentTarget;
      await navigator.clipboard.writeText(it.link);
      b.textContent = '✓ Copied';
      setTimeout(() => { b.textContent = 'Copy link'; }, 1200);
    },
    text: 'Copy link',
  });
  const label = win ? 'Cheaper' : ribbon;
  return h('article', { class: `card${win ? ' win' : ''}`, style: `--c:${s.color}` },
    h('a', { class: 'thumb', href: it.link, target: '_blank', rel: 'noopener noreferrer', 'aria-label': it.title }, img,
      h('span', { class: `store-tag ${s.id}`, text: s.name }),
      label ? h('span', { class: `ribbon${label === 'Top pick' ? ' top' : ''}`, text: label }) : null),
    h('div', { class: 'body' },
      h('a', { class: 'title', href: it.link, target: '_blank', rel: 'noopener noreferrer', title: it.title, text: it.title }),
      h('div', { class: 'meta' },
        it.rating ? h('span', { class: `rating ${ratingClass}`, text: `${it.rating.toFixed(1)} ★` }) : h('span', { class: 'norate', text: 'No rating' }),
        it.reviews ? h('span', { class: 'reviews', text: `(${it.reviews.toLocaleString('en-IN')})` }) : null,
        it.brand ? h('span', { class: 'tag brand', text: 'Branded' }) : null,
        it.budget ? h('span', { class: 'tag budget', text: 'Budget' }) : null,
        it.suspicious ? h('span', { class: 'tag warn', title: 'Priced far below similar products. Verify the seller.', text: 'Verify' }) : null),
      h('div', { class: 'price' },
        h('b', { text: inr(it.price) }),
        it.mrp ? h('s', { text: inr(it.mrp) }) : null,
        it.discount ? h('span', { text: `${it.discount}% off` }) : null),
      h('div', { class: 'actions' },
        h('a', { class: `buy ${it.store}`, href: it.link, target: '_blank', rel: 'noopener noreferrer', text: `View on ${s.name}` }),
        cartBtn, copyBtn)));
}

function pairView(pair) {
  const { a, f } = pair;
  const diff = a.price - f.price;
  const same = Math.abs(diff) < 1;
  const cheap = diff > 0 ? f : a;
  const cheapName = STORES[cheap.store].name;
  const pct = Math.round((Math.abs(diff) / Math.max(a.price, f.price)) * 100);
  const verdict = same ? 'Same price on both stores'
    : `Save ${inr(Math.abs(diff))} (${pct}%) on ${cheapName}`;
  return h('section', { class: 'pair' },
    h('header', { class: `verdict${same ? ' even' : ''}` },
      h('span', { class: 'vs', text: 'VS' }),
      h('strong', { text: verdict }),
      same ? null : h('button', {
        type: 'button', class: 'linkbtn',
        onclick: () => { if (!inCart(cheap)) { state.cart.push(cartFields(cheap)); saveCart(state.cart); updateCartBadge(); render(); } },
        text: inCart(cheap) ? `${cheapName} deal in cart ✓` : `Add ${cheapName} deal to cart`,
      })),
    h('div', { class: 'pair-cols' }, card(a, { win: !same && cheap === a }), card(f, { win: !same && cheap === f })));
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
  const more = $('loadMore');
  const p = state.prefs;
  grid.replaceChildren();
  status.replaceChildren();
  more.hidden = true;
  grid.className = p.view === 'compare' ? 'pairs' : 'grid';

  if (!state.searched) { grid.className = 'grid'; grid.append(homeView()); return; }

  const loading = KEYS.some((k) => state.status[k]?.s === 'load');

  status.append(h('span', {}, h('strong', { text: `${state.items.length} found` }), ' for ', h('strong', { text: `"${state.query}"` })));
  for (const k of KEYS) {
    const st = state.status[k];
    const label = STORES[k].name;
    if (!st || st.s === 'load') status.append(h('span', { class: 'pill load', text: `${label}: searching…` }));
    else if (st.s === 'ok') status.append(h('span', { class: 'pill ok', text: `${label}: ${st.n}${st.n ? `, from ${inr(st.min)}` : ''}` }));
    else {
      status.append(h('span', { class: 'pill err', title: st.msg, text: `${label}: ${st.msg.slice(0, 60)}` }),
        h('a', { class: 'pill', href: STORES[k].url(state.query), target: '_blank', rel: 'noopener noreferrer', text: `Open ${label} ↗` }));
    }
  }

  const pool = onlyRelevant(state.items, state.query);
  enrich(pool);
  let shown;
  let hasHidden = false;
  if (p.view === 'compare') {
    const list = filterAndSort(pool, { ...p, store: 'all' });
    const pairs = pairUp(list);
    shown = pairs.length;
    status.append(h('span', { class: 'pill ok', text: `${pairs.length} same product${pairs.length === 1 ? '' : 's'} on both stores` }));
    grid.append(...pairs.map(pairView));
    if (!pairs.length && !loading) {
      grid.append(h('div', { class: 'empty' },
        h('p', { text: 'No identical products found on both stores for these filters.' }),
        h('button', { type: 'button', onclick: () => setView('grid'), text: 'Show all products in grid' })));
    }
  } else {
    const list = filterAndSort(pool, p);
    const hl = highlights(list);
    const visible = list.slice(0, state.limit);
    hasHidden = list.length > visible.length;
    shown = visible.length;
    status.append(h('span', { class: 'pill', text: `Showing ${visible.length} of ${list.length}` }));
    grid.append(...visible.map((it) => card(it, { ribbon: hl.lowest === it ? 'Lowest price' : hl.top === it ? 'Top pick' : '' })));
    if (!list.length && !loading) {
      grid.append(h('div', { class: 'empty' },
        h('p', { text: pool.length ? 'No products match these filters.' : 'No products found. Try a different search.' }),
        pool.length ? h('button', { type: 'button', onclick: resetFilters, text: 'Reset filters' }) : null));
    }
  }

  if (loading && !shown) grid.append(...Array.from({ length: 8 }, () => h('div', { class: 'skel' })));

  const canFetch = KEYS.some((k) => state.status[k]?.s === 'ok' && !state.done[k]);
  if (!loading && state.items.length && (hasHidden || canFetch)) {
    more.hidden = false;
    more.replaceChildren(h('button', {
      type: 'button', class: 'buy other', disabled: state.loadingMore, onclick: loadMore,
      text: state.loadingMore ? 'Loading more…' : `Load ${MORE_STEP} more products`,
    }));
  }
}

/* ---------- Filters ---------- */
function syncFilterUi() {
  const p = state.prefs;
  $('sort').value = p.sort;
  $('maxPrice').value = p.maxPrice || '';
  document.querySelectorAll('[data-toggle]').forEach((b) => b.setAttribute('aria-pressed', String(!!p[b.dataset.toggle])));
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(p.view === b.dataset.view)));
}

function setView(view) {
  state.prefs.view = view;
  savePrefs(); syncFilterUi(); render();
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
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

/* ---------- Init ---------- */
(async () => {
  const saved = await store.get(['prefs', 'history']);
  state.cart = await loadCart();
  updateCartBadge();
  Object.assign(state.prefs, saved.prefs);
  if (!['all', ...KEYS].includes(state.prefs.store)) state.prefs.store = 'all';
  if (!['grid', 'compare'].includes(state.prefs.view)) state.prefs.view = 'grid';
  state.history = saved.history || [];
  syncFilterUi();
  renderStores();
  render();
  input.focus();
})();
