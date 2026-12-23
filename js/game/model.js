'use strict';

// a seeded game replays a round from nothing, so it neither reads nor touches the real save
const run = createRun(FIXED_SEED ? memoryStore() : saved);
const engine = createEngine(random);
let income = 0;
let volume = saved.get('volume', 0.7), rumble = saved.get('rumble', 1);
let crankDeg = 0, flow = 0, fanAngle = 0, turboAngle = 0, clock = 0, saveTimer = 0, alarmTimer = 0;
let confirmUntil = 0, toastUntil = 0, shopTimer = 0, revPointer = false, revButton = false;
let puffs = [], steam = [], appear = [1, 1, 1, 1, 1, 1, 1, 1], lastCycle = [];
let view = null;
let incomeAvg = 0, rebuildSeen = -1;   // smoothed $/s for the rebuild ETA; last rebuild value toasted (-1 = resync quietly)
