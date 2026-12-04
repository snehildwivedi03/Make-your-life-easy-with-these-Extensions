const $ = (s) => document.querySelector(s);
const ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

let tab = null;
let origin = '';
let hostname = '';
let report = null;

function setRunning(running) {
  $('#scan').disabled = running;
  $('#scan').textContent = running ? 'Scanning...' : (report ? 'Scan again' : 'Run scan');
  $('#status').hidden = !running;
}

function showError(msg) {
  $('#error').hidden = !msg;
  $('#error').textContent = msg || '';
}

function row(f) {
  const d = el('details', f.sev);
  const s = el('summary');
  s.append(el('span', `sev ${f.status === 'pass' ? 'pass' : f.sev}`, f.status === 'pass' ? 'pass' : f.sev), el('span', '', f.title));
  d.append(s);
  if (f.detail || f.fix) {
    const b = el('div', 'body');
    if (f.detail) b.append(el('p', '', f.detail));
    if (f.fix) b.append(el('p', 'fix', `Fix: ${f.fix}`));
    if (f.repro) {
      const r = el('div', 'repro');
      r.append(el('div', 'where', f.repro.where || (f.repro.cmd ? 'Run in PowerShell (Windows 10+) or any terminal with curl' : 'How to reproduce')));
      if (f.repro.cmd) {
        r.append(el('pre', '', f.repro.cmd));
        const cp = el('button', '', 'Copy command');
        cp.type = 'button';
        cp.addEventListener('click', async (e) => {
          e.preventDefault();
          await navigator.clipboard.writeText(f.repro.cmd);
          cp.textContent = 'Copied';
          setTimeout(() => { cp.textContent = 'Copy command'; }, 1200);
        });
        r.append(cp);
      }
      r.append(el('p', 'expect', `Look for: ${f.repro.expect}`));
      b.append(r);
    }
    d.append(b);
  }
  return d;
}

function fill(sel, items, emptyText) {
  const box = $(sel);
  box.replaceChildren();
  if (!items.length) box.append(el('div', 'empty', emptyText));
  items.forEach((f) => box.append(row(f)));
}

function render(r) {
  report = r;
  $('#result').hidden = false;
  $('#score').textContent = r.score;
  $('#verdict').textContent = r.label;
  $('#cap').textContent = r.cap || '';
  const when = new Date(r.scannedAt).toLocaleString();
  $('#stats').textContent = `${r.stats.requests} requests, ${r.stats.hosts} hosts, ${r.stats.probes} paths probed. ${when}`;

  const cats = $('#cats');
  cats.replaceChildren();
  for (const c of r.categories) {
    const w = el('div', 'cat');
    w.append(el('span', 'name', c.name), el('span', 'loss', c.loss ? `-${c.loss}` : 'clean'));
    const track = el('div', 'track');
    const bar = el('div');
    bar.style.width = `${Math.max(0, 100 - Math.min(100, c.loss * 3))}%`;
    track.append(bar);
    w.append(track);
    cats.append(w);
  }

  const fails = r.findings.filter((f) => f.status === 'fail').sort((a, b) => ORDER[a.sev] - ORDER[b.sev]);
  const sum = $('#summary');
  sum.replaceChildren();
  if (!fails.length) sum.append(el('div', 'empty', 'Nothing lost any points.'));
  for (const f of [...fails].sort((a, b) => b.points - a.points)) {
    const w = el('div', 'sum');
    const t = el('div');
    t.append(el('div', '', f.title), el('div', 'sub', f.detail));
    w.append(el('span', 'pts', `-${f.points}`), t);
    sum.append(w);
  }
  fill('#fails', fails, 'No issues found.');
  fill('#infos', r.findings.filter((f) => f.status === 'info'), 'Nothing to note.');
  fill('#passes', r.findings.filter((f) => f.status === 'pass'), 'Nothing passed.');
  $('#scan').textContent = 'Scan again';
}

async function loadSaved() {
  const key = `sv:last:${origin}`;
  const saved = (await chrome.storage.local.get(key))[key];
  if (saved) render(saved);
}

function onProgress(p) {
  if (!p || p.origin !== origin) return;
  if (p.done) {
    setRunning(false);
    if (p.error) showError(p.error);
    else loadSaved();
    return;
  }
  setRunning(true);
  $('#step').textContent = p.step;
  $('#barfill').style.width = `${p.pct}%`;
}

async function startScan() {
  showError('');
  const granted = await chrome.permissions.request({
    origins: [`https://${hostname}/*`, `http://${hostname}/*`]
  });
  if (!granted) { showError('Permission to inspect this site was denied.'); return; }
  setRunning(true);
  $('#step').textContent = 'Starting';
  $('#barfill').style.width = '2%';
  const res = await chrome.runtime.sendMessage({ type: 'scan', tabId: tab.id, url: tab.url });
  if (!res?.ok) { setRunning(false); showError(res?.error || 'Could not start the scan.'); }
}

function textReport(r) {
  const lines = [`sitevite report for ${r.origin}`, `Score: ${r.score}/100 (${r.label})`, ''];
  for (const c of r.categories) lines.push(`${c.name}: -${c.loss}`);
  lines.push('', 'Issues:');
  r.findings.filter((f) => f.status === 'fail').sort((a, b) => ORDER[a.sev] - ORDER[b.sev]).forEach((f) => {
    lines.push(`[${f.sev.toUpperCase()}] -${f.points} ${f.title}`, `  ${f.detail}`, `  Fix: ${f.fix}`);
    if (f.repro?.cmd) lines.push('  Reproduce:', ...f.repro.cmd.split('\n').map((l) => `    ${l}`), `  Look for: ${f.repro.expect}`);
  });
  return lines.join('\n');
}

async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url = null;
  try { url = new URL(tab?.url); } catch { /* no url */ }
  if (!url || !/^https?:$/.test(url.protocol)) {
    $('#origin').textContent = 'Open a website tab to scan it.';
    $('#scan').disabled = true;
    return;
  }
  origin = url.origin;
  hostname = url.hostname;
  $('#origin').textContent = origin;

  $('#scan').addEventListener('click', startScan);
  $('#open').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL(`report.html?origin=${encodeURIComponent(origin)}`) });
  });
  $('#copy').addEventListener('click', async () => {
    await navigator.clipboard.writeText(textReport(report));
    $('#copy').textContent = 'Copied';
    setTimeout(() => { $('#copy').textContent = 'Copy report'; }, 1200);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes['sv:progress']) onProgress(changes['sv:progress'].newValue);
  });

  await loadSaved();
  const p = (await chrome.storage.session.get('sv:progress'))['sv:progress'];
  if (p && !p.done && Date.now() - p.t < 120000) onProgress(p);
  else setRunning(false);
}

init();
