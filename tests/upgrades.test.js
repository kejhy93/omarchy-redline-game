'use strict';

// The parts catalogue: what the shop promises is what the engine does. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['engine.js', 'upgrades.js', 'faults.js', 'income.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { UPGRADES, FAULTS, faultLeft, freshLevels, stats, torqueAt, hotLine, gearBonus, pct } = vm.runInNewContext(`${source}\n;({ UPGRADES, FAULTS, faultLeft, freshLevels, stats, torqueAt, hotLine, gearBonus, pct })`);

const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: ${actual}, not ${expected}`);
const redlineTorque = parts => { const s = stats(parts); return torqueAt(parts, s, 1, s.redline); };
// how each effect shows in the engine or the income, going from the parts `was` to one more level, `is`
const SHOWS = {
  torque: (was, is) => stats(is).tqCyl / stats(was).tqCyl - 1,
  heat: (was, is) => stats(is).heatRatio / stats(was).heatRatio - 1,
  cooling: (was, is) => stats(is).K / stats(was).K - 1,
  idle: (was, is) => stats(is).idleRaw / stats(was).idleRaw - 1,
  redline: (was, is) => stats(is).redlineRaw - stats(was).redlineRaw,
  redlineLoss: (was, is) => stats(is).crankLoss - stats(was).crankLoss,
  bankRedlineLoss: () => stats({ ...freshLevels(), cyl: 10 }).crankLoss - stats({ ...freshLevels(), cyl: 9 }).crankLoss,
  redlineTorque: (was, is) => redlineTorque(is) / redlineTorque(was) - 1,
  hotLine: (was, is) => hotLine(is) - hotLine(was),
  boostHeat: (was, is) => stats(is).turboHeat - stats(was).turboHeat,
  intercooling: (was, is) => stats(is).turboHeat / stats(was).turboHeat - 1,
  turboHeat: (was, is) => stats(is).turboHeat / stats(was).turboHeat - 1,
  turboTorque: (was, is) => (stats(is).tqCyl / base.tqCyl - 1) / (stats(was).tqCyl / base.tqCyl - 1) - 1,
  gearIncome: (was, is) => gearBonus(is, 1) - (was.gbox ? gearBonus(was, 1) : 0),
  faultLoss: (was, is, { fixes }) => faultLeft(fixes, is) - faultLeft(fixes, was),
};
const base = stats(freshLevels());
const NEEDS = { wg: { turbo: 1 }, ic: { turbo: 1 }, scg: { gbox: 2 } };       // parts that act on another one

test('every effect in the catalogue does exactly what it says', () => {
  let checked = 0;
  for (const u of UPGRADES) for (const [effect, amount] of Object.entries(u.effects ?? {})) {
    assert.ok(SHOWS[effect], `${u.id}: nothing uses the effect '${effect}'`);
    const was = { ...freshLevels(), ...NEEDS[u.id] }, is = { ...was, [u.id]: was[u.id] + 1 };
    near(SHOWS[effect](was, is, u), amount, `${u.id} ${effect}`);
    checked++;
  }
  assert.ok(checked > 30, `${checked} effects checked`);
});

test('the shop text states every effect, and no other percentage', () => {
  for (const u of UPGRADES) {
    assert.equal(typeof u.desc, 'string', u.id);
    const amounts = Object.values(u.effects ?? {});
    assert.deepEqual([...(u.desc.match(/[+-]\d+%/g) ?? [])], amounts.filter(x => Math.abs(x) < 1).map(x => pct(x)), u.id);
    for (const x of amounts.filter(x => Math.abs(x) >= 1)) assert.ok(u.desc.includes(String(x)), `${u.id}: ${x} is missing from "${u.desc}"`);
  }
});

test('every fault has a part that eases it, and no part ends it or fixes one that does not exist', () => {
  for (const { id } of FAULTS) assert.ok(UPGRADES.some(u => u.fixes === id), id);
  for (const u of UPGRADES.filter(u => u.fixes)) {
    assert.ok(FAULTS.some(f => f.id === u.fixes), u.id);
    assert.ok(u.effects.faultLoss < 0 && u.max * u.effects.faultLoss > -1, u.id);
  }
});

test('levels of one part add up, and different parts multiply', () => {
  const torque = levels => stats({ ...freshLevels(), ...levels }).tqCyl / base.tqCyl;
  near(torque({ bore: 4 }), 2, 'four levels of +25%');
  near(torque({ bore: 4, inj: 10 }), 8, 'with ten levels of +30%');
});

test('the redline: crank or flywheel raise it, then each extra cylinder takes its share, to the nearest 10 rpm', () => {
  const redline = levels => stats({ ...freshLevels(), ...levels }).redline;
  assert.equal(redline({}), 1800);
  assert.equal(redline({ crank: 5 }), 3800);
  assert.equal(redline({ fly: 4 }), 3200);
  assert.equal(redline({ cyl: 2 }), 1690);                                   // 1692: -6%
  assert.equal(redline({ crank: 5, cyl: 3 }), 3340);                         // 3344: -12%
  assert.equal(redline({ cyl: 8 }), 1040);                                   // 1044: -42%
  assert.equal(redline({ cyl: 9 }), 1010);                                   // 1008: a further -2%
  assert.equal(redline({ cyl: 16 }), 760);                                   // 756: -58% in all
});

test('parts that work together: wastegate, intercooler and velocity stacks', () => {
  const at = levels => ({ ...freshLevels(), ...levels });
  near(stats(at({ turbo: 2, wg: 2 })).tqCyl / base.tqCyl, 1 + 0.6 * 2 * 1.3, 'turbo with a wastegate');
  assert.equal(stats(at({ wg: 3 })).tqCyl, base.tqCyl);                      // nothing without a turbo
  assert.equal(stats(at({ ic: 3 })).turboHeat, 0);
  const stacks = at({ stack: 3 }), s = stats(stacks);
  assert.equal(torqueAt(stacks, s, 1, 0), torqueAt(freshLevels(), base, 1, 0));   // none at the bottom of the rev range
});
