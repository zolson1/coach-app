# Coach v2: the app

The phone app for coach-v2 (build-plan T10). It lives here, beside v1's app at the site root, so both can
run during shadow mode (T11). It shares nothing with v1's app: its own storage (`coach2.` in localStorage),
its own service worker and cache, its own settings.

| Tab | What it does |
|---|---|
| **Today** | The engine's decision record for today: green, amber or red and why, each sore spot's call (train, swap, block, or a red flag and who to see), what it asks you this morning, a stop after a knock to the head (HEAD-006), the coach's note (when one passed the validator), the sessions with their caps and loads (and each module's steps), what was dropped (not made up), the busy-shift version, food, sleep and caffeine, the load, health checks to do or book (each with a button to mark it booked or done, TEST-002), and a warning when the ring, scale or watch has gone quiet (TEST-006) |
| **Week** | Today and the six days after it, from the same plan file |
| **Food** | From `plan.kitchen` (NUT-012): the next meal prep, with its shopping list by aisle and its cooking steps with start times (both tick off, on this phone only), portions, storage and what it feeds; the batch you're eating from; and every recipe, the one-offs for one or for two. In Today's Food card a meal opens its recipe, and a prep day has a button to its list and steps |
| **Check in** | The morning check-in (with up to 3 sore spots: where, pain 0–10, compared with yesterday, red flags, cleared by a clinician; INJ-001) and the shift check-in (their fields and scales come from the plan, so the rules in coach-v2 decide them), **Report a knock to the head** and what the clinician said (HEAD-006), **Enter a DEXA scan** (BC-004), **Health checks: booked or done** (every check in the plan, with its last date, appointment and next day; mark one booked, with times if you like, or done, or take either back; TEST-002), and **Tell the coach**: free text the coach turns into proposed check-ins, shown on a card. Nothing is sent as a check-in until you confirm it, and a value it couldn't read stays blank for you to fill in |
| **Skill** | The skill log (SKL-004, SKL-010): the block's two focus problems and each one's trend, today's focus, the leak that keeps coming back, and film notes. **After class: score it** takes a 1–5 score per problem (the words for each score come from the plan) and the one leak that kept coming back; **Film note** (only when you have film of a round) takes what you watched, the errors, the success and the next constraint, on one problem. The Today tab shows today's focus before class and a **Log** button on each class. **Today's videos** (SKL-012; on Today too) are the clips to watch or recall, with where to press play and stop; mark each watched, or how much came back. The after-class form asks what class was about, and the next videos follow it. **The curriculum** lists every lesson with its progress |

Behind the bottle in the header, off the tabs: **Skincare** (`plan.skincare`, MED-009). When to shower and what to use on each of the seven days, following that day's sessions and shift, then every situation to look up (two classes in a row, coming off shift, two shifts in a row, after a fire and so on) and what to do about a spot on your skin. Read-only.

**The session runner** (Start on a lifting session): warm-up ramps, plate math, RPE logging, rests and holds,
and the in-session rules (STR-010: a set over the RPE cap or a grind lowers the remaining sets; the second
grind ends the lift; a power lift ends on its first grind; load never goes up in the session). A timer started too
early can **Start over**; a hold can also be cancelled, and the last hold or ticked set undone. Every number
it uses comes from the plan file: the loads and warm-ups in each block, the cuts and rests in `plan.runner`,
the plates and bar weights from coach-v2's `profile/athlete.yaml`. The app holds no coaching number of its own.
Each exercise shows its form cues (`how`, coach-v2's STR-002) until it's done; on Today they open under **How to do it**.
A one-sided exercise reads "a side", and a one-sided hold is timed once per side before it counts as a set.

**The guided runner** (Start on an on-shift module, M3–M11 of OCC-006, or the daily mobility, MOB-001): each step's
drill, how to do it and its dose, from coach-v2's rules (`coach.modules`). It times the timed pieces: a count-up for a
hold with a range (STR-007's isometrics, said out loud like the runner's holds), a countdown otherwise, a switch
between sides and the rest between sets, which start on their own; a reps set is ticked off. Zone 2 shows its
heart-rate band (COND-001), the downshift a breathing pacer (REC-004), imagery the block's focus problems (SKL-010), and M10
the day's instructional clips with their buttons (SKL-012), with a film note only if you have film of a round. A step can be skipped or done out of order; a skipped step is just skipped
(LOAD-002). Finishing writes a session log with what was done of each step.

- **Data:** the plan is read from coach-v2's `app-data` branch (`out/app/plan.json`, version 2), never `main`.
  The app commits check-ins and the skill log to `app-logs/ops/`, finished sessions to `app-logs/` (schema `v: 1`, v2's
  exercise keys) and free text to `app-requests/` on that branch; the coach answers in `out/app/responses/`.
  A check-in shows as sent until the next plan lists it in `applied_ops` (Today marks the question it answers as sent),
  and a finished session shows **Done ✓** (from this phone, or once the plan lists its log in `ingested`). A push
  starts the coach's run (app-data's `app-push.yml`), so for a few minutes after a send the open app looks for the new plan.
- **Unfinished sessions:** a session keeps its own copy of the plan's run (or module), so one cut short by a call
  (OCC-002) can still be saved after the plan has moved on. On its own day it opens again with the app; from an
  earlier day it waits on Today: *Save what I did*, *Open it* or *Discard*.
- **Forms:** a bottom sheet is drawn once when it opens, so coming back to the app (to read Oura, say) or a sync
  finishing never wipes a half-filled check-in; "Tell the coach" keeps its text until it's sent. The shift check-in
  offers the shift the plan asks about, else the last day on duty from the plans this phone has read.
- **Offline:** the shell is cached by `sw.js`; the plan, the send queue and an unfinished session wait in localStorage.

Install: open https://zolson1.github.io/coach-app/v2/ in Chrome on the phone → ⋮ → *Add to Home screen* →
paste a fine-grained token with **Contents: Read and write on zolson1/coach-v2 only**. (It needs the
`app-data` branch and the scheduled run from build-plan T11 before there's a plan to show.)

Dev: from the repository root, `python3 -m http.server 8765`, then
`http://localhost:8765/v2/?dev=tests/fixtures/plan.json`: reads the sample plan, keeps everything it would commit
in localStorage, and fakes the coach's answer to free text.

Tests: `npm test` (v1's and v2's; `.github/workflows/ci.yml` runs them on every pull request). `tests/fixtures/plan.json` is a plan file the engine wrote, with every personal
detail replaced (made-up health checks; made-up recipes; no meals, readings or instructors; made-up training maxes; dates moved), because
this repository is public. Regenerate it from coach-v2 when the plan file changes:
`python3 tools/brief.py --app-sample ../coach-app/v2/tests/fixtures/plan.json`.
