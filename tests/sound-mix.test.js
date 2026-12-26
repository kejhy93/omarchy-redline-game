'use strict';

// What the engine sounds like, without playing it. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8');
const source = ['engine.js', 'upgrades.js', 'faults.js', 'sound-mix.js'].map(read).join('\n');
const { UPGRADES, createEngine, createSoundMix, freshLevels, stats } = vm.runInNewContext(`const ACTIONS = {};\n${source}\n;({ UPGRADES, createEngine, createSoundMix, freshLevels, stats })`);

const build = levels => ({ ...freshLevels(), ...levels });
// an engine as the mix reads it, held in one shape: idling and warm unless told otherwise
const IDLE = { rpm: 900, throttle: 0, boost: 0, gear: 0, cranking: false, fuelCut: false, catchMiss: 0 };
const CALM = { turning: true, cold: 0, boiling: 0, knock: 0, misfire: 0, valveFloat: 0, wastegate: 0, fanWork: 0, fanSpeed: 3, fanBlades: 4, wear: 0 };
const mixer = () => createSoundMix(() => 0.5);
const heard = (levels, engine = {}, now = {}, events = [], mix = mixer()) => mix({ ...IDLE, ...engine }, { ...CALM, ...now }, build(levels), events);
const voices = (...args) => heard(...args).voices;
const sounds = ({ moments }) => Array.from(moments, m => m.sound);

test('exhaust parts open the sound up: louder, brighter, less muffled', () => {
  const steps = [{}, { hdr: 1, muf: 1 }, { hdr: 1, muf: 1, pipes: 1 }].map(levels => voices(levels));
  for (let i = 1; i < steps.length; i++) {
    assert.ok(steps[i].pulseLevel > steps[i - 1].pulseLevel);
    assert.ok(steps[i].exhaustHz > steps[i - 1].exhaustHz);
    assert.ok(Math.abs(steps[i].bodyDb) < Math.abs(steps[i - 1].bodyDb));
  }
  assert.ok(voices({ cat: 1 }).crackle > voices({}).crackle);
  assert.deepEqual([1, 2, 3].map(hdr => voices({ hdr }).uneven), [1.5, 0.7, 0.25]);      // smoother with every header level
});

test('the gain that follows the revs rises all the way to the redline, whatever the engine', () => {
  for (const levels of [{}, { cyl: 4, crank: 12 }, { cyl: 8, crank: 15 }]) {
    const { idle, redline } = stats(build(levels));
    const levelsHeard = [0, 0.25, 0.5, 0.75, 1].map(f => voices(levels, { rpm: idle + (redline - idle) * f }).revLevel);
    for (let i = 1; i < levelsHeard.length; i++) assert.ok(levelsHeard[i] > levelsHeard[i - 1]);
  }
});

// the pulses the exhaust worklet really makes: how strongly they swing around their average (RMS)
function pulseStrength(v) {
  const worklet = read('engine-sound.js').match(/const ENGINE_WORKLET = `([^`]*)`/)[1];
  let Pulses;
  const seeded = Object.create(Math, { random: { value: () => 0.5 } });          // no noise, so every run is the same
  vm.runInNewContext(worklet, { Math: seeded, sampleRate: 48000, AudioWorkletProcessor: class {}, registerProcessor: (_, c) => { Pulses = c; } });
  const pulses = new Pulses(), block = () => new Float32Array(128), outputs = [[block(), block()], [block()]];
  const params = Object.fromEntries(Pulses.parameterDescriptors.map(({ name }) => [name, [v[name]]]));
  let sum = 0, squares = 0, n = 0;
  for (let i = 0; i < 500; i++) {
    pulses.process([], outputs, params);
    if (i >= 100) for (const x of outputs[0][0]) { sum += x; squares += x * x; n++; }
  }
  return Math.sqrt(squares / n - (sum / n) ** 2);
}

test('a big engine fires harder at the redline than at idle, not weaker', () => {
  const levels = { cyl: 8, crank: 15 }, { idle, redline } = stats(build(levels));
  const [low, high] = [idle, redline].map(rpm => { const v = voices(levels, { rpm, throttle: 1 }); return pulseStrength(v) * v.revLevel; });
  assert.ok(high > low * 1.1, `idle ${low}, redline ${high}`);
});

test('the supercharger whines by its type, and only when one is fitted', () => {
  const [roots, screw, centrifugal] = [1, 3, 6].map(sc => voices({ sc }, { rpm: 1700, boost: 0.8 }));
  assert.ok(roots.scHz < screw.scHz && screw.scHz < centrifugal.scHz);
  for (const v of [roots, screw, centrifugal]) assert.ok(v.scLevel > 0);
  assert.equal(voices({}, { rpm: 1700 }).scLevel, 0);
});

test('floating valves clatter, and seated ones do not', () => {
  assert.equal(voices({}, { rpm: 9000 }).clatter, 0);
  assert.ok(voices({}, { rpm: 9000 }, { valveFloat: 0.8 }).clatter > voices({}, { rpm: 9000 }, { valveFloat: 0.2 }).clatter);
});

test('the turbo is heard on boost, not on RPM', () => {
  assert.equal(voices({ turbo: 2 }, { rpm: 1700 }).turboLevel, 0);
  const some = voices({ turbo: 2 }, { boost: 0.5 }), full = voices({ turbo: 2 }, { boost: 1 });
  assert.ok(some.turboLevel > 0 && full.turboLevel > some.turboLevel && full.turboHz > some.turboHz);
});

test('straight-cut gears are louder than helical ones, and both are silent in neutral', () => {
  const inGear = levels => voices({ gbox: 2, ...levels }, { gear: 2, throttle: 1 }).meshLevel;
  assert.ok(inGear({ scg: 1 }) > inGear({}) && inGear({}) > 0);
  assert.equal(voices({ gbox: 2, scg: 1 }).meshLevel, 0);
});

test('a gear going in clunks hard with a dog box, softly without', () => {
  // into 1st or down a gear is a 'shift' alone; an upshift comes with one, and still clunks once
  for (const dog of [0, 1]) for (const events of [['shift'], ['shift', 'upshift']]) {
    const { moments } = heard({ gbox: 2, dog }, { gear: 1 }, {}, events);
    assert.deepEqual(Array.from(moments, m => [m.sound, m.hard]), [['clunk', dog === 1]]);
  }
});

test('the wastegate bursts once each time it opens, and hisses while open', () => {
  const mix = mixer(), at = (boost, wastegate) => heard({ turbo: 3, wg: 1 }, { boost }, { wastegate }, [], mix);
  assert.deepEqual(sounds(at(0.6, 0)), []);
  const open = at(0.9, 0.6);
  assert.deepEqual(sounds(open), ['wastegate']);
  assert.ok(open.voices.wgHissLevel > 0);
  assert.deepEqual(sounds(at(0.95, 0.8)), []);
  assert.deepEqual(sounds(at(0.74, 0)), []);                  // shut, but the boost has barely dropped…
  assert.deepEqual(sounds(at(0.8, 0.2)), []);                 // …so opening again is no new burst
  at(0.5, 0);
  assert.deepEqual(sounds(at(0.9, 0.6)), ['wastegate']);
});

test('boost let go is heard as the engine says, louder the more there is', () => {
  for (const event of ['blowoff', 'flutter']) {
    const [soft, loud] = [0.2, 0.4].map(boost => heard({ turbo: 3 }, { boost }, {}, [event]).moments[0]);
    assert.equal(soft.sound, event);
    assert.ok(soft.strength > 0 && loud.strength > soft.strength && loud.strength <= 1);
  }
});

test('while cranking there is the starter, and none of the running sounds', () => {
  const levels = { cyl: 3, sc: 2, gbox: 2, scg: 1, fly: 1, itb: 1, stack: 1, mounts: 1, spark: 5, comp: 3 }, parts = build(levels);
  const engine = createEngine(() => 0.5);
  engine.start(parts, { temp: 140, milestones: true });
  engine.step(1 / 120, parts);
  const cranking = mixer()(engine, engine.conditions(parts), parts, []).voices;
  assert.ok(cranking.starterLevel > 0 && cranking.crank === 1);
  for (const name of ['knock', 'scLevel', 'meshLevel', 'whineLevel', 'rattle', 'itb', 'stackLevel', 'mountLevel']) assert.equal(cranking[name], 0, name);
  assert.equal(voices(levels).starterLevel, 0);
});

test('lifting off a high rev crackles; holding it or falling at low RPM does not', () => {
  const after = (from, to, throttle) => { const mix = mixer(); heard({}, { rpm: from, throttle: 1 }, {}, [], mix); return heard({}, { rpm: to, throttle }, {}, [], mix).voices.pop; };
  assert.ok(after(3000, 2950, 0.1) > 0);
  assert.equal(after(3000, 3000, 0.1), 0);
  assert.equal(after(3000, 2950, 1), 0);
  assert.equal(after(1300, 1250, 0.1), 0);
});

test('every voice stays a real number, whatever is fitted', () => {
  const top = build(Object.fromEntries(UPGRADES.map(u => [u.id, u.max ?? 40]))), names = Object.keys(voices({})).join();
  const builds = [build({}), { ...top, sc: 0, fly: 0 }, { ...top, turbo: 0, wg: 0, crank: 0 }, ...UPGRADES.map(u => build({ [u.id]: u.max ?? 40 }))];
  for (const parts of builds) {
    const engine = createEngine(() => 0.5), mix = mixer();
    engine.start(parts, { temp: 110, milestones: true });
    for (let i = 0; i < 1800; i++) {
      const events = engine.step(1 / 120, parts, { rev: i < 1300 });
      if (i % 2) continue;
      const { voices: v, moments } = mix(engine, { ...engine.conditions(parts), wear: 0.9 }, parts, events);
      assert.equal(Object.keys(v).join(), names);
      for (const [name, x] of Object.entries(v)) assert.ok(Number.isFinite(x) && (x >= 0 || name === 'scoopDb'), `${name}: ${x}`);
      for (const m of moments) assert.ok(m.sound === 'clunk' || m.strength > 0 && m.strength <= 1.01, `${m.sound}: ${m.strength}`);
    }
  }
});

test('the player has a place for every voice, and no others', () => {
  const anything = () => new Proxy(function () {}, { get: (_, key) => key === Symbol.toPrimitive ? () => 1 : anything(), set: () => true, apply: () => anything(), construct: () => anything() });
  const context = { anything: anything() };
  const player = vm.runInNewContext(`const AudioWorkletNode = anything, _audio = null, ACTIONS = {};\n${source}\n${read('engine-sound.js')}\n;({ buildEngine, PLAY_MOMENT })`, context);
  const audio = new Proxy({}, { get: (_, key) => key === 'sampleRate' ? 100 : key === 'createBuffer' ? () => ({ getChannelData: () => new Float32Array(8) }) : anything() });
  assert.deepEqual(Object.keys(player.buildEngine(audio).voices).sort(), Object.keys(voices({})).sort());
  assert.deepEqual(Object.keys(player.PLAY_MOMENT).sort(), ['blowoff', 'clunk', 'flutter', 'wastegate']);
});

test('the sound takes as many cylinders as the engine can have', () => {
  const worklet = read('engine-sound.js'), cap = Number(worklet.match(/k\('cyl', (\d+)\)/)[1]);
  assert.ok(cap >= UPGRADES.find(u => u.id === 'cyl').max);
});

test('a worn engine rattles, from half its life on', () => {
  const clatter = wear => voices({}, {}, { wear }).clatter;
  assert.deepEqual([clatter(0), clatter(0.5)], [0, 0]);
  assert.ok(clatter(0.75) > 0 && clatter(1) > clatter(0.75) && clatter(1) <= 1);
});
