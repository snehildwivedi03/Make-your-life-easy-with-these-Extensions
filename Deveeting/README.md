# Deveeting

Chrome extension (Manifest V3) that finds free developer meetups, hackathons and online events in India or any city, and highlights the ones with swag, food or credits. No API keys, no accounts.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this folder.
3. Pin Deveeting and open the popup. The expand button opens the same UI in a full tab.

## Features

- **Locations:** Delhi NCR and Bengaluru are selected by default. Toggle city chips (up to 4), pick **All India**, or search any city, state or country.
- **Mode:** Any, In-person or Online.
- **Type:** All, Tech, Hackathons, Freebies (swag, food, credits) and Other, each with a live count.
- **Date:** Any date, Today, Next 7 days or Next 30 days.
- **Sort:** Soonest, Newest first (latest date first) or Deadline (apply-by or end date).
- Only free, public, non-sold-out events are shown. Duplicates across sources are merged.
- Results are cached for 15 minutes. The refresh button forces a fetch.

## Sources

| Source | Used for |
| --- | --- |
| Luma | Local meetups by location, tech and AI categories, plus general events |
| Devfolio | Indian hackathons with open applications |
| Devpost | Online and local hackathons |
| HackerEarth | Online hackathons and contests |
| GDG | Google Developer Group events by city |
| Open-Meteo geocoding | Location search |

Luma list responses have no description, so perks are read from each event's detail in the background and cached.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | MV3 manifest, host permissions for the sources above |
| `sources.js` | Fetchers, normalisation, perk detection, dedupe |
| `app.js` | UI logic shared by the popup and the full tab |
| `popup.html`, `app.html` | Popup (420x580) and full-tab pages |
| `ui.css` | Dark solid-colour theme, bundled fonts in `fonts/` |

## Notes

- Meetup.com is not included because it has no keyless public API.
- Online results include worldwide Devpost hackathons, which may have their own eligibility rules.
