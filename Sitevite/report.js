const $ = (s) => document.querySelector(s);
const ORDER = { critical: 0, high: 1, medium: 2, low: 3 };
const AI_URL = 'https://text.pollinations.ai/openai';

const HEADER_LINES = {
  hsts: ['Strict-Transport-Security', 'max-age=31536000; includeSubDomains'],
  csp: ['Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"],
  frame: ['X-Frame-Options', 'DENY'],
  nosniff: ['X-Content-Type-Options', 'nosniff'],
  referrer: ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  permissions: ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()']
};

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function flash(btn, text) {
  const old = btn.textContent;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = old; }, 1200);
}

let report = null;
let copy = null;

function fallbackCopy(r) {
  const fails = r.findings.filter((f) => f.status === 'fail').sort((a, b) => ORDER[a.sev] - ORDER[b.sev]);
  const passes = r.findings.filter((f) => f.status === 'pass');
  const host = new URL(r.origin).host;
  const headline = !fails.length ? 'A clean bill of health'
    : r.score >= 75 ? 'Solid foundations, a few gaps to close'
    : r.score >= 50 ? 'Some important gaps need attention'
    : 'Urgent security gaps found';
  const summary = `${host} scored ${r.score} out of 100 (${r.label}). ${passes.length} checks passed. ` +
    (fails.length ? `${fails.length} issue${fails.length > 1 ? 's' : ''} need attention, led by "${fails[0].title}".` : 'No issues were found.');
  const strengths = passes.length ? `Among the things done well: ${passes.slice(0, 3).map((p) => p.title.toLowerCase()).join('; ')}.` : '';
  return { headline, summary, strengths, issues: {} };
}

async function askAi(r) {
  const fails = r.findings.filter((f) => f.status === 'fail').sort((a, b) => ORDER[a.sev] - ORDER[b.sev]).slice(0, 8);
  const payload = {
    score: r.score,
    rating: r.label,
    passedChecks: r.findings.filter((f) => f.status === 'pass').slice(0, 10).map((f) => f.title),
    issues: fails.map((f) => ({ id: f.id, severity: f.sev, title: f.title }))
  };
  const messages = [
    { role: 'system', content: 'You are a senior web security consultant writing a client-friendly report. Use plain English, no jargon, a calm and honest tone. Never invent findings that are not in the data. Reply with JSON only.' },
    { role: 'user', content: `Scan result: ${JSON.stringify(payload)}\nReturn JSON with exactly these keys: "headline" (max 10 words), "summary" (3 to 4 sentences for a business owner), "strengths" (2 sentences about what is done well), "issues" (an object mapping each issue id to 1 or 2 plain-English sentences on why it matters).` }
  ];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90000);
  try {
    const res = await fetch(AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages }),
      signal: ctrl.signal
    });
    if (res.status === 402 || res.status === 429) throw new Error('the free AI limit was reached, try again later');
    if (!res.ok) throw new Error(`the AI service returned ${res.status}`);
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content || '';
    const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    if (typeof json.summary !== 'string' || typeof json.headline !== 'string') throw new Error('the AI reply was not usable');
    return {
      headline: json.headline,
      summary: json.summary,
      strengths: typeof json.strengths === 'string' ? json.strengths : '',
      issues: json.issues && typeof json.issues === 'object' ? json.issues : {}
    };
  } finally {
    clearTimeout(timer);
  }
}

function field(label, value, cls = '') {
  const f = el('div', 'field');
  f.append(el('div', 'k', label), el('div', `v ${cls}`, value));
  return f;
}

function renderCopy() {
  $('#headline').textContent = copy.headline;
  $('#summary').textContent = copy.summary;
  $('#strengths').textContent = copy.strengths;
  document.querySelectorAll('[data-why]').forEach((n) => {
    const why = copy.issues[n.dataset.why];
    n.textContent = why || '';
    n.parentElement.hidden = !why;
  });
}

function renderStatic(r) {
  const fails = r.findings.filter((f) => f.status === 'fail').sort((a, b) => ORDER[a.sev] - ORDER[b.sev]);
  const passes = r.findings.filter((f) => f.status === 'pass');
  const infos = r.findings.filter((f) => f.status === 'info');

  $('#date').textContent = new Date(r.scannedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  $('#site').textContent = r.origin;
  $('#score').textContent = r.score;
  $('#label').textContent = r.label;
  $('#cap').textContent = r.cap || '';

  const cats = $('#cats');
  cats.replaceChildren();
  for (const c of r.categories) {
    const w = el('div', 'cat');
    w.append(el('span', '', c.name), el('span', 'loss', c.loss ? `-${c.loss} points` : 'clean'));
    const track = el('div', 'track');
    const bar = el('div');
    bar.style.width = `${Math.max(0, 100 - Math.min(100, c.loss * 3))}%`;
    track.append(bar);
    w.append(track);
    cats.append(w);
  }

  const rights = $('#rights');
  rights.replaceChildren();
  for (const c of r.categories) {
    const items = passes.filter((p) => p.cat === c.id);
    if (!items.length) continue;
    const g = el('div', 'group');
    g.append(el('div', 'gname', c.name));
    const ul = el('ul');
    items.forEach((p) => ul.append(el('li', '', p.title)));
    g.append(ul);
    rights.append(g);
  }
  if (!passes.length) rights.append(el('p', '', 'Nothing passed in this scan.'));

  const wrongs = $('#wrongs');
  wrongs.replaceChildren();
  if (!fails.length) wrongs.append(el('p', '', 'No issues were found. Nothing lost any points.'));
  for (const f of fails) {
    const box = el('div', `issue ${f.sev}`);
    box.append(el('div', 'sev', `${f.sev} severity, -${f.points} points`), el('h3', '', f.title));
    const why = field('In plain English', f.detail);
    why.querySelector('.v').dataset.why = f.id;
    box.append(why);
    box.append(field('What we found', f.detail));
    if (f.fix) box.append(field('How to fix it', f.fix, 'fixv'));
    if (f.repro) {
      const rep = el('div', 'field');
      rep.append(el('div', 'k', 'See it yourself'));
      if (f.repro.cmd) rep.append(el('pre', '', f.repro.cmd));
      rep.append(el('div', 'v', `Look for: ${f.repro.expect}`));
      box.append(rep);
    }
    wrongs.append(box);
  }

  const lines = fails.filter((f) => HEADER_LINES[f.id]).map((f) => HEADER_LINES[f.id]);
  $('#fixsec').hidden = !lines.length;
  if (lines.length) {
    $('#fixintro').textContent = `${lines.length} of the issues above are missing response headers. On Netlify, add this to netlify.toml and redeploy. If the site loads third-party scripts, fonts or APIs, allow them in the Content-Security-Policy first.`;
    $('#fixcode').textContent = ['[[headers]]', '  for = "/*"', '  [headers.values]', ...lines.map(([k, v]) => `    ${k} = "${v}"`)].join('\n');
  }

  $('#notesec').hidden = !infos.length;
  const notes = $('#infos');
  notes.replaceChildren();
  for (const n of infos) {
    const b = el('div', 'group');
    b.append(el('div', 'gname', n.title));
    if (n.detail) b.append(el('p', '', n.detail));
    notes.append(b);
  }

  const s = r.stats;
  $('#method').textContent = `sitevite reloaded the page and recorded its network traffic (${s.requests} requests across ${s.hosts} host${s.hosts > 1 ? 's' : ''}), then inspected the page, read ${s.scripts} script file${s.scripts === 1 ? '' : 's'}, replayed ${s.apiCalls} API call${s.apiCalls === 1 ? '' : 's'} without credentials, and probed ${s.probes} common file paths for exposure. Nothing was changed on the site.`;
}

function plainText() {
  const r = report;
  const lines = [copy.headline, r.origin, `Score: ${r.score}/100 (${r.label})`, '', copy.summary, '', copy.strengths, '', 'What went wrong:'];
  r.findings.filter((f) => f.status === 'fail').sort((a, b) => ORDER[a.sev] - ORDER[b.sev]).forEach((f) => {
    lines.push('', `[${f.sev.toUpperCase()}] ${f.title}`, copy.issues[f.id] || f.detail, `Fix: ${f.fix}`);
  });
  return lines.filter((l) => l !== undefined).join('\n');
}

async function generate(force) {
  const key = `sv:ai:${report.origin}`;
  const cached = (await chrome.storage.local.get(key))[key];
  if (!force && cached?.scannedAt === report.scannedAt) {
    copy = cached.copy;
    renderCopy();
    $('#aistate').textContent = 'Plain-English summary written by AI from the scan results. The findings themselves come straight from the scan.';
    return;
  }
  $('#regen').disabled = true;
  $('#aistate').textContent = 'Writing the plain-English summary with a free AI service...';
  try {
    copy = await askAi(report);
    await chrome.storage.local.set({ [key]: { scannedAt: report.scannedAt, copy } });
    $('#aistate').textContent = 'Plain-English summary written by AI from the scan results. The findings themselves come straight from the scan.';
  } catch (e) {
    copy = fallbackCopy(report);
    $('#aistate').textContent = `AI summary unavailable (${e.name === 'AbortError' ? 'it took too long' : e.message}). Showing an automatic summary instead.`;
  }
  renderCopy();
  $('#regen').disabled = false;
}

async function init() {
  const origin = new URLSearchParams(location.search).get('origin');
  const key = `sv:last:${origin}`;
  report = origin ? (await chrome.storage.local.get(key))[key] : null;
  if (!report) { $('#empty').hidden = false; return; }

  $('#doc').hidden = false;
  document.title = `Security report - ${new URL(report.origin).host}`;
  copy = fallbackCopy(report);
  renderStatic(report);
  renderCopy();

  $('#print').addEventListener('click', () => window.print());
  $('#copy').addEventListener('click', async () => { await navigator.clipboard.writeText(plainText()); flash($('#copy'), 'Copied'); });
  $('#copyfix').addEventListener('click', async () => { await navigator.clipboard.writeText($('#fixcode').textContent); flash($('#copyfix'), 'Copied'); });
  $('#regen').addEventListener('click', () => generate(true));

  generate(false);
}

init();
