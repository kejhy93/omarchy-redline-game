'use strict';

// ---- runs, saving, rebuilding ------------------------------------------------------------------
// what every new run starts with on screen, after a rebuild or a wipe
function freshRun() {
  score = 0; income.forgetAverage(); rebuildSeen = -1;
  for (const u of UPGRADES) u.fadeFrom = 0; // a new run starts with no pending shop fade-outs
  appear = [1, 0, 0, 0, 0, 0, 0, 0];
  startEngine({ crankScale: 1.6 });    // a freshly built engine cranks a little longer
  showBest();
}

function reset() {
  const { resumed, temp } = run.load();
  score = run.earned; income.forgetAverage(); rebuildSeen = -1;
  appear = Array.from({ length: 8 }, (_, i) => i < run.parts.cyl ? 1 : 0);
  startEngine({ temp: temp ?? AMBIENT });
  showBest();
  $('start-word').textContent = resumed ? 'to fire it back up' : 'to start the engine';
}

function startEngine(options) {
  engine.start(run.parts, options);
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
