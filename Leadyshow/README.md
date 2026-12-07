# Leadyshow

Find local business leads from Google Maps. Enter what you are looking for and where, and Leadyshow collects the businesses, tags them as Genuine or Potential, and exports them to Excel or CSV. A Chromium (Manifest V3) extension.

## Features

- **Up to 3 searches and up to 3 places.** Each search runs for each place, and every result is tagged with the search that found it (for example `rent bikes`, `cafe`, `jewellers`).
- **Place suggestions** as you type, from OpenStreetMap Nominatim (free, no API key).
- **Lead rules:** a business counts as famous when its rating and review count meet your minimums (defaults 3.5 and 15).
  - **Genuine:** famous and has a website.
  - **Potential:** famous, has a phone number, but no website. A good prospect for building one.
  - Everything else is skipped.
- **Total entries:** the scraper stops once it has enough qualifying businesses and splits the total evenly across all search and place pairs. Default is 50 for one pair, otherwise 30 per pair (maximum 300).
- **Results page:** a dashboard with Entries, Genuine, Potential and Customers cards. Click a card to filter.
- **Contacted and Customer** columns (Yes/No) that you can change per row. Changes are saved.
- **Filters:** by status, search tag, contacted and customer. They combine.
- **Exports:** Excel (.xlsx) and CSV of everything, **Download filtered**, and **Download customers** (only rows marked Customer: Yes). The Excel file has frozen headers and Yes/No dropdowns. Phone numbers are stored as text, and the address cell links to that business on Google Maps.
- The Excel file downloads automatically when a run finishes.
- **Refresh** re-runs the last search, and **Open leads** reopens the last results from the popup.

## Install

1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this `Leadyshow` folder.
4. Pin the extension and click its icon.

After editing any file, click **Reload** on the extension card.

## Use

1. Add one to three searches (type and press Enter, or separate with commas).
2. Add one to three places (type and press Enter, or pick a suggestion).
3. Adjust total entries, minimum rating and minimum reviews if needed.
4. Click **Find businesses**. A Google Maps tab opens and scrolls the results. Keep it open until it finishes.
5. The results page opens and the Excel file downloads.

## How it works

- `content.js` runs on Google Maps result pages, scrolls the results list and reads each card (name, rating, reviews, phone, website, address, link).
- `background.js` runs each search and place pair in the same tab, de-duplicates by Maps link, classifies the businesses and saves the run in `chrome.storage.local`.
- `popup.html` / `popup.js` hold the search form. `results.html` / `results.js` show the dashboard and handle filters and downloads.
- `xlsx.js` is a small built-in .xlsx writer, so no library or cloud API is needed.

## Limitations

- Phone and website come from the Maps result list. Some listings do not show them there, so they can be blank.
- Google Maps changes its page structure from time to time, so the selectors in `content.js` may need updating.
- The address column can show the business category for some listings, because it is read from the card text.
- Export to Google Sheets is not available yet. Upload the `.xlsx` to Google Drive to open it in Sheets.
- Scraping Google Maps may go against Google's terms of service. Use it in moderation.

## Permissions

- `storage` to keep the last results and your form values.
- `https://www.google.com/maps/*` to read the results.
- `https://nominatim.openstreetmap.org/*` for place suggestions.
