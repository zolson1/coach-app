// Pure logic for the v2 app: no DOM, no storage. Runs in the browser and in node tests.
//
// Every coaching number comes from coach-v2's plan file (out/app/plan.json, version 2): the loads and
// warm-ups in each run block, and the runner's rules in plan.runner (STR-010's cuts and rests, STR-003's
// rounding, the plates on hand). This file only executes them; it holds no rule of its own.

export const PLAN_VERSION = 2;

// ------------------------------------------------------------------ dates
export function localISO(d = new Date()) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}

export function addDays(iso, n) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function fmtDate(iso) {
  const d = new Date(iso + "T12:00:00");
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

// A date that may be in another year: the year shows when it isn't today's.
export function fmtDay(iso, today) {
  return iso.slice(0, 4) === today.slice(0, 4) ? fmtDate(iso) : `${fmtDate(iso)}, ${iso.slice(0, 4)}`;
}

export function fmtClock(s) {
  const neg = s < 0;
  s = Math.abs(Math.round(s));
  const m = Math.floor(s / 60), r = s % 60;
  return `${neg ? "-" : ""}${m}:${String(r).padStart(2, "0")}`;
}

// ------------------------------------------------------------------ the plan file
// What the app can do with a plan: "ok", or why it can't show it.
export function planProblem(plan) {
  if (!plan || typeof plan !== "object") return "No plan yet.";
  if (plan.version !== PLAN_VERSION) return `This app reads plan version ${PLAN_VERSION}; the file says ${plan.version ?? "none"}. The coach is updating.`;
  if (!Array.isArray(plan.days) || !plan.days.length) return "The plan has no days.";
  return null;
}

export function dayOf(plan, date) {
  return plan?.days?.find((d) => d.record.date === date) || null;
}

// How old the plan is, for the banner: "today", or the plan's date when the morning run hasn't run yet.
export function freshness(plan, today) {
  if (!plan) return { stale: true, text: "No plan loaded." };
  if (plan.date === today) return { stale: false, text: "" };
  const day = dayOf(plan, today);
  return {
    stale: true,
    text: day
      ? `The coach hasn't run today yet: this is the plan from ${fmtDate(plan.date)}, without this morning's readings.`
      : `The plan is from ${fmtDate(plan.date)} and doesn't reach today. Refresh, or wait for the coach's next run.`,
  };
}

export function runFor(day, sessionKey) {
  return day?.runs?.find((r) => r.session === sessionKey) || null;
}

export function runByKey(plan, key) {
  for (const d of plan?.days || []) for (const r of d.runs || []) if (r.key === key) return r;
  return null;
}

// A [low, high] pair as text: one value when both ends match.
export function rng(pair, unit = "") {
  if (pair == null) return "";
  const [lo, hi] = pair;
  const n = (x) => (typeof x === "number" ? Number(x.toFixed(2)).toLocaleString("en-US") : x);
  return `${n(lo)}${lo === hi ? "" : `–${n(hi)}`}${unit}`;
}

// ------------------------------------------------------------------ the Food tab
// Tick or untick one line of a prep (its shopping, its steps), keeping only the preps the plan still shows.
export function tick(ticks, date, key, dates) {
  const mine = ticks[date] || [];
  const next = { ...ticks, [date]: mine.includes(key) ? mine.filter((k) => k !== key) : [...mine, key] };
  return Object.fromEntries(Object.entries(next).filter(([d]) => d === date || dates.includes(d)));
}

// ------------------------------------------------------------------ plates
// Plates per side for a bar load, greedy from the heaviest plate on hand (plan.runner.plates_lb).
export function plates(total, bar, available) {
  if (!(total > bar)) return { perSide: [], remainder: 0 };
  let side = (total - bar) / 2;
  const out = [];
  for (const p of [...available].sort((a, b) => b - a)) {
    while (side + 1e-9 >= p) {
      out.push(p);
      side -= p;
    }
  }
  return { perSide: out, remainder: Math.round(side * 2 * 10) / 10 };
}

// What to put on the bar, for a block (its bar comes from the profile through the plan).
export function platesText(load, block, runner) {
  if (block.load_mode === "added") return load > 0 ? `+${load} lb on the belt` : "bodyweight";
  const bar = block.bar;
  if (!bar) return "";
  if (load <= bar.lb) return `empty ${bar.name.replaceAll("_", " ")}`;
  const { perSide, remainder } = plates(load, bar.lb, runner.plates_lb);
  const txt = perSide.length ? `${perSide.join(" + ")} / side` : "";
  return remainder ? `${txt} (${remainder} lb short)` : txt;
}

export function loadText(load, block) {
  if (load == null) return block.load_mode === "added" ? "BW" : "by feel";
  if (block.load_mode === "added") return load > 0 ? `+${load} lb` : "BW";
  if (block.load_mode === "each_hand") return `${load} lb each hand`;
  return `${load} lb`;
}

// ------------------------------------------------------------------ STR-010, in the session
export function capFor(block, run) {
  return block.rpe_cap ?? run?.rpe_cap ?? null;
}

// A grind (STR-010): RPE at or over the runner's grind RPE, a rep that slowed, or fewer reps than prescribed.
export function isGrind(entry, runner) {
  return !!entry.slowed || (entry.rpe != null && entry.rpe >= runner.grind_rpe) ||
    (entry.target_reps != null && entry.reps < entry.target_reps);
}

// A cut: pct off, rounded to STR-003's step, always at least one step down; never below the bar (or zero added).
export function cutLoad(load, pct, block, runner) {
  const step = runner.load_round_lb;
  let n = Math.floor((load * (1 - pct / 100)) / step + 0.5) * step;
  if (n >= load) n = load - step;
  const floor = block.load_mode === "added" ? 0 : block.bar?.lb ?? 0;
  return Math.max(floor, n);
}

// After a work set: the next sets' load, whether the lift ends, and the rest. Never adds load (STR-010:
// the training max moves only between blocks, STR-004).
export function afterWorkSet(block, run, state, entry, runner) {
  const cap = capFor(block, run);
  const res = { newLoad: null, endLift: false, restS: block.rest_s ?? null, reason: null, level: "ok" };
  if (isGrind(entry, runner)) {
    state.grinds = (state.grinds || 0) + 1;
    res.restS = block.rest_s == null ? null : Math.max(block.rest_s, runner.over_cap_rest_s);
    if ((block.power && runner.power_ends_on_grind) || state.grinds >= runner.grinds_end_lift) {
      res.endLift = true;
      res.level = "stop";
      res.reason = block.power
        ? "Speed dropped: that's this lift done for today. Power work stops at the first grind."
        : "Second grind: this lift is done for today. That's the rule, not a failure.";
      return res;
    }
    res.newLoad = cutLoad(entry.load ?? 0, runner.grind_cut_pct, block, runner);
    res.level = "cut";
    res.reason = `That set was a grind${entry.slowed ? " (a rep slowed)" : ""}: the next sets drop to ${loadText(res.newLoad, block)}. One more grind ends the lift.`;
  } else if (cap != null && entry.rpe != null && entry.rpe > cap) {
    res.newLoad = cutLoad(entry.load ?? 0, runner.over_cap_cut_pct, block, runner);
    res.restS = block.rest_s == null ? null : Math.max(block.rest_s, runner.over_cap_rest_s);
    res.level = "cut";
    res.reason = `RPE ${entry.rpe} is over today's cap of ${cap}: the next sets drop to ${loadText(res.newLoad, block)}.`;
  }
  return res;
}

// What the hold clock says out loud: every 5 s, the target, and "time" at the cap.
export function holdCall(e, target, max) {
  if (max && e >= max) return { say: `${max}. Time.`, kind: "max" };
  if (e > 0 && e === target) return { say: `${e}`, kind: "target" };
  if (e > 0 && e % 5 === 0) return { say: `${e}`, kind: "count" };
  return null;
}

// ------------------------------------------------------------------ a session
// The session keeps its own copy of the run, so it can still be finished and saved once the plan has moved on
// (a tone-out, OCC-002: the session just ends, and what was logged still counts).
export function startSession(run, now = new Date()) {
  return {
    key: run.key,
    run: JSON.parse(JSON.stringify(run)),
    session: run.session,
    date: run.date,
    title: run.title,
    started: now.toISOString(),
    idx: 0,
    blocks: run.blocks.map((b) => ({
      id: b.id,
      warm: b.warmups.map(() => false),
      load: b.load_lb ? b.load_lb[0] : null,     // the work load: the prescription's low end, lowered by cuts
      sets: [],                                   // logged sets: { type, load, reps, target_reps, rpe, slowed, seconds, at }
      grinds: 0,
      ended: false,
      note: null,
    })),
  };
}

export function workSets(s) {
  return s.sets.filter((x) => x.type === "work");
}

export function blockDone(block, s) {
  return s.ended || workSets(s).length >= block.sets[1];
}

// Take back the last set of a hold or a ticked exercise (a timer started too early, a Done tapped by mistake), so
// it can be done again. A one-sided hold waiting for its second side (`half`) takes back the first side. Not for
// lifts: their sets have already changed the load (STR-010).
export function canUndo(block, s) {
  return block.type !== "lift" && (s.half != null || workSets(s).length > 0);
}
export function undoSet(run, active, i) {
  const s = active.blocks[i];
  if (!canUndo(run.blocks[i], s)) return;
  if (s.half != null) s.half = null; else s.sets.pop();
  s.ended = false;
}

export function sessionStatus(run, active) {
  const done = run.blocks.every((b, i) => blockDone(b, active.blocks[i]));
  const any = active.blocks.some((s) => s.sets.length);
  return done ? "done" : any ? "partial" : "empty";
}

// A session is done once this phone finished it (its key in `finished`) or the coach has read its log (plan.ingested).
export function sessionDone(run, finished = [], plan = null) {
  return finished.includes(run.key) || (plan?.ingested || []).includes(`${run.date}-${run.session}`);
}

// An unfinished session from an earlier day: it doesn't open by itself, it waits on Today to be saved or discarded.
export function staleSession(active, today) {
  return !!active && !!active.date && active.date < today;
}

// Log a work set on a block and apply STR-010. Returns afterWorkSet's result (null for a hold or a ticked set).
export function logWork(run, active, i, entry, runner, now = new Date()) {
  const block = run.blocks[i], s = active.blocks[i];
  const target = block.reps ? block.reps[0] : null;
  const set = { type: "work", load: entry.load ?? s.load, reps: entry.reps ?? null, target_reps: entry.target_reps ?? target,
    rpe: entry.rpe ?? null, slowed: !!entry.slowed, seconds: entry.seconds ?? null, at: now.toISOString() };
  s.sets.push(set);
  if (block.type !== "lift") return null;
  if (s.load == null && set.load != null) s.load = set.load;   // a load by feel: the next set starts from this one
  const res = afterWorkSet(block, run, s, set, runner);
  if (res.newLoad != null) s.load = res.newLoad;
  if (res.endLift) s.ended = true;
  if (res.reason) s.note = res.reason;
  return res;
}

// Log a hold. A one-sided one (per_side) is a set once both sides are held: the first side waits in `half`, and the
// set's time is the shorter of the two.
export function logHold(run, active, i, seconds, runner, now = new Date()) {
  const s = active.blocks[i];
  if (run.blocks[i].per_side && s.half == null) { s.half = seconds; return; }
  const held = s.half == null ? seconds : Math.min(s.half, seconds);
  s.half = null;
  logWork(run, active, i, { seconds: held }, runner, now);
}

// An exercise's form cues (STR-002 how), from the day's run: the decision record doesn't repeat them.
export function howOf(run, exercise) {
  return run?.blocks.find((b) => b.id === exercise)?.how || null;
}

// The session log coach-v2 reads (coach.ingest.checkin.session_log, schema v 1), with v2's exercise keys.
export function buildLog(run, active, now = new Date()) {
  const lifts = [], holds = [], items = [];
  run.blocks.forEach((b, i) => {
    const s = active.blocks[i];
    if (!s.sets.length && !s.warm.some(Boolean)) return;
    if (b.type === "lift") {
      const warm = b.warmups.map((w, j) => (s.warm[j]
        ? { type: "warmup", load: w.bar ? (b.load_mode === "added" ? 0 : b.bar?.lb ?? 0) : w.load_lb, reps: w.reps }
        : null)).filter(Boolean);
      lifts.push({
        lift: b.id, block_id: b.id, tm: b.tm_lb, pct: b.pct_tm ? b.pct_tm[0] / 100 : null, cap: capFor(b, run),
        load_mode: b.load_mode, bodyweight: b.load_mode === "added" ? b.bodyweight_lb : null,
        ended_early: s.ended && workSets(s).length < b.sets[1],
        sets: [...warm, ...workSets(s).map((x) => ({ type: "work", load: x.load ?? 0, reps: x.reps ?? 0,
          target_reps: x.target_reps, rpe: x.rpe, slowed: x.slowed || undefined, at: x.at }))],
        note: null,
      });
    } else if (b.type === "hold") {
      holds.push({ id: b.id, sets: workSets(s).map((x) => ({ seconds: x.seconds, at: x.at })) });
    } else {
      items.push({ id: b.id, sets: workSets(s).map((x) => ({ reps: x.reps, at: x.at })) });
    }
  });
  const status = sessionStatus(run, active);
  return {
    v: 1,
    id: `${run.date}-${run.session}`,
    key: run.session,
    kind: "strength",
    date: run.date,
    started: active.started,
    finished: now.toISOString(),
    status: status === "done" ? "done" : "partial",
    lifts,
    holds,
    sets_items: items,
    app: "coach-app/v2",
  };
}

// ------------------------------------------------------------------ check-ins
// A check-in op from a form in the plan (plan.checkins) and the answers. The fields and scales are the
// rules' (LOAD-004, RDY-003, RDY-007, RDY-008, INJ-001); this only checks what the form says and builds the op.
//
// A value is a string from an input, a list (a ``choices`` field: the picks; a ``spots`` field: one object of
// sub-answers per entry) or a boolean (``yesno``). null or "" means not answered. A ``spots`` field answered with
// an empty list says "none" (INJ-001: nothing hurts).
const OPTIONAL_KINDS = new Set(["choices", "yesno"]); // inside a spot: no pick is an answer (no red flags, not cleared)

const isDate = (v) => {
  const d = new Date(`${v}T12:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

function fieldValue(f, v) {
  if (f.kind === "choice") return f.choices.includes(v) ? { value: v } : { value: v, problem: "pick one" };
  if (f.kind === "choices") {
    const picks = Array.isArray(v) ? v : [v];
    return picks.every((x) => f.choices.includes(x)) ? { value: [...new Set(picks)] } : { value: picks, problem: "pick from the list" };
  }
  if (f.kind === "yesno") return { value: v === true || v === "yes" || v === "on" };
  if (f.kind === "spots") return spotsValue(f, v);
  if (f.kind === "date") return isDate(v) ? { value: v } : { value: v, problem: "a date" };
  const n = Number(v);
  if (!Number.isFinite(n)) return { problem: "a number" };
  if (f.kind !== "hours" && f.kind !== "decimal" && !Number.isInteger(n)) return { value: n, problem: "a whole number" };
  if (f.kind === "hours" && (n < 0 || n > 24)) return { value: n, problem: "0 to 24" };
  if (f.kind !== "hours" && n < 0) return { value: n, problem: "0 or more" };
  if (f.scale && (n < f.scale.low || n > f.scale.high)) return { value: n, problem: `${f.scale.low} to ${f.scale.high}` };
  return { value: n };
}

// INJ-001's sore spots: up to max_items entries, each with its own fields; the first field names the entry
// (the region), so it can't come twice.
function spotsValue(f, v) {
  if (!Array.isArray(v)) return { problem: "a list" };
  const problems = [];
  if (f.max_items != null && v.length > f.max_items) problems.push(`${f.max_items} at most`);
  const out = v.map((entry, i) => {
    const item = {};
    for (const sub of f.fields) {
      let x = entry?.[sub.key];
      if (x === "" || x === undefined) x = null;
      if (x == null || (Array.isArray(x) && !x.length)) {
        if (!OPTIONAL_KINDS.has(sub.kind)) problems.push(`spot ${i + 1}, ${sub.label}: needed`);
        else item[sub.key] = sub.kind === "choices" ? [] : false;
        continue;
      }
      const r = fieldValue(sub, x);
      if (r.problem) problems.push(`spot ${i + 1}, ${sub.label}: ${r.problem}`);
      item[sub.key] = r.value;
    }
    // INJ-003: a spot cleared by a clinician carries no red flag of its own (coach-v2 refuses the pair).
    if (item.cleared === true && item.red_flags?.length) problems.push(`spot ${i + 1}: a red flag and cleared, pick one`);
    return item;
  });
  const first = f.fields[0]?.key;
  const names = out.map((x) => x[first]).filter((x) => x != null);
  const twice = names.filter((x, i) => names.indexOf(x) !== i);
  if (twice.length) problems.push(`${labelOf(f.fields[0], twice[0])} more than once`);
  return { value: out, problem: problems.length ? problems.join("; ") : undefined };
}

function labelOf(f, v) {
  const i = f?.choices?.indexOf(v) ?? -1;
  return i >= 0 ? f.choice_labels?.[i] || v : String(v);
}

// Forms the coach can't use half-filled: a shift's facts (LOAD-004) and a DEXA scan's two numbers (BC-004).
const ALL_NEEDED = new Set(["shift_checkin", "dexa"]);

export function checkinOp(form, values, date) {
  const op = { op: form.op, [form.op === "shift_checkin" ? "shift_date" : "date"]: date };
  const problems = [];
  if (form.op === "head_answer") return headAnswer(form, values, op);
  for (const f of form.fields) {
    let v = values[f.key];
    if (v === "" || v === undefined) v = null;
    if (v == null) {
      if (ALL_NEEDED.has(form.op)) problems.push(`${f.label}: needed`);
      continue;
    }
    const r = fieldValue(f, v);
    if (r.problem) problems.push(`${f.label}: ${r.problem}`);
    if (r.value !== undefined) op[f.key] = r.value;
  }
  if (form.op === "morning_checkin" && Object.keys(op).length <= 2) problems.push("Answer at least one question");
  return { op, problems };
}

// HEAD-006's clinician's answer. "Not a concussion" needs nothing more; "cleared" needs every date and count, because
// they decide how long contact to the head stays off. What doesn't apply isn't sent.
function headAnswer(form, values, op) {
  const problems = [];
  const outcome = form.fields.find((f) => f.key === "outcome");
  const fields = values.outcome === "cleared" ? form.fields : [outcome];
  for (const f of fields) {
    const v = values[f.key];
    if (v == null || v === "") { problems.push(`${f.label}: needed`); continue; }
    const r = fieldValue(f, v);
    if (r.problem) problems.push(`${f.label}: ${r.problem}`);
    else op[f.key] = r.value;
  }
  if (op.symptoms_ended > op.date) problems.push("Your symptoms can't have ended after the day you were cleared");
  return { op, problems };
}

// A knock to the head sent but not yet read by the coach: the stop shows at once, not at the next plan. A clinician's
// answer sent after it isn't acted on here: the plan's stop stays up until the coach has read the answer.
export function headPending(batches = []) {
  const ops = batches.flatMap((b) => b.ops || []).filter((o) => o.op === "head_knock" || o.op === "head_answer");
  const last = ops.at(-1);
  return { knock: ops.filter((o) => o.op === "head_knock").at(-1) || null,
    answered: last?.op === "head_answer" ? last : null };   // a knock after the answer waits for its own
}

// A spots answer in a line ("Knee 4/10, Low back 3/10, red flag"; "none"), for the proposal card and the form.
export function spotsSummary(f, spots) {
  if (!spots?.length) return "none";
  const [name, ...rest] = f.fields;
  return spots.map((s) => {
    const bits = [labelOf(name, s[name.key])];
    for (const sub of rest) {
      const x = s[sub.key];
      if (sub.kind === "scale" && x != null) bits[0] += ` ${x}/${sub.scale.high}`;
      if (sub.kind === "choices" && x?.length) bits.push(x.map((c) => labelOf(sub, c).toLowerCase()).join(", "));
      if (sub.kind === "yesno" && x === true) bits.push(sub.label.toLowerCase());
    }
    return bits.join(": ");
  }).join("; ");
}

// The days the plan has you on duty, remembered from every plan this phone has read (newest last, `keep` at most),
// so the shift check-in can offer the last shift even when it's no longer in the plan.
export function dutyDates(plan, known = [], keep = 60) {
  const mine = (plan?.days || []).filter((d) => d.record.on_duty).map((d) => d.record.date);
  return [...new Set([...known, ...mine])].sort().slice(-keep);
}

// The shift a shift check-in is about, by default: the one the plan asks about, else the last day on duty before
// today, else yesterday.
export function lastShift(today, duty = [], prompt = null) {
  if (prompt?.shift_date) return prompt.shift_date;
  return [...duty].filter((d) => d < today).sort().at(-1) || addDays(today, -1);
}

// Whether a check-in the plan asks for (a record's prompt) is already in a batch sent but not yet read.
export function promptAnswered(prompt, date, batches = []) {
  const want = prompt.kind === "shift_checkin" ? ["shift_date", prompt.shift_date] : ["date", date];
  return batches.some((b) => (b.ops || []).some((o) => o.op === prompt.kind && o[want[0]] === want[1]));
}

// ------------------------------------------------------------------ health checks (TEST-002)
// plan.health_checks with what you've sent since on top (coach-v2 applies the ops in the same order). A check you've
// changed is ``pending`` until a plan lists its batch. A plan from before the list has none.
export function healthList(plan, batches = []) {
  const ops = batches.flatMap((b) => b.ops || []);
  return (plan?.health_checks || []).map((h) => {
    const out = { ...h, today: plan.date, pending: null };
    for (const o of ops) {
      if (o.op === "dexa" && h.key === "dexa") {
        Object.assign(out, { pending: "done", last: later(out.last, o.date) });
        continue;
      }
      if (o.op !== "health_check" || o.check !== h.key) continue;
      out.pending = o.status;
      if (o.status === "booked") Object.assign(out, { booked: o.date, times: o.times || null });
      if (o.status === "cancelled" && out.booked === o.date) Object.assign(out, { booked: null, times: null });
      if (o.status === "done") out.last = later(out.last, o.date);
      if (o.status === "not_done" && out.last === o.date) out.last = null;   // the coach knows the one before it
    }
    if (out.booked && out.last && out.last >= out.booked) Object.assign(out, { booked: null, times: null });
    return out;
  });
}

const later = (a, b) => (a && a > b ? a : b);

// A check's name without its detail ("Blood work: the panel (…)" is "Blood work"), for a small button.
export const healthShort = (name) => name.split(/[:(]/)[0].trim();

// Where a check stands, in a line.
export function healthStatus(h) {
  const day = (iso) => fmtDay(iso, h.today);
  if (h.pending === "cancelled") return "Sent ✓ Appointment cancelled";
  if (h.pending === "not_done") return "Sent ✓ Date removed";
  if (h.pending === "done") return `Sent ✓ Done ${day(h.last)}`;
  const booked = h.booked ? `Booked ${day(h.booked)}${h.times ? `, ${h.times[0]}–${h.times[1]}` : ""}` : "";
  if (h.pending === "booked" && booked) return `Sent ✓ ${booked}`;
  if (booked) return booked;
  const last = h.last ? `last ${day(h.last)}` : "none on record";
  if (h.overdue) return `Overdue · ${last}`;
  return h.next ? `Next around ${day(h.next)} · ${last}` : `Nothing due in the next year · ${last}`;
}

// The op for a check marked booked or done. Appointments are today or later, done dates today or earlier.
export function healthOp(h, values, today) {
  const { status, date } = values;
  const op = { op: "health_check", check: h.key, status, date };
  const problems = [];
  if (!isDate(date || "")) problems.push("Pick the date");
  else if (status === "booked" && date < today) problems.push("That day has passed: mark it done instead");
  else if (status === "done" && date > today) problems.push("That day is still to come: mark it booked instead");
  if (status === "booked" && (values.from || values.to)) {
    if (!values.from || !values.to) problems.push("Give both times, or neither");
    else if (values.from >= values.to) problems.push("It has to end after it starts");
    else op.times = [values.from, values.to];
  }
  return { op, problems };
}

export function opBatch(ops, now = new Date(), rand = Math.random) {
  const at = now.toISOString();
  const id = `${at.slice(0, 19).replaceAll(":", "-")}-${rand().toString(36).slice(2, 8)}`;
  return { id, at, ops };
}

// A proposal from the coach (out/app/responses/<id>.json, coach.proposals): the ops you can confirm as they are,
// and the ones to finish in the form first.
export function proposalOps(response) {
  const ready = [], toFinish = [];
  for (const p of response?.proposals || []) (p.complete ? ready : toFinish).push(p);
  return { ready: ready.map((p) => p.op), toFinish };
}

// The check-ins sent but not yet read by the coach: a batch stays pending until plan.applied_ops lists it.
// ------------------------------------------------------------------ last night from Oura (RDY-008)
// Oura only has a night once its phone app has been opened, and the coach reads Oura on its own runs. Today's button
// sends this op; the run it starts fetches the ring, even when the plan already shows a night (a mid-night sync can
// send half of one).
export const PULL_OURA = "pull_oura";

// You've asked for `date`'s night and the coach hasn't read the ask yet.
export function ouraAsked(batches, date) {
  return (batches || []).some((b) => (b.ops || []).some((o) => o.op === PULL_OURA && o.date === date));
}

export function pendingBatches(sent, plan) {
  const applied = new Set(plan?.applied_ops || []);
  return (sent || []).filter((b) => !applied.has(b.id));
}

// ------------------------------------------------------------------ the skill log (SKL-004, SKL-010)
// SKL-010 comes in the plan (plan.skill: how many focus problems a block holds, the score scale and its words, the
// film note's counts, the text limit) and each day's log in its record (record.skill: the block's problems, their
// scores and trend, today's focus). These build the three ops coach.ingest.skill reads, and fold in what you've
// sent that the coach hasn't read yet, so a class can be logged against problems you set an hour ago.

export const SKILL_OPS = ["skill_focus", "class_log", "film_note", "video_log"];
const ID_MAX = 40; // coach.schema.skill's problem id: lower-case letters, digits and dashes, up to 40 characters

// The skill ops in batches sent but not yet read (pendingBatches), oldest first.
export function pendingSkillOps(batches) {
  return (batches || []).flatMap((b) => (b.ops || []).filter((o) => SKILL_OPS.includes(o.op)));
}

// The skill log as the Skill tab shows it on `date`: the record's, with a focus you've sent since in its place.
// A sent focus counts for the day's block when it is dated on or before the day and the plan puts its date in
// the same block. Its problems keep the scores the record holds for the same ids.
export function skillView(plan, date, pending = []) {
  const day = dayOf(plan, date) || plan?.days?.[0];
  const k = day?.record?.skill;
  if (!k) return null;
  const blockOf = (d) => dayOf(plan, d)?.record?.skill?.block;
  const sent = pending.filter((o) => o.op === "skill_focus" && o.date <= day.record.date && blockOf(o.date) === k.block).at(-1);
  if (!sent) return { ...k, date: day.record.date, pendingFocus: false };
  const problems = sent.problems.map((p) => {
    const known = k.problems.find((x) => x.id === p.id);
    const step = (k.suggested || []).find((x) => x.id === p.id); // the path's words (SKL-011), until the coach's own
    return known ? { ...known, name: p.name } : { id: p.id, name: p.name, scores: [], mean: null, recent_mean: null,
      trend: null, earlier_mean: null, later_mean: null, film: null, win: step?.win ?? null, watch: step?.watch ?? null };
  });
  const focus = problems.find((p) => p.id === k.focus) || null;
  return { ...k, date: day.record.date, problems, focus: focus?.id ?? null, focus_name: focus?.name ?? null,
    focus_why: focus ? k.focus_why : null, pendingFocus: true };
}

// What the focus sheet starts from: this block's problems, else the path's suggestions (SKL-011), else last block's.
export function focusSeed(k) {
  return [k.problems, k.suggested || [], k.previous].find((x) => x.length) || [];
}

// A problem id from its name: "p-" and a slug, plus a few random characters so two blocks' problems never clash.
export function problemId(name, rand = Math.random) {
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24).replace(/-+$/, "");
  const tail = rand().toString(36).slice(2, 6) || "0";
  return `p-${slug ? `${slug}-` : ""}${tail}`.slice(0, ID_MAX);
}

const tooLong = (form, label, text) => (text && text.length > form.text_max_chars ? [`${label}: ${form.text_max_chars} characters at most`] : []);
const clean = (x) => String(x ?? "").trim();

// The block's focus problems (skill_focus). `entries` are the form's fields: { name, id } where id is the problem
// the field was filled from (this block's, or last block's to keep it). A field whose text is unchanged keeps its
// id, so its scores carry on; new or changed text is a new problem.
export function focusOp(form, date, entries, rand = Math.random) {
  const problems = [], seen = new Set(), out = [];
  for (const e of entries) {
    const name = clean(e.name);
    if (!name) continue;
    out.push(...tooLong(form, name.slice(0, 20), name));
    const base = e.id && clean(e.from) === name ? e.id : problemId(name, rand);
    let id = base;
    for (let n = 2; seen.has(id); n++) id = `${base.slice(0, ID_MAX - 4)}-${n}`;
    seen.add(id);
    problems.push({ id, name });
  }
  if (!problems.length) out.push("Name at least one problem");
  if (problems.length > form.problems_per_block) out.push(`A block has ${form.problems_per_block} focus problems at most`);
  return { op: { op: "skill_focus", date, problems }, problems: out };
}

// After a class (class_log): a score per focus problem on the plan's scale, and the one leak that kept coming back.
// With the video curriculum in the plan (form.curriculum, SKL-012), also what the class was about: topics and your words.
export function classLogOp(form, date, cls, scores, leak, about = {}) {
  const out = [];
  const name = clean(cls.name);
  if (!name) out.push("Which class?");
  if (!cls.session) out.push(...tooLong(form, "The class", name)); // a planned session's name is the plan's own
  const op = { op: "class_log", date, session: cls.session || null, name, scores: {} };
  for (const [id, raw] of Object.entries(scores || {})) {
    if (raw === "" || raw == null) continue;
    const v = Number(raw);
    if (!Number.isInteger(v) || v < form.scale.low || v > form.scale.high) { out.push(`Scores are ${form.scale.low} to ${form.scale.high}`); continue; }
    op.scores[id] = v;
  }
  const l = clean(leak);
  if (l) op.leak = l;
  out.push(...tooLong(form, "The leak", l));
  const topics = about.topics || [], worked = clean(about.worked), most = form.curriculum?.topics_max;
  if (topics.length) op.topics = topics;
  if (topics.length > most) out.push(`Pick ${most} topics at most`);
  if (worked) op.worked = worked;
  out.push(...tooLong(form, "What you worked on", worked));
  if (!Object.keys(op.scores).length && !l && !topics.length && !worked) out.push("Score a problem, pick a topic or name a leak");
  return { op, problems: out };
}

// A film note (film_note): what you watched, up to the plan's errors and successes, the next constraint.
export function filmNoteOp(form, date, problem, values) {
  const out = [];
  const errors = (values.errors || []).map(clean).filter(Boolean);
  const successes = (values.successes || []).map(clean).filter(Boolean);
  const op = { op: "film_note", date, problem, errors, successes };
  const watched = clean(values.watched), next = clean(values.next);
  if (watched) op.watched = watched;
  if (next) op.next = next;
  if (!problem) out.push("Pick the problem it's about");
  if (errors.length > form.film_errors_max) out.push(`${form.film_errors_max} errors at most`);
  if (successes.length > form.film_successes_max) out.push(`${form.film_successes_max} success${form.film_successes_max === 1 ? "" : "es"} at most`);
  if (!watched && !next && !errors.length && !successes.length) out.push("Write at least one thing you saw");
  for (const [label, text] of [["What you watched", watched], ["The next constraint", next], ...errors.map((e) => ["An error", e]),
    ...successes.map((s) => ["A success", s])]) out.push(...tooLong(form, label, text));
  return { op, problems: out };
}

// ------------------------------------------------------------------ the video curriculum (SKL-012)
// The day's clips come in the record (record.skill.watch), the lessons and topics in plan.skill.curriculum. `did` is
// watched, skipped, undone (takes the day's log back) or how a recall went: lost, partly, got.
export const RECALLS = ["lost", "partly", "got"];

export function videoOp(date, clip, did) {
  return RECALLS.includes(did) ? { op: "video_log", date, clip, did: "recalled", recall: did } : { op: "video_log", date, clip, did };
}

// What you've logged for each clip on `date`: what the coach has read, then what this phone has sent since.
export function videosDone(watch, date, pending = []) {
  const done = Object.fromEntries(watch?.done || []);
  for (const o of pending) {
    if (o.op !== "video_log" || o.date !== date) continue;
    if (o.did === "undone") delete done[o.clip];
    else done[o.clip] = o.recall || o.did;
  }
  return done;
}

// How far along one lesson is: "2 of 5 watched, 1 learned".
export function lessonText(lesson, done = {}) {
  const state = (c) => (done[c.id] === "skipped" ? "skipped" : done[c.id] && c.state === "new" ? "learning" : c.state);
  const count = (s) => lesson.clips.filter((c) => state(c) === s).length;
  const learned = count("learned"), seen = count("learning") + learned, skipped = count("skipped");
  return [`${seen} of ${lesson.clips.length} watched`, learned ? `${learned} learned` : "", skipped ? `${skipped} skipped` : ""].filter(Boolean).join(", ");
}

// A focus problem's block in words: "average 2.8 (4 logged) · up, 2 → 3.5". Every number is the record's.
export function trendText(p, k) {
  if (!p.scores?.length) return "no score yet this block";
  const base = `average ${p.mean} (${p.scores.length} logged)`;
  if (p.trend) return `${base} · ${p.trend}, ${p.earlier_mean} → ${p.later_mean}`;
  return `${base} · a trend from ${k.trend_min_scores} scores`;
}

// Leaks to offer as you type, so the same leak is written the same way and counts as recurring.
export function leakSuggestions(k, pending = []) {
  const out = [k?.leak?.text, k?.last_leak?.text, ...pending.filter((o) => o.op === "class_log").map((o) => o.leak)];
  return [...new Set(out.filter(Boolean))];
}

// ------------------------------------------------------------------ module steps
// The on-shift modules (OCC-006 M3–M11) and the daily mobility (MOB-001) come as steps in each session of the
// day's record (session.steps): the drill, how to do it and its dose, all from coach-v2's rules (coach.modules).
// This lays a step out as the pieces the guided runner times; it adds no coaching number of its own.
const SEC_PER_MIN = 60;   // a unit, for the words

export function durText(s) {
  return s >= SEC_PER_MIN && s % SEC_PER_MIN === 0 ? `${s / SEC_PER_MIN} min` : `${s} s`;
}

function secondsText([lo, hi]) {
  if (lo === hi) return durText(lo);
  const minutes = lo >= SEC_PER_MIN && lo % SEC_PER_MIN === 0 && hi % SEC_PER_MIN === 0;
  return minutes ? `${lo / SEC_PER_MIN}–${hi / SEC_PER_MIN} min` : `${lo}–${hi} s`;
}

const LEFT_RIGHT = ["left", "right"];
const isLeftRight = (sides) => sides.length === LEFT_RIGHT.length && LEFT_RIGHT.every((x) => sides.includes(x));

// "a side" for left and right; "each way (front, back, left, right)" for more.
export function sidesText(sides) {
  if (!sides?.length) return "";
  return isLeftRight(sides) ? "a side" : `each way (${sides.join(", ")})`;
}

// A side as the runner says it: "right side", "back".
export function sideName(side) {
  return LEFT_RIGHT.includes(side) ? `${side} side` : side;
}

// A step's dose in words: "8 reps", "2 × 25", "4 × 30–45 s, about 70% effort, 45 s rest".
export function stepDose(st) {
  const each = st.reps != null ? `${st.reps}` : st.seconds ? secondsText(st.seconds) : "";
  let t = st.sets > 1 && each ? `${st.sets} × ${each}` : st.reps != null ? `${st.reps} reps` : each;
  const sides = sidesText(st.sides);
  if (sides) t = t ? `${t} ${sides}` : sides;
  const bits = [];
  if (st.effort_pct) bits.push(`about ${rng(st.effort_pct)}% effort`);
  if (st.rpe_max != null) bits.push(`RPE ${st.rpe_max} or less`);
  if (st.rest_s) bits.push(`${durText(st.rest_s)} rest`);
  if (st.hr_bpm) bits.push(`${rng(st.hr_bpm)} bpm`);
  if (st.pace) bits.push(`in ${st.pace.inhale_s} s, top up ${st.pace.top_up_s} s, out ${st.pace.exhale_s} s`);
  return [t, ...bits].filter(Boolean).join(", ");
}

// A set's focus: one prompt per set (the imagery's problems, the shadowboxing rounds), or one for all of them.
export function setPrompt(st, n) {
  const p = st.prompts || [];
  if (p.length === st.sets) return p[n - 1];
  return p.length === 1 ? p[0] : null;
}

// The pieces the runner goes through, in order, as coach.modules plans them (ModuleStep.planned_s): each set's
// work, one piece per side with a switch of switch_s between sides, and rest_s between sets. A timed piece with a
// range ("30–45 s") counts up to the low end and stops at the high end; a reps set is one piece, both sides.
export function segments(st) {
  const out = [];
  const sides = st.sides?.length ? st.sides : [null];
  for (let n = 1; n <= st.sets; n++) {
    if (n > 1 && st.rest_s) out.push({ kind: "rest", set: n, secs: st.rest_s });
    const prompt = setPrompt(st, n);
    if (!st.seconds) {
      out.push({ kind: "reps", set: n, reps: st.reps, sides: st.sides || [], prompt });
      continue;
    }
    const [lo, hi] = st.seconds;
    sides.forEach((side, i) => {
      if (i > 0 && st.switch_s) out.push({ kind: "switch", set: n, side, secs: st.switch_s });
      out.push({ kind: "work", set: n, side, secs: lo, max: hi > lo ? hi : null, prompt });
    });
  }
  return out;
}

const WORK = new Set(["work", "reps"]);
export const isWork = (seg) => WORK.has(seg?.kind);

// Sets with every piece done, from the indexes of the pieces done.
export function setsDone(st, done = []) {
  const segs = segments(st);
  let n = 0;
  for (let set = 1; set <= st.sets; set++) {
    const mine = segs.map((s, i) => [s, i]).filter(([s]) => s.set === set && isWork(s));
    if (mine.length && mine.every(([, i]) => done.includes(i))) n += 1;
  }
  return n;
}

// The guided run of one session with steps, kept on the phone until it's finished.
// Like startSession, it keeps its own copy of the session, so a module cut short by a call (OCC-002) can still be
// saved once the plan has moved past its day.
export function guideStart(day, session, now = new Date()) {
  return { key: `${day.record.date}:${session.key}`, date: day.record.date, session: session.key, title: session.name,
    kind: session.kind, started: now.toISOString(), idx: 0, seg: 0, done: {}, held: {},
    copy: JSON.parse(JSON.stringify(session)) };
}

export function guideSession(plan, g) {
  return dayOf(plan, g?.date)?.record.sessions.find((s) => s.key === g.session && s.steps?.length) || g?.copy || null;
}

// Move on one piece. ok: the piece was done (not skipped); held: the seconds a count-up hold was held.
// Returns what comes next: the next piece of this step, { stepDone: true } at the end of the step, or
// { finished: true } after the last step.
export function guideNext(steps, g, { ok = true, held = null } = {}) {
  const st = steps[g.idx];
  if (!st) return { finished: true };
  const segs = segments(st);
  if (ok && isWork(segs[g.seg])) {
    g.done[st.key] = [...new Set([...(g.done[st.key] || []), g.seg])];
    if (held != null) g.held[st.key] = [...(g.held[st.key] || []), Math.round(held)];
  }
  g.seg += 1;
  if (g.seg < segs.length) return { seg: segs[g.seg] };
  return guideJump(steps, g, g.idx + 1);
}

// Go to step i (or the next step not yet done after it); its first piece.
export function guideJump(steps, g, i) {
  g.idx = Math.min(Math.max(i, 0), steps.length);
  g.seg = 0;
  if (g.idx >= steps.length) return { finished: true };
  return { stepDone: true, seg: segments(steps[g.idx])[0] };
}

// The session log coach-v2 reads (coach.ingest.checkin.session_log, schema v 1): what was done of each step.
// No lifts: a module's drills aren't loaded lifts; holds keep the seconds of each count-up hold.
export function guideLog(session, g, now = new Date()) {
  const steps = session.steps.map((st) => {
    const out = { key: st.key, sets: st.sets, sets_done: setsDone(st, g.done[st.key]) };
    if (g.held[st.key]?.length) out.held_s = g.held[st.key];
    return out;
  });
  const holds = session.steps.filter((st) => g.held[st.key]?.length)
    .map((st) => ({ id: st.exercise || st.key, sets: g.held[st.key].map((seconds) => ({ seconds })) }));
  return {
    v: 1,
    id: `${g.date}-${session.key}`,
    key: session.key,
    kind: session.kind,
    date: g.date,
    started: g.started,
    finished: now.toISOString(),
    status: steps.every((s) => s.sets_done >= s.sets) ? "done" : "partial",
    lifts: [],
    holds,
    sets_items: [],
    steps,
    app: "coach-app/v2",
  };
}

// The breathing pacer (REC-004): where t seconds into the exercise falls in a breath, and how full the circle is
// (0 empty, 1 full). The top-up fills the last part of the circle.
const TOP_UP_FILL = 0.25;   // the circle's share for the top-up breath: a drawing choice
export function breathPhase(pace, t) {
  const { inhale_s: inh, top_up_s: top, exhale_s: out } = pace;
  const x = ((t % (inh + top + out)) + (inh + top + out)) % (inh + top + out);
  if (x < inh) return { phase: "in", text: "In through the nose", fill: (1 - TOP_UP_FILL) * (x / inh) };
  if (x < inh + top) return { phase: "top", text: "Top up: a second sip in", fill: 1 - TOP_UP_FILL * (1 - (x - inh) / top) };
  return { phase: "out", text: "Long, slow breath out", fill: 1 - (x - inh - top) / out };
}
