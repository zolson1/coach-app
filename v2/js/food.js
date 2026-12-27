// The Food tab (NUT-012): the next meal prep to shop for and cook, the batch you're eating from, and every recipe.
// All of it is plan.kitchen, from coach-v2's coach.kitchen: the amounts come scaled, and nothing here computes one.
// What you tick off (shopping, steps) stays on this phone, per prep.
import { S, A, esc, rules, store, today, L, render, openSheet } from "./core.js";

const AISLES = { meat: "Meat", dairy: "Eggs and dairy", produce: "Produce", frozen: "Frozen", dry_goods: "Cans and dry goods", at_home: "Check at home" };
const KINDS = [["one_off", "One-offs, 30 min or less"], ["breakfast", "Breakfast"], ["main", "Batch mains"], ["snack", "Shakes and snacks"]];

const ticks = () => store.get("prepTicks", {});
const ticked = (date, key) => !!ticks()[date]?.includes(key);
const kitchen = () => S.plan?.kitchen || null;   // a plan from before the Food tab has none
const card = (id) => kitchen()?.recipes.find((r) => r.id === id) || null;

const macros = (m) => `${m.kcal} kcal · P ${m.p} · C ${m.c} · F ${m.f} g`;
const ingredients = (lines) => `<ul class="plain small">${lines.map((i) => `<li>${esc(i.text)} <span class="muted">${i.grams} g</span></li>`).join("")}</ul>`;
const open = (key) => (S.foodOpen.has(key) ? "open" : "");
// A section that stays as you left it through a render (a sync finishing, a tick).
const fold = (key, title, body, cls = "") => `<details class="${cls}" id="fold-${esc(key)}" ${open(key)}><summary data-a="food-fold" data-k="${esc(key)}">${title}</summary>${body}</details>`;

function check(date, key, text) {
  const on = ticked(date, key);
  return `<div class="check tall ${on ? "done" : ""}"><button class="tick" data-a="food-tick" data-d="${esc(date)}" data-k="${esc(key)}" aria-pressed="${on}" aria-label="Done">${on ? "✓" : ""}</button>${text}</div>`;
}

function shopping(p) {
  const items = p.shopping.flatMap((a) => a.items);
  const left = items.filter((i) => !ticked(p.date, `buy:${i.food}`)).length;
  const body = `${p.shopping.map((a) => `<p class="sub">${esc(AISLES[a.aisle] || a.aisle)}</p>
    ${a.items.map((i) => check(p.date, `buy:${i.food}`, `<div><span><b>${esc(i.name)}</b>: ${esc(i.amount)}</span>
      ${i.pack ? `<br><span class="small muted">${esc(i.pack)}${i.unconfirmed ? " (pack size not checked)" : ""}</span>` : ""}</div>`)).join("")}`).join("")}
    ${p.shopping_notes.map((n) => `<p class="small muted">${esc(n)}</p>`).join("")}`;
  return fold(`${p.date}:shop`, `Shopping list <span class="muted small">${left ? `${left} to get` : "all ticked"}</span>`, body);
}

function steps(p) {
  const done = p.steps.filter((s, i) => ticked(p.date, `step:${i}`)).length;
  const body = p.steps.map((s, i) => check(p.date, `step:${i}`, `<div class="prep-step">
      <span><b>${s.by ? "By " : ""}${esc(s.time)} · ${esc(s.title)}</b></span>
      ${s.ingredients.length ? ingredients(s.ingredients) : ""}
      <ol class="plain">${s.how.map((h) => `<li>${esc(h)}</li>`).join("")}</ol>
      ${s.note ? `<p class="small muted">${esc(s.note)}</p>` : ""}</div>`)).join("");
  return fold(`${p.date}:cook`, `Cooking steps <span class="muted small">${done} of ${p.steps.length} done</span>`,
    `${body}<p class="small muted">Start times are estimates. The oven, the pans and you decide.</p>`);
}

function portions(p) {
  const name = (id) => p.mains.find((m) => m.recipe === id)?.name || id;
  return fold(`${p.date}:keep`, "Portions and storage", `<ul class="plain">
    ${p.mains.map((m) => `<li><b>${esc(m.name)}</b>: ${m.servings} servings, ${m.fridge} in the fridge and ${m.freezer} in the freezer${m.storage ? `<br><span class="small muted">${esc(m.storage)}</span>` : ""}</li>`).join("")}
    </ul><ul class="plain small">${p.storing.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    ${p.days.length ? `<p class="sub">What it feeds</p><ul class="plain small">${p.days.map((d) => `<li><b>${esc(L.fmtDate(d.date))}</b>${d.meals.map((m) =>
    `<br>${esc(m.slot)}${m.for_two ? " for two" : ""}: ${esc(name(m.recipe))}${m.carbs ? ` + ${esc(m.carbs)}` : ""}`).join("")}</li>`).join("")}</ul>` : ""}`);
}

function prepCard(p, t) {
  const past = p.date < t;
  const title = p.date === t ? "Meal prep today" : past ? `The batch from ${L.fmtDate(p.date)}` : `Next meal prep: ${L.fmtDate(p.date)}`;
  return `<section class="card" id="prep-${esc(p.date)}"><h2>${esc(title)}${rules(p.rules)}</h2>
    <p class="small muted">${past ? "" : `${esc(p.window[0])} to ${esc(p.window[1])} · `}feeds ${esc(L.fmtDate(p.feeds[0]))} to ${esc(L.fmtDate(p.feeds[1]))}</p>
    <ul class="plain">${p.mains.map((m) => `<li><b>${esc(m.name)}</b> <span class="muted small">${m.servings} servings${m.times !== 1 ? `, ${m.times} x the recipe` : ""}</span></li>`).join("")}
      ${p.breakfast_name ? `<li><b>${esc(p.breakfast_name)}</b></li>` : ""}</ul>
    ${p.notes.map((n) => `<p class="small muted">${esc(n)}</p>`).join("")}
    ${shopping(p)}${steps(p)}${portions(p)}</section>`;
}

function recipeButton(r) {
  const serves = r.sizes.map((s) => s.serves).join(" or ");
  return `<button class="session" data-a="recipe" data-k="${esc(r.id)}"><span class="s-title">${esc(r.name)}</span>
    <span class="s-sub muted">serves ${esc(serves)} · each ${esc(macros(r.macros))}</span></button>`;
}

export function viewFood() {
  const k = kitchen(), t = today();
  if (!k) return `<p class="banner">The recipes and prep steps come with the coach's next plan.</p>`;
  const now = k.preps.filter((p) => p.date >= t), past = k.preps.filter((p) => p.date < t);
  const group = ([kind, title]) => {
    const list = k.recipes.filter((r) => r.kind === kind);
    return list.length ? fold(`kind:${kind}`, `${title} <span class="muted small">${list.length}</span>`, `<div class="recipe-list">${list.map(recipeButton).join("")}</div>`, "card") : "";
  };
  return `${[...now, ...past].map((p) => prepCard(p, t)).join("")}
    ${now.length ? "" : `<p class="banner">No prep planned yet.</p>`}
    ${KINDS.map(group).join("")}`;
}

// ------------------------------------------------------------------ one recipe, in the sheet
function sizeHtml(s) {
  return `${ingredients(s.ingredients)}<ol class="plain">${s.method.map((m) => `<li>${esc(m)}</li>`).join("")}</ol>`;
}

function sheet(r) {
  const last = r.sizes.length - 1;   // the biggest first: most one-offs are dinner for two
  return `<div class="sheet"><h3>${esc(r.name)}</h3>
    <p class="small muted">One serving (${esc(r.serving)}): ${esc(macros(r.macros))}</p>
    ${last ? `<div class="setsel">${r.sizes.map((s, i) => `<button class="seg ${i === last ? "on" : ""}" aria-pressed="${i === last}" data-a="recipe-size" data-i="${i}">For ${s.serves}</button>`).join("")}</div>`
      : `<p class="small muted">Makes ${r.sizes[0].serves}</p>`}
    ${r.sizes.map((s, i) => `<div class="recipe-size" ${i === last ? "" : "hidden"}>${sizeHtml(s)}</div>`).join("")}
    ${r.serve_with ? `<p class="small">One carb portion to go with it: ${esc(r.serve_with)}</p>` : ""}
    ${r.note ? `<p class="small">${esc(r.note)}</p>` : ""}
    ${r.storage ? `<p class="small muted">${esc(r.storage)}</p>` : ""}
    <button class="btn" data-a="close">Close</button></div>`;
}

// ------------------------------------------------------------------ links from the day's Food card
// A meal's item: a recipe opens in the sheet; anything else, or a recipe this plan has no card for, is plain text.
export function mealItem(i) {
  return i.kind === "recipe" && card(i.ref) ? `<button class="link meal" data-a="recipe" data-k="${esc(i.ref)}">${esc(card(i.ref).name)}</button>` : esc(i.name);
}

export function prepLine(prep) {
  const name = (id) => esc(card(id)?.name || id);
  return `<div class="flash">Meal prep ${L.rng(prep.window)}: ${prep.mains.map(name).join(" + ")}${prep.breakfast ? `, breakfast ${name(prep.breakfast)}` : ""}
    ${kitchen()?.preps.some((p) => p.date === prep.date) ? `<div class="toolrow left"><button class="btn sm primary" data-a="food-prep" data-d="${esc(prep.date)}">Shopping list and steps</button></div>` : ""}</div>`;
}

export const foodLink = () => (kitchen() ? `<div class="toolrow left"><button class="btn sm" data-a="food-one-offs">One-off recipes</button></div>` : "");

function goTo(key, id) {
  S.foodOpen.add(key);
  A.tab({ t: "food" });
  document.getElementById(id)?.scrollIntoView();
}

Object.assign(A, {
  recipe(d) { const r = card(d.k); if (r) openSheet(sheet(r)); },
  "recipe-size"(d, el) {
    const box = el.closest(".sheet");
    box.querySelectorAll(".seg").forEach((b, i) => { b.classList.toggle("on", i === +d.i); b.setAttribute("aria-pressed", i === +d.i); });
    box.querySelectorAll(".recipe-size").forEach((x, i) => { x.hidden = i !== +d.i; });
  },
  "food-tick"(d) { store.set("prepTicks", L.tick(ticks(), d.d, d.k, (kitchen()?.preps || []).map((p) => p.date))); render(); },
  "food-fold"(d, el) {
    const box = el.parentElement;
    box.open = !box.open;
    if (box.open) S.foodOpen.add(d.k); else S.foodOpen.delete(d.k);
  },
  "food-prep"(d) { goTo(`${d.d}:cook`, `prep-${d.d}`); },
  "food-one-offs"() { goTo("kind:one_off", "fold-kind:one_off"); },
});
