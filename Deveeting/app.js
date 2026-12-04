import { ALL_INDIA, QUICK, SOURCE_NAMES, combineLocs, geocode, loadEvents, enrichPerks, isFreebie } from './sources.js';

const $ = s => document.querySelector(s);
const TTL = 15 * 60 * 1000;
const store = {
  get: k => chrome.storage.local.get(k).then(r => r[k]),
  set: (k, v) => chrome.storage.local.set({ [k]: v })
};

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

const DAY = 86400000;
const MAX_LOCS = 4;
const DEFAULT_LOCS = QUICK.filter(l => ['q:delhi', 'q:bengaluru'].includes(l.key));
const state = { locs: DEFAULT_LOCS, mode: 'any', kind: 'tech', date: 'any', sort: 'soon' };
const curLoc = () => combineLocs(state.locs);
const locLabel = () => state.locs.map(l => l.label).join(', ');
let items = [];
let status = {};
let updated = 0;
let loading = false;
let token = 0;

const fmtTime = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fmtDate = t => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
const startOfDay = t => new Date(new Date(t).setHours(0, 0, 0, 0)).getTime();

function dayLabel(t) {
  const diff = Math.round((startOfDay(t) - startOfDay(Date.now())) / 86400000);
  const base = new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  return diff === 0 ? `Today · ${base}` : diff === 1 ? `Tomorrow · ${base}` : base;
}

// ---------- filtering ----------
const byMode = e => (state.mode === 'online' ? e.online : state.mode === 'offline' ? !e.online : true);
const KINDS = {
  all: () => true,
  tech: e => e.topic === 'tech',
  hack: e => e.kind !== 'meetup',
  free: isFreebie,
  other: e => e.topic === 'other'
};

const refDate = (e, now) => (e.start <= now ? e.end : e.start);

function inWindow(e, now) {
  if (state.date === 'any') return true;
  const limit = state.date === 'today' ? startOfDay(now) + DAY - 1 : now + (state.date === 'week' ? 7 : 30) * DAY;
  return refDate(e, now) <= limit;
}

function visible() {
  const now = Date.now();
  const live = items.filter(e => (e.end ?? e.start) >= now && byMode(e) && inWindow(e, now));
  const counts = Object.fromEntries(Object.entries(KINDS).map(([k, f]) => [k, live.filter(f).length]));
  return { list: live.filter(KINDS[state.kind]), counts };
}

// Returns [{ e, label, live }] in display order for the chosen sort.
function ordered(list, now) {
  const running = e => e.start <= now;
  const long = e => running(e) && e.end - e.start > 2 * DAY;
  const due = e => (e.deadline && e.deadline > now ? e.deadline : e.end);
  if (state.sort === 'deadline') {
    return [...list].sort((a, b) => due(a) - due(b)).map(e => ({ e, label: `Due · ${dayLabel(due(e))}`, live: false }));
  }
  if (state.sort === 'new') {
    return [...list].sort((a, b) => b.start - a.start).map(e => ({ e, label: dayLabel(e.start), live: false }));
  }
  const current = list.filter(e => running(e) && !long(e)).sort((a, b) => a.end - b.end);
  const next = list.filter(e => !running(e)).sort((a, b) => a.start - b.start);
  const open = list.filter(long).sort((a, b) => a.end - b.end);
  return [
    ...current.map(e => ({ e, label: 'Happening now', live: true })),
    ...next.map(e => ({ e, label: dayLabel(e.start), live: false })),
    ...open.map(e => ({ e, label: 'Open now · hackathons & contests', live: true }))
  ];
}

// ---------- rendering ----------
function card(e, ongoing) {
  const a = el('a', `card${e.online ? ' online' : ''}`);
  a.href = e.url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.append(el('div', 'c-title', e.title));

  const meta = el('div', 'c-meta');
  const multi = e.end && e.end - e.start > 20 * 3600000;
  const sameDay = startOfDay(e.end) === startOfDay(Date.now());
  const when = ongoing ? `Ends ${sameDay ? fmtTime(e.end) : fmtDate(e.end)}` : multi ? `${fmtTime(e.start)} → ${fmtDate(e.end)}` : fmtTime(e.start);
  meta.append(el('span', 'when', when), el('span', null, '/'), el('span', `where${e.online ? ' online' : ''}`, e.place || 'See event page'));
  const note = e.deadline && e.deadline > Date.now() ? `Apply by ${fmtDate(e.deadline)}` : e.note;
  if (note) meta.append(el('span', null, '/'), el('span', 'note', note));
  a.append(meta);

  const tags = el('div', 'c-tags');
  tags.append(el('span', 'pill free', 'Free'));
  if (e.kind !== 'meetup') tags.append(el('span', 'pill', e.kind));
  for (const p of e.perks) tags.append(el('span', `pill${['Swag', 'Food', 'Credits'].includes(p) ? ' perk' : ''}`, p));
  tags.append(el('span', 'src', e.going > 1 ? `${e.going} going · ${e.source}` : e.source));
  a.append(tags);
  return a;
}

function render() {
  const { list, counts } = visible();
  $('#count').textContent = list.length ? `${list.length} event${list.length === 1 ? '' : 's'}` : '';
  document.querySelectorAll('#kinds button').forEach(b => {
    const v = b.dataset.v;
    b.setAttribute('aria-checked', String(v === state.kind));
    b.querySelector('b')?.remove();
    if (!loading || items.length) b.append(el('b', null, String(counts[v])));
  });
  document.querySelectorAll('#mode button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === state.mode)));
  document.querySelectorAll('#chips .chip').forEach(c => c.setAttribute('aria-pressed', String(state.locs.some(l => l.key === c.dataset.key))));
  $('#date').value = state.date;
  $('#sort').value = state.sort;

  const box = $('#list');
  const scroll = box.scrollTop;
  box.replaceChildren();

  if (!list.length) {
    if (loading) {
      for (let i = 0; i < 5; i++) box.append(el('div', 'skel'));
    } else {
      const s = el('div', 'state');
      s.append(el('strong', null, 'No free events found'), el('span', null, 'Try another location, switch to Online, or pick All.'));
      box.append(s);
    }
  } else {
    const now = Date.now();
    let last = '';
    for (const { e, label, live } of ordered(list, now)) {
      if (label !== last) {
        box.append(el('h2', `day${live ? ' live' : ''}`, label));
        last = label;
      }
      box.append(card(e, e.start <= now));
    }
  }
  box.scrollTop = scroll;
  renderFoot();
}

function renderFoot() {
  const foot = $('#foot');
  foot.replaceChildren();
  const failed = SOURCE_NAMES.filter(n => status[n] === false);
  const done = Object.keys(status).length;
  if (loading) {
    foot.append(el('span', null, `Fetching ${done}/${SOURCE_NAMES.length} sources…`));
  } else if (failed.length) {
    foot.append(el('span', 'bad', `Unreachable: ${failed.join(', ')}`));
    const retry = el('button', null, 'Retry');
    retry.type = 'button';
    retry.addEventListener('click', () => load(true));
    foot.append(retry);
  } else {
    const mins = Math.round((Date.now() - updated) / 60000);
    foot.append(el('span', null, `${SOURCE_NAMES.length} sources · updated ${mins < 1 ? 'just now' : `${mins}m ago`}`));
  }
}

// ---------- data ----------
async function pruneCache() {
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter(k => k.startsWith('ev:')).sort((a, b) => all[b].t - all[a].t);
  if (keys.length > 12) await chrome.storage.local.remove(keys.slice(12));
}

const cacheKey = () => `ev:${curLoc().key}`;

async function load(force = false) {
  const my = ++token;
  const cached = force ? null : await store.get(cacheKey());
  if (my !== token) return;
  if (cached && Date.now() - cached.t < TTL) {
    items = cached.items;
    status = cached.status || {};
    updated = cached.t;
    loading = false;
    $('#refresh').classList.remove('spin');
    render();
    enrich(my);
    return;
  }
  items = [];
  status = {};
  loading = true;
  $('#refresh').classList.add('spin');
  render();
  const res = await loadEvents(curLoc(), (list, st) => {
    if (my !== token) return;
    items = list;
    status = st;
    render();
  });
  if (my !== token) return;
  items = res.items;
  status = res.status;
  updated = Date.now();
  loading = false;
  $('#refresh').classList.remove('spin');
  render();
  await store.set(cacheKey(), { t: updated, items, status });
  pruneCache();
  enrich(my);
}

let renderQueued = false;
async function enrich(my) {
  await enrichPerks(items, {
    active: () => my === token,
    onProgress: () => {
      if (renderQueued) return;
      renderQueued = true;
      setTimeout(() => {
        renderQueued = false;
        if (my === token) render();
      }, 300);
    }
  });
  if (my === token && !loading) store.set(cacheKey(), { t: updated, items, status });
}

// ---------- controls ----------
function savePrefs() {
  store.set('prefs', { locs: state.locs, mode: state.mode, kind: state.kind, date: state.date, sort: state.sort });
}

function applyLocs(locs) {
  state.locs = locs.length ? locs : [ALL_INDIA];
  $('#q').value = locLabel();
  $('#clear').hidden = false;
  hideSug();
  buildChips();
  savePrefs();
  load();
}

function addLoc(loc) {
  if (loc.all) return applyLocs([ALL_INDIA]);
  const rest = state.locs.filter(l => !l.all && l.key !== loc.key);
  applyLocs([...rest, loc].slice(-MAX_LOCS));
}

function toggleLoc(loc) {
  if (loc.all || !state.locs.some(l => l.key === loc.key)) return addLoc(loc);
  applyLocs(state.locs.filter(l => l.key !== loc.key));
}

function buildChips() {
  const nav = $('#chips');
  nav.replaceChildren();
  const known = new Set([ALL_INDIA.key, ...QUICK.map(l => l.key)]);
  const custom = state.locs.filter(l => !known.has(l.key));
  for (const loc of [ALL_INDIA, ...QUICK, ...custom]) {
    const b = el('button', 'chip', loc.label);
    b.type = 'button';
    b.dataset.key = loc.key;
    b.setAttribute('aria-pressed', String(state.locs.some(l => l.key === loc.key)));
    b.addEventListener('click', () => toggleLoc(loc));
    nav.append(b);
  }
}

const q = $('#q');
const sug = $('#sug');
let sugTimer;
let sugToken = 0;
let sugList = [];
let sugIdx = -1;

function hideSug() {
  sug.hidden = true;
  sug.replaceChildren();
  q.setAttribute('aria-expanded', 'false');
  sugList = [];
  sugIdx = -1;
}

function markSug() {
  [...sug.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === sugIdx)));
}

function showSug(list) {
  sug.replaceChildren();
  sugList = list;
  sugIdx = list.length ? 0 : -1;
  if (!list.length) {
    sug.append(el('li', 'none', 'No matching place'));
  }
  list.forEach((loc, i) => {
    const li = el('li');
    li.setAttribute('role', 'option');
    li.append(el('span', null, loc.label), el('small', null, loc.cc || ''));
    li.addEventListener('mousedown', ev => {
      ev.preventDefault();
      addLoc(list[i]);
    });
    sug.append(li);
  });
  sug.hidden = false;
  q.setAttribute('aria-expanded', 'true');
  markSug();
}

async function suggest(v) {
  const my = ++sugToken;
  const low = v.toLowerCase();
  const res = 'india'.startsWith(low) || low === 'all india' ? [ALL_INDIA] : [];
  try {
    res.push(...(await geocode(v)));
  } catch {
    /* offline or blocked: show whatever matched locally */
  }
  if (my === sugToken) showSug(res);
}

q.addEventListener('input', () => {
  clearTimeout(sugTimer);
  const v = q.value.trim();
  $('#clear').hidden = !v;
  if (v.length < 2) return hideSug();
  sugTimer = setTimeout(() => suggest(v), 250);
});
q.addEventListener('focus', () => q.select());
q.addEventListener('blur', () => {
  hideSug();
  q.value = locLabel();
  $('#clear').hidden = false;
});
q.addEventListener('keydown', ev => {
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    if (!sugList.length) return;
    ev.preventDefault();
    sugIdx = (sugIdx + (ev.key === 'ArrowDown' ? 1 : -1) + sugList.length) % sugList.length;
    markSug();
  } else if (ev.key === 'Enter') {
    ev.preventDefault();
    if (sugList[sugIdx]) addLoc(sugList[sugIdx]);
  } else if (ev.key === 'Escape') {
    hideSug();
    q.blur();
  }
});
$('#clear').addEventListener('mousedown', ev => {
  ev.preventDefault();
  q.value = '';
  $('#clear').hidden = true;
  hideSug();
  q.focus();
});
document.addEventListener('keydown', ev => {
  if (ev.key === '/' && document.activeElement !== q) {
    ev.preventDefault();
    q.focus();
  }
});

$('#mode').addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  state.mode = b.dataset.v;
  savePrefs();
  render();
});
$('#kinds').addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  state.kind = b.dataset.v;
  savePrefs();
  render();
});
$('#date').addEventListener('change', ev => {
  state.date = ev.target.value;
  savePrefs();
  render();
});
$('#sort').addEventListener('change', ev => {
  state.sort = ev.target.value;
  savePrefs();
  render();
});
$('#refresh').addEventListener('click', () => load(true));
$('#expand')?.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
  window.close();
});

// Fixed-width cell grid sized to the viewport so numbers spread evenly; the text is doubled for a seamless loop.
const BG_CELL = 8;
const BG_ROW_PX = 18;
function buildBg() {
  const host = $('#bg');
  const cols = Math.ceil(window.innerWidth / (BG_CELL * 6.6)) + 1;
  const rows = Math.ceil(window.innerHeight / BG_ROW_PX) + 2;
  const cell = () => (Math.random() < 0.25 ? '' : String(Math.floor(Math.random() * 10 ** (1 + Math.random() * 5)))).padEnd(BG_CELL);
  const block = Array.from({ length: rows }, () => Array.from({ length: cols }, cell).join('')).join('\n');
  const pre = document.createElement('pre');
  pre.textContent = `${block}\n${block}`;
  pre.style.animationDuration = `${(rows * BG_ROW_PX) / 4}s`;
  host.replaceChildren(pre);
}
let bgTimer;
window.addEventListener('resize', () => {
  clearTimeout(bgTimer);
  bgTimer = setTimeout(buildBg, 200);
});

(async function init() {
  const prefs = await store.get('prefs');
  if (prefs) {
    state.mode = prefs.mode || 'any';
    state.kind = prefs.kind || 'tech';
    state.date = prefs.date || 'any';
    state.sort = prefs.sort || 'soon';
    const all = [ALL_INDIA, ...QUICK];
    if (Array.isArray(prefs.locs) && prefs.locs.length) state.locs = prefs.locs.map(l => all.find(a => a.key === l.key) || l);
  }
  q.value = locLabel();
  $('#clear').hidden = false;
  buildBg();
  buildChips();
  render();
  load();
})();
