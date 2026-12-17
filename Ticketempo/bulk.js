(() => {
  const host = document.getElementById('ads-task-filler');
  const root = host && host.shadowRoot;
  if (!root) return;

  const STATE = 'Active';
  const STORY_TYPES = ['User Story', 'Product Backlog Item'];
  const TYPE_CHOICES = ['Task', 'User Story', 'Feature', 'Bug', 'Epic'];
  const AC_FIELD = 'Microsoft.VSTS.Common.AcceptanceCriteria';
  const SIMPLE_TAGS = new Set(['div', 'p', 'br', 'b', 'i', 'u', 'em', 'strong', 'span', 'ul', 'ol', 'li']);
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
  // The standard existing text is judged against; it only gets rewritten when it clearly falls short.
  const IDEAL = [
    'Standard for a good description and acceptance criteria (judge the existing text against it):',
    '- Description: a 1-2 line summary of the work, then 3 to 5 points. Each point is a short action phrase or "Label: one concise sentence".',
    '- Acceptance criteria: 3 to 5 testable points, each a short sentence or "Label: one concise sentence".',
    '- Both describe only the work: no people, @mentions, teams or sign-off steps. Correct grammar, specific, not lengthy.',
    'Ideal description example: summary "Research Splunk integration documentation to build a foundational understanding of the tool for VGS logging." with points "Review official architecture and configuration documentation"; "Analyze logging requirements and baseline mechanisms"; "Formulate a detailed execution plan for ingestion and validation".',
    'Ideal acceptance criteria example: "Documentation review is fully completed."; "Implementation challenges are discussed and documented."; "A clear execution plan for tool implementation is created."',
    'Ideal labelled example: "Token retrieval: the runtime fetches a valid access token before sending telemetry."; "Gateway auth: the gateway accepts valid tokens and rejects missing or invalid ones."',
    'If the existing text already meets this standard, set fits to true and change nothing. Only when it clearly does not, set fits to false and rewrite it, keeping the same intent and facts.',
  ].join('\n');
  const RESCHEDULE_DAYS = 2;
  const START_MINUTES = [9 * 60, 12 * 60 - 1];
  const END_MINUTES = [16 * 60, 19 * 60 - 1];
  const HEADER = 'You write concise Azure DevOps work item content for a software engineer. Use plain, specific, professional English with correct grammar. Do not invent systems, numbers, names or facts that the input does not imply. No filler. A work item may list its parent and child items: keep the content consistent with that hierarchy, but do not copy the parent text. The description and acceptance criteria describe only the work itself: never mention or name any person, @mention, team, manager or reviewer, and never write steps such as "consult with" or "get sign-off from" someone. Use correct tenses: finished work in the past tense, ongoing work in the present continuous, and pending work in the future tense or as a to-do item; never mix tenses within one point.';
  const STATE_LABEL = { queued: 'Queued', drafting: 'Drafting', ready: 'Ready', failed: 'Failed', done: 'Done', stopped: 'Stopped', skipped: 'Skipped', context: 'Context' };

  let rows = [];
  let results = [];
  let busy = false;
  let scanning = false;
  let cancelled = false;
  let apiError = '';
  let me = null;
  let opts = { ids: [], types: new Set(['Task']), polish: true, polishDesc: true, fill: true, newComment: false, reset: true };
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

  // Comments are HTML; keep line breaks so the model sees the layout, and rebuild simple HTML on the way back.
  function commentText(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
    doc.querySelectorAll('div,p,li').forEach((n) => n.append('\n'));
    return (doc.body.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  }
  // Description and acceptance criteria with links, images or tables are not rewritten, as a plain-text rewrite would lose them.
  const isSimpleHtml = (html) => [...html.matchAll(/<\/?([a-z0-9]+)/gi)].every((m) => SIMPLE_TAGS.has(m[1].toLowerCase()));
  const sameText = (a, b) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

  // The target format: a list of 2 to 5 bullets and nothing else (typed "- " lines count too).
  function isBulleted(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const items = doc.querySelectorAll('li').length;
    doc.querySelectorAll('ul,ol').forEach((l) => l.remove());
    if (items) return items >= 2 && items <= 5 && !(doc.body.textContent || '').trim();
    const lines = commentText(html).split('\n').filter(Boolean);
    return lines.length >= 2 && lines.length <= 5 && lines.every((l) => /^[-*\u2022]\s/.test(l));
  }

  function context() {
    const seg = location.pathname.split('/').filter(Boolean);
    const isDev = location.hostname === 'dev.azure.com';
    const orgBase = isDev ? `${location.origin}/${seg.shift()}` : location.origin;
    const project = seg[0] && !seg[0].startsWith('_') ? decodeURIComponent(seg[0]) : null;
    return { orgBase, project };
  }

  async function ado(path, { method = 'GET', body, type = 'application/json', project, org } = {}) {
    const ctx = context();
    const proj = project || ctx.project;
    const base = !org && proj ? `${ctx.orgBase}/${encodeURIComponent(proj)}` : ctx.orgBase;
    const res = await fetch(`${base}/_apis/${path}`, {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': type },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Azure DevOps ${res.status} ${res.statusText}`);
    return res.json();
  }

  // The comment author is matched by id, then account name, then display name.
  async function loadMyId() {
    try {
      const u = (await ado('connectionData?api-version=7.1-preview', { org: true })).authenticatedUser;
      me = { id: String(u.id).toLowerCase(), name: String(u.providerDisplayName || '').toLowerCase(), account: String(u.properties?.Account?.$value || '').toLowerCase() };
    } catch {
      me = null;
    }
  }
  const isMine = (by) => !!me && !!by && (String(by.id || '').toLowerCase() === me.id || (!!by.uniqueName && by.uniqueName.toLowerCase() === me.account) || (!!by.displayName && by.displayName.toLowerCase() === me.name));

  async function fetchMyItems() {
    const { project } = context();
    const query = `SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me AND [System.State] = '${STATE}'${project ? ' AND [System.TeamProject] = @project' : ''} ORDER BY [System.ChangedDate] DESC`;
    const { workItems } = await ado('wit/wiql?api-version=7.1', { method: 'POST', body: { query } });
    return fetchBatch(workItems.map((w) => w.id), true);
  }

  async function fetchBatch(ids, expand, omitMissing) {
    const out = [];
    for (let i = 0; i < ids.length; i += BATCH) {
      const body = { ids: ids.slice(i, i + BATCH) };
      if (expand) body.$expand = 'Relations';
      if (omitMissing) body.errorPolicy = 'Omit';
      const { value } = await ado('wit/workitemsbatch?api-version=7.1', { method: 'POST', body });
      out.push(...value);
    }
    return out;
  }

  const relIds = (item, rel) => (item.relations || []).filter((r) => r.rel === rel).map((r) => Number(r.url.split('/').pop()));
  const typeOf = (item) => item.fields['System.WorkItemType'];
  const tierOf = (item) => TIER[typeOf(item)] ?? 2;

  // Same format and locale as the ADS date picker, e.g. "12/1/2026 9:00 AM".
  const fmt = (d) => d.toLocaleString('en-US', { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).replace(',', '').replace(/\u202f/g, ' ');
  const atMinute = (d, m) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m);
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  // Planned dates never land on a weekend: Saturday and Sunday roll forward to Monday.
  const workday = (d) => addDays(d, d.getDay() === 6 ? 2 : d.getDay() === 0 ? 1 : 0);
  const mentionsPeople = (text) => /@|\bsir\b/i.test(text);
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
    const startDay = workday(now);
    const endDay = workday(addDays(startDay, RESCHEDULE_DAYS));
    return { startKey, endKey, oldEnd, start: atMinute(startDay, randomBetween(START_MINUTES)), end: atMinute(endDay, randomBetween(END_MINUTES)) };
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
    const kind = (n) => `${typeOf(n)} "${n.fields['System.Title']}"`;
    const describe = (n) => {
      const d = strip(n.fields['System.Description']) || generated.get(n.id) || '';
      return `${typeOf(n)} #${n.id} "${n.fields['System.Title']}"${d ? ` - ${d.slice(0, 300)}` : ''}`;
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

  async function lastComment(item) {
    try {
      const { comments } = await ado(`wit/workItems/${item.id}/comments?$top=1&order=desc&api-version=7.1-preview.4`, { project: item.fields['System.TeamProject'] });
      return comments[0] || null;
    } catch {
      return null;
    }
  }

  // Only some work item types have an Acceptance Criteria field; the rest get it appended to the description.
  const acFieldCache = new Map();
  async function typeHasAc(project, type) {
    const key = `${project}|${type}`;
    if (!acFieldCache.has(key)) {
      let has = STORY_TYPES.includes(type);
      try {
        const { value } = await ado(`wit/workitemtypes/${encodeURIComponent(type)}/fields?api-version=7.1`, { project });
        has = value.some((f) => f.referenceName === AC_FIELD);
      } catch {}
      acFieldCache.set(key, has);
    }
    return acFieldCache.get(key);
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

  function buildBrief(item, sched, existing, hierarchy, resched, polishLast, extra = []) {
    const f = item.fields;
    const desc = strip(f['System.Description']);
    const lines = [`Work item type: ${typeOf(item)}`, `Title: ${f['System.Title']}`];
    if (desc) lines.push(`Existing description: ${desc.slice(0, 1500)}`);
    lines.push(...hierarchy);
    if (sched) lines.push(`Schedule: ${sched.total} day(s) planned, ${sched.elapsed} day(s) elapsed. Today is ${new Date().toDateString()}.`);
    if (resched) lines.push(`The previous planned end date (${fmt(resched.oldEnd)}) has passed, so the work is rescheduled to ${fmt(resched.start)} - ${fmt(resched.end)}. Mention the new target date.`);
    if (existing.length) lines.push(`Existing discussion (do not repeat): ${existing.join(' | ')}`);
    if (polishLast) {
      lines.push(`Last comment written by the engineer (polish only this comment). It is currently ${polishLast.bulleted ? 'already written as bullet points' : 'NOT written as bullet points'}:\n"""\n${polishLast.text}\n"""`);
      lines.push('Polish rules: the comment must be 2 to 5 short bullet points, each a complete grammatical sentence or action phrase. Split by idea, or by done / in progress / still to do, without inventing anything. Tenses must be correct and match the meaning: finished work in the past tense (for example "Tested..."), ongoing work in the present continuous ("Working on..."), pending work as a to-do or in the future ("Will deploy..."). Keep the same meaning, facts, tone and voice; fix grammar, spelling, punctuation and unclear wording; do not add information; keep #ids, @mentions and links exactly as written. If it is already 2 to 5 clear, correct bullet points with correct tenses, do not change it.');
    }
    lines.push(...extra);
    return lines.join('\n');
  }

  function keysSpec(needs) {
    const keys = [];
    if (needs.description) keys.push('"description": {"summary": "one or two short sentences, max 2 lines", "points": ["max 5 points, each written as \'Short label: one concise sentence\'"]}');
    if (needs.acceptance) keys.push('"acceptance_criteria": ["exactly 4 testable criteria, each written as \'Short label: one concise sentence\'"]');
    if (needs.comment) keys.push('"comment": ["2 to 3 short first-person lines for ONE new progress comment: what was done so far (past tense) and what is left (future tense or to-do), matching the description (or the one you write) and how far along the schedule is, each under 25 words, different from the existing discussion"]');
    if (needs.polish) keys.push('"polished_comment": {"changed": true or false, "points": ["2 to 5 short bullet points, only when changed is true"]}');
    if (needs.polishDesc) keys.push(`"polished_description": {"fits": true or false, "summary": "only when fits is false: one or two short sentences", "points": ["only when fits is false: max 5 points"]${needs.descHasAc ? ', "acceptance_criteria": ["only when fits is false: exactly 4 testable criteria"]' : ''}}`);
    if (needs.polishAc) keys.push('"polished_acceptance": {"fits": true or false, "points": ["only when fits is false: exactly 4 testable criteria"]}');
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

  function cleanResult(g, needs, last) {
    const out = {};
    // Generated text must not name anyone, so mentions are stripped even if the model slips.
    const noPeople = (lines) => lines.map(String).filter((l) => !mentionsPeople(l));
    if (needs.description && g.description) {
      const summary = String(g.description.summary || '').replace(/@[\w.]+(\s+[A-Z][a-z]+)*/g, '').replace(/\s+/g, ' ').trim();
      out.description = { summary: summary.slice(0, 240), points: noPeople(g.description.points || []).slice(0, 5) };
    }
    if (needs.acceptance && Array.isArray(g.acceptance_criteria)) out.acceptance = noPeople(g.acceptance_criteria).slice(0, 4);
    if (needs.comment && Array.isArray(g.comment)) out.comment = g.comment.slice(0, 3).map(String);
    // Guard: a comment that is not in bullets is always converted; one that already is stays unless the model changed it.
    const p = needs.polish && g.polished_comment;
    if (p) {
      const points = (Array.isArray(p.points) ? p.points : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 5);
      const joined = points.join(' ');
      if ((p.changed === true || !last.bulleted) && points.length >= 2 && !sameText(joined, last.text) && joined.length <= (last.bulleted ? last.text.length * 1.6 + 30 : last.text.length * 2.5 + 80)) out.polish = { points };
    }
    // Guard: existing text is only replaced when the model says it does not fit the standard.
    const pd = needs.polishDesc && g.polished_description;
    if (pd && pd.fits === false) {
      const summary = String(pd.summary || '').replace(/@[\w.]+(\s+[A-Z][a-z]+)*/g, '').replace(/\s+/g, ' ').trim();
      const points = noPeople(pd.points || []).slice(0, 5);
      const ac = needs.descHasAc ? noPeople(pd.acceptance_criteria || []).slice(0, 4) : null;
      // Without enough criteria the old ones (stored inside the description) would be lost, so keep everything.
      if (summary && points.length && (!ac || ac.length >= 3)) {
        out.description = { summary: summary.slice(0, 240), points };
        if (ac) out.acceptance = ac;
      }
    }
    const pa = needs.polishAc && g.polished_acceptance;
    if (pa && pa.fits === false) {
      const points = noPeople(pa.points || []).slice(0, 4);
      if (points.length >= 3) out.acceptance = points;
    }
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
  const lockOptions = (value) => root.querySelectorAll('.optbox input, .optbox button').forEach((c) => (c.disabled = value));

  function section(parent, label, lines) {
    parent.append(el('b', '', label));
    const list = el('ul');
    lines.forEach((l) => list.append(el('li', '', l)));
    parent.append(list);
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

  function itemNode(r) {
    const details = el('details', `item ${r.state}`);
    details.style.marginLeft = `${r.depth * 14}px`;
    details.hidden = !matches(r);
    details.open = (r.state === 'skipped' || r.state === 'failed') && !!(r.note || r.error);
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
    if (r.state === 'context') gen.append(el('div', '', 'Used only as context. Not updated.'));
    if (r.state === 'queued') gen.append(el('div', '', 'Waiting to be drafted.'));
    if (r.note) gen.append(el('div', '', r.note));
    if (r.error) gen.append(el('div', 'err', r.error));
    if (r.gen.polish) {
      section(gen, 'Last comment before', [r.last.text]);
      section(gen, 'Last comment after', r.gen.polish.points);
    }
    if (r.gen.description && r.before && r.before.desc) section(gen, 'Current description', [r.before.desc.slice(0, 300)]);
    if (r.gen.acceptance && r.hasAcField && r.before && r.before.ac) section(gen, 'Current acceptance criteria', [r.before.ac.slice(0, 300)]);
    if (r.gen.description) section(gen, 'Description', [r.gen.description.summary, ...r.gen.description.points]);
    if (r.gen.acceptance) section(gen, 'Acceptance criteria', r.gen.acceptance);
    if (r.gen.comment) section(gen, 'New comment', r.gen.comment);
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
    const newDates = overdueDates(f);
    return {
      id: item.id,
      item,
      depth,
      title: f['System.Title'],
      type: typeOf(item),
      project: f['System.TeamProject'],
      needs: { description: false, acceptance: false, comment: opts.newComment, polish: false, polishDesc: false, polishAc: false, descHasAc: false },
      state: 'queued',
      overdue: !!newDates,
      newDates: opts.reset ? newDates : null,
      on: false,
      gen: {},
    };
  }

  const contextRow = (n, depth) => ({ id: n.id, depth, title: n.fields['System.Title'], type: typeOf(n), state: 'context', gen: {} });

  // Only the engineer's own last comment is ever polished, and only when it is plain text.
  async function findPolishTarget(item) {
    const last = await lastComment(item);
    if (!last) return { note: 'No comments yet, so there is nothing to polish.' };
    if (!me) return { note: 'Could not tell who you are, so the last comment was left alone.' };
    if (!isMine(last.createdBy)) return { note: `The last comment is by ${last.createdBy?.displayName || 'someone else'}, so it was left alone.` };
    const text = commentText(last.text);
    return text ? { last: { id: last.id, html: last.text, text, bulleted: isBulleted(last.text) } } : { note: 'The last comment is empty.' };
  }

  async function draft(r, tree, generated) {
    const finish = (patch) => {
      Object.assign(r, patch);
      refreshRow(r);
    };
    finish({ state: 'drafting' });
    r.hasAcField = await typeHasAc(r.project, r.type);
    const f = r.item.fields;
    const descText = strip(f['System.Description']);
    const acText = strip(f[AC_FIELD]);
    const addNote = (t) => (r.note = r.note ? `${r.note} ${t}` : t);
    const extra = [];
    if (opts.fill) {
      const rewrite = (text) => !text || mentionsPeople(text);
      r.needs.description = rewrite(descText);
      r.needs.acceptance = r.hasAcField ? rewrite(acText) : r.needs.description;
      if (r.needs.description && descText) addNote('The current description names people, so it is rewritten without names.');
    }
    // Existing text is only judged when it is plain formatting; links, images and tables would be lost in a rewrite.
    if (opts.polishDesc) {
      if (!r.needs.description && descText) {
        if (isSimpleHtml(f['System.Description'])) Object.assign(r.needs, { polishDesc: true, descHasAc: !r.hasAcField });
        else addNote('The description has links, images or tables, so it was left alone.');
      }
      if (r.hasAcField && !r.needs.acceptance && acText) {
        if (isSimpleHtml(f[AC_FIELD])) r.needs.polishAc = true;
        else addNote('The acceptance criteria have links, images or tables, so they were left alone.');
      }
      if (r.needs.polishDesc || r.needs.polishAc) {
        r.before = { desc: descText, ac: acText };
        extra.push(IDEAL);
        if (r.needs.polishAc) extra.push(`Existing acceptance criteria: ${acText.slice(0, 1500)}`);
      }
    }
    if (opts.polish) {
      const target = await findPolishTarget(r.item);
      if (target.last) {
        r.needs.polish = true;
        r.last = target.last;
      } else {
        addNote(target.note);
      }
    }
    const n = r.needs;
    const generating = n.description || n.acceptance || n.comment;
    if (!generating && !n.polish && !n.polishDesc && !n.polishAc) {
      return r.newDates ? finish({ state: 'ready' }) : finish({ state: 'skipped', note: r.note || 'Nothing to update for this item.' });
    }
    const sched = r.newDates ? { total: RESCHEDULE_DAYS, elapsed: 0 } : schedule(r.item.fields);
    const existing = n.comment ? await recentComments(r.item) : [];
    r.brief = buildBrief(r.item, sched, existing, hierarchyContext(r.item, tree, generated), r.newDates, n.polish ? r.last : null, extra);
    r.keys = keysSpec(n);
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
      const gen = cleanResult(parseJson(text), n, r.last);
      if (gen.description) generated.set(r.id, [gen.description.summary, ...gen.description.points].join(' '));
      if (!Object.keys(gen).length && !r.newDates) {
        if (generating) throw new Error('Gemini returned nothing usable.');
        addNote(n.polish && !r.last.bulleted ? 'The last comment could not be turned into 2 to 5 bullets, so it was left alone.' : 'Already fine, so nothing was changed.');
        return finish({ state: 'skipped' });
      }
      finish({ gen, state: 'ready', on: false });
    } catch (e) {
      finish({ error: e.message, state: 'failed', on: false });
    }
  }

  function readOptions() {
    opts = {
      ids: [...new Set((B('ids').value.match(/\d+/g) || []).map(Number))],
      types: new Set([...root.querySelectorAll('[data-type].on')].map((c) => c.dataset.type)),
      polish: B('polish').checked,
      polishDesc: B('polishdesc').checked,
      fill: B('fill').checked,
      newComment: B('newcomment').checked,
      reset: B('resetdates').checked,
    };
  }

  async function scan() {
    readOptions();
    if (!opts.ids.length && !opts.types.size) return setStatus('Pick at least one type to update.');
    scanning = true;
    cancelled = false;
    apiError = '';
    lockOptions(true);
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
      // Explicit IDs are scanned whatever their type, state or assignee.
      const byIds = opts.ids.length > 0;
      const [items] = await Promise.all([byIds ? fetchBatch(opts.ids, true, true) : fetchMyItems(), loadMyId()]);
      const picked = byIds ? items : items.filter((i) => opts.types.has(typeOf(i)));
      if (!picked.length) return setStatus(byIds ? 'No work items were found for those IDs.' : `No Active ${[...opts.types].join(' / ')} items are assigned to you.`);
      const missingNote = byIds && picked.length < opts.ids.length ? ` Not found: ${opts.ids.filter((id) => !items.some((i) => i.id === id)).join(', ')}.` : '';
      setStatus('Mapping parents and children...');
      const tree = await loadTree(items).catch(() => ({
        byId: new Map(items.map((i) => [i.id, i])),
        children: new Map(),
        order: items.map((i) => ({ id: i.id, depth: 0 })),
      }));
      if (cancelled) return setStatus('Scan stopped.');
      const scoped = new Set(picked.map((i) => i.id));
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
            setStatus(`Checked ${++finished} of ${results.length}...`);
            if (!apiError) await sleep(300);
          }
        };
        await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      }
      results.filter((r) => r.state === 'queued').forEach((r) => {
        r.state = 'stopped';
        refreshRow(r);
      });
      const ready = results.filter((r) => r.state === 'ready').length;
      if (cancelled) setStatus(`Scan stopped. ${ready} item(s) ready.`);
      else if (apiError) setStatus(`Gemini API failed: ${apiError}`);
      else if (!ready) setStatus(`Nothing to update. ${[...new Set(results.map((r) => r.note).filter(Boolean))].slice(0, 2).join(' ')}${missingNote}`);
      else setStatus(`Tick the items to update, then press Apply. ${ready} item(s) ready.${missingNote}`);
    } catch (e) {
      setStatus(e.message);
    } finally {
      scanning = false;
      lockOptions(false);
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
      if (!reply[String(r.id)]) continue;
      const gen = cleanResult(reply[String(r.id)], r.needs, r.last);
      if (Object.keys(gen).length) {
        Object.assign(r, { gen, error: null, state: 'ready', on: false });
        loaded++;
      } else if (!r.needs.description && !r.needs.acceptance && !r.needs.comment) {
        Object.assign(r, { error: null, state: 'skipped', note: 'Already fine, so nothing was changed.' });
      }
    }
    B('reply').value = '';
    B('webstep').hidden = true;
    render();
    setStatus(`Loaded ${loaded} draft(s) from Gemini. Tick the items to update, then press Apply.`);
  };

  async function apply() {
    const chosen = results.filter((r) => r.on && r.state === 'ready');
    B('scan').disabled = true;
    lockOptions(true);
    setBusy(true);
    let ok = 0;
    for (const [i, r] of chosen.entries()) {
      setStatus(`Updating ${i + 1} of ${chosen.length}...`);
      try {
        const g = r.gen;
        if (g.polish) {
          // Guard: if a newer comment appeared since the scan, do nothing for this item.
          const latest = await lastComment(r.item);
          if (!latest || latest.id !== r.last.id || latest.text !== r.last.html) throw new Error('The last comment changed since the scan. Scan again before updating.');
        }
        const ops = [];
        if (r.newDates) {
          const nd = r.newDates;
          ops.push({ op: 'add', path: `/fields/${nd.startKey}`, value: nd.start.toISOString() }, { op: 'add', path: `/fields/${nd.endKey}`, value: nd.end.toISOString() });
        }
        if (g.description) {
          let html = `<div>${esc(g.description.summary)}</div>${ul(g.description.points)}`;
          if (!r.hasAcField && g.acceptance) html += `<div><b>Acceptance criteria</b></div>${ul(g.acceptance)}`;
          ops.push({ op: 'add', path: '/fields/System.Description', value: html });
        }
        if (r.hasAcField && g.acceptance) ops.push({ op: 'add', path: `/fields/${AC_FIELD}`, value: ul(g.acceptance) });
        if (ops.length) await ado(`wit/workitems/${r.id}?api-version=7.1`, { method: 'PATCH', type: 'application/json-patch+json', body: ops, project: r.project });
        if (g.comment) await ado(`wit/workItems/${r.id}/comments?api-version=7.1-preview.4`, { method: 'POST', body: { text: ul(g.comment) }, project: r.project });
        if (g.polish) await ado(`wit/workItems/${r.id}/comments/${r.last.id}?api-version=7.1-preview.4`, { method: 'PATCH', body: { text: ul(g.polish.points) }, project: r.project });
        r.state = 'done';
        ok++;
      } catch (e) {
        Object.assign(r, { error: e.message, state: 'failed', on: false });
      }
    }
    setStatus(`Updated ${ok} of ${chosen.length} item(s). Refresh the page to see the changes.`);
    B('scan').disabled = false;
    lockOptions(false);
    setBusy(false);
    render();
  }

  for (const type of TYPE_CHOICES) {
    const chip = el('button', `chip${opts.types.has(type) ? ' on' : ''}`, type);
    chip.dataset.type = type;
    chip.onclick = () => chip.classList.toggle('on');
    B('types').append(chip);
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
  B('useopen').onclick = () => {
    const m = location.pathname.match(/_workitems\/edit\/(\d+)/) || location.search.match(/[?&]workitem=(\d+)/);
    if (m) B('ids').value = m[1];
    else setStatus('No open work item found in the page address. Type the ID instead.');
  };
  B('apply').onclick = apply;
})();
