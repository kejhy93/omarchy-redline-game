'use strict';

// ---- runs, saving, rebuilding ------------------------------------------------------------------
// what every new run starts with on screen, after a rebuild or a wipe
function freshRun() {
  score = 0; income.forget(); rebuildSeen = -1;
  forgetFades();                       // a new run starts with no pending shop fade-outs
  forgetNotices();
  startEngine({ crankScale: 1.6 });    // a freshly built engine cranks a little longer
  showBest();
}

function reset() {
  const { resumed, temp } = run.load();
  resume(temp, resumed);
}

// puts the run now in memory on screen, with an engine started at the coolant temperature it was saved at
function resume(temp, resumed) {
  score = run.earned; income.forget(); rebuildSeen = -1;
  forgetNotices();
  startEngine({ temp: temp ?? AMBIENT });
  showBest();
  $('start-word').textContent = resumed ? 'to fire it back up' : 'to start the engine';
}

// Takes a save from a code into the running game. In place: a reload would save the old run over it on the way out.
function importSave(save) {
  run.restore(save);
  resume(save.temp, true);
  // and the rest that belonged to the old run
  forgetFades();
  guide = createGuide();
  buyStep = 1; confirmUntil = 0; alarmTimer = 0.3; saveTimer = 3; shake = 0;
  revPointer = false; revButton = false;
  disarmWipe();
  refreshShop();
  toast('Save imported');
}

function startEngine(options) {
  revToggle.off();                     // a new, reloaded or repaired engine isn't revving by itself
  engine.start(run.parts, options);
  if (run.exploded) engine.blowUp();   // a save of a blown engine is still blown
  motion.start(run.parts);
  forgetEngineEvents();
}

function persist() {
  run.save(engine.temp);
  showBest();
}

// the run owns the best; the frame's own `best` only mirrors it
function showBest() {
  best = run.best;
  _setText($('best'), best === null ? '—' : formatScore(best));
}

// Wears the engine for dt seconds of heat, with a warning on the way and a bang at the end.
const WEAR_WARNINGS = [0.5, 0.75, 0.9];
function wearEngine(dt) {
  const before = run.wear;
  if (run.wearDown(wearRate(run.parts, engine.temp) * dt)) return explode();
  const passed = WEAR_WARNINGS.findLast(at => before < at && run.wear >= at);
  if (passed) notify(`Engine ${Math.round(passed * 100)}% worn · repair it with ${REPAIR_KEY} before it blows`, 'wear');
}

function explode() {
  engine.blowUp();
  revToggle.off();
  motion.explode(run.parts);
  forgetEngineEvents();
  forgetNotices('wear');
  shake = Math.max(shake, 0.7);
  noise(1.6, 0.6, 500); noise(0.35, 0.4, 4000);
  sound(90, 1.2, 'sawtooth', 25, 0.3);
  toast('Every part lost a level');
  persist();
  refreshShop();
}

function requestRepair() {
  if (!run.wear) return;
  const dead = run.exploded, cost = run.repair();
  if (dead) startEngine({ temp: engine.temp });                        // it fires up again by itself
  forgetNotices('wear');                                               // the warnings are about wear that is gone
  toast(`Engine repaired for $${fmt(cost)}`);
  [262, 330, 392].forEach((f, i) => setTimeout(() => sound(f, 0.15, 'triangle', f, 0.07), i * 80));
  noise(0.12, 0.2, 3500);
  persist();
  refreshShop();
}

// Switches the REV toggle on or off. It needs the pedal, and an engine in one piece.
function requestRevToggle() {
  if (state !== 'playing' || run.exploded) return;
  if (!run.parts.throttle) return toast(needsPedal());
  if (revToggle.press()) sound(523, 0.1, 'triangle', 784, 0.05);
  else sound(392, 0.1, 'triangle', 294, 0.05);
}

const knowhowPercent = () => Math.round((run.bonus - 1) * 100);

function requestRebuild() {
  const pts = run.rebuildPoints;
  if (!pts) return toast(`Rebuild opens at $${fmt(REBUILD_AT)} earned this run`), sound(160, 0.15, 'square', 120, 0.06);
  if (clock < confirmUntil) return doRebuild();
  confirmUntil = clock + 3;
  toast(`Press R again to tear down for +${pts} know-how`);
}

function doRebuild() {
  confirmUntil = 0;
  run.rebuild();
  freshRun();
  toast(`Rebuilt. Know-how ${run.knowhow}: +${knowhowPercent()}% dollars forever`);
  [392, 494, 587, 784].forEach((f, i) => setTimeout(() => sound(f, 0.35, 'triangle', f, 0.08), i * 90));
  noise(0.6, 0.25, 900);
}
