'use strict';

// ---- the crew chief: repairing, cooling and buying by itself -------------------------------------
// The settings the player chose, and what the crew chief does with them while the game steps. Each job needs its perk
// (perks.js) and its switch. It repairs and buys through the run, by the same rules as the player. Uses the parts catalogue
// (upgrades.js) and hotLine() (engine.js). Runs without a browser: see tests/crew.test.js.

const REPAIR_AT = 0.5;                                      // the wear that calls for a repair, until the player picks another
const REPAIR_AT_MIN = 0.1, REPAIR_AT_MAX = 0.9;
const COOL_EVERY = 5, BUY_EVERY = 0.25;                     // seconds between two levels bought by itself
const COOLERS = ['rad', 'fan', 'oil', 'pump', 'ic'];        // the parts auto-cooling may buy
const WEAR_PIECE = 0.05;                                    // of a whole engine: a long step wears in pieces no bigger than this

// the settings in a save: anything missing or damaged falls back to how it starts
function crewSettings(saved) {
  const on = value => value !== false, at = saved?.repairAt, groups = saved?.groups;
  return Object.freeze({
    repair: on(saved?.repair), cool: on(saved?.cool), buy: on(saved?.buy),
    repairAt: Number.isFinite(at) ? Math.min(REPAIR_AT_MAX, Math.max(REPAIR_AT_MIN, at)) : REPAIR_AT,
    groups: Object.freeze(GROUPS.map(g => g.id).filter(id => Array.isArray(groups) && groups.includes(id))),
  });
}

// whether auto-buy may ever buy this part: never a cylinder, nor one of a pair that shuts the other out
const autoBuys = part => part.id !== 'cyl' && !part.excludes;

// the cheapest part to buy now among those `wanted` picks, or undefined
function cheapestOpen(run, wanted) {
  const { parts, faults } = run;
  return UPGRADES.filter(u => wanted(u) && statusOf(u, parts, faults) === 'open')
    .sort((a, b) => costOf(a, parts) - costOf(b, parts))[0];
}

function createCrewChief() {
  let coolWait = 0, buyWait = 0;
  const does = (run, perk, job) => run.perks[perk] > 0 && run.crew[job];
  const repairs = run => does(run, 'autoRepair', 'repair');

  // Wears the engine by a share of a whole one, repairing on the way as soon as the wear calls for it. A blown engine is
  // left to the player. Returns whether it exploded.
  function wear(run, share) {
    if (!repairs(run)) return run.wearDown(share);
    const mend = () => { if (!run.exploded && run.wear >= run.crew.repairAt) run.repair(); };
    let left = share;
    do {
      mend();                                               // first: the wear may already be close to the end
      if (run.wearDown(Math.min(left, WEAR_PIECE))) return true;
      left -= WEAR_PIECE;
    } while (left > 0);
    mend();
    return false;
  }

  // Buys what is due after dt more seconds of running at this coolant temperature. Returns the parts bought, usually none.
  function step(dt, run, temp) {
    coolWait = Math.max(0, coolWait - dt); buyWait = Math.max(0, buyWait - dt);
    const bought = [];
    if (run.exploded) return bought;
    const buy = part => !!part && !run.buy(part).refused && !!bought.push(part);
    // cooling first, so that it gets the money when both are due
    if (!coolWait && does(run, 'autoCool', 'cool') && temp >= hotLine(run.parts) && buy(cheapestOpen(run, u => COOLERS.includes(u.id)))) coolWait = COOL_EVERY;
    if (!buyWait && does(run, 'autoBuy', 'buy')
      && buy(cheapestOpen(run, u => autoBuys(u) && run.crew.groups.includes(u.group)))) buyWait = BUY_EVERY;
    return bought;
  }

  return { wear, step, repairs };
}
