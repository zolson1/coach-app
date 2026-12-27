// The Food tab (NUT-012), against the sample plan's made-up prep and recipes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../js/logic.js";

const plan = JSON.parse(readFileSync(new URL("./fixtures/plan.json", import.meta.url), "utf8"));

// core.js reads the page when it loads, so give it an empty one.
const el = () => ({ addEventListener() {}, classList: { toggle() {} } });
globalThis.document = { getElementById: el, addEventListener() {}, visibilityState: "visible" };
globalThis.location = { hostname: "test", search: "" };
globalThis.window = { scrollTo() {}, addEventListener() {} };
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
const { S, A } = await import("../js/core.js");
const { viewFood, mealItem, prepLine, foodLink } = await import("../js/food.js");
const prep = plan.kitchen.preps[0];

test("the tab shows the prep's shopping, steps, storage and every recipe", () => {
  S.plan = plan;
  const html = viewFood();
  for (const text of ["Sample greens", "5 cans", "Soak the beans", "2 1/2 cups sample beans", "Simmer 30 min.",
    "3 in the fridge and 7 in the freezer", "dinner for two", ...plan.kitchen.recipes.map((r) => r.name)]) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(!html.includes("undefined") && !html.includes("null"));
});

test("a one-off opens for two, and can switch to one", () => {
  S.plan = plan;
  A.recipe({ k: "O1" });
  assert.match(S.sheet.html, /For 1<\/button>/);
  assert.match(S.sheet.html, /seg on" aria-pressed="true"[^>]*>For 2/);
  assert.ok(S.sheet.html.includes("2 cups sample beans"));
  S.sheet = null;
});

test("a tick is kept per prep, comes off again, and goes when the plan drops the prep", () => {
  S.plan = plan;
  A["food-tick"]({ d: prep.date, k: "buy:sample_beans" });
  assert.match(viewFood(), /1 to get/);
  A["food-tick"]({ d: prep.date, k: "buy:sample_beans" });
  assert.match(viewFood(), /2 to get/);
  assert.deepEqual(L.tick({ "2026-01-01": ["a"], [prep.date]: ["x"] }, prep.date, "y", [prep.date]), { [prep.date]: ["x", "y"] });
});

test("the day's meals link to recipes the plan has, and a prep to its steps", () => {
  S.plan = plan;
  assert.match(mealItem({ kind: "recipe", ref: "M1", name: "M1 Sample stew" }), /data-k="M1">Sample stew/);
  assert.equal(mealItem({ kind: "food", ref: "apple", name: "1 apple" }), "1 apple");
  assert.match(prepLine({ ...prep, mains: ["M1"] }), /Sample stew, breakfast Sample oats[\s\S]*data-a="food-prep"/);
});

test("a prep that makes no breakfast batch shows its mains alone", () => {
  const bare = { ...prep, breakfast: null, breakfast_name: null };
  S.plan = { ...plan, kitchen: { ...plan.kitchen, preps: [bare] } };
  assert.ok(!viewFood().includes("<li><b></b></li>"));
  assert.ok(!prepLine({ ...bare, mains: ["M1"] }).includes("breakfast"));
});

test("a plan from before the Food tab still draws", () => {
  const { kitchen, ...old } = plan;
  S.plan = old;
  assert.match(viewFood(), /next plan/);
  assert.equal(mealItem({ kind: "recipe", ref: "M1", name: "M1 Sample stew" }), "M1 Sample stew");
  assert.ok(!prepLine({ ...prep, mains: ["M1"] }).includes("button"));
  assert.equal(foodLink(), "");
});
