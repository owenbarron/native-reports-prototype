// Reports: a catalog built from the report registry, plus three native reports, one per common shape:
// a spreadsheet-like pivot (Overall Operations), a chart-first report (Checkouts – Container Type) and a
// row-level data table (Failed Transactions).
import { html, useMemo, useState, RC, C, SERIES, Card, Segmented, Select, Legend, Spark, Kpi, ChartTooltip, mount,
  int, num, pct, usd, kfmt, short, axisX, axisY, hoverFill, downloadCsv } from "./ui.js";
import { Builder, RenderSpec, PRESETS, BLANK, SOURCES, exportSpec, loadMine, saveMine } from "./builder.js";
import { CATEGORIES, REPORTS, CLIENTS, MONTHS, OPS, OPS_LOWER_IS_BETTER, TYPES, WEEKS, FAILED, REASONS, txRequest, txResponse } from "./report-data.js";
const { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } = RC;

const monthLabel = (m) => new Date(m + "-15").toLocaleDateString("en-US", { month: "short" });
const fmtBy = { int: (v) => int(v), dec1: (v) => num(v, 1), dec2: (v) => v.toFixed(2) };

// ---------- Report definitions (what the registry row stores for a native report) ----------
const SPECS = {
  "overall-operations": {
    id: "overall-operations", title: "Overall Operations", category: "Operations",
    source: "reporting.monthly_operations", grain: "month",
    filters: [{ field: "year", type: "year", default: 2026 }, { field: "client_id", type: "client", default: "all" }],
    blocks: [{ type: "pivot", rows: "metric", columns: "month", total: "year", sparkline: true, heat: "per_row" }],
    access: { roles: ["usefull_admin", "usefull_team"] }, cache: "1h",
  },
  "container-type": {
    id: "container-type", title: "Checkouts – Container Type", category: "Checkouts",
    source: "reporting.weekly_checkouts_by_type", grain: "week",
    filters: [{ field: "client_id", type: "client" }, { field: "checkout_method", type: "enum", options: ["app", "station"] },
      { field: "week", type: "date_range", default: "this_year" }],
    blocks: [{ type: "kpis", measures: ["checkouts", "top_type", "app_share"] },
      { type: "stacked_bar", x: "week", series: "container_type", y: "checkouts", max_series: 4, other: true, share_toggle: true },
      { type: "table", rows: "container_type", columns: ["checkouts", "share", "vs_prior_period"] }],
    access: { roles: ["usefull_admin", "usefull_team", "client_admin"], row_filter: "client_id = :viewer_client_id" }, cache: "1h",
  },
  "failed-transactions": {
    id: "failed-transactions", title: "Failed Transactions", category: "Transactions",
    source: "reporting.failed_transactions", grain: "transaction",
    filters: [{ field: "q", type: "search", fields: ["user_name", "user_email", "tx_id"] }, { field: "processor", type: "enum" },
      { field: "reason", type: "enum" }, { field: "user_active", type: "boolean", default: true }],
    blocks: [{ type: "kpis", measures: ["failed_count", "failed_amount", "users", "top_reason"] },
      { type: "table", rows: "transaction", group_by: ["user"], sort: "-amount", row_detail: ["tx_request", "tx_response"], page_size: 50 }],
    access: { roles: ["usefull_admin"] }, cache: "15m",
  },
};

// ---------- Catalog ----------
function Catalog({ open, mine, create }) {
  const [q, setQ] = useState("");
  const list = REPORTS.filter((r) => !q || (r.title + r.category + r.kind).toLowerCase().includes(q.toLowerCase()));
  const nativeN = REPORTS.filter((r) => r.status === "native").length;
  return html`<div class="rp">
    <div class="dz-head rp-head"><h2 class="ant-typography">Reports</h2>
      <span class="rp-head-actions"><button class="ant-btn ant-btn-primary" onClick=${create}>New report</button></span></div>
    <div class="dz-filters">
      <span class="ant-input-affix rp-search"><span class="muted">⌕</span><input placeholder="Search reports" value=${q} onInput=${(e) => setQ(e.target.value)} /></span>
      <span class="dz-muted">${nativeN} of ${REPORTS.length} reports native</span>
      <div class="rp-progress"><i style=${{ width: pct(nativeN / REPORTS.length, 1) }} /></div>
    </div>
    <div class="rp-cats">
    ${mine.length ? html`<section class="rp-cat rp-mine"><h3>My reports</h3>
      ${mine.filter((r) => !q || r.spec.title.toLowerCase().includes(q.toLowerCase())).map((r) => html`<button key=${r.id} class="rp-item" onClick=${() => open("mine:" + r.id)}>
        <span class="rp-item-title">${r.spec.title}</span><span class="rp-item-meta">${SOURCES[r.spec.source]?.label} · ${r.spec.chart}</span>
        <span class="ant-tag ant-tag-processing">Draft</span></button>`)}
    </section>` : null}
    ${CATEGORIES.map((cat) => {
      const items = list.filter((r) => r.category === cat);
      if (!items.length) return null;
      return html`<section key=${cat} class="rp-cat"><h3>${cat}</h3>
        ${items.map((r) => html`<button key=${r.id} class=${"rp-item" + (r.status === "native" ? "" : " looker")} onClick=${() => open(r.id)}>
          <span class="rp-item-title">${r.title}</span>
          <span class="rp-item-meta">${r.kind}</span>
          ${r.status === "native" ? html`<span class="ant-tag ant-tag-success">Native</span>` : html`<span class="ant-tag">Looker</span>`}
        </button>`)}
      </section>`;
    })}</div>
  </div>`;
}

function Frame({ id, back, children, onExport, onSpec, native, onDuplicate }) {
  const r = REPORTS.find((x) => x.id === id);
  return html`<div class="rp">
    <div class="rp-crumb"><a href="#" onClick=${(e) => { e.preventDefault(); back(); }}>Reports</a><span>/</span><span>${r.category}</span></div>
    <div class="dz-head rp-head">
      <h2 class="ant-typography">${r.title}</h2>
      ${r.refresh ? html`<span class="dz-updated">Updated 4:08 PM · refreshes ${r.refresh.toLowerCase()}</span>` : null}
      ${native ? html`<span class="rp-head-actions">
        <button class="ant-btn" onClick=${onDuplicate}>Duplicate and edit</button>
        <button class="ant-btn" onClick=${onSpec}>Definition</button>
        <button class="ant-btn" onClick=${onExport}>Export CSV</button>
      </span>` : null}
    </div>
    ${children}
  </div>`;
}

function SpecDrawer({ id, close }) {
  const r = REPORTS.find((x) => x.id === id);
  return html`<div class="rp-drawer-mask" onClick=${close}>
    <aside class="rp-drawer" onClick=${(e) => e.stopPropagation()}>
      <header><h3>${r.title}</h3><button class="ant-btn ant-btn-text" onClick=${close} aria-label="Close">✕</button></header>
      <dl class="rp-dl">
        <dt>Source</dt><dd><code>${r.source}</code></dd><dt>Who sees it</dt><dd>${r.audience}</dd><dt>Refresh</dt><dd>${r.refresh}</dd>
      </dl>
      <h4>Report definition</h4>
      <pre class="rp-json">${JSON.stringify(SPECS[id], null, 2)}</pre>
    </aside>
  </div>`;
}

// ---------- 1. Overall Operations: a spreadsheet with a little help ----------
function OverallOperations({ setExport }) {
  const [heat, setHeat] = useState(true);
  const [sel, setSel] = useState("cups");
  const [client, setClient] = useState("");
  setExport(() => () => downloadCsv("overall-operations.csv", [["Metric", ...MONTHS], ...OPS.map((r) => [r.label, ...r.values])]));
  let group = "";
  return html`<div>
    <div class="dz-filters">
      <${Select} value="2026" onChange=${() => {}} label="Year" options=${[["2026", "2026"], ["2025", "2025"]]} />
      <${Select} value=${client} onChange=${setClient} label="Client" options=${[["", "All clients"], ...CLIENTS.map((c) => [c, c])]} />
      <label class="ant-checkbox-wrapper"><input type="checkbox" checked=${heat} onChange=${(e) => setHeat(e.target.checked)} />Shade by row</label>
    </div>
    <div class="dz-card rp-sheet-card"><div class="rp-sheet-wrap">
      <table class="rp-sheet">
        <thead><tr><th class="sticky">Metric</th><th class="trend">Trend</th><th class="tot">2026</th>
          ${MONTHS.map((m, i) => html`<th key=${m}>${monthLabel(m)}${i === 11 ? html`<small>to date</small>` : null}</th>`)}</tr></thead>
        <tbody>${OPS.map((r) => {
          const max = Math.max(...r.values), min = Math.min(...r.values);
          const avg = r.key === "monthly" || ["water", "emissions", "trash", "lost", "found"].includes(r.key);
          const total = avg ? r.values.reduce((s, v) => s + v, 0) : r.values.slice(0, 11).reduce((s, v) => s + v, 0) / 11;
          const head = r.group !== group ? (group = r.group, html`<tr class="grp" key=${"g" + r.group}><td class="sticky" colSpan=${15}>${r.group}</td></tr>`) : null;
          return html`${head}<tr key=${r.key} class=${sel === r.key ? "on" : ""} onClick=${() => setSel(r.key)}>
            <td class="sticky">${r.label}</td>
            <td class="trend"><${Spark} data=${r.values.map((v) => ({ v }))} k="v" width=${96} height=${24}
              color=${OPS_LOWER_IS_BETTER.has(r.key) ? C.gold : C.teal} /></td>
            <td class="tot">${fmtBy[r.fmt](avg ? total : +total.toFixed(2))}${avg ? null : html`<small>avg</small>`}</td>
            ${r.values.map((v, i) => {
              const t = max === min ? 0 : (v - min) / (max - min);
              const bad = OPS_LOWER_IS_BETTER.has(r.key);
              const bg = heat ? (bad ? `rgba(191,130,18,${(t * 0.22).toFixed(3)})` : `rgba(0,152,163,${(t * 0.2).toFixed(3)})`) : "";
              const prev = r.values[i - 1], ch = i ? (v - prev) / prev : null;
              return html`<td key=${i} style=${{ background: bg }} title=${i ? `${ch >= 0 ? "+" : ""}${pct(ch)} vs ${monthLabel(MONTHS[i - 1])}` : ""}>${fmtBy[r.fmt](v)}</td>`;
            })}
          </tr>`;
        })}</tbody>
      </table>
    </div></div>
    <${Card} title=${OPS.find((r) => r.key === sel).label} className="rp-mt">
      <${ResponsiveContainer} width="100%" height=${200}>
        <${BarChart} data=${OPS.find((r) => r.key === sel).values.map((v, i) => ({ m: monthLabel(MONTHS[i]), v, partial: i === 11 }))}
          margin=${{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="24%">
          <${CartesianGrid} vertical=${false} stroke=${C.grid} />
          <${XAxis} dataKey="m" ...${axisX} />
          <${YAxis} ...${axisY} tickFormatter=${kfmt} />
          <${Tooltip} cursor=${hoverFill} content=${html`<${ChartTooltip} title=${(p) => p.m + (p.partial ? " (to date)" : "")}
            rows=${(p) => [{ color: C.teal, label: OPS.find((r) => r.key === sel).label, value: num(p.v, 2) }]} />`} />
          <${Bar} dataKey="v" fill=${C.teal} radius=${[4, 4, 0, 0]} animationDuration=${400} />
        </${BarChart}>
      </${ResponsiveContainer}>
    </${Card}>
  </div>`;
}

// ---------- 2. Checkouts – Container Type: chart first ----------
const RANGES = [["90", "Last 90 days"], ["fall", "Fall semester"], ["year", "This year"]];
function ContainerType({ setExport }) {
  const [client, setClient] = useState("");
  const [method, setMethod] = useState("");
  const [range, setRange] = useState("year");
  const [mode, setMode] = useState("count");
  const [view, setView] = useState("chart");

  const rows = useMemo(() => WEEKS.filter((w) => (!client || w.client === client) && (!method || (method === "app") === w.app)
    && (range === "year" || w.week >= (range === "fall" ? "2026-08-17" : "2026-09-01"))), [client, method, range]);
  // Top 4 types get the palette in a fixed order; the rest fold into Other
  const totals = TYPES.map((t) => ({ t, n: rows.filter((r) => r.type === t).reduce((s, r) => s + r.n, 0) })).sort((a, b) => b.n - a.n);
  const top = totals.slice(0, 4).map((x) => x.t);
  const series = [...top.map((t, i) => ({ key: t, color: SERIES[i] })), { key: "Other", color: C.other }];
  const weeks = useMemo(() => {
    const m = new Map();
    for (const r of rows) { const o = m.get(r.week) || { week: r.week, total: 0 }; const k = top.includes(r.type) ? r.type : "Other";
      o[k] = (o[k] || 0) + r.n; o.total += r.n; m.set(r.week, o); }
    return [...m.values()].sort((a, b) => a.week.localeCompare(b.week));
  }, [rows, top.join()]);
  const total = totals.reduce((s, x) => s + x.n, 0);
  const app = rows.filter((r) => r.app).reduce((s, r) => s + r.n, 0);
  setExport(() => () => downloadCsv("checkouts-container-type.csv", [["Week", ...series.map((s) => s.key), "Total"],
    ...weeks.map((w) => [w.week, ...series.map((s) => w[s.key] || 0), w.total])]));

  return html`<div>
    <div class="dz-filters">
      <${Segmented} value=${range} options=${RANGES} onChange=${setRange} />
      <${Select} value=${client} onChange=${setClient} label="Client" options=${[["", "All clients"], ...CLIENTS.map((c) => [c, c])]} />
      <${Select} value=${method} onChange=${setMethod} label="Checkout method" options=${[["", "App and station"], ["app", "App checkout"], ["station", "Station checkout"]]} />
    </div>
    <div class="dz-kpis four">
      <${Kpi} label="Checkouts" value=${int(total)} sub=${`${weeks.length} weeks`} spark=${html`<${Spark} data=${weeks} k="total" />`} />
      <${Kpi} label="Most used type" value=${top[0] || "—"} accent=${SERIES[0]} sub=${total ? `${pct(totals[0].n / total)} of checkouts` : ""} />
      <${Kpi} label="Busiest week" value=${weeks.length ? short(weeks.reduce((a, b) => (b.total > a.total ? b : a)).week) : "—"}
        sub=${weeks.length ? `${int(Math.max(...weeks.map((w) => w.total)))} checkouts` : ""} />
      <${Kpi} label="App checkouts" value=${pct(app / total)} sub=${`${int(app)} of ${int(total)}`} />
    </div>
    <${Card} title="Weekly checkouts by container type" extra=${html`<div class="rp-tools">
      <${Segmented} size="small" value=${mode} onChange=${setMode} options=${[["count", "Checkouts"], ["share", "Share"]]} />
      <${Segmented} size="small" value=${view} onChange=${setView} options=${[["chart", "Chart"], ["table", "Table"]]} /></div>`}>
      <${Legend} items=${series.map((s) => ({ label: s.key, color: s.color }))} />
      ${view === "chart" ? html`<${ResponsiveContainer} width="100%" height=${340}>
        <${BarChart} data=${weeks} stackOffset=${mode === "share" ? "expand" : "none"} margin=${{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="14%">
          <${CartesianGrid} vertical=${false} stroke=${C.grid} />
          <${XAxis} dataKey="week" ...${axisX} tickFormatter=${short} minTickGap=${24} />
          <${YAxis} ...${axisY} tickFormatter=${mode === "share" ? (v) => pct(v) : kfmt} />
          <${Tooltip} cursor=${hoverFill} content=${html`<${ChartTooltip} title=${(p) => "Week of " + short(p.week)}
            rows=${(p) => [...series.filter((s) => p[s.key]).reverse().map((s) => ({ color: s.color, label: s.key,
              value: mode === "share" ? pct(p[s.key] / p.total) : int(p[s.key]) })), { label: "Total", value: int(p.total) }]} />`} />
          ${series.map((s, i) => html`<${Bar} key=${s.key} dataKey=${s.key} stackId="a" fill=${s.color} stroke="#fff" strokeWidth=${1}
            radius=${i === series.length - 1 ? [3, 3, 0, 0] : 0} animationDuration=${400} />`)}
        </${BarChart}>
      </${ResponsiveContainer}>` : html`<div class="rp-sheet-wrap short"><table class="rp-sheet compact">
        <thead><tr><th class="sticky">Week of</th>${series.map((s) => html`<th key=${s.key}>${s.key}</th>`)}<th class="tot">Total</th></tr></thead>
        <tbody>${weeks.map((w) => html`<tr key=${w.week}><td class="sticky">${short(w.week)}</td>
          ${series.map((s) => html`<td key=${s.key}>${int(w[s.key] || 0)}</td>`)}<td class="tot">${int(w.total)}</td></tr>`)}</tbody>
      </table></div>`}
    </${Card}>
    <${Card} title="By container type" className="rp-mt">
      <table class="ant-table middle rp-types">
        <thead><tr><th>Container type</th><th class="num">Checkouts</th><th>Share</th></tr></thead>
        <tbody>${totals.filter((x) => x.n).map((x) => {
          const sIdx = top.indexOf(x.t);
          return html`<tr key=${x.t}><td><i class="rp-swatch" style=${{ background: sIdx >= 0 ? SERIES[sIdx] : C.other }} />${x.t}</td>
            <td class="num">${int(x.n)}</td>
            <td><div class="dz-rate"><div class="dz-meter"><i style=${{ width: pct(x.n / totals[0].n, 1), background: sIdx >= 0 ? SERIES[sIdx] : C.other }} /></div>
              <span>${pct(x.n / total, 1)}</span></div></td></tr>`;
        })}</tbody>
      </table>
    </${Card}>
  </div>`;
}

// ---------- 3. Failed Transactions: row-level table ----------
function FailedTransactions({ setExport }) {
  const [q, setQ] = useState("");
  const [proc, setProc] = useState("");
  const [reason, setReason] = useState("");
  const [activeOnly, setActiveOnly] = useState(true);
  const [byUser, setByUser] = useState(false);
  const [open, setOpen] = useState(null);
  const rows = FAILED.filter((t) => (!q || (t.user.name + t.user.email + t.tx).toLowerCase().includes(q.toLowerCase()))
    && (!proc || t.processor === proc) && (!reason || t.reason.key === reason) && (!activeOnly || t.user.active));
  const amount = rows.reduce((s, t) => s + t.amount, 0);
  const users = new Map(); for (const t of rows) { const u = users.get(t.user.id) || { user: t.user, n: 0, amount: 0, last: "", reasons: new Set(), max: 0 };
    u.n++; u.amount += t.amount; u.max = Math.max(u.max, t.amount); if (t.date > u.last) u.last = t.date; u.reasons.add(t.reason.label); users.set(t.user.id, u); }
  const byReason = REASONS.map((r) => ({ label: r.label, n: rows.filter((t) => t.reason.key === r.key).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  const maxAmt = Math.max(1, ...rows.map((t) => t.amount));
  const procs = [...new Set(FAILED.map((t) => t.processor))];
  setExport(() => () => downloadCsv("failed-transactions.csv", [["User ID", "User name", "Email", "Active", "Tx ID", "Processor", "Date", "Reason", "Amount"],
    ...rows.map((t) => [t.user.id, t.user.name, t.user.email, t.user.active ? "Yes" : "No", t.tx, t.processor, t.date, t.reason.label, t.amount])]));

  return html`<div>
    <div class="dz-filters">
      <span class="ant-input-affix rp-search"><span class="muted">⌕</span><input placeholder="Name, email or transaction ID" value=${q} onInput=${(e) => setQ(e.target.value)} /></span>
      <${Select} value=${proc} onChange=${setProc} label="Payment processor" options=${[["", "All processors"], ...procs.map((p) => [p, p])]} />
      <${Select} value=${reason} onChange=${setReason} label="Reason" options=${[["", "All reasons"], ...REASONS.map((r) => [r.key, r.label])]} />
      <label class="ant-checkbox-wrapper"><input type="checkbox" checked=${activeOnly} onChange=${(e) => setActiveOnly(e.target.checked)} />Active users only</label>
    </div>
    <div class="dz-kpis four">
      <${Kpi} label="Failed transactions" value=${int(rows.length)} sub="Mar 1 – Dec 4" />
      <${Kpi} label="Amount not collected" value=${usd(amount)} accent=${C.gold} sub=${`largest ${usd(maxAmt, 2)}`} />
      <${Kpi} label="Users affected" value=${int(users.size)} sub=${`${[...users.values()].filter((u) => u.n > 2).length} failed 3+ times`} />
      <div class="dz-kpi rp-reasons"><div class="dz-kpi-label">Top reasons</div>
        ${byReason.slice(0, 3).map((r) => html`<div class="rp-reason" key=${r.label}><span>${r.label}</span><b>${r.n}</b>
          <div class="dz-meter"><i style=${{ width: pct(r.n / byReason[0].n, 1), background: C.teal }} /></div></div>`)}
      </div>
    </div>
    <div class="dz-card rp-table-card">
      <header class="dz-card-head"><h3>${byUser ? `${users.size} users` : `${rows.length} transactions`}</h3>
        <${Segmented} size="small" value=${byUser ? "user" : "tx"} onChange=${(v) => setByUser(v === "user")} options=${[["tx", "Transactions"], ["user", "By user"]]} /></header>
      <div class="rp-sheet-wrap tall">
      ${byUser ? html`<table class="ant-table middle rp-tx">
        <thead><tr><th>User</th><th>Client</th><th class="num">Failures</th><th>Reasons</th><th>Last failure</th><th class="num">Total not collected</th></tr></thead>
        <tbody>${[...users.values()].sort((a, b) => b.amount - a.amount).map((u) => html`<tr key=${u.user.id} onClick=${() => { setQ(u.user.email); setByUser(false); }}>
          <td><div class="rp-user"><b>${u.user.name}</b><span>${u.user.email}</span></div></td><td>${u.user.client}</td>
          <td class="num">${u.n > 2 ? html`<span class="ant-tag ant-tag-warning">${u.n}</span>` : u.n}</td>
          <td>${[...u.reasons].map((r) => html`<span class="ant-tag" key=${r}>${r}</span>`)}</td>
          <td class="dz-nowrap">${short(u.last)}</td><td class="num">${usd(u.amount, 2)}</td></tr>`)}</tbody>
      </table>` : html`<table class="ant-table middle rp-tx">
        <thead><tr><th>User</th><th>Tx ID</th><th>Processor</th><th>Date</th><th>Reason</th><th class="num rp-amt-h">Amount</th></tr></thead>
        <tbody>${rows.map((t) => html`<tr key=${t.tx} onClick=${() => setOpen(t)}>
          <td><div class="rp-user"><b>${t.user.name}${t.user.active ? null : html` <span class="ant-tag">Inactive</span>`}</b><span>${t.user.email}</span></div></td>
          <td class="mono">${t.tx}</td><td>${t.processor}</td><td class="dz-nowrap">${short(t.date)}</td>
          <td><span class="ant-tag">${t.reason.label}</span></td>
          <td class="num rp-amt"><i style=${{ width: pct(t.amount / maxAmt, 1) }} /><span>${usd(t.amount, 2)}</span></td></tr>`)}</tbody>
      </table>`}
      </div>
    </div>
    ${open ? html`<div class="rp-drawer-mask" onClick=${() => setOpen(null)}><aside class="rp-drawer" onClick=${(e) => e.stopPropagation()}>
      <header><h3>Transaction ${open.tx}</h3><button class="ant-btn ant-btn-text" onClick=${() => setOpen(null)} aria-label="Close">✕</button></header>
      <dl class="rp-dl"><dt>User</dt><dd>${open.user.name} · ${open.user.email}</dd><dt>Client</dt><dd>${open.user.client}</dd>
        <dt>Amount</dt><dd>${usd(open.amount, 2)}</dd><dt>Reason</dt><dd>${open.reason.label} (code ${open.reason.code})</dd>
        <dt>Date</dt><dd>${short(open.date)}, 2026</dd></dl>
      <h4>Request</h4><pre class="rp-json">${JSON.stringify(txRequest(open), null, 2)}</pre>
      <h4>Response</h4><pre class="rp-json">${JSON.stringify(txResponse(open), null, 2)}</pre>
    </aside></div>` : null}
  </div>`;
}

const NATIVE = { "overall-operations": OverallOperations, "container-type": ContainerType, "failed-transactions": FailedTransactions };

function LookerPlaceholder({ id }) {
  const r = REPORTS.find((x) => x.id === id);
  return html`<div class="rp-looker"><div class="rp-looker-box">
    <b>${r.title}</b><span>Still served from Looker Studio (iframe)</span>
  </div></div>`;
}

function MyReport({ item, back, edit, remove }) {
  return html`<div class="rp">
    <div class="rp-crumb"><a href="#" onClick=${(e) => { e.preventDefault(); back(); }}>Reports</a><span>/</span><span>My reports</span></div>
    <div class="dz-head rp-head"><h2 class="ant-typography">${item.spec.title}</h2><span class="ant-tag ant-tag-processing">Draft</span>
      <span class="rp-head-actions">
        <button class="ant-btn" onClick=${remove}>Delete</button>
        <button class="ant-btn" onClick=${() => exportSpec(item.spec)}>Export CSV</button>
        <button class="ant-btn ant-btn-primary" onClick=${edit}>Edit</button>
      </span></div>
    <${Card} title=${SOURCES[item.spec.source].label} extra=${html`<span class="dz-muted">${SOURCES[item.spec.source].view}</span>`}>
      <${RenderSpec} spec=${item.spec} height=${420} />
    </${Card}>
  </div>`;
}

function ReportsPage({ initial }) {
  const [id, setId] = useState(initial || "");
  const [spec, setSpec] = useState(false);
  const [draft, setDraft] = useState(null); // { spec, id? } while building
  const [mine, setMine] = useState(loadMine());
  const go = (next) => { setId(next); setDraft(null); const u = new URL(location.href); next ? u.searchParams.set("report", next) : u.searchParams.delete("report");
    history.replaceState(null, "", u); window.scrollTo(0, 0); };
  const build = (s, editId) => { setDraft({ spec: s, id: editId }); window.scrollTo(0, 0); };
  const save = (s) => {
    const list = [...mine]; const rid = draft.id || Date.now().toString(36);
    const i = list.findIndex((r) => r.id === rid); if (i >= 0) list[i] = { id: rid, spec: s }; else list.unshift({ id: rid, spec: s });
    setMine(list); saveMine(list); go("mine:" + rid);
  };
  if (draft) return html`<${Builder} initial=${draft.spec} onSave=${save} onCancel=${() => setDraft(null)} />`;
  if (!id) return html`<${Catalog} open=${go} mine=${mine} create=${() => build(BLANK)} />`;
  if (id.startsWith("mine:")) {
    const item = mine.find((r) => "mine:" + r.id === id);
    if (!item) return html`<${Catalog} open=${go} mine=${mine} create=${() => build(BLANK)} />`;
    return html`<${MyReport} item=${item} back=${() => go("")} edit=${() => build(item.spec, item.id)}
      remove=${() => { const list = mine.filter((r) => r.id !== item.id); setMine(list); saveMine(list); go(""); }} />`;
  }
  const Native = NATIVE[id];
  return html`<${Frame} id=${id} back=${() => go("")} onSpec=${() => setSpec(true)} native=${!!Native}
    onDuplicate=${() => build(PRESETS[id] || BLANK)} onExport=${() => window.__rpExport?.()()}>
    ${Native ? html`<${Native} setExport=${(f) => { window.__rpExport = f; }} />` : html`<${LookerPlaceholder} id=${id} />`}
    ${spec && Native ? html`<${SpecDrawer} id=${id} close=${() => setSpec(false)} />` : null}
  </${Frame}>`;
}

export function renderReports(page, initial) {
  mount(page, html`<${ReportsPage} initial=${initial} />`);
}
