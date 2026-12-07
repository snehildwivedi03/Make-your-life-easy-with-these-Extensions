# freeub

Browser extension that gathers free items, coupons and very cheap deals from trusted sites into one popup.

## Install

1. Open `chrome://extensions` (or `edge://extensions`) and turn on Developer mode.
2. Choose **Load unpacked** and select this folder.
3. Pin freeub and click it. The first load fetches all sources.

## Use

- **Tabs**: All, Games, Free, Coupons, Cheap, Books and Swap, each with a count.
- **Coupons**: promo codes appear as a pill. Click it to copy the code.
- **Cheap**: deals up to your limit ($5, $10, $20 or $50, set in Settings). Prices in other currencies are converted roughly to dollars.
- **Region**: *All regions*, *India + online* (India items plus online freebies that work anywhere) or *India only*. Region is guessed from keywords and known sources, so it can misjudge an item.
- **Sort**: newest, lowest price or ending soon.
- **Saved**: star any item, then open the **Saved** button in the header.
- **Open in a tab**: the header button shows a full-width, multi-column view.
- **Notifications** (off by default) and the toolbar badge count new finds since you last opened the popup.

## Trust labels

Each link is tagged **Trusted site** (well-known store or brand), **Unverified**, or **Risky** (shortened, non-HTTPS or IP-address link). **Only show trusted sites** in Settings hides everything else. Posts that look like surveys, crypto or messaging-app scams are dropped. Always check a link before signing in.

## Sources

- GamerPower, Epic Games free games and CheapShark for free games and loot.
- Reddit: r/freebies, r/FreeGameFindings, r/FreeEBOOKS, r/GameSwap, r/BoardGameExchange, r/deals and r/GameDeals.
- Slickdeals, Ben's Bargains, Hip2Save, The Freebie Guy and Freebies Global.

If a network blocks Reddit, Epic Games or CheapShark, freeub skips them for 6 hours and reads Reddit and the deal sites through the free `api.rss2json.com` gateway, which returns up to 10 items per feed and limits how many new feeds an IP can use per day. A banner shows how many sources were unavailable.

## Files

- `manifest.json`: extension manifest
- `sources.js`: fetching, parsing, classification, trust and region rules
- `background.js`: scheduled refresh, badge and notifications
- `popup.html`, `popup.css`, `popup.js`: the popup and full-tab UI
