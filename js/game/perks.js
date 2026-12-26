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
