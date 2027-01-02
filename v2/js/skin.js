// The skincare page (MED-009): when to shower and what to use. Off the tabs, behind the bottle in the header. All of
// it is plan.skincare, from coach-v2's coach.skincare: each day's showers follow that day's sessions, and every
// situation is there to look up. Nothing here decides anything or is sent anywhere.
import { S, A, esc, rules, today, L, render } from "./core.js";

const MAIN = ["mat_shower", "full_shower", "shift_shower"];   // the day's real shower opens by itself

export const hasSkincare = () => !!S.plan?.skincare;   // a plan from before the page has none

// A section that stays as you left it through a render (a sync finishing, the plan refreshing).
function fold(key, title, body, { cls = "", start = false } = {}) {
  const open = S.skinOpen.has(key) ? S.skinOpen.get(key) : start;
  return `<details class="${cls}" ${open ? "open" : ""}><summary data-a="skin-fold" data-k="${esc(key)}">${title}</summary>${body}</details>`;
}

function step(where, s, i, start) {
  return fold(`${where}:${i}:${s.moment}`, `<span class="muted small">${esc(s.at)}</span><br>${esc(s.name)}`,
    `<ul class="plain">${s.steps.map(([what, how]) => `<li><b>${esc(what)}:</b> ${esc(how)}</li>`).join("")}</ul>
    ${s.why ? `<p class="small muted">${esc(s.why)}</p>` : ""}`, { cls: "skin-step", start });
}

const steps = (where, list, openMain = false) => list.map((s, i) => step(where, s, i, openMain && MAIN.includes(s.moment))).join("");

export function skinBody() {
  const k = S.plan?.skincare;
  if (!k) return `<p class="banner">The skincare page comes with the coach's next plan.</p>`;
  const t = today();
  const day = k.days.find((d) => d.date === S.skinDate) || k.days.find((d) => d.date === t) || k.days[0];
  const template = (d) => L.dayOf(S.plan, d.date)?.record.template || "";
  const strip = k.days.map((d) => `<button class="daychip ${d === day ? "on" : ""}" aria-pressed="${d === day}" data-a="skin-day" data-d="${esc(d.date)}">
    <b>${esc(L.dayOf(S.plan, d.date)?.record.weekday || "")}</b><span>${esc(d.date.slice(8))}</span><em>${esc(template(d))}</em></button>`).join("");
  return `<div class="daystrip">${strip}</div>
    <section class="card"><h2>${day.date === t ? "Today" : esc(L.fmtDate(day.date))} · Day ${esc(template(day))}${rules(k.rules)}</h2>
      <p>${esc(day.short)}</p>${steps(day.date, day.steps, true)}</section>
    <section class="card"><h2>Look up a situation</h2>
      ${k.situations.map((s) => fold(`s:${s.key}`, `${esc(s.name)}<br><span class="muted small">${esc(s.short)}</span>`,
    `<div class="skin-steps">${steps(s.key, s.steps)}</div>`, { cls: "skin-situation" })).join("")}</section>
    ${fold("spots", "Something on your skin", `<p>${esc(k.spots_intro)}</p>
      ${k.spots.map((s) => `<div class="skin-spot"><p><b>${esc(s.likely)}</b><br>${esc(s.see)}</p><p>${esc(s.do)}</p>
        <p class="sub">Back on the mat after</p><ul class="plain small">${s.back.map((b) => `<li>${esc(b)}</li>`).join("")}</ul></div>`).join("")}`, { cls: "card" })}
    ${fold("notes", "Weekly, and good to know", `<ul class="plain">${k.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`, { cls: "card" })}`;
}

Object.assign(A, {
  skin() { S.view = "skin"; S.skinDate = null; render(); window.scrollTo(0, 0); },
  "skin-day"(d) { S.skinDate = d.d; render(); },
  "skin-fold"(d, el) {
    const box = el.parentElement;
    box.open = !box.open;
    S.skinOpen.set(d.k, box.open);
  },
});
