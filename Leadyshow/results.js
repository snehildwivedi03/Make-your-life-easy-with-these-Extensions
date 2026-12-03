const $ = (id) => document.getElementById(id);
const COLUMNS = [
  "Business Name",
  "Phone",
  "Website",
  "Status",
  "Remark",
  "Contacted",
  "Rating",
  "Reviews",
  "Address (click to open in Google Maps)",
];
const CONTACTED_COL = COLUMNS.indexOf("Contacted");
const PHONE_COL = COLUMNS.indexOf("Phone");
const WEBSITE_COL = COLUMNS.indexOf("Website");
const ADDRESS_COL = COLUMNS.length - 1;

let run = null;
let filter = null; // "Genuine" | "Potential" | null

const visibleRows = () => (filter ? run.rows.filter((r) => r.status === filter) : run.rows);

const safeMapsUrl = (u) => (/^https:\/\/www\.google\.com\/maps\//.test(u || "") ? u : "");

// The address cell carries its Google Maps link as {text, url}.
const toRow = (r) => [
  r.name,
  r.phone,
  r.website,
  r.status,
  r.remark,
  r.contacted,
  r.rating || "",
  r.reviews || "",
  { text: r.address || "View on Maps", url: safeMapsUrl(r.mapsUrl) },
];

const q = (s) => String(s).replace(/"/g, '""');
const linkFormula = (c) => (c.url ? `=HYPERLINK("${q(c.url)}","${q(c.text)}")` : c.text);

function say(text) {
  $("msg").textContent = text;
}

function render() {
  const head = $("head");
  const body = $("body");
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
  const chip = (label, value, cls, status, hint) => {
    const d = document.createElement("button");
    d.type = "button";
    d.className = "stat " + cls + (filter === status ? " active" : "");
    d.disabled = value === 0;
    const b = document.createElement("b");
    b.textContent = value;
    const s = document.createElement("span");
    s.textContent = label;
    const h = document.createElement("small");
    h.textContent = hint;
    d.append(b, s, h);
    d.addEventListener("click", () => {
      filter = status && filter !== status ? status : null;
      render();
    });
    return d;
  };
  const query = document.createElement("div");
  query.className = "query";
  query.textContent = `"${run.query}" in ${run.location}`;
  $("summary").replaceChildren(
    query,
    chip("Entries", run.rows.length, "", null, "Show all"),
    chip("Genuine", genuine, "good", "Genuine", "Click to filter"),
    chip("Potential", run.rows.length - genuine, "warn", "Potential", "Click to filter")
  );

  const filteredBtn = $("filtered");
  filteredBtn.disabled = !filter;
  filteredBtn.textContent = filter
    ? `Download ${filter.toLowerCase()} only (${visibleRows().length})`
    : "Download filtered";

  const tr = document.createElement("tr");
  for (const c of COLUMNS) {
    const th = document.createElement("th");
    th.textContent = c === COLUMNS[ADDRESS_COL] ? "Address" : c;
    if (c === COLUMNS[ADDRESS_COL]) th.title = "Click an address to open it in Google Maps";
    tr.appendChild(th);
  }
  head.appendChild(tr);

  visibleRows().forEach((r) => {
    const row = document.createElement("tr");
    row.className = r.status === "Genuine" ? "genuine" : "potential";
    toRow(r).forEach((val, col) => {
      const td = document.createElement("td");
      if (col === CONTACTED_COL) {
        const sel = document.createElement("select");
        for (const o of ["No", "Yes"]) {
          const opt = document.createElement("option");
          opt.value = opt.textContent = o;
          sel.appendChild(opt);
        }
        sel.value = r.contacted;
        sel.addEventListener("change", () => {
          r.contacted = sel.value;
          chrome.storage.local.set({ lastRun: run });
        });
        td.appendChild(sel);
      } else if (col === 3) {
        const pill = document.createElement("span");
        pill.className = "pill " + val.toLowerCase();
        pill.textContent = val;
        td.appendChild(pill);
      } else if (col === ADDRESS_COL) {
        if (val.url) {
          const a = document.createElement("a");
          a.href = val.url;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = val.text;
          td.title = val.text;
          td.appendChild(a);
        } else {
          td.textContent = val.text;
        }
      } else if (col === WEBSITE_COL && /^https?:\/\//.test(val)) {
        const a = document.createElement("a");
        a.href = val;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = new URL(val).hostname.replace(/^www\./, "");
        td.title = val;
        td.appendChild(a);
      } else {
        td.textContent = val;
        td.title = String(val);
      }
      row.appendChild(td);
    });
    body.appendChild(row);
  });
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
  a.download = `${run.query}-${run.location}`.replace(/[^\w]+/g, "_") + suffix + "." + ext;
  a.click();
  URL.revokeObjectURL(a.href);
}

function downloadXlsx(list, suffix) {
  const widths = [32, 16, 38, 11, 38, 11, 8, 9, 52];
  const rows = [COLUMNS, ...list.map(toRow)];
  saveBlob(buildXlsx(rows, { dropdownCol: CONTACTED_COL, dropdownValues: ["Yes", "No"], widths }), "xlsx", suffix);
}

$("xlsx").addEventListener("click", () => downloadXlsx(run.rows, ""));

$("filtered").addEventListener("click", () => {
  if (filter) downloadXlsx(visibleRows(), "_" + filter.toLowerCase());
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
