(() => {
  const host = document.getElementById('ads-task-filler');
  const root = host && host.shadowRoot;
  if (!root) return;

  const STATE = 'Active';
  const STORY_TYPES = ['User Story', 'Product Backlog Item'];
  const AC_FIELD = 'Microsoft.VSTS.Common.AcceptanceCriteria';
  const BATCH = 200;
  const CONCURRENCY = 2;
  const DAY = 86400000;
  const REL_PARENT = 'System.LinkTypes.Hierarchy-Reverse';
  const REL_CHILD = 'System.LinkTypes.Hierarchy-Forward';
  const LEVELS = ['Parent', 'Grandparent', 'Great-grandparent'];
  const MAX_DEPTH = 4;
  const MAX_NODES = 150;
  // Draft higher levels first so a drafted parent can inform its children.
  const TIER = { Epic: 0, Feature: 1, 'User Story': 2, 'Product Backlog Item': 2, Bug: 2, Task: 3 };
  const WEB_MAX = 10;
  const RESCHEDULE_DAYS = 2;
  const START_MINUTES = [9 * 60, 12 * 60 - 1];
  const END_MINUTES = [16 * 60, 19 * 60 - 1];
  const HEADER = 'You write concise Azure DevOps work item content for a software engineer. Use plain, specific, professional English with correct grammar. Do not invent systems, numbers, names or facts that the input does not imply. No filler. A work item may list its parent and child items: keep the content consistent with that hierarchy, but do not copy the parent text.';
  const STATE_LABEL = { queued: 'Queued', drafting: 'Drafting', ready: 'Ready', failed: 'Failed', done: 'Done', stopped: 'Stopped', context: 'Context' };

  let rows = [];
  let results = [];
  let busy = false;
  let scanning = false;
  let cancelled = false;
  let apiError = '';
  let resetDates = true;
  let filter = { type: 'all', status: 'all', q: '' };

  const B = (name) => root.querySelector(`[data-b=${name}]`);
  const norm = (s) => (s || '').toLowerCase().replace(/[^a-z]/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const ul = (lines) => `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
  const strip = (html) => (html ? (new DOMParser().parseFromString(html, 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  function context() {
    const seg = location.pathname.split('/').filter(Boolean);
    const isDev = location.hostname === 'dev.azure.com';
    const orgBase = isDev ? `${location.origin}/${seg.shift()}` : location.origin;
    const project = seg[0] && !seg[0].startsWith('_') ? decodeURIComponent(seg[0]) : null;
    return { orgBase, project };
  }

  async function ado(path, { method = 'GET', body, type = 'application/json', project } = {}) {
    const ctx = context();
    const proj = project || ctx.project;
    const base = proj ? `${ctx.orgBase}/${encodeURIComponent(proj)}` : ctx.orgBase;
    const res = await fetch(`${base}/_apis/${path}`, {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': type },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Azure DevOps ${res.status} ${res.statusText}`);
    return res.json();
  }

  async function fetchMyItems() {
    const { project } = context();
    const query = `SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me AND [System.State] = '${STATE}'${project ? ' AND [System.TeamProject] = @project' : ''} ORDER BY [System.ChangedDate] DESC`;
    const { workItems } = await ado('wit/wiql?api-version=7.1', { method: 'POST', body: { query } });
    return fetchBatch(workItems.map((w) => w.id), true);
  }

  async function fetchBatch(ids, expand) {
    const out = [];
    for (let i = 0; i < ids.length; i += BATCH) {
      const body = { ids: ids.slice(i, i + BATCH) };
      if (expand) body.$expand = 'Relations';
      const { value } = await ado('wit/workitemsbatch?api-version=7.1', { method: 'POST', body });
      out.push(...value);
    }
    return out;
  }

  const relIds = (item, rel) => (item.relations || []).filter((r) => r.rel === rel).map((r) => Number(r.url.split('/').pop()));
  const tierOf = (item) => TIER[item.fields['System.WorkItemType']] ?? 2;

  // Same format and locale as the ADS date picker, e.g. "12/1/2026 9:00 AM".
  const fmt = (d) => d.toLocaleString('en-US', { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).replace(',', '').replace(/\u202f/g, ' ');
  const atMinute = (d, m) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m);
  const randomBetween = ([lo, hi]) => lo + Math.floor(Math.random() * (hi - lo + 1));

  // Planned dates are custom fields, so find them by name; derive the start key from the end key when the start is empty.
  function plannedKeys(fields) {
    const find = (suffix) => Object.keys(fields).find((k) => norm(k).endsWith(suffix));
    const endKey = find('plannedenddate');
    const startKey = find('plannedstartdate') || (endKey && endKey.replace(/end/i, (m) => (m === 'END' ? 'START' : m[0] === 'E' ? 'Start' : 'start')));
    return { startKey, endKey };
  }

  // When the planned end has passed, propose today through two days later with random times.
  function overdueDates(fields) {
    const { startKey, endKey } = plannedKeys(fields);
    const oldEnd = endKey ? new Date(fields[endKey]) : null;
    if (!oldEnd || isNaN(oldEnd) || oldEnd >= new Date()) return null;
    const now = new Date();
    const later = new Date(now.getFullYear(), now.getMonth(), now.getDate() + RESCHEDULE_DAYS);
    return { startKey, endKey, oldEnd, start: atMinute(now, randomBetween(START_MINUTES)), end: atMinute(later, randomBetween(END_MINUTES)) };
  }

  // Climb to the parents of every item, then walk down through all children, grandchildren and so on.
  async function loadTree(items) {
    const byId = new Map(items.map((i) => [i.id, i]));
    let frontier = items;
    for (let d = 0; d < LEVELS.length && !cancelled; d++) {
      const need = [...new Set(frontier.flatMap((i) => relIds(i, REL_PARENT)))].filter((id) => !byId.has(id));
      if (!need.length) break;
      frontier = await fetchBatch(need, true);
      frontier.forEach((p) => byId.set(p.id, p));
    }
    frontier = items;
    for (let d = 0; d < MAX_DEPTH && byId.size < MAX_NODES && !cancelled; d++) {
      const need = [...new Set(frontier.flatMap((i) => relIds(i, REL_CHILD)))].filter((id) => !byId.has(id));
      if (!need.length) break;
      frontier = await fetchBatch(need, true);
      frontier.forEach((c) => byId.set(c.id, c));
    }
    const children = new Map();
    for (const n of byId.values()) {
      const kids = [...new Set(relIds(n, REL_CHILD).filter((id) => byId.has(id)))].sort((a, b) => a - b);
      if (kids.length) children.set(n.id, kids);
    }
    const order = [];
    const seen = new Set();
    const visit = (id, depth) => {
      if (seen.has(id)) return;
      seen.add(id);
      order.push({ id, depth });
      (children.get(id) || []).forEach((c) => visit(c, depth + 1));
    };
    [...byId.values()]
      .filter((n) => !byId.has(relIds(n, REL_PARENT)[0]))
      .map((n) => n.id)
      .sort((a, b) => a - b)
      .forEach((id) => visit(id, 0));
    byId.forEach((_, id) => visit(id, 0));
    return { byId, children, order };
  }

  function hierarchyContext(item, tree, generated) {
    const { byId, children } = tree;
    const kind = (n) => `${n.fields['System.WorkItemType']} "${n.fields['System.Title']}"`;
    const describe = (n) => {
      const d = strip(n.fields['System.Description']) || generated.get(n.id) || '';
      return `${n.fields['System.WorkItemType']} #${n.id} "${n.fields['System.Title']}"${d ? ` - ${d.slice(0, 300)}` : ''}`;
    };
    const lines = [];
    let cur = item;
    for (const label of LEVELS) {
      const parent = byId.get(relIds(cur, REL_PARENT)[0]);
      if (!parent) break;
      lines.push(`${label}: ${describe(parent)}`);
      cur = parent;
    }
    const kids = (children.get(item.id) || []).map((id) => byId.get(id)).slice(0, 8);
    if (kids.length) {
      const text = kids.map((k) => {
        const sub = (children.get(k.id) || []).map((id) => byId.get(id)).slice(0, 5);
        return kind(k) + (sub.length ? ` (with ${sub.map(kind).join('; ')})` : '');
      });
      lines.push(`Children: ${text.join('; ')}`);
    }
    return lines;
  }

  async function recentComments(item) {
    try {
      const { comments } = await ado(`wit/workItems/${item.id}/comments?$top=5&order=desc&api-version=7.1-preview.4`, { project: item.fields['System.TeamProject'] });
      return comments.map((c) => strip(c.text)).filter(Boolean);
    } catch {
      return [];
    }
  }

  // Planned start/end are custom fields, so match them by name.
  function schedule(fields) {
    const find = (suffix) => {
      const key = Object.keys(fields).find((k) => norm(k).endsWith(suffix));
      return key ? new Date(fields[key]) : null;
    };
    const start = find('plannedstartdate');
    const end = find('plannedenddate');
    if (!start || !end || isNaN(start) || isNaN(end)) return null;
    const total = Math.max(1, Math.round((end - start) / DAY));
    const elapsed = Math.min(total, Math.max(0, Math.round((Date.now() - start) / DAY)));
    return { total, elapsed };
  }

  function buildBrief(item, sched, existing, hierarchy, resched) {
    const f = item.fields;
    const desc = strip(f['System.Description']);
    const lines = [`Work item type: ${f['System.WorkItemType']}`, `Title: ${f['System.Title']}`];
    if (desc) lines.push(`Existing description: ${desc.slice(0, 1500)}`);
    lines.push(...hierarchy);
    if (sched) lines.push(`Schedule: ${sched.total} day(s) planned, ${sched.elapsed} day(s) elapsed. Today is ${new Date().toDateString()}.`);
    if (resched) lines.push(`The previous planned end date (${fmt(resched.oldEnd)}) has passed, so the work is rescheduled to ${fmt(resched.start)} - ${fmt(resched.end)}. Mention the new target date.`);
    if (existing.length) lines.push(`Existing discussion (do not repeat): ${existing.join(' | ')}`);
    return lines.join('\n');
  }

  function keysSpec(needs) {
    const keys = [];
    if (needs.description) keys.push('"description": {"summary": "one or two short sentences, max 2 lines", "points": ["max 5 short bullet points"]}');
    if (needs.acceptance) keys.push('"acceptance_criteria": ["exactly 4 testable criteria, one short sentence each"]');
    if (needs.comment) keys.push('"comment": ["2 to 3 short first-person lines for ONE new progress comment: what was done so far and what is left, matching the description (or the one you write) and how far along the schedule is, each under 25 words, different from the existing discussion"]');
    return keys.join(', ');
  }

  const parseJson = (t) => JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));

  const askGemini = (prompt) =>
    new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: 'gemini', prompt }, (r) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!r || r.error) return reject(new Error(r ? r.error : 'No response'));
        resolve(r.text);
      });
    });

  // Free-tier Gemini keys hit rate limits quickly, so wait and retry.
  async function askWithRetry(prompt) {
    for (let attempt = 1; ; attempt++) {
      if (cancelled) throw new Error('Stopped');
      try {
        return await askGemini(prompt);
      } catch (e) {
        if (attempt >= 3 || !/quota|rate|429|exhausted|overloaded|unavailable|demand|503|busy/i.test(e.message)) throw e;
        await sleep(15000 * attempt);
      }
    }
  }

  function cleanResult(g, needs) {
    const out = {};
    if (needs.description && g.description) {
      out.description = { summary: String(g.description.summary || '').slice(0, 240), points: (g.description.points || []).slice(0, 5).map(String) };
    }
    if (needs.acceptance && Array.isArray(g.acceptance_criteria)) out.acceptance = g.acceptance_criteria.slice(0, 4).map(String);
    if (needs.comment && Array.isArray(g.comment)) out.comment = g.comment.slice(0, 3).map(String);
    return out;
  }

  const setStatus = (t) => (B('status').textContent = t);
  const updateApply = () => {
    const n = results.filter((r) => r.on && r.state === 'ready').length;
    B('apply').disabled = busy || !n;
    B('apply').textContent = n ? `Apply selected (${n})` : 'Apply selected';
    refreshWeb();
    B('filters').hidden = !results.length;
  };
  const setBusy = (value) => {
    busy = value;
    root.querySelector('.bulkpane').classList.toggle('busy', value);
    updateApply();
  };

  function section(parent, label, lines) {
    parent.append(el('b', '', label));
    const list = el('ul');
    lines.forEach((l) => list.append(el('li', '', l)));
    parent.append(list);
  }

  function itemNode(r) {
    const details = el('details', `item ${r.state}`);
    details.style.marginLeft = `${r.depth * 14}px`;
    details.hidden = !matches(r);
    const summary = el('summary');
    if (r.state === 'context') {
      summary.append(el('span', 'cbspace'));
    } else {
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = r.on && r.state === 'ready';
      cb.disabled = r.state !== 'ready';
      cb.onclick = (e) => e.stopPropagation();
      cb.onchange = () => {
        r.on = cb.checked;
        updateApply();
      };
      summary.append(cb);
    }
    const st = el('span', 'st');
    if (r.state === 'drafting') st.append(el('span', 'mini'));
    st.append(STATE_LABEL[r.state]);
    summary.append(el('span', 'tag', r.type));
    if (r.overdue) summary.append(el('span', 'tag warn', 'Overdue'));
    summary.append(el('span', 'ititle', `#${r.id} ${r.title}`), st);
    const gen = el('div', 'gen');
    if (r.state === 'context') gen.append(el('div', '', 'Not part of your scan. Used only as context for its parent and children.'));
    if (r.state === 'queued') gen.append(el('div', '', 'Waiting to be drafted.'));
    if (r.error) gen.append(el('div', 'err', r.error));
    if (r.gen.description) section(gen, 'Description', [r.gen.description.summary, ...r.gen.description.points]);
    if (r.gen.acceptance) section(gen, 'Acceptance criteria', r.gen.acceptance);
    if (r.gen.comment) section(gen, 'Comment', r.gen.comment);
    if (r.newDates) section(gen, 'Planned dates', [`Start: ${fmt(r.newDates.start)}`, `End: ${fmt(r.newDates.end)} (was ${fmt(r.newDates.oldEnd)})`]);
    details.append(summary, gen);
    return details;
  }

  function refreshRow(r) {
    if (!r.node) return;
    const node = itemNode(r);
    r.node.replaceWith(node);
    r.node = node;
  }

  function matches(r) {
    if (r.state === 'context') return filter.type === 'all' && filter.status === 'all' && !filter.q;
    if (filter.type !== 'all' && r.type !== filter.type) return false;
    if (filter.status === 'ready' && r.state !== 'ready') return false;
    if (filter.status === 'failed' && r.state !== 'failed') return false;
    if (filter.status === 'overdue' && !r.overdue) return false;
    if (filter.status === 'selected' && !(r.on && r.state === 'ready')) return false;
    return !filter.q || `#${r.id} ${r.title}`.toLowerCase().includes(filter.q);
  }

  function applyFilter() {
    rows.forEach((r) => r.node && (r.node.hidden = !matches(r)));
    B('fcount').textContent = `${results.filter(matches).length} of ${results.length} shown`;
  }

  function buildTypeOptions() {
    const types = [...new Set(results.map((r) => r.type))];
    B('ftype').replaceChildren(new Option('All types', 'all'), ...types.map((t) => new Option(t, t)));
    B('ftype').value = filter.type;
  }

  function render() {
    rows.forEach((r) => (r.node = itemNode(r)));
    B('list').replaceChildren(...rows.map((r) => r.node));
    applyFilter();
    updateApply();
  }

  function makeEntry(item, depth) {
    const f = item.fields;
    const isStory = STORY_TYPES.includes(f['System.WorkItemType']);
    const hasDesc = !!strip(f['System.Description']);
    const hasAc = !!strip(f[AC_FIELD]);
    const newDates = overdueDates(f);
    return {
      id: item.id,
      item,
      depth,
      title: f['System.Title'],
      type: f['System.WorkItemType'],
      project: f['System.TeamProject'],
      isStory,
      needs: { description: !hasDesc, acceptance: isStory ? !hasAc : !hasDesc, comment: true },
      state: 'queued',
      overdue: !!newDates,
      newDates: resetDates ? newDates : null,
      on: false,
      gen: {},
    };
  }

  const contextRow = (n, depth) => ({ id: n.id, depth, title: n.fields['System.Title'], type: n.fields['System.WorkItemType'], state: 'context', gen: {} });

  async function draft(r, tree, generated) {
    const finish = (patch) => {
      Object.assign(r, patch);
      refreshRow(r);
    };
    finish({ state: 'drafting' });
    const sched = r.newDates ? { total: RESCHEDULE_DAYS, elapsed: 0 } : schedule(r.item.fields);
    r.brief = buildBrief(r.item, sched, await recentComments(r.item), hierarchyContext(r.item, tree, generated), r.newDates);
    r.keys = keysSpec(r.needs);
    let text;
    try {
      // After the first API failure the rest are skipped so the Gemini website fallback can take them in one go.
      if (apiError) throw new Error(apiError);
      text = await askWithRetry(`${HEADER}\n${r.brief}\nReturn only JSON with these keys: {${r.keys}}`);
    } catch (e) {
      if (cancelled) return finish({ state: 'stopped' });
      apiError = e.message;
      return finish({ error: e.message, state: 'failed', on: false });
    }
    try {
      const gen = cleanResult(parseJson(text), r.needs);
      if (!Object.keys(gen).length) throw new Error('Gemini returned nothing usable.');
      if (gen.description) generated.set(r.id, [gen.description.summary, ...gen.description.points].join(' '));
      finish({ gen, state: 'ready', on: false });
    } catch (e) {
      finish({ error: e.message, state: 'failed', on: false });
    }
  }

  async function scan() {
    scanning = true;
    cancelled = false;
    apiError = '';
    resetDates = B('resetdates').checked;
    B('resetdates').disabled = true;
    filter = { type: 'all', status: 'all', q: '' };
    B('fstatus').value = 'all';
    B('fsearch').value = '';
    rows = [];
    results = [];
    B('list').replaceChildren();
    B('scan').textContent = 'Stop scan';
    B('scan').classList.add('stop');
    setBusy(true);
    try {
      setStatus('Loading your active items...');
      const items = await fetchMyItems();
      if (!items.length) return setStatus('No active work items are assigned to you.');
      setStatus('Mapping parents and children...');
      const tree = await loadTree(items).catch(() => ({
        byId: new Map(items.map((i) => [i.id, i])),
        children: new Map(),
        order: items.map((i) => ({ id: i.id, depth: 0 })),
      }));
      if (cancelled) return setStatus('Scan stopped.');
      const scoped = new Set(items.map((i) => i.id));
      rows = tree.order.map(({ id, depth }) => (scoped.has(id) ? makeEntry(tree.byId.get(id), depth) : contextRow(tree.byId.get(id), depth)));
      results = rows.filter((r) => r.state !== 'context');
      buildTypeOptions();
      render();
      const generated = new Map();
      let finished = 0;
      for (const tier of [...new Set(results.map((r) => tierOf(r.item)))].sort((a, b) => a - b)) {
        const queue = results.filter((r) => tierOf(r.item) === tier);
        let next = 0;
        const worker = async () => {
          while (!cancelled && next < queue.length) {
            await draft(queue[next++], tree, generated);
            setStatus(`Drafted ${++finished} of ${results.length}...`);
            if (!apiError) await sleep(500);
          }
        };
        await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      }
      results.filter((r) => r.state === 'queued').forEach((r) => {
        r.state = 'stopped';
        refreshRow(r);
      });
      const ready = results.filter((r) => r.state === 'ready').length;
      if (cancelled) setStatus(`Scan stopped. ${ready} draft(s) ready.`);
      else if (apiError) setStatus(`Gemini API failed: ${apiError}`);
      else setStatus(`Review the drafts, then press Apply. ${ready} draft(s) ready.`);
    } catch (e) {
      setStatus(e.message);
    } finally {
      scanning = false;
      B('resetdates').disabled = false;
      B('scan').textContent = 'Scan my items';
      B('scan').classList.remove('stop');
      setBusy(false);
    }
  }

  const canWeb = (r) => r.state === 'failed' && r.brief && !Object.keys(r.gen).length;

  function refreshWeb() {
    const n = results.filter(canWeb).length;
    B('webbox').hidden = busy || !n;
    B('webmsg').textContent = `${n} item(s) could not be drafted by the API. Draft them with the Gemini website instead.`;
  }

  B('web').onclick = async () => {
    const batch = results.filter(canWeb).slice(0, WEB_MAX);
    const blocks = batch.map((r) => `### ID ${r.id}\n${r.brief}\nKeys for this ID: {${r.keys}}`);
    const prompt = `${HEADER}\n\nBelow are ${batch.length} work items. Return ONLY one JSON object whose keys are the item IDs (as strings) and whose values follow that item's keys.\n\n${blocks.join('\n\n')}`;
    B('prompt').value = prompt;
    B('webstep').hidden = false;
    B('webstep').scrollIntoView({ block: 'nearest' });
    try {
      await navigator.clipboard.writeText(prompt);
      setStatus('Prompt copied. Paste it into Gemini, then paste its reply below.');
    } catch {
      B('prompt').select();
      setStatus('Copy the prompt below, paste it into Gemini, then paste its reply.');
    }
    window.open('https://gemini.google.com/app', '_blank', 'noopener');
  };

  B('usereply').onclick = () => {
    let reply;
    try {
      reply = parseJson(B('reply').value);
    } catch {
      setStatus("Couldn't read that reply. Copy Gemini's full JSON reply.");
      return;
    }
    let loaded = 0;
    for (const r of results.filter(canWeb)) {
      const gen = reply[String(r.id)] ? cleanResult(reply[String(r.id)], r.needs) : {};
      if (!Object.keys(gen).length) continue;
      Object.assign(r, { gen, error: null, state: 'ready', on: false });
      loaded++;
    }
    B('reply').value = '';
    B('webstep').hidden = true;
    render();
    setStatus(`Loaded ${loaded} draft(s) from Gemini. Review them, then press Apply.`);
  };

  async function apply() {
    const chosen = results.filter((r) => r.on && r.state === 'ready');
    B('scan').disabled = true;
    setBusy(true);
    let ok = 0;
    for (const [i, r] of chosen.entries()) {
      setStatus(`Updating ${i + 1} of ${chosen.length}...`);
      try {
        const ops = [];
        const g = r.gen;
        if (r.newDates) {
          const nd = r.newDates;
          ops.push({ op: 'add', path: `/fields/${nd.startKey}`, value: nd.start.toISOString() }, { op: 'add', path: `/fields/${nd.endKey}`, value: nd.end.toISOString() });
        }
        if (g.description) {
          let html = `<div>${esc(g.description.summary)}</div>${ul(g.description.points)}`;
          if (!r.isStory && g.acceptance) html += `<div><b>Acceptance criteria</b></div>${ul(g.acceptance)}`;
          ops.push({ op: 'add', path: '/fields/System.Description', value: html });
        }
        if (r.isStory && g.acceptance) ops.push({ op: 'add', path: `/fields/${AC_FIELD}`, value: ul(g.acceptance) });
        if (ops.length) await ado(`wit/workitems/${r.id}?api-version=7.1`, { method: 'PATCH', type: 'application/json-patch+json', body: ops, project: r.project });
        if (g.comment) await ado(`wit/workItems/${r.id}/comments?api-version=7.1-preview.4`, { method: 'POST', body: { text: ul(g.comment) }, project: r.project });
        r.state = 'done';
        ok++;
      } catch (e) {
        Object.assign(r, { error: e.message, state: 'failed', on: false });
      }
    }
    setStatus(`Updated ${ok} of ${chosen.length} item(s). Refresh the page to see the changes.`);
    B('scan').disabled = false;
    setBusy(false);
    render();
  }

  B('delkey').onclick = async () => {
    const { geminiKey } = await chrome.storage.local.get('geminiKey');
    await chrome.storage.local.remove('geminiKey');
    setStatus(geminiKey ? 'Saved API key deleted. The key in .env is still used.' : 'No saved API key. The key is read from the .env file.');
  };
  B('testkey').onclick = async () => {
    setStatus('Testing key...');
    const started = Date.now();
    try {
      const text = await askGemini('Reply with JSON {"ok": true}');
      setStatus(`Key works (${((Date.now() - started) / 1000).toFixed(1)}s). Reply: ${text.slice(0, 60)}`);
    } catch (e) {
      setStatus(`Key test failed: ${e.message}`);
    }
  };
  B('scan').onclick = () => {
    if (scanning) {
      cancelled = true;
      setStatus('Stopping...');
    } else {
      scan();
    }
  };
  B('ftype').onchange = () => {
    filter.type = B('ftype').value;
    applyFilter();
  };
  B('fstatus').onchange = () => {
    filter.status = B('fstatus').value;
    applyFilter();
  };
  B('fsearch').oninput = () => {
    filter.q = B('fsearch').value.trim().toLowerCase();
    applyFilter();
  };
  B('selshown').onclick = () => {
    results.filter((r) => r.state === 'ready' && matches(r)).forEach((r) => (r.on = true));
    render();
  };
  B('selnone').onclick = () => {
    results.forEach((r) => (r.on = false));
    render();
  };
  B('apply').onclick = apply;
})();
