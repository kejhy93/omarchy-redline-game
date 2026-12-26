'use strict';

// Level milestones: the steps some parts take at certain levels. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8');
const source = ['format.js', 'engine.js', 'upgrades.js', 'faults.js', 'run.js', 'offers.js', 'income.js', 'idle.js'].map(read).join('\n');
const names = 'createRun, memoryStore, createEngine, shopOffers, levelsUp, settleIdle, payback, costOf, freshLevels, stats, faultLosses, outputAt, milestonesReached, UPGRADES';
const { createRun, memoryStore, createEngine, shopOffers, levelsUp, settleIdle, payback, costOf, freshLevels, stats, faultLosses, outputAt, milestonesReached, UPGRADES } =
  vm.runInNewContext(`${source}\n;({ ${names} })`);

const part = id => UPGRADES.find(u => u.id === id);
const at = levels => ({ ...freshLevels(), ...levels });
const near = (actual, expected, message) => assert.ok(Math.abs(actual / expected - 1) < 1e-9, `${message}: ${actual}, not ${expected}`);
const POWER = { bore: [0.25, 25, 50, 100, 150], inj: [0.3, 25, 50, 100, 150], turbo: [0.6, 10, 20, 30, 40], sc: [0.45, 10, 20, 30, 40] };
const COOLING = { rad: 0.35, fan: 0.3, oil: 0.3, pump: 0.3 };

test('only the eight parts have milestones', () => {
  assert.deepEqual([...UPGRADES.filter(u => u.milestones).map(u => u.id)].sort(), [...Object.keys(POWER), ...Object.keys(COOLING)].sort());
});

test('each milestone doubles a power part\'s whole torque factor, from exactly its level', () => {
  const torque = levels => stats(at(levels)).tqCyl / stats(at({})).tqCyl;
  for (const [id, [share, ...steps]] of Object.entries(POWER)) steps.forEach((level, i) => {
    near(torque({ [id]: level - 1 }), (1 + share * (level - 1)) * 2 ** i, `${id} below ${level}`);
    near(torque({ [id]: level }), (1 + share * level) * 2 ** (i + 1), `${id} at ${level}`);
  });
});

test('each milestone gives a cooling part 25% more', () => {
  const cooling = levels => stats(at(levels)).K / stats(at({})).K;
  for (const [id, share] of Object.entries(COOLING)) [25, 50, 100, 150].forEach((level, i) => {
    near(cooling({ [id]: level - 1 }), (1 + share * (level - 1)) * 1.25 ** i, `${id} below ${level}`);
    near(cooling({ [id]: level }), (1 + share * level) * 1.25 ** (i + 1), `${id} at ${level}`);
  });
});

test('boost heat, cylinder pressure and a wastegate\'s push go by the bought level', () => {
  const heat = levels => stats(at(levels)).turboHeat;
  near(heat({ turbo: 10 }), 2.5, 'ten levels of boost heat');
  near(heat({ sc: 20 }), 6, 'twenty levels of boost heat');
  const blown = levels => faultLosses(at(levels), { rpm: 1000, top: 0.2, throttle: 0, temp: 20 }).blowout;
  near(blown({ turbo: 10 }) - blown({ turbo: 9 }), 0.015 * 0.4, 'one level of pressure across a milestone');
  // a wastegate pushes eight levels like more than ten, which is no milestone
  near(stats(at({ turbo: 8, wg: 3 })).tqCyl / stats(at({})).tqCyl, 1 + 0.6 * 8 * 1.45, 'a pushed turbo');
});

test('the heat of the torque follows the doubled torque', () => {
  const heat = bore => outputAt(at({ bore }), stats(at({ bore })), 0, 800, {}).heatGen;
  near(heat(25) / heat(24), 2 * 7.25 / 7, 'bore 24 to 25');
});

function saved(levels, money = 0) {
  const store = memoryStore();
  store.set('state', { L: levels, money, wear: 0 });
  store.set('rebuilt', true);
  return { store, run: createRun(store) };
}

test('a milestone is lost when an explosion drops the part below it, and returns with the level', () => {
  const { store, run } = saved({ cyl: 3, bore: 25, rad: 50, turbo: 10 }, 1e30);
  const reached = () => ['bore', 'rad', 'turbo'].map(id => milestonesReached(part(id), run.parts[id]));
  assert.deepEqual(reached(), [1, 2, 1]);
  run.wearDown(1);
  assert.deepEqual(reached(), [0, 1, 0]);
  run.save(20);
  assert.deepEqual(createRun(store).parts, run.parts);            // nothing new is saved
  run.repair(); run.buy(part('bore')); run.buy(part('rad')); run.buy(part('turbo'));
  assert.deepEqual(reached(), [1, 2, 1]);
});

test('a rebuild and a wipe leave no milestone', () => {
  for (const end of ['rebuild', 'wipe']) {
    const { run } = saved({ bore: 25 });
    run.earn(1e7); run[end]();
    near(stats(run.parts).tqCyl, stats(at({})).tqCyl, end);
  }
});

test('a batch across milestones costs its levels one by one, and pays back by what they all give', () => {
  const parts = at({ bore: 20, rad: 200, fan: 200, oil: 200, pump: 200 });
  const up = levelsUp(part('bore'), parts, 100);
  let cost = 0;
  for (let i = 0; i < 100; i++) cost += costOf(part('bore'), { ...parts, bore: 20 + i });
  near(up.cost, cost, 'cost');
  const change = payback(part('bore'), parts, 1, 100);
  near(change.gain, settleIdle({ ...parts, bore: 120 }).income - settleIdle(parts).income, 'gain');
  assert.ok(!change.overheats);
  near(change.seconds, cost / change.gain, 'payback');
});

test('a part\'s row names its next milestone, and says when a press reaches one', () => {
  const offer = (id, levels, money, step) => {
    const { run } = saved(levels, money), engine = createEngine(() => 0.5);
    engine.start(run.parts);
    const found = shopOffers(run, engine, step).find(o => o.part.id === id).milestone;
    return found && { ...found };
  };
  assert.deepEqual(offer('bore', {}), { text: 'next milestone at Lv 25: ×2', reached: false });
  assert.deepEqual(offer('turbo', { cyl: 2, turbo: 10 }), { text: 'next milestone at Lv 20: ×2', reached: false });
  assert.deepEqual(offer('rad', { rad: 24 }), { text: 'reaches Lv 25: +25%', reached: true });
  assert.deepEqual(offer('bore', { bore: 24 }, 1e30, 10), { text: 'reaches Lv 25: ×2', reached: true });
  assert.deepEqual(offer('bore', { bore: 20 }, 1e30, 100), { text: 'reaches Lv 100: ×8', reached: true });
  assert.deepEqual(offer('rad', { rad: 20 }, 1e30, 100), { text: 'reaches Lv 100: +95%', reached: true });
  assert.equal(offer('bore', { bore: 150 }), null);
  assert.equal(offer('crank', {}), null);
  assert.equal(offer('inj', {}), null);                            // locked
});

// the shop's buy(), with the page stubbed out: what a press says
// `step` is also what the row offers, so one press buys that many
function press(levels, step, id) {
  const said = [];
  const stubs = `const ACTIONS = {}, state = 'playing', addEventListener = () => {}, setTimeout = () => {}, performance = { now: () => 0 };
    const noise = () => {}, sound = () => {}, persist = () => {}, toast = text => said.push(text);`;
  const game = vm.runInNewContext(`${stubs}\n${source}\n${read('shop.js')}
    refreshShop = () => {};
    const store = memoryStore(); store.set('state', { L: levels, money: 1e40 }); store.set('rebuilt', true);
    const run = createRun(store);
    for (const u of UPGRADES) shopRows[u.id] = { classList: { add() {}, remove() {} } };
    buyStep = step;
    ;({ run, press: id => { shownLevels[id] = step; buy(UPGRADES.findIndex(u => u.id === id), false); } })`, { levels, step, said });
  game.press(id);
  return { said, parts: game.run.parts };
}

test('a press that reaches a milestone says so', () => {
  assert.deepEqual(press({ bore: 24 }, 1, 'bore').said, ['Wider bore Lv 25 milestone: ×2 torque']);
  assert.deepEqual(press({ rad: 49 }, 1, 'rad').said, ['Radiator core Lv 50 milestone: +25% cooling']);
  assert.deepEqual(press({ bore: 23 }, 1, 'bore').said, []);
});

test('a press past several milestones says one thing, a first fit included', () => {
  assert.deepEqual(press({ bore: 20 }, 100, 'bore').said, ['Wider bore Lv 100 milestone: ×8 torque']);
  assert.deepEqual(press({ cyl: 2 }, 10, 'turbo').said, ['Turbocharger Lv 10: ×2 torque · no supercharger this run']);
});
