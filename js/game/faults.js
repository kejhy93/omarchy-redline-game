'use strict';

// ---- faults: what goes wrong when the build outgrows the engine ----------------------------------
// A fault takes a share of the torque for as long as something strains the engine: nothing wears out, and a stock engine has
// none. Each has parts that ease it (`fixes` in the parts catalogue), and the shop keeps those back until the fault has shown
// up in the run. Uses the parts catalogue (upgrades.js) and turboPush() (engine.js). Runs without a browser: see
// tests/faults.test.js.

const FAULT_MAX = 0.25;              // the most torque one fault takes, so a bigger build still nearly always pays off
const FAULT_SHOWS_AT = 0.01;         // the loss at which the player is told, and the parts that ease it reach the shop

// how hard the charge is squeezed, in turbo levels: a wastegate lets each one push harder, and a step of compression counts for more
const cylinderPressure = parts => turboPush(parts) + parts.sc + 1.5 * parts.comp;
// RPM times cylinders: what a single stock coil can still charge for, and where its weak spark costs the most it can
const COIL_KEEPS_UP = 24000, COIL_WORST = 74000;
const FLOAT_FROM = 5500, FLOAT_SPAN = 26000;   // rpm; 1% of the torque for every 260 rpm past it, so the limit is at 12000

// Every fault:
//   id, name            `name` is what the gauges call it, in one or two short words
//   notice              what the player is told when it first shows up, without a full stop
//   misfires            true if it makes the engine drop firings, which is seen and heard: see conditions() in engine.js
//   strain(parts, at)   the share of torque it would take with nothing fitted against it: 0 or less for none, and
//                       FAULT_MAX is the limit. `at` is what the engine is doing: { rpm, top, throttle, temp }, where `top` is
//                       the RPM as a share of the redline. For the torque these are free of feel, so a fault never makes feel move
//                       money; that is why the boost, which follows the RPM you see, is not among them. conditions() may
//                       also ask with the RPM you see, but only for show.
// The loss is steady and never random: 8% of firings missed is 8% less torque.
const FAULTS = [
  // cylinder pressure blows the spark out: boost and compression both squeeze the charge, and the pedal fills the cylinder
  { id: 'blowout', name: 'misfire', notice: 'Misfiring: the pressure blows the spark out', misfires: true,
    strain: (parts, at) => 0.015 * (cylinderPressure(parts) - 1) * (0.4 + 0.6 * at.throttle) },
  // past FLOAT_FROM rpm the springs can't close the valves in time: only a crank or flywheel built to rev gets there
  { id: 'float', name: 'float', notice: 'Valves are floating', strain: (parts, at) => (at.rpm - FLOAT_FROM) / FLOAT_SPAN },
  // one coil sparks every cylinder, and between two firings it has less and less time to charge
  { id: 'weakspark', name: 'weak spark', notice: "The coil can't keep up with the firing", misfires: true,
    strain: (parts, at) => FAULT_MAX * (at.rpm * parts.cyl - COIL_KEEPS_UP) / (COIL_WORST - COIL_KEEPS_UP) },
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
