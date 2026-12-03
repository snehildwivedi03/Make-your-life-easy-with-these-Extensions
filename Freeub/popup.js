import { regionOf } from './sources.js';

const $ = s => document.querySelector(s);

const TABS = [
  ['all', 'All'], ['games', 'Games'], ['freebies', 'Free'], ['coupons', 'Coupons'],
  ['cheap', 'Cheap'], ['books', 'Books'], ['swap', 'Swap']
];
const DEFAULTS = { notify: false, interval: 30, hideUnverified: false, cheapMax: 10, region: 'all' };
const STALE_MS = 10 * 60 * 1000;

const state = {
  items: [], saved: [], settings: { ...DEFAULTS }, snapshot: null,
  fetchedAt: 0, failed: [], fetchError: false, tab: 'all', q: '', sort: 'new', loading: true
};

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.filter(Boolean));
  return n;
}

const safeUrl = u => (/^https?:\/\//i.test(u) ? u : '#');
const money = n => '$' + (Number.isInteger(n) ? n : n.toFixed(2));

function ago(ms) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return m + 'm ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + 'h ago';
  return Math.round(h / 24) + 'd ago';
}

function left(ms) {
  const diff = ms - Date.now();
  if (diff <= 0) return { text: 'Ended', soon: true };
  const h = Math.floor(diff / 3600000);
  if (h < 1) return { text: 'Ends in ' + Math.max(1, Math.round(diff / 60000)) + 'm', soon: true };
  if (h < 24) return { text: 'Ends in ' + h + 'h', soon: true };
  return { text: 'Ends in ' + Math.floor(h / 24) + 'd', soon: false };
}

async function load() {
  const d = await chrome.storage.local.get(['items', 'saved', 'seen', 'settings', 'fetchedAt', 'failed', 'fetchError']);
  state.items = d.items || [];
  state.saved = d.saved || [];
  state.settings = { ...DEFAULTS, ...d.settings };
  state.fetchedAt = d.fetchedAt || 0;
  state.failed = d.failed || [];
  state.fetchError = !!d.fetchError;
  if (!state.snapshot) state.snapshot = new Set(d.seen || state.items.map(i => i.id));
}

function baseItems() {
  const now = Date.now();
  const { cheapMax, hideUnverified, region } = state.settings;
  return state.items.filter(i =>
    (!i.endsAt || i.endsAt > now) &&
    (i.category !== 'deals' || (i.price != null && i.price <= cheapMax)) &&
    (!hideUnverified || i.trust === 'verified') &&
    inRegion(i, region));
}

function inRegion(item, region) {
  if (region === 'all') return true;
  const r = regionOf(item);
  return region === 'in' ? r !== 'other' : r === 'in';
}

function visibleItems() {
  const q = state.q.trim().toLowerCase();
  let list = state.tab === 'saved' ? state.saved : baseItems();
  if (state.tab === 'cheap') list = list.filter(i => i.category === 'deals');
  else if (!['all', 'saved'].includes(state.tab)) list = list.filter(i => i.category === state.tab);
  if (q) list = list.filter(i => (i.title + ' ' + i.source + ' ' + (i.note || '') + ' ' + (i.code || '')).toLowerCase().includes(q));
  if (state.sort === 'ending') {
    list = [...list].sort((a, b) => (a.endsAt || Infinity) - (b.endsAt || Infinity) || b.published - a.published);
  } else if (state.sort === 'price') {
    list = [...list].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity) || b.published - a.published);
  }
  return list;
}

function renderTabs() {
  const base = baseItems();
  const count = key => key === 'all' ? base.length
    : key === 'cheap' ? base.filter(i => i.category === 'deals').length
    : base.filter(i => i.category === key).length;
  $('#tabs').replaceChildren(...TABS.map(([key, label]) => {
    const b = el('button', { class: 'tab' + (state.tab === key ? ' on' : ''), type: 'button' }, label, el('i', { text: String(count(key)) }));
    b.onclick = () => { state.tab = key; render(); };
    return b;
  }));
  $('#saved-n').textContent = String(state.saved.length);
  $('#saved').classList.toggle('on', state.tab === 'saved');
}

function copyCode(btn, code) {
  navigator.clipboard.writeText(code).then(() => {
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = code; }, 1200);
  }).catch(() => {});
}

function card(item) {
  const isSaved = state.saved.some(s => s.id === item.id);
  const isNew = state.snapshot && !state.snapshot.has(item.id);
  const letter = () => el('div', { class: 'thumb', text: item.title.replace(/^[^A-Za-z0-9]+/, '').charAt(0).toUpperCase() || '?' });

  let thumb = letter();
  if (item.image) {
    thumb = el('img', { class: 'thumb', src: item.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
    thumb.onerror = () => thumb.replaceWith(letter());
  }
  const href = safeUrl(item.url);

  const meta = el('div', { class: 'meta' });
  if (isNew) meta.append(el('span', { class: 'pill newtag', text: 'NEW' }));
  if (item.category === 'swap') meta.append(el('span', { class: 'pill swap', text: 'SWAP' }));
  else if (item.category === 'deals') meta.append(el('span', { class: 'pill price', text: item.price === 0 ? 'FREE' : money(item.price) }));
  else if (item.category === 'coupons') meta.append(el('span', { class: 'pill coupon', text: 'COUPON' }));
  else {
    meta.append(el('span', { class: 'pill free', text: 'FREE' }));
    if (item.worth) meta.append(el('span', { class: 'worth', text: item.worth }));
  }
  if (item.code) {
    const b = el('button', { class: 'pill code', type: 'button', title: 'Click to copy the code', text: item.code });
    b.onclick = () => copyCode(b, item.code);
    meta.append(b);
  }
  if (item.endsAt) {
    const e = left(item.endsAt);
    meta.append(el('span', { class: 'pill ends' + (e.soon ? ' soon' : ''), text: e.text }));
  }
  const trust = {
    verified: ['ok', 'Trusted site', 'Link goes to a well-known, reputable site'],
    unknown: ['unknown', 'Unverified', 'Unknown site - check it carefully before signing in'],
    risky: ['risky', 'Risky link', 'Shortened, insecure or IP-based link - avoid unless you are sure']
  }[item.trust] || ['unknown', 'Unverified', ''];
  meta.append(el('span', { class: 'pill ' + trust[0], text: trust[1], title: trust[2] }));
  if (regionOf(item) === 'in') meta.append(el('span', { class: 'pill india', text: 'India', title: 'Available in India' }));
  meta.append(el('span', { text: item.source + ' · ' + ago(item.published) }));
  if (item.discussion) {
    meta.append(el('a', { class: 'thread', href: safeUrl(item.discussion), target: '_blank', rel: 'noopener noreferrer', text: 'details' }));
  }

  const star = el('button', { class: 'star' + (isSaved ? ' on' : ''), type: 'button', title: isSaved ? 'Remove from saved' : 'Save', 'aria-label': 'Save' });
  star.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/></svg>';
  star.onclick = () => toggleSave(item);

  return el('article', { class: 'card' + (isNew ? ' new' : '') },
    el('a', { class: 'thumb-link', href, target: '_blank', rel: 'noopener noreferrer', tabindex: '-1' }, thumb),
    el('div', { class: 'body' },
      el('a', { class: 'title', href, target: '_blank', rel: 'noopener noreferrer', title: item.title, text: item.title }),
      meta,
      item.note && item.category !== 'swap' ? el('div', { class: 'note', text: item.note }) : null
    ),
    star
  );
}

function renderList() {
  const list = $('#list');
  const items = visibleItems();
  if (state.loading && !state.items.length) return list.replaceChildren(el('div', { class: 'loader' }));
  if (!items.length) {
    const msg = state.tab === 'saved'
      ? ['Nothing saved yet', 'Tap the star on an item to keep it here.']
      : state.q ? ['No matches', 'Try a different search.']
      : state.fetchError ? ['Could not load items', 'Check your connection and press refresh.']
      : ['Nothing here right now', 'New finds show up often, check back soon.'];
    return list.replaceChildren(el('div', { class: 'empty' }, el('b', { text: msg[0] }), msg[1]));
  }
  list.replaceChildren(...items.map(card));
}

function renderFooter() {
  const banner = $('#banner');
  if (state.fetchError) {
    banner.textContent = 'Could not reach any source. Showing the last saved results.';
    banner.title = '';
    banner.hidden = false;
  } else if (state.failed.length) {
    banner.textContent = state.failed.length + (state.failed.length === 1 ? ' source is' : ' sources are') + ' temporarily unavailable';
    banner.title = state.failed.join(', ');
    banner.hidden = false;
  } else banner.hidden = true;
  $('#status').textContent = state.fetchedAt ? 'Updated ' + ago(state.fetchedAt) : 'Not updated yet';
}

function render() {
  renderTabs();
  renderList();
  renderFooter();
  $('#s-notify').checked = state.settings.notify;
  $('#s-hide').checked = state.settings.hideUnverified;
  $('#s-interval').value = String(state.settings.interval);
  $('#s-cheap').value = String(state.settings.cheapMax);
  $('#region').value = state.settings.region;
}

async function toggleSave(item) {
  const i = state.saved.findIndex(s => s.id === item.id);
  if (i >= 0) state.saved.splice(i, 1);
  else state.saved.unshift(item);
  await chrome.storage.local.set({ saved: state.saved });
  render();
}

async function refresh() {
  const btn = $('#refresh');
  if (btn.classList.contains('spin')) return;
  btn.classList.add('spin');
  state.loading = true;
  try { await chrome.runtime.sendMessage({ type: 'refresh' }); } catch { /* background asleep */ }
  state.loading = false;
  btn.classList.remove('spin');
  await load();
  render();
  chrome.runtime.sendMessage({ type: 'markSeen' });
}

async function saveSettings() {
  state.settings = {
    notify: $('#s-notify').checked,
    hideUnverified: $('#s-hide').checked,
    interval: Number($('#s-interval').value),
    cheapMax: Number($('#s-cheap').value),
    region: $('#region').value
  };
  await chrome.storage.local.set({ settings: state.settings });
  chrome.runtime.sendMessage({ type: 'settings' });
  render();
}

if (new URLSearchParams(location.search).has('full')) document.documentElement.classList.add('full');

$('#refresh').onclick = refresh;
$('#gear').onclick = () => { $('#settings').hidden = !$('#settings').hidden; };
$('#expand').onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL('popup.html?full=1') }); window.close(); };
$('#saved').onclick = () => { state.tab = state.tab === 'saved' ? 'all' : 'saved'; render(); };
$('#q').oninput = e => { state.q = e.target.value; renderList(); };
$('#sort').onchange = e => { state.sort = e.target.value; renderList(); };
['#s-notify', '#s-hide', '#s-interval', '#s-cheap', '#region'].forEach(s => $(s).addEventListener('change', saveSettings));

(async function init() {
  await load();
  state.loading = !state.items.length;
  render();
  if (state.items.length) chrome.runtime.sendMessage({ type: 'markSeen' });
  if (!state.items.length || Date.now() - state.fetchedAt > STALE_MS) refresh();
})();
