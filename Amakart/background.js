const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function waitLoaded(tabId, ms = 20000) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); chrome.tabs.onUpdated.removeListener(onUpdated); resolve(); };
    const onUpdated = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
    const timer = setTimeout(done, ms);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function scrape(store, url) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await waitLoaded(tab.id);
    let lastError = 'No products found on the page.';
    for (let i = 0; i < 12; i++) {
      try {
        const [res] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          args: [chrome.runtime.getURL('extract.js'), store],
          func: async (moduleUrl, key) => {
            const { PARSERS } = await import(moduleUrl);
            try { return { items: PARSERS[key](document) }; } catch (e) { return { error: e.message }; }
          },
        });
        const out = res?.result;
        if (out?.items?.length) return { items: out.items };
        if (out?.error) {
          lastError = out.error;
          if (/captcha/i.test(lastError)) break;
        }
      } catch (e) {
        lastError = e.message;
      }
      await sleep(700);
    }
    return { error: lastError };
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'scrape') return false;
  scrape(msg.store, msg.url).then(sendResponse, (e) => sendResponse({ error: e.message }));
  return true;
});
