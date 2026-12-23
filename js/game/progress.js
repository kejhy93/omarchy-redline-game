'use strict';

// ---- runs, saving, rebuilding ------------------------------------------------------------------
function freshRun() {
  L = freshLevels(); money = 0; earned = 0; score = 0; incomeAvg = 0; rebuildSeen = -1;
  for (const u of UPGRADES) u.fadeFrom = 0; // a new run starts with no pending shop fade-outs
  appear = [1, 0, 0, 0, 0, 0, 0, 0];
  startEngine({ crankScale: 1.6 });    // a freshly built engine cranks a little longer
  persist();
}

function reset() {
  const st = FIXED_SEED ? null : saved.get('state', null);
  L = { ...freshLevels(), ...(st?.L ?? {}) };
  money = st?.money ?? 0; earned = st?.earned ?? 0;
  score = earned; incomeAvg = 0; rebuildSeen = -1;
  appear = Array.from({ length: 8 }, (_, i) => i < L.cyl ? 1 : 0);
  startEngine({ temp: st?.temp ?? AMBIENT });
  $('start-word').textContent = st ? 'to fire it back up' : 'to start the engine';
}

function startEngine(options) {
  engine.start(L, options);
  forgetEngineEvents();
}

function persist() {
  if (FIXED_SEED) return;
  saved.set('state', { L, money, earned, temp: engine.temp });
  saved.set('knowhow', knowhow);
  if (earned > (best ?? 0)) { best = earned; saved.set('best', best); $('best').textContent = formatScore(best); }
}

function requestRebuild() {
  const pts = rebuildPoints();
  if (!pts) return toast(`Rebuild opens at $${fmt(REBUILD_AT)} earned this run`), sound(160, 0.15, 'square', 120, 0.06);
  if (clock < confirmUntil) return doRebuild(pts);
  confirmUntil = clock + 3;
  toast(`Press R again to tear down for +${pts} know-how`);
}

function doRebuild(pts) {
  confirmUntil = 0;
  if (earned > (best ?? 0)) { best = earned; saved.set('best', best); $('best').textContent = formatScore(best); }
  knowhow += pts;
  freshRun();
  toast(`Rebuilt. Know-how ${knowhow}: +${knowhow * 10}% dollars forever`);
  [392, 494, 587, 784].forEach((f, i) => setTimeout(() => sound(f, 0.35, 'triangle', f, 0.08), i * 90));
  noise(0.6, 0.25, 900);
}
