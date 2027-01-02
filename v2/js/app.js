// The shell: five tabs over one plan file, the session runner (or the guided runner) on top, one bottom sheet.
import { S, A, esc, root, overlay, tabbar, store, T, L, today, flash, render, setRenderer, refreshPlan, flush,
  pollRequests, queue, sent, closeSheet, DEV } from "./core.js";
import { viewToday, viewWeek } from "./today.js";
import { viewFood } from "./food.js";
import { viewCheckin } from "./checkin.js";
import { viewSkill } from "./skill.js";
import { viewSession, renderTimer } from "./train.js";
import { viewGuide } from "./guide.js";
import { skinBody, hasSkincare } from "./skin.js";

const TABS = [["today", "Today", "☀"], ["week", "Week", "📅"], ["food", "Food", "🍲"], ["checkin", "Check in", "✍"], ["skill", "Skill", "🥋"]];
const TAB_VIEW = { today: viewToday, week: viewWeek, food: viewFood, checkin: viewCheckin, skill: viewSkill };

function header(title, sub) {
  const n = queue().length;
  return `<header class="top"><button class="icon" data-a="reload" aria-label="Refresh">${S.loading ? "…" : "↻"}</button>
    <div class="ttl"><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>
    <div class="rgt">${n ? `<span class="syncdot" title="${n} waiting to send"></span>` : ""}${hasSkincare() && S.view !== "skin" ? `<button class="icon" data-a="skin" aria-label="Skincare and showers">🧴</button>` : ""}<button class="icon" data-a="settings" aria-label="Settings">⚙</button></div></header>`;
}

function banners() {
  const out = [];
  const p = S.plan;
  if (S.flash) out.push(`<div class="flash ${esc(S.flash.kind)}">${esc(S.flash.text)}</div>`);
  if (!p) out.push(`<div class="banner warn">${esc(S.loading ? "Loading your plan…" : S.planError || "No plan loaded yet.")} <button class="btn sm" data-a="reload">Retry</button></div>`);
  else {
    if (S.planError) out.push(`<div class="banner warn">Showing the copy on this phone: ${esc(S.planError)} <button class="btn sm" data-a="reload">Retry</button></div>`);
    const f = L.freshness(p, today());
    if (f.stale) out.push(`<div class="banner">${esc(f.text)}</div>`);
    if (p.problems?.length) {
      out.push(`<details class="banner warn"><summary>${p.problems.length === 1 ? "1 thing" : `${p.problems.length} things`} the coach couldn't read or use this time</summary>
        <ul class="plain small">${p.problems.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>`);
    }
  }
  if (S.syncMsg) out.push(`<div class="banner warn">${esc(S.syncMsg)} <button class="btn sm" data-a="flush">Retry</button></div>`);
  return out.join("");
}

function viewSetup() {
  return `${header("Coach", "Set up")}<main class="wrap"><section class="card">
    <h2>Connect the coach</h2>
    <p>This app reads your plan from <b>${esc(S.settings.repo)}</b> (branch <b>${esc(S.settings.branch)}</b>) and sends your check-ins and sessions back there.</p>
    <p class="small muted">Make a fine-grained GitHub token with access to that repository only and the permission "Contents: Read and write". It stays on this phone.</p>
    ${settingsForm()}
  </section></main>`;
}

function settingsForm() {
  const s = S.settings;
  const toggle = (k, label) => `<label class="chip wide"><input type="checkbox" name="${k}" ${s[k] !== false ? "checked" : ""}> ${esc(label)}</label>`;
  return `<form id="settings-form" class="choices">
    <label class="fld">GitHub token<input type="password" name="token" autocomplete="off" value="${esc(s.token)}"></label>
    <label class="fld">Repository<input name="repo" value="${esc(s.repo)}"></label>
    <label class="fld">Branch<input name="branch" value="${esc(s.branch)}"></label>
    ${toggle("sound", "Beeps")}${toggle("vibrate", "Vibration")}${toggle("voice", "Count holds out loud")}
    ${toggle("background", "Ring when a rest ends with the app in the background")}
    <button type="button" class="btn primary" data-a="save-settings">Save</button>
  </form>`;
}

function viewSettings() {
  const pending = queue().length, waiting = sent().length;
  return `${header("Settings", "Coach v2")}<main class="wrap">
    <section class="card">${settingsForm()}</section>
    <section class="card"><h2>On this phone</h2>
      <p class="small">${pending} waiting to send · ${waiting} check-in${waiting === 1 ? "" : "s"} sent, not yet read by the coach</p>
      <p class="small muted">Plan ${S.plan ? `for ${esc(L.fmtDate(S.plan.date))}, made ${esc(new Date(S.plan.generated).toLocaleString("en-US"))}` : "not loaded"}</p>
      <div class="toolrow"><button class="btn sm" data-a="flush">Send now</button><button class="btn sm" data-a="reload">Refresh the plan</button></div>
    </section>
    <button class="btn big" data-a="back">Done</button></main>`;
}

function shell() {
  if (S.view === "session" && S.active && S.plan) return viewSession();
  if (S.view === "guide" && S.guide && S.plan) return viewGuide();
  if (S.view === "settings") return viewSettings();
  if (!S.settings.token) return viewSetup();
  if (S.view === "skin") return `${header("Skincare", "When to shower, what to use")}<main class="wrap">${skinBody()}<button class="btn big" data-a="back">Done</button></main>`;
  const [, title] = TABS.find(([k]) => k === S.tab) || TABS[0];
  const body = S.plan ? (TAB_VIEW[S.tab] || viewToday)() : "";
  return `${header(title, L.fmtDate(today()))}<main class="wrap">${banners()}${body}</main>`;
}

function tabs() {
  const show = !S.view && S.settings.token;
  document.body.classList.toggle("tabs", !!show);
  return show ? TABS.map(([k, label, icon]) => `<button class="tab ${S.tab === k ? "on" : ""}" data-a="tab" data-t="${k}"><span>${icon}</span>${label}</button>`).join("") : "";
}

// A render that wasn't caused by a tap (a sync finishing, the plan refreshing) waits while a field is being typed in.
let userAction = false, deferred = false;
const typing = (el) => { const a = document.activeElement; return !!a && el.contains(a) && ["INPUT", "TEXTAREA", "SELECT"].includes(a.tagName); };

// The sheet is drawn once per openSheet(): a render for any other reason (coming back to the app, a send finishing,
// the plan refreshing) leaves it alone, so a half-filled check-in keeps what you've picked and typed.
let drawnSheet = null;

function paint() {
  if (!userAction && typing(root)) { deferred = true; return; }
  deferred = false;
  root.innerHTML = shell();
  tabbar.innerHTML = tabs();
  if (S.sheet !== drawnSheet) {
    drawnSheet = S.sheet;
    overlay.innerHTML = S.sheet ? S.sheet.html : "";
  }
  overlay.classList.toggle("show", !!S.sheet);
  renderTimer();
}
setRenderer(paint);
document.addEventListener("focusout", () => setTimeout(() => { if (deferred) paint(); }, 50));

function onClick(e) {
  const el = e.target.closest("[data-a]");
  if (!el) return;
  const fn = A[el.dataset.a];
  if (!fn) return;
  if (el.tagName !== "INPUT") e.preventDefault();
  userAction = true;
  try { fn(el.dataset, el); } finally { userAction = false; }
}
for (const target of [root, overlay, tabbar, document.getElementById("timerbar")]) target.addEventListener("click", onClick);
// Typed values the state keeps, not just the page: <input data-in="name"> calls A["in:name"](value, el) as you type.
for (const target of [root, overlay]) {
  target.addEventListener("input", (e) => {
    const fn = e.target.dataset?.in && A[`in:${e.target.dataset.in}`];
    if (fn) fn(e.target.value, e.target);
  });
}
overlay.addEventListener("click", (e) => { if (e.target === overlay) closeSheet(); });

Object.assign(A, {
  tab(d) { S.tab = d.t; S.view = null; S.flash = null; store.set("tab", d.t); render(); window.scrollTo(0, 0); },
  reload() { S.flash = null; refreshPlan(); flush(); },
  flush() { flush(); },
  settings() { S.view = "settings"; render(); },
  back() { S.view = null; render(); },
  "save-settings"() {
    const f = new FormData(document.getElementById("settings-form"));
    const s = { ...S.settings, token: String(f.get("token") || "").trim(), repo: String(f.get("repo") || "").trim(),
      branch: String(f.get("branch") || "").trim() };
    for (const k of ["sound", "vibrate", "voice", "background"]) s[k] = f.get(k) === "on";
    S.settings = DEV ? { ...s, token: "dev" } : s;
    store.saveSettings(s);
    T.setPrefs({ sound: s.sound, vibrate: s.vibrate, voice: s.voice, background: s.background });
    S.view = null;
    flash("Saved.");
    refreshPlan();
    flush();
  },
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && S.settings.token) { flush(); pollRequests(); }
});

if ("serviceWorker" in navigator && !DEV) navigator.serviceWorker.register("sw.js").catch(() => {});
paint();
refreshPlan();
flush();
