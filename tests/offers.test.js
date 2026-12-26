'use strict';

// The shop's offers: what it says about each part, without a page. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['format.js', 'engine.js', 'upgrades.js', 'faults.js', 'perks.js', 'crew.js', 'run.js', 'offers.js', 'income.js', 'idle.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createRun, memoryStore, createEngine, shopOffers, UPGRADES, GROUPS, costOf, hotkeyCodes } = vm.runInNewContext(`${source}\n;({ createRun, memoryStore, createEngine, shopOffers, UPGRADES, GROUPS, costOf, hotkeyCodes })`);

function shop(levels = {}, money = 0, rev = 0) {
  const store = memoryStore();
  store.set('state', { L: levels, money });
  const run = createRun(store), engine = createEngine(() => 0.5);
  engine.start(run.parts, { milestones: true });
  for (let i = 0; i < rev * 120; i++) engine.step(1 / 120, run.parts, { rev: true });
  return { run, engine, offer: id => shopOffers(run, engine).find(o => o.part.id === id) };
}

test('an open part shows its price, and is affordable from exactly that much money', () => {
  const at = money => shop({}, money).offer('bore');
  assert.deepEqual([at(10).status, at(10).price, at(10).level], ['open', '$10.00', 'Lv 0']);
  assert.equal(at(9.99).affordable, false);
  assert.equal(at(10).affordable, true);
});

test('a locked part says what it needs, and is never affordable', () => {
  const { status, price, text, affordable } = shop({}, 1e12).offer('inj');
  assert.deepEqual([status, price, text, affordable], ['locked', 'locked', 'Needs Wider bore Lv 2', false]);
});

test('an excluded part names the part in its place, even when its own needs are not met', () => {
  const { status, price, text, affordable } = shop({ crank: 1 }, 1e12).offer('fly');
  assert.deepEqual([status, price, text, affordable], ['excluded', 'excluded', "Can't fit with the forged crank", false]);
  assert.equal(shop({ turbo: 1 }).offer('sc').text, "Can't fit with the turbocharger");
});

test('a maxed part has no price, and the summary counts its levels unless it is a one-off', () => {
  const { offer } = shop({ cyl: 16, spark: 5, throttle: 1 }, 1e12);
  const says = id => { const { status, affordable, level, price, summary } = offer(id); return [status, affordable, level, price, summary]; };
  assert.deepEqual(says('spark'), ['maxed', false, 'Lv 5/5', 'max', 'Spark advance 5/5']);
  assert.deepEqual(says('throttle'), ['maxed', false, '', 'fitted', 'Throttle pedal']);
  assert.deepEqual(says('cyl'), ['maxed', false, '', 'max', '16 cylinders']);
});

test('the current value shows once a part is fitted, and from the start for the cylinder and the camshaft', () => {
  const stock = shop(), fitted = shop({ bore: 1 });
  assert.equal(stock.offer('cyl').text, `${stock.offer('cyl').part.desc} · 1 of 16 cylinders`);
  assert.match(stock.offer('cam').text, / · idles at 800 rpm$/);
  assert.equal(stock.offer('bore').text, stock.offer('bore').part.desc);
  assert.match(fitted.offer('bore').text, / · 15\.00 Nm per piston$/);
});

test('the gearbox counts its levels with no maximum, and is never maxed', () => {
  const { status, level, price } = shop({ throttle: 1, gbox: 20 }).offer('gbox');
  assert.deepEqual([status, level], ['open', 'Lv 20']);
  assert.match(price, /^\$[\d.e+]+[A-Za-z]*$/);
});

test('the gearbox shows the gear this engine is in', () => {
  const levels = { throttle: 1, gbox: 2, crank: 8, rad: 30, fan: 20 };
  assert.match(shop(levels).offer('gbox').text, / · 4-speed, in N$/);
  const revved = shop(levels, 0, 40);
  assert.equal(revved.engine.gear, 4);
  assert.match(revved.offer('gbox').text, / · 4-speed, in 4$/);
});

test('cooling parts promise what the engine estimates, once there is heat to shed', () => {
  const levels = { cyl: 2, throttle: 1, turbo: 2, bore: 5, crank: 4, rad: 15, spark: 3 }, { run, engine, offer } = shop(levels, 0, 60);
  for (const id of ['rad', 'fan', 'oil', 'pump', 'ic']) {
    const gain = engine.coolingGain(run.parts, id);
    assert.ok(gain >= 0.05, `${id}: ${gain}`);
    assert.ok(offer(id).text.endsWith(` · next: -${gain < 10 ? gain.toFixed(1) : Math.round(gain)} °C`), offer(id).text);
  }
  assert.doesNotMatch(offer('ecu').text, /next/);                 // it changes the cut, not the cooling
  assert.doesNotMatch(shop(levels).offer('rad').text, /next/);    // a cold engine has nothing to gain
});

test('what the shop offers is what buying does', () => {
  const builds = [{}, { crank: 1 }, { bore: 8, cam: 3, spark: 5, rad: 4 }, { cyl: 16, throttle: 1, gbox: 4, turbo: 1, wg: 3, ic: 3, hdr: 3 }];
  const seen = new Set();
  for (const levels of builds) for (const money of [0, 1e12]) for (const { id } of UPGRADES) {
    const { run, offer } = shop(levels, money), part = UPGRADES.find(u => u.id === id), { status, affordable } = offer(id);
    const level = run.parts[id], cost = costOf(part, run.parts), refused = run.buy(part).refused;
    seen.add(status);
    assert.deepEqual([run.parts[id], run.money], affordable ? [level + 1, money - cost] : [level, money], `${id} at $${money}`);
    assert.equal(refused, { maxed: 'maxed', hidden: 'locked', excluded: 'locked', locked: 'locked', open: affordable ? undefined : 'money' }[status], `${id} at $${money}`);
  }
  for (const status of ['maxed', 'excluded', 'locked', 'open']) assert.ok(seen.has(status), status);
});

test('the catalogue cannot be changed, and no two parts share a hotkey', () => {
  for (const u of UPGRADES) assert.ok(Object.isFrozen(u) && (!u.effects || Object.isFrozen(u.effects)), u.id);
  assert.ok(Object.isFrozen(UPGRADES) && GROUPS.every(Object.isFrozen) && Object.isFrozen(GROUPS));
  const codes = Array.from(UPGRADES, u => [...hotkeyCodes(u)]).flat();
  assert.deepEqual(codes.filter((code, i) => codes.indexOf(code) !== i), []);
  for (const code of codes) assert.match(code, /^(Digit\d|Numpad\d|Key[A-Z]|Comma|Period)$/);
});

test('the camshaft says it is held back once idle reaches half the redline, and stays on sale', () => {
  assert.match(shop({ cam: 1 }).offer('cam').text, / · idles at 880 rpm$/);
  for (const levels of [{ cam: 2 }, { cyl: 3 }]) {
    const { status, text } = shop(levels).offer('cam');
    assert.deepEqual([status, text.endsWith(' · held back by the redline')], ['open', true], JSON.stringify(levels));
  }
});

test('a new game lists the next two locked parts of each group, one step away', () => {
  const { run, engine } = shop();
  const locked = shopOffers(run, engine).filter(o => o.listed && o.status === 'locked').map(o => o.part.id);
  assert.deepEqual([...locked], ['comp', 'pin', 'inj', 'throttle', 'turbo', 'hdr', 'overlap', 'mounts', 'fan', 'oil']);
});

test('excluded parts, and those that need them, have no row', () => {
  const { offer } = shop({ cyl: 2, inj: 4, sc: 1 });
  assert.deepEqual(['turbo', 'wg', 'bov'].map(id => offer(id).listed), [false, false, false]);
  assert.equal(offer('ic').listed, true);
});

test('a fitted part keeps its row when an explosion takes what it needed', () => {
  const { offer } = shop({ rad: 1, fan: 3, inj: 2 });
  assert.deepEqual([offer('fan').status, offer('fan').listed, offer('inj').listed], ['locked', true, true]);
});
