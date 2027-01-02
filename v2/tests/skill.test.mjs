// The skill log (SKL-004, SKL-010; coach-v2 build-plan T14) against the sample plan the engine wrote
// (tests/fixtures/plan.json, made from coach-v2's recorded example of these ops, personal details replaced).
// This is the app's half of the round trip: the ops built here are the shapes coach.ingest.skill reads
// (coach-v2 tests/test_skill.py reads the same shapes from tests/fixtures/app_logs/ops/*-v2skill.json), and
// what the engine read comes back in each day's record.skill.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../js/logic.js";

const plan = JSON.parse(readFileSync(new URL("./fixtures/plan.json", import.meta.url), "utf8"));
const form = plan.skill;
const today = L.dayOf(plan, plan.date);
const k = today.record.skill;
const ID = /^[a-z0-9][a-z0-9-]*$/;
const rand = () => 0.5;

// coach-v2's recorded example (tests/fixtures/app_logs/ops/2026-12-18T22-00-00-v2skill.json): the keys each op has.
const ENGINE_KEYS = {
  skill_focus: ["op", "date", "problems"],
  class_log: ["op", "date", "session", "name", "scores", "leak"],
  film_note: ["op", "date", "problem", "watched", "errors", "successes", "next"],
};

test("SKL-010 comes in the plan: the scale, its words and the counts; the day's log is in its record", () => {
  assert.deepEqual(form.scale, { low: 1, high: 5 });
  assert.equal(form.scale_labels.length, form.scale.high - form.scale.low + 1);
  assert.ok(form.rules.includes("SKL-010"));
  assert.ok(form.problems_per_block >= 1 && form.text_max_chars > 0);
  assert.equal(k.problems.length, form.problems_per_block);
  assert.equal(k.focus, k.problems[0].id, "the sample's clinch problem scored lower, so it is today's focus");
  assert.ok(plan.days.every((d) => d.record.skill), "every day in the plan carries the log");
});

test("the round trip: what the engine read comes back as sent", () => {
  const [clinch, half] = k.problems;
  assert.deepEqual(clinch.scores.map((s) => s.score), [2]);
  assert.deepEqual(half.scores.map((s) => s.score), [3]);
  assert.equal(clinch.film.next, "Win the inside tie before going for the trip");
  assert.equal(k.last_leak.text, "Flat-footed when he pummels in");
  assert.ok(plan.applied_ops.length, "the batch is listed as read, so the app stops showing it as pending");
});

test("focus problems: unchanged text keeps its id (and its scores); new text is a new problem", () => {
  const entries = [{ id: k.problems[0].id, from: k.problems[0].name, name: k.problems[0].name },
    { id: k.problems[1].id, from: k.problems[1].name, name: "Guard retention vs pressure passing" }];
  const { op, problems } = L.focusOp(form, plan.date, entries, rand);
  assert.deepEqual(problems, []);
  assert.deepEqual(Object.keys(op), ENGINE_KEYS.skill_focus);
  assert.equal(op.problems[0].id, k.problems[0].id);
  assert.notEqual(op.problems[1].id, k.problems[1].id);
  for (const p of op.problems) assert.ok(ID.test(p.id) && p.id.length <= 40, p.id);
  assert.match(L.focusOp(form, plan.date, [{ name: " " }]).problems[0], /at least one/);
  const three = [{ name: "a" }, { name: "b" }, { name: "c" }];
  assert.match(L.focusOp(form, plan.date, three, rand).problems.join(), /2 focus problems at most/);
  const long = L.focusOp(form, plan.date, [{ name: "x".repeat(form.text_max_chars + 1) }], rand);
  assert.match(long.problems.join(), new RegExp(`${form.text_max_chars} characters`));
  const twins = L.focusOp(form, plan.date, [{ name: "Same" }, { name: "Same" }], rand).op.problems;
  assert.notEqual(twins[0].id, twins[1].id, "two problems never share an id");
});

test("a class log: a score per problem on the plan's scale, one leak; the shape coach.ingest.skill reads", () => {
  const [clinch, half] = k.problems;
  const cls = { session: k.log_sessions[0].key, name: "MMA transitions block" };
  const { op, problems } = L.classLogOp(form, plan.date, cls, { [clinch.id]: "4", [half.id]: "" }, " Head down on the shot ");
  assert.deepEqual(problems, []);
  assert.deepEqual(op, { op: "class_log", date: plan.date, session: "SKL-003", name: "MMA transitions block",
    scores: { [clinch.id]: 4 }, leak: "Head down on the shot" });
  assert.deepEqual(Object.keys(op), ENGINE_KEYS.class_log);
  assert.ok(!("leak" in L.classLogOp(form, plan.date, cls, { [clinch.id]: 3 }, "").op), "no leak: the key is left out");
  assert.match(L.classLogOp(form, plan.date, cls, { [clinch.id]: form.scale.high + 1 }, "").problems.join(), /Scores are 1 to 5/);
  assert.match(L.classLogOp(form, plan.date, cls, {}, "").problems.join(), /Score a problem, pick a topic or name a leak/);
  assert.match(L.classLogOp(form, plan.date, { name: "" }, { [clinch.id]: 3 }, "").problems.join(), /Which class/);
  assert.equal(L.classLogOp(form, plan.date, { name: "Open mat" }, {}, "Late on the sprawl").op.session, null);
  const planned = { session: "SKL-003", name: k.log_sessions[0].name };
  assert.ok(planned.name.length > form.text_max_chars, "the sample's SKL-003 name is long");
  assert.deepEqual(L.classLogOp(form, plan.date, planned, { [clinch.id]: 3 }, "").problems, [], "a planned session's name is never too long");
  assert.match(L.classLogOp(form, plan.date, { name: planned.name }, { [clinch.id]: 3 }, "").problems.join(), /characters at most/);
});

test("a film note: the plan's counts, at least one thing seen, the shape coach.ingest.skill reads", () => {
  const p = k.problems[0].id;
  const { op, problems } = L.filmNoteOp(form, plan.date, p, { watched: "Round 3", errors: ["Head down", "", "Hips square"],
    successes: ["Inside tie"], next: "Win the inside tie first" });
  assert.deepEqual(problems, []);
  assert.deepEqual(Object.keys(op).sort(), [...ENGINE_KEYS.film_note].sort());
  assert.deepEqual(op.errors, ["Head down", "Hips square"], "blank fields are dropped");
  const many = Array.from({ length: form.film_errors_max + 1 }, (_, i) => `e${i}`);
  assert.match(L.filmNoteOp(form, plan.date, p, { errors: many }).problems.join(), /errors at most/);
  assert.match(L.filmNoteOp(form, plan.date, p, {}).problems.join(), /at least one thing/);
  assert.match(L.filmNoteOp(form, plan.date, "", { next: "x" }).problems.join(), /Pick the problem/);
});

test("a focus sent but not yet read shows at once; scores stay with their ids", () => {
  const sent = L.focusOp(form, plan.date, [{ id: k.problems[0].id, from: k.problems[0].name, name: k.problems[0].name },
    { name: "Guard retention" }], rand).op;
  const batch = L.opBatch([sent, { op: "morning_checkin", date: plan.date, slept_h: 7 }]);
  const pending = L.pendingSkillOps([batch]);
  assert.deepEqual(pending, [sent], "only the skill ops");
  const v = L.skillView(plan, plan.date, pending);
  assert.ok(v.pendingFocus);
  assert.deepEqual(v.problems.map((p) => p.name), [k.problems[0].name, "Guard retention"]);
  assert.deepEqual(v.problems[0].scores, k.problems[0].scores);
  assert.deepEqual(v.problems[1].scores, []);
  assert.equal(L.skillView(plan, plan.date, []).pendingFocus, false);
  const later = L.skillView(plan, plan.date, [{ ...sent, date: L.addDays(plan.date, 1) }]);
  assert.equal(later.pendingFocus, false, "a focus dated after the day doesn't change it");
});

test("trend text and leak suggestions use the record's own numbers and words", () => {
  const [clinch] = k.problems;
  assert.equal(L.trendText(clinch, k), `average ${clinch.mean} (1 logged) · a trend from ${k.trend_min_scores} scores`);
  assert.equal(L.trendText({ ...clinch, trend: "up", earlier_mean: 2, later_mean: 3.5, scores: [1, 2, 3, 4] }, k),
    `average ${clinch.mean} (4 logged) · up, 2 → 3.5`);
  assert.equal(L.trendText({ scores: [] }, k), "no score yet this block");
  assert.deepEqual(L.leakSuggestions(k, [{ op: "class_log", leak: "Late on the sprawl" }]),
    ["Flat-footed when he pummels in", "Late on the sprawl"]);
});

test("SKL-011: with nothing set, the path's suggestions fill the block and keep their ids and words", () => {
  const step = (id, name) => ({ id, name, track: "Grappling", why: "next on the path", win: "you get out", watch: "a course" });
  const suggested = [step("path-pin-escapes", "Escape side control and mount"), step("path-jab", "Jab and get out in balance")];
  const empty = structuredClone(plan);
  Object.assign(L.dayOf(empty, plan.date).record.skill, { problems: [], focus: null, focus_name: null, suggested });
  const seed = L.focusSeed(L.skillView(empty, plan.date));
  assert.deepEqual(seed, suggested);
  const { op, problems } = L.focusOp(form, plan.date, seed.map((p) => ({ name: p.name, id: p.id, from: p.name })), rand);
  assert.deepEqual(problems, []);
  assert.deepEqual(op.problems.map((p) => p.id), suggested.map((p) => p.id), "the engine knows a path problem by its id");
  const sent = L.skillView(empty, plan.date, [op]);
  assert.ok(sent.pendingFocus && sent.problems.every((p) => p.win === "you get out" && p.watch === "a course"));
  assert.deepEqual(L.focusSeed(k), k.problems, "a block with problems starts from its own");
  assert.deepEqual(L.focusSeed({ problems: [], previous: k.problems }), k.problems, "an older plan file has no suggestions");
  assert.ok(form.path.length === form.problems_per_block && form.path.every((t) => t.steps.length));
});

test("SKL-012: today's clips carry what to press play on; a log is the shape coach.ingest.skill reads", () => {
  const withClips = plan.days.map((d) => d.record.skill.watch).find((w) => w?.items.length);
  for (const c of withClips.items) assert.ok(c.where && c.span && c.recall && c.minutes > 0 && ["new", "recall", "again"].includes(c.kind));
  assert.deepEqual(L.videoOp("2027-01-05", "a-1", "watched"), { op: "video_log", date: "2027-01-05", clip: "a-1", did: "watched" });
  assert.deepEqual(L.videoOp("2027-01-05", "a-1", "got"), { op: "video_log", date: "2027-01-05", clip: "a-1", did: "recalled", recall: "got" });
  assert.equal(form.curriculum.recall_labels.length, L.RECALLS.length);
  const noted = L.videoOp("2027-01-05", "a-1", "partly", "  elbow inside the hip ");
  assert.deepEqual(noted, { op: "video_log", date: "2027-01-05", clip: "a-1", did: "recalled", recall: "partly", missed: "elbow inside the hip" });
  assert.equal("missed" in L.videoOp("2027-01-05", "a-1", "watched", " "), false);
  assert.equal(L.videoNote("2027-01-05", "a-1", [noted]), "elbow inside the hip");
  assert.equal(L.videoNote("2027-01-06", "a-1", [noted]), "");
  assert.equal(L.videoNote("2027-01-06", "a-1", [], { noted: [["a-1", "hips low"]] }), "hips low");
});

test("SKL-012: what's logged today is what the coach read, then what this phone sent; undo takes it back", () => {
  const w = { done: [["a-1", "watched"], ["b-1", "got"]] }, d = "2027-01-05";
  const sent = [L.videoOp(d, "a-1", "undone"), L.videoOp(d, "c-1", "lost"), L.videoOp("2027-01-04", "d-1", "watched")];
  assert.deepEqual(L.videosDone(w, d, sent), { "b-1": "got", "c-1": "lost" });
  assert.deepEqual(L.videosDone(null, d), {}, "an older plan file has none");
  assert.equal(L.pendingSkillOps([{ ops: sent }]).length, sent.length);
  const lesson = { clips: [{ id: "a-1", state: "learned" }, { id: "b-1", state: "new" }, { id: "c-1", state: "new" }] };
  assert.equal(L.lessonText(lesson, { "b-1": "watched" }), "2 of 3 watched, 1 learned");
});

test("SKL-012: a class log can say what class was about, alone, up to the plan's count", () => {
  const c = form.curriculum, keys = c.topics.map((t) => t.key), cls = { name: "Nogi" };
  const { op, problems } = L.classLogOp(form, plan.date, cls, {}, "", { topics: keys.slice(0, 2), worked: " knee cut " });
  assert.deepEqual(problems, []);
  assert.deepEqual([op.topics, op.worked], [keys.slice(0, 2), "knee cut"]);
  assert.match(L.classLogOp(form, plan.date, cls, {}, "", { topics: keys.slice(0, c.topics_max + 1) }).problems.join(), /topics at most/);
});
