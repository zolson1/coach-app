// The guided runner (coach-v2 coach.modules: OCC-006's on-shift modules M3–M11 and MOB-001's daily mobility)
// against the sample plan the engine wrote (tests/fixtures/plan.json). The steps, their doses and how long they
// take are the engine's (ModuleStep.planned_s gives each step's about_s); this checks the app lays them out the
// same way, steps through them, and writes the session log coach.ingest.checkin.session_log reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../js/logic.js";

const plan = JSON.parse(readFileSync(new URL("./fixtures/plan.json", import.meta.url), "utf8"));
const withSteps = plan.days.flatMap((d) => d.record.sessions.filter((s) => s.steps?.length).map((s) => ({ day: d, s })));
const allSteps = withSteps.flatMap(({ s }) => s.steps);
const find = (key) => allSteps.find((st) => st.key === key);
const onShift = withSteps.find(({ day, s }) => day.record.template === "S" && s.key === "M4");
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

test("OCC-006, MOB-001: the plan's Day S modules and the daily mobility come as steps, each with how and a dose", () => {
  const keys = new Set(withSteps.map(({ s }) => s.key));
  for (const k of ["MOB-001", "M3", "M4", "M6", "M7_M9", "M10", "M11"]) assert.ok(keys.has(k), k);
  for (const st of allSteps) {
    assert.ok(st.sets >= 1 && (st.reps != null || st.seconds), st.key);
    assert.ok(L.stepDose(st), st.key);
    if (st.exercise) assert.ok(st.how, `${st.key} says how`);
  }
});

test("stepDose writes the dose the way the email does", () => {
  assert.equal(L.stepDose(find("M4.spanish_squat") || find("M4.isometric_mid_thigh_pull")), "4 × 30–45 s, about 70% effort, 45 s rest");
  assert.equal(L.stepDose(find("M4.neck_isometrics_4way")), "2 × 20 s each way (front, back, left, right)");
  assert.equal(L.stepDose(find("MOB-001.couch_stretch")), "45 s a side");
  assert.equal(L.stepDose(find("MOB-001.ninety_ninety_switch")), "8 reps");
  assert.equal(L.stepDose(find("M3.zone2")), "20 min, 125–145 bpm");
  assert.equal(L.stepDose(find("M11.cyclic_sighing")), "5 min, in 3 s, top up 1 s, out 6 s");
  assert.equal(L.stepDose(find("M7.shadowboxing")), "3 × 3 min, RPE 6 or less, 30 s rest");
});

test("segments: a timed step takes as long as coach-v2 planned it (sides, switches, rests at the top of the range)", () => {
  for (const st of allSteps.filter((x) => x.seconds)) {
    const segs = L.segments(st);
    const total = sum(segs.map((g) => (g.kind === "work" ? g.max ?? g.secs : g.secs)));
    assert.equal(total, st.about_s, st.key);
    assert.equal(segs.filter((g) => g.kind === "work").length, st.sets * Math.max(st.sides.length, 1), st.key);
  }
});

test("segments: the neck isometrics go round four ways with a switch between each, both sets", () => {
  const st = find("M4.neck_isometrics_4way");
  const segs = L.segments(st);
  assert.deepEqual(segs.filter((g) => g.kind === "work").map((g) => `${g.set}${g.side}`),
    ["1front", "1back", "1left", "1right", "2front", "2back", "2left", "2right"]);
  assert.deepEqual(segs.slice(0, 3).map((g) => g.kind), ["work", "switch", "work"]);
  assert.equal(segs[1].secs, st.switch_s);
});

test("segments: STR-007's isometric counts up to the low end and stops at the high end, with rests between sets", () => {
  const st = find("M4.spanish_squat") || find("M4.isometric_mid_thigh_pull");
  const segs = L.segments(st);
  assert.deepEqual(segs.map((g) => g.kind), ["work", "rest", "work", "rest", "work", "rest", "work"]);
  assert.equal(segs[0].secs, st.seconds[0]);
  assert.equal(segs[0].max, st.seconds[1]);
  assert.equal(segs[1].secs, st.rest_s);
});

test("segments: a reps step is one piece a set, both sides; a prompt per round or problem", () => {
  const st = find("M6.wall_roundhouse");
  assert.deepEqual(L.segments(st).map((g) => [g.kind, g.set, g.reps]), [["reps", 1, 5], ["reps", 2, 5], ["reps", 3, 5]]);
  const shadow = find("M7.shadowboxing");
  assert.deepEqual(L.segments(shadow).filter((g) => g.kind === "work").map((g) => g.prompt), shadow.prompts);
  const imagery = find("M9.imagery");
  assert.deepEqual(L.segments(imagery).map((g) => g.prompt), imagery.prompts);
  const clips = find("M10.watch");
  assert.equal(clips.tool, "video");
  assert.equal(L.segments(clips)[0].prompt, clips.prompts[0]);
});

test("the guided run goes piece by piece and step by step, and the log says what was done (LOAD-002: skipped is just skipped)", () => {
  const { day, s } = onShift;
  const g = L.guideStart(day, s, new Date("2027-01-25T15:00:00Z"));
  assert.equal(g.key, `${day.record.date}:M4`);
  assert.equal(L.guideSession(plan, g), s);
  // Step 1 (the isometric): every piece done, the holds held for 40 s.
  let res;
  for (const seg of L.segments(s.steps[0])) res = L.guideNext(s.steps, g, { held: seg.kind === "work" ? 40 : null });
  assert.equal(res.stepDone, true);
  assert.equal(g.idx, 1);
  assert.equal(L.setsDone(s.steps[0], g.done[s.steps[0].key]), s.steps[0].sets);
  // Step 2 (the neck): the first side skipped, the rest done: set 1 isn't whole, set 2 is.
  L.guideNext(s.steps, g, { ok: false });
  while (g.idx === 1) L.guideNext(s.steps, g);
  assert.equal(L.setsDone(s.steps[1], g.done[s.steps[1].key]), s.steps[1].sets - 1);
  // Step 3 skipped altogether.
  res = L.guideJump(s.steps, g, g.idx + 1);
  assert.equal(res.finished, true);
  const log = L.guideLog(s, g, new Date("2027-01-25T15:20:00Z"));
  assert.equal(log.v, 1);
  assert.equal(log.id, `${day.record.date}-M4`);
  assert.equal(log.key, "M4");
  assert.equal(log.kind, s.kind);
  assert.equal(log.date, day.record.date);
  assert.equal(log.status, "partial");
  assert.deepEqual(log.lifts, []);
  assert.deepEqual(log.steps.map((x) => x.sets_done), [s.steps[0].sets, s.steps[1].sets - 1, 0]);
  assert.deepEqual(log.holds, [{ id: s.steps[0].exercise, sets: Array(s.steps[0].sets).fill({ seconds: 40 }) }]);
  assert.ok(log.started < log.finished);
});

test("a run with every piece done logs as done", () => {
  const { day, s } = withSteps.find((x) => x.s.key === "MOB-001");
  const g = L.guideStart(day, s);
  let res = {};
  while (!res.finished) res = L.guideNext(s.steps, g);
  assert.equal(L.guideLog(s, g).status, "done");
});

test("REC-004's pacer: in, top up, then the long breath out, round and round", () => {
  const pace = find("M11.cyclic_sighing").pace;
  const breath = pace.inhale_s + pace.top_up_s + pace.exhale_s;
  assert.equal(L.breathPhase(pace, 0).phase, "in");
  assert.equal(L.breathPhase(pace, pace.inhale_s).phase, "top");
  assert.equal(L.breathPhase(pace, pace.inhale_s + pace.top_up_s).phase, "out");
  assert.equal(L.breathPhase(pace, breath).phase, "in");
  assert.ok(L.breathPhase(pace, pace.inhale_s + pace.top_up_s).fill === 1);
  assert.ok(L.breathPhase(pace, breath - 0.01).fill < 0.01);
  assert.ok(L.breathPhase(pace, pace.inhale_s / 2).fill < L.breathPhase(pace, pace.inhale_s + pace.top_up_s / 2).fill);
});

test("OCC-002: a module cut short by a call can still be saved after the plan moves past its day", () => {
  const { day, s } = onShift;
  const g = JSON.parse(JSON.stringify(L.guideStart(day, s, new Date("2027-01-25T15:00:00Z"))));  // from localStorage
  L.guideNext(s.steps, g, { ok: true });
  const later = { ...plan, days: plan.days.filter((d) => d.record.date > day.record.date) };
  assert.deepEqual(L.guideSession(later, g), s, "the session's own copy");
  const log = L.guideLog(L.guideSession(later, g), g);
  assert.equal(log.id, `${day.record.date}-${s.key}`);
  assert.equal(log.status, "partial");
  assert.equal(L.staleSession(g, L.addDays(day.record.date, 1)), true);
});
