# Native reports prototype

Clickable prototype of USEFULL admin panel reports and the Home dashboard built natively in React with Recharts,
instead of Looker Studio iframes. All clients, people and numbers are simulated.

- **Home** (`?view=home`): Overview and Stadium tabs.
- **Reports** (`?view=reports`): a catalog built from a report registry, with three native reports, one per common shape:
  - Overall Operations: spreadsheet-style pivot (metric × month) with trend lines and row shading
  - Checkouts – Container Type: chart-first, stacked weekly bars with a chart/table toggle
  - Failed Transactions: row-level table with grouping by user and a detail drawer
  - **Definition** on each report shows the spec its registry row would store.
- **Report builder** (Reports → New report, or "Duplicate and edit" on a report): pick a data source (a BigQuery view),
  a measure, what to show it across, a split, filters and a chart type, with a live preview. The JSON spec underneath is
  editable by hand. Saved reports go to "My reports" (stored in the browser here; a registry table in the real app).
- Responsive: the sidebar becomes an icon rail on tablets and a slide-out menu on phones; grids stack; wide tables scroll.

Charts use Recharts 2 (already in the admin panel's package.json). Here React, Recharts and htm load from esm.sh,
so there is no build step. Chart colors are checked for colorblind safety and contrast.

Run locally: `node kit/server.mjs 4341`
