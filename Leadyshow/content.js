(() => {
  if (window.__mlfLoaded) return;
  window.__mlfLoaded = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function waitFor(selector, timeout = 20000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const el = document.querySelector(selector);
      if (el) return el;
      await sleep(400);
    }
    return null;
  }

  const num = (s) => parseInt(String(s).replace(/[^\d]/g, ""), 10) || 0;
  const PHONE_RE = /^\+?\d[\d\s\-()]{8,16}\d$/;
  const SKIP_LINE = /^(open|closed|opens|closes|website|directions|order|reserve|·|\(?\d[\d,.]*\)?$)/i;

  function parseCard(a) {
    const card = a.closest(".Nv2PK") || a.parentElement;
    const name = a.getAttribute("aria-label") || "";

    let rating = 0;
    let reviews = 0;
    const img = card.querySelector('span[role="img"][aria-label]');
    if (img) {
      const label = img.getAttribute("aria-label");
      rating = parseFloat(label) || 0;
      const m = label.match(/([\d,]+)\s*reviews?/i);
      if (m) reviews = num(m[1]);
    }
    if (!reviews) {
      const r = card.querySelector(".UY7F9");
      if (r) reviews = num(r.textContent);
    }

    const site = card.querySelector('a[data-value="Website"]');
    const website = site ? site.href : "";

    const segments = card.innerText
      .split(/[\n·]/)
      .map((s) => s.trim())
      .filter(Boolean);

    let phone = "";
    for (const s of segments) {
      const digits = s.replace(/\D/g, "").length;
      if (PHONE_RE.test(s) && digits >= 10 && digits <= 13) {
        phone = s.replace(/[^\d+]/g, "");
        break;
      }
    }

    const info = segments.filter(
      (s) => s !== name && s !== phone && !SKIP_LINE.test(s) && !/^\d(\.\d)?$/.test(s)
    );
    return {
      name,
      phone,
      website,
      rating,
      reviews,
      category: info[0] || "",
      address: info[1] || "",
      mapsUrl: a.href,
    };
  }

  // Mirrors background.js: a business is kept if genuine, or reachable by phone/website.
  const qualifies = (b, job) =>
    (b.rating >= job.minRating && b.reviews >= job.minReviews) || Boolean(b.phone || b.website);

  function collect(feed, job) {
    const seen = new Set();
    const out = [];
    for (const a of feed.querySelectorAll("a.hfpxzc")) {
      if (seen.has(a.href)) continue;
      seen.add(a.href);
      const b = parseCard(a);
      if (b.name && qualifies(b, job)) out.push(b);
      if (out.length >= job.maxResults) break;
    }
    return out;
  }

  async function scrape(job) {
    const feed = await waitFor('div[role="feed"]');
    if (!feed) throw new Error("No results list found. Maps may have opened a single place or a consent page.");

    let stale = 0;
    let last = 0;
    let out = [];
    while (stale < 4) {
      out = collect(feed, job);
      chrome.runtime.sendMessage({ type: "PROGRESS", count: out.length });
      if (out.length >= job.maxResults || /reached the end of the list/i.test(feed.innerText)) break;
      const total = feed.querySelectorAll("a.hfpxzc").length;
      stale = total === last ? stale + 1 : 0;
      last = total;
      feed.scrollTo(0, feed.scrollHeight);
      await sleep(1600);
    }
    return collect(feed, job);
  }

  chrome.runtime.sendMessage({ type: "READY" }, async (job) => {
    if (chrome.runtime.lastError || !job) return;
    try {
      const results = await scrape(job);
      chrome.runtime.sendMessage({ type: "DONE", results });
    } catch (e) {
      chrome.runtime.sendMessage({ type: "FAILED", error: String(e.message || e) });
    }
  });
})();
