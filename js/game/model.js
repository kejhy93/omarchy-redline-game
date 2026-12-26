'use strict';

// a seeded game replays a round from nothing, so it neither reads nor touches the real save
const run = createRun(FIXED_SEED ? memoryStore() : saved);
const engine = createEngine(random);
const income = createIncome();
const revToggle = createRevToggle();
const guide = createGuide();
let guidePref = saved.get('guide', null);             // the guide's switch: see guideOn()
let volume = saved.get('volume', 0.7), rumble = saved.get('rumble', 1);
let confirmPerks = confirmSetting(saved.get('confirmPerks', true));   // the player's, like the sound settings: not part of the run
const motion = createMotion(Math.random);
let clock = 0, saveTimer = 0, alarmTimer = 0;
let confirmUntil = 0, toastUntil = 0, shopTimer = 0, revPointer = false, revButton = false;
let view = null;
let rebuildSeen = -1;   // last rebuild value toasted (-1 = resync quietly)
