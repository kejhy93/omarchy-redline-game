'use strict';

// The save code: what it carries, and what it refuses. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['engine.js', 'upgrades.js', 'faults.js', 'run.js', 'savecode.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createRun, memoryStore, encodeSave, decodeSave, freshLevels, SAVE_FIELDS, SAVE_VERSION, CODE_LIMIT, UPGRADES } = vm.runInNewContext(
  `${source}\n;({ createRun, memoryStore, encodeSave, decodeSave, freshLevels, SAVE_FIELDS, SAVE_VERSION, CODE_LIMIT, UPGRADES })`, { btoa, atob });

const plain = value => JSON.parse(JSON.stringify(value));
// the envelope written out again here, so that a change to it can't pass unnoticed
function sealed(body, version = SAVE_VERSION) {
  let hash = 0x811c9dc5;
  for (const c of `${version}:${body}`) hash = Math.imul(hash ^ c.charCodeAt(0), 0x01000193);
  return `REDLINE:${version}:${body}:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}
const codeOf = (data, version) => sealed(btoa(typeof data === 'string' ? data : JSON.stringify(data)), version);
const read = (data, version) => plain(decodeSave(codeOf(data, version)));
function runWith(entries) {
  const store = memoryStore();
  for (const [key, value] of Object.entries(entries)) store.set(key, value);
  return { run: createRun(store), store };
}
const late = () => runWith({
  state: { L: { ...freshLevels(), cyl: 16, bore: 300, turbo: 40, crank: 90, throttle: 1, gbox: 60 }, faults: ['knock', 'float'],
    money: 1.234567890123456e50, earned: 8.9e90, wear: 0.4375, temp: 97.25 },
  knowhow: 4e29, best: 1e100, rebuilt: true,
});

test('a code carries the run, know-how and best over exactly, however large', () => {
  const { run } = late(), sent = run.snapshot(97.25);
  const { save, refused } = decodeSave(encodeSave(sent));
  assert.equal(refused, undefined);
  const other = runWith({ state: { money: 5, earned: 1e20 }, knowhow: 0, best: 1e20 });
  other.run.restore(save);
  assert.deepEqual(plain(other.run.snapshot(97.25)), plain(sent));
  const reloaded = createRun(other.store);                       // and it is saved, not only held
  assert.deepEqual(plain(reloaded.snapshot(reloaded.load().temp)), plain(sent));
});

test('earnings far past any real run still leave a game that runs', () => {
  const { run } = runWith({ state: { earned: 1.7e308 } });                       // once looped for ever
  assert.ok(Number.isFinite(run.rebuildPoints) && run.rebuildSpan.length === 2);
});

test('the code is of the run as it is now, not as it was last saved', () => {
  const { run } = runWith({});
  run.earn(500);
  const { save } = decodeSave(encodeSave(run.snapshot()));
  assert.deepEqual([save.money, save.earned, save.best], [500, 500, 500]);
});

test('a part the game no longer has stays out of the code', () => {
  const { run } = runWith({ state: { L: { nitrous: 2, bore: 1 } } });
  const { save } = decodeSave(encodeSave(run.snapshot()));
  assert.deepEqual([save.parts.bore, 'nitrous' in save.parts], [1, false]);
});

test('importing replaces a higher best and know-how, down to none, and leaves settings alone', () => {
  const { run, store } = runWith({ knowhow: 50, best: 1e12, rebuilt: true, volume: 0.2 });
  run.restore(decodeSave(encodeSave(createRun(memoryStore()).snapshot())).save);
  assert.deepEqual([run.knowhow, run.best, run.rebuilt, store.get('best', null), store.get('volume', null)], [0, null, false, null, 0.2]);
});

test('the fields of a code are exactly what a run hands out, so none is forgotten', () => {
  assert.deepEqual(Object.keys(createRun(memoryStore()).snapshot()), Object.keys(SAVE_FIELDS));
});

test('a blown engine travels as blown', () => {
  const { run } = runWith({ state: { wear: 1, money: 100 } });
  const other = createRun(memoryStore());
  other.restore(decodeSave(encodeSave(run.snapshot())).save);
  assert.equal(other.exploded, true);
});

test('a code wrapped over lines still reads, and an older one gets the defaults', () => {
  const code = encodeSave(late().run.snapshot()), lines = code.replace(/.{20}/g, '$&\n');
  for (const pasted of [`\uFEFF  ${lines.replace(/\n/g, '\r\n')}\n`, `\`\`\`\n${code}\n\`\`\``, `> ${lines.replace(/\n/g, '\n> ')}`, code.replace(/.{7}/g, '$&\u200B\u2060')]) {
    assert.equal(decodeSave(pasted).refused, undefined, pasted.slice(0, 40));
  }
  const { save } = read({ money: 3 });
  assert.deepEqual([save.money, save.parts.cyl, save.knowhow, save.best, save.faults], [3, 1, 0, null, []]);
});

test('a code from a newer version is refused as newer', () => {
  for (const data of [{ perks: {} }, { parts: { nitrous: 1 } }, { faults: ['rodknock'] }]) {
    assert.deepEqual(read(data), { refused: 'newer' }, JSON.stringify(data));
  }
  // known by the envelope alone, whatever a later version puts in the body
  assert.deepEqual(plain(decodeSave(sealed('~a-new-encoding~', SAVE_VERSION + 1))), { refused: 'newer' });
});

test('a damaged code says so: never "newer", never a different save', () => {
  const code = encodeSave(createRun(memoryStore()).snapshot());
  const others = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=:';
  for (let i = 0; i < code.length; i++) {
    for (const c of others) {
      if (c === code[i]) continue;
      const { refused } = decodeSave(code.slice(0, i) + c + code.slice(i + 1));
      assert.equal(refused, i < 'REDLINE:'.length ? 'junk' : 'damaged', `${c} at ${i}`);
    }
  }
  for (let length = 'REDLINE:'.length; length < code.length; length++) assert.equal(decodeSave(code.slice(0, length)).refused, 'damaged', `cut to ${length}`);
});

test('a code from the first version of the format still reads', () => {
  const kept = 'REDLINE:1:eyJtb25leSI6MTIsImVhcm5lZCI6MzQsImtub3dob3ciOjV9:';
  const code = sealed(kept.split(':')[2], 1);
  assert.equal(code, kept + '6698bf47');
  const { save } = plain(decodeSave(code));
  assert.deepEqual([save.money, save.earned, save.knowhow], [12, 34, 5]);
});

test('the game never refuses its own export, however far a run has gone', () => {
  const { run } = runWith({});
  run.restore(decodeSave(codeOf({ money: 1e100, earned: 1e100, best: 1e100, knowhow: 1e30 })).save);
  run.rebuild();                                                // know-how now past its ceiling
  run.earn(Infinity);
  const { save, refused } = decodeSave(encodeSave(run.snapshot()));
  assert.equal(refused, undefined);
  assert.deepEqual([save.money, save.earned, save.best, save.knowhow], [1e100, 1e100, 1e100, 1e30]);
});

test('junk is refused', () => {
  const excluded = [['crank', 'fly'], ['turbo', 'sc']].map(([a, b]) => ({ parts: { [a]: 1, [b]: 1 } }));
  const bad = [...excluded,
    { parts: null }, { parts: [1] }, { parts: { cyl: 0 } }, { parts: { cyl: 17 } }, { parts: { bore: 1.5 } }, { parts: { bore: -1 } },
    { parts: { bore: '3' } }, { parts: { bore: 1e9 } }, { parts: { comp: 4 } },
    { faults: 'knock' }, { faults: [1] }, { money: -1 }, { money: null }, { money: '9' }, { earned: -0.1 }, { wear: 1.01 }, { wear: -1 },
    { temp: 151 }, { temp: null }, { knowhow: 1.5 }, { knowhow: -2 }, { best: -1 }, { best: 'a lot' }, { rebuilt: 1 },
    { knowhow: 1e31 }, { knowhow: 1e307 }, { money: 1e101 }, { earned: 1.7e308 }, { best: 1e101 },
  ];
  for (const data of bad) assert.deepEqual(read(data), { refused: 'junk' }, JSON.stringify(data));
  const texts = ['', 'hello', '<img src=x onerror=alert(1)>', codeOf('not json'), codeOf('null'), codeOf('[]'), codeOf('{"money":1e999}'), sealed('%%%')];
  for (const text of texts) assert.deepEqual(plain(decodeSave(text)), { refused: 'junk' }, text);
  assert.deepEqual(plain(decodeSave('x'.repeat(CODE_LIMIT + 1))), { refused: 'big' });
});

test('prototype keys are refused and pollute nothing', () => {
  for (const json of ['{"__proto__":{"money":5}}', '{"constructor":1}',
    '{"parts":{"__proto__":{"cyl":9}}}', '{"parts":{"toString":1}}']) {
    assert.equal(decodeSave(codeOf(json)).refused, 'newer', json);
  }
  assert.equal({}.money, undefined);
});

test('every part at its last level makes a code that reads back', () => {
  const parts = freshLevels();
  for (const u of UPGRADES) if (!(u.excludes && parts[u.excludes])) parts[u.id] = u.max ?? 3000;
  assert.deepEqual(read({ parts }).save.parts, plain(parts));
});
