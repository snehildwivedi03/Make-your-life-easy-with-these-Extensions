import { fetchAll } from './sources.js';

const DEFAULTS = { notify: false, interval: 30, hideUnverified: false };
let running = null;

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULTS, ...settings };
}

async function ensureAlarm() {
  const { interval } = await getSettings();
  const existing = await chrome.alarms.get('refresh');
  if (!existing || existing.periodInMinutes !== interval) {
    chrome.alarms.create('refresh', { periodInMinutes: interval, delayInMinutes: 1 });
  }
}

function setBadge(n) {
  chrome.action.setBadgeBackgroundColor({ color: '#16a34a' });
  chrome.action.setBadgeText({ text: n ? (n > 99 ? '99+' : String(n)) : '' });
}

const isLive = i => !i.endsAt || i.endsAt > Date.now();

async function doRefresh() {
  const { items, failed, ok } = await fetchAll();
  const store = await chrome.storage.local.get(['seen', 'notified', 'items']);

  if (ok === 0) {
    await chrome.storage.local.set({ failed, fetchError: true, lastAttempt: Date.now() });
    return;
  }

  const live = items.filter(isLive);
  const ids = live.map(i => i.id);
  const seen = new Set(store.seen || (await firstRunSeen(ids)));
  const fresh = live.filter(i => !seen.has(i.id));

  await chrome.storage.local.set({
    items: live,
    failed,
    fetchError: false,
    fetchedAt: Date.now(),
    lastAttempt: Date.now()
  });
  setBadge(fresh.length);

  const settings = await getSettings();
  if (settings.notify && store.seen) {
    const notified = new Set(store.notified || []);
    const toNotify = fresh.filter(i => !notified.has(i.id) && (!settings.hideUnverified || i.trust === 'verified'));
    if (toNotify.length) {
      chrome.notifications.create('freeub-new', {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: `freeub: ${toNotify.length} new free ${toNotify.length === 1 ? 'item' : 'items'}`,
        message: toNotify.slice(0, 3).map(i => i.title).join('\n')
      });
    }
  }
  await chrome.storage.local.set({ notified: ids });
}

async function firstRunSeen(ids) {
  await chrome.storage.local.set({ seen: ids });
  return ids;
}

function refresh() {
  if (!running) running = doRefresh().finally(() => { running = null; });
  return running;
}

async function markSeen() {
  const { items = [] } = await chrome.storage.local.get('items');
  await chrome.storage.local.set({ seen: items.map(i => i.id) });
  setBadge(0);
}

chrome.runtime.onInstalled.addListener(() => { ensureAlarm(); refresh(); });
chrome.runtime.onStartup.addListener(() => { ensureAlarm(); refresh(); });
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'refresh') refresh(); });

chrome.notifications.onClicked.addListener(id => {
  chrome.notifications.clear(id);
  chrome.action.openPopup?.().catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === 'refresh') refresh().then(() => reply({ ok: true }), e => reply({ ok: false, error: String(e) }));
  else if (msg?.type === 'markSeen') markSeen().then(() => reply({ ok: true }));
  else if (msg?.type === 'settings') ensureAlarm().then(() => reply({ ok: true }));
  else return false;
  return true;
});
