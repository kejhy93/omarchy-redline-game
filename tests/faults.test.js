'use strict';

// Faults: what they take, what eases them, and when the shop offers it. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const files = ['format.js', 'engine.js', 'upgrades.js', 'faults.js', 'run.js', 'offers.js', 'income.js'];
const NAMES = '{ UPGRADES, FAULTS, FAULT_MAX, FAULT_SHOWS_AT, createEngine, createRun, createIncome, memoryStore, shopOffers, freshLevels, faultLosses, totalLoss }';
const load = change => vm.runInNewContext(`${change(files.map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n'))}\n;(${NAMES})`);
const real = load(source => source);
// The rules are tested on made-up faults and parts, so tuning a real one can't break them
const standIn = (faults, parts = '') => load(source => source
  .replace(/const FAULTS = \[[^]*?\n\];/, `const FAULTS = [${faults}
    { id: 'knock', name: 'knock', notice: 'Knocking', strain: () => 0 },          // the engine asks for this one by name
];`)
  .replace(/^.*\bfixes: '.*\n(?:    .*\n)*/gm, '')
  .replace('const UPGRADES = [', `const UPGRADES = [${parts}`));
// 'rattle' takes 10% per bore level but still heats the coolant, and 'stall' drops firings, 4% flat out
const { UPGRADES, FAULT_MAX, createEngine, createRun, memoryStore, shopOffers, freshLevels, faultLosses, totalLoss } = standIn(`
    { id: 'rattle', name: 'rattle', notice: 'Rattling', heats: true, strain: parts => 0.1 * parts.bore },
    { id: 'stall', name: 'stall', notice: 'Stalling', misfires: true, strain: (parts, at) => 0.04 * at.throttle - 0.001 },`, `
    { id: 'damper', group: 'block', name: 'Damper', fixes: 'rattle', effects: { faultLoss: -0.3 }, desc: e => \`\${pct(e.faultLoss)} rattle\`, base: 100, growth: 2, max: 3 },
    { id: 'starter', group: 'block', name: 'Starter', fixes: 'stall', effects: { faultLoss: -0.5 }, desc: e => \`\${pct(e.faultLoss)} stalling\`, base: 100, growth: 2, max: 1 },`);
// a fault that follows the RPM alone, at idle too
const whirring = standIn("{ id: 'whirr', name: 'whirr', notice: 'Whirring', strain: (parts, at) => at.rpm / 40000 },");

const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: ${actual}, not ${expected}`);
const build = levels => ({ ...freshLevels(), ...levels });
const FLAT_OUT = { rpm: 1800, top: 1, throttle: 1, temp: 90 }, IDLE = { ...FLAT_OUT, throttle: 0 };
const part = id => UPGRADES.find(u => u.id === id);

test('a fault takes its strain, up to the limit, and never gives anything back', () => {
  near(faultLosses(build({ bore: 1 }), IDLE).rattle, 0.1, 'one bore level');
  near(faultLosses(build({ bore: 90 }), IDLE).rattle, FAULT_MAX, 'far past the limit');
  assert.equal(faultLosses(build({}), IDLE).stall, 0);
});

test('each level of the part that fixes it takes its share off that fault only', () => {
  const losses = faultLosses(build({ bore: 90, damper: 2 }), FLAT_OUT);
  near(losses.rattle, FAULT_MAX * 0.4, 'two levels of -30%');
  near(losses.stall, 0.039, 'the other fault');
  near(totalLoss(losses), 1 - (1 - FAULT_MAX * 0.4) * (1 - 0.039), 'together');
});

test('the engine loses that torque and power, but not while it cranks', () => {
  const run = levels => {
    const parts = build(levels), engine = createEngine(() => 0.5);
    engine.start(parts);
    engine.step(1 / 120, parts);
    assert.deepEqual(Object.keys(engine.losses), []);
    for (let i = 0; i < 20 * 120; i++) engine.step(1 / 120, parts);
    return engine;
  };
  const eased = run({ bore: 2, damper: 3, rad: 20 }), bare = run({ bore: 2, rad: 20 });
  near(bare.torque / eased.torque, 0.8 / 0.98, 'torque');
  near(bare.power / eased.power, 0.8 / 0.98, 'power');
});

test('a fault takes its heat along with its torque, unless it still heats the coolant', () => {
  const heatPerTorque = levels => {
    const parts = build({ throttle: 1, rad: 20, ...levels }), engine = createEngine(() => 0.5);
    engine.start(parts);
    for (let i = 0; i < 20 * 120; i++) engine.step(1 / 120, parts, { rev: true });
    return [engine.heatGen / engine.power / (1 + 0.8 * engine.throttle), engine.losses];
  };
  const [stalling, none] = heatPerTorque({}), [both, losses] = heatPerTorque({ bore: 2 });
  assert.ok(none.rattle === 0 && none.stall > 0.03);
  near(losses.rattle, 0.2, 'the fault that heats');
  near(both / stalling, 1 / 0.8, 'heat for each kW');
  near(stalling, 1, 'heat for each kW with only the one that does not');
});

test('only faults that drop firings count as misfires', () => {
  const parts = build({ bore: 2, throttle: 1 }), engine = createEngine(() => 0.5);
  engine.start(parts);
  for (let i = 0; i < 20 * 120; i++) engine.step(1 / 120, parts, { rev: true });
  near(engine.conditions(parts).misfire, engine.losses.stall, 'misfire');
  assert.ok(engine.losses.stall > 0.03);
});

test('the shop keeps a part back until its fault shows up in the run, and a rebuild hides it again', () => {
  const store = memoryStore(), run = createRun(store), engine = createEngine(() => 0.5);
  engine.start(run.parts);
  run.earn(1e6);
  const status = (of = run) => shopOffers(of, engine).find(o => o.part.id === 'damper').status;
  assert.equal(status(), 'hidden');
  assert.equal(run.buy(part('damper')).refused, 'locked');
  assert.equal(run.noteFault('rattle'), true);
  assert.equal(run.noteFault('rattle'), false);
  assert.equal(status(), 'open');
  assert.equal(shopOffers(run, engine).find(o => o.part.id === 'starter').status, 'hidden');
  assert.equal(run.buy(part('damper')).refused, undefined);
  run.save();
  assert.deepEqual([...createRun(store).faults], ['rattle']);
  assert.ok(run.rebuild() > 0);
  assert.deepEqual([[...run.faults], status()], [[], 'hidden']);
});

test('a save from before there were faults loads with none', () => {
  const store = memoryStore();
  store.set('state', { L: { bore: 3 }, money: 5 });
  assert.deepEqual([...createRun(store).faults], []);
});

test('junk and unknown faults in a save are left out', () => {
  for (const [faults, kept] of [[5, []], [{}, []], [true, []], ['rattle', []], [['gone', 'stall', 7], ['stall']]]) {
    const store = memoryStore();
    store.set('state', { L: {}, money: 5, faults });
    assert.deepEqual([...createRun(store).faults], kept, JSON.stringify(faults));
  }
});

test('the shop says what a fault still takes', () => {
  const run = createRun(memoryStore()), engine = createEngine(() => 0.5);
  run.earn(1e6); run.noteFault('rattle'); run.buy(part('bore')); run.buy(part('bore'));
  engine.start(run.parts);
  for (let i = 0; i < 5 * 120; i++) engine.step(1 / 120, run.parts);
  assert.equal(shopOffers(run, engine).find(o => o.part.id === 'damper').text, '-30% rattle · losing 20% torque now');
});

test('feel never moves money through a fault: other idle hunting, same earnings', () => {
  const play = (game, random) => {
    const { createRun, memoryStore, createEngine, createIncome } = game, store = memoryStore();
    store.set('state', { L: { cyl: 6, bore: 30, inj: 20, crank: 25, comp: 3, spark: 5, turbo: 8, throttle: 1, cam: 6, rad: 30, fan: 20 } });
    const run = createRun(store), engine = createEngine(random), income = createIncome();
    engine.start(run.parts);
    for (let i = 0; i < 90 * 120; i++) { engine.step(1 / 120, run.parts, { rev: i % 2400 > 1200 }); income.earn(1 / 120, engine, run); }
    return run.earned;
  };
  for (const game of [whirring, real]) {
    const earned = play(game, () => 0.1);
    assert.ok(earned > 100);
    assert.equal(earned, play(game, () => 0.9));
  }
});

test('the cooling estimate comes true when the loss changes with the RPM cooling wins back', () => {
  const { createEngine, freshLevels, stats } = whirring;
  const parts = { ...freshLevels(), cyl: 4, bore: 12, crank: 20, throttle: 1, rad: 130 }, engine = createEngine(() => 0.5);
  const settle = fitted => { for (let i = 0; i < 180 * 60; i++) engine.step(1 / 60, fitted, { rev: true }); return engine.temp; };
  engine.start(parts);
  const was = settle(parts), gain = engine.coolingGain(parts, 'rad');
  assert.ok(engine.derate < 0.95 && engine.losses.whirr > 0.05 && engine.losses.whirr < 0.24, `derate ${engine.derate}, loss ${engine.losses.whirr}`);
  const got = was - settle({ ...parts, rad: 131 });
  assert.ok(gain > 0 && Math.abs(got - gain) < 0.002, `promised ${gain}, got ${got}`);
});

// ---- the real faults

test('the cooling estimate comes true for an engine that knocks, while the ECU cuts and below the hot line', () => {
  const { createEngine, freshLevels } = real;
  const base = { ...freshLevels(), cyl: 4, bore: 20, inj: 14, crank: 9, throttle: 1, spark: 5, comp: 3, turbo: 3, fan: 13, oil: 11, pump: 9 };
  for (const [levels, cutting] of [[{ rad: 20 }, true], [{ rad: 64, fan: 29 }, false]]) {
    const parts = { ...base, ...levels }, engine = createEngine(() => 0.5), { rad } = parts;
    const settle = fitted => { for (let i = 0; i < 180 * 60; i++) engine.step(1 / 60, fitted, { rev: true }); return engine.temp; };
    engine.start(parts);
    const was = settle(parts), gain = engine.coolingGain(parts, 'rad'), about = `at ${was} °C, losing ${engine.losses.knock}`;
    assert.ok(engine.losses.knock > 0.002 && (engine.derate < 1) === cutting, about);
    const got = was - settle({ ...parts, rad: rad + 1 });
    assert.ok(gain > 0 && Math.abs(got - gain) < 0.002, `promised ${gain}, got ${got}, ${about}`);
  }
});

test('a new engine has no faults, idling or flat out', () => {
  for (const throttle of [0, 1]) for (const temp of [20, 90]) {
    const losses = real.faultLosses(real.freshLevels(), { rpm: 1800, top: 1, throttle, temp });
    for (const [id, loss] of Object.entries(losses)) assert.equal(loss, 0, `${id} at throttle ${throttle}, ${temp} °C`);
  }
});
