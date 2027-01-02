// Today and the week: the decision record laid out. Every number shown is a field of the record in the plan
// file; nothing here decides or computes a coaching number.
import { S, A, esc, rules, today, L, render, requests, sent, finished, sendOps } from "./core.js";
import { skillCard, logButton, watchCard } from "./skill.js";
import { isGuided } from "./guide.js";
import { healthButtons } from "./health.js";
import { mealItem, prepLine, foodLink } from "./food.js";

const STATE_CLASS = { green: "ok", amber: "warn", red: "bad" };

export function stateChip(state) {
  return `<span class="state ${STATE_CLASS[state] || ""}">${esc(String(state).toUpperCase())}</span>`;
}

function dose(i) {
  let t = L.rng(i.sets);
  if (i.reps) t += ` × ${L.rng(i.reps)}`;
  else if (i.seconds) t += ` × ${L.rng(i.seconds, " s")}`;
  else if (i.metres) t += ` × ${i.metres} m`;
  if (i.to_max) t += i.reps || i.seconds || i.metres ? " to max" : " × max";
  if (i.per_side) t += " a side";
  if (i.load_lb) t += ` @ ${L.rng(i.load_lb)} lb${i.each_hand ? " each hand" : ""}`;
  if (i.pct_tm) t += ` (${L.rng(i.pct_tm)}% TM)`;
  const bits = [];
  if (i.rpe != null) bits.push(`RPE ${i.rpe}`);
  if (i.rpe_cap != null) bits.push(`cap RPE ${i.rpe_cap}`);
  if (i.rir != null) bits.push(`${i.rir} in reserve`);
  if (i.must_do_sets != null) bits.push(`${i.must_do_sets} sets must-do`);
  if (i.cluster_reps_max != null) bits.push(`clusters of ${i.cluster_reps_max} or fewer`);
  if (i.power) bits.push("fast");
  return bits.length ? `${t}, ${bits.join(", ")}` : t;
}

function signed([lo, hi]) {
  const one = (x) => (x > 0 ? `+${x}` : `${x}`.replace("-", "−"));
  return lo === hi ? one(lo) : `${one(lo)} to ${one(hi)}`;
}

function when(s) {
  return s.start && s.end ? `${s.start}–${s.end}` : s.start || "any time";
}

function guideButton(s, date, isToday) {
  const on = S.guide?.key === `${date}:${s.key}`;
  if (!on && isGuided(date, s.key)) return `<span class="ok-text small">Done ✓</span>`;
  return `<button class="btn ${isToday ? "primary" : ""}" data-a="guide-open" data-d="${esc(date)}" data-k="${esc(s.key)}">${on ? "Resume" : "Start"}</button>`;
}

// A lifting session's button: Start, Resume, or Done once it's finished (here, or read by the coach).
function runButton(run, active, isToday) {
  if (!active && L.sessionDone(run, finished(), S.plan)) return `<span class="ok-text small">Done ✓</span>`;
  return `<button class="btn ${isToday ? "primary" : ""}" data-a="open" data-k="${esc(run.key)}">${active ? "Resume" : "Start"}</button>`;
}

// The form cues (STR-002 how), folded away until tapped. A plan from before the cues has none.
function howTo(text) {
  return text ? `<details class="howto"><summary>How to do it</summary><p>${esc(text)}</p></details>` : "";
}

function sessionCard(s, day, isToday) {
  const run = L.runFor(day, s.key);
  const active = S.active && run && S.active.key === run.key;
  const tags = [s.where_name, s.coach, s.core ? null : "flex", s.optional ? "optional" : null].filter(Boolean);
  const items = s.lifting ? `<ul class="items">${s.lifting.items.map((i) =>
    `<li><b>${esc(i.name)}</b> <span class="muted">${esc(dose(i))}</span>${howTo(L.howOf(run, i.exercise))}</li>`).join("")}</ul>` : "";
  const dropped = s.lifting?.dropped?.length ? `<ul class="plain small muted">${s.lifting.dropped.map((d) =>
    `<li>Not today: ${esc(d.what)}: ${esc(d.why)}${rules(d.rules)}</li>`).join("")}</ul>` : "";
  // A session that comes as steps (an on-shift module, the daily mobility): each drill and its dose, and the guided runner.
  const steps = s.steps?.length ? `<ol class="items steps">${s.steps.map((st) =>
    `<li><b>${esc(st.name)}</b> <span class="muted">${esc(L.stepDose(st))}</span>${howTo(st.how)}</li>`).join("")}</ol>` : "";
  const button = run ? runButton(run, active, isToday)
    : steps ? guideButton(s, day.record.date, isToday) : logButton(day.record, s, isToday);
  return `<div class="session">
    <div class="s-head"><span class="s-when">${esc(when(s))}</span>${button}</div>
    <span class="s-title">${esc(s.name)}</span>
    ${tags.length ? `<span class="s-sub muted">${tags.map(esc).join(" · ")}</span>` : ""}
    ${s.caps.map((c) => `<p class="adj">Cap: ${esc(c)}</p>`).join("")}
    ${items}${dropped}${steps}
    ${s.notes.map((n) => `<p class="small muted">${esc(n)}</p>`).join("")}
  </div>`;
}

function list(items, fn) {
  return items.length ? `<ul class="plain">${items.map(fn).join("")}</ul>` : "";
}

function food(f) {
  if (!f) return "";
  const t = f.targets;
  const meals = f.meals.map((m) => `<li><b>${esc(m.slot.replaceAll("_", " "))}</b>: ${m.items.map(mealItem).join(" + ")}
    <span class="muted small">${m.macros.kcal} kcal · ${m.macros.p} g P</span></li>`).join("");
  const st = f.station;
  return `<section class="card">
    <h2>Food · ${esc(f.day_type)} day${rules(["NUT-002"])}</h2>
    <p class="big-num">${t.kcal.toLocaleString("en-US")} kcal <span class="muted">· P ${t.p} · C ${t.c} · F ${t.f} g</span></p>
    ${f.kcal_range[0] !== f.kcal_range[1] ? `<p class="small muted">${L.rng(f.kcal_range)} kcal with the changes below</p>` : ""}
    ${list(f.adjustments, (a) => `<li>${esc(a.what)}: ${signed(a.kcal)} kcal${rules(a.rules)}</li>`)}
    ${f.prep_today ? prepLine(f.prep_today) : ""}
    ${meals ? `<ul class="plain">${meals}</ul>` : ""}
    ${f.totals ? `<p class="small muted">Adds up to ${f.totals.kcal.toLocaleString("en-US")} kcal · P ${f.totals.p} · C ${f.totals.c} · F ${f.totals.f} g${f.fit ? ` · fiber ${f.fit.fiber_g} g` : ""}</p>` : ""}
    ${st ? `<details><summary>At the station</summary><ul class="plain small">
      <li>Eat ${L.rng(st.window)}; breakfast ${st.breakfast_protein_g_min} g protein or more; pre-sleep protein by ${esc(st.pre_sleep_by)}${rules(st.rules)}</li>
      ${st.plate.map((p) => `<li>${esc(p)}</li>`).join("")}
      <li>Busy shift: an RTD shake every ${L.rng(st.busy_rtd_every_h)} h; ${L.rng(st.overnight)} only a protein snack under ${st.overnight_snack_kcal_under} kcal, and only if up on calls over ${st.overnight_snack_if_awake_h_over} h</li>
      ${st.backups.length ? `<li>Backups: ${st.backups.map(esc).join(", ")}</li>` : ""}
    </ul></details>` : ""}
    ${list(f.notes, (n) => `<li class="small">${esc(n)}</li>`)}
    ${list(f.alerts, (n) => `<li class="warn-text">${esc(n)}</li>`)}
    ${foodLink()}
  </section>`;
}

function sleep(r) {
  const s = r.sleep, c = s.caffeine;
  const caf = [c.mg_max != null ? `${c.mg_max} mg or less` : null, `last by ${c.last}`,
    c.dose_mg_max != null ? `later doses ${c.dose_mg_max} mg or less` : null,
    c.per_24h_mg_max != null ? `${c.per_24h_mg_max} mg a day at most` : null].filter(Boolean).join("; ");
  return `<section class="card"><h2>Sleep and caffeine${rules(s.rules)}</h2><ul class="plain">
    ${s.lights_out ? `<li>Lights out ${L.rng(s.lights_out)}${s.wake ? `; wake ${L.rng(s.wake)}` : ""}</li>` : ""}
    <li>Caffeine: ${esc(caf)}</li>
    ${[...c.notes, ...s.notes].map((n) => `<li class="small muted">${esc(n)}</li>`).join("")}
  </ul></section>`;
}

// RDY-008: the coach reads Oura on its own runs, and Oura has a night only once its app has been opened. This asks
// for a fresh read now: before the night is in, or when the hours it has look short.
function ouraLine(r) {
  const rd = r.readiness;
  if (L.ouraAsked(sent(), r.date)) return `<p class="small ok-text">Asked for last night from Oura ✓ Your plan updates in a couple of minutes.</p>`;
  const button = (label, kind) => `<button class="btn sm ${kind}" data-a="pull-oura" data-date="${esc(r.date)}">${label}</button>`;
  if (rd.sleep_source !== "oura" || rd.provisional) {
    return `<p class="small">Oura sends last night only once you open the Oura app. Open it, let it sync, then ${button("Get last night from Oura", "primary")}</p>`;
  }
  return `<p class="small muted">Hours look short? The ring can send part of the night if it syncs before you're up. ${button("Get it again from Oura", "ghost")}</p>`;
}

function readiness(r, day) {
  const rd = r.readiness;
  const prompts = r.prompts.map((p) => (L.promptAnswered(p, r.date, sent())
    ? `<div class="banner">${esc(p.text)}<br><span class="small ok-text">Sent ✓ Your plan updates once the coach reads it, usually within a few minutes.</span></div>`
    : `<div class="banner warn">${esc(p.text)}
    <button class="btn sm primary" data-a="checkin" data-op="${esc(p.kind)}" data-date="${esc(p.shift_date || r.date)}">Answer</button></div>`)).join("");
  return `<section class="card">
    <div class="lift-head"><h2>${stateChip(rd.state)}${rd.sleep_h != null ? ` <span class="muted small">${rd.sleep_h} h sleep (${rd.sleep_source === "oura" ? "Oura" : "your check-in"})</span>` : ""}</h2></div>
    ${rd.provisional ? `<p class="adj">Not final: your ring hasn't sent all of last night yet. Answer below if you know how long you slept in all.${rules(["RDY-008"])}</p>` : ""}
    ${ouraLine(r)}
    ${list(rd.reasons, (x) => `<li>${esc(x.text)}${rules(x.rules)}</li>`)}
    ${rd.reactive_unload ? `<p class="adj">Reactive unload: today runs as an unload day${rules(["RDY-003", "CYC-003"])}</p>` : ""}
    ${prompts}
  </section>`;
}

// HEAD-006: the stop after a knock to the head, or no head contact after a concussion. It comes before everything else.
// A knock you've just sent shows its stop at once, with the signs from the plan's own form.
function headBanner(r) {
  const { knock, answered } = L.headPending(sent());
  const head = r.head;
  if (head?.status === "lockout" && !knock) return `<div class="banner warn">${esc(head.text)}${rules(head.rules)}</div>`;
  if (head?.status !== "stop" && !knock) return "";
  const form = S.plan.checkins.find((f) => f.op === "head_knock");
  const flags = form?.fields.find((f) => f.key === "red_flags");
  const sentFlags = (knock?.red_flags || []).map((k) => flags?.choice_labels[flags.choices.indexOf(k)] || k);
  const signs = flags?.choice_labels || head?.watch_for || [];
  const text = head?.status === "stop" ? head.text
    : `Knock to the head on ${L.fmtDate(knock.date)}: no training until a clinician has cleared you`;
  const alerts = head?.status === "stop" ? [...head.alerts] : ["No duty until you're cleared under department policy"];
  const er = sentFlags.length ? `<p><b>Go to the emergency room now: ${sentFlags.map(esc).join(", ")}</b></p>` : "";
  return `<section class="card head-stop"><h2>Stop training${rules(form?.rules || head?.rules)}</h2>
    ${er}<p>${esc(text)}</p>
    ${list(alerts, (a) => `<li><b>${esc(a)}</b></li>`)}
    <p class="small">Any of these means the emergency room, now:</p>
    ${list(signs, (w) => `<li class="small">${esc(w)}</li>`)}
    ${answered ? `<p class="small ok-text">Clinician's answer sent ✓ This stays up until the coach has read it.</p>`
      : `<button class="btn" data-a="checkin" data-op="head_answer" data-date="${esc(today())}">Record what the clinician said</button>`}
  </section>`;
}

// TEST-006: a ring, scale or watch that has gone quiet, what the plan does without it, and what to try.
function quietBanner(r) {
  if (!r.quiet?.length) return "";   // a plan from before TEST-006 has no such list
  return `<div class="banner warn">${r.quiet.map((q) => `<div>${esc(q.text)}${rules(q.rules)}</div>`).join("")}</div>`;
}

// INJ-001..003: each sore spot's call, worst first. Swap and block shade like a cap; a red flag like a stop.
const PAIN_CLASS = { swap: "adj", block: "adj stop", stop: "adj stop" };

function soreSpots(r) {
  if (!r.pain?.length) return "";
  return `<section class="card"><h2>Sore spots</h2>
    ${r.pain.map((p) => `<p class="${PAIN_CLASS[p.level] || ""}">${esc(p.text)}${rules(p.rules)}</p>`).join("")}
  </section>`;
}

// The day's tests and the appointments to book, each with a button to mark it booked or done.
function health(r) {
  const all = S.plan.health_checks?.length ? `<button class="btn sm health-all" data-a="health-all">All health checks</button>` : "";
  if (!r.health.length && !all) return "";
  return `<details class="card"><summary>Health checks (${r.health.length})</summary>
    ${list(r.health, (h) => `<li>${esc(h.text)}${rules(h.rules)}${healthButtons(h)}</li>`)}${all}</details>`;
}

export function dayView(day, { isToday }) {
  const r = day.record;
  const head = `<p class="eyebrow">${esc(L.fmtDate(r.date))} · Day ${esc(r.template)}${r.block != null ? ` · block ${r.block}${r.cycle != null ? `, cycle ${r.cycle}` : ""}` : ""}${r.unload ? " · unload" : ""}${r.away ? ` · away: ${esc(r.away)}` : ""}</p>`;
  const note = isToday && S.plan.note && S.plan.date === r.date ? `<section class="card note"><p class="eyebrow">Coach's note</p><p>${esc(S.plan.note)}</p></section>` : "";
  const busy = r.busy_shift.length ? `<details class="card"><summary>If the shift turns busy${rules(["OCC-006"])}</summary>
    ${list(r.busy_shift, (s) => `<li>${esc(s.name)}${s.minutes ? ` (${L.rng(s.minutes)} min)` : ""}${s.notes.map((n) => `<br><span class="small muted">${esc(n)}</span>`).join("")}</li>`)}</details>` : "";
  const dropped = r.dropped.length ? `<details class="card"><summary>Dropped, not made up${rules(["LOAD-002"])}</summary>
    ${list(r.dropped, (d) => `<li>${esc(d.what)}: ${esc(d.why)}${rules(d.rules)}</li>`)}</details>` : "";
  const also = [...r.alerts.map((a) => `<li>${esc(a.text)}${rules(a.rules)}</li>`), ...r.notes.map((n) => `<li>${esc(n)}</li>`),
    ...(isToday ? r.readiness.unmeasured.map((u) => `<li class="muted">Not checked today: ${esc(u.text)}${rules(u.rules)}</li>`) : [])];
  return `${head}
    ${isToday ? readiness(r, day) : ""}
    ${isToday ? soreSpots(r) : ""}
    ${note}
    <section class="card"><h2>${isToday ? "Today" : "Sessions"}</h2>
      ${r.sessions.length ? r.sessions.map((s) => sessionCard(s, day, isToday)).join("") : `<p class="muted">Nothing planned.</p>`}
    </section>
    ${skillCard(r, isToday)}
    ${watchCard(r, isToday)}
    ${busy}${dropped}
    ${food(r.nutrition)}
    ${sleep(r)}
    <section class="card"><h2>Load${rules(r.load.rules)}</h2><p>${r.load.hours} h planned; ${r.load.rolling_hours} h in the rolling window, against ${L.rng(r.load.envelope)} h</p>
      ${list(r.load.busy_station, (t) => `<li class="small">Busy-station envelope: ${esc(t)}</li>`)}</section>
    ${health(r)}
    ${also.length ? `<details class="card"><summary>Also</summary><ul class="plain">${also.join("")}</ul></details>` : ""}`;
}

export function viewToday() {
  const t = today();
  const day = L.dayOf(S.plan, t) || S.plan.days[0];
  const pending = sent().length;
  const answers = requests().filter((r) => r.response && r.response.status === "proposed" && !r.done).length;
  const unfinished = (x, a) => (L.staleSession(x, t) ? `<div class="banner warn">You didn't finish ${esc(x.title)} (${esc(L.fmtDate(x.date))}). What you did still counts once it's saved.
    <div class="toolrow"><button class="btn sm primary" data-a="${a.finish}">Save what I did</button><button class="btn sm" data-a="${a.open}">Open it</button>
    <button class="btn sm ghost" data-a="${a.discard}">Discard</button></div></div>` : "");
  const old = unfinished(S.active, { finish: "finish-session", open: "resume", discard: "abandon" })
    + unfinished(S.guide, { finish: "guide-finish", open: "guide-resume", discard: "guide-abandon" });
  return `${headBanner(day.record)}${quietBanner(day.record)}${old}${pending ? `<div class="banner">${pending} sent to the coach; your plan updates once it reads ${pending > 1 ? "them" : "it"}, usually within a few minutes.</div>` : ""}
    ${answers ? `<div class="banner ok">The coach read your note. <button class="btn sm primary" data-a="tab" data-t="checkin">Review</button></div>` : ""}
    ${dayView(day, { isToday: day.record.date === t })}
    <button class="btn big" data-a="tab" data-t="checkin">Check in or tell the coach</button>`;
}

export function viewWeek() {
  const t = today();
  const open = S.weekDate && L.dayOf(S.plan, S.weekDate);
  const strip = `<div class="daystrip">${S.plan.days.map((d) => {
    const r = d.record;
    return `<button class="daychip ${open && r.date === S.weekDate ? "on" : ""}" data-a="week" data-d="${esc(r.date)}">
      <b>${esc(r.weekday)}</b><span>${esc(r.date.slice(8))}</span><em>${esc(r.template)}</em></button>`;
  }).join("")}</div>`;
  if (open) return `${strip}${dayView(open, { isToday: S.weekDate === t })}`;
  return `${strip}${S.plan.days.map((d) => {
    const r = d.record;
    const names = r.sessions.filter((s) => s.core || s.lifting).map((s) => esc(s.name));
    return `<button class="session" data-a="week" data-d="${esc(r.date)}">
      <span class="s-when">${esc(L.fmtDate(r.date))}${r.date === t ? " · today" : ""}</span>
      <span class="s-title">Day ${esc(r.template)}${r.unload ? " · unload" : ""}${r.nutrition ? ` · ${esc(r.nutrition.day_type)} day` : ""}</span>
      <span class="s-sub muted">${names.join(" · ") || "Rest"}</span></button>`;
  }).join("")}`;
}

Object.assign(A, {
  "pull-oura"(d) { sendOps([{ op: L.PULL_OURA, date: d.date }]); render(); },
  week(d) { S.weekDate = S.weekDate === d.d ? null : d.d; render(); window.scrollTo(0, 0); },
});
