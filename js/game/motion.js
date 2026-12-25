'use strict';

// ---- the engine's visible motion: turning parts, coolant flow, exhaust puffs and steam -----------
// How far everything that moves in the drawing has got. It moves on once per drawn frame, slowed down so the eye can
// follow, and never changes the engine. createMotion() keeps its state to itself; the drawing only reads it.
// Uses FIRING_ORDERS and sparkAdvance() from the parts catalogue (upgrades.js). Runs without a browser: see tests/motion.test.js.

// coolant dashes: the furthest they move in one frame, kept well under half their 0.52 period, otherwise high RPM strobes
// them into marching backwards (wagon-wheel effect)
const FLOW_STEP_MAX = 0.09;

// belts: the furthest the crank's pulleys drive them in one frame, in radians. The belts' radii in engine-drawing.js turn
// this into under 0.06 units of belt, well under half the 0.16 period of their teeth, for the same reason
const BELT_STEP_MAX = 0.16;

// Whether a firing misses, when `share` of them do: `slot` is its place among the `n` in a cycle. Steps of the golden ratio
// spread one cylinder's misses evenly over its cycles, and the slots set the cylinders apart, so none of them looks dead.
const firingMisses = (cycle, slot, n, share) => (((cycle * 0.6180339887498949 + slot / n) % 1) + 1) % 1 < share;

// `random` (0..1) scatters the puffs and the steam
function createMotion(random) {
  let crankDeg, beltTurn, flow, fanAngle, turboAngle, puffs, steam;
  let debris, smoke, sinceBlast;       // what an explosion throws out; seconds since it, or null without one
  let appear, lastCycle;               // by cylinder: 0 to 1 as it is bolted on; the exhaust cycle it was last seen in
  let misses, sparkCycle;              // by cylinder: whether its latest firing missed; the cycle that firing began

  // a new engine, standing still, with every fitted cylinder in place
  function start(parts) {
    crankDeg = 0; beltTurn = 0; flow = 0; fanAngle = 0; turboAngle = 0;
    puffs = []; steam = [];
    debris = []; smoke = []; sinceBlast = null;
    appear = Array.from({ length: FIRING_ORDERS.length }, (_, i) => i < parts.cyl ? 1 : 0);
    lastCycle = []; misses = []; sparkCycle = [];
  }

  // The engine catches after cranking: a burst of puffs. `seeded` draws them, since this happens in the simulation.
  function caught(seeded) {
    for (let i = 0; i < 6; i++) puffs.push({ x: 0, y: 0, vx: 0.8 + seeded() * 1.5, vy: -0.3 - seeded() * 0.8, life: 0, max: 1.6 + seeded() });
  }

  // The engine blows up: every cylinder throws out pieces. Until the next start(), advance() keeps it smoking.
  function explode(parts) {
    sinceBlast = 0;
    for (let i = 0; i < parts.cyl; i++) for (let j = 0; j < 14; j++) {
      debris.push({ cylinder: i, x: (random() - 0.5) * 1.5, y: -random() * 3, vx: (random() - 0.5) * 11, vy: -3 - random() * 9,
        size: 0.1 + random() * 0.25, angle: random() * 6, spin: (random() - 0.5) * 14, life: 0, max: 1.5 + random() });
    }
  }

  // Moves everything on by dt seconds. `now`: engine.conditions(), and whether the run's engine has `exploded`
  function advance(dt, { rpm, boost }, now, parts) {
    const vr = 1.1 * Math.pow(Math.max(rpm, 0) / 1000, 0.8);     // slowed down so the eye can follow
    crankDeg += vr * 360 * dt;
    beltTurn += Math.min(BELT_STEP_MAX, vr * 2 * Math.PI * dt);
    // the flow saturates with RPM, and each frame's step is capped
    const flowRaw = now.turning ? 0.6 + 0.12 * Math.min(parts.pump, 20) + rpm / 4000 : 0;
    flow += Math.min(FLOW_STEP_MAX, dt * 2.6 * Math.tanh(flowRaw / 2.6));
    fanAngle += dt * now.fanSpeed;
    turboAngle += dt * (vr * 2 + boost * 28);                    // the impeller follows boost: lags in, spins down after a lift
    appear = appear.map((a, i) => i < parts.cyl ? Math.min(1, a + dt * 1.5) : 0);
    // exhaust puffs on each exhaust stroke
    const n = parts.cyl, order = FIRING_ORDERS[n - 1];
    for (let i = 0; i < n; i++) {
      const cyc = Math.floor((crankDeg - order.indexOf(i) * 720 / n - 200) / 720);
      if (lastCycle[i] !== undefined && cyc > lastCycle[i] && puffs.length < 70) {
        puffs.push({ x: 0, y: 0, vx: 1.5 + rpm / 2500 + random(), vy: -0.4 - random() * 0.5, life: 0, max: 1.2 + random() * 0.6 });
      }
      lastCycle[i] = cyc;
    }
    // each firing is settled at its spark and stays so for the whole cycle, however the misfires change meanwhile
    for (let i = 0; i < n; i++) {
      const slot = order.indexOf(i), cyc = Math.floor((crankDeg - slot * 720 / n + sparkAdvance(parts)) / 720);
      if (cyc !== sparkCycle[i]) { sparkCycle[i] = cyc; misses[i] = firingMisses(cyc, slot, n, now.misfire); }
    }
    for (const p of puffs) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.98; }
    puffs = puffs.filter(p => p.life < p.max);
    if (now.boiling > 0 && steam.length < 30 && random() < dt * Math.min(12, 2.4 + 12 * now.boiling)) {
      steam.push({ x: (random() - 0.5) * 1.4, y: 0, vx: (random() - 0.5) * 0.6, vy: -1 - random(), life: 0, max: 1.4 + random() });
    }
    for (const p of steam) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    steam = steam.filter(p => p.life < p.max);
    if (now.exploded) {
      if (sinceBlast !== null) sinceBlast += dt;
      if (smoke.length < 40 && random() < dt * 9) {
        smoke.push({ cylinder: Math.floor(random() * n), x: (random() - 0.5) * 1.2, y: 0, vx: 0.3 + random() * 0.5, vy: -0.9 - random() * 0.8, life: 0, max: 2.5 + random() });
      }
    }
    for (const p of debris) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 16 * dt; p.angle += p.spin * dt; }
    debris = debris.filter(p => p.life < p.max);
    for (const p of smoke) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    smoke = smoke.filter(p => p.life < p.max);
  }

  return {
    start, caught, explode, advance,
    get crankDeg() { return crankDeg; },        // degrees turned since the start
    get beltTurn() { return beltTurn; },        // radians of crank the belts have followed: all of them, up to a limit
    get flow() { return flow; },                // how far the coolant dashes have run
    get fanAngle() { return fanAngle; },        // radians
    get turboAngle() { return turboAngle; },    // radians
    get puffs() { return puffs; },              // each { x, y, life, max }: where it is, and its age of `max` seconds
    get steam() { return steam; },              // the same
    get debris() { return debris; },            // each { cylinder, x, y, size, angle, life, max }, measured from that cylinder
    get smoke() { return smoke; },              // each { cylinder, x, y, life, max }
    get sinceBlast() { return sinceBlast; },    // seconds since it blew up, or null
    get misses() { return misses; },            // by cylinder: true = its latest firing missed, so it stays dark
    get appear() { return appear; },            // by cylinder: 0 = not there, 1 = fully bolted on
  };
}
