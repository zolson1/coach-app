// The guided runner for the sessions that come as steps (coach-v2 coach.modules): the on-shift modules (OCC-006
// M3–M11) and the daily mobility (MOB-001). Each step shows how to do it and its dose. The timer runs the timed
// pieces: a count-up for a hold with a range (STR-007's isometrics), a countdown otherwise, a switch between sides
// and the rest between sets; a reps set is ticked off. Zone 2 shows its heart-rate band (COND-001), the downshift
// a breathing pacer (REC-004), imagery the block's focus problems (SKL-010), and M10 the day's
// instructional clips with their buttons (SKL-012).
// Every dose is the plan's; the app adds none. A step skipped is just skipped: nothing is made up (LOAD-002).
import { S, A, esc, rules, render, flash, sendLog, store, L, T } from "./core.js";
import { stepClips } from "./skill.js";

const session = () => (S.guide && S.plan ? L.guideSession(S.plan, S.guide) : null);
const saveGuide = () => store.set("guide", S.guide);
const guided = () => store.get("guided", []);
const mine = (t = T.state()) => !!t && !!S.guide && t.guide === S.guide.key;

// Sessions finished from this phone, by "<date>:<session key>".
export const isGuided = (date, key) => guided().includes(`${date}:${key}`);

function setWord(st) {
  if (st.tool === "imagery") return "problem";
  return st.sets > 1 && st.prompts?.length === st.sets ? "round" : "set";
}

function pieceText(st, seg) {
  const bits = [];
  if (st.sets > 1) bits.push(`${setWord(st)} ${seg.set} of ${st.sets}`);
  if (seg.side) bits.push(L.sideName(seg.side));
  return bits.join(" · ");
}

function upNext(st, segIdx) {
  const next = L.segments(st)[segIdx + 1];
  return next ? `${st.name}${pieceText(st, next) ? ` · ${pieceText(st, next)}` : ""}` : null;
}

// Start the piece the run is on. A reps set waits for its Done; everything else goes on the timer.
function runPiece() {
  const g = S.guide, s = session();
  const st = s?.steps[g.idx];
  const seg = st && L.segments(st)[g.seg];
  if (!seg) return render();
  T.unlockAudio();
  if (seg.kind === "reps") return render();
  const base = { guide: g.key, onSkip: () => after(seg.kind !== "work") };
  const label = `${st.name}${pieceText(st, seg) ? ` · ${pieceText(st, seg)}` : ""}`;
  if (seg.kind === "rest") {
    T.start({ ...base, kind: "rest", label: "Rest", mode: "down", secs: seg.secs, next: upNext(st, g.seg), onDone: () => after(true) });
  } else if (seg.kind === "switch") {
    T.say(`Switch. ${L.sideName(seg.side)}`);
    T.start({ ...base, kind: "leadin", label: `Switch: ${L.sideName(seg.side)}`, mode: "down", secs: seg.secs, onDone: () => after(true) });
  } else if (seg.max) {
    T.start({ ...base, kind: "hold", label, mode: "up", secs: seg.secs, max: seg.max, autoStop: true,
      calls: (e) => L.holdCall(e, seg.secs, seg.max), onStop: (secs) => after(true, secs) });
  } else {
    if (seg.prompt) T.say(seg.prompt);
    const note = st.hr_bpm ? `Heart rate ${L.rng(st.hr_bpm)} bpm` : seg.prompt || null;
    T.start({ ...base, kind: "work", label, mode: "down", secs: seg.secs, note, pace: st.pace || null, onDone: () => after(true) });
  }
  render();
}

// A piece ended (ok) or was skipped. After a piece of work its rest or side switch starts on its own, and after a
// rest or a switch the next piece of work does; a new step waits for its Start, so there's time to read it.
function after(ok, held = null) {
  const g = S.guide, s = session();
  if (!g || !s) return;
  const prev = L.segments(s.steps[g.idx] || { sets: 0 })[g.seg];
  const res = L.guideNext(s.steps, g, { ok, held });
  saveGuide();
  if (res.finished) { T.done(); return render(); }
  const gap = (x) => x?.kind === "rest" || x?.kind === "switch";
  const chain = !res.stepDone && ((gap(prev) && res.seg.kind === "work") || (ok && L.isWork(prev) && gap(res.seg)));
  if (chain) runPiece(); else render();
}

// ------------------------------------------------------------------ the view
function promptsHtml(st, seg) {
  const p = st.prompts || [];
  if (!p.length) return "";
  if (p.length === 1) return `<p class="focus">${esc(p[0])}</p>`;
  const per = p.length === st.sets;
  return `<ol class="prompts">${p.map((x, k) => `<li class="${per && seg?.set === k + 1 ? "on" : ""}">${esc(x)}</li>`).join("")}</ol>`;
}

function toolHtml(st, steps, i) {
  if (st.hr_bpm) return `<p class="big-num">${esc(L.rng(st.hr_bpm))} bpm<span class="small muted"> heart rate the whole way</span></p>`;
  if (st.pace) {
    return `<div class="pacer" id="pacer"><i></i><span class="pacer-text">${esc(L.breathPhase(st.pace, 0).text)}</span></div>`;
  }
  if (st.tool === "film" && steps[i + 1]?.tool !== "film") return `<button class="btn sm" data-a="film-note">I have film: add a film note</button>`;
  return "";
}

function controls(st, seg) {
  if (!seg) return "";
  const where = pieceText(st, seg);
  const running = mine();
  if (seg.kind === "reps") {
    return `<div class="go"><span>${esc(where || "")}${seg.sides.length ? `${where ? " · " : ""}${esc(L.sidesText(seg.sides))}` : ""}</span>
      <button class="btn primary" data-a="guide-done">Done</button></div>`;
  }
  if (running) return `<p class="small muted">${esc(where || st.name)}: on the timer below</p>`;
  if (seg.kind === "rest" || seg.kind === "switch") {
    return `<div class="go"><span>${esc(seg.kind === "rest" ? "Rest" : `Switch: ${L.sideName(seg.side)}`)}</span>
      <button class="btn" data-a="guide-go">Start it</button><button class="btn primary" data-a="guide-done">Go now</button></div>`;
  }
  return `<div class="go"><span>${esc(where)}</span><button class="btn primary" data-a="guide-go">Start</button></div>`;
}

function stepCard(st, i, steps) {
  const g = S.guide;
  const cur = i === g.idx;
  const n = L.setsDone(st, g.done[st.key]);
  const done = n >= st.sets;
  const seg = cur ? L.segments(st)[g.seg] : null;
  const progress = st.sets > 1 && n ? `<span class="small ok-text">${n} of ${st.sets} done</span>` : "";
  return `<section class="card step ${cur ? "on" : ""} ${done ? "done" : ""}" id="step${i}">
    <div class="lift-head"><h2>${done ? "✓ " : ""}${esc(st.name)}</h2><span class="tm">${esc(L.stepDose(st))}</span></div>
    ${st.how ? `<p class="how">${esc(st.how)}</p>` : ""}
    ${st.notes.map((x) => `<p class="adj">${esc(x)}</p>`).join("")}
    ${(st.tool === "video" && stepClips(g.date)) || promptsHtml(st, seg)}${toolHtml(st, steps, i)}${progress}
    ${cur ? controls(st, seg) : ""}
    <div class="toolrow left">${cur ? `<button class="link" data-a="guide-skip">Skip this one</button>`
      : `<button class="link" data-a="guide-jump" data-i="${i}">${done ? "Do it again" : "Do this one now"}</button>`}
      <span class="rules">${st.rules.map(esc).join(" · ")}</span></div>
  </section>`;
}

export function viewGuide() {
  const s = session(), g = S.guide;
  if (!s) {
    return `<main class="wrap"><p class="banner warn">That session isn't in the plan any more, so it can't be saved.</p>
      <button class="btn big" data-a="guide-abandon">Close it</button></main>`;
  }
  const doneSteps = s.steps.filter((st) => L.setsDone(st, g.done[st.key]) >= st.sets).length;
  const sub = [s.where_name, s.minutes ? `${L.rng(s.minutes)} min` : null].filter(Boolean).join(" · ");
  return `<header class="top"><button class="icon" data-a="guide-leave" aria-label="Back">‹</button>
      <div class="ttl"><h1>${esc(s.name)}</h1><p>${esc(sub)}${rules(s.rules)}</p></div>
      <div class="rgt"><span class="elapsed">${doneSteps}/${s.steps.length}</span></div></header>
    <main class="wrap">
      ${s.caps.map((c) => `<p class="adj">Cap: ${esc(c)}</p>`).join("")}
      ${s.notes.map((n) => `<p class="small muted">${esc(n)}</p>`).join("")}
      ${s.steps.map((st, i) => stepCard(st, i, s.steps)).join("")}
      ${g.idx >= s.steps.length ? `<p class="banner ok">That's every step.</p>` : ""}
      <div class="finishbar"><button class="btn big primary" data-a="guide-finish">Finish and save</button>
      <button class="link" data-a="guide-abandon">Discard this session</button></div>
    </main>`;
}

function scrollToStep() {
  requestAnimationFrame(() => document.getElementById(`step${S.guide?.idx}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
}

// The pacer follows the timer: the circle fills on the breath in and the top-up and empties on the long breath out.
T.onChange((c, st) => {
  const el = document.getElementById("pacer");
  if (!el) return;
  const on = c?.pace && st && mine(c);
  const ph = on ? L.breathPhase(c.pace, st.elapsed) : null;
  el.classList.toggle("on", !!on);
  el.querySelector("i").style.transform = `scale(${ph ? ph.fill : 0})`;
  if (ph) el.querySelector(".pacer-text").textContent = ph.text;
});

Object.assign(A, {
  "guide-open"(d) {
    const day = L.dayOf(S.plan, d.d);
    const s = day?.record.sessions.find((x) => x.key === d.k && x.steps?.length);
    if (!s) return;
    const key = `${day.record.date}:${s.key}`;
    if (S.guide && S.guide.key !== key) {
      if (!confirm(`Discard the unfinished ${S.guide.title}? Finish it first to keep it.`)) return;
      if (mine()) T.stop(false);
    }
    if (!S.guide || S.guide.key !== key) S.guide = L.guideStart(day, s);
    saveGuide(); S.view = "guide"; render(); T.keepAwake(true); T.unlockAudio(); scrollToStep();
  },
  "guide-leave"() { S.view = null; render(); window.scrollTo(0, 0); },
  "guide-resume"() { if (S.guide) { S.view = "guide"; render(); T.keepAwake(true); scrollToStep(); } },
  "guide-go"() { runPiece(); },
  "guide-done"() { after(true); },
  "guide-skip"() {
    if (mine()) T.stop(false);
    L.guideJump(session().steps, S.guide, S.guide.idx + 1);
    saveGuide(); render(); scrollToStep();
  },
  "guide-jump"(d) {
    if (mine()) T.stop(false);
    L.guideJump(session().steps, S.guide, +d.i);
    saveGuide(); render(); scrollToStep();
  },
  "guide-finish"() {
    const s = session(), g = S.guide;
    const log = s ? L.guideLog(s, g) : null;
    const any = log?.steps.some((x) => x.sets_done > 0);
    if (!any && !confirm("Nothing done yet. Close it without saving?")) return;
    if (any) {
      sendLog(log);
      store.set("guided", [...guided().filter((k) => k !== g.key), g.key]);
    }
    if (mine()) T.stop(false);
    T.keepAwake(false);
    S.guide = null; saveGuide(); S.view = null; window.scrollTo(0, 0);
    flash(any ? "Saved. The coach reads it within a few minutes." : "Closed.");
  },
  "guide-abandon"() {
    if (S.guide && !confirm("Discard this session? Nothing from it is saved.")) return;
    if (mine()) T.stop(false);
    T.keepAwake(false);
    S.guide = null; saveGuide(); S.view = null; render();
  },
});
