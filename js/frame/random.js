'use strict';

// Seeded randomness, so #seed=1 plays the same round on every run.
const FIXED_SEED = launchParam('seed') !== null;
let _seed = Number(launchParam('seed') ?? Date.now()) >>> 0;
function random() {
  _seed = (_seed + 0x6d2b79f5) >>> 0;
  let t = Math.imul(_seed ^ (_seed >>> 15), _seed | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
