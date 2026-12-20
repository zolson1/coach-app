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
    res.reason = `That set was a grind${entry.slowed ? " (a rep slowed)" : ""}: the rest drop to ${loadText(res.newLoad, block)}. One more grind ends the lift.`;
  } else if (cap != null && entry.rpe != null && entry.rpe > cap) {
    res.newLoad = cutLoad(entry.load ?? 0, runner.over_cap_cut_pct, block, runner);
    res.restS = block.rest_s == null ? null : Math.max(block.rest_s, runner.over_cap_rest_s);
    res.level = "cut";
    res.reason = `RPE ${entry.rpe} is over today's cap of ${cap}: the rest drop to ${loadText(res.newLoad, block)}.`;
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
export function startSession(run, now = new Date()) {
  return {
    key: run.key,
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

export function sessionStatus(run, active) {
  const done = run.blocks.every((b, i) => blockDone(b, active.blocks[i]));
  const any = active.blocks.some((s) => s.sets.length);
  return done ? "done" : any ? "partial" : "empty";
}

// Log a work set on a block and apply STR-010. Returns afterWorkSet's result (null for a hold or a ticked set).
export function logWork(run, active, i, entry, runner, now = new Date()) {
  const block = run.blocks[i], s = active.blocks[i];
  const target = block.reps ? block.reps[0] : null;
  const set = { type: "work", load: entry.load ?? s.load, reps: entry.reps ?? null, target_reps: entry.target_reps ?? target,
    rpe: entry.rpe ?? null, slowed: !!entry.slowed, seconds: entry.seconds ?? null, at: now.toISOString() };
  s.sets.push(set);
  if (block.type !== "lift") return null;
  const res = afterWorkSet(block, run, s, set, runner);
  if (res.newLoad != null) s.load = res.newLoad;
  if (res.endLift) s.ended = true;
  if (res.reason) s.note = res.reason;
  return res;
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
        load_mode: b.load_mode === "added" ? "added" : "total", bodyweight: b.load_mode === "added" ? b.bodyweight_lb : null,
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

function fieldValue(f, v) {
  if (f.kind === "choice") return f.choices.includes(v) ? { value: v } : { value: v, problem: "pick one" };
  if (f.kind === "choices") {
    const picks = Array.isArray(v) ? v : [v];
    return picks.every((x) => f.choices.includes(x)) ? { value: [...new Set(picks)] } : { value: picks, problem: "pick from the list" };
  }
  if (f.kind === "yesno") return { value: v === true || v === "yes" || v === "on" };
  if (f.kind === "spots") return spotsValue(f, v);
  const n = Number(v);
  if (!Number.isFinite(n)) return { problem: "a number" };
  if (f.kind !== "hours" && !Number.isInteger(n)) return { value: n, problem: "a whole number" };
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

export function checkinOp(form, values, date) {
  const op = { op: form.op, [form.op === "shift_checkin" ? "shift_date" : "date"]: date };
  const problems = [];
  for (const f of form.fields) {
    let v = values[f.key];
    if (v === "" || v === undefined) v = null;
    if (v == null) {
      if (form.op === "shift_checkin") problems.push(`${f.label}: needed`);
      continue;
    }
    const r = fieldValue(f, v);
    if (r.problem) problems.push(`${f.label}: ${r.problem}`);
    if (r.value !== undefined) op[f.key] = r.value;
  }
  if (form.op === "morning_checkin" && Object.keys(op).length <= 2) problems.push("Answer at least one question");
  return { op, problems };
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
export function pendingBatches(sent, plan) {
  const applied = new Set(plan?.applied_ops || []);
  return (sent || []).filter((b) => !applied.has(b.id));
}
