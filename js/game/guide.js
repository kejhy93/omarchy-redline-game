'use strict';

// ---- the guide: one line saying what to do next, for a player who has not rebuilt yet --------------
// Worked out from the run and the engine alone; draw.js only shows it, and the switch in Settings turns it off or on.
// Uses the parts catalogue (upgrades.js), REV_BONUS (income.js), the run's rebuild rules (run.js) and fmt(). Runs
// without a browser: see tests/guide.test.js.

const GUIDE_HOT = 5, GUIDE_COOLED = 10;    // °C under the hot line where the cooling line comes, and where it goes again
const GUIDE_WAIT_FOR = 10;                 // know-how from which a first rebuild is suggested

// The steps in order, each the part it asks for and when it counts as done. The first one not done is shown, so a player
// in the middle of a run is never asked for something they have.
const GUIDE_STEPS = [
  { part: 'bore', done: p => p.bore >= 1 || p.cyl >= 2, text: u => `Buy a wider bore (${u.key}): more torque means more dollars` },
  { part: 'cyl', done: p => p.cyl >= 2, text: (u, p) => `Save $${fmt(costOf(u, p))} for a second cylinder (${u.key}): a big step up` },
  { part: 'cam', done: p => p.cam >= 1 || p.throttle >= 1, text: u => `Fit a sport camshaft (${u.key}): it opens the throttle pedal` },
  { part: 'throttle', done: p => p.throttle >= 1, text: u => `Fit the throttle pedal (${u.key}) to rev, and to open the gearbox` },
  { part: 'gbox', done: p => p.gbox >= 1, text: u => `Hold REV for ×${REV_BONUS} pay, let go before it runs hot. Next: gearbox (${u.key})` },
];

// The switch. `pref` is what the player chose, saved with the settings: false = off, true = on even after a rebuild,
// null = no choice, so the guide lasts until the first rebuild.
const guideOn = (pref, rebuilt) => pref === true || pref !== false && !rebuilt;
// what to save when the switch is pressed
const guidePress = (pref, rebuilt) => guideOn(pref, rebuilt) ? false : rebuilt ? true : null;

function createGuide() {
  let hot = false;                          // the cooling line is up
  const key = id => UPGRADES.find(u => u.id === id).key;
  return {
    line(run, engine) {
      const { parts, rebuildPoints: pts } = run, line = hotLine(parts);
      hot = engine.temp >= line - (hot ? GUIDE_COOLED : GUIDE_HOT);
      if (run.exploded) return `The engine blew up: press ${REPAIR_KEY} to repair it`;
      if (hot) return engine.revving ? `Nearly too hot: stop revving, or add cooling (${key('rad')})`
        : `The coolant nears the red: add cooling, such as a radiator core (${key('rad')})`;
      if (pts) {
        if (run.rebuilt) return `Rebuild is open: +${pts} know-how (press R twice)`;
        return pts < GUIDE_WAIT_FOR ? `Rebuild is open (+${pts}). Waiting pays: build on to about +${GUIDE_WAIT_FOR}`
          : `Time to rebuild: +${pts} know-how for good (press R twice)`;
      }
      const step = GUIDE_STEPS.find(s => !s.done(parts));
      if (!step) return `Build on: rebuild opens at $${fmt(REBUILD_AT)} earned this run`;
      return step.text(UPGRADES.find(u => u.id === step.part), parts);
    },
  };
}
