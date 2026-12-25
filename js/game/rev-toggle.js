'use strict';

// ---- the REV toggle: one press holds the pedal down for a while ---------------------------------
// Only the timer: the simulation (simulation.js) counts it down and tells the engine to rev while it is on, so it stands
// still whenever the game does. It is never saved. Runs without a browser: see tests/rev-toggle.test.js.

const REV_TOGGLE_SECONDS = 20;       // how long one press lasts

function createRevToggle() {
  let left = 0;
  return {
    // switches it on for `seconds`, or off if it is on already. Returns whether it is on now.
    press(seconds = REV_TOGGLE_SECONDS) { left = left > 0 ? 0 : seconds; return left > 0; },
    advance(dt) { left = Math.max(0, left - dt); },
    off() { left = 0; },
    get on() { return left > 0; },
    get left() { return left; },                             // seconds
  };
}
