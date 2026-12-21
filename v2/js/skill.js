// The Skill tab (SKL-004, SKL-010; coach-v2 build-plan T14): the block's two focus problems, a log after each class
// (a score per problem and the one leak that kept coming back) and film notes (M10) on a problem. The scale, its
// words and the counts are the plan's (plan.skill); the block's state is the day's record (record.skill). Every op
// goes out in an op batch like a check-in, and the coach reads it on its next run.
import { S, A, esc, rules, today, L, flash, openSheet, closeSheet, sendOps, sent } from "./core.js";

const form = () => S.plan?.skill || null;
const pending = () => L.pendingSkillOps(sent());
export const skillNow = (date = today()) => (S.plan ? L.skillView(S.plan, date, pending()) : null);

const TREND_CLASS = { up: "ok-text", down: "warn-text" };

function problemLine(p, k, focus) {
  const film = p.film?.next ? `<br><span class="small muted">From film (${esc(L.fmtDate(p.film.date))}): ${esc(p.film.next)}</span>` : "";
  return `<li>${focus ? "<b>Today: </b>" : ""}<b>${esc(p.name)}</b><br>
    <span class="small ${TREND_CLASS[p.trend] || "muted"}">${esc(L.trendText(p, k))}</span>${countsAndWatch(p)}${film}</li>`;
}

// The skill path's words for a problem (SKL-011): what counts as a success, and what to watch.
const countsAndWatch = (p) => (p.win ? `<br><span class="small">Counts when ${esc(p.win)}</span><br><span class="small muted">Watch: ${esc(p.watch)}</span>` : "");

const suggestedLine = (s) => `<li><b>${esc(s.name)}</b><br><span class="small muted">${esc(s.track)}: ${esc(s.why)}</span>${countsAndWatch(s)}</li>`;

function pathCard(f, k) {
  if (!f.path?.length) return "";
  const now = new Set([...k.problems, ...(k.problems.length ? [] : k.suggested || [])].map((p) => p.id));
  return `<section class="card"><h2>The path ahead${rules(["SKL-011"])}</h2>
    <p class="small muted">One from each list per block. A problem that isn't landing about half the time gets a second block.</p>
    ${f.path.map((t) => `<details><summary>${esc(t.name)}</summary><ol>${t.steps.map((s) => `<li>${now.has(s.id) ? `<b>${esc(s.name)}</b> (now)` : esc(s.name)}</li>`).join("")}</ol></details>`).join("")}
  </section>`;
}

// On the Today tab: the focus problem before class, and the problem to film on shift (SKL-010).
export function skillCard(r, isToday) {
  const k = isToday ? skillNow(r.date) : r.skill;
  if (!k || (!k.log_sessions.length && !k.film_today)) return "";
  if (!k.problems.length) {
    return `<section class="card"><h2>Skill${rules(k.rules)}</h2><p>${esc(k.prompts[0] || "Pick this block's focus problems.")}</p>
      ${isToday ? `<button class="btn primary" data-a="skill-focus">Pick them</button>` : ""}</section>`;
  }
  const focus = k.problems.find((p) => p.id === k.focus);
  const lines = [];
  if (k.log_sessions.length && focus) lines.push(`<p class="big-num">${esc(focus.name)}</p><p class="small muted">Today's focus: ${esc(k.focus_why || "")}</p>`);
  if (k.film_today && focus) lines.push(`<p>Film tonight (M10): one sequence on <b>${esc(focus.name)}</b>; tag up to ${k.film_errors_max} errors and ${k.film_successes_max} success, then set the next constraint.</p>`);
  const film = focus?.film?.next ? `<p class="adj">From film: ${esc(focus.film.next)}</p>` : "";
  const leak = k.leak ? `<p class="small">Recurring leak: ${esc(k.leak.text)} (${k.leak.count} classes)</p>` : "";
  return `<section class="card"><h2>Skill · block ${k.block}${rules(k.rules)}</h2>${lines.join("")}${film}${leak}
    ${isToday ? `<div class="toolrow">${k.log_sessions.length ? `<button class="btn sm primary" data-a="class-log">Log a class</button>` : ""}
      ${k.film_today ? `<button class="btn sm" data-a="film-note">Film note</button>` : ""}<button class="btn sm ghost" data-a="tab" data-t="skill">Skill log</button></div>` : ""}
  </section>`;
}

// A "Log" button on a class session card (Today), for the sessions SKL-010 logs after.
export function logButton(r, s, isToday) {
  if (!isToday || !r.skill?.log_sessions.some((x) => x.key === s.key)) return "";
  return `<button class="btn sm" data-a="class-log" data-s="${esc(s.key)}">Log</button>`;
}

export function viewSkill() {
  const k = skillNow();
  const f = form();
  if (!k || !f) {
    return `<section class="card"><h2>Skill log</h2><p class="muted">${S.plan?.skill ? "The skill log starts with block 0." : "This plan has no skill log yet: refresh, or wait for the coach's next run."}</p></section>`;
  }
  const mine = pending();
  const prompts = k.pendingFocus ? [] : k.prompts;
  const suggested = k.problems.length ? [] : k.suggested || [];
  const problems = k.problems.length
    ? `<ul class="plain">${k.problems.map((p) => problemLine(p, k, p.id === k.focus && k.log_sessions.length)).join("")}</ul>`
    : suggested.length
      ? `<p class="small muted">Suggested for this block:</p><ul class="plain">${suggested.map(suggestedLine).join("")}</ul>
        <button class="btn primary" data-a="skill-suggested">Use ${suggested.length > 1 ? "these" : "this"}</button>`
      : `<p class="muted">No focus problems for this block yet.</p>`;
  const keep = !k.problems.length && k.previous.length
    ? `<button class="btn" data-a="skill-keep">Keep last block's: ${k.previous.map((p) => esc(p.name)).join(" · ")}</button>` : "";
  const leaks = [k.leak ? `<li>Recurring: <b>${esc(k.leak.text)}</b> (${k.leak.count} classes, last ${esc(L.fmtDate(k.leak.last))})</li>` : "",
    k.last_leak && k.last_leak.text !== k.leak?.text ? `<li>Last: ${esc(k.last_leak.text)} (${esc(L.fmtDate(k.last_leak.last))})</li>` : ""].join("");
  const waiting = mine.length ? `<p class="small muted">${mine.length} sent; the coach reads ${mine.length > 1 ? "them" : "it"} within a few minutes.</p>` : "";
  return `<section class="card"><h2>Block ${k.block} focus${rules(f.rules)}</h2>
      ${prompts.map((p) => `<div class="banner warn">${esc(p)}</div>`).join("")}
      ${k.pendingFocus ? `<p class="small ok-text">New focus sent; the coach reads it within a few minutes.</p>` : ""}
      ${problems}${keep}
      <button class="btn ${k.problems.length || suggested.length ? "" : "primary"}" data-a="skill-focus">${k.problems.length ? "Change the focus problems" : suggested.length ? "Pick my own" : "Pick the focus problems"}</button>
    </section>
    <section class="card"><h2>Log</h2>
      <button class="btn big ${k.log_sessions.length ? "primary" : ""}" data-a="class-log">After class: score it</button>
      <button class="btn big ${k.film_today ? "primary" : ""}" data-a="film-note">Film note (M10)</button>
      ${waiting}
    </section>
    ${leaks ? `<section class="card"><h2>Leaks this block</h2><ul class="plain">${leaks}</ul></section>` : ""}
    ${pathCard(f, k)}`;
}

// ---- the sheets ----------------------------------------------------------------------------------------------

function textField(name, label, value = "", extra = "") {
  return `<label class="fld">${esc(label)}<input name="${esc(name)}" value="${esc(value)}" maxlength="${form().text_max_chars}" autocomplete="off" ${extra}></label>`;
}

function focusSheet(seed) {
  const f = form();
  const rows = Array.from({ length: f.problems_per_block }, (_, i) => {
    const p = seed[i];
    return `${textField(`name${i}`, `Problem ${i + 1}`, p?.name || "", `data-id="${esc(p?.id || "")}" data-from="${esc(p?.name || "")}"`)}`;
  }).join("");
  openSheet(`<form class="sheet" id="skill-form">
    <h3>Block ${skillNow().block} focus problems${rules(f.rules)}</h3>
    <p class="small muted">The positions you keep losing. A problem you keep word for word keeps its scores; new words start fresh.</p>
    ${rows}
    <p class="small warn-text" id="form-problems"></p>
    <div class="sheet-foot"><button type="button" class="btn ghost" data-a="close">Cancel</button>
      <button type="button" class="btn primary" data-a="submit-focus">Send</button></div></form>`);
}

function scaleField(p) {
  const f = form();
  const dots = [];
  for (let n = f.scale.low; n <= f.scale.high; n++) {
    dots.push(`<button type="button" class="dot" data-a="skill-pick" data-k="${esc(p.id)}" data-v="${n}">${n}</button>`);
  }
  return `<fieldset class="fld"><legend>${esc(p.name)}</legend>
    <div class="scale">${dots.join("")}</div><span class="small muted" data-label-for="${esc(p.id)}">Not scored</span>
    <input type="hidden" name="score:${esc(p.id)}" value=""></fieldset>`;
}

function classSheet(sessionKey) {
  const f = form(), k = skillNow();
  if (!k.problems.length) { flash("Pick this block's focus problems first."); A["skill-focus"](); return; }
  const picked = k.log_sessions.find((s) => s.key === sessionKey) || k.log_sessions[0] || null;
  const options = k.log_sessions.map((s) => `<option value="${esc(s.key)}" ${s.key === picked?.key ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  const leaks = L.leakSuggestions(k, pending());
  openSheet(`<form class="sheet" id="skill-form">
    <h3>After class${rules(f.rules)}</h3>
    <label class="fld">Date<input type="date" name="__date" value="${esc(today())}" max="${esc(today())}"></label>
    <label class="fld">Class<select name="session">${options}<option value="" ${picked ? "" : "selected"}>Another class</option></select></label>
    ${textField("other", "Another class (name it)", "")}
    <p class="small muted">How often did each go your way in live rounds? ${esc(f.scale_labels[0])} … ${esc(f.scale_labels.at(-1))}. Skip one you didn't work.</p>
    ${k.problems.map(scaleField).join("")}
    ${textField("leak", "The one leak that kept coming back", "", 'list="skill-leaks"')}
    <datalist id="skill-leaks">${leaks.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
    <p class="small warn-text" id="form-problems"></p>
    <div class="sheet-foot"><button type="button" class="btn ghost" data-a="close">Cancel</button>
      <button type="button" class="btn primary" data-a="submit-class">Send</button></div></form>`);
}

function filmSheet() {
  const f = form(), k = skillNow();
  if (!k.problems.length) { flash("Pick this block's focus problems first."); A["skill-focus"](); return; }
  const many = (name, label, n) => Array.from({ length: n }, (_, i) => textField(`${name}${i}`, n > 1 ? `${label} ${i + 1}` : label)).join("");
  openSheet(`<form class="sheet" id="skill-form">
    <h3>Film note (M10)${rules(["SKL-004", "SKL-009", "SKL-010"])}</h3>
    <label class="fld">Date<input type="date" name="__date" value="${esc(today())}" max="${esc(today())}"></label>
    <label class="fld">Problem<select name="problem">${k.problems.map((p) => `<option value="${esc(p.id)}" ${p.id === k.focus ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
    ${textField("watched", "What you watched", "")}
    ${many("error", "Error", f.film_errors_max)}
    ${many("success", "Success", f.film_successes_max)}
    ${textField("next", "The constraint for the next class", "")}
    <p class="small warn-text" id="form-problems"></p>
    <div class="sheet-foot"><button type="button" class="btn ghost" data-a="close">Cancel</button>
      <button type="button" class="btn primary" data-a="submit-film">Send</button></div></form>`);
}

function fail(formEl, problems) {
  formEl.querySelector("#form-problems").textContent = problems.join(" · ");
}

function send(op, what) {
  sendOps([op]);
  closeSheet();
  flash(`${what} sent. The coach reads it within a few minutes.`);
}

Object.assign(A, {
  "skill-focus"() { const k = skillNow(); focusSheet(L.focusSeed(k)); },
  "skill-suggested"() {
    const entries = L.focusSeed(skillNow()).map((p) => ({ name: p.name, id: p.id, from: p.name }));
    const { op, problems } = L.focusOp(form(), today(), entries);
    if (problems.length) { flash(problems.join(" · ")); return; }
    send(op, "Focus problems");
  },
  "skill-keep"() { focusSheet(skillNow().previous); },
  "class-log"(d) { classSheet(d.s); },
  "film-note"() { filmSheet(); },
  "skill-pick"(d, el) {
    const formEl = el.closest("form");
    formEl.querySelector(`input[name="score:${d.k}"]`).value = d.v;
    el.parentElement.querySelectorAll(".dot").forEach((b) => b.classList.toggle("on", b === el));
    const label = formEl.querySelector(`[data-label-for="${d.k}"]`);
    if (label) label.textContent = form().scale_labels[Number(d.v) - form().scale.low] || "";
  },
  "submit-focus"(d, el) {
    const formEl = el.closest("form");
    const entries = [...formEl.querySelectorAll("input[name^=name]")].map((i) => ({ name: i.value, id: i.dataset.id, from: i.dataset.from }));
    const { op, problems } = L.focusOp(form(), today(), entries);
    if (problems.length) { fail(formEl, problems); return; }
    send(op, "Focus problems");
  },
  "submit-class"(d, el) {
    const formEl = el.closest("form");
    const v = Object.fromEntries(new FormData(formEl).entries());
    const k = skillNow();
    const session = k.log_sessions.find((s) => s.key === v.session);
    const cls = session && !String(v.other || "").trim() ? { session: session.key, name: session.name } : { session: null, name: v.other };
    const scores = Object.fromEntries(Object.entries(v).filter(([key]) => key.startsWith("score:")).map(([key, val]) => [key.slice(6), val]));
    const { op, problems } = L.classLogOp(form(), v.__date, cls, scores, v.leak);
    if (!v.__date) problems.unshift("Pick the date");
    if (problems.length) { fail(formEl, problems); return; }
    send(op, "Class log");
  },
  "submit-film"(d, el) {
    const formEl = el.closest("form");
    const v = Object.fromEntries(new FormData(formEl).entries());
    const pick = (name) => Object.keys(v).filter((key) => key.startsWith(name) && /\d+$/.test(key)).map((key) => v[key]);
    const { op, problems } = L.filmNoteOp(form(), v.__date, v.problem, { watched: v.watched, next: v.next,
      errors: pick("error"), successes: pick("success") });
    if (!v.__date) problems.unshift("Pick the date");
    if (problems.length) { fail(formEl, problems); return; }
    send(op, "Film note");
  },
});

