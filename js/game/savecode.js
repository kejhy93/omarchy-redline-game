'use strict';

// ---- the save code: a run, know-how and best as text, to back up or move to another browser -------
// The same text goes on the clipboard and into the file: REDLINE:<version>:<body>:<checksum>. Every version of the game
// must keep that envelope, so that an older one can tell a damaged code from a newer one; only the body (today base64 of
// JSON) may change with the version, and never to hold a colon, a space, a backtick or '>'. A code comes from outside the
// game, so reading one trusts nothing: every field is checked, and a code is either taken whole or refused. Uses the parts catalogue (upgrades.js), the
// faults (faults.js) and TEMP_MAX (engine.js). Runs without a browser: see tests/savecode.test.js.

const SAVE_VERSION = 1;              // raise it when a part's max goes up or a saved value changes its meaning
const CODE_PREFIX = 'REDLINE:';
const CODE_SHAPE = /^REDLINE:([1-9]\d*):([^:]*):([0-9a-f]{8})$/;   // version, body, checksum
// what chat apps add around a pasted code: line breaks, invisible spaces, backticks and '>' quoting
const CODE_NOISE = /[\s\u200B-\u200D\u2060`>]+/g;
const CODE_LIMIT = 100000;           // characters: far more than any save needs
const LEVEL_LIMIT = 10000;           // for a part with no max: no money a number can hold buys that many levels
// Ceilings no real run comes near (a run earns about 1e32 at the very most), low enough that nothing overflows from them.
// The game's own export is held to them, so it is never refused.
const MAX_AMOUNT = 1e100;            // dollars
const MAX_KNOWHOW = 1e30;

// FNV-1a: any one changed character changes it. It catches damage, not cheating.
function checksum(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

// why a code is refused, thrown by the checks: 'junk', 'damaged', 'newer' (made by a later version) or 'big'
const refuse = reason => { throw { reason }; };
const need = (ok, value) => ok ? value : refuse('junk');
const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const amount = v => need(Number.isFinite(v) && v >= 0, v);
const dollars = v => need(amount(v) <= MAX_AMOUNT, v);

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
// it; `missing` is what a code from before the field gets; `cap` is the most an export writes, for a number with a
// ceiling. A new saved value needs a line here and in those two.
// A field or part that is ever retired must still be accepted here, and dropped, so that old codes keep working.
const SAVE_FIELDS = {
  parts: { check: checkParts, missing: () => freshLevels() },
  faults: { check: checkFaults, missing: () => [] },
  money: { check: dollars, missing: () => 0, cap: MAX_AMOUNT },
  earned: { check: dollars, missing: () => 0, cap: MAX_AMOUNT },                  // this run
  wear: { check: v => need(amount(v) <= 1, v), missing: () => 0 },
  temp: { check: v => need(amount(v) <= TEMP_MAX, v), missing: () => undefined },  // coolant °C; none for a cold engine
  knowhow: { check: v => need(Number.isInteger(v) && v >= 0 && v <= MAX_KNOWHOW, v), missing: () => 0, cap: MAX_KNOWHOW },
  best: { check: v => v === null ? v : dollars(v), missing: () => null, cap: MAX_AMOUNT },
  rebuilt: { check: v => need(typeof v === 'boolean', v), missing: () => false },
};

// `save`: run.snapshot()
function encodeSave(save) {
  const held = Object.entries(save).map(([name, value]) => {
    const cap = SAVE_FIELDS[name]?.cap;
    return [name, cap !== undefined && value !== null ? Math.min(value, cap) : value];
  });
  const sealed = `${SAVE_VERSION}:${btoa(JSON.stringify(Object.fromEntries(held)))}`;
  return `${CODE_PREFIX}${sealed}:${checksum(sealed)}`;
}

// { save } for run.restore(), or { refused: why }
function decodeSave(text) {
  try {
    if (text.length > CODE_LIMIT) refuse('big');
    const code = text.replace(CODE_NOISE, '');
    need(code.startsWith(CODE_PREFIX));
    const [, version, body, sum] = CODE_SHAPE.exec(code) ?? refuse('damaged');
    if (checksum(`${version}:${body}`) !== sum) refuse('damaged');
    if (Number(version) > SAVE_VERSION) refuse('newer');
    const data = JSON.parse(atob(body));
    need(isRecord(data));
    // a field this version doesn't know would be lost, so it counts as newer too
    if (Object.keys(data).some(key => !Object.hasOwn(SAVE_FIELDS, key))) refuse('newer');
    return { save: Object.fromEntries(Object.entries(SAVE_FIELDS).map(([name, { check, missing }]) =>
      [name, Object.hasOwn(data, name) ? check(data[name]) : missing()])) };
  } catch (error) {
    return { refused: error?.reason ?? 'junk' };
  }
}
