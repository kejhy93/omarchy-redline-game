'use strict';

// ---- the run: money, fitted parts, wear, know-how, best, and the save ---------------------------
// Every rule about earning, buying, wear and repair, rebuilding and saving, and the only code that writes them to the store. It knows
// nothing of screens, sound or physics: the shop and the settings ask it to act, then show the result.
// `store` is anything with the frame's saved.get / set / remove; a seeded game and the tests hand it a memoryStore().
// Uses the parts catalogue (upgrades.js), the faults (faults.js), the perks (perks.js) and the crew chief's settings (crew.js). Runs without a browser: see tests/run.test.js.

const REBUILD_AT = 1e6;              // run earnings needed to rebuild
const KNOWHOW_BONUS = 0.1;           // extra income per unspent know-how point

const REPAIR_SHARE = 0.75;           // of the money at hand, to repair a fully worn engine; less wear costs less in proportion

// what an explosion leaves: every part a level lower, but always one cylinder to build on
const wreckedLevels = parts => Object.fromEntries(Object.entries(parts).map(([id, level]) => [id, Math.max(id === 'cyl' ? 1 : 0, level - 1)]));

// Whether a saved run has milestones: as it says, and only true counts, so that a damaged value can't heat a save past
// what it was built for. One from before there were any says nothing: it keeps its old numbers until a rebuild, unless it
// is untouched and so has none to keep (opening the game is enough to save one). For a stored save and a save code alike.
const hasMilestones = ({ milestones, parts, money, earned, wear }) => milestones === true || milestones === undefined
  && !money && !earned && !wear && Object.entries(freshLevels()).every(([id, level]) => parts[id] === level);

// every key the run saves
const SAVE_KEYS = ['state', 'knowhow', 'perks', 'crew', 'best', 'rebuilt'];
// when the game was last there, in ms (away.js). A clock and not progress, so it is not among them
const CLOCK_KEY = 'seen';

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
  // `wear` runs from 0 to 1, where the engine has exploded and stays dead until it is repaired.
  // `milestones` says whether this run's parts have theirs (upgrades.js): every run begun here does.
  // `knowhow` is what is left to spend. `perks` holds the level of every perk, by id, and is replaced like `parts`.
  // `crew` holds the crew chief's settings, which outlast the run, and is replaced like `parts`.
  let parts, faults, money, earned, wear, milestones, knowhow, perks, crew, best, rebuilt;

  // the faults in a save, leaving out junk and any the game no longer has
  const knownFaults = ids => Object.freeze(FAULTS.map(f => f.id).filter(id => Array.isArray(ids) && ids.includes(id)));
  function begin() { parts = Object.freeze(freshLevels()); faults = Object.freeze([]); money = 0; earned = 0; wear = 0; milestones = true; }
  function noteBest() { if (earned > (best ?? 0)) { best = earned; store.set('best', best); } }

  // Continues the saved run, or begins one. Returns whether there was one, and the coolant temperature it was saved at.
  function load() {
    begin();
    const state = store.get('state', null);
    if (state) {
      parts = Object.freeze({ ...parts, ...state.L }); faults = knownFaults(state.faults); money = state.money ?? 0; earned = state.earned ?? 0;
      wear = Math.min(1, Math.max(0, Number(state.wear) || 0));
      milestones = hasMilestones({ milestones: state.milestones, parts, money, earned, wear });
    }
    knowhow = store.get('knowhow', 0);
    perks = perkLevels(store.get('perks', null));
    crew = crewSettings(store.get('crew', null));
    best = store.get('best', null);
    rebuilt = store.get('rebuilt', false) === true || knowhow > 0;   // know-how from before the fact was saved
    return { resumed: state !== null, temp: state?.temp };
  }

  // `temp`: the engine's coolant temperature, kept for load(). Leave it out for a cold engine.
  function save(temp) {
    store.set('state', { L: parts, faults, money, earned, wear, milestones, temp });
    store.set('knowhow', knowhow);
    store.set('perks', perks);
    store.set('crew', crew);
    store.set('rebuilt', rebuilt);
    noteBest();
  }

  function earn(dollars) { money += dollars; earned += dollars; }

  // Notes that a fault has shown up, which brings the parts that ease it to the shop. Returns whether it is new to this run.
  function noteFault(id) {
    if (faults.includes(id)) return false;
    faults = Object.freeze([...faults, id]);
    return true;
  }

  // Fits up to `levels` more of a part from the catalogue at once, as many of them as there is money and room for. Returns {}
  // when any are bought, or why none are: { refused: 'maxed' }, { refused: 'locked' } (needs or excludes another part, or fixes
  // a fault it has not had), { refused: 'money', short: dollars for one level }.
  function buy(part, levels = 1) {
    const status = statusOf(part, parts, faults);
    if (status !== 'open') return { refused: status === 'maxed' ? 'maxed' : 'locked' };
    const up = levelsUp(part, parts, levels, money);
    if (!up.levels) return { refused: 'money', short: costOf(part, parts) - money };
    money -= up.cost;
    parts = Object.freeze(up.parts);
    return {};
  }

  // Buys the next level of a perk from the catalogue with know-how. Returns {} when it is bought, or why it is not:
  // { refused: 'maxed' }, { refused: 'locked' } (it follows another perk) or { refused: 'knowhow', short: points }.
  function buyPerk(perk) {
    const status = perkStatus(perk, perks);
    if (status !== 'open') return { refused: status };
    const level = perkLevel(perk, perks), cost = perk.costs[level];
    if (knowhow < cost) return { refused: 'knowhow', short: cost - knowhow };
    knowhow -= cost;
    perks = Object.freeze({ ...perks, [perk.id]: level + 1 });
    return {};
  }

  // Changes some of the crew chief's settings, keeping them sound.
  const setCrew = change => { crew = crewSettings({ ...crew, ...change }); };

  // Wears the engine by a share of a whole one, less what the Tough block perk spares. Returns whether that made it explode, which costs every part a level.
  function wearDown(share) {
    if (wear >= 1) return false;
    wear = Math.min(1, wear + share * perkValue('tough', perks));
    if (wear < 1) return false;
    parts = Object.freeze(wreckedLevels(parts));
    return true;
  }

  const repairCost = () => money * REPAIR_SHARE * wear;
  // Takes all the wear away, whatever it is. It costs a share of the money, so it can always be paid. Returns the price.
  function repair() {
    const cost = repairCost();
    money -= cost; wear = 0;
    return cost;
  }

  // floor(cbrt(earned / 1e5)), corrected against the exact cube thresholds so float error can't land it one off either way
  function rebuildPoints() {
    if (earned < REBUILD_AT) return 0;
    let pts = Math.floor(Math.cbrt(earned / 1e5));
    if (pts > 1e15) return pts;   // so large that ±1 changes nothing: the corrections below would never end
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
    rebuilt = true;
    begin();
    save();
    return pts;
  }

  // Everything a save code carries (savecode.js), as it is this moment. `temp` as for save().
  function snapshot(temp) {
    // only parts in the catalogue: load() keeps whatever else a stored save names, and a code with that is refused
    const known = Object.fromEntries(Object.keys(freshLevels()).map(id => [id, parts[id]]));
    return { parts: known, faults: [...faults], money, earned, wear, milestones, temp, knowhow,
      perks: { ...perks }, crew: { ...crew, groups: [...crew.groups] },
      best: earned > (best ?? 0) ? earned : best, rebuilt };
  }

  // Replaces the run, know-how, perks, crew settings and best with those of a checked snapshot, lower or not, and saves them.
  // The away clock is not part of it: whoever restores restarts that.
  function restore(to) {
    parts = Object.freeze({ ...freshLevels(), ...to.parts }); faults = knownFaults(to.faults);
    money = to.money; earned = to.earned; wear = to.wear; milestones = hasMilestones({ ...to, parts });
    knowhow = to.knowhow; best = to.best;
    perks = perkLevels(to.perks); crew = crewSettings(to.crew);
    rebuilt = to.rebuilt || knowhow > 0;
    if (best === null) store.remove('best'); else store.set('best', best);
    save(to.temp);
  }

  // Loses everything, know-how, perks and best included, and saves that.
  function wipe() {
    knowhow = 0; perks = perkLevels(null); crew = crewSettings(null); best = null; rebuilt = false;
    for (const key of [...SAVE_KEYS, CLOCK_KEY]) store.remove(key);   // first, so a failed write can't bring it back
    begin();
    save();
  }

  load();
  return {
    load, save, snapshot, restore, earn, noteFault, buy, buyPerk, setCrew, wearDown, repair, rebuild, wipe,
    // read from the store each time, as another tab may have been there since; null with no saved run to pay
    get seen() { return store.get('state', null) === null ? null : store.get(CLOCK_KEY, null); },
    stamp(now) { store.set(CLOCK_KEY, now); },
    get parts() { return parts; },
    get faults() { return faults; },
    get money() { return money; },
    get earned() { return earned; },                         // this run, whatever was spent
    get wear() { return wear; },                             // 0 = none, 1 = exploded
    get milestones() { return milestones; },                 // false in a run begun before there were any
    get exploded() { return wear >= 1; },
    get repairCost() { return repairCost(); },               // dollars, for all of the wear
    get knowhow() { return knowhow; },                      // unspent
    get perks() { return perks; },
    get crew() { return crew; },
    get revSeconds() { return perkValue('revTime', perks); }, // how long one press of the REV toggle lasts
    get rebuilt() { return rebuilt; },                      // has ever rebuilt, however much know-how is left
    get bonus() { return 1 + KNOWHOW_BONUS * knowhow; },     // what know-how multiplies income by
    get best() { return best; },                             // the most ever earned in one run, or null
    get rebuildPoints() { return rebuildPoints(); },         // know-how a rebuild would give now
    get rebuildSpan() { return rebuildSpan(); },
  };
}
