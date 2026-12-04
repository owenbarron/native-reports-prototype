// Admin shell with two native pages: Home (dashboard) and Reports (catalog + reports). Everything else is out of scope.
import { renderShell, message } from "./kit/shell.js";
import { unmount } from "./ui.js";
import { renderDashboard } from "./dashboard.js";
import { renderReports } from "./reports.js";

const params = new URLSearchParams(location.search);
let view = params.get("view") === "home" ? "home" : params.get("report") || params.get("view") === "reports" ? "reports" : "home";

const page = renderShell({
  active: view,
  avatar: "SK",
  dataNote: "Simulated data for fictional clients. Clock fixed at Mon Nov 30, 4:10 PM.",
  onScope: () => draw(),
  onNav: (key) => {
    if (key === "home" || key === "reports") {
      view = key; const u = new URL(location.href); u.search = `?view=${key}`; history.replaceState(null, "", u); draw();
    } else message("Not part of this prototype");
  },
});

// Phone: hamburger opens the sidebar as a drawer
const bar = document.querySelector(".proto-bar");
bar.insertAdjacentHTML("afterbegin", '<button class="nav-toggle" aria-label="Menu">☰</button>');
bar.querySelector(".nav-toggle").addEventListener("click", () => document.body.classList.toggle("nav-open"));
document.addEventListener("click", (e) => { if (document.body.classList.contains("nav-open") && !e.target.closest(".sidebar, .nav-toggle")) document.body.classList.remove("nav-open"); });
document.querySelectorAll(".sidebar [data-nav]").forEach((el) => el.addEventListener("click", () => document.body.classList.remove("nav-open")));

function draw() {
  unmount();
  if (view === "home") renderDashboard(page, { onOpenOrders: () => message("Opens Orders filtered to this event") });
  else renderReports(page, new URLSearchParams(location.search).get("report"));
}
