'use strict';

// Buying several levels in one press: what a batch holds and costs, and what its row says. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['format.js', 'engine.js', 'upgrades.js', 'faults.js', 'perks.js', 'crew.js', 'run.js', 'offers.js', 'income.js', 'idle.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createRun, memoryStore, createEngine, shopOffers, levelsUp, settleIdle, hotLine, costOf, freshLevels, UPGRADES, BUY_STEPS, nextStep, stepName, levelsAsked, fmt } = vm.runInNewContext(
  `const ACTIONS = {};\n${source}\n;({ createRun, memoryStore, createEngine, shopOffers, levelsUp, settleIdle, hotLine, costOf, freshLevels, UPGRADES, BUY_STEPS, nextStep, stepName, levelsAsked, fmt })`);

const part = id => UPGRADES.find(u => u.id === id);
const COOLED = { rad: 40, fan: 30, pump: 30, oil: 30 };
function shop(levels = {}, money = 0, { rebuilt = true, faults = [] } = {}) {
  const store = memoryStore();
  store.set('state', { L: levels, money, faults });
  store.set('rebuilt', rebuilt);
  const run = createRun(store), engine = createEngine(() => 0.5);
  engine.start(run.parts, { milestones: true });
  return { run, engine, offers: step => shopOffers(run, engine, step), offer: (id, step) => shopOffers(run, engine, step).find(o => o.part.id === id) };
}
// what `n` levels cost, added up one price at a time
function oneByOne(id, parts, n) {
  let cost = 0, fitted = { ...parts };
  for (let i = 0; i < n; i++) { cost += costOf(part(id), fitted); fitted[id]++; }
  return cost;
}

test('the steps are ×1, ×10, ×100 and Max, round and round', () => {
  assert.deepEqual(Array.from(BUY_STEPS, stepName), ['×1', '×10', '×100', 'MAX']);
  assert.deepEqual(Array.from(BUY_STEPS, nextStep), [10, 100, Infinity, 1]);
});

test('a batch costs what its levels cost one at a time, and leaves the same parts', () => {
  for (const [id, levels] of [['bore', { cyl: 3 }], ['cyl', {}], ['gbox', { throttle: 1 }], ['rad', {}]]) {
    const { run } = shop(levels, 1e12), single = shop(levels, 1e12).run;
    assert.equal(run.buy(part(id), 10).refused, undefined);
    for (let i = 0; i < 10; i++) single.buy(part(id));
    assert.equal(run.parts[id], single.parts[id], id);
    assert.ok(Math.abs(run.money - single.money) <= 1e-3, `${id}: ${run.money} against ${single.money}`);
  }
});

test('short of money, a batch buys what it can, and with none says what one level is short', () => {
  const { run } = shop({}, 10 + 10 * 1.18 + 1);
  run.buy(part('bore'), 10);
  assert.equal(run.parts.bore, 2);
  assert.ok(Math.abs(run.money - 1) < 1e-9);
  const { refused, short } = run.buy(part('bore'), Infinity);
  assert.deepEqual([refused, run.parts.bore], ['money', 2]);
  assert.ok(Math.abs(short - (costOf(part('bore'), run.parts) - 1)) < 1e-9);
});

test('a batch stops at the maximum, and Max takes no more than the money pays for', () => {
  const { run } = shop({}, 1e12);
  run.buy(part('spark'), 100);
  assert.equal(run.parts.spark, 5);
  const rich = shop({}, 1e6).run;
  rich.buy(part('rad'), Infinity);
  assert.ok(rich.money >= 0 && rich.money < costOf(part('rad'), rich.parts), `${rich.money}`);
});

test('a part that is not open cannot be bought in bulk either', () => {
  for (const [levels, id] of [[{}, 'inj'], [{}, 'gbox'], [{ crank: 1 }, 'fly'], [{}, 'springs']]) {
    const { run, offer } = shop(levels, 1e12);
    assert.ok(run.buy(part(id), Infinity).refused, id);
    assert.deepEqual([run.money, offer(id, Infinity).affordable, offer(id, Infinity).figure], [1e12, false, null], id);
  }
});

test('the row shows the count and price a press buys now, and that is what is bought', () => {
  for (const levels of [{}, { cyl: 4, bore: 8, cam: 3, inj: 4, turbo: 2, spark: 3, rad: 6, throttle: 1 }]) {
    for (const money of [0, 25, 4000, 3e7]) for (const step of BUY_STEPS) {
      for (const { id } of UPGRADES) {
        const { run, offer } = shop(levels, money), before = offer(id, step);
        if (before.status !== 'open') continue;
        const level = run.parts[id];
        run.earn(before.affordable ? money * 5 + 100 : 0);      // earned after the row was drawn
        const had = run.money;
        run.buy(part(id), levelsAsked(run, step, false, before.levels));
        const bought = run.parts[id] - level, what = `${id} ×${step} at $${money}`;
        assert.equal(bought, before.affordable ? before.levels : 0, what);
        assert.ok(bought <= step, what);
        if (before.affordable) {
          const paid = had - run.money, single = oneByOne(id, shop(levels).run.parts, bought);
          assert.ok(Math.abs(paid - single) <= 1e-9 * single + 1e-6, `${what}: paid ${paid}, not ${single}`);
          assert.equal(before.price, '$' + fmt(paid), what);
        }
      }
    }
  }
});

test('a row in bulk says how many levels and their price, and with nothing to pay with, one level', () => {
  const { offer } = shop({}, 10 + 10 * 1.18);
  const says = (o) => [o.count, o.price, o.levels];
  assert.deepEqual(says(offer('bore', 1)), ['', '$10.00', 1]);
  assert.deepEqual(says(offer('bore', 10)), ['×2', '$21.80', 2]);
  assert.deepEqual(says(shop().offer('bore', Infinity)), ['×1', '$10.00', 1]);
  assert.equal(shop().offer('bore', 100).affordable, false);
  assert.equal(shop({ cam: 1 }, 1e12).offer('throttle', 10).count, '');      // a one-off has nothing to count
  assert.equal(shop({}, 1e12).offer('spark', 100).count, '×5');
});

test('rows follow the money at the same parts: count, price, text and figure', () => {
  const { run, offer } = shop({ bore: 2, ...COOLED }, 30);
  const seen = () => { const o = offer('bore', Infinity); return [o.levels, o.price, o.text, o.figure.text]; };
  const first = seen();
  run.earn(1000);
  const then = seen();
  assert.ok(then[0] > first[0]);
  for (let i = 0; i < 4; i++) assert.notEqual(then[i], first[i], `${i}`);
  assert.deepEqual(then, (({ levels, price, text, figure }) => [levels, price, text, figure.text])(shop({ bore: 2, ...COOLED }, 1030).offer('bore', Infinity)));
});

test('the text and the figure are about the whole batch', () => {
  const rich = shop({ bore: 1, throttle: 1, ...COOLED }, 1e300);
  assert.match(rich.offer('bore', 10).text, /^\+250% torque per piston/);
  assert.match(rich.offer('gbox', 10).text, /^\+10 gears: \+6% \$ per gear/);
  assert.match(rich.offer('cyl', 10).text, /^10 more pistons: -48% redline/);    // 7 more at 6% each, then 3 at 2%
  assert.match(rich.offer('bore', 1).text, /^\+25% torque per piston/);
  const gain = n => Number(rich.offer('bore', n).figure.text.match(/^\+\$([\d.]+)/)[1]);
  assert.ok(gain(10) > 5 * gain(1));
});

test('cooling says what the batch would take off', () => {
  const { run, engine, offer } = shop({ cyl: 2, throttle: 1, turbo: 2, bore: 5, crank: 4, rad: 15 }, 1e5);
  for (let i = 0; i < 60 * 120; i++) engine.step(1 / 120, run.parts, { rev: true });
  const { levels, text } = offer('rad', 10);
  assert.equal(levels, 10);
  assert.ok(text.endsWith(` · next 10: -${engine.coolingGain(run.parts, 'rad', 10).toFixed(1).replace(/^(\d\d+)\.\d$/, '$1')} °C`), text);
  assert.ok(engine.coolingGain(run.parts, 'rad', 10) > 2 * engine.coolingGain(run.parts, 'rad'));
});

test('a batch that would cross the hot line shows the temperature it would settle at, in red', () => {
  const { run, offer } = shop({}, 520), { levels, figure } = offer('bore', Infinity);
  const after = settleIdle(levelsUp(part('bore'), run.parts, levels).parts, 1, true);
  assert.ok(after.overheats);
  assert.equal(figure.tone, 'cross');
  assert.match(figure.text, new RegExp(`^overheats ${Math.ceil(after.temp)}°, \\+\\$[\\d.]+/s$`));
  assert.notEqual(offer('bore', 1).figure.tone, 'cross');
});

test('over the hot line already, a figure says overheats as before; a batch that cools it under shows a payback', () => {
  const levels = { bore: 14 }, { run, offer } = shop(levels, 1e7);
  assert.ok(settleIdle(run.parts, 1, true).overheats);
  assert.equal(offer('bore', 10).figure.tone, 'hot');
  const cooled = offer('rad', 100);
  assert.ok(!settleIdle(levelsUp(part('rad'), run.parts, cooled.levels).parts, 1, true).overheats);
  assert.match(cooled.figure.text, /^\+\$.+\/s · /);
  assert.equal(cooled.figure.tone, 'gain');
});

test('every batch of every part is marked exactly when it crosses the line', () => {
  const builds = [{}, { bore: 9 }, { cyl: 4, bore: 30, turbo: 5, rad: 12, fan: 5 }, { cyl: 8, bore: 20, cam: 25, crank: 5, throttle: 1, rad: 14 }, { cyl: 3, sc: 4, inj: 8, rad: 6, spark: 3 }];
  let marked = 0;
  for (const levels of builds) for (const step of BUY_STEPS) {
    const { run, offers } = shop(levels, 1e6), under = !settleIdle(run.parts, 1, true).overheats;
    for (const o of offers(step)) {
      if (o.status !== 'open') continue;
      const crosses = under && settleIdle(levelsUp(o.part, run.parts, o.levels).parts, 1, true).overheats;
      assert.equal(o.figure?.tone === 'cross', crosses, `${o.part.id} ×${step} ${JSON.stringify(levels)}`);
      if (crosses) marked++;
    }
  }
  assert.ok(marked > 5, `${marked}`);
});

test('before the first rebuild there is one level a press, whatever step or Shift', () => {
  const { run, offer } = shop({}, 1e6, { rebuilt: false });
  assert.equal(offer('bore', Infinity).levels, 1);
  assert.deepEqual([offer('bore', Infinity).price, offer('bore', Infinity).count], ['$10.00', '']);
  assert.equal(levelsAsked(run, 100, true, 7), 1);
});

test('after it, a press buys what the row says, and Shift buys Max once', () => {
  const { run } = shop();
  assert.equal(levelsAsked(run, 1, false, 1), 1);
  assert.equal(levelsAsked(run, 10, false, 7), 7);
  assert.equal(levelsAsked(run, 1, true, 1), Infinity);
  assert.equal(levelsAsked(run, Infinity, true, 7), 7);        // Shift on Max: still what the row says
  assert.equal(levelsAsked(run, 10, false, undefined), 1);
});

test('bulk buying is locked again after "Scrap everything", whatever know-how was spent before', () => {
  const { run, engine } = shop({}, 1e6);
  run.wipe(); run.earn(1e6);
  assert.equal(run.rebuilt, false);
  assert.equal(shopOffers(run, engine, 100).find(o => o.part.id === 'bore').levels, 1);
});
