'use strict';

// ---- simulation --------------------------------------------------------------------------------
// a gear went in (up, down or into 1st): the sound counts it, and a dog box kicks the view
function shifted() {
  shifts++;
  if (L.dog) shake = Math.max(shake, 0.03);
}
function update(dt) {
  const s = stats();
  const pedal = L.throttle && (isHeld('action') || revPointer || revButton) && crankLeft <= 0;
  const want = pedal ? 1 : 0, wasThrottle = throttle;
  // throttle lag: one throttle plate and a long plenum fill slowly; individual throttle bodies answer at once
  throttle = THREE.MathUtils.damp(throttle, want, L.itb ? (want > throttle ? 4.5 : 3.5) : (want > throttle ? 1.1 : 1.2), dt);
  derate = derateAt(s, temp);
  const inertia = s.inertia;
  if (crankLeft > 0) {
    // starter motor: ~250 rpm, lurching on every compression stroke, no combustion yet.
    // While the sound engine is still loading the crank waits for it (up to 3 s), so the start is heard.
    crankT += dt;
    if (!enginePending() || crankT > 3) crankLeft -= dt;
    rpm = 250 * (1 + 0.14 * Math.sin(crankT * Math.PI * 2 * 250 / 120 * L.cyl));
    if (crankLeft <= 0) {
      flare = 1 + 0.05 * L.cyl; catchMiss = 1;                        // it catches: ragged first firings, then a flare
      for (let i = 0; i < 6; i++) puffs.push({ x: 0, y: 0, vx: 0.8 + random() * 1.5, vy: -0.3 - random() * 0.8, life: 0, max: 1.6 + random() });
    }
  } else {
    // idle hunting: a slow, smooth random drift, bigger with a lumpy cam and when cold, gone under throttle
    huntTimer -= dt;
    if (huntTimer <= 0) { huntTimer = 0.35 + random() * 0.8; huntGoal = random() * 2 - 1; }
    hunt += (huntGoal - hunt) * (1 - Math.exp(-dt * 2.5));
    const cold = THREE.MathUtils.clamp((60 - temp) / 40, 0, 1);
    // a light flywheel has little mass to smooth the firings, so it hunts more
    const huntAmp = (0.015 + 0.007 * Math.min(L.cam, 5) + 0.015 * cold + (L.fly ? 0.012 : 0)) * (1 - throttle) ** 2;
    flare *= Math.exp(-dt / 0.7);
    catchMiss = Math.max(0, catchMiss - dt * 1.6);
    // past ~90% pedal the target overshoots the redline, so a held rev bounces off the limiter
    const over = s.redline * 0.15 * THREE.MathUtils.smoothstep(throttle, 0.85, 1);
    const target = ((s.idle + (s.redline - s.idle) * throttle) * (1 + hunt * huntAmp + 0.35 * flare) + over) * derate;
    // a capped climb and a slow fall, so a rev is a long rising note rather than a snap
    const climb = (450 + 0.12 * s.redline) / inertia, fall = 650 / inertia;    // rpm per second
    // gearbox: press the rev and it drops into 1st; near the redline it shifts up (clutch in for a moment, then the
    // RPM drops by the ratio step); higher gears pull harder, so RPM climbs slower. Lift off and it stays in gear,
    // coasting down. When the RPM sags too low it drops a gear with a rev-matching blip, and back at idle it slips
    // into neutral. The downshift point stays well under where the blip would trigger the next upshift.
    const gears = gearCount();
    const downAt = Math.min(Math.max(0.5 * s.redline, 1.2 * s.idle), 0.6 * s.redline);
    if (gears && throttle > 0.5 && !gearNo) { gearNo = 1; shifted(); }
    else if (gearNo && shiftLeft <= 0) {
      if (throttle < 0.3 && rpm <= s.idle * 1.08) gearNo = 0;
      else if (gearNo > 1 && rpm < downAt) { gearNo--; rpm *= GEAR_RATIOS[gearNo] / GEAR_RATIOS[gearNo + 1]; shifted(); }
    }
    let clutch = false;
    if (shiftLeft > 0) {
      shiftLeft -= dt; clutch = true;
      if (shiftLeft <= 0) { gearNo++; rpm *= GEAR_RATIOS[gearNo] / GEAR_RATIOS[gearNo - 1]; shifted(); }
    } else if (gearNo && gearNo < gears && rpm >= s.redline * 0.95) shiftLeft = L.dog ? 0.04 : 0.22;
    const load = gearNo ? 1 + 0.3 * (gearNo - 1) : 1;
    // rev limiter: a hard fuel cut at the redline until RPM drops ~80 rpm, then fuel comes back
    if (rpm >= s.redline) fuelCut = true;
    else if (rpm < s.redline - 80) fuelCut = false;
    if (fuelCut) rpm -= 1300 / inertia * dt;
    else if (clutch) rpm -= fall * 0.6 * dt;                              // mid-shift: off the gas
    else rpm += THREE.MathUtils.clamp((target - rpm) * 1.6, -fall, climb / load) * dt;
    rpm = Math.min(rpm, s.redline + 5);
    // the economy runs on plain RPM, without the hunt, the flare or the limiter bounce, so feel never moves money
    const plain = (s.idle + (s.redline - s.idle) * throttle) * derate;
    econRpm += THREE.MathUtils.clamp((plain - econRpm) * 1.6, -fall, climb) * dt;
  }
  // turbo boost: spools up with lag (a bigger turbo spools slower), bleeds off faster. A supercharger is belt-driven:
  // its boost follows RPM at once
  const boostWant = (L.turbo || L.sc) && crankLeft <= 0 ? THREE.MathUtils.clamp(rpm / s.redline, 0, 1) ** (L.sc ? 1 : 1.5) * (L.sc ? 0.4 + 0.6 * throttle : throttle) : 0;
  boost += (boostWant - boost) * (1 - Math.exp(-dt / (L.sc ? 0.05 : boostWant > boost ? 1 + 0.12 * Math.min(L.turbo, 8) : 0.6)));
  // lifting off with boost up: the blow-off valve dumps it, or without one the compressor surges (flutter)
  if (L.turbo && !pedal && wasThrottle > 0.6 && throttle <= 0.6 && boost > 0.25) {
    if (L.bov) { blowoff++; boost *= 0.55; } else { flutter++; boost *= 0.8; }
  }
  torque = torqueAt(s, throttle, econRpm);
  power = torque * econRpm / 9549;
  income = power * 1.2 * s.mult * (1 + gearBonus() * gearNo);
  money += income * dt;
  earned += income * dt;
  score = earned;
  incomeAvg += (income - incomeAvg) * (1 - Math.exp(-dt / 6));   // ~6 s average so a blip on the throttle doesn't swing the ETA
  const pts = rebuildPoints();
  if (rebuildSeen >= 0 && pts > rebuildSeen) {
    toast(rebuildSeen ? `Rebuild value up: +${pts} know-how` : `Rebuild open: +${pts} know-how (press R)`);
    sound(784, 0.18, 'triangle', 1175, 0.06);
  }
  rebuildSeen = pts;
  heatGen = power * s.heatRatio * (1 + 0.8 * throttle);
  heatOut = s.K * (temp - 20);
  const teq = 20 + heatGen / s.K;
  temp = Math.min(150, temp + (teq - temp) * (1 - Math.exp(-dt / 5)));

  UPGRADES.forEach((u, i) => { if (wasPressed(`buy_${u.id}`)) buy(i); });
  if (wasPressed('rebuild')) requestRebuild();
  if (wasPressed('settings')) $('settings').classList.toggle('show');

  if (temp > s.hot + 3) {
    alarmTimer -= dt;
    if (alarmTimer <= 0) { alarmTimer = 1.5; sound(988, 0.1, 'square', 988, 0.04); setTimeout(() => sound(740, 0.12, 'square', 740, 0.04), 130); }
  } else alarmTimer = 0.3;

  saveTimer -= dt;
  if (saveTimer <= 0) { saveTimer = 3; persist(); }
}
