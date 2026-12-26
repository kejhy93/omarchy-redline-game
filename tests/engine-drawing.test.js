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
const source = ['engine.js', 'upgrades.js', 'faults.js', 'colors.js', 'motion.js', 'engine-drawing.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { drawEngine, placeLabels, pistonAt, DECK, valveLift, camOutline, camBase, boreWidth, SEAT, BUCKET, S, layout, cylinderAt, createEngine, freshLevels, UPGRADES, isMaxed, excludedBy, rgba, PALETTE, floatGlow, FAULT_SHOWS_AT, FAULT_MAX, createMotion, BELT_X, PLENUM, P, mix } =
  vm.runInNewContext(`${STUBS}\n${source}\n;({ drawEngine, layout, cylinderAt, createEngine, freshLevels, UPGRADES, isMaxed, excludedBy, rgba, PALETTE, floatGlow, FAULT_SHOWS_AT, FAULT_MAX, placeLabels, pistonAt, DECK, valveLift, camOutline, camBase, boreWidth, SEAT, BUCKET, S, createMotion, BELT_X, PLENUM, P, mix })`);

// A canvas that notes each fill and stroke it is asked for, with the path, the transform and the style it had then. Paint nobody
// could see, at zero opacity, is left out. What covers what is not checked: that needs real pixels, so a browser.
function recordingCanvas() {
  const shapes = [], gradients = [], style = { globalAlpha: 1 };
  let shape = [], moved = [];
  const saved = [];
  const paint = (name, args, colour) => {
    if (style.globalAlpha > 0 && !/,0\)$/.test(colour)) shapes.push(JSON.stringify([name, args, name.endsWith('Rect') ? [] : shape, moved, style]));
  };
  const calls = {
    beginPath: () => { shape = []; }, save: () => { saved.push(moved.slice()); }, restore: () => { moved = saved.pop(); },
    translate: (...args) => { moved.push(['translate', ...args]); }, rotate: (...args) => { moved.push(['rotate', ...args]); },
    setLineDash: dash => { style.dash = dash; },
    createLinearGradient: (...line) => { const stops = []; gradients.push(line); return { line, stops, addColorStop: (...stop) => stops.push(stop) }; },
    ...Object.fromEntries(['fill', 'fillRect'].map(name => [name, (...args) => paint(name, args, style.fillStyle)])),
    ...Object.fromEntries(['stroke', 'strokeRect'].map(name => [name, (...args) => paint(name, args, style.strokeStyle)])),
  };
  const c = new Proxy({}, {
    get: (_, name) => calls[name] ?? ((...args) => { shape.push([name, ...args]); }),      // the rest build the path
    set: (_, name, value) => { style[name] = value; return true; },
  });
  return { c, shapes, gradients };
}

// the shapes and the labels drawn for an engine with these parts
function picture(levels, crankDeg, condition = {}, misses = [], blast = {}, milestones) {
  const parts = { ...freshLevels(), ...levels }, engine = createEngine(() => 0.5), { c, shapes, gradients } = recordingCanvas();
  engine.start(parts, { milestones: true });
  const motion = { crankDeg, beltTurn: crankDeg * Math.PI / 180, flow: 0, fanAngle: 0, turboAngle: 0, clock: 0, puffs: [], steam: [], appear: Array(16).fill(1), misses, ...blast };
  const labels = drawEngine(c, { engine, L: parts, now: { ...engine.conditions(parts), ...condition }, lay: layout(parts), px: n => n / 40, motion, milestones });
  return { shapes, labels, gradients };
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

test('every cylinder count draws each cylinder once, in one row to eight and in two banks past it', () => {
  for (let cyl = 1; cyl <= 16; cyl++) {
    const parts = { ...freshLevels(), cyl }, lay = layout(parts);
    const at = Array.from({ length: cyl }, (_, i) => cylinderAt(cyl, i)), rows = new Set(at.map(p => p.y));
    assert.equal(rows.size, cyl > 8 ? 2 : 1, `${cyl} cylinders`);
    assert.equal(new Set(at.map(p => `${p.x},${p.y}`)).size, cyl);
    for (const p of at) assert.ok(p.x > lay.left && p.x < lay.right && p.y - 7 > lay.top, `${cyl} cylinders: ${p.x},${p.y} is out of view`);
    const names = picture({ cyl }, 100).labels.map(l => l.text).filter(t => t.startsWith('CYL '));
    assert.deepEqual([...names].sort(), Array.from({ length: cyl }, (_, i) => `CYL ${i + 1}`).sort());
  }
});

test('a V engine draws the far bank\'s own parts too', () => {
  for (const levels of [{ inj: 1 }, { coils: 1 }, { plugs: 1 }, { itb: 1, throttle: 1 }, { hdr: 1 }]) {
    const added = cyl => picture({ cyl, ...levels }, 0).shapes.length - picture({ cyl }, 0).shapes.length;
    assert.ok(added(16) >= 2 * added(8) - 2, `${JSON.stringify(levels)}: ${added(16)} shapes on sixteen, ${added(8)} on eight`);
  }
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

test('a missed firing has no spark and no flame, and the other cylinders keep theirs', () => {
  for (const spark of [0, 5]) {
    // after the spark of the first cylinder: what the picture has, lit and missed
    const at = (after, levels = {}) => [[], [true]].map(misses => picture({ spark, ...levels }, 5 * -spark + after, {}, misses));
    const added = (lit, missed) => lit.shapes.length - missed.shapes.length;
    const [justLit, justMissed] = at(10), [lit, missed] = at(60);
    assert.equal(added(justLit, justMissed), 2, 'the flame and the spark');
    assert.equal(added(lit, missed), 1, 'the flame');
    const colour = ({ labels }, name) => labels.find(l => l.text === name).color;
    assert.notEqual(colour(lit, 'CYL 1'), colour(missed, 'CYL 1'));
    // two cylinders fire a turn apart: at the second one's spark, a miss in the first changes nothing
    const [both, first] = at(360 + 10, { cyl: 2 });
    assert.deepEqual(first, both);
  }
});

// a picture's shapes as { path, colour, width }, for a check on where things are or on how they are painted. Fills have no colour here.
const painted = (levels, crankDeg, valveFloat) => picture(levels, crankDeg, { valveFloat }).shapes.map(shape => {
  const [name, args, path, moved, style] = JSON.parse(shape);
  return { path: JSON.stringify([name, args, path, moved]), colour: name.startsWith('stroke') ? style.strokeStyle : null, width: style.lineWidth };
});

test('floating valves bounce after closing, and glow red while seated valves do not', () => {
  const missing = (from, others) => from.filter(a => !others.some(b => b.path === a.path));
  // the exhaust valve has just closed, then a moment when neither valve is near closing
  assert.equal(missing(painted({}, 400, 0), painted({}, 400, 0.5)).length, 3);      // that valve has moved off its seat: its body, filled and outlined, and its spring
  assert.equal(missing(painted({}, 100, 0), painted({}, 100, 0.5)).length, 0);
  const glow = valveFloat => painted({}, 100, valveFloat).filter(s => s.colour === rgba(PALETTE.red, floatGlow(valveFloat)));
  assert.equal(glow(0.5).length, 2);
  assert.equal(glow(0).length, 0);
  assert.ok(floatGlow(FAULT_SHOWS_AT / FAULT_MAX) > 0.25);             // plain to see as soon as the player is told
  assert.ok(floatGlow(1) > floatGlow(0.5) && floatGlow(1) <= 1);
});

test('the glow of a floating valve is painted over the valve and its spring, not under them', () => {
  for (const springs of [0, 3]) {
    const shapes = picture({ springs }, 100, { valveFloat: 0.5 }).shapes.map(shape => JSON.parse(shape));
    const glows = shapes.flatMap(([name, , path, , style], at) => name === 'stroke' && style.strokeStyle === rgba(PALETTE.red, floatGlow(0.5)) ? [{ at, x: path[0][1] }] : []);
    assert.equal(glows.length, 2);
    for (const { at, x } of glows) {
      // the solid things as narrow as this valve, on its own stretch of the head: its body, filled and outlined, its spring and retainer
      const solid = shapes.flatMap(([, , path], i) => i !== at && path.length > 1 && path.every(([, px, py]) => Math.abs(px - x) < 0.28 && py > BUCKET - 0.01 && py < -4) ? [i] : []);
      assert.equal(solid.length, springs ? 4 : 3);
      assert.ok(solid.every(i => i < at), `${solid} painted over the glow at ${at}`);
    }
  }
});

// the dashes that are a belt's teeth, and the three spokes of the pulley at (x, y)
const beltTeeth = shapes => shapes.map(shape => JSON.parse(shape)[4]).filter(style => style.dash?.[0] === 0.07);
function spokeAngle(shapes, x, y) {
  const [, , path] = shapes.map(shape => JSON.parse(shape)).find(([, , p]) => p.length === 6 && p[0][0] === 'moveTo' && Math.hypot(p[0][1] - x, p[0][2] - y) < 1e-9);
  return Math.atan2(path[1][2] - y, path[1][1] - x);
}
const sameAngle = (a, b) => Math.abs(Math.sin((a - b) / 2)) < 1e-9;

test('the belts run forwards at any RPM and frame rate, never far enough in a frame to look backwards', () => {
  for (const rpm of [250, 1000, 3000, 6000, 20000]) for (const dt of [1 / 144, 1 / 60, 0.1]) {
    const parts = freshLevels(), motion = createMotion(() => 0.5), now = { turning: true, fanSpeed: 0, boiling: 0, misfire: 0 };
    motion.start(parts);
    const teeth = () => beltTeeth(picture({}, motion.crankDeg, {}, [], { beltTurn: motion.beltTurn }).shapes);
    const before = teeth();
    motion.advance(dt, { rpm, boost: 0 }, now, parts);
    const after = teeth();
    assert.equal(after.length, 2, 'the accessory belt and the timing belt');
    for (const [i, { dash, lineDashOffset }] of after.entries()) {
      const step = before[i].lineDashOffset - lineDashOffset, period = dash[0] + dash[1];
      assert.ok(step > 0 && step < period / 2, `${step} of ${period} in one frame at ${rpm} rpm, ${dt} s`);
    }
  }
});

test('the accessory pulleys turn with their belt, and the cam and crank pulleys with the crank', () => {
  const beltTurn = 0.7, crankDeg = 200, turn = crankDeg * Math.PI / 180, camY = BUCKET - camBase(freshLevels());
  const { shapes } = picture({}, crankDeg, {}, [], { beltTurn });
  assert.ok(sameAngle(spokeAngle(shapes, BELT_X - 0.7, -0.85), beltTurn * 0.34 / 0.3), 'alternator');
  assert.ok(sameAngle(spokeAngle(shapes, BELT_X - 0.55, 0.6), beltTurn * 0.34 / 0.24), 'water pump');
  assert.ok(sameAngle(spokeAngle(shapes, BELT_X, camY), turn / 2), 'camshaft');
  assert.ok(sameAngle(spokeAngle(shapes, BELT_X, 0), turn), 'crank');
  assert.deepEqual(beltTeeth(shapes).map(s => -s.lineDashOffset), [beltTurn * 0.34, beltTurn * 0.24]);
});

test('every level of springs has more turns, and the last has titanium retainers', () => {
  const levels = [0, 1, 2, 3].map(springs => painted({ springs }, 400, 0));
  assert.equal(new Set(levels.map(shapes => JSON.stringify(shapes.map(s => s.path)))).size, 4);
  const retainers = shapes => shapes.filter(s => s.colour === PALETTE.accent && s.width === 3 / 40).length;
  const added = levels.map(shapes => retainers(shapes) - retainers(levels[0]));   // the flywheel's spokes look the same
  assert.deepEqual(added, [0, 0, 0, 2]);
});

test('an exploded engine shows it, with the pieces while they fly', () => {
  const blast = { debris: [], smoke: [], sinceBlast: null }, piece = { cylinder: 0, x: 0, y: 0, size: 0.2, angle: 0, life: 0, max: 1 };
  const count = (exploded, more = {}) => picture({ cyl: 2 }, 100, { exploded }, [], { ...blast, ...more }).shapes.length;
  assert.ok(count(true) > count(false));
  assert.equal(count(true, { sinceBlast: 5, debris: [piece] }), count(true) + 1);
  assert.ok(count(true, { sinceBlast: 0.1 }) > count(true, { sinceBlast: 5 }));                 // the flash
});

// an explosion takes a level off every part, so some are left without the one they were fitted to
test('an intercooler left without a turbo or supercharger has no charge pipes', () => {
  const pipes = levels => picture(levels, 0).shapes.filter(shape => JSON.parse(shape)[4].lineWidth === 0.22).length;
  assert.equal(pipes({ ic: 1 }), pipes({}));
  for (const charger of [{ turbo: 1 }, { sc: 1 }]) assert.ok(pipes({ ...charger, ic: 1 }) >= 2);
  assert.ok(picture({ ic: 1 }, 0).labels.some(l => l.text === 'INTERCOOLER LV 1'));
});

test('velocity stacks left without throttle bodies still show, with no butterflies', () => {
  const bare = picture({}, 0).shapes.length, stacks = picture({ stack: 2 }, 0), both = picture({ itb: 1, stack: 2 }, 0);
  assert.ok(stacks.shapes.length > bare && stacks.shapes.length < both.shapes.length);
  assert.ok(stacks.labels.some(l => l.text === 'STACKS LV 2'));
  // they stand on top of the plenum: none of a trumpet reaches down across it
  const trumpets = stacks.shapes.map(shape => JSON.parse(shape)).filter(([, , , , style]) => style.strokeStyle === mix(P.foreground, P.orange, 0.5));
  const heights = trumpets.flatMap(([, , path]) => path.filter(([name]) => name === 'moveTo' || name === 'quadraticCurveTo').map(step => step.at(-1)));
  assert.ok(heights.length > 0 && heights.every(y => y <= PLENUM - 0.2), `${Math.max(...heights)} over a plenum from ${PLENUM - 0.2}`);
});

test('the piston clears the head, dome and all, and reaches nearly up to it', () => {
  for (const levels of [{}, { comp: 3 }, { comp: 3, pin: 1 }]) {
    const parts = { ...freshLevels(), ...levels };
    const highest = Math.min(...Array.from({ length: 720 }, (_, phase) => pistonAt(phase, parts).crown - pistonAt(phase, parts).dome));
    assert.ok(highest > DECK, `${highest} with ${JSON.stringify(levels)}`);
    assert.ok(highest - DECK < 0.25, 'a gap that looks like real compression');
  }
});

const VALVE_BUILDS = [{}, { cam: 6 }, { cam: 6, overlap: 4, comp: 3, pin: 1, bore: 20 }];
const degrees = Array.from({ length: 720 }, (_, phase) => phase);

test('each cam rides on its follower, and only a floating valve comes off it', () => {
  for (const levels of VALVE_BUILDS) {
    const parts = { ...freshLevels(), ...levels };
    for (const side of ['in', 'ex']) for (const phase of degrees) {
      const [x, y] = camOutline(phase, side, parts, 0)[0];            // the point of the cam that faces down
      assert.ok(x === 0 && Math.abs(y - BUCKET - valveLift(phase, side, parts, 0)) < 1e-9, `${side} at ${phase}°`);
      assert.ok(valveLift(phase, side, parts, 1) >= y - BUCKET - 1e-9, 'a floating valve leaves the cam, never cuts into it');
    }
    assert.ok(degrees.some(phase => valveLift(phase, 'ex', parts, 1) > camOutline(phase, 'ex', parts, 0)[0][1] - BUCKET + 0.1));
  }
});

test('the piston never meets a valve, floating or not', () => {
  for (const levels of VALVE_BUILDS) for (const float of [0, 1]) {
    const parts = { ...freshLevels(), ...levels }, width = boreWidth(parts);
    const inner = width * 0.27 - 0.27, dome = Math.sqrt(1 - (inner / ((width - 0.1) * 0.36)) ** 2);      // the valve's edge nearest the dome's top
    for (const side of ['in', 'ex']) for (const phase of degrees) {
      const piston = pistonAt(phase, parts);
      assert.ok(SEAT + valveLift(phase, side, parts, float) < piston.crown - piston.dome * dome, `${side} at ${phase}° with ${JSON.stringify(levels)}`);
    }
  }
});

test('the gradients are made once a frame, however many cylinders share them', () => {
  const made = cyl => picture({ cyl, comp: 1 }, 100).gradients.length;
  assert.equal(made(8), made(1));
  assert.equal(made(16), made(1), 'nor with a second row');
});

// a fixed-width font, and the labels of an engine with everything that fits on one, `unit` pixels to the engine unit
const measure = (text, size) => text.length * size * 0.6;
const EVERYTHING = { bore: 12, comp: 3, inj: 10, throttle: 1, cai: 3, itb: 1, stack: 3, race: 3, turbo: 8, wg: 3, bov: 1, hdr: 3, muf: 1, pipes: 1,
  cat: 1, cam: 6, coils: 3, plugs: 3, gbox: 4, scg: 1, dog: 1, mounts: 1, rad: 40, fan: 20, oil: 12, pump: 12, ecu: 3, ksensor: 3, ic: 3 };
function placed(cyl, unit) {
  const labels = picture({ ...EVERYTHING, cyl }, 100).labels.map(l => ({ ...l, x: l.x * unit, y: l.y * unit }));
  const avoid = picture({ ...EVERYTHING, cyl }, 100).labels.avoid.map(box => box.map(v => v * unit));
  return { labels, avoid, shown: placeLabels(labels, measure, unit, avoid) };
}
const box = l => { const w = measure(l.text, l.size), x = l.x - (l.align === 'center' ? w / 2 : l.align === 'right' ? w : 0); return [x, l.y - l.size / 2, x + w, l.y + l.size / 2]; };

test('no label lies over another, however small the engine, and a roomy one keeps them all', () => {
  for (const cyl of [1, 8, 9, 16]) for (const unit of [12, 20, 30, 45, 90]) {
    const { shown } = placed(cyl, unit);
    for (const [k, a] of shown.entries()) for (const b of shown.slice(k + 1)) {
      const [p, q] = [box(a), box(b)];
      assert.ok(!(p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3]), `${a.text} over ${b.text}: ${cyl} cylinders at ${unit}px`);
    }
  }
  for (const cyl of [1, 8, 16]) {
    const { labels, shown } = placed(cyl, 90);
    assert.equal(shown.length, labels.length, `${cyl} cylinders`);
  }
});

test('a small engine says less, and numbers its cylinders without the word', () => {
  const small = placed(8, 12).shown.map(l => l.text), big = placed(8, 45).shown.map(l => l.text);
  assert.ok(small.length < big.length);
  assert.ok(big.includes('CYL 1') && small.includes('1') && !small.includes('CYL 1'));
  assert.ok(small.includes('TURBO LV 8'));
});

test('on a V no label sits on the far crankshaft or the intake trunk', () => {
  for (const cyl of [9, 12, 16]) for (const unit of [18, 30, 60]) {
    const { avoid, shown } = placed(cyl, unit);
    assert.equal(avoid.length, 3);
    for (const l of shown) for (const a of avoid) {
      const p = box(l);
      assert.ok(!(p[0] < a[2] && a[0] < p[2] && p[1] < a[3] && a[1] < p[3]), `${l.text}: ${cyl} cylinders at ${unit}px`);
    }
    assert.ok(shown.some(l => /SC|TURBO/.test(l.text)));
  }
  assert.equal(placed(8, 30).avoid.length, 0);
});

test('each part with a milestone wears the marker from its first one on, and only then', () => {
  const stars = (levels, milestones) => picture(levels, 0, {}, [], {}, milestones).shapes.map(s => JSON.parse(s)).filter(([name, , path, , style]) => name === 'fill' && path.length === 11 && style.fillStyle === PALETTE.yellow);
  assert.equal(stars({}).length, 0);
  for (const id of ['bore', 'inj', 'turbo', 'sc', 'rad', 'fan', 'oil', 'pump']) {
    const [first, , , last] = UPGRADES.find(u => u.id === id).milestones.levels;
    assert.equal(stars({ [id]: first - 1 }).length, 0, `${id} below ${first}`);
    assert.equal(stars({ [id]: first }).length, 1, `${id} at ${first}`);
    assert.equal(stars({ [id]: last }).length, 1, `${id} at ${last}`);
    const without = picture({ [id]: last }, 0, {}, [], {}, false);
    assert.deepEqual([without.labels.markers.length, stars({ [id]: last }, false).length], [0, 0], `${id} in a run without milestones`);
  }
});

test('the markers leave the radiator\'s label where it was, down to the smallest V', () => {
  for (const cyl of [1, 8, 12, 16]) for (const unit of [9, 10, 12, 18, 30, 45]) {
    const { labels } = picture({ ...EVERYTHING, cyl }, 100), scaled = boxes => boxes.map(box => box.map(v => v * unit));
    const at = avoid => placeLabels(labels.map(l => ({ ...l, x: l.x * unit, y: l.y * unit })), measure, unit, scaled(avoid))
      .find(l => l.text.startsWith('RADIATOR'));
    // the markers were measured for a picture at 40 pixels to the unit, so size them for this one
    const markers = labels.markers.map(([x0, y0, x1, y1]) => {
      const [x, y, r] = [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 * 40 / unit];
      return [x - r, y - r, x + r, y + r];
    });
    assert.deepEqual(at([...labels.avoid, ...markers]), at(labels.avoid), `${cyl} cylinders at ${unit}px`);
  }
});
