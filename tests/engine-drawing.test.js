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
const source = ['engine.js', 'upgrades.js', 'colors.js', 'engine-drawing.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { drawEngine, layout, createEngine, freshLevels, UPGRADES, isMaxed, excludedBy } =
  vm.runInNewContext(`${STUBS}\n${source}\n;({ drawEngine, layout, createEngine, freshLevels, UPGRADES, isMaxed, excludedBy })`);

// everything drawn for an engine with these parts, as text: each canvas call, each style set, and the labels
function picture(levels, crankDeg) {
  const parts = { ...freshLevels(), ...levels }, engine = createEngine(() => 0.5), drawn = [];
  engine.start(parts);
  const c = new Proxy({}, {
    get: (_, name) => (...args) => { drawn.push([name, ...args]); return { addColorStop: (...stop) => drawn.push(['stop', ...stop]) }; },
    set: (_, name, value) => { drawn.push([name, value]); return true; },
  });
  const motion = { crankDeg, flow: 0, fanAngle: 0, turboAngle: 0, clock: 0, puffs: [], steam: [], appear: Array(8).fill(1) };
  const labels = drawEngine(c, { engine, L: parts, now: engine.conditions(parts), lay: layout(parts), px: n => n / 40, motion });
  return JSON.stringify([drawn, labels]);
}

// what has to be fitted before a part can be, as far as it matters to the drawing
const NEEDS = {
  itb: { throttle: 1 }, stack: { throttle: 1, itb: 1 }, wg: { turbo: 1 }, bov: { turbo: 1 }, ic: { turbo: 1 },
  muf: { hdr: 1 }, pipes: { hdr: 1, muf: 1 }, cat: { hdr: 1 },
  gbox: { throttle: 1 }, scg: { throttle: 1, gbox: 2 }, dog: { throttle: 1, gbox: 2, scg: 1 },
};
// two moments of the cycle: the first cylinder burning, and on its intake stroke
const cycle = levels => picture(levels, 100) + picture(levels, 400);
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
    const drawn = picture({ ...throttle, gbox: 2, scg: 1, mounts: 1 }, 0);
    for (const text of ['SOLID MOUNTS', '4-SPEED', 'STRAIGHT-CUT']) assert.ok(drawn.includes(text), `${text} with ${JSON.stringify(throttle)}`);
  }
});

test('injectors spray on the intake stroke only', () => {
  const calls = crankDeg => JSON.parse(picture({ inj: 1 }, crankDeg))[0].length;
  assert.ok(calls(450) > calls(600));
});
