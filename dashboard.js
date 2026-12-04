// Home → native dashboard (replaces the Looker Studio iframe). Tabs: Overview and Stadium (cup orders from a stadium POS).
import { html, useMemo, useState, RC, C, Card, Segmented, Legend, Spark, Kpi, ChartTooltip, mount, unmount,
  int, pct, usd, kfmt, dur, short, longDate, clock, median } from "./ui.js";
import { CUPS, EVENTS, SPORTS, NOW, FEE, WINDOW_HOURS, PRICE, GRAMS_PER_CUP, BASELINE_CUPS } from "./stadium-data.js";
const { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, AreaChart, Area, ReferenceLine, LabelList } = RC;
const STATUS_SERIES = [
  { key: "returned", label: "Returned", color: C.teal },
  { key: "late", label: "Returned after purchase", color: C.indigo },
  { key: "purchased", label: "Purchased", color: C.gold },
  { key: "out", label: "Still out", color: C.out },
];

const nowMs = new Date(NOW).getTime();

// ---------- aggregation (what the API endpoint would return; computed client-side here) ----------
function summarize(cups) {
  const s = { served: cups.length, returned: 0, late: 0, purchased: 0, out: 0, collected: 0, refunded: 0, uncollected: 0, orders: new Set(), retMins: [] };
  for (const c of cups) {
    s.orders.add(c.order);
    if (c.out) s.out++;
    else if (c.late) s.late++;
    else if (c.retMin != null) { s.returned++; s.retMins.push(c.retMin); }
    else s.purchased++;
    if (c.purchased) { if (c.collected) s.collected++; else s.uncollected++; }
    if (c.refunded) s.refunded++;
  }
  const settled = s.served - s.out;
  return { ...s, orders: s.orders.size, settled, rate: s.returned / settled, medianMin: median(s.retMins),
    purchasedAll: s.late + s.purchased, net: (s.collected - s.refunded) * FEE };
}


// ---------- Stadium tab ----------
const RANGES = [["7", "Last 7 days"], ["30", "Last 30 days"], ["season", "Season"]];

function Stadium({ onOpenOrders }) {
  const [range, setRange] = useState("season");
  const [sport, setSport] = useState("");
  const [eventId, setEventId] = useState("");
  const [shareMode, setShareMode] = useState("count");

  const events = useMemo(() => EVENTS.filter((e) => {
    if (sport && e.sport !== sport) return false;
    if (range !== "season" && e.startMs < nowMs - Number(range) * 864e5) return false;
    return true;
  }), [range, sport]);
  const focus = EVENTS.find((e) => e.id === eventId);
  const scopeIdx = new Set((focus ? [focus] : events).map((e) => EVENTS.indexOf(e)));
  const cups = useMemo(() => CUPS.filter((c) => scopeIdx.has(c.e)), [range, sport, eventId]);
  const S = useMemo(() => summarize(cups), [cups]);

  const perEvent = useMemo(() => events.map((e) => {
    const i = EVENTS.indexOf(e), s = summarize(CUPS.filter((c) => c.e === i));
    return { id: e.id, label: short(e.date), name: e.name, date: e.date, sport: e.sport, venue: e.venue,
      returned: s.returned, late: s.late, purchased: s.purchased, out: s.out, served: s.served, rate: s.rate,
      medianMin: s.medianMin, net: s.net, collected: s.collected, refunded: s.refunded, uncollected: s.uncollected };
  }), [events]);

  // Cumulative share of settled cups back, by hours after sale (late returns show past the window line)
  const curve = useMemo(() => {
    const settled = cups.filter((c) => !c.out), n = settled.length || 1;
    const mins = settled.filter((c) => c.retMin != null).map((c) => c.retMin).sort((a, b) => a - b);
    const out = []; let j = 0;
    for (let h = 0; h <= 16; h += 0.25) { while (j < mins.length && mins[j] <= h * 60) j++; out.push({ h, share: j / n }); }
    return out;
  }, [cups]);

  // Cups sold per 10 minutes, relative to the event's start
  const flow = useMemo(() => {
    const b = new Map();
    for (const c of cups) { const m = Math.floor((c.soldMs - EVENTS[c.e].startMs) / 6e5) * 10; b.set(m, (b.get(m) || 0) + 1); }
    const n = focus ? 1 : Math.max(1, scopeIdx.size), rows = [];
    for (let m = -60; m <= 200; m += 10) rows.push({ m, cups: (b.get(m) || 0) / n });
    return rows;
  }, [cups]);

  // One event: cumulative cups sold vs cups back, in 15-minute steps from an hour before start
  const timeline = useMemo(() => {
    if (!focus) return [];
    const t0 = focus.startMs - 3600e3, rows = [];
    const sold = cups.map((c) => c.soldMs).sort((a, b) => a - b);
    const back = cups.filter((c) => c.retMin != null).map((c) => c.soldMs + c.retMin * 60e3).sort((a, b) => a - b);
    let i = 0, j = 0;
    for (let t = t0; t <= Math.min(nowMs, focus.startMs + 7 * 3600e3); t += 15 * 6e4) {
      while (i < sold.length && sold[i] <= t) i++; while (j < back.length && back[j] <= t) j++;
      rows.push({ t, sold: i, back: j });
    }
    return rows;
  }, [cups]);

  const groupBy = (key) => {
    const g = new Map();
    for (const c of cups) { if (!c[key]) continue; const r = g.get(c[key]) || []; r.push(c); g.set(c[key], r); }
    return [...g].map(([name, list]) => ({ name, ...summarize(list) })).sort((a, b) => b.served - a.served);
  };
  const stands = groupBy("stand");
  const bins = (() => { const g = new Map(); for (const c of cups) if (c.bin) g.set(c.bin, (g.get(c.bin) || 0) + 1);
    return [...g].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n); })();

  const live = useMemo(() => {
    const open = CUPS.filter((c) => c.out); if (!open.length) return null;
    const i = open[0].e, all = CUPS.filter((c) => c.e === i), s = summarize(all);
    const closes = Math.max(...all.map((c) => c.soldMs)) + WINDOW_HOURS * 3600e3;
    return { e: EVENTS[i], s, back: all.filter((c) => c.retMin != null).length, closes };
  }, []);

  const plasticKg = (S.served * GRAMS_PER_CUP) / 1000;
  const sparkRate = perEvent.filter((p) => p.rate >= 0).map((p) => ({ v: p.rate }));

  return html`<div class="dz-stadium">
    <div class="dz-filters">
      <${Segmented} value=${range} options=${RANGES} onChange=${(v) => { setRange(v); setEventId(""); }} />
      <select class="ant-select" value=${sport} onChange=${(e) => { setSport(e.target.value); setEventId(""); }} aria-label="Sport">
        <option value="">All sports</option>
        ${Object.entries(SPORTS).map(([k, s]) => html`<option key=${k} value=${k}>${s.label}</option>`)}
      </select>
      <select class="ant-select dz-event-pick" value=${eventId} onChange=${(e) => setEventId(e.target.value)} aria-label="Event">
        <option value="">All events (${events.length})</option>
        ${[...events].reverse().map((e) => html`<option key=${e.id} value=${e.id}>${e.name} · ${short(e.date)}</option>`)}
      </select>
    </div>

    ${live && !focus ? html`<div class="dz-live">
      <span class="dz-live-dot" />
      <div class="dz-live-name"><b>${live.e.name}</b><span>Today · ${clock(live.e.startMs)} · window closes ${clock(live.closes)}</span></div>
      <div class="dz-live-stat"><b>${int(live.s.served)}</b><span>cups sold</span></div>
      <div class="dz-live-stat"><b>${int(live.back)}</b><span>back</span></div>
      <div class="dz-live-stat"><b>${int(live.s.out)}</b><span>still out</span></div>
      <div class="dz-live-bar" title=${pct(live.back / live.s.served) + " back"}>
        <i style=${{ width: pct(live.back / live.s.served, 1), background: C.teal }} /></div>
      <button class="ant-btn ant-btn-link" onClick=${() => setEventId(live.e.id)}>Open</button>
    </div>` : null}

    <div class="dz-kpis">
      <${Kpi} label="Cups served" value=${int(S.served)} sub=${`${int(S.orders)} orders · ${focus ? "1 event" : `${events.length} events`}`}
        spark=${!focus && perEvent.length > 2 ? html`<${Spark} data=${perEvent} k="served" />` : null} />
      <${Kpi} label="Return rate" value=${pct(S.rate, 1)} accent=${C.teal}
        sub=${`${int(S.returned)} of ${int(S.settled)} back in ${WINDOW_HOURS} h`}
        spark=${!focus && sparkRate.length > 2 ? html`<${Spark} data=${sparkRate} k="v" />` : null} />
      <${Kpi} label="Median time to return" value=${isFinite(S.medianMin) ? dur(S.medianMin) : "—"} sub="sale to bin scan" />
      <${Kpi} label="Cups purchased" value=${int(S.purchasedAll)} accent=${C.gold}
        sub=${`${usd(S.net)} net · ${int(S.refunded)} refunded`} />
      <${Kpi} label="Plastic avoided" value=${plasticKg >= 1000 ? (plasticKg / 1000).toFixed(2) : int(plasticKg)}
        unit=${plasticKg >= 1000 ? " t" : " kg"} sub=${`${pct(S.served / BASELINE_CUPS, 1)} of yearly single-use cups`} />
    </div>

    <div class="dz-grid">
      ${focus ? html`<${Card} className="span-8" title="Sold and back, through the day">
        <${Legend} items=${[{ label: "Cups sold", color: C.ink }, { label: "Cups back", color: C.teal }]} />
        <${ResponsiveContainer} width="100%" height=${280}>
          <${AreaChart} data=${timeline} margin=${{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <defs><linearGradient id="dzBack" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor=${C.teal} stopOpacity=${0.25} /><stop offset="100%" stopColor=${C.teal} stopOpacity=${0.02} />
            </linearGradient></defs>
            <${CartesianGrid} vertical=${false} stroke=${C.grid} />
            <${XAxis} dataKey="t" type="number" scale="time" domain=${["dataMin", "dataMax"]} tickLine=${false} axisLine=${{ stroke: C.grid }}
              tick=${{ fill: C.axis, fontSize: 12 }} tickFormatter=${clock} tickCount=${8} />
            <${YAxis} tickLine=${false} axisLine=${false} tick=${{ fill: C.axis, fontSize: 12 }} width=${44} tickFormatter=${kfmt} />
            <${ReferenceLine} x=${focus.startMs} stroke=${C.axis} strokeDasharray="3 3"
              label=${{ value: "Start", position: "insideTopLeft", fill: C.text2, fontSize: 11 }} />
            <${Tooltip} cursor=${{ stroke: C.axis, strokeDasharray: "3 3" }} content=${html`<${ChartTooltip} title=${(p) => clock(p.t)}
              rows=${(p) => [{ color: C.ink, label: "Cups sold", value: int(p.sold) }, { color: C.teal, label: "Cups back", value: int(p.back) },
                { label: "Out", value: int(p.sold - p.back) }]} />`} />
            <${Area} type="monotone" dataKey="sold" stroke=${C.ink} strokeWidth=${2} fill="none" activeDot=${{ r: 5, stroke: "#fff", strokeWidth: 2 }} />
            <${Area} type="monotone" dataKey="back" stroke=${C.teal} strokeWidth=${2} fill="url(#dzBack)" activeDot=${{ r: 5, stroke: "#fff", strokeWidth: 2 }} />
          </${AreaChart}>
        </${ResponsiveContainer}>
      </${Card}>` : html`      <${Card} className="span-8" title="Cups by event"
        extra=${html`<${Segmented} size="small" value=${shareMode} onChange=${setShareMode} options=${[["count", "Cups"], ["share", "Share"]]} />`}>
        <${Legend} items=${STATUS_SERIES.filter((s) => s.key !== "out" || S.out)} />
        <${ResponsiveContainer} width="100%" height=${280}>
          <${BarChart} data=${perEvent} stackOffset=${shareMode === "share" ? "expand" : "none"}
            margin=${{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="22%"
            onClick=${(st) => { const id = st?.activePayload?.[0]?.payload?.id; if (id) setEventId(id); }}>
            <${CartesianGrid} vertical=${false} stroke=${C.grid} />
            <${XAxis} dataKey="label" tickLine=${false} axisLine=${{ stroke: C.grid }} tick=${{ fill: C.axis, fontSize: 12 }} interval=${0}
              tickFormatter=${(v, i) => (perEvent.length > 14 && i % 2 ? "" : v)} />
            <${YAxis} tickLine=${false} axisLine=${false} tick=${{ fill: C.axis, fontSize: 12 }} width=${44}
              tickFormatter=${shareMode === "share" ? (v) => pct(v) : kfmt} />
            <${Tooltip} cursor=${{ fill: "rgba(0,152,163,.06)" }} content=${html`<${ChartTooltip}
              title=${(p) => html`${p.name}<small>${longDate(p.date)} · ${SPORTS[p.sport].venue}</small>`}
              rows=${(p) => [...STATUS_SERIES.filter((s) => p[s.key]).map((s) => ({ color: s.color, label: s.label, value: int(p[s.key]) })),
                { label: "Return rate", value: p.out ? "Window open" : pct(p.rate, 1) }]} />`} />
            ${STATUS_SERIES.map((s, i) => html`<${Bar} key=${s.key} dataKey=${s.key} name=${s.label} stackId="a" fill=${s.color}
              stroke="#fff" strokeWidth=${1} radius=${s.key === "purchased" || s.key === "out" ? [4, 4, 0, 0] : 0}
              isAnimationActive=${true} animationDuration=${450} cursor="pointer" />`)}
          </${BarChart}>
        </${ResponsiveContainer}>
      </${Card}>`}

      <${Card} className="span-4" title="When cups come back">
        <div class="dz-big"><b>${pct(curve.find((p) => p.h === 3)?.share ?? 0)}</b><span>back within 3 h of sale</span></div>
        <${ResponsiveContainer} width="100%" height=${216}>
          <${AreaChart} data=${curve} margin=${{ top: 10, right: 12, bottom: 0, left: 0 }}>
            <defs><linearGradient id="dzCurve" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor=${C.teal} stopOpacity=${0.28} /><stop offset="100%" stopColor=${C.teal} stopOpacity=${0.02} />
            </linearGradient></defs>
            <${CartesianGrid} vertical=${false} stroke=${C.grid} />
            <${XAxis} dataKey="h" type="number" domain=${[0, 16]} ticks=${[0, 2, 4, 6, 8, 10, 12, 14, 16]} tickLine=${false}
              axisLine=${{ stroke: C.grid }} tick=${{ fill: C.axis, fontSize: 12 }} tickFormatter=${(h) => h + "h"} />
            <${YAxis} domain=${[0, 1]} ticks=${[0, 0.25, 0.5, 0.75, 1]} tickFormatter=${(v) => pct(v)} tickLine=${false} axisLine=${false}
              tick=${{ fill: C.axis, fontSize: 12 }} width=${44} />
            <${ReferenceLine} x=${WINDOW_HOURS} stroke=${C.gold} strokeDasharray="4 4"
              label=${{ value: "Window closes", position: "insideTopRight", fill: C.text2, fontSize: 11, offset: 6 }} />
            <${Tooltip} cursor=${{ stroke: C.axis, strokeDasharray: "3 3" }} content=${html`<${ChartTooltip}
              title=${(p) => `${dur(p.h * 60)} after sale`} rows=${(p) => [{ color: C.teal, label: "Back", value: pct(p.share, 1) }]} />`} />
            <${Area} type="monotone" dataKey="share" stroke=${C.teal} strokeWidth=${2} fill="url(#dzCurve)" activeDot=${{ r: 5, stroke: "#fff", strokeWidth: 2 }} />
          </${AreaChart}>
        </${ResponsiveContainer}>
      </${Card}>

      <${Card} className="span-6" title="Sales through the game" extra=${html`<span class="dz-muted">cups per 10 min${focus ? "" : ", per event"}</span>`}>
        <${ResponsiveContainer} width="100%" height=${220}>
          <${BarChart} data=${flow} margin=${{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap=${2}>
            <${CartesianGrid} vertical=${false} stroke=${C.grid} />
            <${XAxis} dataKey="m" tickLine=${false} axisLine=${{ stroke: C.grid }} tick=${{ fill: C.axis, fontSize: 12 }}
              interval=${2} tickFormatter=${(m) => (m === 0 ? "Start" : (m > 0 ? "+" : "") + m)} />
            <${YAxis} tickLine=${false} axisLine=${false} tick=${{ fill: C.axis, fontSize: 12 }} width=${44} tickFormatter=${(v) => kfmt(Math.round(v))} />
            <${ReferenceLine} x=${0} stroke=${C.axis} strokeDasharray="3 3" />
            <${Tooltip} cursor=${{ fill: "rgba(0,152,163,.06)" }} content=${html`<${ChartTooltip}
              title=${(p) => (p.m < 0 ? `${-p.m} to ${-p.m - 10} min before start` : `${p.m} to ${p.m + 10} min after start`)}
              rows=${(p) => [{ color: C.teal, label: "Cups sold", value: p.cups < 10 ? p.cups.toFixed(1) : int(p.cups) }]} />`} />
            <${Bar} dataKey="cups" fill=${C.teal} radius=${[3, 3, 0, 0]} animationDuration=${450} />
          </${BarChart}>
        </${ResponsiveContainer}>
      </${Card}>

      <${Card} className="span-3" title="Stands">
        <div class="dz-rows">${stands.map((s) => html`<div class="dz-row" key=${s.name}>
          <div class="dz-row-top"><span>${s.name}</span><b>${int(s.served)}</b></div>
          <div class="dz-meter"><i style=${{ width: pct(s.served / stands[0].served, 1), background: C.teal }} /></div>
          <div class="dz-row-sub">${pct(s.rate, 1)} returned · ${int(s.purchasedAll)} purchased</div>
        </div>`)}</div>
      </${Card}>

      <${Card} className="span-3" title="Return bins">
        <div class="dz-rows">${bins.length ? bins.map((b) => html`<div class="dz-row" key=${b.name}>
          <div class="dz-row-top"><span>${b.name}</span><b>${int(b.n)}</b></div>
          <div class="dz-meter"><i style=${{ width: pct(b.n / bins[0].n, 1), background: C.teal }} /></div>
          <div class="dz-row-sub">${pct(b.n / bins.reduce((t, x) => t + x.n, 0))} of returns</div>
        </div>`) : html`<div class="dz-muted">No returns yet</div>`}</div>
      </${Card}>

      <${Card} className="span-12 dz-table-card" title="Events" extra=${html`<span class="dz-muted">${perEvent.length} events</span>`}>
        <table class="ant-table middle dz-table">
          <thead><tr><th>Event</th><th>Date</th><th class="num">Cups</th><th>Return rate</th><th class="num">Median return</th>
            <th class="num">Purchased</th><th class="num">Net purchases</th><th></th></tr></thead>
          <tbody>${[...perEvent].reverse().map((p) => html`<tr key=${p.id} class=${p.id === eventId ? "on" : ""} onClick=${() => { setEventId(p.id); document.querySelector(".dz")?.scrollIntoView({ behavior: "smooth" }); }}>
            <td><span class="dz-sport" style=${{ background: p.venue === "Harlan Arena" ? "#EEF0FA" : "#FBF3E4" }}>${SPORTS[p.sport].label}</span>${p.name.replace(/ \(.*\)$/, "")}</td>
            <td class="dz-nowrap">${longDate(p.date)}</td>
            <td class="num">${int(p.served)}</td>
            <td>${p.out ? html`<span class="ant-tag ant-tag-processing">Window open</span>` : html`<div class="dz-rate"><div class="dz-meter"><i style=${{ width: pct(p.rate, 1), background: C.teal }} /></div><span>${pct(p.rate, 1)}</span></div>`}</td>
            <td class="num">${isFinite(p.medianMin) ? dur(p.medianMin) : "—"}</td>
            <td class="num">${p.out ? html`<span class="ant-tag ant-tag-processing">${int(p.out)} out</span>` : int(p.late + p.purchased)}</td>
            <td class="num">${usd(p.net)}${p.uncollected ? html`<span class="dz-warn" title="Charge failed">  ${int(p.uncollected)} not collected</span>` : null}</td>
            <td class="num"><a href="#" onClick=${(e) => { e.preventDefault(); e.stopPropagation(); onOpenOrders(p.name); }}>Orders</a></td>
          </tr>`)}</tbody>
        </table>
      </${Card}>
    </div>
  </div>`;
}

// ---------- Overview tab: the current Home page, rebuilt natively (simulated numbers) ----------
const DAILY = [["Nov 27", 140], ["Nov 28", 95], ["Nov 29", 720], ["Nov 30", 4810], ["Dec 1", 4690], ["Dec 2", 4755], ["Dec 3", 4620]];
function Overview() {
  return html`<div>
    <div class="dz-filters"><${Segmented} value="7" onChange=${() => {}} options=${[["7", "Last week"], ["30", "Last 30 days"], ["sem", "Semester"]]} /></div>
    <div class="dz-kpis four">
      <${Kpi} label="Current checkouts" value="5,120" sub="containers out now" />
      <${Kpi} label="Average daily checkouts" value="2,833" sub="Nov 27 – Dec 3" spark=${html`<${Spark} data=${DAILY.map(([, v]) => ({ v }))} k="v" />`} />
      <${Kpi} label="Average usage period" value="15.4" unit=" hrs" sub="checkout to return" />
      <${Kpi} label="Average turnaround time" value="22.8" unit=" hrs" sub="return to next checkout" />
    </div>
    <div class="dz-grid">
      <${Card} className="span-8" title="Daily checkouts">
        <${ResponsiveContainer} width="100%" height=${300}>
          <${BarChart} data=${DAILY.map(([d, v]) => ({ d, v }))} margin=${{ top: 20, right: 8, bottom: 0, left: 0 }} barCategoryGap="28%">
            <${CartesianGrid} vertical=${false} stroke=${C.grid} />
            <${XAxis} dataKey="d" tickLine=${false} axisLine=${{ stroke: C.grid }} tick=${{ fill: C.axis, fontSize: 12 }} />
            <${YAxis} tickLine=${false} axisLine=${false} tick=${{ fill: C.axis, fontSize: 12 }} width=${44} tickFormatter=${kfmt} />
            <${Tooltip} cursor=${{ fill: "rgba(0,152,163,.06)" }} content=${html`<${ChartTooltip} rows=${(p) => [{ color: C.teal, label: "Checkouts", value: int(p.v) }]} />`} />
            <${Bar} dataKey="v" fill=${C.teal} radius=${[4, 4, 0, 0]}>
              <${LabelList} dataKey="v" position="top" formatter=${(v) => (v > 3000 ? kfmt(v) : "")} style=${{ fill: C.text2, fontSize: 12 }} />
            </${Bar}>
          </${BarChart}>
        </${ResponsiveContainer}>
      </${Card}>
      <${Card} className="span-4" title="Internal metrics">
        <div class="dz-metrics">
          <div><b>412</b><span>New user signups</span></div>
          <div><b>0.42%</b><span>Late return rate</span></div>
          <div><b>31 <small>/ 288</small></b><span>New frozen / total frozen</span></div>
          <div><b>264 <small>/ 4,980</small></b><span>New lost / total lost</span></div>
        </div>
      </${Card}>
    </div>
  </div>`;
}

function Dashboard({ onOpenOrders }) {
  const [tab, setTab] = useState(localStorage.getItem("dash:tab") || "stadium");
  const pick = (t) => { setTab(t); localStorage.setItem("dash:tab", t); };
  return html`<div class="dz">
    <div class="dz-head"><h2 class="ant-typography">USEFULL Insights</h2><span class="dz-updated">Updated ${clock(nowMs - 2 * 6e4)}</span></div>
    <div class="ant-tabs dz-tabs"><div class="ant-tabs-nav">
      ${[["overview", "Overview"], ["stadium", "Stadium"]].map(([k, l]) =>
        html`<div key=${k} class=${"ant-tabs-tab" + (tab === k ? " ant-tabs-tab-active" : "")} onClick=${() => pick(k)}>${l}</div>`)}
    </div></div>
    ${tab === "stadium" ? html`<${Stadium} onOpenOrders=${onOpenOrders} />` : html`<${Overview} />`}
  </div>`;
}

export function renderDashboard(page, opts) { mount(page, html`<${Dashboard} ...${opts} />`); }
