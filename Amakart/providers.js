import { PARSERS } from './extract.js';

const enc = encodeURIComponent;
const pageParam = (p) => (p > 1 ? `&page=${p}` : '');

export const STORES = {
  amazon: { id: 'amazon', name: 'Amazon', color: '#ff9900', url: (q, p = 1) => `https://www.amazon.in/s?k=${enc(q)}${pageParam(p)}` },
  flipkart: { id: 'flipkart', name: 'Flipkart', color: '#2874f0', url: (q, p = 1) => `https://www.flipkart.com/search?q=${enc(q)}${pageParam(p)}` },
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

export async function fetchPage(key, query, page = 1) {
  const res = await fetch(STORES[key].url(query, page), { credentials: 'include', signal: AbortSignal.timeout(8000), headers: { Accept: 'text/html' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return PARSERS[key](new DOMParser().parseFromString(await res.text(), 'text/html'));
}

// Fallback: the background worker loads the page in a hidden tab and reads the rendered results.
async function viaTab(key, query, page) {
  const r = await chrome.runtime.sendMessage({ type: 'scrape', store: key, url: STORES[key].url(query, page) });
  if (!r || r.error) throw new Error(r?.error || 'No response from background worker');
  return r.items;
}

// `via` tells the caller whether plain fetch works, so later pages can skip the slower tab route.
export async function searchStore(key, query, page = 1) {
  try {
    return { items: await fetchPage(key, query, page), via: 'fetch' };
  } catch (e1) {
    try {
      return { items: await viaTab(key, query, page), via: 'tab' };
    } catch (e2) {
      throw new Error(`${e1.message}. ${e2.message}`);
    }
  }
}
