'use strict';

// The run on its own: earning, buying, rebuilding and the save. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['engine.js', 'upgrades.js', 'faults.js', 'perks.js', 'crew.js', 'run.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createRun, memoryStore, freshLevels, UPGRADES, costOf } = vm.runInNewContext(`${source}\n;({ createRun, memoryStore, freshLevels, UPGRADES, costOf })`);

const part = id => UPGRADES.find(u => u.id === id);
const plain = value => JSON.parse(JSON.stringify(value));      // objects from the game's scope compare as plain ones
function runWith(state = {}, more = {}) {
  const store = memoryStore();
  for (const [key, value] of Object.entries({ state, ...more })) store.set(key, value);
  return { run: createRun(store), store };
}

test('with nothing saved, a run begins with one piston and no money', () => {
  const run = createRun(memoryStore());
  assert.equal(run.parts.cyl, 1);
  assert.deepEqual([run.money, run.earned, run.knowhow, run.best], [0, 0, 0, null]);
  assert.equal(run.load().resumed, false);
});

test('buying spends the price and fits one level; earned stays', () => {
  const run = createRun(memoryStore());
  run.earn(100);
  assert.deepEqual(plain(run.buy(part('bore'))), {});
  assert.equal(run.parts.bore, 1);
  assert.equal(run.money, 90);
  assert.equal(run.earned, 100);
});

test('a refused purchase says why and changes nothing', () => {
  const cases = [
    [{ money: 4 }, 'bore', { refused: 'money', short: 6 }],
    [{ money: 1e9 }, 'throttle', { refused: 'locked' }],                         // needs a camshaft
    [{ money: 1e9, L: { crank: 1 } }, 'fly', { refused: 'locked' }],             // excluded by the forged crank
    [{ money: 1e9, L: { cyl: 16 } }, 'cyl', { refused: 'maxed' }],
  ];
  for (const [state, id, expected] of cases) {
    const { run } = runWith(state), before = plain([run.parts, run.money]);
    assert.deepEqual(plain(run.buy(part(id))), expected);
    assert.deepEqual(plain([run.parts, run.money]), before);
  }
});

test('cylinder and gearbox prices: steep from the first level, steeper past the old maximum', () => {
  const price = (id, level) => costOf(part(id), { ...freshLevels(), [id]: level });
  assert.deepEqual([1, 2, 3, 7, 8, 9, 15].map(cyl => price('cyl', cyl)), [150, 1800, 21600, 447897600, 5e9, 25e9, 5e9 * 5 ** 7]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(gbox => price('gbox', gbox)), [4000, 24000, 144000, 864000, 5e8, 5e9, 5e10]);
});

test('a save with the old maxima loads, and can go on buying', () => {
  const { run } = runWith({ money: 1e12, L: { cyl: 8, gbox: 4, throttle: 1 } });
  assert.deepEqual([run.parts.cyl, run.parts.gbox], [8, 4]);
  for (const id of ['cyl', 'gbox']) assert.deepEqual(plain(run.buy(part(id))), {});
  assert.deepEqual([run.parts.cyl, run.parts.gbox], [9, 5]);
});

test('per-piston parts cost more with more cylinders', () => {
  const { run } = runWith({ L: { cyl: 3 } });
  assert.equal(costOf(part('bore'), run.parts), 18);              // 10 + 40% for each extra cylinder
  assert.equal(costOf(part('crank'), run.parts), 100);
});

test('parts can only be fitted by buying', () => {
  const run = createRun(memoryStore());
  assert.throws(() => { run.parts.bore = 5; }, /read only/);
});

test('rebuild value steps up exactly at the cube thresholds', () => {
  for (const [earned, points] of [[0, 0], [999999, 0], [1e6, 2], [2.7e6 - 1, 2], [2.7e6, 3], [100 ** 3 * 1e5, 100]]) {
    assert.equal(runWith({ earned }).run.rebuildPoints, points, `at ${earned}`);
  }
  assert.deepEqual(plain(runWith({ earned: 5 }).run.rebuildSpan), [0, 1e6]);
  assert.deepEqual(plain(runWith({ earned: 1e6 }).run.rebuildSpan), [1e6, 2.7e6]);
});

test('a rebuild trades the run for know-how, records the best and survives a reload', () => {
  const { run, store } = runWith({ earned: 2.7e6, money: 50, temp: 90, L: { cyl: 4 } }, { knowhow: 2 });
  assert.equal(run.rebuild(), 3);
  for (const r of [run, createRun(store)]) {
    assert.deepEqual([r.money, r.earned, r.parts.cyl, r.knowhow, r.best, r.bonus], [0, 0, 1, 5, 2.7e6, 1.5]);
  }
  assert.equal(run.load().temp, undefined);                       // the new engine is cold
});

test('rebuilding too early does nothing', () => {
  const { run } = runWith({ earned: 5e5, money: 7 });
  assert.equal(run.rebuild(), 0);
  assert.deepEqual([run.money, run.earned, run.knowhow], [7, 5e5, 0]);
});

test('saving keeps the run, and the best only ever goes up', () => {
  const { run, store } = runWith({}, { best: 500 });
  run.earn(100); run.buy(part('bore')); run.save(72);
  assert.equal(run.best, 500);
  const next = createRun(store);
  assert.deepEqual([next.money, next.earned, next.parts.bore], [90, 100, 1]);
  assert.deepEqual(plain(next.load()), { resumed: true, temp: 72 });
  next.earn(1000); next.save(72);
  assert.equal(createRun(store).best, 1100);
});

test('a wipe loses everything, for good', () => {
  const { run, store } = runWith({ earned: 9e6, money: 9, L: { bore: 9 } }, { knowhow: 7, best: 9e6 });
  run.wipe();
  for (const r of [run, createRun(store)]) assert.deepEqual([r.money, r.earned, r.parts.bore, r.knowhow, r.best], [0, 0, 0, 0, null]);
});

test('a wiped run stays gone even when the store can no longer write', () => {
  const { store } = runWith({ earned: 9e6, money: 9, L: { bore: 9 } }, { knowhow: 7, best: 9e6 });
  const full = { ...store, set() {} };                            // like the frame's store when the browser refuses a write
  createRun(full).wipe();
  const run = createRun(full);
  assert.deepEqual([run.money, run.earned, run.parts.bore, run.knowhow, run.best], [0, 0, 0, 0, null]);
});

test('a save from before a part existed still loads', () => {
  const { run } = runWith({ L: { bore: 3 } });
  assert.equal(run.parts.bore, 3);
  assert.equal(run.parts.gbox, 0);
});

test('wear builds up, survives a reload and only a repair takes it away', () => {
  const { run, store } = runWith({ money: 1000, L: { bore: 3 } });
  assert.deepEqual([run.wear, run.exploded, run.repairCost], [0, false, 0]);
  assert.equal(run.wearDown(0.4), false);
  assert.equal(run.repairCost, 300);                              // 40% of three quarters of the money
  run.save();
  const next = createRun(store);
  assert.equal(next.wear, 0.4);
  assert.equal(next.repair(), 300);
  assert.deepEqual([next.wear, next.money, next.earned, next.parts.bore], [0, 700, 0, 3]);
});

test('an explosion costs every part one level, once, and never the last cylinder', () => {
  const { run, store } = runWith({ money: 100, earned: 500, L: { cyl: 3, bore: 5, throttle: 1 } });
  assert.equal(run.wearDown(2), true);
  assert.equal(run.wearDown(2), false);                           // it is already dead
  assert.deepEqual([run.parts.cyl, run.parts.bore, run.parts.throttle, run.parts.rad], [2, 4, 0, 0]);
  assert.deepEqual([run.wear, run.exploded, run.money, run.earned, run.repairCost], [1, true, 100, 500, 75]);
  run.save();
  assert.equal(createRun(store).exploded, true);
  run.repair();
  assert.deepEqual([run.exploded, run.money, run.parts.cyl], [false, 25, 2]);
  const last = runWith({ L: { cyl: 1 } }).run;
  last.wearDown(1);
  assert.equal(last.parts.cyl, 1);
  assert.equal(last.repair(), 0);                                 // no money: free, so nobody gets stuck
  assert.equal(last.exploded, false);
});

test('a rebuild and a wipe both start with an unworn engine', () => {
  for (const start of [run => run.rebuild(), run => run.wipe()]) {
    const { run, store } = runWith({ earned: 1e6, wear: 1 });
    start(run);
    assert.deepEqual([run.wear, createRun(store).wear], [0, 0]);
  }
});

test('junk wear in a save is held between 0 and 1', () => {
  for (const [wear, kept] of [['junk', 0], [null, 0], [-3, 0], [7, 1]]) assert.equal(runWith({ wear }).run.wear, kept);
});

test('a rebuild is remembered apart from the know-how, until a wipe', () => {
  const { run, store } = runWith({ earned: 1e6 });
  assert.equal(run.rebuilt, false);
  run.rebuild();
  store.set('knowhow', 0);                                        // as if it had all been spent
  const next = createRun(store);
  assert.equal(next.rebuilt, true);
  next.wipe();
  assert.deepEqual([next.rebuilt, createRun(store).rebuilt], [false, false]);
});

test('a save with know-how has rebuilt, one without has not', () => {
  assert.equal(runWith({}, { knowhow: 2 }).run.rebuilt, true);
  assert.equal(runWith({ money: 5 }).run.rebuilt, false);
});
