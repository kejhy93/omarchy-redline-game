'use strict';

// Faults: what they take, what eases them, and when the shop offers it. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const files = ['format.js', 'engine.js', 'upgrades.js', 'faults.js', 'perks.js', 'crew.js', 'run.js', 'offers.js', 'income.js', 'idle.js'];
const NAMES = '{ UPGRADES, FAULTS, FAULT_MAX, FAULT_SHOWS_AT, createEngine, createRun, createIncome, memoryStore, shopOffers, freshLevels, faultLosses, totalLoss, stats, torqueAt }';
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
    engine.start(parts, { milestones: true });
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
    engine.start(parts, { milestones: true });
    for (let i = 0; i < 20 * 120; i++) engine.step(1 / 120, parts, { rev: true });
    return [engine.heatGen / engine.power / (1 + 0.2 * engine.throttle), engine.losses];
  };
  const [stalling, none] = heatPerTorque({}), [both, losses] = heatPerTorque({ bore: 2 });
  assert.ok(none.rattle === 0 && none.stall > 0.03);
  near(losses.rattle, 0.2, 'the fault that heats');
  near(both / stalling, 1 / 0.8, 'heat for each kW');
  near(stalling, 1, 'heat for each kW with only the one that does not');
});

test('only faults that drop firings count as misfires', () => {
  const parts = build({ bore: 2, throttle: 1 }), engine = createEngine(() => 0.5);
  engine.start(parts, { milestones: true });
  for (let i = 0; i < 20 * 120; i++) engine.step(1 / 120, parts, { rev: true });
  near(engine.conditions(parts).misfire, engine.losses.stall, 'misfire');
  assert.ok(engine.losses.stall > 0.03);
});

test('the shop keeps a part back until its fault shows up in the run, and a rebuild hides it again', () => {
  const store = memoryStore(), run = createRun(store), engine = createEngine(() => 0.5);
  engine.start(run.parts, { milestones: true });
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
  engine.start(run.parts, { milestones: true });
  for (let i = 0; i < 5 * 120; i++) engine.step(1 / 120, run.parts);
  assert.equal(shopOffers(run, engine).find(o => o.part.id === 'damper').text, '-30% rattle · losing 20% torque now');
});

test('feel never moves money through a fault: other idle hunting, same earnings', () => {
  const play = (game, random) => {
    const { createRun, memoryStore, createEngine, createIncome } = game, store = memoryStore();
    store.set('state', { L: { cyl: 6, bore: 30, inj: 20, crank: 25, comp: 3, spark: 5, turbo: 8, throttle: 1, cam: 6, rad: 30, fan: 20 } });
    const run = createRun(store), engine = createEngine(random), income = createIncome();
    engine.start(run.parts, { milestones: true });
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
  const parts = { ...freshLevels(), cyl: 4, bore: 12, crank: 20, throttle: 1, rad: 82 }, engine = createEngine(() => 0.5);
  const settle = fitted => { for (let i = 0; i < 360 * 60; i++) engine.step(1 / 60, fitted, { rev: true }); return engine.temp; };
  engine.start(parts, { milestones: true });
  const was = settle(parts), gain = engine.coolingGain(parts, 'rad');
  assert.ok(engine.derate < 0.95 && engine.losses.whirr > 0.05 && engine.losses.whirr < 0.24, `derate ${engine.derate}, loss ${engine.losses.whirr}`);
  const got = was - settle({ ...parts, rad: 83 });
  assert.ok(gain > 0 && Math.abs(got - gain) < 0.002, `promised ${gain}, got ${got}`);
});

// ---- the real faults

test('the cooling estimate comes true for an engine that knocks, while the ECU cuts and below the hot line', () => {
  const { createEngine, freshLevels } = real;
  const base = { ...freshLevels(), cyl: 4, bore: 20, inj: 14, crank: 9, throttle: 1, spark: 5, comp: 3, turbo: 3, fan: 13, oil: 11, pump: 9 };
  for (const [levels, cutting] of [[{ rad: 12 }, true], [{ rad: 35, fan: 24 }, false]]) {
    const parts = { ...base, ...levels }, engine = createEngine(() => 0.5), { rad } = parts;
    const settle = fitted => { for (let i = 0; i < 360 * 60; i++) engine.step(1 / 60, fitted, { rev: true }); return engine.temp; };
    engine.start(parts, { milestones: true });
    const was = settle(parts), gain = engine.coolingGain(parts, 'rad'), about = `at ${was} °C, losing ${engine.losses.knock}`;
    assert.ok(engine.losses.knock > 0.002 && (engine.derate < 1) === cutting, about);
    const got = was - settle({ ...parts, rad: rad + 1 });
    assert.ok(gain > 0 && Math.abs(got - gain) < 0.002, `promised ${gain}, got ${got}, ${about}`);
  }
});

test('all four faults at once: the coolant settles, cooling does what it promises, and every fix gives power back', () => {
  const { createEngine, freshLevels, UPGRADES } = real;
  const parts = { ...freshLevels(), cyl: 6, bore: 20, inj: 14, crank: 26, throttle: 1, spark: 5, comp: 2, turbo: 4, rad: 19, fan: 24, oil: 22, pump: 20 };
  const settled = fitted => {
    const engine = createEngine(() => 0.5);
    engine.start(fitted, { temp: 90, milestones: true });
    for (let i = 0; i < 360 * 60; i++) engine.step(1 / 60, fitted, { rev: true });
    return engine;
  };
  const engine = settled(parts), { temp, power } = engine, gain = engine.coolingGain(parts, 'rad');
  assert.ok(Object.values(engine.losses).every(loss => loss > 0.005), JSON.stringify([temp, engine.losses]));
  for (let i = 0; i < 10 * 60; i++) { engine.step(1 / 60, parts, { rev: true }); assert.ok(Math.abs(engine.temp - temp) < 0.001); }
  const got = temp - settled({ ...parts, rad: parts.rad + 1 }).temp;
  assert.ok(gain > 0 && Math.abs(got - gain) < 0.002, `promised ${gain}, got ${got}`);
  for (const { id } of UPGRADES.filter(u => u.fixes)) assert.ok(settled({ ...parts, [id]: 1 }).power > power, id);
});

test('only knock heats the coolant with the torque it takes', () => {
  assert.deepEqual([...real.FAULTS].filter(f => f.heats).map(f => f.id), ['knock']);
});

test('a new engine has no faults, idling or flat out', () => {
  for (const throttle of [0, 1]) for (const temp of [20, 90]) {
    const losses = real.faultLosses(real.freshLevels(), { rpm: 1800, top: 1, throttle, temp });
    for (const [id, loss] of Object.entries(losses)) assert.equal(loss, 0, `${id} at throttle ${throttle}, ${temp} °C`);
  }
});

test('the spark blows out under boost and compression, harder with the pedal, and plugs ease it', () => {
  const FULL = { rpm: 5000, top: 1, throttle: 1, temp: 90 };
  const loss = (levels, at = FULL) => real.faultLosses({ ...real.freshLevels(), ...levels }, at).blowout;
  assert.equal(loss({ cyl: 8, bore: 60, inj: 40, crank: 30, spark: 5, cam: 10, wg: 3 }), 0);   // no boost or compression, however big
  assert.equal(loss({ turbo: 1 }), 0);
  for (const levels of [{ turbo: 2 }, { sc: 2 }, { comp: 2 }]) assert.ok(loss(levels) >= real.FAULT_SHOWS_AT, JSON.stringify(levels));
  assert.ok(loss({ turbo: 4, wg: 2 }) > loss({ turbo: 4 }));
  assert.ok(loss({ turbo: 4 }, { ...FULL, throttle: 0 }) < loss({ turbo: 4 }) / 2);
  assert.equal(loss({ turbo: 30, comp: 3 }), real.FAULT_MAX);
  near(loss({ turbo: 30, plugs: 3 }), real.FAULT_MAX * 0.1, 'three levels of plugs');
});

test('a turbo engine misfires by as much as the blown sparks cost it', () => {
  const parts = { ...real.freshLevels(), cyl: 2, throttle: 1, turbo: 6, rad: 30 }, engine = real.createEngine(() => 0.5);
  engine.start(parts, { milestones: true });
  for (let i = 0; i < 20 * 120; i++) engine.step(1 / 120, parts, { rev: true });
  assert.ok(engine.losses.blowout > 0.05);
  assert.ok(engine.conditions(parts).misfire >= engine.losses.blowout - 1e-9);     // other faults may add to it
});

test('one more level of boost or compression pays off, whatever sparks it blows out', () => {
  const torque = parts => real.stats(parts).tqCyl * (1 - real.faultLosses(parts, { rpm: 5000, top: 1, throttle: 1, temp: 90 }).blowout);
  for (const id of ['turbo', 'sc', 'comp']) for (let boost = 0; boost < 30; boost++) for (let comp = 0; comp < 3; comp++) for (const plugs of [0, 3]) {
    const was = { ...real.freshLevels(), [id === 'sc' ? 'sc' : 'turbo']: boost, comp, plugs };
    assert.ok(torque({ ...was, [id]: was[id] + 1 }) > torque(was) * 1.01, `${id} from ${JSON.stringify({ boost, comp, plugs })}`);
  }
});

test('valve float comes from revs alone: none at stock or idle, more with every crank level, eased by springs', () => {
  const { stats, freshLevels, faultLosses } = real;
  const float = (levels, throttle = 1) => {
    const parts = { ...freshLevels(), ...levels }, s = stats(parts), rpm = throttle ? s.redline : s.idle;
    return faultLosses(parts, { rpm, top: rpm / s.redline, throttle, temp: 90 }).float;
  };
  assert.equal(float({ crank: 9 }), 0);
  assert.equal(float({ crank: 25, cam: 20 }, 0), 0);
  assert.ok(float({ crank: 10 }) > 0.01 && float({ fly: 15 }) > 0.01);
  assert.ok(float({ crank: 15 }) > float({ crank: 10 }));
  near(float({ crank: 40 }), FAULT_MAX, 'the limit');
  near(float({ crank: 40, springs: 3 }), FAULT_MAX * 0.1, 'with every level of springs');
});

test('a higher redline still makes more power, whatever the valves do', () => {
  const { stats, freshLevels, faultLosses, torqueAt, totalLoss } = real;
  const power = crank => {
    const parts = { ...freshLevels(), crank }, s = stats(parts);
    return torqueAt(parts, s, 1, s.redline) * s.redline * (1 - totalLoss(faultLosses(parts, { rpm: s.redline, top: 1, throttle: 1, temp: 90 })));
  };
  for (let crank = 0; crank < 60; crank++) assert.ok(power(crank + 1) > power(crank), `level ${crank + 1}`);
});

test('the valves are seen and heard floating at the RPM on show, whatever the gear', () => {
  const { createEngine, freshLevels } = real, cooled = { throttle: 1, rad: 40, fan: 30, pump: 30, oil: 30 };
  const watch = (levels, seconds, each) => {
    const parts = { ...freshLevels(), ...cooled, ...levels }, engine = createEngine(() => 0.5);
    engine.start(parts, { milestones: true });
    for (let i = 0; i < (seconds + 20) * 120; i++) {
      engine.step(1 / 120, parts, { rev: i > 20 * 120 });
      each(engine, engine.conditions(parts).valveFloat, i / 120 - 20);
    }
    return engine.conditions(parts).valveFloat;
  };
  let floated = 0;
  const bare = watch({ crank: 20 }, 40, (engine, float, revving) => { if (engine.cranking || revving < 0) assert.equal(float, 0); });
  const eased = watch({ crank: 20, springs: 2 }, 40, () => {});
  assert.ok(bare > 0.3 && eased > 0 && eased < bare / 2, `${bare}, then ${eased} with springs`);
  watch({ crank: 12, gbox: 4 }, 60, (engine, float) => { if (float > 0) { floated++; assert.ok(engine.rpm > 5500, `${float} at ${engine.rpm} rpm`); } });
  assert.ok(floated > 100);
});

test('weak spark follows the firing rate: high RPM and many cylinders, and coil packs ease it', () => {
  const { freshLevels, faultLosses, FAULT_MAX } = real;
  const loss = (levels, rpm) => faultLosses({ ...freshLevels(), ...levels }, { ...FLAT_OUT, rpm }).weakspark;
  assert.equal(loss({}, 12000), 0);                              // one cylinder keeps up, even at 12000 rpm
  assert.equal(loss({ cyl: 4 }, 6000), 0);
  assert.ok(loss({ cyl: 4 }, 7000) > 0.01);
  near(loss({ cyl: 8 }, 6000), loss({ cyl: 6 }, 8000), 'the same firing rate');
  near(loss({ cyl: 4 }, 12250), FAULT_MAX / 2, 'halfway to the limit');
  near(loss({ cyl: 8 }, 20000), FAULT_MAX, 'far past the limit');
  near(loss({ cyl: 8, coils: 3 }, 20000), FAULT_MAX * 0.1, 'with every coil pack');
  assert.equal(real.FAULTS.find(f => f.id === 'weakspark').misfires, true);                      // so it is heard
});

test('more RPM still pays off all the way through weak spark, with or without coil packs', () => {
  for (const coils of [0, 3]) for (const cyl of [2, 4, 6, 8, 12, 16]) {
    const parts = { ...real.freshLevels(), cyl, coils };
    const power = rpm => rpm * (1 - real.faultLosses(parts, { ...FLAT_OUT, rpm }).weakspark);      // at the same torque
    for (let rpm = 1000; rpm < 30000; rpm += 200) assert.ok(power(rpm + 200) > power(rpm), `${cyl} cylinders at ${rpm} rpm`);
  }
});
