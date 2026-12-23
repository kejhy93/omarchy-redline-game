'use strict';

// =============================================================================
// THE GAME — an idle engine. Everything visible is drawn flat, blueprint-style, on a 2D canvas that
// fills the window as one textured plane; the shop and money are HTML.
//   Power = torque × RPM. Dollars flow from power. Heat flows from power too, and the cooling loop
//   (radiator, fan, pump) carries it away; past 105 °C the ECU pulls RPM until it cools.
// =============================================================================

const FIRING_ORDERS = [[0], [0, 1], [0, 2, 1], [0, 2, 3, 1], [0, 1, 3, 4, 2], [0, 4, 2, 5, 1, 3], [0, 2, 4, 6, 1, 3, 5], [0, 5, 1, 4, 7, 2, 6, 3]];

// Shop groups, by engine system. Each has its own accent colour (a PALETTE key) and owns a run of hotkeys.
const GROUPS = [
  { id: 'block', name: 'BLOCK', color: 'accent' },
  { id: 'fuel', name: 'FUEL & AIR', color: 'orange' },
  { id: 'valve', name: 'VALVETRAIN', color: 'yellow' },
  { id: 'induct', name: 'INDUCTION', color: 'magenta' },
  { id: 'exhaust', name: 'EXHAUST', color: 'red' },
  { id: 'drive', name: 'DRIVETRAIN', color: 'blue' },
  { id: 'cool', name: 'COOLING', color: 'cyan' },
];
const SC_TYPES = ['Roots', 'Twin-screw', 'Centrifugal'];
const scType = lv => SC_TYPES[lv >= 6 ? 2 : lv >= 3 ? 1 : 0];
const HEADER_TYPES = ['cast manifold', '4-1 headers', 'tri-Y headers', 'equal-length headers'];
const FUEL_TYPES = ['pump 91', 'pump 98', 'E85', 'race fuel'];
// income bonus per engaged gear while revving: road speed is money
const gearBonus = parts => 0.06 + 0.02 * parts.scg;

// The parts, in shop order. Every one is a physical piece that shows up in the drawing. `key` is its fixed
// hotkey: digits for the first engine parts, the bottom letter row (Z…N) for cooling, the top row (W E T Y U I) for the
// later block and fuel parts, the home row (A…J) for induction and exhaust, and K L , . for the drivetrain. Saves are keyed by id, so order is free.
// `unlock` and `now` (the shop's current-value text) get the fitted parts; `now` also gets the engine's stats.
// `excludes` names a part that can't be fitted alongside this one in the same run.
const UPGRADES = [
  // ---- block
  { id: 'cyl', group: 'block', key: '1', name: 'Cylinder', desc: 'Bolt on another piston: longer crank, -6% redline', base: 150, growth: 10, max: 8,
    now: (s, parts) => `${parts.cyl} of 8 cylinders` + (parts.cyl > 1 ? `, redline -${Math.round((1 - s.crankLoss) * 100)}%` : '') },
  { id: 'bore', group: 'block', key: '2', name: 'Wider bore', desc: '+25% torque per piston', base: 10, growth: 1.18, perPiston: true,
    now: s => `${fmt(s.tqCyl)} Nm per piston` },
  { id: 'crank', group: 'block', key: '3', name: 'Forged crank', desc: '+400 RPM redline, heavier flywheel', base: 100, growth: 1.25, excludes: 'fly',
    now: (s, parts) => `redline ${s.redline} rpm` + (parts.cyl > 1 ? ` (${s.redlineRaw} before the long crank)` : '') },
  { id: 'fly', group: 'block', key: 'W', name: 'Light flywheel', desc: '+350 RPM redline, revs much quicker, rougher idle', base: 110, growth: 1.25, excludes: 'crank',
    now: s => `redline ${s.redline} rpm` },
  { id: 'comp', group: 'block', key: 'E', name: 'Higher compression', desc: '+8% torque, +6% heat, knocks earlier', base: 2500, growth: 3, max: 3,
    unlock: parts => parts.bore >= 8, needs: 'Wider bore Lv 8', now: (s, parts) => `${(9.5 + parts.comp).toFixed(1)}:1` },
  { id: 'pin', group: 'block', key: '4', name: 'Offset wrist pin', desc: '+5% torque, -8% heat: less friction', base: 800, growth: 1, max: 1,
    unlock: parts => parts.bore >= 5, needs: 'Wider bore Lv 5' },
  // ---- fuel & air
  { id: 'inj', group: 'fuel', key: '5', name: 'Fuel injectors', desc: '+30% torque', base: 60, growth: 1.2, perPiston: true,
    unlock: parts => parts.bore >= 2, needs: 'Wider bore Lv 2' },
  { id: 'throttle', group: 'fuel', key: '6', name: 'Throttle pedal', desc: 'Hold REV, Space or the mouse to rev', base: 250, growth: 1, max: 1,
    unlock: parts => parts.cam >= 1, needs: 'Sport camshaft Lv 1' },
  { id: 'cai', group: 'fuel', key: 'T', name: 'Cold air intake', desc: '+4% torque, -5% heat: a cooler charge', base: 900, growth: 2.5, max: 3,
    unlock: parts => parts.inj >= 3, needs: 'Fuel injectors Lv 3' },
  { id: 'itb', group: 'fuel', key: 'Y', name: 'Individual throttle bodies', desc: '+15% torque, snappy throttle', base: 5000, growth: 1, max: 1,
    unlock: parts => parts.throttle >= 1 && parts.cyl >= 2, needs: 'Throttle pedal and 2 cylinders' },
  { id: 'stack', group: 'fuel', key: 'U', name: 'Velocity stacks', desc: '+6% torque at the redline, none at idle', base: 8000, growth: 2.5, max: 3,
    unlock: parts => parts.itb >= 1, needs: 'Individual throttle bodies' },
  { id: 'race', group: 'fuel', key: 'I', name: 'Race fuel', desc: 'Runs 3 °C hotter before the ECU cuts, knocks later', base: 1500, growth: 4, max: 3,
    unlock: parts => parts.spark >= 2, needs: 'Spark advance Lv 2', now: (s, parts) => `${FUEL_TYPES[parts.race]}, cuts at ${hotLine(parts)} °C` },
  // ---- induction: a turbo or a supercharger, never both
  { id: 'turbo', group: 'induct', key: '7', name: 'Turbocharger', desc: '+60% torque, +25% heat', base: 3000, growth: 1.6, excludes: 'sc',
    unlock: parts => parts.cyl >= 2, needs: '2 cylinders' },
  { id: 'sc', group: 'induct', key: 'G', name: 'Supercharger', desc: '+45% torque, +30% heat, no lag', base: 1800, growth: 1.6, excludes: 'turbo',
    unlock: parts => parts.inj >= 4, needs: 'Fuel injectors Lv 4', now: (s, parts) => `${scType(parts.sc)} blower` },
  { id: 'wg', group: 'induct', key: 'H', name: 'Wastegate', desc: '+15% turbo torque, +10% turbo heat', base: 9000, growth: 3, max: 3,
    unlock: parts => parts.turbo >= 1, needs: 'Turbocharger Lv 1' },
  { id: 'bov', group: 'induct', key: 'J', name: 'Blow-off valve', desc: 'Vents boost on lift-off, no more flutter', base: 1200, growth: 1, max: 1,
    unlock: parts => parts.turbo >= 1, needs: 'Turbocharger Lv 1' },
  // ---- exhaust
  { id: 'hdr', group: 'exhaust', key: 'A', name: 'Headers', desc: '+6% torque: 4-1, then tri-Y, then equal-length', base: 3000, growth: 2.5, max: 3,
    unlock: parts => parts.cyl >= 2, needs: '2 cylinders', now: (s, parts) => HEADER_TYPES[parts.hdr] },
  { id: 'muf', group: 'exhaust', key: 'S', name: 'Free-flow muffler', desc: '+5% torque, louder', base: 6000, growth: 1, max: 1,
    unlock: parts => parts.hdr >= 1, needs: 'Headers Lv 1' },
  { id: 'pipes', group: 'exhaust', key: 'D', name: 'Straight pipes', desc: '+8% torque, loud and raw', base: 40000, growth: 1, max: 1,
    unlock: parts => parts.muf >= 1, needs: 'Free-flow muffler' },
  { id: 'cat', group: 'exhaust', key: 'F', name: 'Cat delete', desc: '+6% torque, +5% heat, more crackle', base: 12000, growth: 1, max: 1,
    unlock: parts => parts.hdr >= 1, needs: 'Headers Lv 1' },
  // ---- valvetrain & ignition
  { id: 'cam', group: 'valve', key: '8', name: 'Sport camshaft', desc: '+10% idle RPM', base: 25, growth: 1.2,
    now: s => s.idleRaw > s.redline ? 'held back by the redline' : `idles at ${Math.round(s.idle)} rpm` },
  { id: 'overlap', group: 'valve', key: '9', name: 'Valve overlap', desc: '+6% torque', base: 150, growth: 2.4, max: 4,
    unlock: parts => parts.cam >= 3, needs: 'Sport camshaft Lv 3', now: (s, parts) => `${20 * parts.overlap}° both valves open` },
  { id: 'spark', group: 'valve', key: '0', name: 'Spark advance', desc: '+6% torque, -4% heat', base: 40, growth: 2.2, max: 5,
    now: (s, parts) => `fires ${5 * parts.spark}° before TDC` },
  // ---- drivetrain: hold the rev and it climbs through the gears; each engaged gear adds to income
  { id: 'gbox', group: 'drive', key: 'K', name: 'Gearbox', desc: '+1 gear: +6% $ per gear while you hold the rev', base: 4000, growth: 3, max: 4,
    unlock: parts => parts.throttle >= 1, needs: 'Throttle pedal', now: (s, parts) => `${gearCount(parts)}-speed, in ${engine.gear || 'N'}` },
  { id: 'scg', group: 'drive', key: 'L', name: 'Straight-cut gears', desc: '+2% $ per gear, a loud gear whine', base: 15000, growth: 1, max: 1,
    unlock: parts => parts.gbox >= 2, needs: 'Gearbox Lv 2' },
  { id: 'dog', group: 'drive', key: ',', code: 'Comma', name: 'Dog box', desc: 'Near-instant shifts, a clunk on every one', base: 25000, growth: 1, max: 1,
    unlock: parts => parts.scg >= 1, needs: 'Straight-cut gears' },
  { id: 'mounts', group: 'drive', key: '.', code: 'Period', name: 'Solid engine mounts', desc: '+4% torque, the shake comes through', base: 7000, growth: 1, max: 1,
    unlock: parts => parts.cyl >= 3, needs: '3 cylinders' },
  // ---- cooling
  { id: 'rad', group: 'cool', key: 'Z', name: 'Radiator core', desc: '+35% heat exchange', base: 15, growth: 1.17,
    now: s => `sheds ${fmt(s.K)} kW per °C` },
  { id: 'fan', group: 'cool', key: 'X', name: 'Cooling fan', desc: '+30% airflow', base: 120, growth: 1.2,
    unlock: parts => parts.rad >= 2, needs: 'Radiator core Lv 2' },
  { id: 'oil', group: 'cool', key: 'C', name: 'Oil cooler', desc: '+30% heat exchange', base: 250, growth: 1.2,
    unlock: parts => parts.rad >= 3, needs: 'Radiator core Lv 3' },
  { id: 'pump', group: 'cool', key: 'V', name: 'Water pump', desc: '+30% coolant flow', base: 400, growth: 1.22,
    unlock: parts => parts.rad >= 4, needs: 'Radiator core Lv 4' },
  { id: 'ecu', group: 'cool', key: 'B', name: 'Smarter ECU map', desc: 'Gentler power cut when hot', base: 600, growth: 4, max: 3,
    unlock: parts => parts.spark >= 3, needs: 'Spark advance Lv 3', now: (s, parts) => `cuts to ${Math.round(s.cutFloor * 100)}% by ${Math.round(hotLine(parts) + s.cutSpan * (1 - s.cutFloor))} °C` },
  { id: 'ic', group: 'cool', key: 'N', name: 'Intercooler', desc: '-20% boost heat', base: 20000, growth: 5, max: 3,
    unlock: parts => parts.turbo >= 1 || parts.sc >= 1, needs: 'a turbo or supercharger', now: s => `boost heat +${Math.round(s.turboHeat * 100)}%` },
];
// each part's hotkey becomes a buy action (digits also answer on the numpad)
for (const u of UPGRADES) {
  u.cool = u.group === 'cool';
  ACTIONS[`buy_${u.id}`] = u.code ? [u.code] : /\d/.test(u.key) ? [`Digit${u.key}`, `Numpad${u.key}`] : [`Key${u.key}`];
}
const freshLevels = () => Object.fromEntries(UPGRADES.map(u => [u.id, u.id === 'cyl' ? 1 : 0]));
// the buying rules for a part, given the levels already fitted
const isMaxed = (u, parts) => u.max !== undefined && parts[u.id] >= u.max;
const excludedBy = (u, parts) => u.excludes && parts[u.excludes] > 0 ? UPGRADES.find(x => x.id === u.excludes) : null;
const isUnlocked = (u, parts) => !excludedBy(u, parts) && (!u.unlock || u.unlock(parts));
// each extra cylinder needs its own copy of a per-piston part, so those get pricier (bought levels are kept)
const pistonCost = parts => 1 + 0.4 * (parts.cyl - 1);
const costOf = (u, parts) => u.base * Math.pow(u.growth, u.id === 'cyl' ? parts.cyl - 1 : parts[u.id]) * (u.perPiston ? pistonCost(parts) : 1);
