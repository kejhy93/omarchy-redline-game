'use strict';

// Level milestones: the steps some parts take at certain levels. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8');
const source = ['format.js', 'engine.js', 'upgrades.js', 'faults.js', 'perks.js', 'crew.js', 'run.js', 'offers.js', 'income.js', 'idle.js', 'away.js'].map(read).join('\n');
const names = 'createRun, collectAway, createCrewChief, crossingTemp, memoryStore, createEngine, shopOffers, levelsUp, settleIdle, payback, costOf, freshLevels, stats, faultLosses, outputAt, milestonesReached, UPGRADES';
const { createRun, collectAway, createCrewChief, crossingTemp, memoryStore, createEngine, shopOffers, levelsUp, settleIdle, payback, costOf, freshLevels, stats, faultLosses, outputAt, milestonesReached, UPGRADES } =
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
  store.set('state', { L: levels, money, wear: 0, milestones: true });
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
  const change = payback(part('bore'), parts, 1, 100, true);
  near(change.gain, settleIdle({ ...parts, bore: 120 }, 1, true).income - settleIdle(parts, 1, true).income, 'gain');
  assert.ok(!change.overheats);
  near(change.seconds, cost / change.gain, 'payback');
});

test('a part\'s row names its next milestone, and says when a press reaches one', () => {
  const offer = (id, levels, money, step) => {
    const { run } = saved(levels, money), engine = createEngine(() => 0.5);
    engine.start(run.parts, { milestones: true });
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
function press(levels, step, id, milestones = true) {
  const said = [];
  const stubs = `const ACTIONS = {}, state = 'playing', addEventListener = () => {}, setTimeout = () => {}, performance = { now: () => 0 };
    const noise = () => {}, sound = () => {}, persist = () => {}, toast = text => said.push(text);`;
  const game = vm.runInNewContext(`${stubs}\n${source}\n${read('shop.js')}
    refreshShop = () => {};
    const store = memoryStore(); store.set('state', { L: levels, money: 1e40, milestones }); store.set('rebuilt', true);
    const run = createRun(store);
    for (const u of UPGRADES) shopRows[u.id] = { classList: { add() {}, remove() {} } };
    buyStep = step;
    ;({ run, press: id => { shownLevels[id] = step; buy(UPGRADES.findIndex(u => u.id === id), false); } })`, { levels, step, said, milestones });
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

// ---- a run begun before there were milestones ----------------------------------------------------
// The same modules with every part's milestones struck from the catalogue: the rules as they were before.
const stripped = source.replace(/milestones: (powerSteps\(\w+\)|COOLING_STEPS), /g, '');
const before = vm.runInNewContext(`${stripped}\n;({ ${names} })`);
const LATE = { cyl: 6, bore: 99, inj: 60, turbo: 19, rad: 60, fan: 55, oil: 49, pump: 50, throttle: 1, spark: 5, comp: 3, race: 3, ecu: 3 };

function oldSave(levels = LATE, state = {}, money = 1e30) {
  const store = memoryStore();
  store.set('state', { L: levels, money, ...state });
  store.set('rebuilt', true);
  return { store, run: createRun(store) };
}

test('only a run that was saved with milestones, or begun since, has them', () => {
  assert.equal(createRun(memoryStore()).milestones, true, 'a new game');
  assert.equal(oldSave().run.milestones, false, 'a save without the field');
  assert.equal(oldSave(LATE, { milestones: true }).run.milestones, true);
  for (const damaged of [false, null, 0, 1, 'true', {}, []]) assert.equal(oldSave(LATE, { milestones: damaged }).run.milestones, false, JSON.stringify(damaged));
});

test('a rebuild and a wipe start them, an explosion and a reload change nothing', () => {
  for (const end of ['rebuild', 'wipe']) {
    const { store, run } = oldSave();
    run.earn(1e7); run[end]();
    assert.deepEqual([run.milestones, createRun(store).milestones], [true, true], end);
  }
  for (const milestones of [false, true]) {
    const { store, run } = oldSave(LATE, { milestones });
    run.wearDown(1); run.repair(); run.save(20); run.load();
    assert.deepEqual([run.milestones, createRun(store).milestones], [milestones, milestones]);
  }
});

test('without milestones every figure is the old one: the engine, idle, payback and the crossing', () => {
  const parts = at(LATE), same = (now, then, what) => assert.equal(JSON.stringify(now), JSON.stringify(then), what);
  same(stats(parts, false), before.stats(parts), 'stats');
  assert.notEqual(stats(parts).tqCyl, before.stats(parts).tqCyl);
  same(settleIdle(parts, 1.5, false), before.settleIdle(parts, 1.5, true), 'idle');
  for (const u of UPGRADES) {
    const old = before.UPGRADES.find(x => x.id === u.id);
    for (const levels of [1, 10]) same(payback(u, parts, 1.5, levels, false), before.payback(old, parts, 1.5, levels, true), `${u.id} ×${levels}`);
  }
  const engine = createEngine(() => 0.5), then = before.createEngine(() => 0.5);
  engine.start(parts, { temp: 90, milestones: false }); then.start(parts, { temp: 90, milestones: true });
  for (let i = 0; i < 30 * 120; i++) { engine.step(1 / 120, parts, { rev: true }); then.step(1 / 120, parts, { rev: true }); }
  same([engine.temp, engine.power, engine.heatGen, engine.coolingGain(parts, 'rad', 10)], [then.temp, then.power, then.heatGen, then.coolingGain(parts, 'rad', 10)], 'engine');
});

test('without milestones the rows show the old figures, and only say when milestones start', () => {
  const offers = (game, run) => {
    const engine = game.createEngine(() => 0.5);
    engine.start(run.parts, { milestones: run.milestones ?? true });
    return game.shopOffers(run, engine, 10);
  };
  const { run } = oldSave({ ...LATE, bore: 24 });
  const oldRun = before.createRun(before.memoryStore());
  const rules = { parts: run.parts, faults: run.faults, money: run.money, bonus: run.bonus, rebuilt: true, milestones: true };
  const now = offers({ createEngine, shopOffers }, run), then = offers(before, { ...oldRun, ...rules });
  now.forEach((offer, i) => {
    const { id, milestones } = offer.part;
    assert.deepEqual(JSON.stringify([offer.figure, offer.text, offer.price]), JSON.stringify([then[i].figure, then[i].text, then[i].price]), id);
    assert.equal(offer.milestone?.text ?? null, milestones && offer.status === 'open' ? 'milestones after a rebuild' : null, id);
  });
});

test('without milestones a press past one announces nothing', () => {
  assert.deepEqual(press({ bore: 24 }, 1, 'bore', false).said, []);
  assert.deepEqual(press({ cyl: 2 }, 10, 'turbo', false).said, ['Turbocharger fitted · no supercharger this run']);
});

test('a saved run that was only ever opened has milestones: there are no old numbers to keep', () => {
  const stock = { L: freshLevels(), money: 0, earned: 0, wear: 0, temp: 20 };
  const load = state => { const store = memoryStore(); store.set('state', state); return createRun(store); };
  assert.equal(load(stock).milestones, true);
  assert.equal(load({ L: freshLevels() }).milestones, true, 'with fields left out');
  for (const played of [{ money: 1 }, { earned: 1 }, { wear: 0.1 }, { L: { bore: 1 } }, { L: { cyl: 2 } }]) {
    assert.equal(load({ ...stock, ...played }).milestones, false, JSON.stringify(played));
  }
  assert.equal(load({ ...stock, milestones: false }).milestones, false, 'a field that says off stays off');
});

test('what works out a figure or runs an engine refuses to guess whether the run has milestones', () => {
  const parts = at({ bore: 30 }), bore = part('bore'), refused = /say whether the run has milestones/;
  for (const flag of [undefined, null, 1, 'false']) {
    assert.throws(() => settleIdle(parts, 1, flag), refused);
    assert.throws(() => payback(bore, parts, 1, 1, flag), refused);
    assert.throws(() => crossingTemp(bore, parts, 1, flag), refused);
    assert.throws(() => createEngine(() => 0.5).start(parts, { milestones: flag }), refused);
  }
  assert.throws(() => createEngine(() => 0.5).start(parts), refused);
});

test('the overheats note goes by the run\'s milestones', () => {
  // one level short of a milestone that takes this engine over the hot line
  const parts = at({ throttle: 1, cyl: 6, bore: 24, crank: 31, comp: 3, pin: 1, inj: 24, cai: 3, hdr: 3, muf: 1, pipes: 1, cat: 1, cam: 52, overlap: 4, spark: 5, rad: 24, fan: 18, oil: 16, pump: 14 });
  assert.equal(crossingTemp(part('bore'), parts, 1, false), null);
  assert.ok(crossingTemp(part('bore'), parts, 1, true) > 105);
});

test('an old run pressing for a part already past a milestone announces nothing', () => {
  assert.deepEqual(press({ bore: 30 }, 1, 'bore', false).said, []);
});

// ---- the page hands the run's milestones on: to the engine it starts and to the drawing
function handedOn(file, stubs, call) {
  return [false, true].map(milestones => vm.runInNewContext(`${stubs}\n${read(file)}\n${call}`, { run: { parts: at({}), milestones, exploded: false } }));
}

test('the page starts the engine with the run\'s milestones, after a load and after a repair', () => {
  const stubs = `let told; const revToggle = { off() {} }, motion = { start() {} }, forgetEngineEvents = () => {};
    const engine = { start: (parts, options) => { told = options; }, blowUp() {} };
    const createAwayClock = () => ({}), createCrewChief = () => ({});`;
  assert.deepEqual(handedOn('progress.js', stubs, 'startEngine({ temp: 90 }); [told.milestones, told.temp]').map(x => [...x]), [[false, 90], [true, 90]]);
});

test('the page draws the engine with the run\'s milestones', () => {
  // a canvas, a window and a palette that take anything, and a drawEngine that only notes what it was given
  const stubs = `const nothing = new Proxy(function () {}, { get: (_, key) => key === Symbol.toPrimitive ? () => 0 : nothing, apply: () => nothing });
    const ctx = nothing, cv = { width: 900, height: 560 }, P = { muted: '#000000' }, LIGHT = false, DPR = 1, DIM = '#000000', clock = 0;
    const INLINE_MAX = 8, engine = {}, motion = {}, innerWidth = 900, innerHeight = 560, document = {}, $ = () => ({ offsetHeight: 0 });
    const getComputedStyle = () => ({ getPropertyValue: () => '300' }), THREE = { MathUtils: { damp: x => x } }, rgba = () => '';
    let view = null, told;`;
  const call = `drawGauges = () => {}; placeLabels = () => [];
    drawEngine = (c, given) => { told = given.milestones; return Object.assign([], { avoid: [], markers: [] }); };
    render2D(0, {}); told`;
  assert.deepEqual(handedOn('engine-drawing.js', stubs, call), [false, true]);
});

// ---- away pay and the crew chief ----

test('time away is paid by the old rules to an old run, and by the new to a new one', () => {
  const T = 1.7e12, paid = [false, true].map(milestones => {
    const store = memoryStore();
    store.set('state', { L: at(LATE), milestones }); store.set('perks', { awayPay: 4 }); store.set('seen', T);
    return collectAway(createRun(store), T + 3600e3).dollars;
  });
  near(paid[0], before.settleIdle(at(LATE), 1, false).income * 3600, 'old');
  near(paid[1], settleIdle(at(LATE), 1, true).income * 3600, 'new');
  assert.ok(paid[1] > 2 * paid[0]);
});

test('the crew chief buying past a milestone leaves an old run old and a new run new', () => {
  for (const milestones of [false, true]) {
    const store = memoryStore();
    store.set('state', { L: at({ bore: 24 }), money: 1e9, milestones });
    store.set('perks', { autoBuy: 1 }); store.set('crew', { groups: ['block'] });
    const run = createRun(store), chief = createCrewChief();
    for (let i = 0; i < 100 && run.parts.bore < 25; i++) chief.step(1, run, 20);
    run.save();
    assert.deepEqual([run.parts.bore, run.milestones, createRun(store).milestones], [25, milestones, milestones]);
  }
});

test('a milestone the crew chief buys up to is announced, and no other purchase of its', () => {
  for (const milestones of [false, true]) {
    const said = [], notes = [];
    let now = 0;
    const stubs = `const ACTIONS = {}, addEventListener = () => {}, setTimeout = f => f(), performance = { now: () => clockNow() };
      const toast = text => said.push(text), sound = f => notes.push(f), noise = () => {}, wasPressed = () => false, isHeld = () => false;
      const revToggle = { on: false, advance() {} }, revPointer = false, revButton = false, enginePending = () => false, motion = {};
      const engine = { step: () => [], losses: {}, temp: 20 }, income = { earn() {} }, wearEngine = () => {}, persist = () => {};
      const workshopOpen = () => false;
      let rebuildSeen = -1, alarmTimer = 0, saveTimer = 9, score = 0;`;
    const game = vm.runInNewContext(`${stubs}\n${source}\n${read('shop.js')}\n${read('simulation.js')}
      const store = memoryStore(); store.set('state', { L: levels, money: 1e9, milestones });
      store.set('perks', { autoBuy: 1 }); store.set('crew', { groups: ['block', 'fuel'] });
      const run = createRun(store), crewChief = createCrewChief();
      ;({ run, update })`, { levels: at({ bore: 24, inj: 24, throttle: 1 }), milestones, said, notes, clockNow: () => now });
    for (let i = 0; i < 200 && (game.run.parts.bore < 25 || game.run.parts.inj < 25); i++) { game.update(0.25); now += 250; }
    assert.ok(game.run.parts.bore >= 25 && game.run.parts.inj >= 25);
    const expected = ['Wider bore Lv 25 milestone: ×2 torque', 'Fuel injectors Lv 25 milestone: ×2 torque'];
    assert.deepEqual(said.sort(), milestones ? expected.sort() : [], `milestones ${milestones}`);
    assert.equal(notes.length > 0, milestones);
  }
});
