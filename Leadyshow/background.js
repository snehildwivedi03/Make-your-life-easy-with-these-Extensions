function classify(b, job) {
  const famous = b.rating >= job.minRating && b.reviews >= job.minReviews;
  if (!famous) return null;
  if (b.website) return { status: "Genuine", remark: "Famous, has website" };
  // Popular but offline: a good prospect for building a website.
  if (b.phone) return { status: "Potential", remark: "Famous, no website - can build one" };
  return null;
}

const mapsUrl = (query, location) =>
  "https://www.google.com/maps/search/" + encodeURIComponent(`${query} in ${location}`) + "?hl=en";

async function start(input) {
  const queries = (input.queries || [input.query]).filter(Boolean).slice(0, 3);
  const locations = input.locations.slice(0, 3);
  const tasks = queries.flatMap((query) => locations.map((location) => ({ query, location })));
  const tab = await chrome.tabs.create({ url: mapsUrl(tasks[0].query, tasks[0].location), active: true });
  await chrome.storage.local.set({
    job: {
      ...input,
      queries,
      locations,
      tasks,
      // Entries are split evenly across every query/place pair.
      maxResults: Math.ceil(input.total / tasks.length),
      index: 0,
      collected: [],
      errors: [],
      tabId: tab.id,
    },
  });
  chrome.action.setBadgeBackgroundColor({ color: "#1a73e8" });
  chrome.action.setBadgeText({ text: "..." });
}

// Called after each query/place pair; moves the same tab to the next pair or finishes.
async function advance(tabId, payload) {
  const { job } = await chrome.storage.local.get("job");
  if (!job || job.tabId !== tabId) return;

  const task = job.tasks[job.index];
  if (payload.error) job.errors.push(`${task.query} in ${task.location}: ${payload.error}`);
  else job.collected.push(...payload.results.map((b) => ({ ...b, tag: task.query })));
  job.index += 1;

  if (job.index < job.tasks.length) {
    const next = job.tasks[job.index];
    await chrome.storage.local.set({ job });
    await chrome.tabs.update(tabId, { url: mapsUrl(next.query, next.location) });
    return;
  }
  await finish(job);
}

async function finish(job) {
  const seen = new Set();
  const unique = job.collected.filter((b) => !seen.has(b.mapsUrl) && seen.add(b.mapsUrl));

  const rows = unique
    .map((b) => {
      const c = classify(b, job);
      return c ? { ...b, ...c, contacted: "No", customer: "No" } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.reviews - a.reviews || b.rating - a.rating)
    .slice(0, job.total);
  const error = unique.length === 0 ? job.errors.join(" | ") : "";

  await chrome.storage.local.set({
    lastRun: {
      query: job.queries.join(" + "),
      params: {
        queries: job.queries,
        locations: job.locations,
        total: job.total,
        minRating: job.minRating,
        minReviews: job.minReviews,
      },
      location: job.locations.map((l) => l.split(",")[0].trim()).join(" + "),
      scraped: unique.length,
      rows,
      error,
      autoDownload: !error && rows.length > 0,
      at: Date.now(),
    },
    job: null,
  });
  chrome.action.setBadgeText({ text: error ? "ERR" : String(rows.length) });
  chrome.tabs.remove(job.tabId).catch(() => {});
  chrome.tabs.create({ url: chrome.runtime.getURL("results.html") });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "START") {
    start(msg.job);
    // A refresh from the results page replaces that tab with the new run.
    if (msg.fromResults && sender.tab) chrome.tabs.remove(sender.tab.id).catch(() => {});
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
    advance(tabId, { results: msg.results });
  } else if (msg.type === "FAILED") {
    advance(tabId, { error: msg.error });
  }
  return false;
});

