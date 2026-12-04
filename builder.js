// Report builder: one generic renderer draws any report spec, and the builder edits a spec with a live preview.
// The same spec can be written by hand (or by Claude) in the JSON box. In the real app SOURCES are BigQuery views
// listed in the registry; the API turns a spec into one GROUP BY query, scoped to the viewer's client.
import { html, useMemo, useState, RC, C, SERIES, Card, Segmented, Select, Legend, ChartTooltip,
  int, pct, usd, kfmt, short, axisX, axisY, hoverFill, downloadCsv } from "./ui.js";
import { WEEKS, FAILED } from "./report-data.js";
import { CUPS, EVENTS, SPORTS } from "./stadium-data.js";
const { ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } = RC;

const month = (d) => d.slice(0, 7);
const monthName = (m) => new Date(m + "-15").toLocaleDateString("en-US", { month: "short", year: "2-digit" });
const outcome = (c) => (c.out ? "Still out" : c.late ? "Returned after purchase" : c.retMin != null ? "Returned" : "Purchased");

// ---------- Sources (simulated BigQuery views) ----------
export const SOURCES = {
  checkouts_by_week: {
    label: "Checkouts (weekly)", view: "reporting.weekly_checkouts_by_type",
    rows: () => WEEKS,
    dims: {
      week: { label: "Week", get: (r) => r.week, fmt: short, time: true },
      month: { label: "Month", get: (r) => month(r.week), fmt: monthName, time: true },
      client: { label: "Client", get: (r) => r.client },
      container_type: { label: "Container type", get: (r) => r.type },
      checkout_method: { label: "Checkout method", get: (r) => (r.app ? "App" : "Station") },
    },
    measures: { checkouts: { label: "Checkouts", agg: (rs) => rs.reduce((s, r) => s + r.n, 0), fmt: int } },
  },
  failed_transactions: {
    label: "Failed transactions", view: "reporting.failed_transactions",
    rows: () => FAILED,
    dims: {
      month: { label: "Month", get: (r) => month(r.date), fmt: monthName, time: true },
      client: { label: "Client", get: (r) => r.user.client },
      processor: { label: "Payment processor", get: (r) => r.processor },
      reason: { label: "Reason", get: (r) => r.reason.label },
      user_active: { label: "User active", get: (r) => (r.user.active ? "Active" : "Inactive") },
    },
    measures: {
      failures: { label: "Failed transactions", agg: (rs) => rs.length, fmt: int },
      amount: { label: "Amount not collected", agg: (rs) => rs.reduce((s, r) => s + r.amount, 0), fmt: (v) => usd(v) },
      users: { label: "Users affected", agg: (rs) => new Set(rs.map((r) => r.user.id)).size, fmt: int },
    },
  },
  stadium_cups: {
    label: "Stadium cups", view: "reporting.stadium_cups",
    rows: () => CUPS,
    dims: {
      event_date: { label: "Event", get: (r) => EVENTS[r.e].date, fmt: short, time: true },
      sport: { label: "Sport", get: (r) => SPORTS[EVENTS[r.e].sport].label },
      venue: { label: "Venue", get: (r) => EVENTS[r.e].venue },
      stand: { label: "Stand", get: (r) => r.stand },
      return_bin: { label: "Return bin", get: (r) => r.bin || "Not returned" },
      outcome: { label: "Outcome", get: outcome },
    },
    measures: {
      cups: { label: "Cups", agg: (rs) => rs.length, fmt: int },
      return_rate: { label: "Return rate", agg: (rs) => { const s = rs.filter((c) => !c.out); return s.filter((c) => c.retMin != null && !c.late).length / (s.length || 1); },
        fmt: (v) => pct(v, 1), ratio: true },
    },
  },
};

export const BLANK = { title: "Untitled report", source: "checkouts_by_week", measure: "checkouts", x: "month", split: "", filters: {}, chart: "bar" };

// Presets for "Duplicate and edit" on the hand-built reports
export const PRESETS = {
  "container-type": { title: "Checkouts – Container Type (copy)", source: "checkouts_by_week", measure: "checkouts", x: "week", split: "container_type", filters: {}, chart: "stacked" },
  "overall-operations": { title: "Monthly checkouts by client", source: "checkouts_by_week", measure: "checkouts", x: "month", split: "client", filters: {}, chart: "line" },
  "failed-transactions": { title: "Failed amount by reason", source: "failed_transactions", measure: "amount", x: "reason", split: "processor", filters: {}, chart: "stacked" },
};

// ---------- Engine ----------
export function validate(spec) {
  const src = SOURCES[spec.source];
  if (!src) return `Unknown source "${spec.source}"`;
  if (!src.measures[spec.measure]) return `"${spec.measure}" isn't a measure of ${spec.source}`;
  if (!src.dims[spec.x]) return `"${spec.x}" isn't a field of ${spec.source}`;
  if (spec.split && !src.dims[spec.split]) return `"${spec.split}" isn't a field of ${spec.source}`;
  for (const k of Object.keys(spec.filters || {})) if (!src.dims[k]) return `Can't filter on "${k}"`;
  return null;
}

export function run(spec) {
  const src = SOURCES[spec.source], m = src.measures[spec.measure], X = src.dims[spec.x], S = spec.split ? src.dims[spec.split] : null;
  const rows = src.rows().filter((r) => Object.entries(spec.filters || {}).every(([k, v]) => !v || src.dims[k].get(r) === v));
  // Series: top 4 by measure, the rest folded into Other (never more than 4 palette colors + Other)
  let series = [{ key: m.label, color: C.teal }];
  let bucket = () => m.label;
  if (S) {
    const g = new Map(); for (const r of rows) { const k = S.get(r); (g.get(k) || g.set(k, []).get(k)).push(r); }
    const ranked = [...g].map(([k, rs]) => ({ k, v: m.ratio ? rs.length : m.agg(rs) })).sort((a, b) => b.v - a.v).map((x) => x.k);
    const top = ranked.slice(0, 4);
    series = top.map((k, i) => ({ key: k, color: SERIES[i] }));
    if (ranked.length > 4 && !m.ratio) series.push({ key: "Other", color: C.other });
    bucket = (r) => (top.includes(S.get(r)) ? S.get(r) : m.ratio ? null : "Other");
  }
  const byX = new Map();
  for (const r of rows) { const x = X.get(r), b = bucket(r); if (b == null) continue;
    const o = byX.get(x) || byX.set(x, new Map()).get(x); (o.get(b) || o.set(b, []).get(b)).push(r); }
  let data = [...byX].map(([x, groups]) => {
    const o = { x, label: X.fmt ? X.fmt(x) : x, total: 0 };
    for (const s of series) { const rs = groups.get(s.key); o[s.key] = rs ? m.agg(rs) : 0; o.total += o[s.key]; }
    if (m.ratio && !S) o.total = o[series[0].key];
    return o;
  });
  data = X.time ? data.sort((a, b) => String(a.x).localeCompare(String(b.x))) : data.sort((a, b) => b.total - a.total);
  return { data, series, m, X, S, rowCount: rows.length };
}

export function RenderSpec({ spec, height = 340 }) {
  const err = validate(spec);
  const out = useMemo(() => (err ? null : run(spec)), [JSON.stringify(spec)]);
  if (err) return html`<div class="ant-alert ant-alert-error">${err}</div>`;
  const { data, series, m, X } = out;
  const share = spec.chart === "share";
  const stacked = spec.chart === "stacked" || share;
  const tip = html`<${ChartTooltip} title=${(p) => p.label} rows=${(p) => [...series.filter((s) => p[s.key]).reverse()
    .map((s) => ({ color: s.color, label: s.key, value: share ? pct(p[s.key] / p.total) : m.fmt(p[s.key]) })),
    ...(series.length > 1 && !m.ratio ? [{ label: "Total", value: m.fmt(p.total) }] : [])]} />`;
  const yfmt = share || m.ratio ? (v) => pct(v) : kfmt;
  if (!data.length) return html`<div class="dz-muted bd-empty">No rows match these filters</div>`;
  return html`<div>
    ${series.length > 1 ? html`<${Legend} items=${series.map((s) => ({ label: s.key, color: s.color }))} />` : null}
    ${spec.chart === "table" ? html`<div class="rp-sheet-wrap short"><table class="rp-sheet compact">
      <thead><tr><th class="sticky">${X.label}</th>${series.map((s) => html`<th key=${s.key}>${s.key}</th>`)}${series.length > 1 && !m.ratio ? html`<th class="tot">Total</th>` : null}</tr></thead>
      <tbody>${data.map((d) => html`<tr key=${d.x}><td class="sticky">${d.label}</td>${series.map((s) => html`<td key=${s.key}>${m.fmt(d[s.key])}</td>`)}
        ${series.length > 1 && !m.ratio ? html`<td class="tot">${m.fmt(d.total)}</td>` : null}</tr>`)}</tbody></table></div>`
    : spec.chart === "line" ? html`<${ResponsiveContainer} width="100%" height=${height}>
      <${LineChart} data=${data} margin=${{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <${CartesianGrid} vertical=${false} stroke=${C.grid} />
        <${XAxis} dataKey="label" ...${axisX} minTickGap=${16} />
        <${YAxis} ...${axisY} tickFormatter=${yfmt} />
        <${Tooltip} cursor=${{ stroke: C.axis, strokeDasharray: "3 3" }} content=${tip} />
        ${series.map((s) => html`<${Line} key=${s.key} type="monotone" dataKey=${s.key} stroke=${s.color} strokeWidth=${2} dot=${false}
          activeDot=${{ r: 5, stroke: "#fff", strokeWidth: 2 }} animationDuration=${400} />`)}
      </${LineChart}></${ResponsiveContainer}>`
    : html`<${ResponsiveContainer} width="100%" height=${height}>
      <${BarChart} data=${data} stackOffset=${share ? "expand" : "none"} margin=${{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="18%">
        <${CartesianGrid} vertical=${false} stroke=${C.grid} />
        <${XAxis} dataKey="label" ...${axisX} minTickGap=${8} interval="preserveStartEnd" />
        <${YAxis} ...${axisY} tickFormatter=${yfmt} />
        <${Tooltip} cursor=${hoverFill} content=${tip} />
        ${series.map((s, i) => html`<${Bar} key=${s.key} dataKey=${s.key} stackId=${stacked ? "a" : undefined} fill=${s.color} stroke="#fff" strokeWidth=${1}
          radius=${!stacked || i === series.length - 1 ? [3, 3, 0, 0] : 0} animationDuration=${400} />`)}
      </${BarChart}></${ResponsiveContainer}>`}
  </div>`;
}

export function exportSpec(spec) {
  const { data, series } = run(spec);
  downloadCsv((spec.title || "report").replace(/\W+/g, "-").toLowerCase() + ".csv",
    [[SOURCES[spec.source].dims[spec.x].label, ...series.map((s) => s.key)], ...data.map((d) => [d.x, ...series.map((s) => d[s.key])])]);
}

// ---------- Builder ----------
const CHARTS = [["bar", "Bars"], ["stacked", "Stacked"], ["share", "Share"], ["line", "Line"], ["table", "Table"]];

export function Builder({ initial, onSave, onCancel }) {
  const [spec, setSpec] = useState(initial || BLANK);
  const [text, setText] = useState(null); // JSON being edited by hand
  const [jsonErr, setJsonErr] = useState("");
  const src = SOURCES[spec.source];
  const set = (patch) => { setSpec({ ...spec, ...patch }); setText(null); setJsonErr(""); };
  const values = useMemo(() => {
    const o = {}; const rows = src.rows();
    for (const [k, d] of Object.entries(src.dims)) if (!d.time) o[k] = [...new Set(rows.map(d.get))].sort();
    return o;
  }, [spec.source]);
  const dimOpts = Object.entries(src.dims).map(([k, d]) => [k, d.label]);
  const changeSource = (s) => { const S2 = SOURCES[s]; const dims = Object.keys(S2.dims);
    set({ source: s, measure: Object.keys(S2.measures)[0], x: dims[0], split: "", filters: {} }); };

  return html`<div class="rp bd">
    <div class="rp-crumb"><a href="#" onClick=${(e) => { e.preventDefault(); onCancel(); }}>Reports</a><span>/</span><span>Builder</span></div>
    <div class="dz-head rp-head">
      <input class="bd-title" value=${spec.title} onInput=${(e) => set({ title: e.target.value })} aria-label="Report title" />
      <span class="rp-head-actions">
        <button class="ant-btn" onClick=${onCancel}>Cancel</button>
        <button class="ant-btn ant-btn-primary" onClick=${() => onSave(spec)} disabled=${!!validate(spec)}>Save report</button>
      </span>
    </div>
    <div class="bd-grid">
      <aside class="dz-card bd-form">
        <label>Data<${Select} value=${spec.source} onChange=${changeSource} label="Data source"
          options=${Object.entries(SOURCES).map(([k, s]) => [k, s.label])} /></label>
        <label>Measure<${Select} value=${spec.measure} onChange=${(v) => set({ measure: v })} label="Measure"
          options=${Object.entries(src.measures).map(([k, m]) => [k, m.label])} /></label>
        <label>Across<${Select} value=${spec.x} onChange=${(v) => set({ x: v, split: spec.split === v ? "" : spec.split })} label="Across" options=${dimOpts} /></label>
        <label>Split by<${Select} value=${spec.split} onChange=${(v) => set({ split: v })} label="Split by"
          options=${[["", "Nothing"], ...dimOpts.filter(([k]) => k !== spec.x)]} /></label>
        <div class="bd-label">Chart</div>
        <${Segmented} size="small" value=${spec.chart} onChange=${(v) => set({ chart: v })} options=${CHARTS} />
        <div class="bd-label">Only include</div>
        ${Object.entries(values).map(([k, vals]) => html`<label key=${k} class="bd-filter">${src.dims[k].label}
          <${Select} value=${spec.filters?.[k] || ""} label=${src.dims[k].label}
            onChange=${(v) => { const f = { ...spec.filters }; if (v) f[k] = v; else delete f[k]; set({ filters: f }); }}
            options=${[["", "All"], ...vals.map((v) => [v, v])]} /></label>`)}
      </aside>
      <div class="bd-main">
        <${Card} title=${spec.title} extra=${html`<span class="dz-muted">${src.view}</span>`}>
          <${RenderSpec} spec=${spec} />
        </${Card}>
        <${Card} title="Spec" className="rp-mt" extra=${html`<button class="ant-btn ant-btn-link" onClick=${() => navigator.clipboard?.writeText(JSON.stringify(spec, null, 2))}>Copy</button>`}>
          <textarea class="bd-json" spellcheck="false" value=${text ?? JSON.stringify(spec, null, 2)}
            onInput=${(e) => { setText(e.target.value); try { const s = JSON.parse(e.target.value); const v = validate({ ...BLANK, ...s });
              if (v) setJsonErr(v); else { setSpec({ ...BLANK, ...s }); setJsonErr(""); } } catch { setJsonErr("Not valid JSON yet"); } }} />
          ${jsonErr ? html`<div class="bd-err">${jsonErr}</div>` : null}
        </${Card}>
      </div>
    </div>
  </div>`;
}

// ---------- Saved reports (localStorage stands in for the registry table) ----------
export const loadMine = () => { try { return JSON.parse(localStorage.getItem("reports:mine") || "[]"); } catch { return []; } };
export const saveMine = (list) => localStorage.setItem("reports:mine", JSON.stringify(list));
