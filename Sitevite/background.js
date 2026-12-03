import {
  PROBES, fail, pass, info,
  analyzeTransport, analyzeHeaders, analyzeCookies, analyzeContent, analyzeSecrets,
  analyzeProbes, analyzeSourceMaps, analyzeIdentity, analyzeReplays, buildReport
} from './checks.js';

const captures = new Map();
let running = false;

const FILTER = { urls: ['<all_urls>'] };
const ANALYTICS = /google-analytics|googletagmanager|doubleclick|segment\.|hotjar|sentry|facebook|clarity\.ms|plausible|mixpanel|amplitude/i;
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };

chrome.webRequest.onBeforeRequest.addListener((d) => {
  const c = captures.get(d.tabId);
  if (c) c.requests.push({ url: d.url, type: d.type, method: d.method });
}, FILTER);

chrome.webRequest.onHeadersReceived.addListener((d) => {
  const c = captures.get(d.tabId);
  if (!c) return;
  const headers = {};
  const cookies = [];
  for (const h of d.responseHeaders || []) {
    const n = h.name.toLowerCase();
    if (n === 'set-cookie') cookies.push(h.value || '');
    else headers[n] = headers[n] ? `${headers[n]}, ${h.value}` : h.value || '';
  }
  c.responses.push({ url: d.url, type: d.type, status: d.statusCode, headers, cookies });
}, FILTER, ['responseHeaders', 'extraHeaders']);

chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  if (msg?.type !== 'scan') return;
  if (running) { send({ ok: false, error: 'A scan is already running.' }); return; }
  running = true;
  runScan(msg.tabId, msg.url).finally(() => { running = false; });
  send({ ok: true });
});

const progress = (origin, step, pct, extra = {}) =>
  chrome.storage.session.set({ 'sv:progress': { origin, step, pct, t: Date.now(), ...extra } });

function reloadAndWait(tabId) {
  return new Promise((resolve) => {
    let seenLoading = false;
    const finish = () => { chrome.tabs.onUpdated.removeListener(onUpdated); clearTimeout(timer); resolve(); };
    const onUpdated = (id, change) => {
      if (id !== tabId) return;
      if (change.status === 'loading') seenLoading = true;
      if (change.status === 'complete' && seenLoading) setTimeout(finish, 1500);
    };
    const timer = setTimeout(finish, 20000);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.reload(tabId, { bypassCache: true });
  });
}

// Runs inside the page.
function collectDom() {
  const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
  const abs = (v) => safe(() => new URL(v, location.href).href, v);
  const insecure = [];
  const note = (kind, v) => { if (v && /^http:\/\//i.test(abs(v))) insecure.push({ kind, url: abs(v) }); };

  document.querySelectorAll('script[src]').forEach((e) => note('script', e.getAttribute('src')));
  document.querySelectorAll('link[rel~="stylesheet"]').forEach((e) => note('style', e.getAttribute('href')));
  document.querySelectorAll('iframe[src]').forEach((e) => note('frame', e.getAttribute('src')));
  document.querySelectorAll('img[src]').forEach((e) => note('image', e.getAttribute('src')));
  document.querySelectorAll('form[action]').forEach((e) => note('form', e.getAttribute('action')));

  const subresources = [
    ...[...document.scripts].filter((s) => s.src).map((s) => ({ url: s.src, integrity: !!s.integrity })),
    ...[...document.querySelectorAll('link[rel~="stylesheet"]')].map((l) => ({ url: l.href, integrity: !!l.integrity }))
  ];

  return {
    insecure,
    subresources,
    forms: [...document.forms].map((f) => ({
      action: f.getAttribute('action') || '',
      hasPassword: !!f.querySelector('input[type=password]')
    })),
    iframes: [...document.querySelectorAll('iframe')].map((i) => i.src),
    generator: document.querySelector('meta[name=generator]')?.content || '',
    jsCookies: document.cookie.split(';').map((c) => c.split('=')[0].trim()).filter(Boolean),
    storageKeys: [...safe(() => Object.keys(localStorage), []), ...safe(() => Object.keys(sessionStorage), [])],
    html: document.documentElement.outerHTML.slice(0, 600000)
  };
}

async function readCapped(res, max) {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let total = 0;
  while (total < max) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  reader.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(total, max));
  let o = 0;
  for (const c of chunks) {
    const take = Math.min(c.length, out.length - o);
    out.set(c.subarray(0, take), o);
    o += take;
    if (o >= out.length) break;
  }
  return out;
}

// Anonymous GET that never follows redirects.
async function get(url, max = 16384, timeout = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'manual', signal: ctrl.signal });
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
      return { status: res.status || 302, text: '', bytes: new Uint8Array(), type: '' };
    }
    const bytes = await readCapped(res, max);
    return { status: res.status, type: res.headers.get('content-type') || '', bytes, text: new TextDecoder().decode(bytes) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  const worker = async () => { while (i < items.length) { const n = i++; out[n] = await fn(items[n]); } };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

async function checkHttpRedirect(u) {
  if (u.protocol !== 'https:' || u.port) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`http://${u.hostname}/`, { credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: ctrl.signal });
    res.body?.cancel().catch(() => {});
    return res.url.startsWith('https:') ? 'redirects' : 'plain';
  } catch {
    return 'unreachable';
  } finally {
    clearTimeout(timer);
  }
}

async function runScan(tabId, url) {
  const u = new URL(url);
  const origin = u.origin;
  const isHttps = u.protocol === 'https:';
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  const findings = [];

  try {
    captures.set(tabId, { requests: [], responses: [] });
    await progress(origin, 'Reloading page and recording network traffic', 6);
    await reloadAndWait(tabId);
    const cap = captures.get(tabId);
    captures.delete(tabId);

    const main = cap.responses.filter((r) => r.type === 'main_frame').at(-1) || null;
    const siteCookies = cap.responses.filter((r) => hostOf(r.url) === u.hostname).flatMap((r) => r.cookies);

    await progress(origin, 'Inspecting page content', 22);
    let dom = null;
    try {
      dom = (await chrome.scripting.executeScript({ target: { tabId }, func: collectDom }))[0]?.result || null;
    } catch { /* page not scriptable */ }

    await progress(origin, 'Checking HTTP to HTTPS redirect', 30);
    const httpState = await checkHttpRedirect(u);

    findings.push(...analyzeTransport({ isHttps, httpState, headers: main?.headers }));
    findings.push(...analyzeHeaders(main?.headers));
    findings.push(...analyzeCookies({ setCookies: siteCookies, isHttps, jsCookies: dom?.jsCookies, storageKeys: dom?.storageKeys }));
    findings.push(...analyzeContent(dom, origin, isHttps));

    // Client code: secrets and source maps
    await progress(origin, 'Scanning scripts for secrets and source maps', 42);
    const scriptUrls = [...new Set(cap.responses
      .filter((r) => r.type === 'script' && new URL(r.url).origin === origin && r.status === 200)
      .map((r) => r.url.split('#')[0]))].slice(0, 15);
    const scripts = (await pool(scriptUrls, 4, async (s) => {
      const r = await get(s, 2_500_000, 15000);
      return r && r.status === 200 ? { url: s, text: r.text } : null;
    })).filter(Boolean);

    const secretSources = [...scripts.map((s) => ({ name: new URL(s.url).pathname, text: s.text }))];
    if (dom?.html) secretSources.unshift({ name: 'page HTML', text: dom.html });
    findings.push(...analyzeSecrets(secretSources));

    const maps = [];
    let withContent = false;
    await pool(scripts.slice(0, 12), 4, async (s) => {
      let mapUrl = `${s.url}.map`;
      const m = /sourceMappingURL=([^\s*]+)\s*(?:\*\/)?\s*$/.exec(s.text.slice(-400));
      if (m && !m[1].startsWith('data:')) mapUrl = new URL(m[1], s.url).href;
      const r = await get(mapUrl, 65536, 10000);
      if (r?.status === 200 && /"version"\s*:\s*3/.test(r.text) && /"sources"\s*:/.test(r.text)) {
        maps.push(mapUrl);
        if (/"sourcesContent"\s*:/.test(r.text)) withContent = true;
      }
    });
    findings.push(...analyzeSourceMaps({ maps, withContent }));

    // Sensitive file probes
    await progress(origin, 'Probing for exposed files', 58);
    const rnd = Math.random().toString(36).slice(2, 10);
    const baseline = await get(`${origin}/sitevite-${rnd}`, 1024);
    const soft = baseline?.status === 200 ? baseline.text.slice(0, 300) : null;
    const isSoft = (r) => soft !== null && r.text.slice(0, 300) === soft;

    const jobs = PROBES.flatMap((p) => p.paths.map((path) => ({ p, path })));
    const found = [];
    await pool(jobs, 6, async ({ p, path }) => {
      const r = await get(origin + path, 16384);
      if (r && r.status === 200 && !isSoft(r) && p.ok(r.text, r.bytes, r.type)) found.push({ probe: p.id, path });
    });
    findings.push(...analyzeProbes(found, jobs.length));

    const ident = await get(`${origin}/.netlify/identity/settings`, 8192);
    let identState = null;
    if (ident?.status === 200 && !isSoft(ident)) {
      try {
        const j = JSON.parse(ident.text);
        if (j && 'external' in j) identState = j.disable_signup === false ? 'open' : 'invite';
      } catch { /* not json */ }
    }
    findings.push(...analyzeIdentity(identState));

    const sec = await get(`${origin}/.well-known/security.txt`, 4096);
    if (sec?.status === 200 && !isSoft(sec) && /Contact:/i.test(sec.text)) {
      findings.push(pass('exposure', 'security-txt', 'security.txt published'));
    } else {
      findings.push(info('exposure', 'security-txt', 'No security.txt found', 'Publish /.well-known/security.txt so researchers can report issues.'));
    }

    // Anonymous replay of API calls seen in the network log
    await progress(origin, 'Replaying API calls without credentials', 80);
    const xhrByUrl = new Map();
    for (const r of cap.responses) {
      if (r.type !== 'xmlhttprequest' || ANALYTICS.test(r.url)) continue;
      const req = cap.requests.find((q) => q.url === r.url);
      if (req && req.method !== 'GET') continue;
      if (/json/i.test(r.headers['content-type'] || '') || /\/(api|graphql|rest|v\d+)\/|\.netlify\/functions/i.test(r.url)) {
        xhrByUrl.set(r.url, r);
      }
    }
    const replayUrls = [...xhrByUrl.keys()].slice(0, 12);
    const replays = (await pool(replayUrls, 4, async (r) => {
      const res = await get(r, 32768);
      if (!res) return null;
      const sensitive = res.status === 200 &&
        /"(password|passwd|secret|api[_-]?key|private[_-]?key|access[_-]?token|refresh[_-]?token|ssn|credit[_-]?card)"\s*:/i.test(res.text);
      return { url: r, status: res.status, sensitive };
    })).filter(Boolean);

    const externalHosts = [...new Set(cap.requests.map((r) => hostOf(r.url)).filter((h) => h && h !== u.hostname))];
    findings.push(...analyzeReplays(replays, externalHosts));

    const wild = cap.responses.filter((r) => r.type === 'xmlhttprequest' && r.headers['access-control-allow-origin'] === '*');
    if (wild.length) {
      findings.push(fail('network', 'cors-api', 'low', 'API responses allow any origin',
        `${wild.length} response(s) send Access-Control-Allow-Origin: *`,
        'Restrict CORS to the origins that need it, especially for non-public data.'));
    }

    const report = buildReport(findings, {
      origin,
      url,
      scannedAt: Date.now(),
      stats: { requests: cap.requests.length, hosts: externalHosts.length + 1, scripts: scripts.length, apiCalls: replayUrls.length, probes: jobs.length }
    });
    await chrome.storage.local.set({ [`sv:last:${origin}`]: report });
    await progress(origin, 'Done', 100, { done: true });
  } catch (e) {
    await progress(origin, 'Scan failed', 100, { done: true, error: String(e?.message || e) });
  } finally {
    clearInterval(keepAlive);
    captures.delete(tabId);
  }
}
