'use strict';

let L = freshLevels(), money = 0, earned = 0, knowhow = FIXED_SEED ? 0 : saved.get('knowhow', 0);
const engine = createEngine(random);
let income = 0;
let volume = saved.get('volume', 0.7), rumble = saved.get('rumble', 1);
let crankDeg = 0, flow = 0, fanAngle = 0, turboAngle = 0, clock = 0, saveTimer = 0, alarmTimer = 0;
let confirmUntil = 0, toastUntil = 0, shopTimer = 0, revPointer = false, revButton = false;
let puffs = [], steam = [], appear = [1, 1, 1, 1, 1, 1, 1, 1], lastCycle = [];
let view = null;
let incomeAvg = 0, rebuildSeen = -1;   // smoothed $/s for the rebuild ETA; last rebuild value toasted (-1 = resync quietly)

// every know-how point adds 10% to all income, forever
const knowhowBonus = () => 1 + 0.1 * knowhow;
// floor(cbrt(earned / 1e5)), corrected against the exact cube thresholds so float error can't land it one off either way
function rebuildPoints() {
  if (earned < REBUILD_AT) return 0;
  let pts = Math.floor(Math.cbrt(earned / 1e5));
  while ((pts + 1) ** 3 * 1e5 <= earned) pts++;
  while (pts ** 3 * 1e5 > earned) pts--;
  return pts;
}
// earned-this-run thresholds around the current rebuild value: [where this value began, where the next one lands]
function rebuildSpan() {
  const pts = rebuildPoints();
  return pts ? [Math.max(REBUILD_AT, pts ** 3 * 1e5), (pts + 1) ** 3 * 1e5] : [0, REBUILD_AT];
}
