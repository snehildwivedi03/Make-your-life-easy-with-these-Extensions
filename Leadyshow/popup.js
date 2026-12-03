const $ = (id) => document.getElementById(id);
const FIELDS = ["query", "maxResults", "minRating", "minReviews"];
const MAX_LOCATIONS = 3;

let locations = [];
let maxDirty = false;
let suggestions = [];
let debounce;
let lastParams = null;

chrome.storage.local.get("lastRun", ({ lastRun }) => {
  if (!lastRun) return;
  $("openLeads").disabled = false;
  if (!lastRun.params) return;
  lastParams = lastRun.params;
  $("rerun").disabled = false;
  $("rerun").title = `Re-run "${lastParams.query}"`;
});

$("openLeads").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("results.html") });
  window.close();
});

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

function renderChips() {
  const box = $("chips");
  box.textContent = "";
  locations.forEach((loc, i) => {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.title = loc;
    chip.textContent = loc.split(",")[0].trim();
    const x = document.createElement("button");
    x.type = "button";
    x.className = "chip-x";
    x.setAttribute("aria-label", "Remove " + loc);
    x.textContent = "\u00d7";
    x.addEventListener("click", () => {
      locations.splice(i, 1);
      onLocationsChanged();
    });
    chip.appendChild(x);
    box.appendChild(chip);
  });
  const full = locations.length >= MAX_LOCATIONS;
  $("location").disabled = full;
  $("location").placeholder = full ? "Maximum 3 places added" : "Type a place, press Enter to add";
}

function onLocationsChanged() {
  renderChips();
  // Default budget grows with the number of places unless the user set their own.
  if (!maxDirty) $("maxResults").value = locations.length >= MAX_LOCATIONS ? 90 : 50;
}

function addLocation(raw) {
  const value = raw.trim();
  if (!value) return;
  if (locations.length >= MAX_LOCATIONS) {
    $("status").textContent = "You can add up to 3 places.";
    return;
  }
  if (!locations.some((l) => l.toLowerCase() === value.toLowerCase())) locations.push(value);
  $("location").value = "";
  $("status").textContent = "";
  onLocationsChanged();
}

$("location").addEventListener("input", (e) => {
  clearTimeout(debounce);
  // Nominatim allows ~1 request/second.
  debounce = setTimeout(() => loadSuggestions(e.target.value.trim()), 700);
});

$("location").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    addLocation($("location").value);
  }
});

// Picking a suggestion from the list adds it right away.
$("location").addEventListener("change", (e) => {
  if (suggestions.includes(e.target.value.trim())) addLocation(e.target.value);
});

$("maxResults").addEventListener("input", () => {
  maxDirty = true;
});

chrome.storage.local.get("form", ({ form }) => {
  if (form) {
    for (const f of FIELDS) if (form[f] !== undefined) $(f).value = form[f];
    locations = Array.isArray(form.locations) ? form.locations.slice(0, MAX_LOCATIONS) : [];
    maxDirty = Boolean(form.maxDirty);
  }
  onLocationsChanged();
});

$("rerun").addEventListener("click", () => {
  if (!lastParams) return;
  chrome.runtime.sendMessage({ type: "START", job: lastParams });
  $("status").textContent = "Refreshing your last search. Keep the Maps tab open until it finishes.";
  setTimeout(() => window.close(), 1200);
});

$("start").addEventListener("click", async () => {
  addLocation($("location").value);
  const form = {};
  for (const f of FIELDS) form[f] = $(f).value.trim();
  if (!form.query || locations.length === 0) {
    $("status").textContent = "Enter a search term and at least one place.";
    return;
  }
  await chrome.storage.local.set({ form: { ...form, locations, maxDirty } });
  const job = {
    query: form.query,
    locations,
    total: Math.min(Math.max(parseInt(form.maxResults, 10) || 50, 5), 300),
    minRating: parseFloat(form.minRating) || 0,
    minReviews: parseInt(form.minReviews, 10) || 0,
  };
  chrome.runtime.sendMessage({ type: "START", job });
  $("status").textContent = "Opening Google Maps. Keep that tab open until it finishes.";
  setTimeout(() => window.close(), 1200);
});
