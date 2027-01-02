// Shared state and plumbing: the plan, the send queue, the action registry and the one bottom sheet.
import * as L from "./logic.js";
import * as store from "./store.js";
import * as ghApi from "./gh.js";
import * as T from "./timer.js";

export { L, store, T };
export const gh = { ...ghApi };
export const root = document.getElementById("app");
export const bar = document.getElementById("timerbar");
export const overlay = document.getElementById("overlay");
export const tabbar = document.getElementById("tabbar");

// Local testing only: http://localhost…/v2/?dev=tests/fixtures/plan.json reads a plan file and keeps everything
// the app would commit in localStorage instead of calling GitHub. A free-text request gets a pretend answer.
export const DEV = ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).get("dev");
if (DEV) {
  gh.fetchPlan = async () => (await fetch(DEV, { cache: "no-store" })).json();
  gh.putJSON = async (s, path, obj) => {
    store.set("dev:" + path, obj);
    console.log("DEV put", path, obj);
    if (path.startsWith("app-requests/")) {
      store.set(`dev:out/app/responses/${obj.id}.json`, {
        id: obj.id, kind: "propose", status: "proposed", text: obj.text,
        understood: "Dev answer: 9 calls, no CPR, strain 6; slept 6.5 h.", not_understood: null, problems: [],
        proposals: [
          { op: { op: "shift_checkin", shift_date: L.addDays(obj.date, -1), calls: 9, cpr_min: 0, strain: 6 },
            missing: ["heavy_lifts", "fire_min_on_air"], complete: false, rules: ["LOAD-004"] },
          { op: { op: "morning_checkin", date: obj.date, slept_h: 6.5 }, missing: [], complete: true,
            rules: ["RDY-003", "RDY-007", "RDY-008"] },
        ],
      });
    }
    return true;
  };
  gh.getJSON = async (s, path) => store.get("dev:" + path);
}

export const S = {
  settings: DEV ? { ...store.settings(), token: "dev" } : store.settings(),
  plan: store.get("plan"),
  planError: null,
  loading: false,
  tab: store.get("tab") || "today",
  view: null,              // an overlay view on top of the tabs: session | guide | settings | skin
  active: store.get("active"),
  guide: store.get("guide"),  // a guided session with steps, unfinished (guide.js)
  sheet: null,             // the bottom sheet: { html } or null
  flash: null,
  syncMsg: null,
  healthOpen: false,       // the Check in tab's list of health checks
  foodOpen: new Set(),     // the Food tab's open sections
  skinOpen: new Map(),     // the skincare page's sections you've opened or closed
  skinDate: null,          // the day the skincare page shows, or today
  weekDate: null,          // the day the Week tab has open
  freeText: store.get("freeText") || "",   // "Tell the coach", kept while you're away from the tab or the app
};
// An unfinished session opens again with the app on its own day; one from an earlier day waits on Today.
if (S.active && !L.staleSession(S.active, L.localISO())) S.view = "session";
else if (S.guide && !L.staleSession(S.guide, L.localISO())) S.view = "guide";
T.setPrefs({ sound: S.settings.sound, vibrate: S.settings.vibrate, background: S.settings.background !== false,
  voice: S.settings.voice !== false });

// ------------------------------------------------------------------ helpers
export const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const today = () => L.localISO();
export const save = () => store.set("active", S.active);
export const A = {};                    // actions by name: <button data-a="name" data-x="…"> calls A.name(dataset, el)

let renderer = () => {};
export function setRenderer(fn) { renderer = fn; }
export function render() { renderer(); }

export function flash(text, kind = "") { S.flash = { text, kind }; render(); }

export function openSheet(html) { S.sheet = { html }; render(); }
export function closeSheet() { S.sheet = null; render(); }

export function rules(ids) {
  return ids?.length ? ` <span class="rules">${ids.map(esc).join(" · ")}</span>` : "";
}

// ------------------------------------------------------------------ the plan
export async function refreshPlan() {
  if (!S.settings.token) return;
  S.loading = true;
  render();
  try {
    const plan = await gh.fetchPlan(S.settings);
    const problem = L.planProblem(plan);
    if (problem) S.planError = problem;
    else {
      S.plan = plan;
      S.planError = null;
      store.set("plan", plan);
      store.set("duty", L.dutyDates(plan, store.get("duty", [])));
      store.set("sent", L.pendingBatches(sent(), plan));   // the coach has read these: no longer pending
    }
  } catch (e) {
    S.planError = e.message || String(e);
  }
  S.loading = false;
  render();
  pollRequests();
}

// ------------------------------------------------------------------ sending
// Everything the app commits goes through one queue, so nothing is lost with no signal: it's sent when the
// phone is back online (on open, on refresh, and right after it's queued).
export const queue = () => store.get("queue", []);
export const sent = () => store.get("sent", []);          // check-in batches sent, not yet read by the coach
export const requests = () => store.get("requests", []); // free text sent, with the coach's answer once it comes

let flushing = false;
export async function flush() {
  if (flushing) return;
  if (!S.settings.token) { S.syncMsg = "Add your GitHub token in Settings to send."; render(); return; }
  flushing = true;
  let pushed = 0;
  try {
    for (const item of queue()) {
      await gh.putJSON(S.settings, item.path, item.body, `app: ${item.kind} ${item.id}`);
      store.set("queue", queue().filter((q) => q.id !== item.id));
      pushed++;
    }
    S.syncMsg = null;
  } catch (e) {
    S.syncMsg = `Not sent yet, waiting for a connection (${e.message || e}).`;
  } finally {
    flushing = false;
    if (pushed) followUp();
    render();
  }
}

// What the app sends starts the coach's run on GitHub (app-data's app-push workflow), which rewrites the plan a few
// minutes later. While the app is open, it looks for that plan a few times, and stops once nothing is waiting.
const FOLLOW_UP_S = [90, 180, 360]; // not-a-rule: when to look for the coach's answer after a send
let followUps = [];
function followUp() {
  followUps.forEach(clearTimeout);
  followUps = FOLLOW_UP_S.map((s) => setTimeout(() => {
    const waiting = sent().length || requests().some((r) => !r.response);
    if (document.visibilityState === "visible" && waiting) refreshPlan();
  }, s * 1000));
}

function enqueue(item) {
  store.set("queue", [...queue(), item]);
  flush();
}

// Check-ins and confirmed proposals: one op batch (app-logs/ops/<id>.json), as coach.ingest.checkin reads them.
export function sendOps(ops) {
  const batch = L.opBatch(ops);
  store.set("sent", [...sent(), batch]);
  enqueue({ kind: "ops", id: batch.id, path: `app-logs/ops/${batch.id}.json`, body: batch });
  return batch;
}

export function sendLog(log) {
  enqueue({ kind: "log", id: log.id, path: `app-logs/${log.id}.json`, body: log });
}

// Sessions finished on this phone, by run key, so Today can mark them done before the coach has read the log.
export const finished = () => store.get("finished", []);
export function markFinished(key) {
  store.set("finished", [...finished().filter((k) => k !== key), key].slice(-60)); // not-a-rule: how many to remember
}

// Free text for the coach (coach.proposals): app-requests/<id>.json, answered in out/app/responses/<id>.json.
export function ask(text) {
  const { id, at } = L.opBatch([]);
  const req = { id, at, kind: "propose", date: today(), text };
  store.set("requests", [...requests(), { ...req, response: null }]);
  enqueue({ kind: "request", id, path: `app-requests/${id}.json`, body: req });
  return req;
}

export async function pollRequests() {
  const waiting = requests().filter((r) => !r.response);
  if (!waiting.length || !S.settings.token) return;
  let changed = false;
  for (const r of waiting) {
    try {
      const response = await gh.getJSON(S.settings, `out/app/responses/${r.id}.json`);
      if (response) {
        store.set("requests", requests().map((x) => (x.id === r.id ? { ...x, response } : x)));
        changed = true;
      }
    } catch { /* offline: try again on the next refresh */ }
  }
  if (changed) render();
}

export function dropRequest(id) {
  store.set("requests", requests().filter((r) => r.id !== id));
}
