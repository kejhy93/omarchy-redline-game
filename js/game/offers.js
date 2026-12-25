'use strict';

// ---- the shop's offers: what it says about each part right now -----------------------------------
// Worked out from the run and the engine alone; the shop (shop.js) only shows it. Uses the parts catalogue (upgrades.js)
// and fmt(). Runs without a browser: see tests/offers.test.js.

// One offer for every part, in catalogue order:
//   part, status       the part, and where it stands: see statusOf()
//   affordable         it is open, and there is money for it
//   level, price       'Lv 3/5' (empty for a one-off), and '$120' or why there is no price
//   text               what it does, and what it needs, would cool, does now or is still losing to its fault
//   summary            how the list of maxed parts names it
function shopOffers(run, engine) {
  const { parts, faults, money } = run, s = stats(parts);
  return UPGRADES.map(part => {
    const { id, max, name } = part, level = parts[id], status = statusOf(part, parts, faults), cost = costOf(part, parts);
    const counted = max ? `${level}/${max}` : `${level}`;
    return {
      part, status,
      affordable: status === 'open' && money >= cost,
      level: id === 'cyl' || max === 1 ? '' : `Lv ${counted}`,
      price: status === 'open' ? '$' + fmt(cost) : status !== 'maxed' ? status : max === 1 ? 'fitted' : 'max',
      text: offerText(part, status, s, parts, engine),
      summary: id === 'cyl' ? `${level} cylinders` : max === 1 ? name : `${name} ${counted}`,
    };
  });
}

function offerText(part, status, s, parts, engine) {
  if (status === 'excluded') return `Can't fit with the ${excludedBy(part, parts).name.toLowerCase()}`;
  if (status === 'locked') return `Needs ${part.needs}`;
  // parts that ease a fault say what it still takes
  const loss = part.fixes ? engine.losses[part.fixes] ?? 0 : 0;
  if (loss >= 0.005) return `${part.desc} · losing ${Math.round(loss * 100)}% torque now`;
  // parts that carry heat away, or make less of it, say how much cooler the next level would run
  const cools = part.effects && ('cooling' in part.effects || 'intercooling' in part.effects);
  const gain = cools && status === 'open' ? engine.coolingGain(parts, part.id) : 0;
  if (gain >= 0.05) return `${part.desc} · next: -${gain < 10 ? gain.toFixed(1) : Math.round(gain)} °C`;
  // a value to show before the first level: every engine has a cylinder and a camshaft
  return part.now && (parts[part.id] || part.id === 'cam') ? `${part.desc} · ${part.now(s, parts, engine, part)}` : part.desc;
}
