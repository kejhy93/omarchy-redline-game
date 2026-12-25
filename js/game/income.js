'use strict';

// ---- income: what the engine's power is worth ---------------------------------------------------
// The one rule that turns power into dollars, the rate it gives now, and how long earning more will take at that rate.
// The run keeps the money; this only works out how much. Uses the parts catalogue (upgrades.js). Runs without a browser:
// see tests/income.test.js.

const DOLLARS_PER_KW = 1.2;          // per second, for each kW
const AVERAGE_OVER = 6;              // seconds, so a blip on the throttle doesn't swing the time left
const REV_BONUS = 2;                 // what revving below the hot line multiplies income by

// income bonus for being in a gear (0 = neutral): road speed is money
const gearBonus = (parts, gear) => (EFFECTS.gbox.gearIncome + EFFECTS.scg.gearIncome * parts.scg) * gear;

// dollars a second for this much power, in this gear and with what know-how multiplies income by; the REV bonus comes on top
const payRate = (power, parts, gear, bonus) => power * DOLLARS_PER_KW * bonus * (1 + gearBonus(parts, gear));

// REV_BONUS while the pedal is down and the coolant is not past the hot line, else 1
const revBonus = (engine, parts) => engine.revving && engine.temp <= hotLine(parts) ? REV_BONUS : 1;

function createIncome() {
  let rate = 0, average = 0;
  return {
    // Earns dt seconds of the engine's power for the run. It pays by the engine's payingGear, so feel never moves money.
    earn(dt, engine, run) {
      rate = payRate(engine.power, run.parts, engine.payingGear, run.bonus) * revBonus(engine, run.parts);
      run.earn(rate * dt);
      average += (rate - average) * (1 - Math.exp(-dt / AVERAGE_OVER));
    },
    forget() { rate = 0; average = 0; },                     // for a new engine, which has earned nothing yet
    // how many seconds earning this many dollars takes at the average rate, or null while there is hardly any income
    secondsToEarn(dollars) { return average > 0.01 ? dollars / average : null; },
    get rate() { return rate; },                             // dollars per second, now
  };
}
