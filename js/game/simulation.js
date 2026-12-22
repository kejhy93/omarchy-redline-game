'use strict';

// ---- simulation --------------------------------------------------------------------------------
function update(dt) {
  const s = stats();
  const want = L.throttle && (isHeld('action') || revPointer || revButton) ? 1 : 0;
  throttle = THREE.MathUtils.damp(throttle, want, want > throttle ? 1.8 : 1.5, dt);
  derate = derateAt(s, temp);
  const target = (s.idle + (s.redline - s.idle) * throttle) * derate;
  const inertia = 1 + L.crank * 0.04 + (L.cyl - 1) * 0.05;
  // a capped climb and a slow fall, so a rev is a long rising note rather than a snap
  const climb = (450 + 0.12 * s.redline) / inertia, fall = 650 / inertia;    // rpm per second
  rpm += THREE.MathUtils.clamp((target - rpm) * 1.6, -fall, climb) * dt;
  torque = s.tqCyl * L.cyl * (1 + 0.3 * throttle);
  power = torque * rpm / 9549;
  income = power * 1.2 * s.mult;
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

  if (temp > DERATE_AT + 3) {
    alarmTimer -= dt;
    if (alarmTimer <= 0) { alarmTimer = 1.5; sound(988, 0.1, 'square', 988, 0.04); setTimeout(() => sound(740, 0.12, 'square', 740, 0.04), 130); }
  } else alarmTimer = 0.3;

  saveTimer -= dt;
  if (saveTimer <= 0) { saveTimer = 3; persist(); }
}
