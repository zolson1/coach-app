// The Skill tab (SKL-004, SKL-010; coach-v2 build-plan T14): the block's two focus problems, a log after each class
// (a score per problem and the one leak that kept coming back) and film notes on a problem, for when you have film of a round. The scale, its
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

// ---- the video curriculum (SKL-012) -----------------------------------------------------------------------------

const KIND = { new: "Watch", recall: "Recall", again: "Watch again" };
const DONE = { watched: "Watched ✓", skipped: "Skipped", lost: 0, partly: 1, got: 2 };

const videoButton = (clip, did, label, cls = "") => `<button class="btn sm ${cls}" data-a="video" data-c="${esc(clip)}" data-v="${did}">${esc(label)}</button>`;

// The details you noted on a clip, hidden until you've tried to say them.
const notesHtml = (c) => (c.notes?.length ? `<details><summary>And the detail${c.notes.length > 1 ? "s" : ""} you noted before (tap to check)</summary><ul class="plain">${c.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></details>` : "");

function clipLine(c, done, live) {
  const labels = form()?.curriculum?.recall_labels || [];
  const did = done[c.id];
  const said = typeof DONE[did] === "number" ? `${labels[DONE[did]]} ✓` : DONE[did];
  const buttons = !live ? "" : did
    ? `<span class="ok-text">${esc(said)}</span> ${did === "skipped" ? "" : `<button class="btn sm ghost" data-a="video-note" data-c="${esc(c.id)}" data-v="${esc(did)}">Note a detail</button>`}${videoButton(c.id, "undone", "Undo", "ghost")}`
    : c.kind === "recall"
      ? L.RECALLS.map((r, i) => videoButton(c.id, r, labels[i])).join("")
      : `${videoButton(c.id, "watched", "Watched it", "primary")}${videoButton(c.id, "skipped", "Skip for good", "ghost")}`;
  const body = c.kind === "recall"
    ? `<p><b>1. From memory, out loud:</b> ${esc(c.recall)}</p>${notesHtml(c)}
      <p><b>2. Watch the whole clip,</b> a bit faster if you like.</p><p><b>3. Rate it</b> against everything in the clip, not just the question.</p>`
    : `<p class="small"><b>Answer after:</b> ${esc(c.recall)}</p><p class="small"><b>Try in class:</b> ${esc(c.try_in_class)}</p>`;
  return `<li class="clip"><b>${esc(KIND[c.kind])}: ${esc(c.name)}</b> <span class="small muted">${c.minutes} min</span>
    <p class="small muted">${esc(c.where)}</p><p class="clip-span">${esc(c.span)}</p>
    ${c.span.startsWith("chapter:") ? "" : `<p class="small muted">${esc(c.chapters.join(" · "))}</p>`}
    ${body}<p class="small muted">Why: ${esc(c.why)}</p>${buttons ? `<div class="toolrow">${buttons}</div>` : ""}</li>`;
}

// The clips to watch in M10's guided step (guide.js), with their buttons; "" on a day without any.
export function stepClips(date) {
  const r = L.dayOf(S.plan, date)?.record;
  const items = r?.skill?.watch?.items || [];
  if (!items.length) return "";
  const done = videosDoneNow(r);
  return `<ul class="plain">${items.map((c) => clipLine(c, done, date === today())).join("")}</ul>`;
}

// Today's videos, on the Today and Skill tabs.
export function watchCard(r, isToday) {
  const w = r.skill?.watch;
  if (!w || !(w.items.length || w.more.length)) return "";
  const done = videosDoneNow(r);
  const list = (items) => `<ul class="plain">${items.map((c) => clipLine(c, done, isToday)).join("")}</ul>`;
  const mins = w.items.reduce((sum, c) => sum + c.minutes, 0);
  return `<section class="card"><h2>${isToday ? "Today's videos" : "Videos"} · ${mins} min${rules(w.rules)}</h2>
    ${w.on_shift ? `<p class="small muted">For tonight's video time on shift (M10).</p>` : ""}${list(w.items)}
    ${w.more.length ? `<details><summary>More time? Next in line</summary>${list(w.more)}</details>` : ""}</section>`;
}

const videosDoneNow = (r) => L.videosDone(r.skill?.watch, r.date, pending());

function curriculumCard(f, r) {
  const c = f.curriculum;
  if (!c) return "";
  const done = videosDoneNow(r), w = r.skill?.watch;
  const clip = (x) => {
    const did = done[x.id], fresh = !did && (x.state === "new" || x.state === "skipped");
    const note = did ? "logged today" : x.due ? `recall ${L.fmtDate(x.due)}` : x.state;
    return `<li>${esc(x.span)} <span class="small muted">${esc(note)}</span> ${did ? videoButton(x.id, "undone", "Undo", "ghost") : fresh ? videoButton(x.id, "watched", "Watched") : ""}</li>`;
  };
  const lesson = (x) => `<details><summary>${esc(x.name)} <span class="small muted">${esc(L.lessonText(x, done))}</span></summary>
    <p class="small muted">${esc(x.where)}</p><ul class="plain">${x.clips.map(clip).join("")}</ul></details>`;
  const pairs = (rows) => `<ul class="plain">${rows.map(([a, b]) => `<li><b>${esc(a)}:</b> ${esc(b)}</li>`).join("")}</ul>`;
  const tracks = [...new Set(c.lessons.map((x) => x.track))];
  return `<section class="card"><h2>Your game${rules(c.rules)}</h2>${pairs(c.game)}
      <p><b>The chain to run</b></p><ol>${c.chain.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></section>
    <section class="card"><h2>The curriculum</h2>
      ${w ? `<p class="small muted">${w.learning} clips on recall checks, ${w.learned} learned, ${w.total} in all. Watched something already? Mark it here.</p>` : ""}
      ${tracks.map((t) => `<details><summary>${esc(t[0].toUpperCase() + t.slice(1))} lessons</summary>${c.lessons.filter((x) => x.track === t).map(lesson).join("")}</details>`).join("")}
      <details><summary>Leave for now</summary>${pairs(c.leave_for_now)}</details>
      <details><summary>Worth buying when you get there</summary><ul class="plain">${c.buy.map((b) => `<li><b>${esc(b.title)}</b><br><span class="small muted">At "${esc(b.step)}": ${esc(b.why)}</span></li>`).join("")}</ul></details>
    </section>`;
}

// On the Today tab: the focus problem before class, and the optional film note on shift (SKL-010).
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
  if (k.film_today && focus) lines.push(`<p class="small muted">Only if you have film of a round: add a film note on <b>${esc(focus.name)}</b>.</p>`);
  const film = focus?.film?.next ? `<p class="adj">From film: ${esc(focus.film.next)}</p>` : "";
  const leak = k.leak ? `<p class="small">Recurring leak: ${esc(k.leak.text)} (${k.leak.count} classes)</p>` : "";
  return `<section class="card"><h2>Skill · block ${k.block}${rules(k.rules)}</h2>${lines.join("")}${film}${leak}
    ${isToday ? `<div class="toolrow">${k.log_sessions.length ? `<button class="btn sm primary" data-a="class-log">Log a class</button>` : ""}
      ${k.film_today ? `<button class="btn sm ghost" data-a="film-note">Film note</button>` : ""}<button class="btn sm ghost" data-a="tab" data-t="skill">Skill log</button></div>` : ""}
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
  const record = (L.dayOf(S.plan, today()) || S.plan.days[0]).record;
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
  return `${watchCard(record, record.date === today())}<section class="card"><h2>Block ${k.block} focus${rules(f.rules)}</h2>
      ${prompts.map((p) => `<div class="banner warn">${esc(p)}</div>`).join("")}
      ${k.pendingFocus ? `<p class="small ok-text">New focus sent; the coach reads it within a few minutes.</p>` : ""}
      ${problems}${keep}
      <button class="btn ${k.problems.length || suggested.length ? "" : "primary"}" data-a="skill-focus">${k.problems.length ? "Change the focus problems" : suggested.length ? "Pick my own" : "Pick the focus problems"}</button>
    </section>
    <section class="card"><h2>Log</h2>
      <button class="btn big ${k.log_sessions.length ? "primary" : ""}" data-a="class-log">After class: score it</button>
      <button class="btn big" data-a="film-note">Film note, if you have film of a round</button>
      ${waiting}
    </section>
    ${leaks ? `<section class="card"><h2>Leaks this block</h2><ul class="plain">${leaks}</ul></section>` : ""}
    ${curriculumCard(f, record)}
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

// What the class was about (SKL-012): the next videos follow it.
function topicFields(c) {
  if (!c) return "";
  const group = (t) => `<details><summary>${esc(t[0].toUpperCase() + t.slice(1))}</summary>${c.topics.filter((x) => x.track === t)
    .map((x) => `<label class="chip"><input type="checkbox" name="topic" value="${esc(x.key)}">${esc(x.name)}</label>`).join("")}</details>`;
  return `<fieldset class="fld"><legend>What was class about? Up to ${c.topics_max}; your next videos follow it.</legend>
    ${[...new Set(c.topics.map((x) => x.track))].map(group).join("")}</fieldset>${textField("worked", "In your words (optional)", "")}`;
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
    ${topicFields(f.curriculum)}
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
    <h3>Film note${rules(["SKL-004", "SKL-009", "SKL-010"])}</h3>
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

// A detail to remember on a clip (SKL-012): asked for at its next recall check.
function videoNoteSheet(clip, did) {
  const note = L.videoNote(today(), clip, pending(), L.dayOf(S.plan, today())?.record.skill?.watch);
  openSheet(`<form class="sheet" id="skill-form" data-c="${esc(clip)}" data-v="${esc(did)}">
    <h3>A detail to remember${rules(["SKL-012"])}</h3>
    <p class="small muted">${L.RECALLS.includes(did) ? "Your rating is saved. " : ""}Write what you'd forgotten, and this clip's next recall asks for it. Optional.</p>
    ${textField("missed", "The detail", note)}
    <div class="sheet-foot"><button type="button" class="btn ghost" data-a="close">No note</button>
      <button type="button" class="btn primary" data-a="submit-video-note">Save</button></div></form>`);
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
  "video"(d) {
    sendOps([L.videoOp(today(), d.c, d.v)]);
    flash(d.v === "undone" ? "Taken back." : "Logged. The coach plans the next ones from it.");
    if (d.v === "partly" || d.v === "lost") videoNoteSheet(d.c, d.v);
  },
  "video-note"(d) { videoNoteSheet(d.c, d.v); },
  "submit-video-note"(d, el) {
    const formEl = el.closest("form");
    const text = new FormData(formEl).get("missed");
    send(L.videoOp(today(), formEl.dataset.c, formEl.dataset.v, text), "Note");
  },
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
    const { op, problems } = L.classLogOp(form(), v.__date, cls, scores, v.leak,
      { topics: new FormData(formEl).getAll("topic"), worked: v.worked });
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

