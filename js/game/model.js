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
let econRpm = 0, fuelCut = false, boost = 0, blowoff = 0, flutter = 0, crankLeft = 0, crankT = 0, flare = 0, catchMiss = 0;
let hunt = 0, huntGoal = 0, huntTimer = 0;
// gearbox: engaged gear (0 = neutral), seconds left in the current shift, shifts so far (the sound counts them)
let gearNo = 0, shiftLeft = 0, shifts = 0;   // smoothed $/s for the rebuild ETA; last rebuild value toasted (-1 = resync quietly)

function stats(parts) {
  // a longer crank flexes more: each extra cylinder costs 6% of the redline, forged crank (or light flywheel) levels win it back
  const redlineRaw = 1800 + 400 * parts.crank + 350 * parts.fly, crankLoss = 1 - 0.06 * (parts.cyl - 1);
  const redline = Math.round(redlineRaw * crankLoss / 10) * 10;
  const idleRaw = 800 * (1 + 0.1 * parts.cam);
  // boost heat: the turbo (hotter with a wastegate) or the supercharger, cooled by the intercooler
  const turboHeat = (0.25 * parts.turbo * (1 + 0.1 * parts.wg) + 0.3 * parts.sc) * (1 - 0.2 * parts.ic);
  return {
    tqCyl: 12 * (1 + 0.25 * parts.bore) * (1 + 0.3 * parts.inj) * (1 + 0.6 * parts.turbo * (1 + 0.15 * parts.wg)) * (1 + 0.45 * parts.sc)
      * (1 + 0.06 * parts.spark) * (1 + 0.06 * parts.overlap) * (1 + 0.05 * parts.pin) * (1 + 0.08 * parts.comp)
      * (1 + 0.04 * parts.cai) * (1 + 0.15 * parts.itb)
      * (1 + 0.06 * parts.hdr) * (1 + 0.05 * parts.muf) * (1 + 0.08 * parts.pipes) * (1 + 0.06 * parts.cat) * (1 + 0.04 * parts.mounts),
    redline, redlineRaw, crankLoss, idleRaw, idle: Math.min(redline, idleRaw),
    // a forged crank adds flywheel mass, a light flywheel takes it away: how slowly the RPM answers
    inertia: (1 + parts.crank * 0.04 + (parts.cyl - 1) * 0.05) / (1 + 0.15 * parts.fly),
    // four cooling factors grow level by level against four power factors (bore, injectors, turbo, crank RPM)
    K: 0.016 * (1 + 0.35 * parts.rad) * (1 + 0.3 * parts.fan) * (1 + 0.3 * parts.pump) * (1 + 0.3 * parts.oil) * (1 + 0.5 * (parts.cyl - 1)),
    turboHeat,
    heatRatio: (1 + turboHeat) * (1 - 0.04 * parts.spark) * (1 - 0.08 * parts.pin) * (1 + 0.06 * parts.comp) * (1 - 0.05 * parts.cai) * (1 + 0.05 * parts.cat),
    // past the hot line the ECU cuts RPM over cutSpan °C down to cutFloor; a smarter map cuts later and less
    hot: hotLine(parts), cutSpan: 25 + 10 * parts.ecu, cutFloor: 0.08 + 0.1 * parts.ecu,
  };
}
// torque at the crank: the pedal adds load; velocity stacks only pull near the redline; a light flywheel idles rough
function torqueAt(parts, s, thr, r) {
  return s.tqCyl * parts.cyl * (1 + 0.3 * thr) * (1 + 0.06 * parts.stack * Math.min(1, r / s.redline)) * (1 - (parts.fly ? 0.03 : 0) * (1 - thr));
}
// the ECU's RPM share at a coolant temperature: full up to the hot line, then down to cutFloor over cutSpan °C
const derateAt = (s, t) => Math.min(1, Math.max(s.cutFloor, 1 - (t - s.hot) / s.cutSpan));
// how many °C one more level of a cooling part would take off where the coolant is settling right now.
// Above the line a cooler engine gets RPM back and makes more heat, so solve T = 20 + heat(derate(T)) / K.
function coolingGain(parts, id) {
  const full = power / Math.max(derate, 0.01);          // the power it would make without the ECU cut
  const settle = fitted => {
    const s = stats(fitted), heat = full * s.heatRatio * (1 + 0.8 * throttle) / s.K;
    let lo = 20, hi = Math.min(150, 20 + heat);          // T - 20 - heat·derate(T) rises with T: bisect (150 °C cap)
    for (let i = 0; i < 40; i++) { const t = (lo + hi) / 2; if (t - 20 - heat * derateAt(s, t) > 0) hi = t; else lo = t; }
    return lo;
  };
  return settle(parts) - settle({ ...parts, [id]: parts[id] + 1 });
}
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
