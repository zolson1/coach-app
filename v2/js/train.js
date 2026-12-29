// The session runner: runs one lifting session from the plan (a run: its blocks with loads, warm-ups and rests)
// and applies STR-010 after each work set with the rules in plan.runner. It writes the session log coach-v2
// reads (schema v 1, v2's exercise keys). Missed sets are just missed: nothing is made up later (LOAD-002).
import { S, A, esc, rules, save, render, flash, openSheet, closeSheet, sendLog, markFinished, L, T, bar } from "./core.js";

// The plan's run, or the session's own copy once the plan has moved past its day.
const run = () => (S.active ? L.runByKey(S.plan, S.active.key) || S.active.run || null : null);
const runner = () => S.plan.runner;

function prescription(b) {
  let t = L.rng(b.sets) + " sets";
  if (b.reps) t += ` × ${L.rng(b.reps)}`;
  else if (b.seconds) t += ` × ${L.rng(b.seconds, " s")}`;
  else if (b.metres) t += ` × ${b.metres} m`;
  if (b.to_max) t += " to max";
  if (b.per_side) t += " a side";
  if (b.pct_tm) t += ` · ${L.rng(b.pct_tm)}% of TM ${b.tm_lb ?? ""}`;
  if (b.rpe != null) t += ` · RPE ${b.rpe}`;
  if (b.rpe_cap != null) t += ` · cap RPE ${b.rpe_cap}`;
  if (b.rir != null) t += ` · ${b.rir} in reserve`;
  if (b.must_do_sets != null) t += ` · ${b.must_do_sets} must-do`;
  if (b.cluster_reps_max != null) t += ` · clusters of ${b.cluster_reps_max} or fewer`;
  return t;
}

function warmRow(b, w, done, i, j) {
  const load = w.bar ? (b.load_mode === "added" ? "bodyweight" : `empty bar (${b.bar?.lb ?? 0} lb)`) : `${w.load_lb} lb`;
  const plates = w.bar ? "" : L.platesText(w.load_lb, b, runner());
  return `<button class="row wu ${done ? "done" : ""}" data-a="warm" data-i="${i}" data-j="${j}">
    <span class="k">W${j + 1}</span><span class="load">${esc(load)}</span><span class="reps">× ${w.reps}</span>
    <span class="plates">${esc(plates)}</span><span class="chk">${done ? "✓" : ""}</span></button>`;
}

function liftRows(b, s, i) {
  const work = L.workSets(s);
  const rows = work.map((x, k) => `<div class="row done"><span class="k">${k + 1}</span>
    <span class="load">${esc(L.loadText(x.load, b))}</span><span class="reps">× ${x.reps}${x.rpe != null ? ` @ ${x.rpe}` : ""}${x.slowed ? " · slowed" : ""}</span>
    <span class="plates"></span><span class="chk">✓</span></div>`);
  if (!L.blockDone(b, s)) {
    const n = work.length + 1;
    const reps = b.reps ? L.rng(b.reps) : "";
    rows.push(`<button class="row current" data-a="log" data-i="${i}"><span class="k">${n}</span>
      <span class="load">${esc(L.loadText(s.load, b))}</span><span class="reps">× ${esc(reps)}${b.per_side ? " a side" : ""}${b.must_do_sets && n <= b.must_do_sets ? " · must-do" : ""}</span>
      <span class="plates">${esc(s.load == null ? (b.load_mode === "added" ? "" : "pick the load when you log it") : L.platesText(s.load, b, runner()))}</span><span class="chk">Log</span></button>`);
    for (let k = n + 1; k <= b.sets[1]; k++) {
      rows.push(`<div class="row ${k > b.sets[0] ? "skipped-opt" : ""}"><span class="k">${k}</span>
        <span class="load muted">${esc(L.loadText(s.load, b))}</span><span class="reps muted">× ${esc(reps)}${k > b.sets[0] ? " · if it's moving well" : ""}</span><span class="plates"></span></div>`);
    }
  }
  return rows.join("");
}

function simpleRows(b, s, i) {
  const work = L.workSets(s);
  const rows = work.map((x, k) => `<div class="row done"><span class="k">${k + 1}</span>
    <span class="load">${b.type === "hold" ? `${Math.round(x.seconds)} s` : `× ${x.reps ?? ""}`}</span><span class="reps"></span><span class="plates"></span><span class="chk">✓</span></div>`);
  if (!L.blockDone(b, s)) {
    const target = b.type === "hold" ? L.rng(b.seconds, " s") : b.reps ? `× ${L.rng(b.reps)}` : b.metres ? `${b.metres} m` : "";
    rows.push(`<button class="row current" data-a="${b.type === "hold" ? "hold" : "tick"}" data-i="${i}"><span class="k">${work.length + 1}</span>
      <span class="load">${esc(target)}</span><span class="reps">${b.per_side ? (b.type === "hold" ? (s.half == null ? "first side" : "second side") : "a side") : ""}</span><span class="plates"></span>
      <span class="chk">${b.type === "hold" ? "Start" : "Done"}</span></button>`);
  }
  return rows.join("");
}

function blockCard(b, s, i) {
  const done = L.blockDone(b, s);
  const must = b.must_do_sets != null && L.workSets(s).length >= b.must_do_sets;
  return `<section class="card ${i === S.active.idx ? "on" : ""} ${done ? "done" : ""}" id="b${i}">
    <div class="lift-head"><h2>${esc(b.label)}</h2><span class="tm">${esc(prescription(b))}</span></div>
    ${b.how && !done ? `<p class="how">${esc(b.how)}</p>` : ""}
    ${b.notes.map((n) => `<p class="small muted">${esc(n)}</p>`).join("")}
    ${s.note ? `<p class="adj ${s.ended ? "stop" : ""}">${esc(s.note)}</p>` : ""}
    <div class="rows">
      ${b.type === "lift" ? b.warmups.map((w, j) => warmRow(b, w, s.warm[j], i, j)).join("") : ""}
      ${b.type === "lift" ? liftRows(b, s, i) : simpleRows(b, s, i)}
    </div>
    ${!done ? `<button class="link" data-a="end-lift" data-i="${i}">${must || b.must_do_sets == null ? "Done with this one" : "End it here"}</button>` : ""}
    ${L.canUndo(b, s) ? `<button class="link" data-a="undo-set" data-i="${i}">Undo the last one</button>` : ""}
    <p class="rules small">${b.rules.map(esc).join(" · ")}</p>
  </section>`;
}

function elapsedText() {
  return S.active ? L.fmtClock((Date.now() - new Date(S.active.started)) / 1000) : "";
}

export function viewSession() {
  const r = run();
  if (!r) {   // started before the app kept its own copy: nothing to build the log from
    return `<main class="wrap"><p class="banner warn">That session isn't in the plan any more, so it can't be saved.</p>
      <button class="btn big" data-a="abandon">Close it</button></main>`;
  }
  return `<header class="top"><button class="icon" data-a="leave" aria-label="Back">‹</button>
      <div class="ttl"><h1>${esc(r.title)}</h1><p>${esc(r.where_name)} · cap RPE ${r.rpe_cap}${rules(r.rules)}</p></div>
      <div class="rgt"><span class="elapsed" id="elapsed">${elapsedText()}</span></div></header>
    <main class="wrap">
      ${r.notes.map((n) => `<p class="small muted">${esc(n)}</p>`).join("")}
      ${r.blocks.map((b, i) => blockCard(b, S.active.blocks[i], i)).join("")}
      <div class="finishbar"><button class="btn big primary" data-a="finish-session">Finish and save</button>
      <button class="link" data-a="abandon">Discard this session</button></div>
    </main>`;
}

// ------------------------------------------------------------------ the set sheet
let draft = null;   // { i, reps, rpe, slowed, load }

function setSheet() {
  const r = run(), b = r.blocks[draft.i];
  const step = runner().load_round_lb;
  const cap = L.capFor(b, r);
  return `<div class="sheet"><h3>${esc(b.label)}, set ${L.workSets(S.active.blocks[draft.i]).length + 1}</h3>
    <div class="steppers">
      <div class="stepper"><span class="lbl">Load (lb${{ added: " added", each_hand: " each hand" }[b.load_mode] || ""})</span><button class="btn" data-a="d-load" data-d="-${step}">−</button>
        <input class="num stepnum" type="number" inputmode="decimal" min="0" step="any" data-in="set-load" value="${esc(draft.load ?? "")}" aria-label="Load in pounds">
        <button class="btn" data-a="d-load" data-d="${step}">+</button></div>
      <div class="stepper"><span class="lbl">Reps${b.per_side ? " a side" : ""}</span><button class="btn" data-a="d-reps" data-d="-1">−</button>
        <b>${draft.reps}</b><button class="btn" data-a="d-reps" data-d="1">+</button></div>
    </div>
    <h4>How hard? (RPE${cap != null ? `, today's cap ${cap}` : ""})</h4>
    <div class="rpes">${runner().rpe_scale.map((v) => `<button class="rpe ${draft.rpe === v ? "on" : ""} ${cap != null && v > cap ? "hot" : ""}" data-a="d-rpe" data-v="${v}">${v}</button>`).join("")}</div>
    <label class="chip wide"><input type="checkbox" data-a="d-slow" ${draft.slowed ? "checked" : ""}> A rep slowed down</label>
    <div class="sheet-foot"><button class="btn ghost" data-a="close">Cancel</button>
      <button class="btn primary" data-a="save-set" ${draft.rpe == null ? "disabled" : ""}>Save set</button></div></div>`;
}

function showSet() { openSheet(setSheet()); }

function nextText(i) {
  const r = run();
  for (let k = i; k < r.blocks.length; k++) {
    const b = r.blocks[k], s = S.active.blocks[k];
    if (!L.blockDone(b, s)) return `${b.label}${s.load != null ? ` · ${L.loadText(s.load, b)}` : ""}`;
  }
  return "Finish and save";
}

Object.assign(A, {
  open(d) {
    const r = L.runByKey(S.plan, d.k);
    if (!r) return;
    if (S.active && S.active.key !== r.key && !confirm(`Discard the unfinished ${S.active.title}? Finish it first to keep it.`)) return;
    if (!S.active || S.active.key !== r.key) S.active = L.startSession(r);
    save(); S.view = "session"; render(); T.keepAwake(true); T.unlockAudio();
  },
  leave() { S.view = null; render(); window.scrollTo(0, 0); },
  resume() { if (S.active) { S.view = "session"; render(); T.keepAwake(true); } },
  warm(d) {
    const s = S.active.blocks[+d.i];
    s.warm[+d.j] = !s.warm[+d.j];
    S.active.idx = +d.i; save(); render();
  },
  log(d) {
    const i = +d.i, b = run().blocks[i], s = S.active.blocks[i];
    const start = s.load ?? (b.load_mode === "added" ? 0 : b.bar?.lb ?? 0);   // no load in the plan: start from the bar
    draft = { i, load: start, reps: b.reps ? b.reps[1] : 0, rpe: null, slowed: false };
    T.unlockAudio(); showSet();
  },
  "d-load"(d) { draft.load = Math.max(0, (draft.load ?? 0) + Number(d.d)); showSet(); },
  "d-reps"(d) { draft.reps = Math.max(0, draft.reps + Number(d.d)); showSet(); },
  "d-rpe"(d) { draft.rpe = Number(d.v); showSet(); },
  "d-slow"(d, el) { draft.slowed = el.checked; },
  "in:set-load"(v) { const n = Number(v); if (draft && v !== "" && Number.isFinite(n) && n >= 0) draft.load = n; },
  "save-set"() {
    const r = run(), i = draft.i, b = r.blocks[i];
    const res = L.logWork(r, S.active, i, { load: draft.load, reps: draft.reps, rpe: draft.rpe, slowed: draft.slowed }, runner());
    S.active.idx = i; save(); closeSheet();
    const s = S.active.blocks[i];
    if (L.blockDone(b, s)) return;
    const next = nextText(i);
    if (res?.restS != null) T.start({ kind: "rest", label: "Rest", mode: "down", secs: res.restS, next });
    else T.start({ kind: "rest", label: "Rest (go when ready)", mode: "up", secs: 0, next });
  },
  tick(d) {
    const i = +d.i, b = run().blocks[i];
    L.logWork(run(), S.active, i, { reps: b.reps ? b.reps[1] : null }, runner());
    S.active.idx = i; save(); render();
  },
  hold(d) {
    const i = +d.i, b = run().blocks[i];
    const [target, max] = b.seconds || [0, 0];
    T.unlockAudio();
    const side = b.per_side ? (S.active.blocks[i].half == null ? ", first side" : ", second side") : "";
    T.start({ kind: "hold", label: `${b.label}${side}`, mode: "up", secs: target, max: max > target ? max : null, autoStop: true,
      calls: (e) => L.holdCall(e, target, max > target ? max : null),
      onStop: (secs) => { L.logHold(run(), S.active, i, Math.round(secs), runner()); save(); render(); } });
  },
  "undo-set"(d) {
    L.undoSet(run(), S.active, +d.i);
    S.active.idx = +d.i; save(); render();
  },
  "end-lift"(d) {
    const s = S.active.blocks[+d.i];
    s.ended = true; save(); render();
  },
  "finish-session"() {
    const r = run();
    const log = L.buildLog(r, S.active);
    if (!log.lifts.length && !log.holds.length && !log.sets_items.length && !confirm("Nothing logged. Close it without saving?")) return;
    if (log.lifts.length || log.holds.length || log.sets_items.length) { sendLog(log); markFinished(S.active.key); }
    T.stop(false); T.keepAwake(false);
    S.active = null; save(); S.view = null; window.scrollTo(0, 0);
    flash(log.lifts.length || log.holds.length || log.sets_items.length ? "Saved. The coach reads it within a few minutes." : "Closed.");
  },
  abandon() {
    if (S.active && !confirm("Discard this session? Nothing from it is saved.")) return;
    T.stop(false); T.keepAwake(false);
    S.active = null; save(); S.view = null; render(); window.scrollTo(0, 0);
  },
  "t-stop"() { T.stop(true); },
  "t-skip"() { T.skip(); },
  "t-restart"() { T.restart(); },
  "t-cancel"() { T.stop(false); render(); },   // nothing logged; the set (or the guided piece) waits for its Start
  "t-adj"(d) { T.adjust(Number(d.d)); },
});

// ------------------------------------------------------------------ the timer bar
// The bar's buttons are built once per timer; only the clock changes per tick (rebuilding would eat taps).
let barFor = null;
export function renderTimer(st) {
  const s = st || T.state();
  if (!s) {
    barFor = null;
    bar.className = "timerbar"; bar.innerHTML = ""; document.body.classList.remove("holding");
    return;
  }
  document.body.classList.toggle("holding", s.kind === "hold");
  const id = `${s.startAt}:${s.secs}`;
  if (barFor !== id) {
    barFor = id;
    const again = (cls) => `<button class="btn ${cls}" data-a="t-restart">Start over</button>`;
    const cancel = (cls) => `<button class="btn ${cls}" data-a="t-cancel">Cancel</button>`;
    const btns = s.kind === "hold" ? `<button class="btn primary big" data-a="t-stop">Done</button>${again("")}${cancel("")}`
      : s.mode === "up" ? `${again("sm")}<button class="btn sm" data-a="t-skip">Close</button>`
        : `<button class="btn sm" data-a="t-adj" data-d="-30">−30</button><button class="btn sm" data-a="t-adj" data-d="30">+30</button>
           ${again("sm")}<button class="btn sm" data-a="t-skip">Skip</button>${s.kind === "work" ? cancel("sm wide") : ""}`;
    const nxt = s.note ? esc(s.note) : s.next ? `Next: ${esc(s.next)}`
      : s.kind === "hold" ? `Target ${s.secs} s${s.max ? `; it stops at ${s.max}` : ""}` : "";
    bar.innerHTML = `<div class="t-main"><span class="t-label">${esc(s.label)}</span><span class="t-clock"></span>
      <div class="t-prog"><i></i></div>${nxt ? `<span class="t-next">${nxt}</span>` : ""}</div><div class="t-btns">${btns}</div>`;
  }
  const frac = s.mode === "down" ? 1 - Math.max(0, s.remaining ?? s.secs) / (s.secs || 1)
    : Math.min(1, s.elapsed / (s.max || s.secs || 1));
  bar.querySelector(".t-prog i").style.width = `${Math.round(frac * 1000) / 10}%`;
  const zone = s.mode === "up" && s.secs && s.elapsed >= s.secs ? "target" : "";
  bar.className = `timerbar show ${s.mode === "up" ? "hold" : s.kind} ${zone}`;
  bar.querySelector(".t-clock").textContent = L.fmtClock(s.mode === "down" ? Math.max(0, s.remaining ?? s.secs) : s.elapsed);
}

T.onChange((c, st) => renderTimer(st));
setInterval(() => {
  const el = document.getElementById("elapsed");
  if (el && S.active) el.textContent = elapsedText();
}, 1000);
