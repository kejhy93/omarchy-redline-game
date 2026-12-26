'use strict';

// ---- the workshop's perks: what know-how buys ---------------------------------------------------
// The catalogue and where each perk stands. The run holds the levels bought and spends the know-how; the panel
// (workshop.js) only shows it. Runs without a browser: see tests/perks.test.js.

// `costs`: the know-how each level costs, so there are as many levels as prices. `values`: what the perk gives at each level,
// starting with what there is without it. `effect` says a value to the player. A perk that can only follow another has
// `needs: { id, level }`, and that one comes before it here. The panel's number keys go by this order.
const PERKS = [
  { id: 'revTime', name: 'Longer REV toggle', costs: [30, 90, 270], values: [20, 30, 40, 60], effect: s => `REV on for ${s} s` },
  // the share of the wear that still builds up
  { id: 'tough', name: 'Tough block', costs: [40, 120], values: [1, 0.75, 0.5], effect: share => `wear ${Math.round((1 - share) * 100)}% slower` },
  // the share of idle income paid while away, and for how many hours at most (away.js)
  { id: 'awayPay', name: 'Away pay', costs: [20, 50, 150, 400], values: [0, 0.25, 0.5, 0.75, 1], effect: share => share === 0.25 ? '25% idle $, 2 h away' : `${share * 100}% idle $ while away` },
  { id: 'awayTime', name: 'Longer away pay', costs: [50, 150, 400], values: [2, 4, 8, 12], effect: h => `paid for up to ${h} h away`, needs: { id: 'awayPay' } },
  // the crew chief's jobs, each off or on: see crew.js
  { id: 'autoRepair', name: 'Auto-repair', costs: [20], values: [false, true], effect: () => 'repairs by itself' },
  { id: 'autoCool', name: 'Auto-cooling', costs: [60], values: [false, true], effect: () => 'buys cooling when hot', needs: { id: 'autoRepair' } },
  { id: 'autoBuy', name: 'Auto-buy', costs: [200], values: [false, true], effect: () => 'buys ticked groups', needs: { id: 'autoCool' } },
];

// the level of every perk in a save, leaving out junk and any the game no longer has
const perkLevels = saved => Object.freeze(Object.fromEntries(PERKS.map(({ id, costs }) =>
  [id, Math.min(costs.length, Math.max(0, Math.floor(Number(saved?.[id]) || 0)))])));

const perkLevel = (perk, levels) => levels[perk.id] ?? 0;
// what the perk with this id gives at the levels bought
const perkValue = (id, levels) => { const perk = PERKS.find(p => p.id === id); return perk.values[perkLevel(perk, levels)]; };
// 'maxed', 'locked' (the perk it follows is not bought far enough), or 'open': its next level can be bought
function perkStatus(perk, levels) {
  if (perkLevel(perk, levels) >= perk.costs.length) return 'maxed';
  return perk.needs && (levels[perk.needs.id] ?? 0) < (perk.needs.level ?? 1) ? 'locked' : 'open';
}

// Buying a perk takes a second press, unless the player has switched that off in Settings.
const CONFIRM_SECONDS = 3;           // how long the first press waits for the second, as for a rebuild
// the switch as it was saved: on, unless it was saved as off
const confirmSetting = stored => stored !== false;
// The first press, waiting for its second. It stands for one level of one perk. `now` is in seconds of real time, not the
// game's clock, which stands still while the tab is hidden or the computer sleeps.
function createPerkConfirm() {
  let armed = null;
  const waits = (id, level, now) => armed !== null && armed.id === id && armed.level === level && now >= armed.at && now < armed.at + CONFIRM_SECONDS;
  return {
    // Returns whether this press is the second one. If not, it is now the first, and any other is forgotten.
    press(id, level, now) {
      const second = waits(id, level, now);
      armed = second ? null : { id, level, at: now };
      return second;
    },
    waits,
    // Forgets the first press. Returns whether there was one.
    drop() { const was = armed !== null; armed = null; return was; },
  };
}
