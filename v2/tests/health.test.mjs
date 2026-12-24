// Health checks marked booked or done (TEST-002), against the sample plan's made-up checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../js/logic.js";

const plan = JSON.parse(readFileSync(new URL("./fixtures/plan.json", import.meta.url), "utf8"));
const T = plan.date;
const visit = (batches = [], p = plan) => L.healthList(p, batches).find((h) => h.key === "sample_visit");
const batch = (...ops) => ({ id: "b", at: "", ops });
const mark = (status, date, more = {}) => ({ op: "health_check", check: "sample_visit", status, date, ...more });

test("a check named by the day's record is in the plan's list", () => {
  const named = plan.days.flatMap((d) => d.record.health.flatMap((h) => h.checks));
  assert.deepEqual(named, ["sample_visit"]);
  assert.ok(visit());
});

test("booked: a date today or later, with both times or neither", () => {
  const next = L.addDays(T, 10);
  const op = (v) => L.healthOp(visit(), { status: "booked", date: next, from: "", to: "", ...v }, T);
  assert.deepEqual(op({}), { op: mark("booked", next), problems: [] });
  assert.deepEqual(op({ from: "09:00", to: "10:00" }).op.times, ["09:00", "10:00"]);
  assert.equal(op({ date: T }).problems.length, 0);
  assert.match(op({ date: L.addDays(T, -1) }).problems[0], /passed/);
  assert.match(op({ from: "09:00" }).problems[0], /both times/);
  assert.match(op({ from: "10:00", to: "09:00" }).problems[0], /end after/);
  assert.match(op({ date: "" }).problems[0], /Pick the date/);
});

test("done: a date today or earlier, and never times", () => {
  const op = (date) => L.healthOp(visit(), { status: "done", date, from: "09:00", to: "10:00" }, T);
  assert.deepEqual(op(T), { op: mark("done", T), problems: [] });
  assert.match(op(L.addDays(T, 1)).problems[0], /still to come/);
});

test("what you've sent shows at once, in order, until the coach has read it", () => {
  const a = L.addDays(T, 10), b = L.addDays(T, 12);
  assert.match(L.healthStatus(visit()), /^Overdue · none on record/);
  assert.match(L.healthStatus(visit([batch(mark("booked", a, { times: ["09:00", "10:00"] }))])), /^Sent ✓ Booked .*09:00–10:00$/);
  assert.equal(visit([batch(mark("booked", a)), batch(mark("booked", b))]).booked, b);
  assert.equal(visit([batch(mark("booked", a)), batch(mark("cancelled", a))]).booked, null);
  const done = visit([batch(mark("booked", T)), batch(mark("done", T))]);
  assert.deepEqual([done.booked, done.last], [null, T]);
  assert.match(L.healthStatus(done), /^Sent ✓ Done/);
  assert.equal(visit([batch({ ...mark("done", T), check: "sample_home_check" })]).pending, null);
});

test("a plan from before the list has no checks to mark", () => {
  assert.deepEqual(L.healthList({ ...plan, health_checks: undefined }), []);
});

test("a date in another year shows its year; a short name drops the detail", () => {
  assert.match(L.fmtDay("2022-04-03", "2027-01-23"), /, 2022$/);
  assert.doesNotMatch(L.fmtDay("2027-04-03", "2027-01-23"), /2027/);
  assert.equal(L.healthShort("Blood work: the panel (A, B)"), "Blood work");
});
