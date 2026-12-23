'use strict';

// ---- the run: money, fitted parts, know-how, best, and the save ---------------------------------
// Every rule about earning, buying, rebuilding and saving, and the only code that writes them to the store. It knows
// nothing of screens, sound or physics: the shop and the settings ask it to act, then show the result.
// `store` is anything with the frame's saved.get / set / remove; a seeded game and the tests hand it a memoryStore().
// Uses the parts catalogue (upgrades.js) and the faults (faults.js). Runs without a browser: see tests/run.test.js.

const REBUILD_AT = 1e6;              // run earnings needed to rebuild
const KNOWHOW_BONUS = 0.1;           // extra income per know-how point, forever

// a save that lasts as long as the page
function memoryStore() {
  const kept = new Map();
  return {
    get: (key, fallback) => kept.has(key) ? JSON.parse(kept.get(key)) ?? fallback : fallback,
    set: (key, value) => { kept.set(key, JSON.stringify(value)); },
    remove: key => { kept.delete(key); },
  };
}

function createRun(store) {
  // `parts` holds the level of every part, by id. It is replaced, never changed, so nobody can fit a part but buy().
  // `faults` holds the ids of the faults this run has had, and is replaced the same way.
  let parts, faults, money, earned, knowhow, best;

  // the faults in a save, leaving out junk and any the game no longer has
  const knownFaults = ids => Object.freeze(FAULTS.map(f => f.id).filter(id => Array.isArray(ids) && ids.includes(id)));
  function begin() { parts = Object.freeze(freshLevels()); faults = Object.freeze([]); money = 0; earned = 0; }
  function noteBest() { if (earned > (best ?? 0)) { best = earned; store.set('best', best); } }

  // Continues the saved run, or begins one. Returns whether there was one, and the coolant temperature it was saved at.
  function load() {
    begin();
    const state = store.get('state', null);
    if (state) { parts = Object.freeze({ ...parts, ...state.L }); faults = knownFaults(state.faults); money = state.money ?? 0; earned = state.earned ?? 0; }
    knowhow = store.get('knowhow', 0);
    best = store.get('best', null);
    return { resumed: state !== null, temp: state?.temp };
  }

  // `temp`: the engine's coolant temperature, kept for load(). Leave it out for a cold engine.
  function save(temp) {
    store.set('state', { L: parts, faults, money, earned, temp });
    store.set('knowhow', knowhow);
    noteBest();
  }

  function earn(dollars) { money += dollars; earned += dollars; }

  // Notes that a fault has shown up, which brings the parts that ease it to the shop. Returns whether it is new to this run.
  function noteFault(id) {
    if (faults.includes(id)) return false;
    faults = Object.freeze([...faults, id]);
    return true;
  }

  // Fits one more level of a part from the catalogue. Returns {} when it is bought, or why not:
  // { refused: 'maxed' }, { refused: 'locked' } (needs or excludes another part, or fixes a fault it has not had), { refused: 'money', short: dollars }.
  function buy(part) {
    const status = statusOf(part, parts, faults);
    if (status !== 'open') return { refused: status === 'maxed' ? 'maxed' : 'locked' };
    const cost = costOf(part, parts);
    if (money < cost) return { refused: 'money', short: cost - money };
    money -= cost;
    parts = Object.freeze({ ...parts, [part.id]: parts[part.id] + 1 });
    return {};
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

  // Trades the run for know-how, begins a new one and saves. Returns the points gained: 0 if it is too early.
  function rebuild() {
    const pts = rebuildPoints();
    if (!pts) return 0;
    noteBest();
    knowhow += pts;
    begin();
    save();
    return pts;
  }

  // Loses everything, know-how and best included, and saves that.
  function wipe() {
    knowhow = 0; best = null;
    for (const key of ['state', 'knowhow', 'best']) store.remove(key);   // first, so a failed write can't bring it back
    begin();
    save();
  }

  load();
  return {
    load, save, earn, noteFault, buy, rebuild, wipe,
    get parts() { return parts; },
    get faults() { return faults; },
    get money() { return money; },
    get earned() { return earned; },                         // this run, whatever was spent
    get knowhow() { return knowhow; },
    get bonus() { return 1 + KNOWHOW_BONUS * knowhow; },     // what know-how multiplies income by
    get best() { return best; },                             // the most ever earned in one run, or null
    get rebuildPoints() { return rebuildPoints(); },         // know-how a rebuild would give now
    get rebuildSpan() { return rebuildSpan(); },
  };
}
