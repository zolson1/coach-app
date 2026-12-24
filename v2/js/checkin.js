// Check-ins and free text. The forms are the plan's (plan.checkins: fields and scales from LOAD-004, RDY-003,
// RDY-007, RDY-008, INJ-001's sore spots, HEAD-006's knock to the head and BC-004's DEXA scan). Free text goes to the coach as a request; its answer comes back as proposed check-ins
// on a card, and nothing is sent as a check-in until you confirm it (docs/v1-audit.md §7).
import { S, A, esc, rules, today, L, render, flash, openSheet, closeSheet, sendOps, ask, requests, dropRequest,
  pollRequests, sent, store } from "./core.js";
import { healthCard } from "./health.js";

const formFor = (op) => S.plan?.checkins?.find((f) => f.op === op) || null;

// ``name``: the input's name (a spot's field is "pain.0.region"); ``f.key`` otherwise.
function fieldHTML(f, value, ctx = {}, name = f.key) {
  const v = value ?? "";
  if (f.kind === "spots") return spotsHTML(f, value, ctx);
  if (f.kind === "choices") {
    const picked = new Set(Array.isArray(value) ? value : []);
    return `<fieldset class="fld"><legend>${esc(f.label)}</legend><div>
      ${f.choices.map((c, i) => `<label class="chip wide"><input type="checkbox" name="${esc(name)}" value="${esc(c)}" ${picked.has(c) ? "checked" : ""}> ${esc(f.choice_labels[i] || c)}</label>`).join("")}
      </div></fieldset>`;
  }
  if (f.kind === "yesno") {
    return `<label class="chip wide"><input type="checkbox" name="${esc(name)}" value="yes" ${value === true ? "checked" : ""}> ${esc(f.label)}</label>`;
  }
  if (f.kind === "scale") {
    const opts = [];
    for (let n = f.scale.low; n <= f.scale.high; n++) opts.push(n);
    return `<fieldset class="fld"><legend>${esc(f.label)} <span class="muted small">${f.scale.low}–${f.scale.high}</span></legend>
      <div class="scale">${opts.map((n) => `<button type="button" class="dot ${String(v) === String(n) ? "on" : ""}" data-a="pick" data-k="${esc(name)}" data-v="${n}">${n}</button>`).join("")}</div>
      <input type="hidden" name="${esc(name)}" value="${esc(v)}"></fieldset>`;
  }
  if (f.kind === "choice") {
    return `<label class="fld">${esc(f.label)}<select name="${esc(name)}"><option value="">(not answered)</option>
      ${f.choices.map((c, i) => `<option value="${esc(c)}" ${c === v ? "selected" : ""}>${esc(f.choice_labels[i] || c)}</option>`).join("")}</select></label>`;
  }
  if (f.kind === "date") {
    return `<label class="fld">${esc(f.label)}<input type="date" name="${esc(name)}" value="${esc(v)}" max="${esc(today())}"></label>`;
  }
  const step = { hours: "0.25", decimal: "0.1" }[f.kind] || "1";
  const unit = { minutes: "min", hours: "h" }[f.kind];
  return `<label class="fld">${esc(f.label)}${f.help ? ` <span class="muted small">${esc(f.help)}</span>` : ""}<span class="inl"><input class="num" type="number" inputmode="decimal" min="0" step="${step}" name="${esc(name)}" value="${esc(v)}">${unit ? `<span class="unit">${unit}</span>` : ""}</span></label>`;
}

// INJ-001's sore spots. Three states, kept in the hidden input named for the field: "" not answered (the last
// answer stands a few days, coach-v2 decides how long), "none" (nothing hurts: clears them), "spots" (the list).
// Nothing is filled in for you: a spot from an earlier answer is only named, so an old pain is never sent as today's.
function spotsHTML(f, value, ctx) {
  const spots = Array.isArray(value) ? value : [];
  const state = Array.isArray(value) ? (value.length ? "spots" : "none") : "";
  const standing = ctx.standing || [];
  return `<fieldset class="fld spots" data-k="${esc(f.key)}">
    <legend>${esc(f.label)}${rules(f.rules)}</legend>
    ${f.help ? `<p class="small muted">${esc(f.help)}</p>` : ""}
    ${standing.length ? `<div class="small muted">From your last answer:<ul class="plain">${standing.map((p) =>
      `<li>${esc(p.name)} ${p.pain}/10${p.red_flags.length ? `, red flag (${p.red_flags.map(esc).join(", ")}): tick cleared once a clinician has seen it` : ""}</li>`).join("")}</ul></div>` : ""}
    <div class="spot-list">${spots.map((sp, i) => spotHTML(f, sp, i)).join("")}</div>
    <input type="hidden" name="${esc(f.key)}" value="${state}">
    <div class="toolrow">
      <button type="button" class="btn sm" data-a="spot-add" data-k="${esc(f.key)}">Add a sore spot</button>
      ${standing.length ? `<button type="button" class="btn sm" data-a="spot-same" data-k="${esc(f.key)}">Answer for the same spots</button>` : ""}
      <button type="button" class="btn sm ${state === "none" ? "primary" : ""}" data-a="spot-none" data-k="${esc(f.key)}">Nothing hurts</button>
    </div></fieldset>`;
}

function spotHTML(f, spot, i) {
  return `<div class="spot" data-i="${i}">
    ${f.fields.map((sub) => fieldHTML(sub, spot?.[sub.key], {}, `${f.key}.${i}.${sub.key}`)).join("")}
    <button type="button" class="link" data-a="spot-remove">Remove this spot</button></div>`;
}

const spotsField = (op, key) => formFor(op)?.fields.find((f) => f.key === key);

function addSpot(el, values = {}) {
  const box = el.closest(".spots");
  const form = el.closest("form");
  const f = spotsField(form.dataset.op, box.dataset.k);
  const list = box.querySelector(".spot-list");
  // Not flash(): it re-renders the sheet from its first HTML and would wipe what you've filled in.
  if (f.max_items != null && list.children.length >= f.max_items) {
    form.querySelector("#form-problems").textContent = `${f.max_items} spots at most: the worst ones.`;
    return false;
  }
  const next = Math.max(-1, ...[...list.children].map((c) => Number(c.dataset.i))) + 1;
  list.insertAdjacentHTML("beforeend", spotHTML(f, values, next));
  setSpotsState(box, "spots");
  return true;
}

function setSpotsState(box, state) {
  box.querySelector(`input[name="${box.dataset.k}"]`).value = state;
  box.querySelector('[data-a="spot-none"]').classList.toggle("primary", state === "none");
}

// The form's answers: a plain value per field, a list for ``choices``, true/false for ``yesno`` and a list of
// objects for ``spots`` (null when not answered).
function formValues(formEl, form) {
  const fd = new FormData(formEl);
  const read = (f, name) => {
    if (f.kind === "choices") return fd.getAll(name);
    if (f.kind === "yesno") return fd.has(name);
    if (f.kind === "spots") {
      const state = fd.get(name);
      if (state === "none") return [];
      if (state !== "spots") return null;
      return [...formEl.querySelectorAll(`.spots[data-k="${name}"] .spot`)].map((el) =>
        Object.fromEntries(f.fields.map((sub) => [sub.key, read(sub, `${name}.${el.dataset.i}.${sub.key}`)])));
    }
    return fd.get(name) ?? "";
  };
  const values = { __date: fd.get("__date") };
  for (const f of form.fields) values[f.key] = read(f, f.key);
  return values;
}

const DATE_LABELS = { shift_checkin: "The shift on", morning_checkin: "The morning of", head_knock: "It happened on",
  head_answer: "Seen by the clinician on", dexa: "Scanned on" };
// What sending does, said before you send it.
const FORM_NOTES = {
  morning_checkin: "Every question is optional: answer what you know.",
  head_knock: "Sending this stops all training and duty until you record what a clinician said. Nothing else ends it.",
  dexa: "Both numbers are on the scan's report. The coach uses them for your body-fat target and calories.",
  head_answer: "If it wasn't a concussion, the first question is all you need. If it was, answer them all.",
};

// The form as a sheet. ``values`` prefills it (a proposal to finish); ``date`` is the shift's or the morning's.
export function openForm(op, date, values = {}, fromRequest = null) {
  const form = formFor(op);
  if (!form) { flash("The plan has no form for that yet: refresh."); return; }
  openSheet(`<form class="sheet" id="checkin-form" data-op="${esc(op)}" data-req="${esc(fromRequest || "")}">
    <h3>${esc(form.title)}${rules(form.rules)}</h3>
    <label class="fld">${esc(DATE_LABELS[op] || "Date")}<input type="date" name="__date" value="${esc(date)}" max="${esc(today())}"></label>
    ${form.fields.map((f) => fieldHTML(f, values[f.key], { standing: op === "morning_checkin" ? standingSpots(date) : [] })).join("")}
    ${FORM_NOTES[op] ? `<p class="small muted">${FORM_NOTES[op]}</p>` : ""}
    <p class="small warn-text" id="form-problems"></p>
    <div class="sheet-foot"><button type="button" class="btn ghost" data-a="close">Cancel</button>
      <button type="button" class="btn primary" data-a="submit-checkin">Send</button></div>
  </form>`);
}

// The sore spots the record carries for ``date`` (INJ-001: an earlier answer still standing, or a red flag).
function standingSpots(date) {
  return L.dayOf(S.plan, date)?.record.pain || [];
}

// HEAD-006: report a knock at any time; while one is waiting, what the clinician said.
function headButtons(record, t) {
  if (!formFor("head_knock")) return "";
  const waiting = record?.head?.status === "stop" || L.headPending(sent()).knock;
  return `<section class="card"><h2>Hit your head?${rules(formFor("head_knock").rules)}</h2>
    <p class="small muted">Any knock that leaves you with symptoms, or that you or a coach wonder about: report it now, even mid-class.</p>
    <button class="btn big" data-a="checkin" data-op="head_knock" data-date="${esc(t)}">Report a knock to the head</button>
    ${waiting ? `<button class="btn big primary" data-a="checkin" data-op="head_answer" data-date="${esc(t)}">Record what the clinician said</button>` : ""}
  </section>`;
}

export function viewCheckin() {
  const t = today();
  const day = L.dayOf(S.plan, t);
  // Only what the plan still asks and you haven't sent is highlighted.
  const prompts = (day?.record.prompts || []).filter((p) => !L.promptAnswered(p, t, sent()));
  const shiftPrompt = prompts.find((p) => p.kind === "shift_checkin");
  const lastShift = L.lastShift(t, store.get("duty", []), shiftPrompt);
  const reqs = [...requests()].reverse();
  return `<section class="card"><h2>Check in</h2>
      <button class="btn big ${prompts.some((p) => p.kind === "morning_checkin") ? "primary" : ""}" data-a="checkin" data-op="morning_checkin" data-date="${esc(t)}">How I slept and feel this morning</button>
      <button class="btn big ${shiftPrompt ? "primary" : ""}" data-a="checkin" data-op="shift_checkin" data-date="${esc(lastShift)}">Log the shift on ${esc(L.fmtDate(lastShift))}</button>
      ${formFor("dexa") ? `<button class="btn" data-a="checkin" data-op="dexa" data-date="${esc(t)}">Enter a DEXA scan</button>` : ""}
      ${sent().length ? `<p class="small muted">${sent().length} sent; your plan updates once the coach reads ${sent().length > 1 ? "them" : "it"}, usually within a few minutes.</p>` : ""}
    </section>
    ${headButtons(day?.record, t)}
    ${healthCard()}
    <section class="card"><h2>Tell the coach</h2>
      <p class="small muted">Write it the way you'd say it ("8 calls, 20 min CPR, slept maybe 3 h"). The coach turns it into check-ins for you to confirm; nothing changes until you do.</p>
      <textarea class="note" id="free-text" data-in="free-text" rows="3" placeholder="What happened?">${esc(S.freeText)}</textarea>
      <button class="btn primary" data-a="send-text">Send</button>
    </section>
    ${reqs.map(requestCard).join("")}`;
}

function valueList(op) {
  const form = formFor(op.op);
  return (form?.fields || []).filter((f) => op[f.key] != null).map((f) => {
    let v = op[f.key];
    if (f.kind === "choice") v = f.choice_labels[f.choices.indexOf(v)] || v;
    if (f.kind === "spots") v = L.spotsSummary(f, v);
    return `<li>${esc(f.label)}: <b>${esc(v)}</b></li>`;
  }).join("");
}

function requestCard(r) {
  const res = r.response;
  const head = `<p class="small muted">${esc(L.fmtDate(r.date))}: "${esc(r.text)}"</p>`;
  if (!res) {
    return `<section class="card">${head}<p>Waiting for the coach to read it, usually a few minutes.</p>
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
  pick(d, el) {   // a second tap on the same number takes the answer back
    const form = el.closest("form");
    const input = form.querySelector(`input[name="${d.k}"]`);
    const off = el.classList.contains("on");
    input.value = off ? "" : d.v;
    el.parentElement.querySelectorAll(".dot").forEach((b) => b.classList.toggle("on", !off && b === el));
  },
  "submit-checkin"(d, el) {
    const formEl = el.closest("form");
    const op = formEl.dataset.op;
    const values = formValues(formEl, formFor(op));
    const date = values.__date;
    delete values.__date;
    const { op: built, problems } = L.checkinOp(formFor(op), values, date);
    if (!date) problems.unshift("Pick the date");
    if (problems.length) { formEl.querySelector("#form-problems").textContent = problems.join(" · "); return; }
    sendOps([built]);
    if (formEl.dataset.req) markHandled(formEl.dataset.req, [op]);
    closeSheet();
    if (op === "head_knock") {   // straight to what matters: the stop and the signs to watch for
      S.tab = "today";
      window.scrollTo(0, 0);
    }
    flash("Sent. Your plan updates once the coach reads it, usually within a few minutes.");
  },
  "send-text"() {
    const box = document.getElementById("free-text");
    const text = box?.value.trim();
    if (!text) return;
    ask(text);
    S.freeText = "";
    store.set("freeText", null);
    flash("Sent to the coach. Its answer shows here in a few minutes.");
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
    flash("Confirmed. Your plan updates once the coach reads it, usually within a few minutes.");
  },
  finish(d) {
    const r = requests().find((x) => x.id === d.id);
    const p = r?.response?.proposals?.find((x) => x.op.op === d.op);
    if (!p) return;
    openForm(p.op.op, p.op.shift_date || p.op.date, p.op, d.id);
  },
  close() { closeSheet(); },
  "in:free-text"(v) { S.freeText = v; store.set("freeText", v); },
  "spot-add"(d, el) { addSpot(el); },
  "spot-same"(d, el) {
    const box = el.closest(".spots");
    const f = spotsField(el.closest("form").dataset.op, d.k);
    const have = new Set([...box.querySelectorAll(".spot select")].map((s) => s.value));
    const region = f.fields[0].key;
    const date = el.closest("form").querySelector('input[name="__date"]').value;
    for (const p of standingSpots(date)) if (!have.has(p.region) && !addSpot(el, { [region]: p.region })) break;
  },
  "spot-none"(d, el) {
    const box = el.closest(".spots");
    box.querySelector(".spot-list").innerHTML = "";
    setSpotsState(box, "none");
  },
  "spot-remove"(d, el) {
    const box = el.closest(".spots");
    el.closest(".spot").remove();
    if (!box.querySelector(".spot")) setSpotsState(box, "");
  },
});
