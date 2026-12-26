'use strict';

// The workshop's perks: the catalogue, and buying them with know-how. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = ['engine.js', 'upgrades.js', 'faults.js', 'perks.js', 'crew.js', 'run.js', 'rev-toggle.js'].map(f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8')).join('\n');
const { createRun, memoryStore, createRevToggle, PERKS, perkStatus, SAVE_KEYS, createPerkConfirm, confirmSetting, CONFIRM_SECONDS } = vm.runInNewContext(
  `${source}\n;({ createRun, memoryStore, createRevToggle, PERKS, perkStatus, SAVE_KEYS, createPerkConfirm, confirmSetting, CONFIRM_SECONDS })`);

const perk = id => PERKS.find(p => p.id === id);
const NONE_AFTER_TOUGH = { awayPay: 0, awayTime: 0, autoRepair: 0, autoCool: 0, autoBuy: 0 };
const plain = value => JSON.parse(JSON.stringify(value));
function runWith(more = {}) {
  const store = memoryStore();
  for (const [key, value] of Object.entries(more)) store.set(key, value);
  return { run: createRun(store), store };
}

test('the perks on sale, their levels and prices', () => {
  assert.deepEqual(plain(PERKS.map(p => [p.id, p.costs, p.values])), [
    ['revTime', [30, 90, 270], [20, 30, 40, 60]],
    ['tough', [40, 120], [1, 0.75, 0.5]],
    ['awayPay', [20, 50, 150, 400], [0, 0.25, 0.5, 0.75, 1]],
    ['awayTime', [50, 150, 400], [2, 4, 8, 12]],
    ['autoRepair', [20], [false, true]],
    ['autoCool', [60], [false, true]],
    ['autoBuy', [200], [false, true]],
  ]);
  for (const p of PERKS) assert.equal(p.values.length, p.costs.length + 1, p.id);
  const toggle = createRevToggle();
  toggle.press();
  assert.equal(toggle.left, PERKS[0].values[0]);
});

test('a save from before the workshop keeps all its know-how to spend, and has no perks', () => {
  const { run } = runWith({ knowhow: 14 });
  assert.deepEqual([run.knowhow, run.bonus.toFixed(1), run.revSeconds], [14, '2.4', 20]);
  assert.deepEqual(plain(run.perks), { revTime: 0, tough: 0, ...NONE_AFTER_TOUGH });
});

test('a perk costs know-how, so income drops, and it lasts through a reload and a rebuild', () => {
  const { run, store } = runWith({ knowhow: 130, state: { earned: 1e6 } });
  assert.deepEqual(plain(run.buyPerk(perk('revTime'))), {});
  assert.deepEqual(plain(run.buyPerk(perk('revTime'))), {});
  assert.deepEqual([run.knowhow, run.bonus, run.revSeconds], [10, 2, 40]);
  run.save();
  const next = createRun(store);
  assert.deepEqual([next.knowhow, next.revSeconds], [10, 40]);
  assert.equal(next.rebuild(), 2);                            // the run's own worth: what was spent is not earned again
  assert.deepEqual([next.knowhow, next.revSeconds], [12, 40]);
  assert.equal(next.rebuild(), 0);
});

test('a refused perk says why and changes nothing', () => {
  const poor = runWith({ knowhow: 25 }).run;
  assert.deepEqual(plain(poor.buyPerk(perk('revTime'))), { refused: 'knowhow', short: 5 });
  assert.deepEqual([poor.knowhow, poor.perks.revTime], [25, 0]);
  const full = runWith({ knowhow: 1000, perks: { tough: 2 } }).run;
  assert.deepEqual(plain(full.buyPerk(perk('tough'))), { refused: 'maxed' });
  assert.equal(full.knowhow, 1000);
});

test('a perk can follow another', () => {
  const later = { id: 'later', costs: [5], values: [false, true], needs: { id: 'tough', level: 2 } };
  const { run } = runWith({ knowhow: 200 });
  assert.deepEqual(plain(run.buyPerk(later)), { refused: 'locked' });
  run.buyPerk(perk('tough')); run.buyPerk(perk('tough'));
  assert.deepEqual(plain(run.buyPerk(later)), {});
  assert.equal(perkStatus(later, run.perks), 'maxed');
  assert.equal(run.knowhow, 35);
});

test('Tough block: the levels add up, to half the wear', () => {
  for (const [tough, wear] of [[0, 0.4], [1, 0.3], [2, 0.2]]) {
    const { run } = runWith({ perks: { tough } });
    run.wearDown(0.4);
    assert.ok(Math.abs(run.wear - wear) < 1e-12, `level ${tough}: ${run.wear}`);
  }
});

test('buying Tough block leaves the wear there is, and slows what comes after', () => {
  const { run } = runWith({ knowhow: 40 });
  run.wearDown(0.5);
  run.buyPerk(perk('tough'));
  assert.equal(run.wear, 0.5);
  run.wearDown(0.4);
  assert.ok(Math.abs(run.wear - 0.8) < 1e-12);
});

test('a wipe takes the perks, and every key the run saves', () => {
  const { run, store } = runWith({ knowhow: 100, perks: { revTime: 1 }, state: { earned: 5 } });
  run.save();
  for (const key of SAVE_KEYS) assert.notEqual(store.get(key, 'missing'), 'missing', key);
  run.wipe();
  for (const r of [run, createRun(store)]) assert.deepEqual([r.knowhow, r.revSeconds, r.perks.revTime], [0, 20, 0]);
});

test('junk perks in a save are dropped or held within their levels', () => {
  for (const [perks, levels] of [['junk', [0, 0]], [null, [0, 0]], [{ revTime: 9, tough: -1, gone: 3 }, [3, 0]], [{ revTime: 1.7, tough: 'x' }, [1, 0]]]) {
    const { run } = runWith({ perks });
    assert.deepEqual(plain(run.perks), { revTime: levels[0], tough: levels[1], ...NONE_AFTER_TOUGH });
  }
});

test('a second press on the same perk and level confirms, within the time allowed', () => {
  const confirm = createPerkConfirm();
  assert.equal(CONFIRM_SECONDS, 3);
  assert.equal(confirm.press('tough', 0, 10), false);
  assert.equal(confirm.waits('tough', 0, 12.9), true);
  assert.equal(confirm.press('tough', 0, 12.9), true);
  assert.equal(confirm.waits('tough', 0, 12.9), false);       // spent: the next press starts over
  assert.equal(confirm.press('tough', 0, 13), false);
  assert.equal(confirm.press('tough', 0, 16), false);         // too late, so it is a first press again
  assert.equal(confirm.press('tough', 0, 17), true);
});

test('another perk, another level or a drop forgets the first press', () => {
  const confirm = createPerkConfirm();
  confirm.press('tough', 0, 0);
  assert.equal(confirm.press('revTime', 0, 1), false);
  assert.equal(confirm.press('tough', 0, 1), false);
  assert.equal(confirm.press('tough', 1, 1), false);
  assert.equal(confirm.drop(), true);
  assert.equal(confirm.drop(), false);
  assert.equal(confirm.press('tough', 1, 1), false);
});

test('confirming is on unless it was saved as off, and it is not part of the run', () => {
  assert.deepEqual([undefined, null, true, 'off', 0, false].map(confirmSetting), [true, true, true, true, true, false]);
  assert.equal(SAVE_KEYS.includes('confirmPerks'), false);
  const { run, store } = runWith({ confirmPerks: false, knowhow: 5 });
  run.wipe();
  assert.equal(store.get('confirmPerks', true), false);
});

test('a clock set back does not stretch the wait', () => {
  const confirm = createPerkConfirm();
  confirm.press('tough', 0, 1000);
  assert.equal(confirm.waits('tough', 0, 400), false);
  assert.equal(confirm.press('tough', 0, 400), false);        // a first press again
});
