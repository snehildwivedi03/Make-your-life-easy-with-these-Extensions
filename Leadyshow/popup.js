const $ = (id) => document.getElementById(id);
const FIELDS = ["maxResults", "minRating", "minReviews"];
const MAX_ITEMS = 3;

let maxDirty = false;
let suggestions = [];
let debounce;
let lastParams = null;

// Chip-style input holding up to MAX_ITEMS values.
function tagInput({ inputId, chipsId, label, splitCommas, placeholder, fullPlaceholder }) {
  const input = $(inputId);
  const box = $(chipsId);
  const state = { items: [], onChange: () => {} };

  function render() {
    box.textContent = "";
    state.items.forEach((item, i) => {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.title = item;
      chip.textContent = label(item);
      const x = document.createElement("button");
      x.type = "button";
      x.className = "chip-x";
      x.setAttribute("aria-label", "Remove " + item);
      x.textContent = "\u00d7";
      x.addEventListener("click", () => {
        state.items.splice(i, 1);
        render();
        state.onChange();
      });
      chip.appendChild(x);
      box.appendChild(chip);
    });
    const full = state.items.length >= MAX_ITEMS;
    input.disabled = full;
    input.placeholder = full ? fullPlaceholder : placeholder;
  }

  state.add = (raw) => {
    const parts = splitCommas ? raw.split(",") : [raw];
    for (const part of parts) {
      const value = part.trim();
      if (!value) continue;
      if (state.items.length >= MAX_ITEMS) {
        $("status").textContent = "You can add up to 3.";
        break;
      }
      if (!state.items.some((v) => v.toLowerCase() === value.toLowerCase())) state.items.push(value);
    }
    input.value = "";
    render();
    state.onChange();
  };

  state.set = (list) => {
    state.items = list.slice(0, MAX_ITEMS);
    render();
  };

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      state.add(input.value);
    }
  });
  render();
  return state;
}

const queries = tagInput({
  inputId: "query",
  chipsId: "queryChips",
  label: (s) => s,
  splitCommas: true,
  placeholder: "e.g. rent bikes, press Enter to add",
  fullPlaceholder: "Maximum 3 searches added",
});

const locations = tagInput({
  inputId: "location",
  chipsId: "chips",
  label: (s) => s.split(",")[0].trim(),
  splitCommas: false,
  placeholder: "Type a place, press Enter to add",
  fullPlaceholder: "Maximum 3 places added",
});

// Default budget scales with the number of searches unless the user set their own.
function updateDefaultTotal() {
  if (maxDirty) return;
  const pairs = Math.max(1, queries.items.length) * Math.max(1, locations.items.length);
  $("maxResults").value = pairs === 1 ? 50 : Math.min(300, 30 * pairs);
}
queries.onChange = updateDefaultTotal;
locations.onChange = updateDefaultTotal;

// Short label such as "Delhi, Delhi, India" built from a Nominatim display_name.
function shortName(displayName) {
  const parts = displayName.split(",").map((s) => s.trim());
  if (parts.length <= 2) return parts.join(", ");
  return [parts[0], parts[parts.length - 2], parts[parts.length - 1]].join(", ");
}

async function loadSuggestions(text) {
  if (text.length < 3) return;
  try {
    const url =
      "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=" +
      encodeURIComponent(text);
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    const data = await res.json();
    suggestions = data.map((d) => shortName(d.display_name));
    const list = $("places");
    list.textContent = "";
    for (const s of new Set(suggestions)) {
      const opt = document.createElement("option");
      opt.value = s;
      list.appendChild(opt);
    }
  } catch {
    // Autocomplete is optional; typing a location manually still works.
  }
}

$("location").addEventListener("input", (e) => {
  clearTimeout(debounce);
  // Nominatim allows ~1 request/second.
  debounce = setTimeout(() => loadSuggestions(e.target.value.trim()), 700);
});

// Picking a suggestion from the list adds it right away.
$("location").addEventListener("change", (e) => {
  if (suggestions.includes(e.target.value.trim())) locations.add(e.target.value);
});

$("maxResults").addEventListener("input", () => {
  maxDirty = true;
});

chrome.storage.local.get(["form", "lastRun"], ({ form, lastRun }) => {
  if (form) {
    for (const f of FIELDS) if (form[f] !== undefined) $(f).value = form[f];
    const savedQueries = Array.isArray(form.queries)
      ? form.queries
      : String(form.query || "").split(",");
    queries.set(savedQueries.map((s) => s.trim()).filter(Boolean));
    locations.set(Array.isArray(form.locations) ? form.locations : []);
    maxDirty = Boolean(form.maxDirty);
  }
  updateDefaultTotal();

  if (lastRun) {
    $("openLeads").disabled = false;
    if (lastRun.params) {
      lastParams = lastRun.params;
      $("rerun").disabled = false;
      const names = lastParams.queries || [lastParams.query];
      $("rerun").title = `Re-run ${names.map((n) => `"${n}"`).join(", ")}`;
    }
  }
});

$("clearAll").addEventListener("click", async () => {
  queries.set([]);
  locations.set([]);
  $("query").value = "";
  $("location").value = "";
  $("places").textContent = "";
  suggestions = [];
  $("status").textContent = "";
  maxDirty = false;
  updateDefaultTotal();
  const { form } = await chrome.storage.local.get("form");
  if (form) await chrome.storage.local.set({ form: { ...form, queries: [], locations: [], maxDirty: false } });
  $("query").focus();
});

$("openLeads").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("results.html") });
  window.close();
});

$("rerun").addEventListener("click", () => {
  if (!lastParams) return;
  chrome.runtime.sendMessage({ type: "START", job: lastParams });
  $("status").textContent = "Refreshing your last search. Keep the Maps tab open until it finishes.";
  setTimeout(() => window.close(), 1200);
});

$("start").addEventListener("click", async () => {
  queries.add($("query").value);
  locations.add($("location").value);
  const form = {};
  for (const f of FIELDS) form[f] = $(f).value.trim();
  if (queries.items.length === 0 || locations.items.length === 0) {
    $("status").textContent = "Add at least one search and one place.";
    return;
  }
  await chrome.storage.local.set({
    form: { ...form, queries: queries.items, locations: locations.items, maxDirty },
  });
  const job = {
    queries: queries.items,
    locations: locations.items,
    total: Math.min(Math.max(parseInt(form.maxResults, 10) || 50, 5), 300),
    minRating: parseFloat(form.minRating) || 0,
    minReviews: parseInt(form.minReviews, 10) || 0,
  };
  chrome.runtime.sendMessage({ type: "START", job });
  $("status").textContent = "Opening Google Maps. Keep that tab open until it finishes.";
  setTimeout(() => window.close(), 1200);
});
