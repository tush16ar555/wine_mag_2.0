# Wine reviews explorer

An interactive, multi-page analytics dashboard of about 120,000 Wine Enthusiast reviews, built with ECharts as a static web app.

**Live site:** https://tush16ar555.github.io/wine_mag_2.0/ (GitHub Pages, served from `main`)

Also published on Claude: https://claude.ai/artifact/AJbsFGsSjjCmYDba8jy1cE

## Repository layout

| Path | What it is |
|---|---|
| `dashboard/index.html` | Page shell, styles and design tokens |
| `dashboard/app.js` | All app logic: filtering, cross-filtering, URL state, the 8 pages, drawer, compare, insights, exports |
| `dashboard/data/` | Pre-built data (~56 MB): `core.json` (typed-array columns), `terms.json` (review terms), `desc00–14.json` (review text, lazy-loaded), `world.json` (map outline) |
| `scripts/prep.py` | Cleans the raw CSVs and rebuilds `dashboard/data/` |

## Run it locally

The page fetches its data files, so serve the folder over HTTP instead of opening the file directly:

```bash
cd dashboard
python -m http.server 8000
# open http://localhost:8000
```

It loads ECharts 5.5.0 and echarts-wordcloud 2.1.0 from public CDNs. Because `dashboard/` is fully static, it can also be published with GitHub Pages.

## Rebuild the data

1. Download `winemag-data-130k-v2.csv` and `winemag-data_first150k.csv` from the Kaggle "Wine Reviews" dataset (zynicide/wine-reviews) into `raw/`. Those files are git-ignored.
2. Run `pip install pandas numpy`, then `python scripts/prep.py raw dashboard/data`.

`world.json` is not produced by the script. It is Natural Earth 1:50m country outlines taken from the `world-atlas` npm package and converted to GeoJSON.

Live page: https://claude.ai/artifact/AJbsFGsSjjCmYDba8jy1cE

## Data cleaning (`scripts/prep.py`)

| Step | Result |
|---|---|
| Trim whitespace, collapse repeated spaces, replace non-breaking spaces in every text column | e.g. "Anne Krebiehl MW" now matches cleanly |
| Drop exact duplicate rows in the 130k file | 129,971 → 119,988 reviews (9,983 removed) |
| Keep missing prices as nulls and flag them | 8,395 wines have no price; flagged "Missing price" |
| Back-fill price from the 150k file where the identical review text has one | 2 prices filled (flagged "Price from 150k file") |
| Add reviews that exist only in the 150k file | 49,474 extra reviews, off by default (no taster, title or vintage) |
| Vintage = first year 1900–2017 found in `title` | 4,285 of the 130k reviews have no vintage |
| Price bands | Under $15, $15–30, $30–60, $60–100, $100+ |
| Points tiers | 80–84, 85–89, 90–94, 95–100 |
| Value score | points ÷ price (points per dollar) |
| Text terms | the 255 most common descriptive words per review (stop-words and generic words like "wine", "palate" removed); about 160 are tagged as flavour terms |

To keep 170k rows fast in the browser, every text column is dictionary-encoded into typed arrays (`data/core.json`, ~6 MB). Review text is split into 15 chunks (`data/desc00–14.json`) that load only when you open a wine or run a keyword search. The world map outline comes from Natural Earth 1:50m (world-atlas).

## Global behaviour

- **Filter panel on every page:** country → province → region (cascading), variety, winery and taster are searchable multi-select dropdown menus. Each one lists every value in the data with its wine count, sorted by count, with Select shown and Clear buttons. There are also price (log scale), points and vintage sliders, and a choice of which source files to include. The panel collapses and shows an active-filter count, and on phones it becomes a bottom sheet.
- **Shared state in the URL:** the page and every filter are kept in the link (e.g. `#value--c17-v477-q15x30`), so any view can be bookmarked or shared. The open wine is kept too.
- **Cross-filtering:** clicking a bar, map country, heatmap cell, word, band or table row filters every other chart. Active filters show as removable chips with **Clear all**. Clicking a selected item again removes it.
- **Drill-down breadcrumb:** All wines › Country › Province › Region › Winery › Wine. Click any crumb to drill back up.
- **Wine drawer:** clicking any wine on any page opens its full review, details and "as good or better, for less" alternatives.
- **Takeaways panel:** auto-written findings for the current filters (score vs. overall, price slope, best and best-value place, top variety, strongest vintage, most generous and toughest taster).
- **Related links** under each page jump to the matching view elsewhere (a variety → where it scores best → its best-value bottles → who reviews it → how it's described).
- **Compare:** the Compare button puts 2–3 countries, varieties or wineries side by side.
- **Share view** copies a link to the exact view; the header search jumps to matching wines in Explorer.
- Every chart card has a menu to expand it to full screen, download it as PNG, or view its data as a table (with Copy CSV).
- KPI cards show the change against all wines (▲/▼) and a sparkline by vintage. Selected chart items stay at full colour and the rest dim. Charts carry average reference lines, the scatter shows its trend equation, and the map has zoom buttons.
- Tooltips on every chart, a white light theme by default (rosé accent, pastel chart palette) with a dark-mode toggle, skeleton loading, responsive down to phone width, illustrated empty states.

## Pages

1. **Overview:** headline finding, KPI cards (wines, average points, median price, top variety, best-value country), average points by vintage, points and price-band distributions.
2. **Geography:** world choropleth (average points / price / count / value), ranked provinces then regions as you drill in, and a ranking table with score spread and price range.
3. **Varieties:** most-reviewed and highest-scoring varieties, variety × country heatmap, price box plot by variety.
4. **Price & value:** price vs points scatter on a log scale with trend line, best-value finder (min points, max price), price-band breakdown.
5. **Wineries:** leaderboard with a minimum-reviews setting, sortable by score, volume, consistency (score std dev) or value; winery profile with portfolio, price vs points and its wines.
6. **Tasters:** reviews per taster, scoring bias vs. the overall average, each taster's favourite provinces and varieties, and a 2–3 taster comparison.
7. **Reviews:** word clouds by points tier (distinctive or most-used), top descriptors per tier, full-text keyword search (can be applied as a global filter), flavour terms by variety.
8. **Explorer:** searchable, sortable, paginated table with a column picker, plus Download CSV / Copy CSV of the current filtered view.

## Notes and limits

- The province and region drill-down uses ranked bar charts rather than sub-national maps, since no provinces outline ships with the data.
- Filtering by price drops wines with no listed price.
- The first keyword search downloads all review text (about 47 MB) once.
- Download CSV needs the viewer to allow the download; Copy CSV is the fallback.
- Built with ECharts 5.5.0 and echarts-wordcloud 2.1.0.
