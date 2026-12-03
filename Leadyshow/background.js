function classify(b, job) {
  const famous = b.rating >= job.minRating && b.reviews >= job.minReviews;
  if (!famous) return null;
  if (b.website) return { status: "Genuine", remark: "Famous, has website" };
  // Popular but offline: a good prospect for building a website.
  if (b.phone) return { status: "Potential", remark: "Famous, no website - can build one" };
  return null;
}

async function start(job) {
  const url =
    "https://www.google.com/maps/search/" +
    encodeURIComponent(`${job.query} in ${job.location}`) +
    "?hl=en";
  const tab = await chrome.tabs.create({ url, active: true });
  await chrome.storage.local.set({ job: { ...job, tabId: tab.id } });
  chrome.action.setBadgeBackgroundColor({ color: "#1a73e8" });
  chrome.action.setBadgeText({ text: "..." });
}

async function finish(tabId, payload) {
  const { job } = await chrome.storage.local.get("job");
  if (!job || job.tabId !== tabId) return;

  let rows = [];
  let error = payload.error || "";
  if (!error) {
    rows = payload.results
      .map((b) => {
        const c = classify(b, job);
        return c ? { ...b, ...c, contacted: "No" } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.reviews - a.reviews || b.rating - a.rating)
      .slice(0, job.maxResults);
  }

  await chrome.storage.local.set({
    lastRun: {
      query: job.query,
      location: job.location,
      scraped: payload.results ? payload.results.length : 0,
      rows,
      error,
      autoDownload: !error && rows.length > 0,
      at: Date.now(),
    },
    job: null,
  });
  chrome.action.setBadgeText({ text: error ? "ERR" : String(rows.length) });
  chrome.tabs.remove(tabId).catch(() => {});
  chrome.tabs.create({ url: chrome.runtime.getURL("results.html") });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "START") {
    start(msg.job);
    return false;
  }
  const tabId = sender.tab && sender.tab.id;
  if (msg.type === "READY") {
    chrome.storage.local.get("job").then(({ job }) => {
      sendResponse(job && job.tabId === tabId ? job : null);
    });
    return true;
  }
  if (msg.type === "PROGRESS") {
    chrome.action.setBadgeText({ text: String(msg.count) });
  } else if (msg.type === "DONE") {
    finish(tabId, { results: msg.results });
  } else if (msg.type === "FAILED") {
    finish(tabId, { error: msg.error });
  }
  return false;
});

