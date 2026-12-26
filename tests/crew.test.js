'use strict';

// The crew chief: its settings, and what it repairs and buys by itself. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['format.js', 'engine.js', 'upgrades.js', 'faults.js', 'perks.js', 'crew.js', 'run.js', 'income.js', 'idle.js', 'away.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createRun, memoryStore, createCrewChief, crewSettings, UPGRADES, costOf, hotLine, collectAway } = vm.runInNewContext(`${source}\n;({ createRun, memoryStore, createCrewChief, crewSettings, UPGRADES, costOf, hotLine, collectAway })`);

const part = id => UPGRADES.find(u => u.id === id);
const plain = value => JSON.parse(JSON.stringify(value));
const ALL = { autoRepair: 1, autoCool: 1, autoBuy: 1 };
const EVERY_GROUP = ['block', 'fuel', 'valve', 'induct', 'exhaust', 'drive', 'cool'];
function runWith({ perks = ALL, crew, L, money = 0, wear = 0, faults } = {}) {
  const store = memoryStore();
  store.set('state', { L, money, wear, faults });
  store.set('perks', perks);
  if (crew) store.set('crew', crew);
  return { run: createRun(store), store, chief: createCrewChief() };
}
const ids = bought => plain(bought.map(u => u.id));

test('the settings start with every job on, repair at half, and no group ticked', () => {
  assert.deepEqual(plain(createRun(memoryStore()).crew), { repair: true, cool: true, buy: true, repairAt: 0.5, groups: [] });
});

test('damaged settings fall back, one by one', () => {
  for (const saved of ['junk', null, 7, [], { repair: 'no', repairAt: '0.2', groups: 'cool' }, { repairAt: NaN, groups: {} }]) {
    assert.deepEqual(plain(crewSettings(saved)), plain(crewSettings(null)), JSON.stringify(saved));
  }
  assert.equal(crewSettings({ repairAt: 5 }).repairAt, 0.9);
  assert.equal(crewSettings({ repairAt: -1 }).repairAt, 0.1);
  assert.deepEqual(plain(crewSettings({ cool: false, groups: ['cool', 'gone', 'block', 'cool'] })), { repair: true, cool: false, buy: true, repairAt: 0.5, groups: ['block', 'cool'] });
});

test('the settings last through a reload and a rebuild, and a wipe clears them', () => {
  const { run, store } = runWith({ crew: { repair: false, repairAt: 0.7, groups: ['fuel'] } });
  run.setCrew({ buy: false });
  run.earn(1e6); run.rebuild();
  for (const r of [run, createRun(store)]) assert.deepEqual(plain(r.crew), { repair: false, cool: true, buy: false, repairAt: 0.7, groups: ['fuel'] });
  run.wipe();
  for (const r of [run, createRun(store)]) assert.deepEqual(plain(r.crew), plain(crewSettings(null)));
});

test('auto-repair pays the usual price once the wear reaches the mark', () => {
  const { run, chief } = runWith({ money: 1000 });
  chief.wear(run, 0.49);
  assert.deepEqual([run.wear, run.money], [0.49, 1000]);
  chief.wear(run, 0.02);
  assert.equal(run.wear, 0);
  assert.ok(Math.abs(run.money - (1000 - 1000 * 0.75 * 0.51)) < 1e-9, `${run.money}`);
});

test('no step is long enough, and no wear high enough, to explode under auto-repair', () => {
  for (const [wear, repairAt] of [[0, 0.9], [0.89, 0.9], [0.999, 0.5]]) {
    const { run, chief } = runWith({ money: 100, wear, crew: { repairAt } });
    assert.equal(chief.wear(run, 25), false);
    assert.ok(run.wear < repairAt);
    assert.equal(run.parts.cyl, 1);
  }
});

test('with no perk or switched off, the engine wears and explodes as before; a blown one is left alone', () => {
  for (const setup of [{ perks: {} }, { crew: { repair: false } }]) {
    const { run, chief } = runWith(setup);
    assert.equal(chief.wear(run, 2), true);
    assert.equal(run.exploded, true);
  }
  const { run, chief } = runWith({ money: 1e6, wear: 1, L: { rad: 3 }, crew: { groups: EVERY_GROUP } });
  chief.wear(run, 0);
  assert.deepEqual(ids(chief.step(10, run, 150)), []);
  assert.deepEqual([run.wear, run.money], [1, 1e6]);
});

test('auto-cooling buys one cooling level at the hot line, then waits 5 s', () => {
  const { run, chief } = runWith({ money: 1e9, L: { spark: 3 } });
  assert.deepEqual(ids(chief.step(1, run, 104.9)), []);
  assert.deepEqual(ids(chief.step(1, run, 105)), ['rad']);
  assert.deepEqual(ids(chief.step(4.9, run, 120)), []);
  assert.equal(chief.step(0.2, run, 120).length, 1);
});

test('auto-cooling takes the cheapest of its own five parts, never the ECU map or the knock sensor', () => {
  const { run, chief } = runWith({ money: 1e9, L: { spark: 3, turbo: 1, cyl: 2 }, faults: ['knock'] });
  for (let i = 0; i < 60; i++) {
    const open = ['rad', 'fan', 'oil', 'pump', 'ic'].map(part).filter(u => u.max === undefined || run.parts[u.id] < u.max)
      .filter(u => !u.unlock || u.unlock(run.parts)).map(u => costOf(u, run.parts));
    const money = run.money, bought = chief.step(5, run, 150);
    assert.ok(Math.abs(money - run.money - Math.min(...open)) < 1e-5);
    assert.ok(['rad', 'fan', 'oil', 'pump', 'ic'].includes(bought[0].id), bought[0].id);
  }
  assert.deepEqual([run.parts.ecu, run.parts.ksensor], [0, 0]);
});

test('race fuel raises the line auto-cooling goes by', () => {
  const { run, chief } = runWith({ money: 1e9, L: { race: 3 } });
  assert.equal(hotLine(run.parts), 114);
  assert.deepEqual(ids(chief.step(1, run, 113)), []);
  assert.deepEqual(ids(chief.step(1, run, 114)), ['rad']);
});

test('auto-buy buys the cheapest part of the ticked groups, a level at a time', () => {
  const { run, chief } = runWith({ money: 100, crew: { groups: ['block'] } });
  assert.deepEqual(ids(chief.step(1, run, 20)), ['bore']);
  assert.deepEqual(ids(chief.step(0.2, run, 20)), []);
  assert.deepEqual(ids(chief.step(0.05, run, 20)), ['bore']);
  assert.equal(run.parts.cam, 0);                                      // cheaper than some, but not ticked
  const none = runWith({ money: 100 });
  assert.deepEqual(ids(none.chief.step(1, none.run, 20)), []);
});

test('auto-buy never buys a cylinder or either part of an exclusive pair, fitted or not', () => {
  for (const L of [{ bore: 8, inj: 4, cyl: 2, throttle: 1 }, { bore: 8, inj: 4, cyl: 2, turbo: 1, crank: 1 }]) {
    const { run, chief } = runWith({ money: 1e30, L, crew: { groups: EVERY_GROUP } });
    for (let i = 0; i < 300; i++) chief.step(1, run, 20);
    for (const id of ['cyl', 'crank', 'fly', 'turbo', 'sc']) assert.equal(run.parts[id], L[id] ?? (id === 'cyl' ? 1 : 0), id);
  }
});

test('when both are due, auto-cooling gets the money first', () => {
  const { run, chief } = runWith({ money: 15, crew: { groups: ['block'] } });   // a radiator core costs $15, a bore $10
  assert.deepEqual(ids(chief.step(1, run, 106)), ['rad']);
});

test('each job needs its perk and its switch', () => {
  for (const setup of [{ perks: {} }, { crew: { cool: false, buy: false, groups: EVERY_GROUP } }]) {
    const { run, chief } = runWith({ money: 1e9, ...setup });
    assert.deepEqual(ids(chief.step(10, run, 140)), []);
    assert.equal(run.money, 1e9);
  }
});

test('time away is paid the same with a crew chief, which neither repairs nor buys for it', () => {
  const T = 1.7e12, hot = { L: { bore: 30, turbo: 3, cyl: 4 }, money: 500, wear: 0.8, crew: { groups: EVERY_GROUP } };
  const [plainRun, crewed] = [{ awayPay: 1 }, { ...ALL, awayPay: 1 }].map(perks => runWith({ ...hot, perks }).run);
  for (const run of [plainRun, crewed]) run.stamp(T);
  const parts = plain(crewed.parts), found = collectAway(crewed, T + 3600e3);
  assert.ok(found.dollars > 0);
  assert.equal(found.dollars, collectAway(plainRun, T + 3600e3).dollars);
  assert.deepEqual([plain(crewed.parts), crewed.wear, crewed.money], [parts, 0.8, 500 + found.dollars]);
});

test('a payout is spent by auto-buy at its usual pace, one level at a time', () => {
  const T = 1.7e12, { run, chief } = runWith({ L: { bore: 30 }, perks: { ...ALL, awayPay: 4 }, crew: { groups: ['block'] } });
  run.stamp(T);
  collectAway(run, T + 3600e3);
  let bought = 0;
  for (let i = 0; i < 120; i++) bought += chief.step(1 / 120, run, 20).length;    // one second of play
  assert.equal(bought, 4);
});

test('a wipe clears the crew chief, away pay and the time last seen', () => {
  const { run, store } = runWith({ perks: { ...ALL, awayPay: 2, awayTime: 1 }, crew: { groups: ['fuel'] } });
  run.stamp(1.7e12);
  run.wipe();
  for (const r of [run, createRun(store)]) assert.deepEqual([Object.values(plain(r.perks)).some(Boolean), plain(r.crew.groups), r.seen], [false, [], null]);
});
