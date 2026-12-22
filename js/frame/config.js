'use strict';

// =============================================================================
// SETTINGS — change these.
// NAME namespaces saved data. PALETTE is the desktop's theme, which Game Vibes hands the game
// as it opens; the colours written here only stand in without one, so leave them and take
// every colour in the game from PALETTE.
// =============================================================================
const NAME = 'redline';
const PALETTE = themed({
  mode: 'dark',
  background: '#1a1b26', foreground: '#a9b1d6', accent: '#7aa2f7', muted: '#414868',
  red: '#f7768e', green: '#9ece6a', yellow: '#e0af68', blue: '#7aa2f7', magenta: '#ad8ee6', cyan: '#449dab', orange: '#eb927b',
});
const BEST_IS = 'higher';                 // 'lower' for times and move counts: then only a won round can set it
const formatScore = value => '$' + fmt(value);
const KEY_REPEAT = false;                 // true: a held move key repeats, for cursors on boards and cards

// =============================================================================
// THE FRAME, PART ONE: what the game builds on. Keep it; change only ACTIONS, the camera,
// the lights and the fog. The game may use: renderer, scene, camera, sun, fitCamera, saved,
// FIXED_SEED, random, isHeld, wasPressed, pointer, wasClicked, pick, pickPlane, sound, noise,
// score, best, state, shake, $. Names starting with _ are the frame's alone.
// =============================================================================

// omarchy-games-vibes-launch opens the game as index.html#palette=<the current theme as JSON>, and
// `omarchy agent look page --theme` does the same for another theme. #seed=1 replays the same round.
function launchParam(name) {
  return new URLSearchParams(location.hash.slice(1)).get(name);
}

function themed(fallback) {
  let current = {};
  try { current = JSON.parse(launchParam('palette') ?? '{}'); } catch {}
  const palette = { ...fallback };
  for (const key of Object.keys(fallback)) {
    const value = current[key];
    if (key === 'mode' ? value === 'light' || value === 'dark' : /^#[0-9a-f]{6}$/i.test(value ?? '')) palette[key] = value;
  }
  return palette;
}

for (const [key, value] of Object.entries(PALETTE)) document.documentElement.style.setProperty(`--${key}`, value);
