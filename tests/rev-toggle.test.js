'use strict';

// The REV toggle's timer. Run every test with: node --test tests/*.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/game/rev-toggle.js'), 'utf8');
const { createRevToggle } = vm.runInNewContext(`${source}\n;({ createRevToggle })`);

test('one press keeps REV on for 20 seconds', () => {
  const toggle = createRevToggle();
  assert.equal(toggle.on, false);
  assert.equal(toggle.press(), true);
  toggle.advance(19.9);
  assert.equal(toggle.on, true);
  toggle.advance(0.2);
  assert.deepEqual([toggle.on, toggle.left], [false, 0]);
});

test('a second press switches it off, and it can be pressed again at once', () => {
  const toggle = createRevToggle();
  toggle.press();
  assert.equal(toggle.press(), false);
  assert.equal(toggle.left, 0);
  assert.equal(toggle.press(), true);
  assert.equal(toggle.left, 20);
});

test('it can be switched off, and pressed for longer', () => {
  const toggle = createRevToggle();
  toggle.press(35);
  assert.equal(toggle.left, 35);
  toggle.off();
  assert.equal(toggle.on, false);
});
