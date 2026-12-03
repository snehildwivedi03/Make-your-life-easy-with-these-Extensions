import { PARSERS } from './extract.js';

const enc = encodeURIComponent;

export const STORES = {
  amazon: { id: 'amazon', name: 'Amazon', color: '#ff9900', url: (q) => `https://www.amazon.in/s?k=${enc(q)}` },
  flipkart: { id: 'flipkart', name: 'Flipkart', color: '#2874f0', url: (q) => `https://www.flipkart.com/search?q=${enc(q)}` },
};

// Only https links to these hosts are ever rendered.
export function isTrustedUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && ['amazon.in', 'flipkart.com'].some((d) => u.hostname === `www.${d}` || u.hostname === d);
  } catch {
    return false;
  }
}

async function viaFetch(key, query) {
  const url = STORES[key].url(query);
  const res = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(8000), headers: { Accept: 'text/html' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return PARSERS[key](new DOMParser().parseFromString(await res.text(), 'text/html'));
}

// Fallback: the background worker loads the page in a hidden tab and reads the rendered results.
async function viaTab(key, query) {
  const r = await chrome.runtime.sendMessage({ type: 'scrape', store: key, url: STORES[key].url(query) });
  if (!r || r.error) throw new Error(r?.error || 'No response from background worker');
  return r.items;
}

export async function searchStore(key, query) {
  try {
    return await viaFetch(key, query);
  } catch (e1) {
    try {
      return await viaTab(key, query);
    } catch (e2) {
      throw new Error(`${e1.message}. ${e2.message}`);
    }
  }
}
