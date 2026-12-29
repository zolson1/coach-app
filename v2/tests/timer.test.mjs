// The one timer (js/timer.js): started too early, it can start over or be cancelled without logging anything.
import { test, mock } from "node:test";
import assert from "node:assert/strict";

globalThis.document = { addEventListener() {}, visibilityState: "visible" };
const T = await import("../js/timer.js");

test("start over runs the same timer again from its full time, and the first run doesn't count", () => {
  mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"] });
  try {
    const held = [];
    T.start({ kind: "hold", mode: "up", secs: 25, onStop: (s) => held.push(s) });
    mock.timers.tick(14000);
    T.restart();
    assert.equal(T.state().elapsed, 0);
    assert.deepEqual(held, []);
    mock.timers.tick(25000);
    T.stop(true);
    assert.deepEqual(held, [25]);

    let ended = 0;
    T.start({ kind: "rest", mode: "down", secs: 180, onDone: () => { ended += 1; } });
    T.adjust(-30);
    mock.timers.tick(100000);
    T.restart();
    assert.equal(T.state().remaining, 180);
    mock.timers.tick(179000);
    assert.equal(ended, 0);
    mock.timers.tick(2000);
    assert.equal(ended, 1);
    T.restart();                                        // nothing running: nothing to start over
    assert.equal(T.state(), null);
  } finally { mock.timers.reset(); }
});

test("cancel (a stop that doesn't fire) logs nothing", () => {
  const held = [];
  T.start({ kind: "hold", mode: "up", secs: 25, onStop: (s) => held.push(s) });
  T.stop(false);
  assert.equal(T.state(), null);
  assert.deepEqual(held, []);
});
