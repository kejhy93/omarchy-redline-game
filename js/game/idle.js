'use strict';

// ---- idle: what a build earns left alone, and what more levels would add to it -------------------
// Worked out from the parts alone, not from the engine that is running, so the pedal, a cold start and the coolant of the
// moment don't move it. It settles the same rules the engine steps (engine.js, faults.js), and pays them by income.js's.
// `milestones` says whether the run's parts have theirs: see upgrades.js. Also uses the parts catalogue (upgrades.js). Runs without a browser: see tests/idle.test.js.

const NOISE = 0.005;                 // dollars a second: less than this prints as $0.00, so it is no change
const NOISE_SHARE = 1e-9;            // of the income: the same, for a big one, whose sums round off more coarsely

// Where an engine with these parts ends up, left idling: the coolant temperature `temp` (°C), the `rpm` and `power` (kW) the
// ECU leaves it, the `income` in dollars a second, and whether it `overheats`, which is to say wears. `bonus` is what
// know-how multiplies income by.
function settleIdle(parts, bonus, milestones) {
  requireMilestones(milestones);
  const s = stats(parts, milestones);
  const at = temp => {
    const rpm = s.idle * derateAt(s, temp);
    const losses = faultLosses(parts, { rpm, top: rpm / s.redline, throttle: 0, temp });
    return { rpm, ...outputAt(parts, s, 0, rpm, losses) };
  };
  const heading = temp => AMBIENT + at(temp).heatGen / s.K;   // where the coolant goes from here
  // Up to the hot line the heat doesn't depend on the temperature (the ECU cuts nothing, and knock still heats), so it
  // settles where the heat at the line takes it. Past the line the ECU takes RPM, and heat, away: bisect for the balance.
  let temp = heading(s.hot);
  if (temp > s.hot) {
    let lo = s.hot, hi = Math.min(TEMP_MAX, temp);
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (heading(mid) > mid) lo = mid; else hi = mid; }
    temp = hi;
  }
  const { rpm, power } = at(temp);
  return { temp, rpm, power, income: payRate(power, parts, 0, bonus), overheats: temp > s.hot };
}

// The temperature idle would settle at after `levels` more of a part, if they take it from under the hot line to over it;
// else null.
function crossingTemp(part, parts, levels, milestones) {
  requireMilestones(milestones);
  if (settleIdle(parts, 1, milestones).overheats) return null;
  const after = settleIdle(levelsUp(part, parts, levels).parts, 1, milestones);
  return after.overheats ? after.temp : null;
}

// What `levels` more of a part would do to idle income, or null when there is nothing to tell: no change, or the idle income
// a part for revving gives up. `gain` is in dollars a second, and below 0 for a loss. `overheats`: the engine would settle
// past the hot line, whether or not it does already. `seconds` is how long the gain takes to pay the price back, or null
// where there is no honest answer: a loss, or a gain that comes with wear.
function payback(part, parts, bonus, levels, milestones) {
  requireMilestones(milestones);
  const up = levelsUp(part, parts, levels);
  const before = settleIdle(parts, bonus, milestones), after = settleIdle(up.parts, bonus, milestones), gain = after.income - before.income;
  if (Math.abs(gain) < Math.max(NOISE, NOISE_SHARE * before.income) || gain < 0 && part.forRevs) return null;
  return { gain, cost: up.cost, levels: up.levels, overheats: after.overheats, seconds: gain > 0 && !after.overheats ? up.cost / gain : null };
}
