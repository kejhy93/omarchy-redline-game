'use strict';

// ---- the shop's offers: what it says about each part right now -----------------------------------
// Worked out from the run and the engine alone; the shop (shop.js) only shows it. Uses the parts catalogue (upgrades.js),
// payback() (idle.js), fmt() and fmtTime(). Runs without a browser: see tests/offers.test.js.

const NEXT_PER_GROUP = 2;            // the most locked parts each group shows

// The ids of the locked parts that are next in line: in each group the first few that are one step away, meaning that
// buying what is open now would unlock them.
function nextInLine(parts, faults) {
  const reachable = { ...parts }, shown = {}, next = new Set();
  for (const u of UPGRADES) if (statusOf(u, parts, faults) === 'open') reachable[u.id] = u.max ?? Infinity;
  for (const u of UPGRADES) {
    if (statusOf(u, parts, faults) !== 'locked' || !u.unlock(reachable) || (shown[u.group] ?? 0) >= NEXT_PER_GROUP) continue;
    shown[u.group] = (shown[u.group] ?? 0) + 1;
    next.add(u.id);
  }
  return next;
}
// Whether the shop has a row for a part. An excluded one can't be had this run, so it has none. A locked part that is
// fitted all the same (an explosion took what it needed) keeps its row.
const isListed = (u, status, parts, next) => status === 'open' || status === 'maxed' || status === 'locked' && (parts[u.id] > 0 || next.has(u.id));

// One offer for every part, in catalogue order:
//   part, status       the part, and where it stands: see statusOf()
//   listed             whether the shop has a row for it: see isListed()
//   affordable         it is open, and there is money for it
//   level, price       'Lv 3/5' (empty for a one-off), and '$120' or why there is no price
//   text               what it does, and what it needs, would cool, does now or is still losing to its fault
//   figure             what the next level adds to idle income, or null: see figureFor()
//   summary            how the list of maxed parts names it
function shopOffers(run, engine) {
  const { parts, faults, money } = run, s = stats(parts), next = nextInLine(parts, faults), figures = figuresFor(parts, run.bonus);
  return UPGRADES.map(part => {
    const { id, max, name } = part, level = parts[id], status = statusOf(part, parts, faults), cost = costOf(part, parts);
    const counted = max ? `${level}/${max}` : `${level}`;
    return {
      part, status,
      listed: isListed(part, status, parts, next),
      affordable: status === 'open' && money >= cost,
      level: id === 'cyl' || max === 1 ? '' : `Lv ${counted}`,
      price: status === 'open' ? '$' + fmt(cost) : status !== 'maxed' ? status : max === 1 ? 'fitted' : 'max',
      text: offerText(part, status, s, parts, engine),
      figure: status === 'open' ? figures.of(part) : null,
      summary: id === 'cyl' ? `${level} cylinders` : max === 1 ? name : `${name} ${counted}`,
    };
  });
}

// The figure that leads an open part's line, as { text, tone }: '+$1.2K/s · 40s' ('gain'), '+$1.2K/s overheats' ('hot')
// or '-$3.00/s' ('loss').
function figureFor(part, parts, bonus) {
  const change = payback(part, parts, bonus);
  if (!change) return null;
  const { gain, overheats, seconds } = change, amount = `$${fmt(Math.abs(gain))}/s`;
  if (gain < 0) return { text: `-${amount}`, tone: 'loss' };
  if (overheats) return { text: `+${amount} overheats`, tone: 'hot' };
  return { text: `+${amount} · ${fmtTime(seconds)}`, tone: 'gain' };
}

// The figures move only with the fitted parts (replaced, never changed) and know-how, and the shop asks many times a
// second, so each is worked out once for the two.
let figured = null;
function figuresFor(parts, bonus) {
  if (figured?.parts !== parts || figured.bonus !== bonus) {
    const kept = new Map();
    const of = part => {
      if (!kept.has(part)) kept.set(part, figureFor(part, parts, bonus));
      return kept.get(part);
    };
    figured = { parts, bonus, of };
  }
  return figured;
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
