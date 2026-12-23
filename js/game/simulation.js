'use strict';

// ---- simulation --------------------------------------------------------------------------------
// One step of the game: run the engine, react to what it did, earn, and answer the keys.
function update(dt) {
  // While the sound engine is still loading the crank waits for it, so the start is heard.
  const events = engine.step(dt, run.parts, { rev: isHeld('action') || revPointer || revButton, holdCrank: enginePending() });
  for (const event of events) {
    if (event === 'caught') for (let i = 0; i < 6; i++) puffs.push({ x: 0, y: 0, vx: 0.8 + random() * 1.5, vy: -0.3 - random() * 0.8, life: 0, max: 1.6 + random() });
    else if (event === 'upshift') { if (run.parts.dog) shake = Math.max(shake, 0.03); }
    else hearEngine(event);
  }
  income = engine.power * 1.2 * run.bonus * (1 + gearBonus(run.parts) * engine.gear);
  run.earn(income * dt);
  score = run.earned;
  incomeAvg += (income - incomeAvg) * (1 - Math.exp(-dt / 6));   // ~6 s average so a blip on the throttle doesn't swing the ETA
  const pts = run.rebuildPoints;
  if (rebuildSeen >= 0 && pts > rebuildSeen) {
    toast(rebuildSeen ? `Rebuild value up: +${pts} know-how` : `Rebuild open: +${pts} know-how (press R)`);
    sound(784, 0.18, 'triangle', 1175, 0.06);
  }
  rebuildSeen = pts;

  UPGRADES.forEach((u, i) => { if (wasPressed(`buy_${u.id}`)) buy(i); });
  if (wasPressed('rebuild')) requestRebuild();
  if (wasPressed('settings')) $('settings').classList.toggle('show');

  if (engine.temp > hotLine(run.parts) + 3) {
    alarmTimer -= dt;
    if (alarmTimer <= 0) { alarmTimer = 1.5; sound(988, 0.1, 'square', 988, 0.04); setTimeout(() => sound(740, 0.12, 'square', 740, 0.04), 130); }
  } else alarmTimer = 0.3;

  saveTimer -= dt;
  if (saveTimer <= 0) { saveTimer = 3; persist(); }
}
