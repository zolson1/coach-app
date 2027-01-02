// The skincare page (MED-009), against the sample plan's made-up routine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const plan = JSON.parse(readFileSync(new URL("./fixtures/plan.json", import.meta.url), "utf8"));

// core.js reads the page when it loads, so give it an empty one.
const el = () => ({ addEventListener() {}, classList: { toggle() {} } });
globalThis.document = { getElementById: el, addEventListener() {}, visibilityState: "visible" };
globalThis.location = { hostname: "test", search: "" };
globalThis.window = { scrollTo() {}, addEventListener() {} };
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
const { S, A } = await import("../js/core.js");
const { skinBody, hasSkincare } = await import("../js/skin.js");

test("the page shows a day, every situation, the spots and the notes", () => {
  S.plan = plan;
  const html = skinBody();
  for (const text of ["One sample shower.", "By 13:30", "Sample soap", "A sample reason", "Sample double", "Sample shift",
    "A sample spot", "A sample wait", "A sample note"]) assert.ok(html.includes(text), text);
  assert.equal(html.match(/class="daychip/g).length, plan.days.length);
  assert.ok(!html.includes("undefined") && !html.includes("null"));
});

test("the day's shower starts open, and a section stays as you left it", () => {
  S.plan = plan;
  const first = plan.skincare.days[0].date;
  assert.match(skinBody(), new RegExp(`<details class="skin-step" open><summary data-a="skin-fold" data-k="${first}:0:mat_shower"`));
  const box = { open: true };
  A["skin-fold"]({ k: `${first}:0:mat_shower` }, { parentElement: box });
  assert.equal(box.open, false);
  assert.ok(!skinBody().includes("open><summary"));
  S.skinOpen.clear();
});

test("another day can be picked, and opening the page goes back to today", () => {
  S.plan = plan;
  const other = plan.skincare.days[3].date;
  A["skin-day"]({ d: other });
  assert.match(skinBody(), new RegExp(`daychip on" aria-pressed="true" data-a="skin-day" data-d="${other}"`));
  A.skin();
  assert.equal(S.view, "skin");
  assert.equal(S.skinDate, null);
  S.view = null;
});

test("a plan from before the page hides the button and still draws", () => {
  const { skincare, ...old } = plan;
  S.plan = old;
  assert.equal(hasSkincare(), false);
  assert.match(skinBody(), /next plan/);
});
