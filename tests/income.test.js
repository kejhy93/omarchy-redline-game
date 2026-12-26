'use strict';

// What the engine's power is worth. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['engine.js', 'upgrades.js', 'faults.js', 'perks.js', 'crew.js', 'run.js', 'income.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createEngine, createRun, createIncome, memoryStore, freshLevels } = vm.runInNewContext(`const ACTIONS = {};\n${source}\n;({ createEngine, createRun, createIncome, memoryStore, freshLevels })`);

const STEP = 1 / 120;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9 * Math.max(1, expected), `${actual}, not ${expected}`);
function runWith(L = {}, knowhow = 0) {
  const store = memoryStore();
  store.set('state', { L }); store.set('knowhow', knowhow);
  return createRun(store);
}
const pays = (engine, L, knowhow) => { const income = createIncome(); income.earn(1, engine, runWith(L, knowhow)); return income.rate; };

test('income is $1.20 a second per kW, raised by the gear and by know-how', () => {
  near(pays({ power: 10, payingGear: 0 }), 12);
  near(pays({ power: 10, payingGear: 0 }, { gbox: 2, scg: 1 }), 12);         // neutral pays nothing extra
  near(pays({ power: 10, payingGear: 3 }, { gbox: 2 }), 12 * 1.18);          // 6% a gear
  near(pays({ power: 10, payingGear: 3 }, { gbox: 2, scg: 1 }), 12 * 1.24);  // straight-cut: 8% a gear
  near(pays({ power: 10, payingGear: 3 }, { gbox: 2 }, 5), 12 * 1.18 * 1.5);
});

test('the run gets the rate for the time that passed', () => {
  const income = createIncome(), run = runWith();
  for (let i = 0; i < 120; i++) income.earn(STEP, { power: 10, payingGear: 0 }, run);
  near(run.earned, 12);
  near(run.money, 12);
});

test('the time left follows the average, not a blip, and is unknown without income', () => {
  const income = createIncome(), run = runWith(), at = (power, seconds) => { for (let i = 0; i < seconds / STEP; i++) income.earn(STEP, { power, payingGear: 0 }, run); };
  assert.equal(income.secondsToEarn(100), null);
  at(10, 120);
  assert.ok(Math.abs(income.secondsToEarn(1200) - 100) < 0.01);
  at(100, 0.1);                                                             // ten times the power for a tenth of a second
  assert.ok(income.secondsToEarn(1200) > 80 && income.rate > 100);
  income.forget();                                                          // a new engine starts from nothing
  assert.deepEqual([income.rate, income.secondsToEarn(1200)], [0, null]);
});

const seeded = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;
// revs for 6 s in every 10 and earns; returns what came in and what the engine did
function play(L, random, seconds) {
  const engine = createEngine(random), income = createIncome(), run = runWith(L), rpm = [];
  engine.start(run.parts, { milestones: true });
  for (let i = 0; i < seconds / STEP; i++) {
    engine.step(STEP, run.parts, { rev: i % 1200 < 720 });
    income.earn(STEP, engine, run);
    rpm.push(engine.rpm);
  }
  return { earned: run.earned, rpm };
}

test('feel never moves money: idle hunting changes when the gears shift, but not what is earned', () => {
  const COOLED = { rad: 40, fan: 30, pump: 30, oil: 30 };
  for (const more of [{ cam: 5 }, { cam: 5, fly: 4, crank: 0 }, { cam: 5, dog: 1, scg: 1 }, { bore: 30, rad: 0, fan: 0, pump: 0, oil: 0 }]) {
    const L = { ...freshLevels(), throttle: 1, crank: 8, gbox: 3, ...COOLED, ...more };
    const [one, other] = [1, 2].map(seed => play(L, seeded(seed), 60));
    assert.notDeepEqual(one.rpm, other.rpm);
    assert.ok(one.earned > 100, `earned ${one.earned}`);
    assert.equal(one.earned, other.earned);
  }
});

test('the gear that pays settles in the gear you see: top on a held rev, neutral back at idle', () => {
  for (const more of [{ cam: 5 }, { cam: 5, fly: 4, crank: 0 }, { cyl: 8, cam: 9 }]) {
    const engine = createEngine(seeded(3)), { parts } = runWith({ throttle: 1, crank: 8, gbox: 3, rad: 40, fan: 30, pump: 30, oil: 30, ...more });
    engine.start(parts, { milestones: true });
    for (const [rev, gear] of [[true, 5], [false, 0]]) {
      for (let i = 0; i < 60 / STEP; i++) engine.step(STEP, parts, { rev });
      assert.deepEqual([engine.gear, engine.payingGear], [gear, gear]);
    }
  }
});

test('the paying gear forgets the last run on a restart', () => {
  const engine = createEngine(() => 0.5), { parts } = runWith({ throttle: 1, crank: 8, gbox: 3 });
  engine.start(parts, { milestones: true });
  for (let i = 0; i < 20 / STEP; i++) engine.step(STEP, parts, { rev: true });
  assert.ok(engine.payingGear > 0);
  engine.start(parts, { milestones: true });
  assert.equal(engine.payingGear, 0);
});

test('revving doubles income up to the hot line, and not past it', () => {
  const revving = temp => ({ power: 10, payingGear: 0, revving: true, temp });
  near(pays(revving(60)), 24);
  near(pays(revving(105)), 24);
  near(pays(revving(105.1)), 12);
  near(pays(revving(107), { race: 1 }), 24);                 // race fuel moves the hot line
  near(pays({ power: 10, payingGear: 0, revving: false, temp: 60 }), 12);
});

test('revving, lifting off near the hot line and revving again earns 2 to 4 times idle', () => {
  // a mid-game build that idles in the seventies, with and without a gearbox
  const L = { throttle: 1, cyl: 6, bore: 24, crank: 31, comp: 3, pin: 1, inj: 24, cai: 3, hdr: 3, muf: 1, pipes: 1, cat: 1, cam: 52, overlap: 4, spark: 5, rad: 24, fan: 18, oil: 16, pump: 14 };
  for (const gbox of [0, 2]) {
    const earned = active => {
      const engine = createEngine(() => 0.5), income = createIncome(), run = runWith({ ...freshLevels(), ...L, gbox });
      engine.start(run.parts, { temp: 75, milestones: true });
      for (let i = 0; i < 60 / STEP; i++) engine.step(STEP, run.parts);
      let on = true;
      for (let i = 0; i < 180 / STEP; i++) {
        if (engine.temp >= 104) on = false; else if (engine.temp <= 94) on = true;
        engine.step(STEP, run.parts, { rev: active && on });
        income.earn(STEP, engine, run);
      }
      return run.earned;
    };
    const ratio = earned(true) / earned(false);
    assert.ok(ratio >= 2 && ratio <= 4, `gearbox ${gbox}: ${ratio}`);
  }
});
