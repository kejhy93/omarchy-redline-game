'use strict';

// a seeded game replays a round from nothing, so it neither reads nor touches the real save
const run = createRun(FIXED_SEED ? memoryStore() : saved);
const engine = createEngine(random);
let income = 0;
let volume = saved.get('volume', 0.7), rumble = saved.get('rumble', 1);
const motion = createMotion(Math.random);
let clock = 0, saveTimer = 0, alarmTimer = 0;
let confirmUntil = 0, toastUntil = 0, shopTimer = 0, revPointer = false, revButton = false;
let view = null;
let incomeAvg = 0, rebuildSeen = -1;   // smoothed $/s for the rebuild ETA; last rebuild value toasted (-1 = resync quietly)
