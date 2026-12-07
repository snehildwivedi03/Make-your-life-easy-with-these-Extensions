# Carike

Find used cars and bikes in India by budget, km driven, model, colour and BS6 compliance. Brown and orange, responsive popup, works offline.

## Install

1. Open `chrome://extensions` (or `edge://extensions`) and turn on Developer mode.
2. Choose **Load unpacked** and select this `Carike` folder.
3. Pin Carike to the toolbar and click it.

No API key or account is needed.

## How it works

Carike has a built-in catalogue of about 50 popular cars and 40 bikes sold in India (EVs included). For every model, year, fuel and gearbox it estimates the used price from age, expected km, owner count and brand resale strength. Your filters narrow the list, and each card opens the real listing pages for that exact model.

> Prices are **estimates, not live listings**. Use them as a guide, open the listing pages to find real ads, and verify them with the Deal checker.

## Filters

- **Cars / Bikes** toggle, each with its own fuel, category and model list.
- **Budget** min and max in lakh, plus quick presets.
- **Max km driven**.
- **Brands**: pick up to 4 at once (for example Honda and Maruti Suzuki), shown as removable chips.
- **Model** text search.
- **Emission norm**: BS6 only (2020+), BS6 Phase-2 / E20 (2023+), or any. EVs count as compliant.
- **Colour** multi-select (matching colours are ringed on each card).
- Fuel, gearbox, body type or bike category, year from, owner count and city.
- **Sort** right above the results: price low to high (default), price high to low, newest, or lowest km.

## Features

- Popup list of results with price, range, km, EMI, running cost and BS badge.
- BS6 and BS6 Phase-2 badges on every vehicle, BS4 flagged clearly.
- Delhi NCR age check (diesel 10 years, petrol 15 years).
- Estimated EMI and running cost per 1,000 km on each card.
- Click anywhere on a card to open that exact model (and year, where the site has it) on Cars24, or BikeWale for bikes. If a year page does not exist it falls back to the model page, then the city page.
- Site buttons on each card open the same model on Spinny, CarDekho and CarWale (cars) or BikeDekho (bikes), for your chosen city. **Open all** opens every site in separate tabs.
- Star to shortlist vehicles; the Saved tab keeps them.
- Deal checker: enter an ad's details and get a fair-price verdict.
- EMI calculator and a used-vehicle inspection checklist.
- Export results to CSV or copy them as text.
- Open in a larger tab for a multi-column view.
- Light and dark themes; filters and shortlist are remembered.

## Notes

- 2020 model-year vehicles may be BS4 if registered before April 2020. Check the RC for "BS VI".
- Estimates use average assumptions (km per year, fuel price, 9.5% loan interest, 20% down payment). Real ads vary with condition, variant and city.
- The extension asks for access to cars24.com only to check whether a year-specific page exists before opening it. Nothing is sent or collected.
- Smaller cities may have few or no ads for a model; the sites then show the brand or city page.
