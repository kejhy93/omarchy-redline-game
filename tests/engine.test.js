'use strict';

// The engine on its own, without a browser. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

// the game's files are plain scripts sharing one scope, so load the two needed into one and take out the names under test
const source = ['engine.js', 'upgrades.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createEngine, freshLevels, stats, hotLine } = vm.runInNewContext(`const ACTIONS = {};\n${source}\n;({ createEngine, freshLevels, stats, hotLine })`);

const STEP = 1 / 120;
const COOLED = { rad: 40, fan: 30, pump: 30, oil: 30 };
const build = levels => ({ ...freshLevels(), ...levels });
function started(parts, { random = () => 0.5, ...options } = {}) {
  const engine = createEngine(random);
  engine.start(parts, options);
  return engine;
}
// runs for some seconds; returns every event, and calls each(engine) after every step
function run(engine, parts, seconds, input = {}, each = () => {}) {
  const events = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) { events.push(...engine.step(STEP, parts, input)); each(engine); }
  return events;
}
const count = (events, name) => events.filter(e => e === name).length;

test('a cold engine cranks, catches once, then settles at idle', () => {
  const parts = build({}), engine = started(parts);
  assert.equal(engine.cranking, true);
  const events = run(engine, parts, 20);
  assert.equal(engine.cranking, false);
  assert.equal(count(events, 'caught'), 1);
  assert.ok(Math.abs(engine.rpm - stats(parts).idle) < 20, `idles at ${engine.rpm}`);
});

test('cranking waits while held, but never past three seconds', () => {
  const parts = build({}), engine = started(parts);
  run(engine, parts, 2.5, { holdCrank: true });
  assert.equal(engine.cranking, true);
  run(engine, parts, 1.5, { holdCrank: true });
  assert.equal(engine.cranking, false);
});

test('asking for revs does nothing without a throttle pedal', () => {
  const parts = build({ crank: 5 }), engine = started(parts);
  run(engine, parts, 20, { rev: true });
  assert.equal(engine.throttle, 0);
  assert.ok(Math.abs(engine.rpm - stats(parts).idle) < 20, `idles at ${engine.rpm}`);
});

test('a held rev bounces off the limiter at the redline', () => {
  const parts = build({ throttle: 1, crank: 4, ...COOLED }), engine = started(parts), { redline } = stats(parts);
  let cuts = 0, was = false, top = 0;
  run(engine, parts, 30, { rev: true }, e => { if (e.fuelCut && !was) cuts++; was = e.fuelCut; top = Math.max(top, e.rpm); });
  assert.ok(cuts > 1, `${cuts} fuel cuts`);
  assert.ok(top >= redline && top <= redline + 5, `peaked at ${top}`);
});

test('the gearbox climbs to top gear under a rev and returns to neutral at idle', () => {
  const parts = build({ throttle: 1, crank: 8, gbox: 2, itb: 1, ...COOLED }), engine = started(parts);
  const up = run(engine, parts, 40, { rev: true });
  assert.equal(engine.gear, 4);
  assert.equal(count(up, 'shift'), 4);          // into 1st, then three upshifts
  assert.equal(count(up, 'upshift'), 3);
  const down = run(engine, parts, 40);
  assert.equal(engine.gear, 0);
  assert.equal(count(down, 'shift'), 3);        // 4 → 1; slipping into neutral is silent
  assert.equal(count(down, 'upshift'), 0);
});

test('lifting off a boosted turbo flutters, or vents once with a blow-off valve', () => {
  for (const [bov, heard, silent] of [[0, 'flutter', 'blowoff'], [1, 'blowoff', 'flutter']]) {
    const parts = build({ cyl: 2, turbo: 3, throttle: 1, crank: 6, bov, ...COOLED }), engine = started(parts);
    run(engine, parts, 20, { rev: true });
    const events = run(engine, parts, 5);
    assert.equal(count(events, heard), 1);
    assert.equal(count(events, silent), 0);
  }
});

test('past the hot line the ECU cuts RPM, and coolant never passes 150 °C', () => {
  const parts = build({ throttle: 1, bore: 30, crank: 10 }), engine = started(parts);
  let top = 0;
  run(engine, parts, 60, { rev: true }, e => { top = Math.max(top, e.temp); });
  assert.ok(top > hotLine(parts) && top <= 150, `peaked at ${top} °C`);
  assert.ok(engine.derate < 1);
  // the same build revs to its redline when cooled; hot, it is held to the ECU's share of that
  const cool = { ...parts, ...COOLED }, uncut = started(cool), { redline } = stats(parts);
  run(uncut, cool, 60, { rev: true });
  assert.equal(uncut.derate, 1);
  assert.ok(uncut.rpm > redline * 0.95, `uncut: ${uncut.rpm}`);
  assert.ok(engine.rpm < redline * 0.5, `cut: ${engine.rpm}`);
});

test('feel never moves power: idle hunting changes RPM but not what the engine earns on', () => {
  const parts = build({ throttle: 1, crank: 4, cam: 5, fly: 0, ...COOLED });
  const trace = random => {
    const engine = started(parts, { random }), rpm = [], power = [];
    const note = e => { rpm.push(e.rpm); power.push(e.power); };
    run(engine, parts, 10, {}, note); run(engine, parts, 15, { rev: true }, note); run(engine, parts, 10, {}, note);
    return { rpm, power };
  };
  const low = trace(() => 0.1), high = trace(() => 0.9);
  assert.notDeepEqual(low.rpm, high.rpm);
  assert.deepEqual(low.power, high.power);
});

test('the cooling estimate helps, comes true once fitted, and leaves the parts alone', () => {
  const parts = build({ bore: 6 }), before = { ...parts }, engine = started(parts);
  run(engine, parts, 60);
  const gain = engine.coolingGain(parts, 'rad'), was = engine.temp;
  assert.deepEqual({ ...parts }, before);
  const better = { ...parts, rad: 1 };
  run(engine, better, 60);
  assert.ok(gain > 0 && Math.abs(was - engine.temp - gain) < 0.5, `promised ${gain}, got ${was - engine.temp}`);
});

test('starting again forgets the last run completely', () => {
  const parts = build({ throttle: 1, cyl: 2, turbo: 3, gbox: 2, crank: 6 });
  const used = started(parts), fresh = started(parts);
  run(used, parts, 17.3, { rev: true });
  used.start(parts); fresh.start(parts);
  for (const engine of [used, fresh]) run(engine, parts, 5, { rev: true });
  assert.deepEqual({ ...used, start: 0, step: 0, coolingGain: 0 }, { ...fresh, start: 0, step: 0, coolingGain: 0 });
});
