// Health checks: mark one booked or done, with a date (TEST-002). The list, what's on record and the next day for each
// come from the plan (plan.health_checks); what you mark goes to the coach as a health_check op.
import { S, A, esc, rules, today, L, flash, openSheet, closeSheet, sendOps, sent } from "./core.js";

const row = (key) => L.healthList(S.plan, sent()).find((h) => h.key === key) || null;

// "Mark booked or done" under a line of the day's health checks: one button per check the line names.
export function healthButtons(note) {
  const rows = (note.checks || []).map(row).filter(Boolean);
  if (!rows.length) return "";
  return `<div class="toolrow left">${rows.map((h) => {
    const label = `${h.bookable ? "Booked or done" : "Mark done"}${rows.length > 1 ? `: ${L.healthShort(h.name)}` : ""}`;
    return h.pending ? `<span class="small ok-text">${esc(L.healthStatus(h))}</span>`
      : `<button class="btn sm" data-a="health" data-k="${esc(h.key)}">${esc(label)}</button>`;
  }).join("")}</div>`;
}

// Every check, for the Check in tab.
export function healthCard() {
  const rows = L.healthList(S.plan, sent());
  if (!rows.length) return "";
  return `<details class="card" id="health-list" ${S.healthOpen ? "open" : ""}><summary data-a="health-toggle">Health checks: booked or done</summary>
    <p class="small muted">Tap one when you've booked it or had it, and the coach plans the next one from that date.</p>
    ${rows.map((h) => `<button class="session" data-a="health" data-k="${esc(h.key)}">
      <span class="s-title">${esc(h.name)}</span>
      <span class="s-sub ${h.pending ? "ok-text" : h.overdue && !h.booked ? "warn-text" : "muted"}">${esc(L.healthStatus(h))}</span></button>`).join("")}
  </details>`;
}

const seg = (status, label, on) =>
  `<button type="button" class="seg ${on ? "on" : ""}" aria-pressed="${on}" data-a="health-pick" data-v="${status}">${label}</button>`;

function sheet(h, t) {
  // An appointment whose day has come is most likely done; one with nothing booked, most likely booked.
  const status = !h.bookable || (h.booked && h.booked <= t) ? "done" : "booked";
  const results = S.plan.checkins?.some((f) => f.op === h.key);
  return `<form class="sheet" id="health-form" data-k="${esc(h.key)}">
    <h3>${esc(h.name)}${rules(h.rules)}</h3>
    <p class="small muted">${esc(L.healthStatus(h))}${h.last && h.booked ? ` · last had ${esc(L.fmtDay(h.last, t))}` : ""}</p>
    ${h.bookable ? `<div class="setsel">${seg("booked", "Booked", status === "booked")}${seg("done", "Done", status === "done")}</div>` : ""}
    <input type="hidden" name="status" value="${status}">
    <label class="fld"><span id="health-date-label"></span><input type="date" name="date"></label>
    <div class="two" id="health-times">
      <label class="fld">Starts (optional)<input type="time" name="from" value="${esc(h.booked ? h.times?.[0] : "")}"></label>
      <label class="fld">Ends (optional)<input type="time" name="to" value="${esc(h.booked ? h.times?.[1] : "")}"></label></div>
    <p class="small muted" id="health-note"></p>
    ${results ? `<button type="button" class="btn sm" data-a="checkin" data-op="${esc(h.key)}" data-date="${esc(t)}">Have the results? Enter them instead</button>` : ""}
    ${h.booked ? `<button type="button" class="link" data-a="health-undo" data-v="cancelled" data-d="${esc(h.booked)}">Cancel the ${esc(L.fmtDay(h.booked, t))} appointment</button>` : ""}
    ${h.last ? `<button type="button" class="link" data-a="health-undo" data-v="not_done" data-d="${esc(h.last)}">I didn't have this on ${esc(L.fmtDay(h.last, t))}: remove it</button>` : ""}
    <p class="small warn-text" id="form-problems"></p>
    <div class="sheet-foot"><button type="button" class="btn ghost" data-a="close">Cancel</button>
      <button type="button" class="btn primary" data-a="health-send">Send</button></div>
  </form>`;
}

// Booked looks ahead and may have times; done looks back and has none.
function pick(form, status) {
  const h = row(form.dataset.k), t = today(), booked = status === "booked";
  form.elements.status.value = status;
  form.querySelectorAll('[data-a="health-pick"]').forEach((b) => {
    b.classList.toggle("on", b.dataset.v === status);
    b.setAttribute("aria-pressed", b.dataset.v === status);
  });
  form.querySelector("#health-date-label").textContent = booked ? "The appointment is on" : "I had it on";
  form.querySelector("#health-times").hidden = !booked;
  form.querySelector("#health-note").textContent = booked
    ? "With times, a class that overlaps it comes off that day's plan." : "The coach plans the next one from this date.";
  const date = form.elements.date;
  date.min = booked ? t : "";
  date.max = booked ? "" : t;
  date.value = booked ? h.booked || "" : h.booked && h.booked <= t ? h.booked : t;
}

function send(op, text) {
  sendOps([op]);
  closeSheet();
  flash(`${text} Your plan updates once the coach reads it, usually within a few minutes.`);
}

Object.assign(A, {
  health(d) {
    const h = row(d.k);
    if (!h) return;
    openSheet(sheet(h, today()));
    const form = document.getElementById("health-form");
    pick(form, form.elements.status.value);
  },
  "health-pick"(d, el) { pick(el.closest("form"), d.v); },
  "health-send"(d, el) {
    const form = el.closest("form");
    const values = Object.fromEntries(new FormData(form));
    const { op, problems } = L.healthOp(row(form.dataset.k), values, today());
    if (problems.length) { form.querySelector("#form-problems").textContent = problems.join(" · "); return; }
    send(op, op.status === "booked" ? "Booked." : "Marked done.");
  },
  "health-undo"(d, el) {
    const check = el.closest("form").dataset.k;
    send({ op: "health_check", check, status: d.v, date: d.d }, d.v === "cancelled" ? "Appointment cancelled." : "Date removed.");
  },
  "health-all"() {
    S.healthOpen = true;
    A.tab({ t: "checkin" });
    document.getElementById("health-list")?.scrollIntoView();
  },
  "health-toggle"(d, el) {   // kept in the state, so a render doesn't close the list
    S.healthOpen = !el.parentElement.open;
    el.parentElement.open = S.healthOpen;
  },
});
