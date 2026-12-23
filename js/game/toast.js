'use strict';

// ---- toasts: one short message at a time ---------------------------------------------------------
// toast() shows a message at once, in place of any other. A notice waits its turn, and comes back if a toast cuts it short.
// Runs without a browser: see tests/toast.test.js.

const TOAST_LASTS = 2.6;             // seconds
let notices = [], notice = null;     // the notices waiting, and the one on show

function toast(text) {
  if (notice !== null && clock <= toastUntil) notices.unshift(notice);
  notice = null;
  showToast(text);
}
function showToast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  toastUntil = clock + TOAST_LASTS;
}

const notify = text => { notices.push(text); };
const forgetNotices = () => { notices = []; notice = null; };    // for a new run

// Once per drawn frame: when the message on show has had its time, the next notice follows, or the toast goes away.
function advanceToasts() {
  if (clock <= toastUntil) return;
  notice = notices.shift() ?? null;
  if (notice === null) return $('toast').classList.remove('show');
  showToast(notice);
  sound(330, 0.25, 'triangle', 247, 0.07);
}
