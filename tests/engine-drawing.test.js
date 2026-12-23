'use strict';

// The engine drawing: every part in the catalogue shows, whatever else is fitted. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

// the browser and the frame, as far as the drawing needs them: a palette and a clamp. Its random jitter is held still.
const STUBS = `const ACTIONS = {};
  const PALETTE = { mode: 'dark', background: '#1a1b26', foreground: '#a9b1d6', accent: '#7aa2f7', muted: '#414868', red: '#f7768e', green: '#9ece6a',
    yellow: '#e0af68', blue: '#7aa2f0', magenta: '#ad8ee6', cyan: '#449dab', orange: '#eb927b' };
  const THREE = { MathUtils: { clamp: (x, lo, hi) => Math.max(lo, Math.min(hi, x)) } };
  Math.random = () => 0.5;`;
const source = ['engine.js', 'upgrades.js', 'faults.js', 'colors.js', 'engine-drawing.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { drawEngine, layout, createEngine, freshLevels, UPGRADES, isMaxed, excludedBy, firingMisses, ORDERS } =
  vm.runInNewContext(`${STUBS}\n${source}\n;({ drawEngine, layout, createEngine, freshLevels, UPGRADES, isMaxed, excludedBy, firingMisses, ORDERS: FIRING_ORDERS })`);

// A canvas that notes each fill and stroke it is asked for, with the path, the transform and the style it had then. Paint nobody
// could see, at zero opacity, is left out. What covers what is not checked: that needs real pixels, so a browser.
function recordingCanvas() {
  const shapes = [], style = { globalAlpha: 1 };
  let shape = [], moved = [];
  const paint = (name, args, colour) => {
    if (style.globalAlpha > 0 && !/,0\)$/.test(colour)) shapes.push(JSON.stringify([name, args, name.endsWith('Rect') ? [] : shape, moved, style]));
  };
  const calls = {
    beginPath: () => { shape = []; }, save() {}, restore: () => { moved = []; },
    translate: (...args) => { moved.push(['translate', ...args]); }, rotate: (...args) => { moved.push(['rotate', ...args]); },
    setLineDash: dash => { style.dash = dash; },
    createLinearGradient: (...line) => { const stops = []; return { line, stops, addColorStop: (...stop) => stops.push(stop) }; },
    ...Object.fromEntries(['fill', 'fillRect'].map(name => [name, (...args) => paint(name, args, style.fillStyle)])),
    ...Object.fromEntries(['stroke', 'strokeRect'].map(name => [name, (...args) => paint(name, args, style.strokeStyle)])),
  };
  const c = new Proxy({}, {
    get: (_, name) => calls[name] ?? ((...args) => { shape.push([name, ...args]); }),      // the rest build the path
    set: (_, name, value) => { style[name] = value; return true; },
  });
  return { c, shapes };
}

// the shapes and the labels drawn for an engine with these parts
function picture(levels, crankDeg, condition = {}) {
  const parts = { ...freshLevels(), ...levels }, engine = createEngine(() => 0.5), { c, shapes } = recordingCanvas();
  engine.start(parts);
  const motion = { crankDeg, flow: 0, fanAngle: 0, turboAngle: 0, clock: 0, puffs: [], steam: [], appear: Array(8).fill(1) };
  const labels = drawEngine(c, { engine, L: parts, now: { ...engine.conditions(parts), ...condition }, lay: layout(parts), px: n => n / 40, motion });
  return { shapes, labels };
}

// what has to be fitted before a part can be, as far as it matters to the drawing
const NEEDS = {
  itb: { throttle: 1 }, stack: { throttle: 1, itb: 1 }, wg: { turbo: 1 }, bov: { turbo: 1 }, ic: { turbo: 1 },
  muf: { hdr: 1 }, pipes: { hdr: 1, muf: 1 }, cat: { hdr: 1 },
  gbox: { throttle: 1 }, scg: { throttle: 1, gbox: 2 }, dog: { throttle: 1, gbox: 2, scg: 1 },
};
// two moments of the cycle: the first cylinder burning, and on its intake stroke
const cycle = levels => JSON.stringify([picture(levels, 100), picture(levels, 400)]);
const fit = part => ({ ...NEEDS[part.id], [part.id]: part.id === 'cyl' ? 2 : 1 });

test('every part in the catalogue shows, alone and next to any other part', () => {
  let checked = 0;
  for (const part of UPGRADES) for (const other of [null, ...UPGRADES]) {
    const was = { ...freshLevels(), ...NEEDS[part.id], ...(other && other !== part ? fit(other) : {}) };
    const is = { ...was, [part.id]: was[part.id] + 1 };
    // pairs that no run can have: the other part already needs this one, or the two exclude each other
    if (isMaxed(part, was) || UPGRADES.some(u => is[u.id] > 0 && excludedBy(u, is))) continue;
    assert.notEqual(cycle(is), cycle(was), `fitting ${part.name} draws nothing${other ? ` next to ${other.name}` : ''}`);
    checked++;
  }
  assert.ok(checked > 600, `${checked} pairs checked`);
});

test('solid mounts and the gearbox show with any throttle, or none', () => {
  for (const throttle of [{}, { throttle: 1 }, { throttle: 1, itb: 1 }]) {
    const bare = picture(throttle, 0);
    for (const [levels, text] of [[{ mounts: 1 }, 'SOLID MOUNTS'], [{ gbox: 2 }, '4-SPEED']]) {
      const { shapes, labels } = picture({ ...throttle, ...levels }, 0), about = `${text} with ${JSON.stringify(throttle)}`;
      assert.ok(shapes.length > bare.shapes.length, `no shape: ${about}`);
      assert.ok(labels.some(l => l.text === text), `no label: ${about}`);
    }
  }
});

test('injectors show all the time, and spray on the intake stroke only', () => {
  // what injectors add to the same moment without them, so nothing else on the intake stroke counts
  const added = crankDeg => picture({ inj: 1 }, crankDeg).shapes.length - picture({}, crankDeg).shapes.length;
  const still = added(600);
  assert.ok(still > 0);
  assert.ok(added(450) > still);
  for (const crankDeg of [0, 180, 350, 550]) assert.equal(added(crankDeg), still, `at ${crankDeg}°`);
});

test('misses are spread evenly, as many as the share says', () => {
  const missed = share => Array.from({ length: 1000 }, (_, firing) => firing).filter(firing => firingMisses(firing, share));
  assert.equal(missed(0).length, 0);
  for (const share of [0.02, 0.1, 0.25]) {
    const firings = missed(share), gaps = firings.slice(1).map((f, i) => f - firings[i]);
    assert.ok(Math.abs(firings.length - 1000 * share) <= 3, `${firings.length} of 1000 at ${share}`);
    assert.ok(Math.max(...gaps) <= 3 / share, `${Math.max(...gaps)} apart at ${share}`);
  }
});

test('a missed firing stays dark through its whole power stroke, and every cylinder gets its share', () => {
  for (const cyl of [1, 3, 8]) {
    const lit = (crankDeg, misfire) => picture({ cyl }, crankDeg, { misfire }).labels.filter(l => /^CYL/.test(l.text) && l.color === '#eb927b').map(l => l.text);
    const dark = new Set();
    for (let cycle = 0; cycle < 60; cycle++) for (let slot = 0; slot < cyl; slot++) {
      const spark = 720 * cycle + 720 * slot / cyl, [now, late] = [30, 80].map(after => {
        const was = lit(spark + after, 0), is = lit(spark + after, 0.2);
        return was.filter(name => !is.includes(name));
      });
      for (const name of now) dark.add(name);
      // the cylinder that has just fired is either dark at both moments or lit at both
      const just = `CYL ${ORDERS[cyl - 1][slot] + 1}`;
      assert.equal(now.includes(just), late.includes(just), `${just} in cycle ${cycle}`);
    }
    assert.equal(dark.size, cyl);
  }
});
