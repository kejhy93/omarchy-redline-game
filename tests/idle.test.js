'use strict';

// What a build earns left alone, and what more levels add. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['format.js', 'engine.js', 'upgrades.js', 'faults.js', 'perks.js', 'crew.js', 'run.js', 'offers.js', 'income.js', 'idle.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createEngine, createRun, createIncome, memoryStore, shopOffers, freshLevels, hotLine, costOf, UPGRADES, settleIdle, levelsUp, payback } = vm.runInNewContext(`const ACTIONS = {};\n${source}\n;({ createEngine, createRun, createIncome, memoryStore, shopOffers, freshLevels, hotLine, costOf, UPGRADES, settleIdle, levelsUp, payback })`);

const STEP = 1 / 120;
const COOLED = { rad: 40, fan: 30, pump: 30, oil: 30 };
const build = levels => ({ ...freshLevels(), ...levels });
const part = id => UPGRADES.find(u => u.id === id);
const near = (actual, expected, within, what) => assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual}, not ${expected}`);
function runWith(L = {}, knowhow = 0, money = 0) {
  const store = memoryStore();
  store.set('state', { L, money }); store.set('knowhow', knowhow);
  return createRun(store);
}

// left idling for two minutes from cold, then what it pays
function stepped(parts, knowhow) {
  const engine = createEngine(() => 0.5), income = createIncome(), run = runWith(parts, knowhow);
  engine.start(run.parts, { milestones: true });
  for (let i = 0; i < 120 / STEP; i++) engine.step(STEP, run.parts);
  income.earn(STEP, engine, run);
  return { engine, rate: income.rate };
}
function matches(levels, knowhow = 0) {
  const parts = build(levels), idle = settleIdle(parts, runWith(parts, knowhow).bonus, true), { engine, rate } = stepped(parts, knowhow), what = JSON.stringify(levels);
  near(idle.temp, engine.temp, 0.01, `temp of ${what}`);
  near(idle.power, engine.power, 1e-4 * engine.power, `power of ${what}`);
  near(idle.income, rate, 1e-4 * rate, `income of ${what}`);
  assert.equal(idle.overheats, engine.temp > hotLine(parts) + 0.005, what);
  return { idle, engine };
}

test('settled idle income is what the stepped engine earns, from 1 to 16 cylinders', () => {
  for (let cyl = 1; cyl <= 16; cyl++) matches({ cyl, bore: 3 * cyl, cam: cyl, ...COOLED });
});

test('it holds with boost, a gearbox, know-how, a capped idle and parts that act at idle', () => {
  matches({});
  matches({ cyl: 4, bore: 30, turbo: 5, wg: 2, ic: 2, ...COOLED }, 7);
  matches({ cyl: 6, inj: 20, sc: 6, ic: 1, hdr: 3, cat: 1, ...COOLED }, 353);
  matches({ cyl: 2, throttle: 1, gbox: 6, scg: 1, dog: 1, ...COOLED });
  matches({ cyl: 8, cam: 30, fly: 2, itb: 1, stack: 3, ...COOLED });
});

test('it holds for builds with faults', () => {
  for (const levels of [{ cyl: 4, turbo: 6, comp: 3, ...COOLED }, { cyl: 16, cam: 40, crank: 60, ...COOLED }, { cyl: 8, bore: 40, spark: 5, comp: 3, rad: 8 }]) {
    const { engine } = matches(levels);
    assert.ok(Object.values(engine.losses).some(loss => loss > 0.01), `no fault: ${JSON.stringify(levels)}`);
  }
});

test('it holds over the hot line, where the ECU cuts power, up to the coolant cap', () => {
  const temps = [{ bore: 12 }, { cyl: 2, bore: 20, turbo: 2 }, { cyl: 4, bore: 40, turbo: 6, spark: 5, ecu: 3, race: 3 }, { cyl: 12, bore: 120, inj: 80, turbo: 20 }, { cyl: 3, bore: 60, sc: 9, ksensor: 2 }]
    .map(levels => { const { idle } = matches(levels); assert.ok(idle.overheats, JSON.stringify(levels)); return idle.temp; });
  assert.ok(temps.includes(150), `none at the cap: ${temps}`);
});

test('buying several levels costs what buying them one by one does, and stops at the last', () => {
  const parts = build({ cyl: 7, bore: 10 });
  for (const id of ['bore', 'cyl']) {
    const run = runWith(parts, 0, 1e15);
    for (let i = 0; i < 3; i++) run.buy(part(id));
    const up = levelsUp(part(id), parts, 3);
    near(up.cost, 1e15 - run.money, 1e-3 * up.cost, id);
    assert.deepEqual([up.parts[id], up.levels], [run.parts[id], 3]);
  }
  assert.equal(levelsUp(part('spark'), build({ spark: 3 }), 10).levels, 2);
});

test('the payback is the price over the gain in idle income', () => {
  const parts = build({}), { gain, cost, seconds, overheats } = payback(part('bore'), parts, 1, 1, true);
  assert.equal(cost, costOf(part('bore'), parts));
  near(gain, settleIdle(build({ bore: 1 }), 1, true).income - settleIdle(parts, 1, true).income, 1e-9, 'gain');
  near(seconds, cost / gain, 1e-9, 'seconds');
  assert.equal(overheats, false);
  near(payback(part('bore'), parts, 2, 1, true).seconds, seconds / 2, 1e-9, 'know-how halves it');
  assert.ok(payback(part('bore'), build(COOLED), 1, 5, true).gain > 4 * payback(part('bore'), build(COOLED), 1, 1, true).gain);
});

test('a part that leaves idle income alone has nothing to tell', () => {
  const parts = build({ rad: 10 });
  for (const id of ['rad', 'fan', 'throttle', 'gbox', 'crank', 'bov', 'ecu', 'race']) assert.equal(payback(part(id), parts, 1, 1, true), null, id);
});

test('a gain that leaves it over the hot line overheats and has no payback, until a cooling part brings it under', () => {
  // cool before, hot after
  const cool = build({});
  assert.equal(settleIdle(cool, 1, true).overheats, false);
  const push = payback(part('bore'), cool, 1, 12, true);
  assert.deepEqual([push.gain > 0, push.overheats, push.seconds], [true, true, null]);
  // already hot: a cooling part that isn't enough still overheats, one that is pays back
  const hot = build({ bore: 4 });
  assert.equal(settleIdle(hot, 1, true).overheats, true);
  const short = payback(part('rad'), hot, 1, 1, true), enough = payback(part('rad'), hot, 1, 60, true);
  assert.deepEqual([short.gain > 0, short.overheats, short.seconds], [true, true, null]);
  assert.deepEqual([enough.gain > 0, enough.overheats, enough.seconds > 0], [true, false, true]);
});

test('a real loss is told, but not the idle income a light flywheel gives up to rev', () => {
  const loss = payback(part('turbo'), build({ cyl: 2, bore: 8, hdr: 1, rad: 2 }), 1, 1, true);
  assert.deepEqual([loss.gain < 0, loss.overheats, loss.seconds], [true, true, null]);
  const stock = build({});
  assert.ok(settleIdle(build({ fly: 1 }), 1, true).income < settleIdle(stock, 1, true).income);
  assert.equal(payback(part('fly'), stock, 1, 1, true), null);
  // on a capped idle its higher redline lets it idle faster, which is a gain like any other
  assert.ok(payback(part('fly'), build({ cyl: 4, cam: 10, ...COOLED }), 1, 1, true).gain > 0);
});

test('open parts lead with the figure, others and those that change nothing have none', () => {
  const figure = (levels, id) => {
    const run = runWith(levels), engine = createEngine(() => 0.5);
    engine.start(run.parts, { milestones: true });
    return shopOffers(run, engine).find(o => o.part.id === id).figure;
  };
  assert.equal(figure({}, 'bore').tone, 'gain');
  assert.match(figure({}, 'bore').text, /^\+\$\d+\.\d\d\/s · \d+s$/);
  assert.match(figure({ bore: 4 }, 'bore').text, /^\+\$[\d.]+[A-Z]?\/s overheats$/);
  assert.equal(figure({ bore: 4 }, 'bore').tone, 'hot');
  assert.deepEqual([figure({ cyl: 2, bore: 8, hdr: 1, rad: 2 }, 'turbo').tone, figure({ cyl: 2, bore: 8, hdr: 1, rad: 2 }, 'turbo').text[0]], ['loss', '-']);
  assert.equal(figure({}, 'rad'), null);
  assert.equal(figure({}, 'inj'), null);                       // locked
  assert.equal(figure({ spark: 5 }, 'spark'), null);           // maxed
});
