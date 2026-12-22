'use strict';

let L = freshLevels(), money = 0, earned = 0, knowhow = FIXED_SEED ? 0 : saved.get('knowhow', 0);
let rpm = 0, temp = 20, throttle = 0, power = 0, income = 0, heatGen = 0, heatOut = 0, torque = 0, derate = 1;
let volume = saved.get('volume', 0.7), rumble = saved.get('rumble', 1);
let crankDeg = 0, flow = 0, fanAngle = 0, turboAngle = 0, clock = 0, saveTimer = 0, alarmTimer = 0;
let confirmUntil = 0, toastUntil = 0, shopTimer = 0, revPointer = false, revButton = false;
let puffs = [], steam = [], appear = [1, 1, 1, 1, 1, 1, 1, 1], lastCycle = [];
let view = null;
let incomeAvg = 0, rebuildSeen = -1;
// engine feel: fuel cut on the rev limiter, turbo boost (0..1), cold-start crank / catch / flare, idle hunting
let econRpm = 0, fuelCut = false, boost = 0, blowoff = 0, crankLeft = 0, crankT = 0, flare = 0, catchMiss = 0;
let hunt = 0, huntGoal = 0, huntTimer = 0;   // smoothed $/s for the rebuild ETA; last rebuild value toasted (-1 = resync quietly)

function stats() {
  // a longer crank flexes more: each extra cylinder costs 6% of the redline, forged crank levels win it back
  const redlineRaw = 1800 + 400 * L.crank, crankLoss = 1 - 0.06 * (L.cyl - 1);
  const redline = Math.round(redlineRaw * crankLoss / 10) * 10;
  const idleRaw = 800 * (1 + 0.1 * L.cam);
  return {
    tqCyl: 12 * (1 + 0.25 * L.bore) * (1 + 0.3 * L.inj) * (1 + 0.6 * L.turbo) * (1 + 0.06 * L.spark) * (1 + 0.06 * L.overlap) * (1 + 0.05 * L.pin),
    redline, redlineRaw, crankLoss, idleRaw, idle: Math.min(redline, idleRaw),
    // four cooling factors grow level by level against four power factors (bore, injectors, turbo, crank RPM)
    K: 0.016 * (1 + 0.35 * L.rad) * (1 + 0.3 * L.fan) * (1 + 0.3 * L.pump) * (1 + 0.3 * L.oil) * (1 + 0.5 * (L.cyl - 1)),
    turboHeat: 0.25 * L.turbo * (1 - 0.2 * L.ic),
    heatRatio: (1 + 0.25 * L.turbo * (1 - 0.2 * L.ic)) * (1 - 0.04 * L.spark) * (1 - 0.08 * L.pin),
    // past DERATE_AT the ECU cuts RPM over cutSpan °C down to cutFloor; a smarter map cuts later and less
    cutSpan: 25 + 10 * L.ecu, cutFloor: 0.08 + 0.1 * L.ecu,
    mult: 1 + 0.1 * knowhow,
  };
}
// the ECU's RPM share at a coolant temperature: full up to DERATE_AT, then down to cutFloor over cutSpan °C
const derateAt = (s, t) => Math.min(1, Math.max(s.cutFloor, 1 - (t - DERATE_AT) / s.cutSpan));
// how many °C one more level of a cooling part would take off where the coolant is settling right now.
// Above the line a cooler engine gets RPM back and makes more heat, so solve T = 20 + heat(derate(T)) / K.
function coolingGain(id) {
  const full = power / Math.max(derate, 0.01);          // the power it would make without the ECU cut
  const settle = () => {
    const s = stats(), heat = full * s.heatRatio * (1 + 0.8 * throttle) / s.K;
    let lo = 20, hi = Math.min(150, 20 + heat);          // T - 20 - heat·derate(T) rises with T: bisect (150 °C cap)
    for (let i = 0; i < 40; i++) { const t = (lo + hi) / 2; if (t - 20 - heat * derateAt(s, t) > 0) hi = t; else lo = t; }
    return lo;
  };
  const now = settle();
  L[id]++; const next = settle(); L[id]--;
  return now - next;
}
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
