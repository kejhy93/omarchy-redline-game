'use strict';

// The engine's visible motion on its own, without a canvas. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['engine.js', 'upgrades.js', 'faults.js', 'motion.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createMotion, freshLevels, FIRING_ORDERS, INLINE_MAX, sparkAdvance } = vm.runInNewContext(`const ACTIONS = {};\n${source}\n;({ createMotion, freshLevels, FIRING_ORDERS, INLINE_MAX, sparkAdvance })`);

const FRAME = 1 / 60, DASH_PERIOD = 0.52;                         // the coolant dashes and gaps in engine-drawing.js
const build = levels => ({ ...freshLevels(), ...levels });
const turning = { turning: true, fanSpeed: 0, boiling: 0, misfire: 0 };
function started(parts, random = () => 0.5) {
  const motion = createMotion(random);
  motion.start(parts);
  return motion;
}
// draws some seconds of frames with the engine and its conditions held as given; calls each(motion) after every frame
function play(motion, parts, seconds, { rpm = 0, boost = 0, ...now } = {}, each = () => {}) {
  for (let i = 0; i < Math.round(seconds / FRAME); i++) { motion.advance(FRAME, { rpm, boost }, { ...turning, ...now }, parts); each(motion); }
}
const readings = motion => JSON.parse(JSON.stringify(motion));

test('coolant runs forwards at any RPM and frame rate, never far enough in a frame to look backwards', () => {
  for (const rpm of [250, 800, 3000, 8000, 20000]) for (const pump of [0, 30]) for (const dt of [1 / 144, 1 / 60, 0.1]) {
    const parts = build({ pump }), motion = started(parts);
    motion.advance(dt, { rpm, boost: 0 }, turning, parts);
    assert.ok(motion.flow > 0 && motion.flow < DASH_PERIOD / 4, `${motion.flow} in one frame at ${rpm} rpm`);
  }
  const still = started(build({}));
  play(still, build({}), 1, { turning: false });
  assert.equal(still.flow, 0);
});

test('the belts follow the crank at low RPM, and are held back to a step a frame at high RPM', () => {
  const step = rpm => {
    const motion = started(build({}));
    motion.advance(FRAME, { rpm, boost: 0 }, turning, build({}));
    return { belt: motion.beltTurn, crank: motion.crankDeg * Math.PI / 180 };
  };
  const slow = step(800), fast = step(6000), faster = step(12000);
  assert.ok(Math.abs(slow.belt - slow.crank) < 1e-9);
  assert.ok(fast.belt < fast.crank);
  assert.equal(faster.belt, fast.belt);
});

test('a new cylinder grows in while the others stay in place', () => {
  const motion = started(build({ cyl: 2 })), three = build({ cyl: 3 });
  assert.deepEqual([...motion.appear], [1, 1, ...Array(14).fill(0)]);
  play(motion, build({ cyl: 2 }), 1);
  assert.equal(motion.appear[2], 0);
  play(motion, three, 1 / 3);
  assert.deepEqual([motion.appear[0], motion.appear[1], motion.appear[3]], [1, 1, 0]);
  assert.ok(Math.abs(motion.appear[2] - 0.5) < 1e-9, `half in after a third of a second: ${motion.appear[2]}`);
  play(motion, three, 1);
  assert.equal(motion.appear[2], 1);
});

test('every cylinder puffs once per exhaust stroke, each at its own moment', () => {
  const parts = build({ cyl: 4 }), motion = started(parts), seen = new Set(), strokes = [0, 0, 0, 0];
  play(motion, parts, 1);                                         // standing still: nothing comes out
  assert.equal(motion.puffs.length, 0);
  play(motion, parts, 20, { rpm: 1000 }, m => {
    const fresh = m.puffs.filter(p => !seen.has(p));
    if (!fresh.length) return;
    assert.equal(fresh.length, 1);                                // four cylinders never puff together: they are 180 degrees apart
    seen.add(fresh[0]);
    const since = (m.crankDeg - 200 + 720) % 720;                 // the first cylinder's puff comes 200 degrees into the cycle
    assert.ok(since % 180 < 7, `puffed ${since % 180} degrees late`);   // one frame turns 6.6 degrees
    strokes[Math.floor(since / 180)]++;
  });
  const cycles = motion.crankDeg / 720;
  assert.ok(cycles > 10 && strokes.every(n => Math.abs(n - cycles) <= 1), `${strokes} puffs in ${cycles} cycles`);
});

test('puffs fade away, and there are never more than 70', () => {
  const parts = build({ cyl: 8 }), motion = started(parts, () => 0.99);     // the longest-lived puffs
  let most = 0;
  play(motion, parts, 10, { rpm: 30000 }, m => { most = Math.max(most, m.puffs.length); });
  assert.equal(most, 70);
  play(motion, parts, 3);
  assert.equal(motion.puffs.length, 0);
});

test('a catching engine puffs out a burst, scattered by the seeded random', () => {
  const motion = started(build({}), () => assert.fail('drew from the wrong random'));
  let draws = 0;
  motion.caught(() => draws++ / 18);
  assert.deepEqual([motion.puffs.length, draws], [6, 18]);        // a seeded game counts on the number of draws
  for (const value of ['vx', 'vy', 'max']) assert.equal(new Set(motion.puffs.map(p => p[value])).size, 6, `every puff has its own ${value}`);
});

test('it steams only when boiling, and more when it boils harder', () => {
  let i = 0;
  const steady = () => (i++ * 0.618034) % 1, parts = build({});   // evenly spread, so the counts are repeatable
  const made = boiling => {
    const motion = started(parts, steady), seen = new Set();
    play(motion, parts, 20, { boiling }, m => m.steam.forEach(p => seen.add(p)));
    return seen.size;
  };
  const none = made(0), simmering = made(0.1), boiling = made(1);
  assert.equal(none, 0);
  assert.ok(simmering > 0 && boiling > simmering, `${simmering}, then ${boiling}`);
});

test('the fan turns at its own speed, and the turbo follows boost', () => {
  const parts = build({ fan: 1, turbo: 1 }), turned = (...args) => { const m = started(parts); play(m, parts, 1, ...args); return m; };
  assert.equal(turned({ rpm: 5000 }).fanAngle, 0);
  assert.ok(Math.abs(turned({ fanSpeed: 6 }).fanAngle - 6) < 1e-9);
  assert.equal(turned({}).turboAngle, 0);
  assert.ok(turned({ rpm: 5000, boost: 1 }).turboAngle > 2 * turned({ rpm: 5000 }).turboAngle);
});

test('a new engine starts over: no puffs or steam from the last one', () => {
  const old = build({ cyl: 4, turbo: 1, fan: 1 }), fresh = build({}), motion = started(old, () => 0.01);
  play(motion, old, 5, { rpm: 6000, boost: 1, fanSpeed: 9, boiling: 1 });
  assert.ok(motion.puffs.length && motion.steam.length);
  motion.start(fresh);
  assert.deepEqual(readings(motion), readings(started(fresh)));
  assert.deepEqual([motion.puffs.length, motion.steam.length], [0, 0]);
  // nor does the old crank angle leave a puff behind
  play(motion, fresh, FRAME);
  assert.equal(motion.puffs.length, 0);
});

// every answer `misses` gave during each cycle, by cylinder, as a Map from the cycle to a Set of answers; `share(frame)` is how
// many firings miss just then
function firings(levels, seconds, share) {
  const parts = build(levels), motion = started(parts), order = FIRING_ORDERS[parts.cyl - 1], seen = order.map(() => new Map());
  for (let frame = 0; frame < seconds / FRAME; frame++) {
    motion.advance(FRAME, { rpm: 3000, boost: 0 }, { ...turning, misfire: share(frame) }, parts);
    order.forEach((cylinder, slot) => {
      const since = motion.crankDeg - slot * 720 / parts.cyl + sparkAdvance(parts), cycle = Math.floor(since / 720);
      const answers = seen[cylinder].get(cycle) ?? new Set();
      seen[cylinder].set(cycle, answers.add(motion.misses[cylinder]));
    });
  }
  return seen;
}

test('as many firings miss as the share says, in every cylinder, and never two in a row in one', () => {
  for (const cyl of [1, 3, 5, 8, 9, 12, 16]) for (const spark of [0, 5]) for (const share of [0, 0.02, 0.1, 0.25]) {
    const about = `${cyl} cylinders, spark ${spark}, ${share}`;
    for (const cycles of firings({ cyl, spark }, 400, () => share)) {
      const missed = [...cycles.values()].map(answers => answers.has(true)), count = missed.filter(Boolean).length;
      assert.ok(cycles.size > 400, `${cycles.size} cycles`);
      assert.ok(Math.abs(count - share * cycles.size) <= 3, `${count} of ${cycles.size}: ${about}`);
      assert.ok(!missed.some((miss, i) => miss && missed[i + 1]), about);
    }
  }
});

test('a firing is settled at its spark, however the misfires change while it burns', () => {
  for (const spark of [0, 5]) for (const cycles of firings({ cyl: 4, spark }, 60, frame => frame % 7 / 7)) {
    for (const [cycle, answers] of cycles) assert.equal(answers.size, 1, `cycle ${cycle}, spark ${spark}`);
  }
});

test('an explosion throws pieces out of every cylinder, then keeps smoking until the next start', () => {
  const parts = build({ cyl: 3 }), motion = started(parts, Math.random), dead = { turning: false, exploded: true };
  assert.equal(motion.sinceBlast, null);
  motion.explode(parts);
  assert.deepEqual([...new Set(motion.debris.map(p => p.cylinder))], [0, 1, 2]);
  play(motion, parts, 4, dead);
  assert.equal(motion.debris.length, 0);
  assert.ok(motion.smoke.length > 0 && Math.abs(motion.sinceBlast - 4) < 0.01);
  motion.start(parts);
  assert.deepEqual([motion.smoke.length, motion.sinceBlast], [0, null]);
  play(motion, parts, 4, dead);                                   // a save of a blown engine: smoke, but no blast
  assert.ok(motion.smoke.length > 0 && motion.sinceBlast === null);
});

test('every cylinder count has a firing order with each cylinder in it once, and as many puff in a cycle', () => {
  assert.equal(FIRING_ORDERS.length, 16);
  FIRING_ORDERS.forEach((order, i) => assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: i + 1 }, (_, k) => k), `${i + 1} cylinders`));
});

test('the two banks of a V take turns firing, but for one repeat when they are unequal', () => {
  for (const order of FIRING_ORDERS.slice(INLINE_MAX)) {
    const repeats = order.filter((cylinder, i) => cylinder % 2 === order[(i + 1) % order.length] % 2);   // the cycle wraps round
    assert.equal(repeats.length, order.length % 2, `${order.length} cylinders`);
  }
});
