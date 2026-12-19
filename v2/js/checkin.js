// Check-ins and free text. The forms are the plan's (plan.checkins: fields and scales from LOAD-004, RDY-003,
// RDY-007 and RDY-008). Free text goes to the coach as a request; its answer comes back as proposed check-ins
// on a card, and nothing is sent as a check-in until you confirm it (docs/v1-audit.md §7).
import { S, A, esc, rules, today, L, render, flash, openSheet, closeSheet, sendOps, ask, requests, dropRequest,
  pollRequests, sent, store } from "./core.js";

const formFor = (op) => S.plan?.checkins?.find((f) => f.op === op) || null;

function fieldHTML(f, value) {
  const v = value ?? "";
  if (f.kind === "scale") {
    const opts = [];
    for (let n = f.scale.low; n <= f.scale.high; n++) opts.push(n);
    return `<fieldset class="fld"><legend>${esc(f.label)} <span class="muted small">${f.scale.low}–${f.scale.high}</span></legend>
      <div class="scale">${opts.map((n) => `<button type="button" class="dot ${String(v) === String(n) ? "on" : ""}" data-a="pick" data-k="${esc(f.key)}" data-v="${n}">${n}</button>`).join("")}</div>
      <input type="hidden" name="${esc(f.key)}" value="${esc(v)}"></fieldset>`;
  }
  if (f.kind === "choice") {
    return `<label class="fld">${esc(f.label)}<select name="${esc(f.key)}"><option value="">(not answered)</option>
      ${f.choices.map((c, i) => `<option value="${esc(c)}" ${c === v ? "selected" : ""}>${esc(f.choice_labels[i] || c)}</option>`).join("")}</select></label>`;
  }
  const step = f.kind === "hours" ? "0.25" : "1";
  const unit = f.kind === "minutes" ? " (min)" : f.kind === "hours" ? " (h)" : "";
  return `<label class="fld">${esc(f.label)}${unit}<input class="num" type="number" inputmode="decimal" min="0" step="${step}" name="${esc(f.key)}" value="${esc(v)}"></label>`;
}

// The form as a sheet. ``values`` prefills it (a proposal to finish); ``date`` is the shift's or the morning's.
export function openForm(op, date, values = {}, fromRequest = null) {
  const form = formFor(op);
  if (!form) { flash("The plan has no form for that yet: refresh."); return; }
  const dateLabel = op === "shift_checkin" ? "The shift on" : "The morning of";
  openSheet(`<form class="sheet" id="checkin-form" data-op="${esc(op)}" data-req="${esc(fromRequest || "")}">
    <h3>${esc(form.title)}${rules(form.rules)}</h3>
    <label class="fld">${dateLabel}<input type="date" name="__date" value="${esc(date)}" max="${esc(today())}"></label>
    ${form.fields.map((f) => fieldHTML(f, values[f.key])).join("")}
    ${op === "morning_checkin" ? `<p class="small muted">Every question is optional: answer what you know.</p>` : ""}
    <p class="small warn-text" id="form-problems"></p>
    <div class="sheet-foot"><button type="button" class="btn ghost" data-a="close">Cancel</button>
      <button type="button" class="btn primary" data-a="submit-checkin">Send</button></div>
  </form>`);
}

export function viewCheckin() {
  const t = today();
  const day = L.dayOf(S.plan, t);
  const prompts = day?.record.prompts || [];
  const shiftPrompt = prompts.find((p) => p.kind === "shift_checkin");
  const lastShift = shiftPrompt?.shift_date || L.addDays(t, -1);
  const reqs = [...requests()].reverse();
  return `<section class="card"><h2>Check in</h2>
      <button class="btn big ${prompts.some((p) => p.kind === "morning_checkin") ? "primary" : ""}" data-a="checkin" data-op="morning_checkin" data-date="${esc(t)}">How I slept and feel this morning</button>
      <button class="btn big ${shiftPrompt ? "primary" : ""}" data-a="checkin" data-op="shift_checkin" data-date="${esc(lastShift)}">Log the last shift</button>
      ${sent().length ? `<p class="small muted">${sent().length} sent; the coach reads them on its next run.</p>` : ""}
    </section>
    <section class="card"><h2>Tell the coach</h2>
      <p class="small muted">Write it the way you'd say it ("8 calls, 20 min CPR, slept maybe 3 h"). The coach turns it into check-ins for you to confirm; nothing changes until you do.</p>
      <textarea class="note" id="free-text" rows="3" placeholder="What happened?"></textarea>
      <button class="btn primary" data-a="send-text">Send</button>
    </section>
    ${reqs.map(requestCard).join("")}`;
}

function valueList(op) {
  const form = formFor(op.op);
  return (form?.fields || []).filter((f) => op[f.key] != null).map((f) => {
    let v = op[f.key];
    if (f.kind === "choice") v = f.choice_labels[f.choices.indexOf(v)] || v;
    return `<li>${esc(f.label)}: <b>${esc(v)}</b></li>`;
  }).join("");
}

function requestCard(r) {
  const res = r.response;
  const head = `<p class="small muted">${esc(L.fmtDate(r.date))}: "${esc(r.text)}"</p>`;
  if (!res) {
    return `<section class="card">${head}<p>Waiting for the coach's next run to read it.</p>
      <div class="toolrow"><button class="btn sm" data-a="poll">Check again</button><button class="btn sm ghost" data-a="drop-req" data-id="${esc(r.id)}">Remove</button></div></section>`;
  }
  if (r.done) {
    return `<section class="card done">${head}<p class="small ok-text">${esc(r.done)}</p>
      <button class="btn sm ghost" data-a="drop-req" data-id="${esc(r.id)}">Remove</button></section>`;
  }
  if (res.status !== "proposed") {
    const why = { no_model: "The coach can't read free text yet: use the forms above.",
      not_understood: "The coach couldn't turn that into a check-in.", problems: "That didn't fit the check-ins:" }[res.status] || res.status;
    return `<section class="card">${head}<p>${esc(why)}</p>
      ${(res.problems || []).length ? `<ul class="plain small warn-text">${res.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}
      <button class="btn sm ghost" data-a="drop-req" data-id="${esc(r.id)}">Remove</button></section>`;
  }
  const handled = new Set(r.handled || []);
  const open = { ...res, proposals: (res.proposals || []).filter((p) => !handled.has(p.op.op)) };
  const { ready, toFinish } = L.proposalOps(open);
  return `<section class="card proposal">${head}
    ${res.understood ? `<p>${esc(res.understood)}</p>` : ""}
    ${res.not_understood ? `<p class="small muted">Not used: ${esc(res.not_understood)}</p>` : ""}
    ${(res.proposals || []).map((p) => {
      const form = formFor(p.op.op);
      const date = p.op.shift_date || p.op.date;
      return `<div class="propose"><h4>${esc(form?.title || p.op.op)} · ${esc(L.fmtDate(date))}${rules(p.rules)}</h4>
        <ul class="plain">${valueList(p.op)}</ul>
        ${handled.has(p.op.op) ? `<p class="small ok-text">Sent.</p>` : p.missing.length ? `<p class="small warn-text">Still needed: ${p.missing.map((k) => esc(form?.fields.find((f) => f.key === k)?.label || k)).join(", ")}</p>
          <button class="btn sm" data-a="finish" data-id="${esc(r.id)}" data-op="${esc(p.op.op)}">Fill in the rest</button>` : ""}
      </div>`;
    }).join("")}
    ${(res.problems || []).length ? `<ul class="plain small warn-text">${res.problems.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}
    <div class="sheet-foot"><button class="btn ghost" data-a="drop-req" data-id="${esc(r.id)}">Dismiss</button>
      ${ready.length ? `<button class="btn primary" data-a="confirm" data-id="${esc(r.id)}">Confirm${toFinish.length ? " the complete one" : ""}</button>` : ""}</div>
  </section>`;
}

// A proposal is handled once you've sent it; the card closes when every one is.
function markHandled(id, ops) {
  store.set("requests", requests().map((r) => {
    if (r.id !== id) return r;
    const handled = [...new Set([...(r.handled || []), ...ops])];
    const all = (r.response?.proposals || []).every((p) => handled.includes(p.op.op));
    return { ...r, handled, done: all ? "Confirmed and sent." : r.done };
  }));
}

Object.assign(A, {
  checkin(d) { openForm(d.op, d.date); },
  pick(d, el) {
    const form = el.closest("form");
    form.querySelector(`input[name="${d.k}"]`).value = d.v;
    el.parentElement.querySelectorAll(".dot").forEach((b) => b.classList.toggle("on", b === el));
  },
  "submit-checkin"(d, el) {
    const formEl = el.closest("form");
    const op = formEl.dataset.op;
    const values = Object.fromEntries(new FormData(formEl).entries());
    const date = values.__date;
    delete values.__date;
    const { op: built, problems } = L.checkinOp(formFor(op), values, date);
    if (!date) problems.unshift("Pick the date");
    if (problems.length) { formEl.querySelector("#form-problems").textContent = problems.join(" · "); return; }
    sendOps([built]);
    if (formEl.dataset.req) markHandled(formEl.dataset.req, [op]);
    closeSheet();
    flash("Sent. The coach reads it on its next run.");
  },
  "send-text"() {
    const box = document.getElementById("free-text");
    const text = box?.value.trim();
    if (!text) return;
    ask(text);
    flash("Sent to the coach. Its answer shows here after the next run.");
  },
  poll() { pollRequests(); },
  "drop-req"(d) { dropRequest(d.id); render(); },
  confirm(d) {
    const r = requests().find((x) => x.id === d.id);
    const handled = new Set(r?.handled || []);
    const { ready } = L.proposalOps({ proposals: (r?.response?.proposals || []).filter((p) => !handled.has(p.op.op)) });
    if (!ready.length) return;
    sendOps(ready);
    markHandled(d.id, ready.map((o) => o.op));
    flash("Confirmed. The coach reads it on its next run.");
  },
  finish(d) {
    const r = requests().find((x) => x.id === d.id);
    const p = r?.response?.proposals?.find((x) => x.op.op === d.op);
    if (!p) return;
    openForm(p.op.op, p.op.shift_date || p.op.date, p.op, d.id);
  },
  close() { closeSheet(); },
});
