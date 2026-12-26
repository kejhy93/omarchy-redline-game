'use strict';

// The engine on its own, without a browser. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

// the game's files are plain scripts sharing one scope, so load the two needed into one and take out the names under test
const source = ['engine.js', 'upgrades.js', 'faults.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createEngine, freshLevels, stats, hotLine, wearRate } = vm.runInNewContext(`${source}\n;({ createEngine, freshLevels, stats, hotLine, wearRate })`);

const STEP = 1 / 120;
const COOLED = { rad: 40, fan: 30, pump: 30, oil: 30 };
const build = levels => ({ ...freshLevels(), ...levels });
function started(parts, { random = () => 0.5, ...options } = {}) {
  const engine = createEngine(random);
  engine.start(parts, { milestones: true, ...options });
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

test('every gearbox level adds a gear that a held rev reaches, with finite RPM all the way', () => {
  for (const gbox of [5, 8, 12]) {
    const parts = build({ throttle: 1, crank: 20, gbox, itb: 1, rad: 80, fan: 60, pump: 60, oil: 60 }), engine = started(parts);
    run(engine, parts, 300, { rev: true }, e => assert.ok(Number.isFinite(e.rpm) && e.rpm >= 0, `${e.rpm} rpm in gear ${e.gear}`));
    assert.deepEqual([engine.gear, engine.payingGear], [gbox + 2, gbox + 2]);
    run(engine, parts, 200);
    assert.equal(engine.gear, 0);
  }
});

test('each cylinder past eight gives more power on a held rev', () => {
  const power = cyl => {
    const parts = build({ cyl, throttle: 1, crank: 20, bore: 20, rad: 80, fan: 60, pump: 60, oil: 60 }), engine = started(parts);
    run(engine, parts, 60, { rev: true });
    let sum = 0;
    run(engine, parts, 20, { rev: true }, e => { sum += e.power; });
    return sum;
  };
  for (let cyl = 8, last = power(8); cyl < 16; cyl++) { const next = power(cyl + 1); assert.ok(next > last * 1.01, `cylinder ${cyl + 1}: ${next / last}`); last = next; }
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

test('conditions: a cold engine warms up, then boils and overheats around the hot line', () => {
  const at = (temp, levels = {}) => { const parts = build(levels); return started(parts, { temp }).conditions(parts); };
  assert.equal(at(20).cold, 1);
  assert.equal(at(60).cold, 0);
  assert.equal(at(102).boiling, 0);
  assert.ok(at(104).boiling > 0 && !at(104).overheating);          // it steams just before the ECU cuts
  assert.equal(at(106).overheating, true);
  assert.equal(at(106, { race: 1 }).overheating, false);           // race fuel moves the hot line to 108
  assert.equal(at(140).boiling, 1);
});

test('conditions: the fan needs fitting and a turning engine, and works harder when hot', () => {
  const after = (levels, temp, seconds) => { const parts = build(levels), engine = started(parts, { temp }); run(engine, parts, seconds); return engine.conditions(parts); };
  for (const still of [after({}, 100, 0.5), after({ fan: 2 }, 100, 0)]) {      // no fan; a fan on a stopped engine
    assert.equal(still.fanSpeed, 0);
    assert.equal(still.fanWork, 0);
  }
  const cold = after({ fan: 2 }, 20, 0.5), hot = after({ fan: 2 }, 100, 0.5);
  assert.equal(cold.fanSpeed, 3);
  assert.ok(hot.fanSpeed > cold.fanSpeed && hot.fanWork > 0);
  assert.deepEqual([1, 5, 9].map(fan => after({ fan }, 20, 0).fanBlades), [4, 8, 8]);
});

test('conditions: the wastegate opens at high boost, and only with a turbo', () => {
  const opening = levels => {
    const parts = build({ cyl: 2, throttle: 1, crank: 6, wg: 1, ...COOLED, ...levels }), engine = started(parts);
    assert.equal(engine.conditions(parts).wastegate, 0);
    run(engine, parts, 20, { rev: true });
    return engine.conditions(parts).wastegate;
  };
  assert.ok(opening({ turbo: 3 }) > 0);
  assert.equal(opening({ sc: 3 }), 0);
  assert.equal(opening({ turbo: 3, wg: 0 }), 0);
});

test('conditions: knock needs heat and timing, comes with load, and better fuel holds it back', () => {
  const knock = (levels, input = {}) => {
    const parts = build({ throttle: 1, ...levels }), engine = started(parts, { temp: 140 });
    assert.equal(engine.conditions(parts).knock, 0);                // never while cranking
    run(engine, parts, 1.5, input);
    return engine.conditions(parts).knock;
  };
  assert.equal(knock({}), 0);
  const idle = knock({ spark: 3 });
  assert.ok(idle > 0);
  assert.ok(knock({ spark: 3 }, { rev: true }) > idle);
  assert.ok(knock({ spark: 3, race: 1 }) < idle);
});

// Holds the rev until the coolant has settled; returns the engine, and how far the coolant still wandered in the last 10 s
function heldHot(parts) {
  const engine = started(parts, { temp: 90 });
  run(engine, parts, 360, { rev: true });
  let lo = Infinity, hi = -Infinity;
  run(engine, parts, 10, { rev: true }, e => { lo = Math.min(lo, e.temp); hi = Math.max(hi, e.temp); });
  return { engine, wander: hi - lo };
}
const HOT = { cyl: 4, bore: 20, inj: 14, crank: 9, throttle: 1, spark: 5, comp: 1, turbo: 3, rad: 12, fan: 13, oil: 11, pump: 9 };

test('knock costs torque once it is loud, and a light ping costs nothing', () => {
  const after = (levels, seconds = 6) => {
    const parts = build({ throttle: 1, itb: 1, ...levels }), engine = started(parts, { temp: 140 });
    run(engine, parts, seconds, { rev: true });
    return [engine.conditions(parts).knock, engine.losses.knock];
  };
  const [light, free] = after({ spark: 2 }), [loud, cost] = after({ spark: 5, comp: 3 });
  assert.ok(light > 0 && free === 0, `${light}, ${free}`);
  assert.ok(loud > light && cost > 0.1, `${loud}, ${cost}`);
});

test('the knock sensor quiets the knock and gives torque back, at the same temperature', () => {
  const bare = heldHot(build(HOT)), fitted = heldHot(build({ ...HOT, ksensor: 2 }));
  assert.ok(bare.engine.losses.knock > 0.05);
  assert.ok(Math.abs(fitted.engine.losses.knock / bare.engine.losses.knock - 0.4) < 1e-6);
  assert.ok(fitted.engine.conditions(build({ ...HOT, ksensor: 2 })).knock < bare.engine.conditions(build(HOT)).knock);
  // what knock takes from the crank still heats the coolant, so it is worth fitting even while the ECU is cutting
  assert.ok(Math.abs(fitted.engine.temp - bare.engine.temp) < 0.01);
  assert.ok(Math.abs(bare.engine.power / fitted.engine.power - (1 - bare.engine.losses.knock) / (1 - fitted.engine.losses.knock)) < 1e-6);
});

test('a knocking engine settles, and cooling it brings what coolingGain promises', () => {
  const parts = build(HOT), { engine, wander } = heldHot(parts);
  assert.ok(engine.losses.knock > 0.05);
  assert.ok(wander < 0.01, `wanders ${wander} °C`);
  const promised = engine.coolingGain(parts, 'rad'), cooler = heldHot({ ...parts, rad: parts.rad + 1 }).engine;
  assert.ok(Math.abs(engine.temp - cooler.temp - promised) < 0.02, `${promised} promised, ${engine.temp - cooler.temp} given`);
});

test('spark and compression still raise the power of an engine that knocks', () => {
  const POWERFUL = { ...HOT, comp: 0, spark: 4 }, BIG = { cyl: 3, bore: 20, inj: 14, crank: 10, throttle: 1, spark: 5, comp: 1, rad: 12.4, fan: 15, oil: 10, pump: 9 };
  for (const [levels, id] of [[POWERFUL, 'spark'], [{ ...HOT, spark: 4, rad: 15, fan: 17 }, 'spark'], [{ ...HOT, spark: 4, comp: 3 }, 'spark'], [BIG, 'comp']]) {
    const parts = build(levels), was = heldHot(parts).engine, is = heldHot({ ...parts, [id]: parts[id] + 1 }).engine;
    assert.ok(is.losses.knock > 0.001, `${id} ${JSON.stringify(levels)}: no knock`);
    assert.ok(is.power > was.power, `${id} ${JSON.stringify(levels)}: ${was.power} to ${is.power} kW`);
  }
});

test('every sensor level quiets the loudest knock', () => {
  const heard = [0, 1, 2, 3].map(ksensor => {
    const parts = build({ ...HOT, comp: 3, itb: 1, ksensor }), engine = started(parts, { temp: 149 });
    run(engine, parts, 6, { rev: true });
    return engine.conditions(parts).knock;
  });
  for (let i = 1; i < 4; i++) assert.ok(heard[i] < heard[i - 1] - 0.1, heard.join(', '));
});

test('starting again forgets the last run completely', () => {
  const parts = build({ throttle: 1, cyl: 2, turbo: 3, gbox: 2, crank: 6 });
  const used = started(parts), fresh = started(parts);
  run(used, parts, 17.3, { rev: true });
  used.start(parts, { milestones: true }); fresh.start(parts, { milestones: true });
  for (const engine of [used, fresh]) run(engine, parts, 5, { rev: true });
  const readings = engine => Object.fromEntries(Object.entries(engine).filter(([, value]) => typeof value !== 'function'));
  assert.deepEqual(readings(used), readings(fresh));
  assert.deepEqual({ ...used.conditions(parts) }, { ...fresh.conditions(parts) });
});

test('wear starts at the hot line, wherever the fuel puts it, and speeds up with the heat', () => {
  const stock = build({}), minutes = temp => 1 / wearRate(stock, temp) / 60;
  assert.equal(wearRate(stock, 105), 0);
  assert.equal(wearRate(stock, 60), 0);
  assert.ok(Math.abs(minutes(110) - 10) < 0.01 && Math.abs(minutes(130) - 0.4) < 0.01, `${minutes(110)} and ${minutes(130)} min`);
  assert.equal(wearRate(build({ race: 2 }), 111), 0);
});

test('a blown engine stands still, earns nothing and cools down, until it is started again', () => {
  const parts = build({ throttle: 1, crank: 4, bore: 10, spark: 5, comp: 3 }), engine = started(parts);
  run(engine, parts, 40, { rev: true });
  const hot = engine.temp;
  assert.ok(hot > 90);
  engine.blowUp();
  const events = run(engine, parts, 10, { rev: true }, e => assert.deepEqual([e.rpm, e.power, e.torque, e.gear, e.throttle, e.cranking], [0, 0, 0, 0, 0, false]));
  assert.deepEqual(events, []);
  assert.ok(engine.temp < hot && engine.temp > 20);
  const { turning, knock, valveFloat, misfire } = engine.conditions(parts);
  assert.deepEqual([turning, knock, valveFloat, misfire], [false, 0, 0, 0]);
  engine.start(parts, { temp: engine.temp, milestones: true });
  run(engine, parts, 10);
  assert.ok(!engine.cranking && engine.rpm > 200 && engine.power > 0);      // hot and uncooled, so the ECU holds it low
});

test('idle never goes above half the redline, even where that is under the stock 800 rpm', () => {
  for (const [levels, idle] of [[{}, 800], [{ cam: 1 }, 880], [{ cam: 20 }, 900], [{ cyl: 8 }, 520], [{ cyl: 16 }, 380], [{ cam: 20, crank: 10 }, 2400]]) {
    assert.equal(Math.round(stats(build(levels)).idle), idle, JSON.stringify(levels));
  }
});

test('a build that idles at about 60 °C holds the rev for 20 to 30 seconds before the hot line', () => {
  for (const levels of [{ bore: 5, cam: 4, rad: 6, fan: 1 }, { cyl: 2, bore: 10, inj: 6, crank: 3, cam: 8, spark: 3, rad: 14, fan: 18 }]) {
    const parts = build({ throttle: 1, ...levels }), engine = started(parts, { temp: 60 });
    run(engine, parts, 120);
    assert.ok(Math.abs(engine.temp - 60) < 3, `idles at ${engine.temp} °C`);
    let held = 0;
    while (engine.temp <= hotLine(parts) && held < 60) { engine.step(STEP, parts, { rev: true }); held += STEP; }
    assert.ok(held >= 20 && held <= 30, `${held} s`);
  }
});

test('the engine is revving while the pedal is down: not without a pedal, while cranking or once blown', () => {
  const parts = build({ throttle: 1 }), engine = started(parts);
  engine.step(STEP, parts, { rev: true });
  assert.equal(engine.revving, false);                       // still cranking
  run(engine, parts, 5, { rev: true });
  assert.equal(engine.revving, true);
  engine.step(STEP, parts);
  assert.equal(engine.revving, false);                       // at once, though the throttle is still closing
  engine.step(STEP, build({}), { rev: true });
  assert.equal(engine.revving, false);
  engine.step(STEP, parts, { rev: true });
  engine.blowUp();
  assert.equal(engine.revving, false);
});

test('revving a cold engine warms it faster than idling, not slower', () => {
  // a mid-game six, which idles in the seventies, and the same one cooled far better
  const six = { throttle: 1, cyl: 6, bore: 24, crank: 31, comp: 3, pin: 1, inj: 24, cai: 3, hdr: 3, muf: 1, pipes: 1, cat: 1, cam: 52, overlap: 4, spark: 5, rad: 24, fan: 18, oil: 16, pump: 14 };
  for (const levels of [six, { ...six, rad: 130 }]) {
    const parts = build(levels), idling = started(parts), revved = started(parts);
    for (let i = 1; i <= 60 / STEP; i++) {
      idling.step(STEP, parts);
      revved.step(STEP, parts, { rev: true });
      assert.ok(revved.temp >= idling.temp - 0.5, `${i * STEP} s: ${revved.temp} revved, ${idling.temp} idling`);
    }
  }
});
