(() => {
  if (window.top !== window || document.getElementById('ads-task-filler')) return;

  const START_MINUTES = [9 * 60, 12 * 60 - 1];
  const END_MINUTES = [16 * 60, 19 * 60 - 1];
  const DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 14];
  const HOUR_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 16, 20, 24, 32, 40];

  const FIELDS = {
    plannedStart: ['plannedstartdate'],
    plannedEnd: ['plannedenddate'],
    actualStart: ['actualstartdate'],
    actualEnd: ['actualenddate'],
    estimate: ['originalestimate'],
    remaining: ['remaining', 'remainingwork'],
    completed: ['completed', 'completedwork'],
  };

  const norm = (s) => (s || '').toLowerCase().replace(/[^a-z]/g, '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (el) => !!el && el.offsetParent !== null;

  function findInput(aliases) {
    const match = (t) => {
      const n = norm(t);
      return aliases.some((a) => n === a || n.startsWith(a));
    };
    const inputs = [...document.querySelectorAll('input:not([type=checkbox]):not([type=hidden])')].filter(visible);
    const byAria = inputs.find((el) => match(el.getAttribute('aria-label')));
    if (byAria) return byAria;
    const labels = [...document.querySelectorAll('label, [class*="label"]')].filter((lb) => visible(lb) && lb.textContent.length <= 40 && match(lb.textContent));
    for (const lb of labels) {
      const byFor = lb.htmlFor && inputs.find((i) => i.id === lb.htmlFor);
      if (byFor) return byFor;
      let box = lb.parentElement;
      for (let i = 0; i < 4 && box; i++, box = box.parentElement) {
        const inside = inputs.filter((el) => box.contains(el));
        if (inside.length === 1) return inside[0];
        if (inside.length > 1) break;
      }
    }
    // Last resort: the first input that follows the label in the page.
    for (const lb of labels) {
      const next = inputs.find((i) => !lb.contains(i) && lb.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (next) return next;
    }
    return null;
  }

  // Locale used by the ADS date picker in the work item form (e.g. "12/1/2026 9:00 AM").
  const fmt = (d) =>
    d
      .toLocaleString('en-US', { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
      .replace(',', '')
      .replace(/\u202f/g, ' ');

  async function setValue(input, text) {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.blur();
    await sleep(150);
  }

  const atMinute = (d, m) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m);
  const randomBetween = ([lo, hi]) => lo + Math.floor(Math.random() * (hi - lo + 1));
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  // Saturday and Sunday roll forward to Monday so planned dates stay on working days.
  const workday = (d) => addDays(d, d.getDay() === 6 ? 2 : d.getDay() === 0 ? 1 : 0);
  const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const fromISO = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };

  const ROWS = {
    plannedStart: 'Planned Start',
    plannedEnd: 'Planned End',
    actualStart: 'Actual Start',
    actualEnd: 'Actual End',
    estimate: 'Original Estimate',
    remaining: 'Remaining',
    completed: 'Completed',
  };
  const state = {
    days: 2,
    hrs: 2,
    done: 0,
    start: new Date(),
    startMin: 0,
    endMin: 0,
    on: { plannedStart: true, plannedEnd: true, actualStart: true, actualEnd: false, estimate: true, remaining: true, completed: true },
  };
  const shuffleTimes = () => {
    state.startMin = randomBetween(START_MINUTES);
    state.endMin = randomBetween(END_MINUTES);
  };
  shuffleTimes();

  function buildPlan() {
    const first = workday(state.start);
    const start = atMinute(first, state.startMin);
    const end = atMinute(workday(addDays(first, state.days)), state.endMin);
    return {
      plannedStart: fmt(start),
      plannedEnd: fmt(end),
      actualStart: fmt(start),
      actualEnd: fmt(end),
      estimate: String(state.hrs),
      remaining: String(Math.max(0, state.hrs - state.done)),
      completed: String(state.done),
    };
  }

  // ---------- UI ----------
  const host = document.createElement('div');
  host.id = 'ads-task-filler';
  host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      *{box-sizing:border-box;font-family:"Segoe UI",system-ui,sans-serif;font-size:13px;color:#323130}
      .wrap{position:relative;display:flex;justify-content:flex-end}
      .fab{background:#0078d4;color:#fff;border:0;border-radius:22px;padding:10px 18px;font-weight:600;cursor:pointer;box-shadow:0 2px 8px #0004}
      .fab:hover{background:#106ebe}
      .panel{position:absolute;right:0;bottom:calc(100% + 8px);width:360px;height:min(640px,calc(100vh - 100px));display:flex;flex-direction:column;background:#fff;border:1px solid #e1dfdd;border-radius:10px;box-shadow:0 8px 24px #0003;overflow:hidden;opacity:0;visibility:hidden;transform:translateY(8px);transition:opacity .18s ease,transform .18s ease,visibility 0s .18s}
      .open .panel{opacity:1;visibility:visible;transform:none;transition:opacity .18s ease,transform .18s ease}
      .head{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid #edebe9;font-size:14px;font-weight:600}
      .head span{font-size:14px}
      .x{border:0;background:none;font-size:20px;line-height:1;cursor:pointer;color:#605e5c;padding:0 4px}
      .main{display:flex;flex-direction:column;min-height:0;flex:1}
      .body{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:14px 16px}
      .grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;margin-bottom:14px}
      .grid > div{min-width:0}
      .lbl{display:block;font-size:12px;color:#605e5c;margin-bottom:4px}
      .stepper{display:flex;gap:4px}
      select,input[type=date],input[type=password],input[type=search],input[type=text]{flex:1;min-width:0;height:30px;padding:0 6px;border:1px solid #c8c6c4;border-radius:4px;background:#fff}
      .step{width:28px;height:30px;flex:none;padding:0;border:1px solid #c8c6c4;background:#faf9f8;border-radius:4px;font-size:16px;line-height:1;cursor:pointer}
      .step:hover{background:#edebe9}
      .chips{display:flex;gap:6px;margin-bottom:8px}
      .chip{border:1px solid #c8c6c4;background:#fff;border-radius:14px;padding:3px 12px;cursor:pointer}
      .chip.on{background:#0078d4;border-color:#0078d4;color:#fff}
      .sec{margin-bottom:14px}
      .sechead{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
      .sechead b{font-size:12px;color:#605e5c}
      .link{border:0;background:none;color:#0078d4;cursor:pointer;padding:0}
      .fields{border:1px solid #e1dfdd;border-radius:6px;overflow:hidden}
      .frow{display:flex;align-items:center;gap:8px;padding:6px 10px}
      .frow + .frow{border-top:1px solid #f3f2f1}
      .fname{display:flex;align-items:center;gap:8px;flex:1;cursor:pointer;white-space:nowrap}
      .fname input{width:16px;height:16px;margin:0;accent-color:#0078d4}
      .fv{font-size:12px;color:#605e5c;white-space:nowrap}
      .set{border:1px solid #0078d4;background:#fff;color:#0078d4;border-radius:4px;padding:2px 10px;cursor:pointer}
      .set:hover{background:#eff6fc}
      .foot{display:flex;gap:8px;padding:12px 16px;border-top:1px solid #edebe9}
      .btn{flex:1;height:34px;border:1px solid #c8c6c4;background:#fff;border-radius:4px;font-weight:600;cursor:pointer}
      .btn.primary{background:#0078d4;border-color:#0078d4;color:#fff}
      .btn.save{background:#107c10;border-color:#107c10;color:#fff}
      .btn.danger{background:#fff;color:#a4262c;border-color:#a4262c}
      .btn.primary:hover{background:#106ebe}
      .btn.save:hover{background:#0b6a0b}
      .msg{padding:0 16px 12px;font-size:12px;color:#605e5c}
      .msg:empty{display:none}
      .ask{display:none}
      .ask .askText{padding:16px 16px 0;margin:0;font-size:13px;font-weight:600}
      .asking .ask{display:block}
      .asking .main{display:none}
      .tabs{display:flex;border-bottom:1px solid #edebe9}
      .tab{flex:1;padding:9px 0;border:0;border-bottom:2px solid transparent;background:none;font-weight:600;color:#605e5c;cursor:pointer}
      .tab.on{color:#0078d4;border-bottom-color:#0078d4}
      .bulkpane{display:none;flex-direction:column;min-height:0;flex:1}
      .bulk .main,.bulk .ask,.bulk .msg{display:none}
      .bulk .bulkpane{display:flex}
      .hint,.status{font-size:12px;color:#605e5c;margin:0 0 10px}
      .keybox{margin-bottom:6px}
      .links{display:flex;gap:16px;margin-bottom:10px}
      .link.danger{color:#a4262c}
      .keybox summary{cursor:pointer;color:#0078d4;margin-bottom:6px}
      .step.wide{width:auto;padding:0 12px}
      .item{border:1px solid #e1dfdd;border-radius:6px;margin-bottom:8px;background:#fff}
      .item summary{display:flex;align-items:center;gap:8px;padding:8px 10px;cursor:pointer}
      .item input{width:16px;height:16px;margin:0;accent-color:#0078d4}
      .tag{font-size:11px;background:#eff6fc;color:#0078d4;border-radius:10px;padding:1px 8px;white-space:nowrap}
      .ititle{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .gen{padding:0 12px 10px;font-size:12px}
      .gen b{display:block;margin:8px 0 2px;color:#605e5c}
      .gen ul{margin:0;padding-left:18px}
      .gen .err{color:#a4262c}
      .item.done{opacity:.6}
      .item.skipped{opacity:.75}
      .optbox{margin-bottom:4px}
      .idrow{margin-bottom:10px}
      .optbox .chips{flex-wrap:wrap}
      .opt{display:flex;gap:8px;align-items:center;margin-bottom:10px;font-size:12px}
      .opt input{width:16px;height:16px;margin:0;accent-color:#0078d4}
      .filters{display:flex;flex-direction:column;gap:6px;position:sticky;top:-14px;z-index:1;margin:0 0 10px;padding:14px 0 6px;background:#fff}
      .two{display:flex;gap:8px;align-items:center}
      .fc{margin-left:auto;font-size:11px;color:#605e5c}
      .tag.warn{background:#fff4ce;color:#8a5a00}
      .item.queued,.item.stopped{opacity:.75}
      .item.context{background:#faf9f8;color:#605e5c}
      .cbspace{width:16px;flex:none}
      .st{display:flex;align-items:center;gap:4px;font-size:11px;color:#605e5c;white-space:nowrap}
      .mini{width:10px;height:10px;border:2px solid #c7e0f4;border-top-color:#0078d4;border-radius:50%;animation:spin .8s linear infinite}
      .btn.stop{background:#a4262c;border-color:#a4262c;color:#fff}
      .btn:disabled{opacity:.5;cursor:default}
      [hidden]{display:none !important}
      .webbox{border-top:1px solid #edebe9;margin-top:6px;padding-top:10px}
      .webbox .btn{width:100%;margin-bottom:8px}
      textarea{display:block;width:100%;margin-bottom:8px;padding:6px;border:1px solid #c8c6c4;border-radius:4px;font-size:12px;resize:none}
      .statusrow{display:flex;align-items:center;gap:8px;min-height:20px;margin-bottom:10px}
      .statusrow .status{margin:0}
      .spinner{display:none;flex:none;width:14px;height:14px;border:2px solid #c7e0f4;border-top-color:#0078d4;border-radius:50%;animation:spin .8s linear infinite}
      .busy .spinner{display:block}
      @keyframes spin{to{transform:rotate(360deg)}}
    </style>
    <div class="wrap">
      <div class="panel">
        <div class="head"><span>Ticketempo</span><button class="x" data-a="close" title="Close">\u00d7</button></div>
        <div class="tabs"><button class="tab on" data-tab="task">This task</button><button class="tab" data-tab="bulk">My active items</button></div>
        <div class="main">
          <div class="body">
            <div class="grid">
              <div><span class="lbl">Days to finish</span><div class="stepper"><select data-s="days"></select></div></div>
              <div><span class="lbl">Total hours</span><div class="stepper"><select data-s="hrs"></select></div></div>
              <div><span class="lbl">Hours completed</span><div class="stepper"><select data-s="done"></select></div></div>
              <div><span class="lbl">Start date</span><div class="stepper" data-k="date"></div></div>
            </div>
            <div class="chips" data-k="start"></div>
            <div class="sec">
              <div class="sechead"><b>FIELDS TO UPDATE</b><button class="link" data-a="shuffle">Shuffle times</button></div>
              <div class="fields"></div>
            </div>
          </div>
          <div class="foot">
            <button class="btn primary" data-a="fill">Fill selected</button>
            <button class="btn save" data-a="save">Save</button>
          </div>
        </div>
        <div class="ask">
          <p class="askText"></p>
          <div class="foot"><button class="btn primary" data-a="yes">Yes, update</button><button class="btn danger" data-a="no">No</button></div>
        </div>
        <div class="bulkpane">
          <div class="body">
            <div class="links"><button class="link" data-b="testkey">Test key</button><button class="link danger" data-b="delkey">Delete saved API key</button></div>
            <div class="optbox">
              <span class="lbl">Scan specific item IDs (optional)</span>
              <div class="stepper idrow"><input type="text" data-b="ids" placeholder="e.g. 32678, 32674"><button class="step wide" data-b="useopen">Use open item</button></div>
              <span class="lbl">Update only these types (ignored when IDs are given)</span>
              <div class="chips" data-b="types"></div>
              <label class="opt"><input type="checkbox" data-b="polish" checked> Polish my last comment into 2 to 5 bullets (left alone if already fine)</label>
              <label class="opt"><input type="checkbox" data-b="fill" checked> Fill missing description and acceptance criteria</label>
              <label class="opt"><input type="checkbox" data-b="polishdesc" checked> Polish existing description and acceptance criteria (left alone if already good)</label>
              <label class="opt"><input type="checkbox" data-b="newcomment"> Add a new progress comment</label>
              <label class="opt"><input type="checkbox" data-b="resetdates" checked> Reset passed Planned End dates (today to 2 days later)</label>
            </div>
            <p class="hint">Reads your Active items, follows their parents and children, and drafts changes with Gemini. Nothing is written until you tick items and press Apply.</p>
            <div class="statusrow"><span class="spinner"></span><p class="status" data-b="status"></p></div>
            <div class="filters" data-b="filters" hidden>
              <div class="two">
                <select data-b="ftype"></select>
                <select data-b="fstatus"><option value="all">All statuses</option><option value="ready">Ready</option><option value="overdue">Overdue dates</option><option value="selected">Selected</option><option value="failed">Failed</option></select>
              </div>
              <input type="search" data-b="fsearch" placeholder="Search title or #id">
              <div class="two"><button class="link" data-b="selshown">Select all shown</button><button class="link" data-b="selnone">Clear selection</button><span class="fc" data-b="fcount"></span></div>
            </div>
            <div data-b="list"></div>
            <div class="webbox" data-b="webbox" hidden>
              <p class="hint" data-b="webmsg"></p>
              <button class="btn" data-b="web">Use Gemini website instead</button>
              <div data-b="webstep" hidden>
                <p class="hint">The prompt is copied and Gemini opens in a new tab. Paste it there, send it, copy Gemini's reply, then paste the reply here.</p>
                <textarea data-b="prompt" readonly rows="3"></textarea>
                <textarea data-b="reply" rows="4" placeholder="Paste Gemini's reply here"></textarea>
                <button class="btn primary" data-b="usereply">Use this reply</button>
              </div>
            </div>
          </div>
          <div class="foot">
            <button class="btn primary" data-b="scan">Scan my items</button>
            <button class="btn save" data-b="apply" disabled>Apply selected</button>
          </div>
        </div>
        <div class="msg"></div>
      </div>
      <button class="fab">Fill dates</button>
    </div>`;

  const $ = (s) => root.querySelector(s);
  const panel = $('.panel');
  const wrap = $('.wrap');
  const chip = (label, key, value) => {
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = label;
    b.dataset.value = value;
    b.onclick = () => {
      state.start = value === 'today' ? new Date() : addDays(new Date(), 1);
      render();
    };
    return b;
  };

  const units = { days: 'day', hrs: 'hour', done: 'hour' };
  const optLabel = (key, n) => `${n} ${units[key]}${n === 1 ? '' : 's'}`;
  const ensureOption = (sel, key, n) => {
    if ([...sel.options].some((o) => Number(o.value) === n)) return;
    const next = [...sel.options].find((o) => Number(o.value) > n);
    sel.add(new Option(optLabel(key, n), n), next || null);
  };
  const fillSelect = (key, options, min = 1) => {
    const sel = $(`[data-s=${key}]`);
    options.forEach((n) => sel.append(new Option(optLabel(key, n), n)));
    sel.onchange = () => {
      state[key] = Number(sel.value);
      render();
    };
    const step = (d) => {
      state[key] = Math.max(min, state[key] + d);
      render();
    };
    const minus = Object.assign(document.createElement('button'), { className: 'step', textContent: '\u2212', onclick: () => step(-1) });
    const plus = Object.assign(document.createElement('button'), { className: 'step', textContent: '+', onclick: () => step(1) });
    sel.before(minus);
    sel.after(plus);
  };
  fillSelect('days', DAY_OPTIONS);
  fillSelect('hrs', HOUR_OPTIONS);
  fillSelect('done', [0, ...HOUR_OPTIONS], 0);
  $('[data-k=start]').append(chip('Today', 'start', 'today'), chip('Tomorrow', 'start', 'tomorrow'));
  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.style.flex = '1';
  dateInput.onchange = () => {
    if (dateInput.value) {
      state.start = fromISO(dateInput.value);
      render();
    }
  };
  const shiftDate = (d) => {
    state.start = addDays(state.start, d);
    render();
  };
  const dateMinus = Object.assign(document.createElement('button'), { className: 'step', textContent: '\u2212', onclick: () => shiftDate(-1) });
  const datePlus = Object.assign(document.createElement('button'), { className: 'step', textContent: '+', onclick: () => shiftDate(1) });
  $('[data-k=date]').append(dateMinus, dateInput, datePlus);

  const fields = $('.fields');
  for (const [key, label] of Object.entries(ROWS)) {
    const row = document.createElement('div');
    row.className = 'frow';
    row.innerHTML = `<label class="fname"><input type="checkbox" data-o="${key}"><span>${label}</span></label><span class="fv" data-v="${key}"></span><button class="set" data-set="${key}">Set</button>`;
    fields.append(row);
  }
  root.querySelectorAll('[data-o]').forEach((cb) => {
    cb.onchange = () => {
      state.on[cb.dataset.o] = cb.checked;
    };
  });
  root.querySelectorAll('[data-set]').forEach((btn) => {
    btn.onclick = () => apply([btn.dataset.set]);
  });

  function render() {
    for (const key of ['days', 'hrs', 'done']) {
      const sel = $(`[data-s=${key}]`);
      ensureOption(sel, key, state[key]);
      sel.value = state[key];
    }
    const iso = toISO(state.start);
    const isToday = iso === toISO(new Date());
    const isTomorrow = iso === toISO(addDays(new Date(), 1));
    root.querySelectorAll('[data-k=start] .chip').forEach((c) => c.classList.toggle('on', c.dataset.value === 'today' ? isToday : isTomorrow));
    dateInput.value = iso;
    root.querySelectorAll('[data-o]').forEach((cb) => (cb.checked = state.on[cb.dataset.o]));
    const plan = buildPlan();
    root.querySelectorAll('[data-v]').forEach((el) => (el.textContent = plan[el.dataset.v]));
  }

  let pending = [];

  async function apply(keys) {
    const msg = $('.msg');
    const plan = buildPlan();
    const missing = [];
    let count = 0;
    for (const key of keys) {
      const input = findInput(FIELDS[key]);
      if (!input) {
        missing.push(ROWS[key]);
        continue;
      }
      await setValue(input, plan[key]);
      count++;
    }
    msg.textContent = (count ? `Updated ${count} field(s). Press Save to keep them.` : 'Nothing updated.') + (missing.length ? ` Not found: ${missing.join(', ')}.` : '');
  }

  function saveWorkItem() {
    const msg = $('.msg');
    const label = (b) => (b.getAttribute('aria-label') || b.textContent || '').trim().toLowerCase();
    const buttons = [...document.querySelectorAll('button, [role="button"]')].filter(visible);
    const btn = buttons.find((b) => /^save(\s*\(ctrl\+s\))?$/.test(label(b))) || buttons.find((b) => label(b).startsWith('save') && !/close|new|follow|template|query/.test(label(b)));
    if (!btn) {
      msg.textContent = 'Save button not found. Open a work item first.';
      return;
    }
    if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') {
      msg.textContent = 'Nothing to save yet.';
      return;
    }
    btn.click();
    msg.textContent = 'Saved.';
  }

  $('[data-a=save]').onclick = saveWorkItem;
  $('[data-a=close]').onclick = () => wrap.classList.remove('open');

  $('[data-a=fill]').onclick = async () => {
    const keys = Object.keys(ROWS).filter((k) => state.on[k]);
    $('.msg').textContent = '';
    if (!keys.length) {
      $('.msg').textContent = 'Select at least one field.';
      return;
    }
    const filled = keys.filter((k) => (findInput(FIELDS[k]) || {}).value?.trim());
    if (filled.length) {
      pending = keys;
      $('.askText').textContent = `${filled.length} field(s) already have values. Overwrite them?`;
      wrap.classList.add('asking');
      return;
    }
    await apply(keys);
  };

  $('[data-a=yes]').onclick = async () => {
    wrap.classList.remove('asking');
    await apply(pending);
  };
  $('[data-a=no]').onclick = () => {
    wrap.classList.remove('asking');
    $('.msg').textContent = 'Left unchanged.';
  };

  $('.fab').onclick = () => {
    wrap.classList.toggle('open');
    $('.msg').textContent = '';
    shuffleTimes();
    render();
  };
  $('[data-a=shuffle]').onclick = () => {
    shuffleTimes();
    render();
  };

  root.querySelectorAll('[data-tab]').forEach((tab) => {
    tab.onclick = () => {
      wrap.classList.toggle('bulk', tab.dataset.tab === 'bulk');
      root.querySelectorAll('[data-tab]').forEach((t) => t.classList.toggle('on', t === tab));
    };
  });

  document.body.append(host);
})();
