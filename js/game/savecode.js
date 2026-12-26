'use strict';

// ---- the save code: a run, know-how and best as text, to back up or move to another browser -------
// The same text goes on the clipboard and into the file. It comes from outside the game, so reading one trusts nothing:
// every field is checked, and a code is either taken whole or refused. Uses the parts catalogue (upgrades.js), the
// faults (faults.js) and TEMP_MAX (engine.js). Runs without a browser: see tests/savecode.test.js.

const SAVE_VERSION = 1;              // raise it when a part's max goes up or a saved value changes its meaning
const CODE_PREFIX = 'REDLINE:';
const CODE_LIMIT = 100000;           // characters: far more than any save needs
const LEVEL_LIMIT = 10000;           // for a part with no max: no money a number can hold buys that many levels

// why a code is refused, thrown by the checks: 'junk', 'newer' (made by a later version) or 'big'
const refuse = reason => { throw { reason }; };
const need = (ok, value) => ok ? value : refuse('junk');
const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const amount = v => need(Number.isFinite(v) && v >= 0, v);

function checkParts(value) {
  need(isRecord(value));
  const parts = freshLevels();
  for (const [id, level] of Object.entries(value)) {
    const part = UPGRADES.find(u => u.id === id);
    if (!part) refuse('newer');
    parts[id] = need(Number.isInteger(level) && level >= (id === 'cyl' ? 1 : 0) && level <= (part.max ?? LEVEL_LIMIT), level);
  }
  return need(!UPGRADES.some(u => parts[u.id] && excludedBy(u, parts)), parts);
}

function checkFaults(value) {
  need(Array.isArray(value) && value.every(id => typeof id === 'string'));
  if (value.some(id => !FAULTS.some(f => f.id === id))) refuse('newer');
  return value;
}

// Everything a code carries, by the name run.snapshot() and run.restore() give it. `check` returns the value or refuses
// it; `missing` is what a code from before the field gets. A new saved value needs a line here and in those two.
// A field or part that is ever retired must still be accepted here, and dropped, so that old codes keep working.
const SAVE_FIELDS = {
  parts: { check: checkParts, missing: () => freshLevels() },
  faults: { check: checkFaults, missing: () => [] },
  money: { check: amount, missing: () => 0 },
  earned: { check: amount, missing: () => 0 },                                   // this run
  wear: { check: v => need(amount(v) <= 1, v), missing: () => 0 },
  temp: { check: v => need(amount(v) <= TEMP_MAX, v), missing: () => undefined },  // coolant °C; none for a cold engine
  knowhow: { check: v => need(Number.isInteger(v) && v >= 0, v), missing: () => 0 },
  best: { check: v => v === null ? v : amount(v), missing: () => null },
  rebuilt: { check: v => need(typeof v === 'boolean', v), missing: () => false },
};

// `save`: run.snapshot()
const encodeSave = save => CODE_PREFIX + btoa(JSON.stringify({ version: SAVE_VERSION, ...save }));

// { save } for run.restore(), or { refused: why }
function decodeSave(text) {
  try {
    if (text.length > CODE_LIMIT) refuse('big');
    const code = text.replace(/\s+/g, '');                  // a code may have been wrapped on its way here
    need(code.startsWith(CODE_PREFIX));
    const data = JSON.parse(atob(code.slice(CODE_PREFIX.length)));
    need(isRecord(data) && Number.isInteger(data.version) && data.version >= 1);
    if (data.version > SAVE_VERSION) refuse('newer');
    // a field this version doesn't know would be lost, so it counts as newer too
    if (Object.keys(data).some(key => key !== 'version' && !Object.hasOwn(SAVE_FIELDS, key))) refuse('newer');
    return { save: Object.fromEntries(Object.entries(SAVE_FIELDS).map(([name, { check, missing }]) =>
      [name, Object.hasOwn(data, name) ? check(data[name]) : missing()])) };
  } catch (error) {
    return { refused: error?.reason ?? 'junk' };
  }
}
