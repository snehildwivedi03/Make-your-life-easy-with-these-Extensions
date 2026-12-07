# Amakart

Search Amazon India and Flipkart at once, compare prices, and open direct product links. A Chromium (Manifest V3) extension with a Flipkart-and-Amazon styled popup and a full-tab view.

## Features

- **One search, two stores** with suggestions as you type (built-in word list, your history and Amazon autocomplete) and automatic spelling correction (`pnats` becomes `pants`).
- **Direct product links** to amazon.in and flipkart.com only. Sponsored Amazon results are skipped.
- **More results:** each search loads up to three pages per store and shows the first 50 products. **Load 30 more products** reveals the next 30 and fetches further pages when needed.
- **Filters and sorting:** Branded, Budget, Trusted 4★+ (rating 4+ with 100+ reviews), max price, store switch (Both / Amazon / Flipkart). Sort by best deals, cheapest, best rated, biggest discount or most relevant.
- **Compare view:** the same product on both stores side by side, with the saving shown and the cheaper one highlighted.
- **Cart and text summary:** add products to a cart, adjust quantity, then copy or download a plain-text summary (per-store subtotals, total, savings against MRP).
- **Search history** with a remove (×) button per entry and Clear all.
- **Safety hints:** products priced far below similar ones are tagged "Verify".
- Responsive layout (popup, full tab, narrow windows) with automatic dark mode.

## Install

1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this `Amakart` folder.
4. Pin the extension and click its icon. Use the expand button in the header to open it in a full tab.

After editing any file, click **Reload** on the extension card.

## How results are loaded

1. The popup fetches the store's search page with your normal browser session and parses it (`extract.js`). Flipkart is read from its embedded page data first, then from the page markup.
2. If that fails (bot check, blocked request), `background.js` opens the page in a hidden tab, reads the rendered results, and closes the tab.
3. If a store still fails, its reason is shown next to the store name with an **Open** link to the normal search page. If Amazon shows a captcha, open amazon.in once and solve it.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | MV3 manifest (permissions: `storage`, `scripting`; hosts: amazon.in, flipkart.com) |
| `popup.html` / `popup.css` / `popup.js` | Main UI: search, filters, grid and compare views |
| `summary.html` / `summary.js` | Cart and text summary page |
| `providers.js` | Store definitions, link allow-list, fetch with hidden-tab fallback |
| `extract.js` | Amazon and Flipkart page parsers (shared by fetch and tab scraping) |
| `background.js` | Service worker for the hidden-tab fallback |
| `rank.js` | Brand detection, scoring, filtering and sorting |
| `match.js` | Pairs the same product across stores for Compare |
| `suggest.js` | Suggestions and spelling correction |
| `util.js` | DOM helper, cart storage, summary text builder |

## Privacy

Everything runs in your browser. Searches go only to amazon.in, flipkart.com and Amazon's suggestion endpoint. History, filters and the cart are stored locally with `chrome.storage.local`. Nothing is sent to any other server.

## Limitations

- Store pages change often. If a store stops returning products, the parser in `extract.js` may need updating.
- Prices and stock are captured at search time and can change. Always check the seller and return policy before paying.
- Compare matches products by title, brand and model number, so it can miss pairs or occasionally pair loosely.
