'use strict';

// ---- faults: what goes wrong when the build outgrows the engine ----------------------------------
// A fault takes a share of the torque for as long as something strains the engine: nothing wears out, and a stock engine has
// none. Each has parts that ease it (`fixes` in the parts catalogue), and the shop keeps those back until the fault has shown
// up in the run. Uses the parts catalogue (upgrades.js). Runs without a browser: see tests/faults.test.js.

const FAULT_MAX = 0.25;              // the most torque one fault takes, so a bigger build still nearly always pays off
const FAULT_SHOWS_AT = 0.01;         // the loss at which the player is told, and the parts that ease it reach the shop

// How hard the engine knocks: hot coolant, lots of spark advance or compression, and load; better fuel pushes it back. From 0 to
// 1.3, with every part against it. Compression counts for less than spark, and knock swells slowly with the heat: otherwise one
// more level of it could cost a well-cooled engine more than it gives. What is heard and what is lost both follow this: the ping
// is at its loudest from 1 on.
function knocking(parts, { temp, throttle }) {
  const from = 95 - parts.comp + 5 * parts.race;                          // °C
  return Math.min(1, Math.max(0, (temp - from) / 30)) * (parts.spark / 5 + 0.1 * parts.comp) * (0.3 + 0.7 * throttle);
}

// Every fault:
//   id, name            `name` is what the gauges call it, in one short word
//   notice              what the player is told when it first shows up, without a full stop
//   misfires            true if it makes the engine drop firings, which is heard: see conditions() in engine.js
//   heats               true if the torque it takes still heats the coolant; otherwise that power, and its heat, is never made
//   strain(parts, at)   the share of torque it would take with nothing fitted against it: 0 or less for none, and
//                       FAULT_MAX is the limit. `at` is what the engine is doing: { rpm, top, throttle, temp }, where `top` is
//                       the RPM as a share of the redline. These are free of feel, so a fault never makes feel move money;
//                       that is why the boost, which follows the RPM you see, is not among them.
// The loss is steady and never random: 8% of firings missed is 8% less torque.
const FAULTS = [
  { id: 'knock', name: 'knock', notice: 'The engine is knocking', heats: true,         // the heat goes into the cylinder walls
    strain: (parts, at) => 0.17 * (knocking(parts, at) - 0.5) },          // a lighter ping costs nothing
];
for (const fault of FAULTS) Object.freeze(fault);
Object.freeze(FAULTS);

// the parts that ease a fault
const curesFor = id => UPGRADES.filter(u => u.fixes === id);
// gathered once, since the engine asks every step
const CURES = Object.fromEntries(FAULTS.map(({ id }) => [id, curesFor(id)]));
// the share of a fault that is left with these parts fitted: 1 = all of it
const faultLeft = (id, parts) => CURES[id].reduce((left, u) => left * (1 + u.effects.faultLoss * parts[u.id]), 1);

// the share of torque each fault takes right now, by fault id
function faultLosses(parts, at) {
  return Object.fromEntries(FAULTS.map(({ id, strain }) =>
    [id, Math.min(FAULT_MAX, Math.max(0, strain(parts, at))) * faultLeft(id, parts)]));
}
// what they take together, each from what the others leave; `counts` picks which faults to add up
const totalLoss = (losses, counts = () => true) =>
  1 - FAULTS.reduce((left, fault) => counts(fault) ? left * (1 - (losses[fault.id] ?? 0)) : left, 1);
// the share of the coolant's heat that goes with the lost torque: without this distinction knock would cool the engine that has
// it, and while the ECU is cutting, the RPM won back would hide what it costs
const heatSpared = losses => totalLoss(losses, fault => !fault.heats);
