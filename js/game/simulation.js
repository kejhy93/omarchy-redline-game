'use strict';

// ---- simulation --------------------------------------------------------------------------------
// Faults showing up for the first time in this run: their parts reach the shop at once, and the player is told in turn.
function noticeFaults() {
  for (const { id, notice } of FAULTS) {
    if (!(engine.losses[id] >= FAULT_SHOWS_AT) || !run.noteFault(id)) continue;
    notify(`${notice} · new in the shop: ${CURES[id].map(u => u.name.toLowerCase()).join(', ')}`);
  }
}

// One step of the game: run the engine, react to what it did, earn, and answer the keys.
function update(dt) {
  if (wasPressed('revToggle')) requestRevToggle();
  // While the sound engine is still loading the crank waits for it, so the start is heard.
  const events = engine.step(dt, run.parts, { rev: isHeld('action') || revPointer || revButton || revToggle.on, holdCrank: enginePending() });
  revToggle.advance(dt);
  for (const event of events) {
    if (event === 'caught') motion.caught(random);
    else if (event === 'upshift') { if (run.parts.dog) shake = Math.max(shake, 0.03); }
    else hearEngine(event);
  }
  noticeFaults();
  wearEngine(dt);
  income.earn(dt, engine, run);
  // no toast or sound for a purchase, as it can act every few moments: only a milestone is announced. A row it maxes
  // folds away like any other
  const before = run.parts, bought = crewChief.step(dt, run, engine.temp);
  for (const u of bought) if (isMaxed(u, run.parts)) fadeFrom[u.id] = performance.now();
  announceCrewMilestones(bought, before);
  score = run.earned;
  const pts = run.rebuildPoints;
  if (rebuildSeen >= 0 && pts > rebuildSeen) {
    toast(rebuildSeen ? `Rebuild value up: +${pts} know-how` : `Rebuild open: +${pts} know-how (press R)`);
    sound(784, 0.18, 'triangle', 1175, 0.06);
  }
  rebuildSeen = pts;

  if (wasPressed('bulk')) setBuyStep(nextStep(buyStep));    // before the buys, which then go by the new step
  if (wasPressed('workshop')) showWorkshop(!workshopOpen());
  // with the workshop open the number keys are its own, and no part is bought by key
  if (workshopOpen()) PERKS.forEach((_, i) => { if (wasPressed(`perk_${i}`) && !crewTabShown()) buyPerk(i); });
  else UPGRADES.forEach((u, i) => { if (wasPressed(`buy_${u.id}`)) buy(i, shiftedBuys[u.id]); });
  if (wasPressed('repair')) requestRepair();
  if (wasPressed('rebuild')) requestRebuild();
  if (wasPressed('settings')) toggleSettings();

  if (!run.exploded && engine.temp > hotLine(run.parts) + 3) {
    alarmTimer -= dt;
    if (alarmTimer <= 0) { alarmTimer = 1.5; sound(988, 0.1, 'square', 988, 0.04); setTimeout(() => sound(740, 0.12, 'square', 740, 0.04), 130); }
  } else alarmTimer = 0.3;

  saveTimer -= dt;
  if (saveTimer <= 0) { saveTimer = 3; persist(); }
}
