const $ = (id) => document.getElementById(id);
const COLUMNS = [
  "Business Name",
  "Search",
  "Phone",
  "Website",
  "Status",
  "Remark",
  "Contacted",
  "Customer",
  "Rating",
  "Reviews",
  "Address (click to open in Google Maps)",
];
const COL = Object.fromEntries(COLUMNS.map((c, i) => [c.split(" ")[0].toUpperCase(), i]));
const PHONE_COL = COL.PHONE;
const WEBSITE_COL = COL.WEBSITE;
const STATUS_COL = COL.STATUS;
const CONTACTED_COL = COL.CONTACTED;
const CUSTOMER_COL = COL.CUSTOMER;
const ADDRESS_COL = COL.ADDRESS;
const WIDTHS = [30, 12, 16, 26, 11, 34, 10, 10, 8, 9, 46];

let run = null;
const filters = { status: "", tag: "", contacted: "", customer: "" };

// Older saved runs have no tag or customer fields.
const rowTag = (r) => r.tag || run.query;
const rowCustomer = (r) => r.customer || "No";

const anyFilter = () => Object.values(filters).some(Boolean);

const visibleRows = () =>
  run.rows.filter(
    (r) =>
      (!filters.status || r.status === filters.status) &&
      (!filters.tag || rowTag(r) === filters.tag) &&
      (!filters.contacted || r.contacted === filters.contacted) &&
      (!filters.customer || rowCustomer(r) === filters.customer)
  );

const customers = () => run.rows.filter((r) => rowCustomer(r) === "Yes");

const safeMapsUrl = (u) => (/^https:\/\/www\.google\.com\/maps\//.test(u || "") ? u : "");

// The address cell carries its Google Maps link as {text, url}.
const toRow = (r) => [
  r.name,
  rowTag(r),
  r.phone,
  r.website,
  r.status,
  r.remark,
  r.contacted,
  rowCustomer(r),
  r.rating || "",
  r.reviews || "",
  { text: r.address || "View on Maps", url: safeMapsUrl(r.mapsUrl) },
];

const q = (s) => String(s).replace(/"/g, '""');
const linkFormula = (c) => (c.url ? `=HYPERLINK("${q(c.url)}","${q(c.text)}")` : c.text);

function say(text) {
  $("msg").textContent = text;
}

function updateToolbar() {
  const filteredBtn = $("filtered");
  filteredBtn.disabled = !anyFilter();
  filteredBtn.textContent = anyFilter() ? `Download filtered (${visibleRows().length})` : "Download filtered";

  const n = customers().length;
  const customersBtn = $("customers");
  customersBtn.disabled = n === 0;
  customersBtn.textContent = n ? `Download customers (${n})` : "Download customers";
}

function renderFilterBar() {
  const tags = [...new Set(run.rows.map(rowTag))];
  const tagSel = $("fTag");
  tagSel.replaceChildren(new Option("All searches", ""), ...tags.map((t) => new Option(t, t)));
  tagSel.value = filters.tag;
  tagSel.hidden = tags.length < 2;
  $("fContacted").value = filters.contacted;
  $("fCustomer").value = filters.customer;
  $("clearFilters").hidden = !anyFilter();
}

function setRowState(row, r) {
  row.classList.toggle("is-contacted", r.contacted === "Yes");
  row.classList.toggle("is-customer", rowCustomer(r) === "Yes");
}

function yesNoSelect(r, key, filterKey) {
  const sel = document.createElement("select");
  for (const o of ["No", "Yes"]) sel.appendChild(new Option(o, o));
  sel.value = key === "customer" ? rowCustomer(r) : r[key];
  sel.addEventListener("change", () => {
    r[key] = sel.value;
    setRowState(sel.closest("tr"), r);
    chrome.storage.local.set({ lastRun: run });
    // A row can drop out of an active filter, so redraw only then.
    if (filters[filterKey]) render();
    else updateToolbar();
  });
  return sel;
}

function linkCell(td, href, text) {
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = text;
  td.appendChild(a);
}

function render() {
  const head = $("head");
  const body = $("body");
  // Keep the table where the user was so a redraw does not jump.
  const scroller = document.querySelector(".table-wrap");
  const { scrollTop, scrollLeft } = scroller;
  head.textContent = "";
  body.textContent = "";

  if (run.error) {
    const err = document.createElement("div");
    err.className = "error";
    err.textContent = "Failed: " + run.error;
    $("summary").replaceChildren(err);
    return;
  }
  const genuine = run.rows.filter((r) => r.status === "Genuine").length;
  const chip = (label, value, cls, active, hint, onClick) => {
    const d = document.createElement("button");
    d.type = "button";
    d.className = "stat " + cls + (active ? " active" : "");
    d.disabled = value === 0;
    const b = document.createElement("b");
    b.textContent = value;
    const s = document.createElement("span");
    s.textContent = label;
    const h = document.createElement("small");
    h.textContent = hint;
    d.append(b, s, h);
    d.addEventListener("click", () => {
      onClick();
      render();
    });
    return d;
  };
  const toggle = (key, val) => () => {
    filters[key] = filters[key] === val ? "" : val;
  };
  const query = document.createElement("div");
  query.className = "query";
  query.textContent = `"${run.query}" in ${run.location}`;
  $("summary").replaceChildren(
    query,
    chip("Entries", run.rows.length, "", !anyFilter(), "Show all", () => {
      for (const k of Object.keys(filters)) filters[k] = "";
    }),
    chip("Genuine", genuine, "good", filters.status === "Genuine", "Click to filter", toggle("status", "Genuine")),
    chip("Potential", run.rows.length - genuine, "warn", filters.status === "Potential", "Click to filter", toggle("status", "Potential")),
    chip("Customers", customers().length, "", filters.customer === "Yes", "Click to filter", toggle("customer", "Yes"))
  );

  renderFilterBar();
  updateToolbar();

  const tr = document.createElement("tr");
  for (const c of COLUMNS) {
    const th = document.createElement("th");
    th.textContent = c === COLUMNS[ADDRESS_COL] ? "Address" : c;
    if (c === COLUMNS[ADDRESS_COL]) th.title = "Click an address to open it in Google Maps";
    tr.appendChild(th);
  }
  head.appendChild(tr);

  for (const r of visibleRows()) {
    const row = document.createElement("tr");
    setRowState(row, r);
    toRow(r).forEach((val, col) => {
      const td = document.createElement("td");
      if (col === CONTACTED_COL) {
        td.appendChild(yesNoSelect(r, "contacted", "contacted"));
      } else if (col === CUSTOMER_COL) {
        td.appendChild(yesNoSelect(r, "customer", "customer"));
      } else if (col === STATUS_COL) {
        const wrap = document.createElement("span");
        wrap.className = "status-wrap";
        const pill = document.createElement("span");
        pill.className = "pill " + val.toLowerCase();
        pill.textContent = val;
        const target = val === "Genuine" ? "Potential" : "Genuine";
        const move = document.createElement("button");
        move.type = "button";
        move.className = "move";
        move.textContent = "\u21C4";
        move.title = `Move to ${target}`;
        move.setAttribute("aria-label", `Move ${r.name} to ${target}`);
        move.addEventListener("click", () => {
          r.status = target;
          r.remark = `Moved to ${target}`;
          chrome.storage.local.set({ lastRun: run });
          render();
        });
        wrap.append(pill, move);
        td.appendChild(wrap);
      } else if (col === COL.SEARCH) {
        const tag = document.createElement("span");
        tag.className = "tag";
        tag.textContent = val;
        td.title = val;
        td.appendChild(tag);
      } else if (col === ADDRESS_COL) {
        td.title = val.text;
        if (val.url) linkCell(td, val.url, val.text);
        else td.textContent = val.text;
      } else if (col === WEBSITE_COL && /^https?:\/\//.test(val)) {
        td.title = val;
        linkCell(td, val, new URL(val).hostname.replace(/^www\./, ""));
      } else {
        td.textContent = val;
        td.title = String(val);
      }
      row.appendChild(td);
    });
    body.appendChild(row);
  }
  scroller.scrollTop = scrollTop;
  scroller.scrollLeft = scrollLeft;
}

// Neutralise spreadsheet formula injection from scraped text.
const neutralise = (s) => (/^[=+\-@]/.test(s) ? "'" + s : s);

const csvCell = (v, col) => {
  let s;
  if (typeof v === "object") s = linkFormula(v);
  // ="..." keeps leading zeros and + in phone numbers when Excel opens the CSV.
  else if (col === PHONE_COL && v) s = `="${q(v)}"`;
  else s = neutralise(String(v ?? ""));
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

function saveBlob(blob, ext, suffix = "") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  const base = `${run.query}-${run.location}`.replace(/[^\w]+/g, "_");
  a.download = base + suffix.replace(/[^\w-]+/g, "-") + "." + ext;
  a.click();
  URL.revokeObjectURL(a.href);
}

function downloadXlsx(list, suffix) {
  const rows = [COLUMNS, ...list.map(toRow)];
  const blob = buildXlsx(rows, {
    dropdownCols: [CONTACTED_COL, CUSTOMER_COL],
    dropdownValues: ["Yes", "No"],
    widths: WIDTHS,
  });
  saveBlob(blob, "xlsx", suffix);
}

$("xlsx").addEventListener("click", () => downloadXlsx(run.rows, ""));

$("filtered").addEventListener("click", () => {
  if (!anyFilter()) return;
  const parts = [filters.status, filters.tag, filters.contacted && "contacted-" + filters.contacted];
  if (filters.customer) parts.push("customer-" + filters.customer);
  downloadXlsx(visibleRows(), "_" + parts.filter(Boolean).join("_").toLowerCase());
});

$("customers").addEventListener("click", () => {
  if (customers().length) downloadXlsx(customers(), "_customers");
});

$("refresh").addEventListener("click", () => {
  if (!run || !run.params) {
    say("Nothing to refresh yet. Start a search from the popup.");
    return;
  }
  $("refresh").disabled = true;
  say("Refreshing...");
  chrome.runtime.sendMessage({ type: "START", job: run.params, fromResults: true });
});

$("csv").addEventListener("click", () => {
  const lines = [COLUMNS, ...run.rows.map(toRow)].map((r) => r.map(csvCell).join(","));
  saveBlob(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), "csv");
});

for (const [id, key] of [["fTag", "tag"], ["fContacted", "contacted"], ["fCustomer", "customer"]]) {
  $(id).addEventListener("change", (e) => {
    filters[key] = e.target.value;
    render();
  });
}

$("clearFilters").addEventListener("click", () => {
  for (const k of Object.keys(filters)) filters[k] = "";
  render();
});

(async () => {
  const { lastRun } = await chrome.storage.local.get("lastRun");
  if (!lastRun) {
    $("summary").textContent = "No results yet. Use the extension popup to start a search.";
    return;
  }
  run = lastRun;
  render();
  if (run.autoDownload) {
    run.autoDownload = false;
    await chrome.storage.local.set({ lastRun: run });
    $("xlsx").click();
    say("Excel downloaded automatically.");
  }
})();
