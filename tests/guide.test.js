'use strict';

// The guide line, without a page. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['format.js', 'engine.js', 'upgrades.js', 'faults.js', 'perks.js', 'crew.js', 'run.js', 'income.js', 'guide.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createRun, memoryStore, createGuide, guideOn, guidePress } = vm.runInNewContext(`${source}\n;({ createRun, memoryStore, createGuide, guideOn, guidePress })`);

function runWith(state = {}, more = {}) {
  const store = memoryStore();
  for (const [key, value] of Object.entries({ state, ...more })) store.set(key, value);
  return createRun(store);
}
const cool = { temp: 60, revving: false };
const line = (levels, engine = cool, state = {}, more = {}) => createGuide().lines(runWith({ L: levels, ...state }, more), engine).goal;

test('each step is shown until it is done, in order', () => {
  assert.match(line({}), /wider bore \(2\)/);
  assert.match(line({ bore: 1 }), /Save \$150 for a second cylinder \(1\)/);
  assert.match(line({ bore: 1, cyl: 2 }), /sport camshaft \(8\)/);
  assert.match(line({ bore: 1, cyl: 2, cam: 1 }), /throttle pedal \(6\)/);
  assert.match(line({ bore: 1, cyl: 2, cam: 1, throttle: 1 }), /Hold REV for ×2 .* gearbox \(K\)/);
  assert.match(line({ bore: 1, cyl: 2, cam: 1, throttle: 1, gbox: 1 }), /rebuild opens at \$1\.00M/);
});

test('a step already passed in the middle of a run is not asked for again', () => {
  assert.match(line({ cyl: 3, cam: 2 }), /throttle pedal/);       // no bore, but past it
  assert.match(line({ cyl: 2, throttle: 1 }), /gearbox/);         // no camshaft left, but the pedal is in
});

test('a hot engine adds a warning under the goal, until it has cooled a way down', () => {
  const guide = createGuide(), run = runWith(), at = (temp, revving = false) => {
    const { goal, warning } = guide.lines(run, { temp, revving });
    assert.match(goal, /wider bore/);                             // the goal stays
    return warning;
  };
  assert.equal(at(99), '');
  assert.match(at(100), /nears the red: add cooling, such as a radiator core \(Z\)/);
  assert.match(at(96), /nears the red/);
  assert.match(at(96, true), /Nearly too hot: stop revving/);
  assert.match(at(105), /nears the red/);
  assert.match(at(106), /Too hot and wearing: add cooling/);
  assert.match(at(116, true), /Too hot and wearing: stop revving/);
  assert.equal(at(94), '');
  assert.equal(at(99), '');
});

test('a blown engine is to be repaired before anything else, with no warning', () => {
  const says = createGuide().lines(runWith({ wear: 1 }), { temp: 130, revving: false });
  assert.match(says.goal, /press ; to repair/);
  assert.equal(says.warning, '');
});

test('the second cylinder is saved for, then bought', () => {
  assert.match(line({ bore: 1 }, cool, { money: 149 }), /^Save \$150/);
  assert.match(line({ bore: 1 }, cool, { money: 150 }), /^Bolt on a second cylinder \(1\) now/);
});

test('before the first rebuild, the open rebuild says that waiting pays, and suggests it from +10', () => {
  assert.match(line({}, cool, { earned: 1e6 }), /open \(\+2\)\. Waiting pays: build on to about \+10/);
  assert.match(line({}, cool, { earned: 1e8 - 1 }), /Waiting pays/);
  assert.match(line({}, cool, { earned: 1e8 }), /Time to rebuild: \+10/);
  assert.doesNotMatch(line({}, cool, { earned: 1e6 }, { knowhow: 3 }), /Waiting/);
});

test('the guide lasts until the first rebuild, and the switch turns it off or on at any time', () => {
  assert.equal(guideOn(null, false), true);
  assert.equal(guideOn(null, true), false);
  assert.equal(guidePress(null, false), false);
  assert.equal(guideOn(false, false), false);
  assert.equal(guidePress(false, false), null);        // back on before a rebuild: still ends with it
  assert.equal(guidePress(null, true), true);
  assert.equal(guideOn(true, true), true);
  assert.equal(guidePress(true, true), false);
});
