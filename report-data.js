// Simulated data for the native reports. Every client, person and email here is made up.
import { rng } from "./ui.js";

export const CLIENTS = ["Pioneer State University", "Ridgeline University", "Lakeshore College", "Summit Labs (corporate)",
  "Harborview Senior Living", "Bayside Medical Center"];

// ---------- Report catalog ----------
// The registry the Reports page is built from. In the real app this is a `reports` table (or a JSON file the API
// serves), so adding a report built from existing block types is a data change, not a release.
export const CATEGORIES = ["Operations", "Checkouts", "Returns", "USEFULL Users", "Late and Lost", "Transactions", "Data Sanity"];
export const REPORTS = [
  { id: "overall-operations", category: "Operations", title: "Overall Operations", kind: "Pivot table", status: "native",
    source: "reporting.monthly_operations", audience: "USEFULL staff", refresh: "Hourly" },
  { id: "operations-by-client", category: "Operations", title: "Operations by Client", kind: "Pivot table", status: "looker" },
  { id: "container-type", category: "Checkouts", title: "Checkouts – Container Type", kind: "Stacked bar chart", status: "native",
    source: "reporting.weekly_checkouts_by_type", audience: "USEFULL staff, client admins", refresh: "Hourly" },
  { id: "checkouts-by-location", category: "Checkouts", title: "Checkouts by Location", kind: "Chart + table", status: "looker" },
  { id: "checkouts-by-hour", category: "Checkouts", title: "Checkouts by Hour", kind: "Heatmap", status: "looker" },
  { id: "returns-by-bin", category: "Returns", title: "Returns by Bin", kind: "Chart + table", status: "looker" },
  { id: "return-times", category: "Returns", title: "Return Times", kind: "Distribution", status: "looker" },
  { id: "user-signups", category: "USEFULL Users", title: "Signups and Active Users", kind: "Line chart", status: "looker" },
  { id: "late-returns", category: "Late and Lost", title: "Late Returns", kind: "Table", status: "looker" },
  { id: "lost-inventory", category: "Late and Lost", title: "Lost Inventory", kind: "Table", status: "looker" },
  { id: "charge-history", category: "Transactions", title: "Charge History", kind: "Chart + table", status: "looker" },
  { id: "failed-transactions", category: "Transactions", title: "Failed Transactions", kind: "Data table", status: "native",
    source: "reporting.failed_transactions", audience: "USEFULL staff", refresh: "Every 15 min" },
  { id: "data-sanity", category: "Data Sanity", title: "Data Sanity Checks", kind: "Checklist", status: "looker" },
];

// ---------- Overall Operations: metric × month ----------
// Shape follows the academic year: busy Feb–Apr and Sep–Nov, quiet summer. December is month to date.
const SEASON = [0.55, 1.0, 0.8, 0.98, 0.45, 0.11, 0.09, 0.62, 2.2, 2.6, 2.05, 0.38];
export const MONTHS = SEASON.map((_, i) => `2026-${String(i + 1).padStart(2, "0")}`);
export const OPS = (() => {
  const r = rng(4021);
  const m = SEASON.map((s, i) => {
    const checkouts = Math.round(41000 * s * (1 + r.gauss() * 0.04));
    const days = i === 11 ? 4 : new Date(2026, i + 1, 0).getDate();
    const cups = 0.16 + r() * 0.06, bowls = 0.8 - cups - r() * 0.05;
    const users = Math.round(26000 + (i >= 8 ? 14000 : i >= 7 ? 6000 : 0) + r.gauss() * 900 - (i >= 4 && i <= 6 ? 6000 : 0));
    return {
      checkouts, days, users,
      clients: Math.round(i >= 4 && i <= 6 ? 12 + r() * 2 : 19 + r() * 4),
      locations: Math.round(i >= 7 ? 17 + r() * 3 : i >= 4 && i <= 6 ? 3 + r() * 2 : 4 + r() * 8),
      rental: +(i >= 7 ? 17 + r() * 4 : 33 + r() * 6).toFixed(0),
      perUser: +(1.25 + r() * 0.9).toFixed(2),
      late: +(2.5 + r() * 6).toFixed(2),
      lost: Math.round(checkouts * (0.002 + r() * 0.007)),
      cups, bowls,
    };
  });
  m[11].rental = 6;
  const row = (key, label, fmt, f, group) => ({ key, label, fmt, group, values: m.map(f) });
  return [
    row("monthly", "Monthly checkouts", "int", (x) => x.checkouts, "Volume"),
    row("daily", "Avg total daily checkouts", "int", (x) => Math.round(x.checkouts / x.days), "Volume"),
    row("bowls", "Avg daily bowl checkouts", "int", (x) => Math.round((x.checkouts * x.bowls) / x.days), "Volume"),
    row("cups", "Avg daily cup checkouts", "int", (x) => Math.round((x.checkouts * x.cups) / x.days), "Volume"),
    row("users", "Total active users", "int", (x) => x.users, "Volume"),
    row("perUser", "Avg containers per user", "dec2", (x) => x.perUser, "Volume"),
    row("water", "Water saved (gal)", "dec1", (x) => +(x.checkouts * 3.08).toFixed(1), "Impact"),
    row("emissions", "Emissions avoided (lbs)", "dec1", (x) => +(x.checkouts * 0.348).toFixed(1), "Impact"),
    row("trash", "Trash avoided (lbs)", "dec1", (x) => +(x.checkouts * 0.11).toFixed(1), "Impact"),
    row("rental", "Avg length of rental (hrs)", "int", (x) => x.rental, "Quality"),
    row("late", "Late returns %", "dec2", (x) => x.late, "Quality", true),
    row("lost", "Lost inventory", "int", (x) => x.lost, "Quality", true),
    row("found", "Lost inventory → returned", "int", (x) => Math.round(x.lost * (0.55 + 0.4 * ((x.lost % 7) / 7))), "Quality"),
    row("clients", "Clients live", "int", (x) => x.clients, "Footprint"),
    row("locations", "Checkout locations", "int", (x) => x.locations, "Footprint"),
  ];
})();
export const OPS_LOWER_IS_BETTER = new Set(["late", "lost"]);

// ---------- Checkouts by container type, weekly ----------
export const TYPES = ["Bowl", "46 oz Container", "33 oz Bowl", "Cup", "24 oz Cup", "16 oz Threaded", "Plastic Container"];
export const WEEKS = (() => {
  const r = rng(77), out = [];
  const start = new Date("2026-01-05T12:00:00");
  for (let w = 0; w < 48; w++) {
    const d = new Date(start.getTime() + w * 7 * 864e5);
    const iso = d.toISOString().slice(0, 10), mo = d.getMonth();
    const s = SEASON[mo] * (1 + r.gauss() * 0.06);
    const fall = iso >= "2026-08-17";
    // A new client with 46 oz containers and 33 oz bowls went live in the fall
    for (const client of CLIENTS) {
      const size = { "Pioneer State University": 1, "Ridgeline University": 0.55, "Lakeshore College": 0.35, "Summit Labs (corporate)": 0.18,
        "Harborview Senior Living": 0.08, "Bayside Medical Center": 0.1 }[client];
      const corporate = client.includes("corporate") || client.includes("Senior") || client.includes("Medical");
      const k = 5300 * s * size * (corporate ? 1 / Math.max(SEASON[mo], 0.6) * 0.9 : 1);
      const mix = {
        "Bowl": 0.42, "46 oz Container": fall && client === "Pioneer State University" ? 0.34 : 0.05,
        "33 oz Bowl": fall ? 0.18 : 0.02, "Cup": 0.1 + (client === "Ridgeline University" ? 0.12 : 0),
        "24 oz Cup": 0.015, "16 oz Threaded": 0.01, "Plastic Container": corporate ? 0.08 : 0.005,
      };
      for (const t of TYPES) for (const app of [true, false]) {
        const v = Math.round(k * mix[t] * (app ? 0.38 : 0.62) * (1 + r.gauss() * 0.08));
        if (v > 0) out.push({ week: iso, client, type: t, app, n: v });
      }
    }
  }
  return out;
})();

// ---------- Failed transactions ----------
const FIRST = ["Maya", "Jordan", "Priya", "Elliot", "Sofia", "Marcus", "Hannah", "Diego", "Aisha", "Noah", "Lena", "Owen", "Grace", "Tariq", "Chloe",
  "Mateo", "Ruby", "Isaac", "Nadia", "Caleb", "Zoe", "Felix", "Imani", "Henry"];
const LAST = ["Alvarez", "Brooks", "Chen", "Dalton", "Ellison", "Fischer", "Garcia", "Hughes", "Ito", "Jensen", "Kowalski", "Lindqvist", "Morales",
  "Nakamura", "Okafor", "Patel", "Quinn", "Rossi", "Sato", "Thornton", "Underwood", "Vega", "Whitaker", "Young"];
const DOMAIN = { "Pioneer State University": "pioneerstate.edu", "Ridgeline University": "ridgeline.edu", "Lakeshore College": "lakeshore.edu",
  "Summit Labs (corporate)": "summitlabs.example" };
const PROC = { "Pioneer State University": "TouchNet", "Ridgeline University": "CBORD", "Lakeshore College": "Transact", "Summit Labs (corporate)": "Stripe" };
export const REASONS = [
  { key: "funds", label: "Insufficient funds", code: "51" },
  { key: "account", label: "Campus account not found", code: "14" },
  { key: "frozen", label: "Account frozen", code: "62" },
  { key: "declined", label: "Card declined", code: "05" },
  { key: "session", label: "Session expired", code: "SESSION_EXPIRED" },
  { key: "timeout", label: "Processor timed out", code: "504" },
];
export const FAILED = (() => {
  const r = rng(913), rows = [];
  const clients = Object.keys(DOMAIN);
  const people = Array.from({ length: 26 }, (_, i) => {
    const client = r.pick(clients, [45, 25, 20, 10]);
    const f = FIRST[i % FIRST.length], l = LAST[(i * 7) % LAST.length];
    return { id: 1200 + Math.floor(r() * 88000), name: `${f} ${l}`, email: `${f[0].toLowerCase()}${l.toLowerCase()}${10 + Math.floor(r() * 89)}@${DOMAIN[client]}`,
      client, active: r() > 0.18, reason: r.pick(REASONS, [38, 18, 12, 16, 9, 7]) };
  });
  let tx = 13990;
  for (const p of people) {
    const repeats = r.pick([1, 1, 1, 2, 3, 4, 6, 9]);
    let amount = Math.round((8 + r() * 40) * 100) / 100;
    for (let k = 0; k < repeats; k++) {
      const day = new Date(Date.UTC(2026, 2, 1) + Math.floor(r() * 278) * 864e5).toISOString().slice(0, 10);
      const reason = r() < 0.8 ? p.reason : r.pick(REASONS);
      // Repeat failures retry the growing balance (lost-container fees add up)
      if (k) amount = Math.round((amount + 12 * Math.floor(1 + r() * 3)) * 100) / 100;
      rows.push({ tx: String(--tx), user: p, processor: PROC[p.client], date: day, reason, amount });
    }
  }
  return rows.sort((a, b) => b.amount - a.amount);
})();

export function txRequest(t) {
  return { baseurl: `https://payments.${t.user.email.split("@")[1]}/api/charge`, method: "POST",
    data: { SessionID: "•••• redacted", AccountID: "•••• " + String(t.user.id).slice(-4), Amount: t.amount.toFixed(2), Reference: `USEFULL-${t.tx}` } };
}
export function txResponse(t) {
  return { status: "error", code: t.reason.code, message: t.reason.label, accountfullname: t.user.name, displayaccountid: "•••• " + String(t.user.id).slice(-4),
    processor: t.processor };
}
