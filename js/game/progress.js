'use strict';

// ---- runs, saving, rebuilding ------------------------------------------------------------------
function freshRun() {
  L = freshLevels(); money = 0; earned = 0; temp = 20; rpm = 0; throttle = 0; score = 0; incomeAvg = 0; rebuildSeen = -1;
  for (const u of UPGRADES) u.fadeFrom = 0; // a new run starts with no pending shop fade-outs
  appear = [1, 0, 0, 0, 0, 0, 0, 0];
  startEngine(1.6);                    // a freshly built engine cranks a little longer
  persist();
}

function reset() {
  const st = FIXED_SEED ? null : saved.get('state', null);
  L = { ...freshLevels(), ...(st?.L ?? {}) };
  money = st?.money ?? 0; earned = st?.earned ?? 0; temp = st?.temp ?? 20;
  rpm = 0; throttle = 0; score = earned; incomeAvg = 0; rebuildSeen = -1;
  appear = Array.from({ length: 8 }, (_, i) => i < L.cyl ? 1 : 0);
  startEngine(1);
  $('start-word').textContent = st ? 'to fire it back up' : 'to start the engine';
}

// cold start: the starter cranks for a moment (longer with more cylinders), then it catches and flares
function startEngine(scale) {
  crankLeft = (0.8 + 0.08 * L.cyl) * scale; crankT = 0; econRpm = 0; flare = 0; catchMiss = 0;
  fuelCut = false; boost = 0; blowoff = 0; flutter = 0; gearNo = 0; shiftLeft = 0; hunt = 0; huntGoal = 0;
}

function persist() {
  if (FIXED_SEED) return;
  saved.set('state', { L, money, earned, temp });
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
