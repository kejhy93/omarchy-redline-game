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
const DIM = mix(P.muted, P.foreground, 0.55);       // quiet text that can still be read

// Metal in the light, which comes from the upper left: a gradient across a part from (x0, y0) to (x1, y1), all mixed from one
// colour. "Lit" is the lighter end of the theme and "shade" the darker, whichever of the two is the background.
const LIT = LIGHT ? P.background : P.foreground, SHADE = LIGHT ? P.foreground : P.background;
function shade(c, x0, y0, x1, y1, base) {
  const gradient = c.createLinearGradient(x0, y0, x1, y1);
  for (const [at, colour] of [[0, mix(base, SHADE, 0.2)], [0.3, mix(base, LIT, 0.22)], [0.55, base], [1, mix(base, SHADE, 0.4)]]) gradient.addColorStop(at, colour);
  return gradient;
}
