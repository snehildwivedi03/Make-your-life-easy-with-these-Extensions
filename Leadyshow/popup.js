const $ = (id) => document.getElementById(id);
const FIELDS = ["query", "location", "maxResults", "minRating", "minReviews"];

let suggestions = [];
let debounce;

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

chrome.storage.local.get("form", ({ form }) => {
  if (!form) return;
  for (const f of FIELDS) if (form[f] !== undefined) $(f).value = form[f];
});

$("start").addEventListener("click", async () => {
  const form = {};
  for (const f of FIELDS) form[f] = $(f).value.trim();
  if (!form.query || !form.location) {
    $("status").textContent = "Enter both a search term and a location.";
    return;
  }
  await chrome.storage.local.set({ form });
  const job = {
    query: form.query,
    location: form.location,
    maxResults: Math.min(Math.max(parseInt(form.maxResults, 10) || 50, 5), 300),
    minRating: parseFloat(form.minRating) || 0,
    minReviews: parseInt(form.minReviews, 10) || 0,
  };
  chrome.runtime.sendMessage({ type: "START", job });
  $("status").textContent = "Opening Google Maps. Keep that tab open until it finishes.";
  setTimeout(() => window.close(), 1200);
});
