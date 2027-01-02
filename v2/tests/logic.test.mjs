// The v2 app's logic against a plan file the engine wrote: tests/fixtures/plan.json is coach-v2's sample plan
// (a Day A) with every personal detail replaced, since this repository is public. Regenerate it from a coach-v2
// checkout when the plan file changes:
//   python3 tools/brief.py --app-sample ../coach-app/v2/tests/fixtures/plan.json
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../js/logic.js";

const plan = JSON.parse(readFileSync(new URL("./fixtures/plan.json", import.meta.url), "utf8"));
const runner = plan.runner;
const day = L.dayOf(plan, plan.date);
const run = day.runs[0];
const NOW = new Date("2026-12-19T14:00:00Z");

test("the sample plan is v2 and the app can show it", () => {
  assert.equal(L.planProblem(plan), null);
  assert.equal(plan.version, L.PLAN_VERSION);
  assert.ok(!("fuel" in plan), "the day model is out of fuel (E9)");
  assert.equal(day.record.template, "A");
  assert.match(L.planProblem({ ...plan, version: 1 }), /version 2/);
  assert.equal(L.planProblem(null), "No plan yet.");
});

test("freshness: the plan's own day is fresh; a later day says the morning run hasn't run", () => {
  assert.equal(L.freshness(plan, plan.date).stale, false);
  const next = L.freshness(plan, L.addDays(plan.date, 1));
  assert.ok(next.stale && /hasn't run today/.test(next.text));
  assert.match(L.freshness(plan, L.addDays(plan.date, 30)).text, /doesn't reach today/);
});

test("runs: every lifting session in the record has a run, keyed by date and session", () => {
  for (const d of plan.days) {
    for (const s of d.record.sessions.filter((x) => x.lifting && x.where)) {
      const r = L.runFor(d, s.key);
      assert.ok(r, `${d.record.date} ${s.key}`);
      assert.equal(L.runByKey(plan, r.key), r);
    }
  }
});

test("STR-010: the runner's rules come from the plan, not the app", () => {
  for (const k of ["grind_rpe", "over_cap_cut_pct", "grind_cut_pct", "grinds_end_lift", "power_ends_on_grind", "over_cap_rest_s", "load_round_lb"]) {
    assert.ok(k in runner, k);
  }
  assert.ok(runner.rules.includes("STR-010"));
  assert.deepEqual(runner.plates_lb, [...runner.plates_lb].sort((a, b) => b - a));
});

const mainLift = () => run.blocks.findIndex((b) => b.type === "lift" && b.role === "main" && b.load_lb && b.bar);

test("plates per side use the plan's plates and the block's bar", () => {
  const b = run.blocks[mainLift()];
  const { perSide, remainder } = L.plates(225, 45, runner.plates_lb);
  assert.deepEqual(perSide, [45, 45]);
  assert.equal(remainder, 0);
  assert.equal(L.platesText(b.bar.lb, b, runner), `empty ${b.bar.name.replaceAll("_", " ")}`);
  assert.match(L.platesText(b.bar.lb + 2 * runner.plates_lb[0], b, runner), new RegExp(`^${runner.plates_lb[0]} / side`));
});

test("STR-010: an easy set keeps the load; over the cap cuts by the plan's percent, a step at least", () => {
  const i = mainLift(), b = run.blocks[i];
  const cap = L.capFor(b, run);
  const a = L.startSession(run, NOW);
  const load = a.blocks[i].load;
  const easy = L.logWork(run, a, i, { reps: b.reps[0], rpe: cap - 1 }, runner, NOW);
  assert.equal(easy.newLoad, null);
  assert.equal(a.blocks[i].load, load, "never adds load in the session");
  assert.equal(easy.restS, b.rest_s);
  const over = L.logWork(run, a, i, { reps: b.reps[0], rpe: cap + 0.5 }, runner, NOW);
  const want = Math.floor((load * (1 - runner.over_cap_cut_pct / 100)) / runner.load_round_lb + 0.5) * runner.load_round_lb;
  assert.equal(over.newLoad, Math.min(want, load - runner.load_round_lb));
  assert.equal(over.restS, Math.max(b.rest_s, runner.over_cap_rest_s));
  assert.equal(a.blocks[i].load, over.newLoad);
});

test("STR-010: a grind cuts the plan's grind percent; the second grind ends the lift", () => {
  const i = mainLift(), b = run.blocks[i];
  const a = L.startSession(run, NOW);
  const load = a.blocks[i].load;
  const g1 = L.logWork(run, a, i, { reps: b.reps[0], rpe: runner.grind_rpe }, runner, NOW);
  assert.equal(g1.level, "cut");
  assert.ok(g1.newLoad <= load * (1 - runner.grind_cut_pct / 100) + runner.load_round_lb / 2);
  const g2 = L.logWork(run, a, i, { reps: b.reps[0] - 1, rpe: 8 }, runner, NOW);  // missed reps is a grind too
  assert.equal(g2.endLift, runner.grinds_end_lift === 2);
  assert.ok(L.blockDone(b, a.blocks[i]));
});

test("STR-010: a power lift ends on its first grind; a slowed rep is a grind", () => {
  const blocks = plan.days.flatMap((d) => d.runs).flatMap((r) => r.blocks.map((b, i) => ({ r, b, i })));
  const p = blocks.find(({ b }) => b.power && b.type === "lift");
  assert.ok(p, "the sample has a power lift");
  const a = L.startSession(p.r, NOW);
  const res = L.logWork(p.r, a, p.i, { reps: p.b.reps[0], rpe: 6, slowed: true }, runner, NOW);
  assert.equal(res.endLift, runner.power_ends_on_grind);
  assert.equal(res.restS == null || res.restS >= p.b.rest_s, true);
});

test("a cut never goes under the bar, or under bodyweight on an added-load lift", () => {
  const b = run.blocks[mainLift()];
  assert.equal(L.cutLoad(b.bar.lb, 50, b, runner), b.bar.lb);
  assert.equal(L.cutLoad(5, 10, { load_mode: "added" }, runner), 0);
});

test("the session log is the schema coach-v2 reads (v 1) with v2's exercise keys", () => {
  const i = mainLift(), b = run.blocks[i];
  const a = L.startSession(run, NOW);
  a.blocks[i].warm[0] = true;
  L.logWork(run, a, i, { reps: b.reps[0], rpe: 7 }, runner, NOW);
  const log = L.buildLog(run, a, new Date("2026-12-19T15:00:00Z"));
  assert.equal(log.v, 1);
  assert.equal(log.id, `${run.date}-${run.session}`);
  assert.equal(log.key, run.session);
  assert.equal(log.status, "partial");
  const lift = log.lifts.find((l) => l.lift === b.id);
  assert.equal(lift.tm, b.tm_lb);
  assert.equal(lift.pct, b.pct_tm[0] / 100);
  assert.equal(lift.load_mode, "total");
  assert.deepEqual(lift.sets.map((s) => s.type), ["warmup", "work"]);
  assert.equal(lift.sets[0].load, b.bar.lb);
  assert.equal(lift.sets[1].load, b.load_lb[0]);
  assert.equal(lift.sets[1].target_reps, b.reps[0]);
  assert.ok(log.started && log.finished > log.started);
});

test("a hold or a ticked set can be taken back and done again; a lift's set can't (STR-010)", () => {
  for (const type of ["hold", "sets"]) {
    const p = plan.days.flatMap((d) => d.runs).map((r) => ({ r, i: r.blocks.findIndex((b) => b.type === type) })).find((x) => x.i >= 0);
    const b = p.r.blocks[p.i], a = L.startSession(p.r, NOW), s = a.blocks[p.i];
    assert.equal(L.canUndo(b, s), false);
    L.logWork(p.r, a, p.i, { seconds: 14 }, runner, NOW);
    s.ended = true;
    assert.equal(L.canUndo(b, s), true);
    L.undoSet(p.r, a, p.i);
    assert.equal(s.sets.length, 0);
    assert.equal(L.blockDone(b, s), false);
    s.half = 14;                                        // the first side of a one-sided hold
    L.undoSet(p.r, a, p.i);
    assert.equal(s.half, null);
  }
  const i = mainLift(), a = L.startSession(run, NOW);
  L.logWork(run, a, i, { reps: run.blocks[i].reps[0], rpe: 6 }, runner, NOW);
  L.undoSet(run, a, i);
  assert.equal(L.workSets(a.blocks[i]).length, 1);
});

test("a hold and a ticked set log their own shapes; a finished session is done", () => {
  const a = L.startSession(run, NOW);
  run.blocks.forEach((b, i) => {
    for (let k = 0; k < b.sets[1]; k++) L.logWork(run, a, i, b.type === "hold" ? { seconds: 30 } : { reps: b.reps ? b.reps[0] : 1, rpe: 6 }, runner, NOW);
  });
  assert.equal(L.sessionStatus(run, a), "done");
  const log = L.buildLog(run, a, NOW);
  assert.equal(log.status, "done");
  const holds = run.blocks.filter((b) => b.type === "hold");
  assert.equal(log.holds.length, holds.length);
});

test("check-in forms: the plan's scales are enforced and the ops match coach-v2's shapes", () => {
  const shift = plan.checkins.find((f) => f.op === "shift_checkin");
  const morning = plan.checkins.find((f) => f.op === "morning_checkin");
  const strain = shift.fields.find((f) => f.scale);
  const values = Object.fromEntries(shift.fields.map((f) => [f.key, f.scale ? f.scale.high : 0]));
  const ok = L.checkinOp(shift, values, "2026-12-17");
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.op.op, "shift_checkin");
  assert.equal(ok.op.shift_date, "2026-12-17");
  const bad = L.checkinOp(shift, { ...values, [strain.key]: strain.scale.high + 1 }, "2026-12-17");
  assert.equal(bad.problems.length, 1);
  assert.equal(L.checkinOp(shift, { ...values, calls: "" }, "2026-12-17").problems.length, 1, "a shift check-in needs every field");
  const m = L.checkinOp(morning, { slept_h: "6.5", illness: "none" }, "2026-12-19");
  assert.deepEqual(m.problems, []);
  assert.deepEqual(m.op, { op: "morning_checkin", date: "2026-12-19", slept_h: 6.5, illness: "none" });
  assert.equal(L.checkinOp(morning, {}, "2026-12-19").problems.length, 1, "a morning check-in needs one answer");
  assert.equal(L.checkinOp(morning, { illness: "flu" }, "2026-12-19").problems.length, 1);
});

test("INJ-001: the sore-spots field comes from the plan; spots are checked and built in coach-v2's shape", () => {
  const morning = plan.checkins.find((f) => f.op === "morning_checkin");
  const pain = morning.fields.find((f) => f.kind === "spots");
  assert.ok(pain, "the morning form has a spots field");
  assert.ok(pain.max_items >= 1);
  const [region, level, compared, flags, cleared] = pain.fields;
  assert.deepEqual([region.kind, level.kind, compared.kind, flags.kind, cleared.kind], ["choice", "scale", "choice", "choices", "yesno"]);
  const spot = (r, n, extra = {}) => ({ [region.key]: r, [level.key]: String(n), [compared.key]: compared.choices[0], [flags.key]: [], [cleared.key]: false, ...extra });
  const one = L.checkinOp(morning, { [pain.key]: [spot(region.choices[0], level.scale.high)] }, "2026-12-19");
  assert.deepEqual(one.problems, []);
  assert.deepEqual(one.op[pain.key], [{ [region.key]: region.choices[0], [level.key]: level.scale.high, [compared.key]: compared.choices[0], [flags.key]: [], [cleared.key]: false }]);
  const none = L.checkinOp(morning, { [pain.key]: [] }, "2026-12-19");
  assert.deepEqual(none.problems, [], "nothing hurts is an answer of its own");
  assert.deepEqual(none.op[pain.key], []);
  assert.ok(!(pain.key in L.checkinOp(morning, { [pain.key]: null, illness: "none" }, "2026-12-19").op), "not answered: not sent");
  const flagged = L.checkinOp(morning, { [pain.key]: [spot(region.choices[1], 2, { [flags.key]: [flags.choices[0]] })] }, "2026-12-19");
  assert.deepEqual(flagged.op[pain.key][0][flags.key], [flags.choices[0]]);
  const bad = (spots) => L.checkinOp(morning, { [pain.key]: spots }, "2026-12-19").problems;
  assert.equal(bad(region.choices.slice(0, pain.max_items + 1).map((r) => spot(r, 1))).length, 1, "too many spots");
  assert.equal(bad([spot(region.choices[0], 1), spot(region.choices[0], 2)]).length, 1, "a region twice");
  assert.equal(bad([spot(region.choices[0], level.scale.high + 1)]).length, 1, "off the scale");
  assert.equal(bad([spot(region.choices[0], "")]).length, 1, "pain is needed");
  assert.equal(bad([spot("toe", 1)]).length, 1, "a region the plan doesn't list");
  assert.equal(bad([spot(region.choices[0], 1, { [flags.key]: [flags.choices[0]], [cleared.key]: true })]).length, 1, "INJ-003: cleared and flagged");
  assert.match(L.spotsSummary(pain, flagged.op[pain.key]), new RegExp(`^${region.choice_labels[1]} 2/${level.scale.high}: `));
  assert.equal(L.spotsSummary(pain, []), "none");
});

test("INJ-001: the record carries the day's sore spots for Today", () => {
  for (const d of plan.days) assert.ok(Array.isArray(d.record.pain));
});

test("an op batch is what coach.ingest.checkin reads; it stays pending until the plan lists it", () => {
  const batch = L.opBatch([{ op: "morning_checkin", date: "2026-12-19", slept_h: 7 }], NOW, () => 0.5);
  assert.match(batch.id, /^2026-12-19T14-00-00-/);
  assert.equal(batch.at, NOW.toISOString());
  assert.deepEqual(L.pendingBatches([batch], plan), [batch]);
  assert.deepEqual(L.pendingBatches([batch], { applied_ops: [batch.id] }), []);
  const read = plan.applied_ops[0];
  assert.deepEqual(L.pendingBatches([{ id: read }], plan), []);
});

test("proposals: complete ones are ready to confirm, the rest go to the form first", () => {
  const response = { proposals: [
    { op: { op: "shift_checkin", shift_date: "2026-12-17", calls: 9 }, missing: ["cpr_min"], complete: false },
    { op: { op: "morning_checkin", date: "2026-12-18", slept_h: 6.5 }, missing: [], complete: true },
  ] };
  const { ready, toFinish } = L.proposalOps(response);
  assert.deepEqual(ready, [{ op: "morning_checkin", date: "2026-12-18", slept_h: 6.5 }]);
  assert.equal(toFinish[0].op.op, "shift_checkin");
  assert.deepEqual(L.proposalOps(null), { ready: [], toFinish: [] });
});

test("rng shows a pair as one value or a range", () => {
  assert.equal(L.rng([3, 3]), "3");
  assert.equal(L.rng([2, 3], " s"), "2–3 s");
  assert.equal(L.rng(["13:30", "16:30"]), "13:30–16:30");
});

// ---- found in the Dec 21, 2026 review ---------------------------------------------------------------------------

// A lift the plan leaves to feel (no load_lb), with a bar: a Romanian deadlift or a row.
function byFeel() {
  for (const d of plan.days) for (const r of d.runs) {
    const i = r.blocks.findIndex((b) => b.type === "lift" && b.load_lb == null && b.bar && b.load_mode !== "added");
    if (i >= 0) return { r, i, b: r.blocks[i] };
  }
  return null;
}

test("a load picked by feel carries to the next set, and a cut still works from it", () => {
  const f = byFeel();
  assert.ok(f, "the sample has a by-feel lift with a bar");
  const a = L.startSession(f.r, NOW);
  assert.equal(a.blocks[f.i].load, null);
  const cap = L.capFor(f.b, f.r);
  L.logWork(f.r, a, f.i, { load: 185, reps: 8, rpe: cap }, runner, NOW);
  assert.equal(a.blocks[f.i].load, 185, "set 2 starts where set 1 was, not from the empty bar");
  const over = L.logWork(f.r, a, f.i, { load: 185, reps: 8, rpe: cap + 0.5 }, runner, NOW);
  assert.ok(over.newLoad < 185);
  assert.equal(a.blocks[f.i].load, over.newLoad);
});

test("OCC-002: a session keeps its own copy of the run, so it can be saved after the plan moves on", () => {
  const a = L.startSession(run, NOW);
  assert.deepEqual(a.run, run);
  assert.notEqual(a.run, run, "a copy, not the plan's object");
  const stored = JSON.parse(JSON.stringify(a));                      // as localStorage hands it back
  const i = mainLift();
  L.logWork(stored.run, stored, i, { reps: run.blocks[i].reps[0], rpe: 6 }, runner, NOW);
  const log = L.buildLog(stored.run, stored, NOW);
  assert.equal(log.id, `${run.date}-${run.session}`);
  assert.equal(log.lifts.length, 1);
  assert.equal(L.staleSession(stored, run.date), false);
  assert.equal(L.staleSession(stored, L.addDays(run.date, 1)), true);
  assert.equal(L.staleSession(null, run.date), false);
});

test("a session is done once this phone finished it or the coach read its log", () => {
  assert.equal(L.sessionDone(run, [], plan), false);
  assert.equal(L.sessionDone(run, [run.key], plan), true);
  assert.equal(L.sessionDone(run, [], { ingested: [`${run.date}-${run.session}`] }), true);
});

test("LOAD-004: the shift check-in offers the shift the plan asks about, else the last day on duty", () => {
  const duty = L.dutyDates(plan, ["2026-01-01"]);
  const onDuty = plan.days.filter((d) => d.record.on_duty).map((d) => d.record.date);
  assert.deepEqual(duty, ["2026-01-01", ...onDuty]);
  assert.equal(L.dutyDates(plan, duty).length, duty.length, "no repeats");
  assert.equal(L.dutyDates(plan, [], 1).length, 1);
  const shift = onDuty[0];
  assert.equal(L.lastShift(L.addDays(shift, 2), duty), shift, "two days after a shift, still that shift");
  assert.equal(L.lastShift(shift, duty), "2026-01-01", "on a shift day: the one before it");
  assert.equal(L.lastShift(L.addDays(shift, 2), duty, { shift_date: "2027-02-02" }), "2027-02-02", "the plan's ask wins");
  assert.equal(L.lastShift("2026-01-01", []), "2025-12-31", "nothing known: yesterday");
});

test("HEAD-006: a knock to the head sends its date and the signs ticked, none included", () => {
  const form = plan.checkins.find((f) => f.op === "head_knock");
  const flags = form.fields.find((f) => f.key === "red_flags");
  assert.deepEqual(L.checkinOp(form, { red_flags: [] }, "2026-12-22"),
    { op: { op: "head_knock", date: "2026-12-22", red_flags: [] }, problems: [] });
  assert.deepEqual(L.checkinOp(form, { red_flags: [flags.choices[0]] }, "2026-12-22").op.red_flags, [flags.choices[0]]);
  assert.equal(L.checkinOp(form, { red_flags: ["made_up"] }, "2026-12-22").problems.length, 1);
});

test("HEAD-006: a clinician's answer needs every date and count after a concussion, and nothing more without one", () => {
  const form = plan.checkins.find((f) => f.op === "head_answer");
  const answer = (v) => L.checkinOp(form, { outcome: "", symptoms_ended: "", earlier_total: "", earlier_12_months: false, ...v }, "2026-12-30");
  assert.ok(answer({}).problems.length, "an outcome is needed");
  assert.deepEqual(answer({ outcome: "no_concussion", earlier_total: "2" }),
    { op: { op: "head_answer", date: "2026-12-30", outcome: "no_concussion" }, problems: [] });
  assert.equal(answer({ outcome: "cleared" }).problems.length, 2);
  assert.deepEqual(answer({ outcome: "cleared", symptoms_ended: "2026-12-28", earlier_total: "0" }), { problems: [],
    op: { op: "head_answer", date: "2026-12-30", outcome: "cleared", symptoms_ended: "2026-12-28", earlier_total: 0, earlier_12_months: false } });
  assert.equal(answer({ outcome: "cleared", symptoms_ended: "2026-12-31", earlier_total: "0" }).problems.length, 1, "ended after the visit");
  assert.equal(answer({ outcome: "cleared", symptoms_ended: "2026-02-30", earlier_total: "0" }).problems.length, 1, "no such day");
});

test("HEAD-006: a knock you just sent stops you before the coach has read it", () => {
  assert.deepEqual(L.headPending([]), { knock: null, answered: null });
  const knock = { op: "head_knock", date: "2026-12-22", red_flags: [] };
  assert.deepEqual(L.headPending([L.opBatch([knock], NOW)]).knock, knock);
  const answer = { op: "head_answer", date: "2026-12-23", outcome: "no_concussion" };
  assert.deepEqual(L.headPending([L.opBatch([knock], NOW), L.opBatch([answer], NOW)]), { knock, answered: answer });
  assert.equal(L.headPending([L.opBatch([answer], NOW), L.opBatch([knock], NOW)]).answered, null, "a new knock needs its own answer");
});

test("a prompt shows as sent once a pending batch answers it", () => {
  const morning = { kind: "morning_checkin", shift_date: null };
  const shift = { kind: "shift_checkin", shift_date: "2026-12-21" };
  const batch = L.opBatch([{ op: "morning_checkin", date: "2026-12-22", slept_h: 7 }], NOW);
  assert.equal(L.promptAnswered(morning, "2026-12-22", [batch]), true);
  assert.equal(L.promptAnswered(morning, "2026-12-23", [batch]), false);
  assert.equal(L.promptAnswered(shift, "2026-12-22", [batch]), false);
  const sb = L.opBatch([{ op: "shift_checkin", shift_date: "2026-12-21", calls: 3 }], NOW);
  assert.equal(L.promptAnswered(shift, "2026-12-22", [batch, sb]), true);
});

test("BC-004: a DEXA scan needs both numbers, and takes tenths", () => {
  const form = plan.checkins.find((f) => f.op === "dexa");
  assert.deepEqual(L.checkinOp(form, { weight_lb: "180.4", body_fat_pct: "20.1" }, "2027-01-04"),
    { op: { op: "dexa", date: "2027-01-04", weight_lb: 180.4, body_fat_pct: 20.1 }, problems: [] });
  assert.equal(L.checkinOp(form, { weight_lb: "180.4", body_fat_pct: "" }, "2027-01-04").problems.length, 1);
  assert.equal(L.checkinOp(form, { weight_lb: "-1", body_fat_pct: "20" }, "2027-01-04").problems.length, 1);
});

test("form cues: every exercise in a run has them, and an older plan without them is fine (STR-002)", () => {
  for (const d of plan.days) for (const r of d.runs) for (const b of r.blocks) assert.ok(b.how, b.id);
  assert.equal(L.howOf(run, run.blocks[0].id), run.blocks[0].how);
  assert.equal(L.howOf({ blocks: [{ id: "x" }] }, "x"), null);
  assert.equal(L.howOf(null, "x"), null);
});

test("a one-sided hold is one set once both sides are held, timed by the shorter side (STR-002 per_side)", () => {
  const block = { id: "copenhagen_plank", type: "hold", sets: [1, 1], reps: null, seconds: [25, 25], per_side: true, load_lb: null, warmups: [] };
  const r = { ...run, blocks: [block, { ...block, id: "dead_hang", per_side: false }] };
  const a = L.startSession(r, NOW);
  L.logHold(r, a, 0, 25, runner, NOW);
  assert.equal(L.workSets(a.blocks[0]).length, 0);
  L.logHold(r, a, 0, 21, runner, NOW);
  assert.deepEqual(L.workSets(a.blocks[0]).map((x) => x.seconds), [21]);
  L.logHold(r, a, 1, 60, runner, NOW);
  assert.deepEqual(L.workSets(a.blocks[1]).map((x) => x.seconds), [60]);
});

test("a dumbbell lift logs what each hand holds (STR-011)", () => {
  const block = { id: "split_squat", type: "lift", sets: [1, 1], reps: [8, 8], per_side: true, load_mode: "each_hand", load_lb: [25, 25],
    rpe_cap: 6, bar: null, tm_lb: null, pct_tm: null, rest_s: null, warmups: [] };
  const r = { ...run, blocks: [block] };
  const a = L.startSession(r, NOW);
  assert.equal(L.loadText(a.blocks[0].load, block), "25 lb each hand");
  assert.equal(L.loadText(null, block), "by feel");
  L.logWork(r, a, 0, { load: 30, reps: 8, rpe: 6 }, runner, NOW);
  const [lift] = L.buildLog(r, a, NOW).lifts;
  assert.equal(lift.load_mode, "each_hand");
  assert.deepEqual([lift.sets[0].load, lift.sets[0].reps, lift.sets[0].rpe, lift.tm], [30, 8, 6, null]);
});

test("RDY-008: asking for last night from Oura shows as asked until the coach has read it", () => {
  const ask = L.opBatch([{ op: L.PULL_OURA, date: "2026-12-31" }], NOW);
  assert.equal(L.ouraAsked([ask], "2026-12-31"), true);
  assert.equal(L.ouraAsked([ask], "2027-01-01"), false);
  assert.equal(L.ouraAsked(L.pendingBatches([ask], { applied_ops: [ask.id] }), "2026-12-31"), false);
});
