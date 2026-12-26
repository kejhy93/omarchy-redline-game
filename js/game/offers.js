'use strict';

// ---- the shop's offers: what it says about each part right now -----------------------------------
// Worked out from the run and the engine alone; the shop (shop.js) only shows it. Uses the parts catalogue (upgrades.js),
// payback() and crossingTemp() (idle.js), fmt() and fmtTime(). Runs without a browser: see tests/offers.test.js.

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

const BUY_STEPS = [1, 10, 100, Infinity];          // the levels one press can ask for; Infinity is Max
const stepName = step => step === Infinity ? 'MAX' : `×${step}`;
const nextStep = step => BUY_STEPS[(BUY_STEPS.indexOf(step) + 1) % BUY_STEPS.length];
// What a press buys now at this step: as much of it as the money and the part's maximum allow. With money for none of it,
// one level, so there is a price to show.
function batchOf(part, parts, money, step) {
  const batch = levelsUp(part, parts, step, money);
  return batch.levels ? batch : levelsUp(part, parts, 1);
}
// The levels to ask the run for. `shown` is what the part's row says, so that money earned since it was drawn can't add to
// it; Shift asks for Max instead. Bulk buying comes with the first rebuild.
const levelsAsked = (run, step, shift, shown = 1) => !run.rebuilt ? 1 : shift && step !== Infinity ? Infinity : shown;

// One offer for every part, in catalogue order. `step` is the one chosen on the switch, which counts after a rebuild.
//   part, status       the part, and where it stands: see statusOf()
//   listed             whether the shop has a row for it: see isListed()
//   affordable         it is open, and there is money for it
//   levels, count      how many levels a press buys now (1 if it can't pay for any), and '×7' to say so in bulk, or empty
//   level, price       'Lv 3/5' (empty for a one-off), and '$120', the price of those levels, or why there is no price
//   text               what it does, and what it needs, would cool, does now or is still losing to its fault
//   figure             what those levels do to idle income and heat, or null: see figureFor(). The text is about them too
//   milestone          the line about the part's next milestone, as { text, reached }, or null: see milestoneFor()
//   summary            how the list of maxed parts names it
function shopOffers(run, engine, step = 1) {
  const bulk = run.rebuilt ? step : 1, { parts, faults, money, milestones } = run, s = stats(parts, milestones), next = nextInLine(parts, faults), figures = figuresFor(parts, run.bonus, milestones);
  return UPGRADES.map(part => {
    const { id, max, name } = part, level = parts[id], status = statusOf(part, parts, faults);
    const { levels, cost } = status === 'open' ? batchOf(part, parts, money, bulk) : { levels: 1, cost: Infinity };
    const counted = max ? `${level}/${max}` : `${level}`;
    return {
      part, status,
      listed: isListed(part, status, parts, next),
      affordable: status === 'open' && money >= cost,
      levels,
      count: status === 'open' && bulk > 1 && max !== 1 ? `×${levels}` : '',
      level: id === 'cyl' || max === 1 ? '' : `Lv ${counted}`,
      price: status === 'open' ? '$' + fmt(cost) : status !== 'maxed' ? status : max === 1 ? 'fitted' : 'max',
      text: offerText(part, status, s, parts, engine, levels),
      figure: status === 'open' ? figures.of(part, levels) : null,
      milestone: status === 'open' ? milestoneFor(part, level, levels, milestones) : null,
      summary: id === 'cyl' ? `${level} cylinders` : max === 1 ? name : `${name} ${counted}`,
    };
  });
}

// What the row says about milestones: the next one, or with `reached` the one that `levels` more would get to, and what
// all those it passes give together. Null for a part with none left. In a run that has none yet, when they start.
function milestoneFor(part, level, levels, milestones) {
  if (part.milestones && !milestones) return { text: 'milestones after a rebuild', reached: false };
  const next = nextMilestone(part, level);
  if (next === null) return null;
  const passed = milestonesReached(part, level + levels) - milestonesReached(part, level), reached = passed > 0;
  const at = reached ? part.milestones.levels[milestonesReached(part, level) + passed - 1] : next;
  const gain = milestoneText(part, passed || 1).split(' ')[0];             // the figure is said by the line above
  return { text: `${reached ? 'reaches' : 'next milestone at'} Lv ${at}: ${gain}`, reached };
}

// The figure that leads an open part's line, as { text, tone }: '+$1.2K/s · 40s' ('gain'), '+$1.2K/s overheats' ('hot')
// or '-$3.00/s' ('loss'). When the levels would take idle over the hot line, the warning and the temperature it would settle at
// come first: 'overheats 111°, +$1.2K/s', or alone where there is no change in income to tell ('cross'). It is that terse so
// that all of it fits on the narrowest row.
function figureFor(part, parts, bonus, levels, milestones) {
  const change = payback(part, parts, bonus, levels, milestones);
  const crossing = !change || change.overheats ? crossingTemp(part, parts, levels, milestones) : null;
  const amount = change && `${change.gain < 0 ? '-' : '+'}$${fmt(Math.abs(change.gain))}/s`;
  // rounded up, so that it never reads as the hot line itself
  if (crossing !== null) return { text: [`overheats ${Math.ceil(crossing)}°`, amount].filter(Boolean).join(', '), tone: 'cross' };
  if (!change) return null;
  if (change.gain < 0) return { text: amount, tone: 'loss' };
  if (change.overheats) return { text: `${amount} overheats`, tone: 'hot' };
  return { text: `${amount} · ${fmtTime(change.seconds)}`, tone: 'gain' };
}

// The figures move only with the fitted parts (replaced, never changed), know-how and the run's milestones, and the shop asks many times a
// second, so each is worked out once for the two, and again when the levels a press buys change.
let figured = null;
function figuresFor(parts, bonus, milestones) {
  if (figured?.parts !== parts || figured.bonus !== bonus || figured.milestones !== milestones) {
    const kept = new Map();
    const of = (part, levels) => {
      let known = kept.get(part);
      if (known?.levels !== levels) kept.set(part, known = { levels, figure: figureFor(part, parts, bonus, levels, milestones) });
      return known.figure;
    };
    figured = { parts, bonus, milestones, of };
  }
  return figured;
}

function offerText(part, status, s, parts, engine, levels) {
  if (status === 'excluded') return `Can't fit with the ${excludedBy(part, parts).name.toLowerCase()}`;
  if (status === 'locked') return `Needs ${part.needs}`;
  const desc = descFor(part, parts, levels);
  // parts that ease a fault say what it still takes
  const loss = part.fixes ? engine.losses[part.fixes] ?? 0 : 0;
  if (loss >= 0.005) return `${desc} · losing ${Math.round(loss * 100)}% torque now`;
  // parts that carry heat away, or make less of it, say how much cooler the next level would run
  const cools = part.effects && ('cooling' in part.effects || 'intercooling' in part.effects);
  const gain = cools && status === 'open' ? engine.coolingGain(parts, part.id, levels) : 0;
  if (gain >= 0.05) return `${desc} · next${levels > 1 ? ` ${levels}` : ''}: -${gain < 10 ? gain.toFixed(1) : Math.round(gain)} °C`;
  // a value to show before the first level: every engine has a cylinder and a camshaft
  return part.now && (parts[part.id] || part.id === 'cam') ? `${desc} · ${part.now(s, parts, engine, part)}` : desc;
}
