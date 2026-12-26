'use strict';

// ---- away: what the engine earns while the game is hidden, closed or asleep ----------------------
// Away pay is the idle income (idle.js) times the share the Away pay perk gives, for as long as the time-away perk covers.
// The run keeps the time the game was last there; this measures the gap since, and pays it once. Uses the run (run.js),
// idle.js, the perks (perks.js) and format.js. Runs without a browser: see tests/away.test.js.

const AWAY_GAP = 30;                 // seconds without a frame that mean the computer slept: no slow frame takes this long
const AWAY_SUMMARY_AFTER = 300;      // seconds away before the player is told about it
const AWAY_STAMP_EVERY = 1;          // seconds between notes that the game is still there

// Pays the run for the time since it was last there, and notes that it is there at `now` (ms, as Date.now()). Returns null
// when there is nothing to measure (no time noted, junk, a clock set back, or a blown engine), else { seconds: away,
// paid: the seconds of it that are paid for, dollars, temp: the coolant temperature idle settles at }.
function collectAway(run, now) {
  const seen = run.seen;
  run.stamp(now);                    // first, so the same time is never paid twice
  if (!Number.isFinite(seen) || seen <= 0 || seen >= now || run.exploded) return null;
  const seconds = (now - seen) / 1000, share = perkValue('awayPay', run.perks);
  const paid = share ? Math.min(seconds, perkValue('awayTime', run.perks) * 3600) : 0;
  const { income, temp } = settleIdle(run.parts, run.bonus, run.milestones), dollars = income * share * paid;
  if (dollars > 0) run.earn(dollars);
  return { seconds, paid, dollars, temp };
}

// What to tell the player, or null for an absence too short or unpaid to be worth a message.
function awaySummary({ seconds, paid, dollars }) {
  if (seconds < AWAY_SUMMARY_AFTER || !(dollars > 0)) return null;
  const time = s => fmtTime(Math.min(s, 8639999));   // past 100 days fmtTime gives up
  return `Away ${time(seconds)}${paid < seconds ? `, paid for ${time(paid)}` : ''}: +$${fmt(dollars)}`;
}

// Follows the page between there and away, and calls `back` with what collectAway() found on each return. Times are in ms.
// Until open() it does nothing, so a game that never pays just never opens it.
function createAwayClock(run, back) {
  let away = false, ticked = null, stamped = 0;

  function note(now) { run.stamp(now); stamped = now; }
  function collect(now) {
    const found = collectAway(run, now);
    ticked = stamped = now;
    if (found) back(found);
  }
  // every frame while the game is there; a long gap since the last one means it was not
  function tick(now) {
    if (ticked === null || away) return;
    if (now - ticked > AWAY_GAP * 1000) return collect(now);
    ticked = now;
    if (Math.abs(now - stamped) >= AWAY_STAMP_EVERY * 1000) note(now);
  }

  return {
    tick,
    // the page has loaded. One that loads hidden stays away until it is shown.
    open(now, hidden) { if (hidden) { away = true; ticked = now; } else collect(now); },
    // hidden or closing. Only the first of the two counts: a hidden page that closes later has been away since it was hidden.
    leave(now) {
      if (ticked === null || away) return;
      tick(now);                     // a sleep that no frame has seen yet
      note(now);
      away = true;
    },
    comeBack(now) { if (away) { away = false; collect(now); } },
    // forgets the time until `now`, for a save that did not come from this game's own past (an import)
    restart(now) { note(now); if (ticked !== null) ticked = now; },
  };
}
