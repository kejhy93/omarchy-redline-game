'use strict';

function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  toastUntil = clock + 2.6;
}
