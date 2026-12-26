'use strict';

// Away pay: what is paid for time away, and when. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['format.js', 'engine.js', 'upgrades.js', 'faults.js', 'perks.js', 'crew.js', 'run.js', 'income.js', 'idle.js', 'away.js']
  .map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createRun, memoryStore, createAwayClock, collectAway, awaySummary, settleIdle, createEngine, createIncome, freshLevels, PERKS, perkStatus } =
  vm.runInNewContext(`${source}\n;({ createRun, memoryStore, createAwayClock, collectAway, awaySummary, settleIdle, createEngine, createIncome, freshLevels, PERKS, perkStatus })`);

const HOUR = 3600e3, T = 1.7e12;
const close = (a, b) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${a} != ${b}`);
// a saved run, last there at T
function runWith({ perks = { awayPay: 1 }, state = {}, seen = T, ...more } = {}) {
  const store = memoryStore();
  for (const [key, value] of Object.entries({ state, perks, seen, ...more })) if (value !== undefined) store.set(key, value);
  return { run: createRun(store), store };
}
// what the run earns a second left idling
const idle = run => settleIdle(run.parts, run.bonus, run.milestones).income;
function clockWith(options) {
  const { run, store } = runWith(options), found = [];
  return { run, store, found, clock: createAwayClock(run, f => found.push(f)) };
}

test('nothing is paid without the perk', () => {
  const { run } = runWith({ perks: {} });
  const found = collectAway(run, T + HOUR);
  assert.deepEqual([found.seconds, found.paid, found.dollars, run.earned], [3600, 0, 0, 0]);
});

test('each level pays its share of idle income, for no longer than the duration', () => {
  for (const [awayPay, awayTime, hours, share, paidHours] of [
    [1, 0, 1, 0.25, 1], [1, 0, 5, 0.25, 2], [2, 1, 5, 0.5, 4], [3, 2, 10, 0.75, 8], [4, 3, 100, 1, 12]]) {
    const { run } = runWith({ perks: { awayPay, awayTime }, knowhow: 10 });
    const found = collectAway(run, T + hours * HOUR);
    assert.equal(found.paid, paidHours * 3600);
    close(found.dollars, idle(run) * share * paidHours * 3600);
    close(run.earned, found.dollars);
    close(run.money, found.dollars);
  }
});

test('the duration cannot be bought before the unlock', () => {
  assert.equal(perkStatus(PERKS.find(p => p.id === 'awayTime'), { awayPay: 0 }), 'locked');
  assert.equal(perkStatus(PERKS.find(p => p.id === 'awayTime'), { awayPay: 1 }), 'open');
});

test('the same time is paid once, also after a reload', () => {
  const { run, store } = runWith();
  const { dollars } = collectAway(run, T + HOUR);
  run.save();
  const next = createRun(store);
  assert.equal(collectAway(next, T + HOUR), null);
  close(next.earned, dollars);
  close(next.best, dollars);
});

test('an old save (no time noted), a junk time, a clock set back and a blown engine pay nothing', () => {
  for (const options of [{ seen: 'yesterday' }, { seen: -5 }, { seen: 0 }, { seen: null }, { seen: T + 2 * HOUR }, { state: { wear: 1 } }]) {
    const { run, store } = runWith(options);
    assert.equal(collectAway(run, T + HOUR), null, JSON.stringify(options));
    assert.equal(run.earned, 0);
    assert.equal(store.get('seen'), T + HOUR);             // and the next absence is measured from here
  }
});

test('with no saved run there is nothing to pay, and a wipe forgets the time', () => {
  const store = memoryStore();
  store.set('seen', T);
  assert.equal(collectAway(createRun(store), T + HOUR), null);
  const wiped = runWith();
  wiped.run.wipe();
  assert.equal(wiped.store.get('seen', null), null);
});

test('a build that settles past the hot line earns the ECU-cut income, with no wear', () => {
  const parts = { ...freshLevels(), turbo: 4, cam: 8 };
  const { run } = runWith({ state: { L: parts, wear: 0.4 } });
  const settled = settleIdle(run.parts, run.bonus, run.milestones);
  assert.ok(settled.overheats);
  const found = collectAway(run, T + HOUR);
  close(found.dollars, settled.income * 0.25 * 3600);
  assert.equal(found.temp, settled.temp);
  assert.equal(run.wear, 0.4);
});

test('settled income is what the real engine earns left idling, and pedal and know-how of the moment do not move it', () => {
  for (const build of [{}, { cyl: 8, bore: 20, rad: 10, gbox: 3 }, { cyl: 16, turbo: 10, throttle: 1, rad: 30, pump: 20 }, { turbo: 4, cam: 8 }]) {
    const parts = { ...freshLevels(), ...build }, engine = createEngine(() => 0.5), income = createIncome();
    engine.start(parts, { milestones: true });
    const sink = { parts, bonus: 1, earn() {} };
    for (let i = 0; i < 600 * 60; i++) { engine.step(1 / 60, parts); income.earn(1 / 60, engine, sink); }
    const settled = settleIdle(parts, 1, true);
    assert.ok(Math.abs(income.rate - settled.income) / settled.income < 0.02, `${JSON.stringify(build)}: ${income.rate} != ${settled.income}`);
    assert.ok(Math.abs(engine.temp - settled.temp) < 1, `${JSON.stringify(build)}: ${engine.temp} != ${settled.temp}`);
  }
});

test('the clock pays on a return from hidden, once, however many events say so', () => {
  const { run, clock, found } = clockWith();
  clock.open(T, false);
  clock.leave(T + 1000);
  clock.leave(T + HOUR);                                   // closing a hidden page does not restart the absence
  clock.tick(T + HOUR);                                    // nor does a frame while hidden
  clock.comeBack(T + HOUR + 1000);
  clock.comeBack(T + HOUR + 1000);
  clock.tick(T + HOUR + 1016);
  assert.deepEqual(found.map(f => f.seconds), [3600]);
  close(run.earned, idle(run) * 0.25 * 3600);
});

test('a page closed while hidden is paid from when it was hidden', () => {
  const { store, clock } = clockWith();
  clock.open(T, false);
  clock.leave(T + 1000);
  clock.leave(T + HOUR);
  assert.equal(store.get('seen'), T + 1000);
});

test('a long gap between frames is a sleep; a slow frame is not; frames keep the time fresh', () => {
  const { store, clock, found } = clockWith();
  clock.open(T, false);
  for (let t = T; t <= T + 600e3; t += 5000) clock.tick(t);  // a title screen or a pause left on show for 10 minutes
  assert.equal(found.length, 0);
  assert.equal(store.get('seen'), T + 600e3);
  clock.tick(T + 600e3 + HOUR);
  assert.deepEqual(found.map(f => f.seconds), [3600]);
});

test('hiding or closing right after a sleep still pays for it', () => {
  const { clock, found } = clockWith();
  clock.open(T, false);
  clock.leave(T + HOUR);
  assert.deepEqual(found.map(f => f.seconds), [3600]);
});

test('a page that loads hidden is away until shown', () => {
  const { clock, found } = clockWith();
  clock.open(T + HOUR, true);
  clock.leave(T + HOUR + 1);
  clock.comeBack(T + 2 * HOUR);
  assert.deepEqual(found.map(f => f.seconds), [7200]);
});

test('two tabs on one save are paid for the same time once', () => {
  const { run, store } = runWith(), other = createRun(store);
  assert.ok(collectAway(run, T + HOUR).dollars > 0);
  assert.equal(collectAway(other, T + HOUR), null);
});

test('restarting the clock forgets the time before it, and a clock never opened does nothing', () => {
  const { run, store, clock, found } = clockWith();
  clock.tick(T + HOUR); clock.leave(T + HOUR); clock.comeBack(T + HOUR);
  assert.equal(store.get('seen'), T);
  clock.restart(T + HOUR);
  assert.equal(collectAway(run, T + HOUR + 1000).seconds, 1);
  assert.equal(found.length, 0);
});

test('the summary comes after 5 minutes, and says when the time was capped', () => {
  assert.equal(awaySummary({ seconds: 299, paid: 299, dollars: 5 }), null);
  assert.equal(awaySummary({ seconds: 3600, paid: 0, dollars: 0 }), null);
  assert.equal(awaySummary({ seconds: 300, paid: 300, dollars: 1500 }), 'Away 5m 00s: +$1.50K');
  assert.equal(awaySummary({ seconds: 54000, paid: 7200, dollars: 1500 }), 'Away 15h 00m, paid for 2h 00m: +$1.50K');
});

test('the coolant comes back where idle settles, and hardly moves over a flick away', () => {
  const engine = createEngine(() => 0.5);
  engine.start(freshLevels(), { temp: 120, milestones: true });
  engine.rest(60, 0.5);
  assert.ok(engine.temp > 110);
  engine.rest(60, 600);
  close(engine.temp, 60);
});
