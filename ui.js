// Shared React + Recharts building blocks for every native report and dashboard.
// The admin panel already ships React 18 and Recharts 2 (package.json, unused today); here they load from esm.sh and
// htm stands in for JSX, so the prototype has no build step. In the real app each of these is a small .tsx component.
import React, { useMemo, useState, useEffect } from "https://esm.sh/react@18.3.1";
import { createRoot } from "https://esm.sh/react-dom@18.3.1/client";
import htm from "https://esm.sh/htm@3.1.1";
import * as RC from "https://esm.sh/recharts@2.15.0?deps=react@18.3.1,react-dom@18.3.1";

export { React, useMemo, useState, useEffect, createRoot, RC };
export const html = htm.bind(React.createElement);
const { ResponsiveContainer, LineChart, Line, YAxis } = RC;

// ---------- Theme ----------
// Categorical order is fixed (never cycled). Checked with the dataviz palette validator on white:
// lightness band, chroma floor, colorblind separation, normal-vision floor and 3:1 contrast all pass.
export const C = {
  teal: "#0098A3",   // brand #008C95, nudged for chroma
  gold: "#BF8212",   // brand gold #D5992C, darkened for contrast
  indigo: "#5E6BC0",
  rose: "#C2577A",
  other: "#A3ADB3",  // "Other" bucket, neutral
  out: "#D9DEE0",    // pending / still open, neutral
  ink: "#5B6770",    // neutral total line
  grid: "#EEF1F2", axis: "#8A9499", text2: "rgba(0,0,0,.6)",
};
export const SERIES = [C.teal, C.gold, C.indigo, C.rose];

// ---------- formatting ----------
export const int = (v) => Math.round(v).toLocaleString("en-US");
export const num = (v, d = 1) => (Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: d }));
export const pct = (v, d = 0) => (isFinite(v) ? (v * 100).toFixed(d) + "%" : "—");
export const usd = (v, d = 0) => "$" + v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const kfmt = (v) => (Math.abs(v) >= 1000 ? (v / 1000).toFixed(Math.abs(v) >= 10000 ? 0 : 1) + "k" : String(Math.round(v)));
export const dur = (min) => (min < 60 ? `${Math.round(min)} min` : `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, "0")} m`);
export const short = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const longDate = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
export const clock = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export const median = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Seeded randomness so every load shows the same simulated numbers
export function rng(seed) {
  let a = seed;
  const r = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.gauss = () => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  r.pick = (arr, w) => { if (!w) return arr[Math.floor(r() * arr.length)]; let x = r() * w.reduce((s, q) => s + q, 0);
    for (let i = 0; i < arr.length; i++) { x -= w[i]; if (x <= 0) return arr[i]; } return arr.at(-1); };
  return r;
}

// ---------- components ----------
export function ChartTooltip({ active, payload, label, title, rows }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  const list = rows ? rows(p, payload) : payload.map((x) => ({ color: x.color || x.fill, label: x.name, value: x.value }));
  return html`<div class="dz-tip">
    <div class="dz-tip-title">${title ? title(p, label) : label}</div>
    ${list.map((r) => html`<div class="dz-tip-row" key=${r.label}>
      ${r.color ? html`<i style=${{ background: r.color }} />` : html`<i class="none" />`}<span>${r.label}</span><b>${r.value}</b></div>`)}
  </div>`;
}

export function Card({ title, extra, children, className = "" }) {
  return html`<section class=${"dz-card " + className}>
    ${title || extra ? html`<header class="dz-card-head"><h3>${title}</h3><div class="dz-card-extra">${extra}</div></header>` : null}
    <div class="dz-card-body">${children}</div>
  </section>`;
}

export function Segmented({ value, options, onChange, size }) {
  return html`<div class=${"dz-seg" + (size === "small" ? " sm" : "")} role="tablist">
    ${options.map(([v, l]) => html`<button key=${v} role="tab" aria-selected=${value === v} class=${value === v ? "on" : ""} onClick=${() => onChange(v)}>${l}</button>`)}
  </div>`;
}

export function Select({ value, onChange, options, label, className = "" }) {
  return html`<select class=${"ant-select " + className} value=${value} aria-label=${label} onChange=${(e) => onChange(e.target.value)}>
    ${options.map(([v, l]) => html`<option key=${v} value=${v}>${l}</option>`)}</select>`;
}

export function Legend({ items }) {
  return html`<div class="dz-legend">${items.map((i) => html`<span key=${i.label}><i style=${{ background: i.color }} />${i.label}</span>`)}</div>`;
}

export function Spark({ data, k, color = C.teal, width = 84, height = 36 }) {
  return html`<div class="dz-spark" style=${{ width }}><${ResponsiveContainer} width="100%" height=${height}>
    <${LineChart} data=${data} margin=${{ top: 4, right: 2, bottom: 2, left: 2 }}>
      <${YAxis} hide domain=${["dataMin", "dataMax"]} />
      <${Line} type="monotone" dataKey=${k} stroke=${color} strokeWidth=${2} dot=${false} isAnimationActive=${false} connectNulls />
    </${LineChart}></${ResponsiveContainer}></div>`;
}

export function Kpi({ label, value, unit, sub, spark, accent }) {
  return html`<div class="dz-kpi">
    <div class="dz-kpi-label">${accent ? html`<i style=${{ background: accent }} />` : null}${label}</div>
    <div class="dz-kpi-value">${value}${unit ? html`<span class="unit">${unit}</span>` : null}</div>
    <div class="dz-kpi-foot"><span class="dz-kpi-sub">${sub}</span>${spark}</div>
  </div>`;
}

// Shared axis props so every chart looks the same
export const axisX = { tickLine: false, axisLine: { stroke: C.grid }, tick: { fill: C.axis, fontSize: 12 } };
export const axisY = { tickLine: false, axisLine: false, tick: { fill: C.axis, fontSize: 12 }, width: 44 };
export const hoverFill = { fill: "rgba(0,152,163,.06)" };

export function downloadCsv(name, rows) {
  const esc = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob([rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  a.click(); URL.revokeObjectURL(a.href);
}

// Mount a React tree into the shell's page container, replacing whatever was there
let root = null;
export function mount(page, tree) { unmount(); page.innerHTML = ""; root = createRoot(page); root.render(tree); }
export function unmount() { if (root) { root.unmount(); root = null; } }
