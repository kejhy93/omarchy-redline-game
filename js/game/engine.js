'use strict';

// ---- the engine: RPM, gears, boost, coolant and power ------------------------------------------
// The physics alone: no money, keys, sound, drawing or saving. createEngine() keeps its state to itself; the game
// drives it with start() and step(), and everything else only reads the values it returns (rpm, temp, power…).
// `parts` is always the levels of the fitted parts, keyed by part id. Uses the parts catalogue (upgrades.js) and the faults (faults.js). Loads and runs without a browser: see
// tests/engine.test.js.

const AMBIENT = 20;                  // °C of the air, and of a cold engine
const TEMP_MAX = 150;                // °C the coolant can't get past
const DERATE_AT = 105;               // °C where the ECU starts pulling power
const IDLE_CAP = 0.5;                // the most idle can be, as a share of the redline, so a rev always has somewhere to go
const PEDAL_HEAT = 0.2;              // the extra heat a floored pedal makes for each kW
const COOLANT_LAG = 5;               // seconds: how slowly the coolant follows the heat at idle
const REV_SOAK = 25;                 // seconds more with the pedal floored on a warm engine: revs take a while to soak in
const SOAK_FROM = 50, SOAK_FULL = 60; // °C where the soak starts to come in, and where all of it has
// the coolant temperature where the ECU starts pulling power: better fuel takes more heat before it knocks
const hotLine = parts => DERATE_AT + EFFECTS.race.hotLine * parts.race;
// how much of a whole engine wears away each second at a coolant temperature: nothing up to the hot line, then faster and faster.
// 5 °C past it takes 10 minutes to ruin an engine, 25 °C past it 24 seconds.
const wearRate = (parts, temp) => Math.max(0, temp - hotLine(parts)) ** 2 / 15000;
// how hard the turbo pushes, in levels: a wastegate makes every one of them pull harder
const turboPush = parts => parts.turbo * (1 + EFFECTS.wg.turboTorque * parts.wg);
// gearbox: overall ratio per gear (1st = 1). An upshift drops the RPM by the step to the next ratio.
const GEAR_RATIOS = [0, 1, 0.68, 0.5, 0.4, 0.33, 0.28];
// past 6th the gearbox has no last gear: each ratio is 1/gear of the same, so it stays above zero and the steps get closer
const gearRatio = gear => GEAR_RATIOS[gear] ?? GEAR_RATIOS[6] * 6 / gear;
const gearCount = parts => parts.gbox ? 2 + parts.gbox : 0;

// what the engine can do with these parts fitted. What each part adds is in its `effects` in the catalogue (upgrades.js);
// here is the bare engine, and how the parts that depend on each other combine.
function stats(parts, milestones = true) {
  const { cyl, crank, fly, turbo, sc, wg, ic } = EFFECTS, extraCylinders = parts.cyl - 1;
  // a longer crank flexes more: each extra cylinder costs redline, forged crank (or light flywheel) levels win it back
  const redlineRaw = 1800 + crank.redline * parts.crank + fly.redline * parts.fly, crankLoss = 1 - redlineLost(parts.cyl);
  const redline = Math.round(redlineRaw * crankLoss / 10) * 10;
  const idleRaw = 800 * multiplier('idle', parts, parts, milestones);
  // boost heat: the turbo (hotter with a wastegate) or the supercharger, cooled by the intercooler
  const turboHeat = (turbo.boostHeat * parts.turbo * (1 + wg.turboHeat * parts.wg) + sc.boostHeat * parts.sc) * (1 + ic.intercooling * parts.ic);
  const boosted = { ...parts, turbo: turboPush(parts) };
  return {
    tqCyl: 12 * multiplier('torque', boosted, parts, milestones),
    redline, redlineRaw, crankLoss, idleRaw, idle: Math.min(IDLE_CAP * redline, idleRaw),
    // a forged crank adds flywheel mass, a light flywheel takes it away: how slowly the RPM answers
    inertia: (1 + parts.crank * 0.04 + extraCylinders * 0.05) / (1 + 0.15 * parts.fly),
    // kW shed per °C. Four cooling factors grow level by level against four power factors (bore, injectors, turbo, crank RPM)
    K: 0.016 * multiplier('cooling', parts, parts, milestones) * (1 + 0.5 * extraCylinders),
    turboHeat,
    heatRatio: (1 + turboHeat) * multiplier('heat', parts, parts, milestones),
    // past the hot line the ECU cuts RPM over cutSpan °C down to cutFloor; a smarter map cuts later and less
    hot: hotLine(parts), cutSpan: 25 + 10 * parts.ecu, cutFloor: 0.08 + 0.1 * parts.ecu,
  };
}
// torque at the crank: the pedal adds load; velocity stacks only pull near the redline; a light flywheel idles rough
function torqueAt(parts, s, thr, r) {
  return s.tqCyl * parts.cyl * (1 + 0.3 * thr) * (1 + EFFECTS.stack.redlineTorque * parts.stack * Math.min(1, r / s.redline)) * (1 - (parts.fly ? 0.03 : 0) * (1 - thr));
}
// what the engine makes at an RPM with its faults taking `losses`: torque (Nm), power (kW) and the heat into the coolant (kW)
function outputAt(parts, s, thr, rpm, losses) {
  const healthy = torqueAt(parts, s, thr, rpm);   // the torque without faults
  const torque = healthy * (1 - totalLoss(losses));
  return {
    torque, power: torque * rpm / 9549,
    heatGen: healthy * rpm / 9549 * (1 - heatSpared(losses)) * s.heatRatio * (1 + PEDAL_HEAT * thr),
  };
}
// the ECU's RPM share at a coolant temperature: full up to the hot line, then down to cutFloor over cutSpan °C
const derateAt = (s, t) => Math.min(1, Math.max(s.cutFloor, 1 - (t - s.hot) / s.cutSpan));

// `random` (0..1) drives the idle hunting, so a seeded one replays the same run
function createEngine(random) {
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const damp = (x, to, rate, dt) => { const k = 1 - Math.exp(-rate * dt); return (1 - k) * x + k * to; };
  const smoothstep = (x, lo, hi) => { const k = clamp((x - lo) / (hi - lo), 0, 1); return k * k * (3 - 2 * k); };

  // what the rest of the game can read
  let temp, throttle, boost, catchMiss, derate, losses, torque, power, heatGen, heatOut;
  // the crank and the gearbox on it: { rpm, gear, shiftLeft, fuelCut }, moved by turn(). `crank` is the one you see and
  // hear; `plainCrank` turns with it, but without the idle hunting and the flare, and only decides the gear that pays
  let crank, plainCrank;
  // cold start: seconds of cranking left and done, then the flare as it catches; plain RPM (see step); idle hunting
  let crankLeft, crankT, flare, econRpm, hunt, huntGoal, huntTimer;
  let blown = false;                   // it has exploded: it stands still until start()
  let milestones;                      // whether the parts' milestones count, as start() was told
  let revving;                         // the pedal is down on a running engine
  const stopped = () => ({ rpm: 0, gear: 0, shiftLeft: 0, fuelCut: false });

  // cold start: the starter cranks for a moment (longer with more cylinders), then it catches and flares.
  // `crankScale` stretches the cranking. `milestones` says whether the run has them, and must be given: see upgrades.js.
  function start(parts, { temp: coolant = AMBIENT, crankScale = 1, milestones: counted } = {}) {
    requireMilestones(counted);
    milestones = counted;
    crank = stopped(); plainCrank = stopped();
    temp = coolant; throttle = 0; boost = 0; catchMiss = 0;
    derate = 1; losses = {}; torque = 0; power = 0; heatGen = 0; heatOut = 0;
    crankLeft = (0.8 + 0.08 * parts.cyl) * crankScale; crankT = 0; flare = 0; econRpm = 0;
    hunt = 0; huntGoal = 0; huntTimer = 0;
    blown = false; revving = false;
  }

  // Takes the coolant towards `to` °C by as much as `seconds` of idling would, for time that was never stepped.
  function rest(to, seconds) { temp = to + (temp - to) * Math.exp(-seconds / COOLANT_LAG); }

  // The engine explodes: it stops dead, makes nothing and only cools down, until the next start().
  function blowUp() {
    blown = true; revving = false;
    crank = stopped(); plainCrank = stopped();
    throttle = 0; boost = 0; catchMiss = 0; crankLeft = 0; flare = 0; econRpm = 0;
    derate = 1; losses = {}; torque = 0; power = 0; heatGen = 0;
  }

  // how fast the RPM can climb and fall, in rpm per second: a capped climb and a slow fall, so a rev is a long rising note
  // rather than a snap
  const pace = s => ({ climb: (450 + 0.12 * s.redline) / s.inertia, fall: 650 / s.inertia });

  // Turns a crank towards a target RPM for dt seconds, with its rev limiter and gearbox. Returns its shifts, as step() does.
  function turn(on, dt, target, parts, s) {
    const events = [], { climb, fall } = pace(s);
    // gearbox: press the rev and it drops into 1st; near the redline it shifts up (clutch in for a moment, then the
    // RPM drops by the ratio step); higher gears pull harder, so RPM climbs slower. Lift off and it stays in gear,
    // coasting down. When the RPM sags too low it drops a gear with a rev-matching blip, and back at idle it slips
    // into neutral. The downshift point stays well under where the blip would trigger the next upshift.
    const gears = gearCount(parts);
    const downAt = Math.min(Math.max(0.5 * s.redline, 1.2 * s.idle), 0.6 * s.redline);
    if (gears && throttle > 0.5 && !on.gear) { on.gear = 1; events.push('shift'); }
    else if (on.gear && on.shiftLeft <= 0) {
      if (throttle < 0.3 && on.rpm <= s.idle * 1.08) on.gear = 0;
      else if (on.gear > 1 && on.rpm < downAt) { on.gear--; on.rpm *= gearRatio(on.gear) / gearRatio(on.gear + 1); events.push('shift'); }
    }
    let clutch = false;
    if (on.shiftLeft > 0) {
      on.shiftLeft -= dt; clutch = true;
      if (on.shiftLeft <= 0) { on.gear++; on.rpm *= gearRatio(on.gear) / gearRatio(on.gear - 1); events.push('shift', 'upshift'); }
    } else if (on.gear && on.gear < gears && on.rpm >= s.redline * 0.95) on.shiftLeft = parts.dog ? 0.04 : 0.22;
    const load = on.gear ? 1 + 0.3 * (on.gear - 1) : 1;
    // rev limiter: a hard fuel cut at the redline until RPM drops ~80 rpm, then fuel comes back
    if (on.rpm >= s.redline) on.fuelCut = true;
    else if (on.rpm < s.redline - 80) on.fuelCut = false;
    if (on.fuelCut) on.rpm -= 1300 / s.inertia * dt;
    else if (clutch) on.rpm -= fall * 0.6 * dt;                             // mid-shift: off the gas
    else on.rpm += clamp((target - on.rpm) * 1.6, -fall, climb / load) * dt;
    on.rpm = Math.min(on.rpm, s.redline + 5);
    return events;
  }

  // Moves the engine on by dt seconds. `rev`: the player is asking for revs (ignored without a pedal, or while cranking).
  // `holdCrank`: keep cranking for now, up to 3 s in all. Returns what happened, usually nothing: 'caught' (it fired up),
  // 'shift' (a gear went in, up or down), 'upshift' (as well, when it was up from a lower gear), 'blowoff', 'flutter'.
  function step(dt, parts, { rev = false, holdCrank = false } = {}) {
    const s = stats(parts, milestones), events = [];
    if (blown) {
      heatOut = s.K * (temp - AMBIENT);
      temp = damp(temp, AMBIENT, 1 / 20, dt);                               // no pump turning, so it cools slowly
      return events;
    }
    const pedal = parts.throttle && rev && crankLeft <= 0;
    revving = !!pedal;
    const want = pedal ? 1 : 0, wasThrottle = throttle;
    // throttle lag: one throttle plate and a long plenum fill slowly; individual throttle bodies answer at once
    throttle = damp(throttle, want, parts.itb ? (want > throttle ? 4.5 : 3.5) : (want > throttle ? 1.1 : 1.2), dt);
    derate = derateAt(s, temp);
    if (crankLeft > 0) {
      // starter motor: ~250 rpm, lurching on every compression stroke, no combustion yet
      crankT += dt;
      if (!holdCrank || crankT > 3) crankLeft -= dt;
      crank.rpm = plainCrank.rpm = 250 * (1 + 0.14 * Math.sin(crankT * Math.PI * 2 * 250 / 120 * parts.cyl));
      if (crankLeft <= 0) {
        flare = 1 + 0.05 * parts.cyl; catchMiss = 1;                    // it catches: ragged first firings, then a flare
        events.push('caught');
      }
    } else {
      // idle hunting: a slow, smooth random drift, bigger with a lumpy cam and when cold, gone under throttle
      huntTimer -= dt;
      if (huntTimer <= 0) { huntTimer = 0.35 + random() * 0.8; huntGoal = random() * 2 - 1; }
      hunt += (huntGoal - hunt) * (1 - Math.exp(-dt * 2.5));
      const cold = coldness();
      // a light flywheel has little mass to smooth the firings, so it hunts more
      const huntAmp = (0.015 + 0.007 * Math.min(parts.cam, 5) + 0.015 * cold + (parts.fly ? 0.012 : 0)) * (1 - throttle) ** 2;
      flare *= Math.exp(-dt / 0.7);
      catchMiss = Math.max(0, catchMiss - dt * 1.6);
      // past ~90% pedal the target overshoots the redline, so a held rev bounces off the limiter
      const over = s.redline * 0.15 * smoothstep(throttle, 0.85, 1);
      const target = ((s.idle + (s.redline - s.idle) * throttle) * (1 + hunt * huntAmp + 0.35 * flare) + over) * derate;
      events.push(...turn(crank, dt, target, parts, s));
      // the economy runs on plain RPM, without the hunt, the flare or the limiter bounce, and on the gear a crank without
      // hunt and flare would be in, so feel never moves money
      const plain = s.idle + (s.redline - s.idle) * throttle, { climb, fall } = pace(s);
      econRpm += clamp((plain * derate - econRpm) * 1.6, -fall, climb) * dt;
      // it keeps the pull past the redline: that follows the pedal alone, and without it the shifts, and the pay, come late
      turn(plainCrank, dt, (plain + over) * derate, parts, s);
    }
    // turbo boost: spools up with lag (a bigger turbo spools slower), bleeds off faster. A supercharger is belt-driven:
    // its boost follows RPM at once
    const boostWant = (parts.turbo || parts.sc) && crankLeft <= 0 ? clamp(crank.rpm / s.redline, 0, 1) ** (parts.sc ? 1 : 1.5) * (parts.sc ? 0.4 + 0.6 * throttle : throttle) : 0;
    boost += (boostWant - boost) * (1 - Math.exp(-dt / (parts.sc ? 0.05 : boostWant > boost ? 1 + 0.12 * Math.min(parts.turbo, 8) : 0.6)));
    // lifting off with boost up: the blow-off valve dumps it, or without one the compressor surges (flutter)
    if (parts.turbo && !pedal && wasThrottle > 0.6 && throttle <= 0.6 && boost > 0.25) {
      if (parts.bov) { events.push('blowoff'); boost *= 0.55; } else { events.push('flutter'); boost *= 0.8; }
    }
    // faults go by the plain RPM too, and there are none until it fires
    losses = crankLeft > 0 ? {} : faultLosses(parts, { rpm: econRpm, top: econRpm / s.redline, throttle, temp });
    ({ torque, power, heatGen } = outputAt(parts, s, throttle, econRpm, losses));
    heatOut = s.K * (temp - AMBIENT);
    const teq = AMBIENT + heatGen / s.K;
    // the soak only comes in once the engine is warm, so revving a cold one still warms it faster than idling
    const lag = COOLANT_LAG + REV_SOAK * throttle * clamp((temp - SOAK_FROM) / (SOAK_FULL - SOAK_FROM), 0, 1);
    temp = Math.min(TEMP_MAX, temp + (teq - temp) * (1 - Math.exp(-dt / lag)));
    return events;
  }

  const coldness = () => clamp((60 - temp) / 40, 0, 1);

  // What shape the engine is in right now, for whatever shows it: the drawing and the sound work from these same values,
  // so what you see and what you hear agree. Conditions are true or false, or run from 0 to 1, unless a unit is given.
  function conditions(parts) {
    const turning = crank.rpm > 30, hot = hotLine(parts), fanOn = parts.fan > 0 && turning;
    const fanWork = fanOn ? clamp((temp - 50) / 60, 0, 1) : 0;
    // valves float by the RPM you see, gears and all; the torque this costs goes by the plain RPM, so in a high gear the
    // two can differ for a moment
    const seen = { rpm: crank.rpm, top: crank.rpm / stats(parts).redline, throttle, temp };
    const valveFloat = crankLeft > 0 ? 0 : faultLosses(parts, seen).float / FAULT_MAX;
    return {
      turning,
      cold: coldness(),                                   // 1 = stone cold, 0 = warmed up
      overheating: temp > hot,                            // past the hot line, so the ECU is cutting
      boiling: clamp((temp - (hot - 3)) / 15, 0, 1),      // steam and bubbling, from just under the hot line
      knock: crankLeft > 0 || blown ? 0 : Math.min(1, knocking(parts, { temp, throttle })) * faultLeft('knock', parts),   // it costs torque too: see faults.js
      misfire: totalLoss(losses, fault => fault.misfires),   // the share of firings that make no power
      valveFloat,                                         // how far the valves lag the cam: 1 = as bad as it gets
      wastegate: parts.wg && parts.turbo ? clamp((boost - 0.75) / 0.25, 0, 1) : 0,   // how far open
      fanWork,                                            // 0 at its slowest turn, 1 flat out
      fanSpeed: fanOn ? 3 + 9 * fanWork : 0,              // radians per second: 0 when stopped, else 3 to 12
      fanBlades: 3 + Math.min(parts.fan, 5),              // how many: 3 to 8
    };
  }

  // how many °C `levels` more of a cooling part would take off where the coolant is settling right now.
  // Above the line a cooler engine gets RPM back, which changes its heat and what the faults take, so solve
  // T = 20 + heat(share(T)) / K.
  function coolingGain(parts, id, levels = 1) {
    // the power and the RPM it would have without the ECU cut, and the power without the faults either
    const uncut = 1 / Math.max(derate, 0.01), full = power / (1 - totalLoss(losses)) * uncut, fullRpm = econRpm * uncut;
    const settle = fitted => {
      const s = stats(fitted, milestones), heat = full * s.heatRatio * (1 + PEDAL_HEAT * throttle) / s.K;
      // the share of the full power still making heat at a coolant temperature
      const share = t => {
        const cut = derateAt(s, t), rpm = fullRpm * cut;
        return cut * (1 - heatSpared(faultLosses(fitted, { rpm, top: rpm / s.redline, throttle, temp: t })));
      };
      let lo = 20, hi = Math.min(150, 20 + heat);          // T - 20 - heat·share(T) rises with T: bisect (150 °C cap)
      for (let i = 0; i < 40; i++) { const t = (lo + hi) / 2; if (t - 20 - heat * share(t) > 0) hi = t; else lo = t; }
      return lo;
    };
    return settle(parts) - settle({ ...parts, [id]: parts[id] + levels });
  }

  return {
    start, step, rest, blowUp, conditions, coolingGain,
    get rpm() { return crank.rpm; },
    get temp() { return temp; },            // coolant, °C
    get throttle() { return throttle; },    // 0..1, after the lag
    get revving() { return revving; },      // the pedal is down now, before any lag
    get boost() { return boost; },          // 0..1
    get gear() { return crank.gear; },      // 0 = neutral
    // the gear income counts: `gear` without feel. Usually the same; when you lift off right at a shift, one may make it and
    // the other not, and they stay a gear or two apart until the engine has coasted down
    get payingGear() { return plainCrank.gear; },
    get cranking() { return crankLeft > 0; },
    get fuelCut() { return crank.fuelCut; },   // on the rev limiter
    get catchMiss() { return catchMiss; },  // 1 as it catches, fading to 0: how raggedly it fires
    get derate() { return derate; },        // the ECU's RPM share: 1 = no cut
    get losses() { return losses; },        // the share of torque each fault takes, by fault id
    get torque() { return torque; },        // Nm, after the faults
    get power() { return power; },          // kW
    get heatGen() { return heatGen; },      // kW into the coolant
    get heatOut() { return heatOut; },      // kW out of it
  };
}
