'use strict';

// =============================================================================
// THE GAME — an idle engine. Everything visible is drawn flat, blueprint-style, on a 2D canvas that
// fills the window as one textured plane; the shop and money are HTML.
//   Power = torque × RPM. Dollars flow from power. Heat flows from power too, and the cooling loop
//   (radiator, fan, pump) carries it away; past 105 °C the ECU pulls RPM until it cools, and the engine wears.
// =============================================================================

const FIRING_ORDERS = [[0], [0, 1], [0, 2, 1], [0, 2, 3, 1], [0, 1, 3, 4, 2], [0, 4, 2, 5, 1, 3], [0, 2, 4, 6, 1, 3, 5], [0, 5, 1, 4, 7, 2, 6, 3],
  // 9 and up are a V: even indexes are one bank, odd ones the other, and the banks take turns firing
  [0, 5, 2, 7, 4, 1, 6, 3, 8], [0, 9, 8, 3, 2, 5, 4, 7, 6, 1], [0, 5, 2, 7, 4, 9, 6, 1, 8, 3, 10], [0, 1, 8, 9, 4, 5, 10, 11, 2, 3, 6, 7],
  [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5, 12], [0, 9, 4, 13, 2, 11, 6, 1, 8, 3, 12, 5, 10, 7], [0, 7, 2, 9, 4, 11, 6, 13, 8, 1, 10, 3, 12, 5, 14],
  [0, 3, 8, 11, 2, 15, 10, 7, 14, 13, 6, 5, 12, 1, 4, 9]];
const INLINE_MAX = 8;                // the most cylinders in one row: more are built as a V, two banks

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
const SPRING_TYPES = ['stock springs', 'stiffer springs', 'dual springs', 'titanium retainers'];
const FUEL_TYPES = ['pump 91', 'pump 98', 'E85', 'race fuel'];
const compressionRatio = parts => `${(9.5 + parts.comp).toFixed(1)}:1`;
const sparkAdvance = parts => 5 * parts.spark;       // degrees before TDC
const valveOverlap = parts => 20 * parts.overlap;    // degrees both valves are open

// The levels where a part takes a one-time step, its milestone: each one reached multiplies the part's own factor on a
// figure by `factor`. It goes by the level fitted now, so a part that drops below one loses it until it is bought back.
// The chargers' prices grow much faster, so their milestones come sooner.
// A run begun before there were milestones has none until it is rebuilt (run.milestones), so whatever works a figure
// out takes a `milestones` flag: pass the run's. A forgotten flag would quietly give an old run milestones, or take a new
// run's away, so settleIdle(), payback(), crossingTemp() and engine.start() refuse to go without one.
const PART_LEVELS = Object.freeze([25, 50, 100, 150]), CHARGER_LEVELS = Object.freeze([10, 20, 30, 40]);
const powerSteps = levels => Object.freeze({ levels, figure: 'torque', factor: 2 });
const COOLING_STEPS = Object.freeze({ levels: PART_LEVELS, figure: 'cooling', factor: 1.25 });

// a share as the shop writes it: 0.06 → +6%
const pct = share => `${share < 0 ? '-' : '+'}${Math.round(Math.abs(share) * 100)}%`;

// The parts, in shop order. Every one is a physical piece that shows up in the drawing. `key` is its fixed
// hotkey: digits for the first engine parts, the bottom letter row (Z…N) for cooling, the top row (W E T Y U I) for the
// later block and fuel parts, the home row (A…J) for induction and exhaust, and K L , . for the drivetrain. Saves are keyed by id, so order is free.
// `unlock` gets the fitted parts. `now` writes the shop's current-value text from the engine's stats, the fitted parts and the
// engine itself. The catalogue is frozen: what the shop says about a part right now is in offers.js.
// A level costs `base × growth` to the power of the levels bought; from level `late.from` on, `late` sets the price instead.
// `effects` holds what one level does, and is the only place those numbers live: the engine and the income add them up, and
// `desc` gets them to write the shop text (for several levels at once, see descFor()). Shares: 0.06 = 6% more per level, -0.04 = 4% less.
//   torque, heat, cooling, idle      multiply the engine's own; see multiplier()
//   hotLine (°C)                     adds to it
//   redline (rpm), redlineLoss       the first adds to the redline of a one-cylinder engine; then every extra cylinder takes
//                                    its loss as a share of that sum, so on a long crank +400 rpm gives less than 400.
//                                    Past INLINE_MAX a cylinder takes bankRedlineLoss instead: two banks share a shorter crank
//   boostHeat, turboTorque, turboHeat, intercooling, redlineTorque   act together in stats() and torqueAt(); turboTorque
//                                    also squeezes the charge harder, which can blow the spark out: see faults.js
//   gearIncome                       income per engaged gear
//   faultLoss                        takes this share off the fault the part `fixes`; see faults.js
// What a part does beyond a number (lag, inertia, when it knocks, sound) stays with the code that does it.
// `fixes` names the fault a part eases. The part stays out of the shop until that fault has shown up in the run. It needs a
// `max` low enough to leave some of the fault, and no `key`: a part without one is bought by clicking.
// `milestones` marks a part that takes a step at certain levels, on top of its effects: see powerSteps().
// `excludes` names a part that can't be fitted alongside this one in the same run.
// `forRevs` marks a part bought to rev, which costs some idle income on purpose: the shop doesn't show that as a loss.
const UPGRADES = [
  // ---- block
  { id: 'cyl', group: 'block', key: '1', name: 'Cylinder', effects: { redlineLoss: -0.06, bankRedlineLoss: -0.02 }, desc: (e, n, parts) => n > 1 ? `${n} more pistons: ${pct(redlineLost(parts.cyl) - redlineLost(parts.cyl + n))} redline`
      : `Another piston: ${pct(e.redlineLoss)} redline, ${pct(e.bankRedlineLoss)} past ${INLINE_MAX}`, base: 150, growth: 12, late: { from: INLINE_MAX, base: 5e9, growth: 5 }, max: 16,
    now: (s, parts, engine, u) => `${parts.cyl} of ${u.max} cylinders` + (parts.cyl > 1 ? `, redline -${Math.round((1 - s.crankLoss) * 100)}%` : '') },
  { id: 'bore', group: 'block', key: '2', name: 'Wider bore', milestones: powerSteps(PART_LEVELS), effects: { torque: 0.25 }, desc: e => `${pct(e.torque)} torque per piston`, base: 10, growth: 1.18, perPiston: true,
    now: s => `${fmt(s.tqCyl)} Nm per piston` },
  { id: 'crank', group: 'block', key: '3', name: 'Forged crank', effects: { redline: 400 }, desc: e => `+${e.redline} RPM redline, heavier flywheel`, base: 100, growth: 1.25, excludes: 'fly',
    now: (s, parts) => `redline ${s.redline} rpm` + (parts.cyl > 1 ? ` (${s.redlineRaw} before the long crank)` : '') },
  { id: 'fly', group: 'block', key: 'W', name: 'Light flywheel', effects: { redline: 350 }, desc: e => `+${e.redline} RPM redline, revs much quicker, rougher idle`, base: 110, growth: 1.25, excludes: 'crank', forRevs: true,
    now: s => `redline ${s.redline} rpm` },
  { id: 'comp', group: 'block', key: 'E', name: 'Higher compression', effects: { torque: 0.08, heat: 0.06 }, desc: e => `${pct(e.torque)} torque, ${pct(e.heat)} heat, knocks earlier`, base: 2500, growth: 3, max: 3,
    unlock: parts => parts.bore >= 8, needs: 'Wider bore Lv 8', now: (s, parts) => compressionRatio(parts) },
  { id: 'pin', group: 'block', key: '4', name: 'Offset wrist pin', effects: { torque: 0.05, heat: -0.08 }, desc: e => `${pct(e.torque)} torque, ${pct(e.heat)} heat: less friction`, base: 800, growth: 1, max: 1,
    unlock: parts => parts.bore >= 5, needs: 'Wider bore Lv 5' },
  // ---- fuel & air
  { id: 'inj', group: 'fuel', key: '5', name: 'Fuel injectors', milestones: powerSteps(PART_LEVELS), effects: { torque: 0.3 }, desc: e => `${pct(e.torque)} torque`, base: 60, growth: 1.2, perPiston: true,
    unlock: parts => parts.bore >= 2, needs: 'Wider bore Lv 2' },
  { id: 'throttle', group: 'fuel', key: '6', name: 'Throttle pedal', desc: 'Hold REV, Space or the mouse to rev', base: 250, growth: 1, max: 1,
    unlock: parts => parts.cam >= 1, needs: 'Sport camshaft Lv 1' },
  { id: 'cai', group: 'fuel', key: 'T', name: 'Cold air intake', effects: { torque: 0.04, heat: -0.05 }, desc: e => `${pct(e.torque)} torque, ${pct(e.heat)} heat: a cooler charge`, base: 900, growth: 2.5, max: 3,
    unlock: parts => parts.inj >= 3, needs: 'Fuel injectors Lv 3' },
  { id: 'itb', group: 'fuel', key: 'Y', name: 'Individual throttle bodies', effects: { torque: 0.15 }, desc: e => `${pct(e.torque)} torque, snappy throttle`, base: 5000, growth: 1, max: 1,
    unlock: parts => parts.throttle >= 1 && parts.cyl >= 2, needs: 'Throttle pedal and 2 cylinders' },
  { id: 'stack', group: 'fuel', key: 'U', name: 'Velocity stacks', effects: { redlineTorque: 0.06 }, desc: e => `${pct(e.redlineTorque)} torque at the redline, less lower down`, base: 8000, growth: 2.5, max: 3,
    unlock: parts => parts.itb >= 1, needs: 'Individual throttle bodies' },
  { id: 'race', group: 'fuel', key: 'I', name: 'Race fuel', effects: { hotLine: 3 }, desc: e => `Runs ${e.hotLine} °C hotter before the ECU cuts, knocks later`, base: 1500, growth: 4, max: 3,
    unlock: parts => parts.spark >= 2, needs: 'Spark advance Lv 2', now: (s, parts) => `${FUEL_TYPES[parts.race]}, cuts at ${hotLine(parts)} °C` },
  // ---- induction: a turbo or a supercharger, never both
  { id: 'turbo', group: 'induct', key: '7', name: 'Turbocharger', milestones: powerSteps(CHARGER_LEVELS), effects: { torque: 0.6, boostHeat: 0.25 }, desc: e => `${pct(e.torque)} torque, ${pct(e.boostHeat)} heat`, base: 3000, growth: 1.6, excludes: 'sc',
    unlock: parts => parts.cyl >= 2, needs: '2 cylinders' },
  { id: 'sc', group: 'induct', key: 'G', name: 'Supercharger', milestones: powerSteps(CHARGER_LEVELS), effects: { torque: 0.45, boostHeat: 0.3 }, desc: e => `${pct(e.torque)} torque, ${pct(e.boostHeat)} heat, no lag`, base: 1800, growth: 1.6, excludes: 'turbo',
    unlock: parts => parts.inj >= 4, needs: 'Fuel injectors Lv 4', now: (s, parts) => `${scType(parts.sc)} blower` },
  { id: 'wg', group: 'induct', key: 'H', name: 'Wastegate', effects: { turboTorque: 0.15, turboHeat: 0.1 }, desc: e => `${pct(e.turboTorque)} turbo torque, ${pct(e.turboHeat)} turbo heat`, base: 9000, growth: 3, max: 3,
    unlock: parts => parts.turbo >= 1, needs: 'Turbocharger Lv 1' },
  { id: 'bov', group: 'induct', key: 'J', name: 'Blow-off valve', desc: 'Vents boost on lift-off, no more flutter', base: 1200, growth: 1, max: 1,
    unlock: parts => parts.turbo >= 1, needs: 'Turbocharger Lv 1' },
  // ---- exhaust
  { id: 'hdr', group: 'exhaust', key: 'A', name: 'Headers', effects: { torque: 0.06 }, desc: e => `${pct(e.torque)} torque: 4-1, then tri-Y, then equal-length`, base: 3000, growth: 2.5, max: 3,
    unlock: parts => parts.cyl >= 2, needs: '2 cylinders', now: (s, parts) => HEADER_TYPES[parts.hdr] },
  { id: 'muf', group: 'exhaust', key: 'S', name: 'Free-flow muffler', effects: { torque: 0.05 }, desc: e => `${pct(e.torque)} torque, louder`, base: 6000, growth: 1, max: 1,
    unlock: parts => parts.hdr >= 1, needs: 'Headers Lv 1' },
  { id: 'pipes', group: 'exhaust', key: 'D', name: 'Straight pipes', effects: { torque: 0.08 }, desc: e => `${pct(e.torque)} torque, loud and raw`, base: 40000, growth: 1, max: 1,
    unlock: parts => parts.muf >= 1, needs: 'Free-flow muffler' },
  { id: 'cat', group: 'exhaust', key: 'F', name: 'Cat delete', effects: { torque: 0.06, heat: 0.05 }, desc: e => `${pct(e.torque)} torque, ${pct(e.heat)} heat, more crackle`, base: 12000, growth: 1, max: 1,
    unlock: parts => parts.hdr >= 1, needs: 'Headers Lv 1' },
  // ---- valvetrain & ignition
  { id: 'cam', group: 'valve', key: '8', name: 'Sport camshaft', effects: { idle: 0.1 }, desc: e => `${pct(e.idle)} idle RPM`, base: 25, growth: 1.2,
    now: s => s.idleRaw > s.idle ? 'held back by the redline' : `idles at ${Math.round(s.idle)} rpm` },
  { id: 'springs', group: 'valve', name: 'Valve springs', fixes: 'float', effects: { faultLoss: -0.3 }, desc: e => `${pct(e.faultLoss)} valve float`, base: 6000, growth: 4, max: 3,
    now: (s, parts) => SPRING_TYPES[parts.springs] },
  { id: 'overlap', group: 'valve', key: '9', name: 'Valve overlap', effects: { torque: 0.06 }, desc: e => `${pct(e.torque)} torque`, base: 150, growth: 2.4, max: 4,
    unlock: parts => parts.cam >= 3, needs: 'Sport camshaft Lv 3', now: (s, parts) => `${valveOverlap(parts)}° both valves open` },
  { id: 'coils', group: 'valve', name: 'Coil packs', fixes: 'weakspark', effects: { faultLoss: -0.3 }, desc: e => `${pct(e.faultLoss)} weak spark`, base: 12000, growth: 4, max: 3 },
  { id: 'spark', group: 'valve', key: '0', name: 'Spark advance', effects: { torque: 0.06, heat: -0.04 }, desc: e => `${pct(e.torque)} torque, ${pct(e.heat)} heat, knocks when hot`, base: 40, growth: 2.2, max: 5,
    now: (s, parts) => `fires ${sparkAdvance(parts)}° before TDC` },
  { id: 'plugs', group: 'valve', name: 'Iridium plugs', fixes: 'blowout', effects: { faultLoss: -0.3 }, desc: e => `${pct(e.faultLoss)} blown sparks`, base: 4000, growth: 3, max: 3 },
  // ---- drivetrain: hold the rev and it climbs through the gears; each engaged gear adds to income
  { id: 'gbox', group: 'drive', key: 'K', name: 'Gearbox', effects: { gearIncome: 0.06 }, desc: (e, n) => `+${n} gear${n > 1 ? 's' : ''}: ${pct(e.gearIncome / n)} $ per gear while you hold the rev`, base: 4000, growth: 6, late: { from: 4, base: 5e8, growth: 10 },
    unlock: parts => parts.throttle >= 1, needs: 'Throttle pedal', now: (s, parts, engine) => `${gearCount(parts)}-speed, in ${engine.gear || 'N'}` },
  { id: 'scg', group: 'drive', key: 'L', name: 'Straight-cut gears', effects: { gearIncome: 0.02 }, desc: e => `${pct(e.gearIncome)} $ per gear, a loud gear whine`, base: 15000, growth: 1, max: 1,
    unlock: parts => parts.gbox >= 2, needs: 'Gearbox Lv 2' },
  { id: 'dog', group: 'drive', key: ',', code: 'Comma', name: 'Dog box', desc: 'Near-instant shifts, a clunk on every one', base: 25000, growth: 1, max: 1,
    unlock: parts => parts.scg >= 1, needs: 'Straight-cut gears' },
  { id: 'mounts', group: 'drive', key: '.', code: 'Period', name: 'Solid engine mounts', effects: { torque: 0.04 }, desc: e => `${pct(e.torque)} torque, the shake comes through`, base: 7000, growth: 1, max: 1,
    unlock: parts => parts.cyl >= 3, needs: '3 cylinders' },
  // ---- cooling
  { id: 'rad', group: 'cool', key: 'Z', name: 'Radiator core', milestones: COOLING_STEPS, effects: { cooling: 0.35 }, desc: e => `${pct(e.cooling)} heat exchange`, base: 15, growth: 1.17,
    now: s => `sheds ${fmt(s.K)} kW per °C` },
  { id: 'fan', group: 'cool', key: 'X', name: 'Cooling fan', milestones: COOLING_STEPS, effects: { cooling: 0.3 }, desc: e => `${pct(e.cooling)} airflow`, base: 120, growth: 1.2,
    unlock: parts => parts.rad >= 2, needs: 'Radiator core Lv 2' },
  { id: 'oil', group: 'cool', key: 'C', name: 'Oil cooler', milestones: COOLING_STEPS, effects: { cooling: 0.3 }, desc: e => `${pct(e.cooling)} heat exchange`, base: 250, growth: 1.2,
    unlock: parts => parts.rad >= 3, needs: 'Radiator core Lv 3' },
  { id: 'pump', group: 'cool', key: 'V', name: 'Water pump', milestones: COOLING_STEPS, effects: { cooling: 0.3 }, desc: e => `${pct(e.cooling)} coolant flow`, base: 400, growth: 1.22,
    unlock: parts => parts.rad >= 4, needs: 'Radiator core Lv 4' },
  { id: 'ecu', group: 'cool', key: 'B', name: 'Smarter ECU map', desc: 'Gentler power cut when hot', base: 600, growth: 4, max: 3,
    unlock: parts => parts.spark >= 3, needs: 'Spark advance Lv 3', now: (s, parts) => `cuts to ${Math.round(s.cutFloor * 100)}% by ${Math.round(hotLine(parts) + s.cutSpan * (1 - s.cutFloor))} °C` },
  { id: 'ksensor', group: 'cool', name: 'Knock sensor', fixes: 'knock', effects: { faultLoss: -0.3 }, desc: e => `${pct(e.faultLoss)} knock`, base: 1000, growth: 3, max: 3 },
  { id: 'ic', group: 'cool', key: 'N', name: 'Intercooler', effects: { intercooling: -0.2 }, desc: e => `${pct(e.intercooling)} boost heat`, base: 20000, growth: 5, max: 3,
    unlock: parts => parts.turbo >= 1 || parts.sc >= 1, needs: 'a turbo or supercharger', now: s => `boost heat +${Math.round(s.turboHeat * 100)}%` },
];
for (const u of UPGRADES) {
  if (u.effects) {
    u.describe = u.desc;
    u.desc = u.describe(Object.freeze(u.effects), 1);
  }
  Object.freeze(u);
}
for (const g of GROUPS) Object.freeze(g);
Object.freeze(GROUPS); Object.freeze(UPGRADES);
// the key codes a part's hotkey answers to, if it has one: digits also answer on the numpad
const hotkeyCodes = ({ key, code }) => !key ? [] : code ? [code] : /\d/.test(key) ? [`Digit${key}`, `Numpad${key}`] : [`Key${key}`];
// the effects of each part that has any, by part id
const EFFECTS = Object.fromEntries(UPGRADES.filter(u => u.effects).map(u => [u.id, u.effects]));
function requireMilestones(flag) {
  if (typeof flag !== 'boolean') throw new TypeError(`say whether the run has milestones: got ${flag}`);
}
// how many milestones a part has passed at a level, and the level of the next one, or null when there is none
function milestonesReached(part, level, milestones = true) {
  if (!milestones) return 0;
  let n = 0;
  for (const at of part.milestones?.levels ?? []) if (level >= at) n++;
  return n;
}
const nextMilestone = (part, level) => part.milestones?.levels.find(at => at > level) ?? null;
// what `n` milestones of a part give, as the player is told: '×2 torque', '+25% cooling'
function milestoneText({ milestones: { figure, factor } }, n) {
  return `${figure === 'torque' ? `×${factor ** n}` : pct(factor ** n - 1)} ${figure}`;
}
// the parts behind each multiplied figure, as [part id, share per level, the part]: gathered once, since the engine asks every step
const MULTIPLIERS = Object.fromEntries(['torque', 'heat', 'cooling', 'idle'].map(figure =>
  [figure, UPGRADES.filter(u => u.effects && figure in u.effects).map(u => [u.id, u.effects[figure], u])]));
// What every part together multiplies one of the engine's figures by, at these levels. `bought` is the levels milestones
// go by, where `parts` counts a part for more than was bought: see the wastegate in stats().
function multiplier(figure, parts, bought = parts, milestones = true) {
  let x = 1;
  for (const [id, amount, part] of MULTIPLIERS[figure]) {
    x *= 1 + amount * parts[id];
    if (part.milestones?.figure === figure) x *= part.milestones.factor ** milestonesReached(part, bought[id], milestones);
  }
  return x;
}
const REPAIR_KEY = ';';
const freshLevels = () => Object.fromEntries(UPGRADES.map(u => [u.id, u.id === 'cyl' ? 1 : 0]));
// the buying rules for a part, given the levels already fitted
const isMaxed = (u, parts) => u.max !== undefined && parts[u.id] >= u.max;
const excludedBy = (u, parts) => u.excludes && parts[u.excludes] > 0 ? UPGRADES.find(x => x.id === u.excludes) : null;
// where a part stands: 'maxed', 'hidden' (it fixes a fault this run has not had), 'excluded' (by the part in its place),
// 'locked' (needs another part first) or 'open'. `faults` holds the ids of the faults the run has had. Buying and the shop
// both go by this.
const statusOf = (u, parts, faults) => u.fixes && !parts[u.id] && !faults.includes(u.fixes) ? 'hidden' : isMaxed(u, parts) ? 'maxed' : excludedBy(u, parts) ? 'excluded' : u.unlock && !u.unlock(parts) ? 'locked' : 'open';
// each extra cylinder needs its own copy of a per-piston part, so those get pricier (bought levels are kept)
const pistonCost = parts => 1 + 0.4 * (parts.cyl - 1);
const costOf = (u, parts) => {
  const level = parts[u.id], bought = u.id === 'cyl' ? level - 1 : level;          // the first cylinder came free
  const price = u.late && level >= u.late.from ? u.late.base * Math.pow(u.late.growth, level - u.late.from) : u.base * Math.pow(u.growth, bought);
  return price * (u.perPiston ? pistonCost(parts) : 1);
};
// Buying up to `levels` more of a part with `money` to spend: the parts fitted after it, what it costs and how many levels
// that is (fewer at the part's last level, or when the money runs out; none if it can't pay for the first).
function levelsUp(part, parts, levels = 1, money = Infinity) {
  const fitted = { ...parts };
  let cost = 0, bought = 0;
  while (bought < levels && !isMaxed(part, fitted)) {
    const next = costOf(part, fitted);
    if (cost + next > money || levels === Infinity && next === Infinity) break;
    cost += next;
    fitted[part.id]++;
    bought++;
  }
  return { parts: fitted, cost, levels: bought };
}
// the shop text for `levels` more of a part at once: what they change together. Effects add up level by level.
function descFor(part, parts, levels) {
  if (levels === 1 || !part.describe) return part.desc;
  const together = Object.fromEntries(Object.entries(part.effects).map(([figure, amount]) => [figure, amount * levels]));
  return part.describe(together, levels, parts);
}
// the share of the redline a crank with this many cylinders has lost
const redlineLost = cylinders => -(EFFECTS.cyl.redlineLoss * (Math.min(cylinders, INLINE_MAX) - 1) + EFFECTS.cyl.bankRedlineLoss * Math.max(0, cylinders - INLINE_MAX));
