'use strict';

// Toasts and notices, and how a fault is announced. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '../js/game', f), 'utf8');
// the page, as far as these need it: one element, a clock moved by hand, and an engine that only has losses
const STUBS = `let clock = 1, toastUntil = 0;
  const el = { textContent: '', shown: false, classList: { add() { el.shown = true; }, remove() { el.shown = false; } } };
  const $ = () => el, sound = () => {}, engine = { losses: {} };`;
const FAULTS = `const FAULTS = [{ id: 'a', notice: 'A is failing' }, { id: 'b', notice: 'B is failing' }];
  const CURES = { a: [{ name: 'Part A' }], b: [{ name: 'Part B' }] }, FAULT_SHOWS_AT = 0.01;
  const noted = [], run = { noteFault: id => !noted.includes(id) && !!noted.push(id) };`;
const page = () => vm.runInNewContext(`${STUBS}\n${FAULTS}\n${read('toast.js')}\n${read('simulation.js')}
  ;({ toast, notify, forgetNotices, noticeFaults, engine, noted, wait: seconds => { clock += seconds; advanceToasts(); }, showing: () => el.shown ? el.textContent : null })`);

const A = 'A is failing · new in the shop: part a', B = 'B is failing · new in the shop: part b';

test('notices are shown one after the other, then the toast goes away', () => {
  const { notify, wait, showing } = page();
  notify('one'); notify('two');
  const seen = [0.1, 2, 1, 2, 1].map(seconds => { wait(seconds); return showing(); });
  assert.deepEqual(seen, ['one', 'one', 'two', 'two', null]);
});

test('a toast shows at once, and a notice it cuts short comes back', () => {
  const { notify, toast, wait, showing } = page();
  notify('notice'); wait(0.1); wait(1);
  toast('Need $5 more'); toast('Need $4 more');
  assert.equal(showing(), 'Need $4 more');
  wait(2.7);
  assert.equal(showing(), 'notice');
  wait(2.7);
  assert.equal(showing(), null);
});

test('faults are noted at once, whatever toast is showing, and each is announced', () => {
  const { engine, noted, noticeFaults, toast, wait, showing } = page();
  toast('Need $5 more');
  engine.losses = { a: 0.02, b: 0.02 };
  noticeFaults();
  assert.deepEqual([...noted], ['a', 'b']);
  assert.equal(showing(), 'Need $5 more');
  wait(2.7); assert.equal(showing(), A);
  noticeFaults();                                            // still failing, but no news
  wait(2.7); assert.equal(showing(), B);
  wait(2.7); assert.equal(showing(), null);
});

test('a loss too small to show, or none yet, is not announced', () => {
  const { engine, noted, noticeFaults } = page();
  noticeFaults();
  engine.losses = { a: 0.009, b: 0 };
  noticeFaults();
  assert.deepEqual([...noted], []);
});

test('a new run forgets the notices of the last one', () => {
  const { notify, forgetNotices, toast, wait, showing } = page();
  notify('on show'); notify('waiting'); wait(0.1);
  forgetNotices(); toast('Rebuilt');
  wait(2.7);
  assert.equal(showing(), null);
});

test('forgetting one kind of notice leaves the others, waiting or cut short', () => {
  const { notify, forgetNotices, toast, wait, showing } = page();
  notify('worn', 'wear'); notify('new in the shop'); notify('more worn', 'wear'); wait(0.1);
  forgetNotices('wear'); toast('Repaired');                 // the first warning is on show
  wait(2.7); assert.equal(showing(), 'new in the shop');
  forgetNotices('wear'); toast('Every part lost a level');  // now another kind is, and it comes back
  wait(2.7); assert.equal(showing(), 'new in the shop');
  wait(2.7); assert.equal(showing(), null);
});
