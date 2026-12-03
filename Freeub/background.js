import { fetchAll, regionOf } from './sources.js';

const DEFAULTS = { notify: false, interval: 30, hideUnverified: false, cheapMax: 10, region: 'all' };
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
const isRelevant = (i, { cheapMax, region }) =>
  (i.category !== 'deals' || (i.price != null && i.price <= cheapMax)) &&
  (region === 'all' || (region === 'in' ? regionOf(i) !== 'other' : regionOf(i) === 'in'));

const DIRECT_RETRY_MS = 6 * 3600000;

async function doRefresh() {
  const { directBlockedAt } = await chrome.storage.local.get('directBlockedAt');
  const skipDirect = !!directBlockedAt && Date.now() - directBlockedAt < DIRECT_RETRY_MS;
  const { items, failed, ok, directBlocked } = await fetchAll({ skipDirect });
  if (directBlocked === true) await chrome.storage.local.set({ directBlockedAt: Date.now() });
  else if (directBlocked === false) await chrome.storage.local.remove('directBlockedAt');
  const store = await chrome.storage.local.get(['seen', 'notified', 'items']);

  if (ok === 0) {
    await chrome.storage.local.set({ failed, fetchError: true, lastAttempt: Date.now() });
    return;
  }

  const settings = await getSettings();
  const live = items.filter(isLive);
  const ids = live.map(i => i.id);
  const seen = new Set(store.seen || (await firstRunSeen(ids)));
  const fresh = live.filter(i => !seen.has(i.id) && isRelevant(i, settings));

  await chrome.storage.local.set({
    items: live,
    failed,
    fetchError: false,
    fetchedAt: Date.now(),
    lastAttempt: Date.now()
  });
  setBadge(fresh.length);

  if (settings.notify && store.seen) {
    const notified = new Set(store.notified || []);
    const toNotify = fresh.filter(i => !notified.has(i.id) && (!settings.hideUnverified || i.trust === 'verified'));
    if (toNotify.length) {
      chrome.notifications.create('freeub-new', {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: `freeub: ${toNotify.length} new ${toNotify.length === 1 ? 'find' : 'finds'}`,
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
