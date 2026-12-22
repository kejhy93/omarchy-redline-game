'use strict';

// ---- colours: everything from PALETTE --------------------------------------------------------
const _rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
function mix(a, b, t) {
  const x = _rgb(a), y = _rgb(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * Math.min(1, Math.max(0, t))).toString(16).padStart(2, '0')).join('');
}
function rgba(hex, a) { const [r, g, b] = _rgb(hex); return `rgba(${r},${g},${b},${a})`; }
const P = PALETTE;
const LIGHT = P.mode === 'light';
