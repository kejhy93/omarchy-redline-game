'use strict';

// each part's hotkey becomes a buy action
for (const u of UPGRADES) ACTIONS[`buy_${u.id}`] = hotkeyCodes(u);

// wear as a whole percentage, which only says 0 for none at all and 100 for an exploded engine
const wearText = wear => `${wear < 1 ? Math.min(99, Math.ceil(wear * 100)) : 100}%`;

const shopRows = {}, groupHeads = {};    // the page's row for each part and heading for each group, by id
const fadeFrom = {};                     // when each part was maxed, by id: its row fades out from then
const forgetFades = () => { for (const id in fadeFrom) delete fadeFrom[id]; };

let buyStep = 1;                         // chosen on the switch: it lasts as long as the page
const shownLevels = {};                  // the levels each part's row offers right now, by id
const shiftedBuys = {};                  // whether Shift was down at the last press of each part's hotkey, by id
addEventListener('keydown', event => {
  const u = !event.repeat && UPGRADES.find(x => hotkeyCodes(x).includes(event.code));
  if (u) shiftedBuys[u.id] = event.shiftKey;
});

function setBuyStep(step) {
  if (!run.rebuilt || state !== 'playing') return;
  buyStep = step;
  refreshShop();                         // the rows must say what the next press buys
}

const milestoneNews = (u, reached, passed) => `${u.name} Lv ${u.milestones.levels[reached - 1]} milestone: ${milestoneText(u, passed)}`;
const milestoneFanfare = () => [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => sound(f, 0.25, 'square', f, 0.05), i * 60));

const FANFARE_APART_MS = 1000;
let crewFanfareAt = -Infinity;
// Says which milestones the crew chief's purchases reached: `bought` is what it bought just now, `before` the levels until
// then. The latest message replaces the one before, and fanfares are kept apart, so that they don't pile up.
function announceCrewMilestones(bought, before) {
  for (const u of bought) {
    const reached = milestonesReached(u, run.parts[u.id], run.milestones), passed = reached - milestonesReached(u, before[u.id], run.milestones);
    if (!passed) continue;
    toast(milestoneNews(u, reached, passed));
    if (performance.now() - crewFanfareAt < FANFARE_APART_MS) continue;
    crewFanfareAt = performance.now();
    milestoneFanfare();
  }
}

function buy(index, shift = false) {
  const u = UPGRADES[index];
  if (!u || state !== 'playing') return;
  const before = run.parts, { refused, short } = run.buy(u, levelsAsked(run, buyStep, shift, shownLevels[u.id])), L = run.parts;
  if (refused === 'maxed') return; // maxed rows are hidden, so their hotkeys stay silent
  if (refused === 'locked' && !isListed(u, statusOf(u, L, run.faults), L, nextInLine(L, run.faults))) return;   // no row, no sound
  if (refused === 'locked') return sound(140, 0.12, 'square', 110, 0.05);
  if (refused === 'money') { sound(160, 0.1, 'square', 130, 0.05); return toast(`Need $${fmt(short)} more`); }
  if (isMaxed(u, L)) fadeFrom[u.id] = performance.now(); // show "max"/"fitted" for a beat, then fold the row away
  const row = shopRows[u.id];
  row.classList.add('bump'); setTimeout(() => row.classList.remove('bump'), 90);
  noise(0.08, 0.15, 3000);
  const reached = milestonesReached(u, L[u.id], run.milestones), passed = reached - milestonesReached(u, before[u.id], run.milestones);
  const fittedFirst = u.excludes && !before[u.id];
  if (passed) {
    // one message and one fanfare, however many milestones the press passed
    const at = u.milestones.levels[reached - 1];
    // fitting one of a pair still says that the other is gone, in fewer words so that it fits
    toast(fittedFirst ? `${u.name} Lv ${at}: ${milestoneText(u, passed)} · no ${UPGRADES.find(x => x.id === u.excludes).name.toLowerCase()} this run` : milestoneNews(u, reached, passed));
    milestoneFanfare();
  } else if (u.id === 'cyl') {
    const added = L.cyl - before.cyl, loss = redlineLost(before.cyl) - redlineLost(L.cyl);
    const news = before.cyl <= INLINE_MAX && L.cyl > INLINE_MAX ? `Two banks now: a V${L.cyl}`
      : added > 1 ? `${added} cylinders bolted on, ${L.cyl} in all` : `Cylinder ${L.cyl} bolted on`;
    toast(`${news} · redline ${pct(loss)}, per-piston parts cost more`);
    [330, 415, 494, 660].forEach((f, i) => setTimeout(() => sound(f, 0.3, 'triangle', f, 0.07), i * 70));
  } else if (fittedFirst) {
    toast(`${u.name} fitted · no ${UPGRADES.find(x => x.id === u.excludes).name.toLowerCase()} this run`);
    sound(520, 0.15, 'triangle', 780, 0.07);
  } else if (u.id === 'throttle') {
    toast(`Throttle fitted: hold REV or Space, or press ' for ${run.revSeconds} s`);
    sound(440, 0.2, 'triangle', 880, 0.08);
  } else sound(620 + Math.min(L[u.id], 40) * 12, 0.08, 'triangle', 990, 0.07);
  persist();
  refreshShop();
}

// ---- the shop ---------------------------------------------------------------------------------
function buildShop() {
  const shop = $('shop');
  shop.innerHTML = '';
  const bulk = document.createElement('div');
  bulk.id = 'bulk';
  bulk.innerHTML = '<span class="k" title="The key left of 1">`</span>';
  for (const step of BUY_STEPS) {
    const button = document.createElement('button');
    button.textContent = stepName(step);
    button.onclick = () => setBuyStep(step);
    bulk.append(button);
  }
  shop.append(bulk);
  for (const g of GROUPS) {
    const h = groupHeads[g.id] = document.createElement('h2');
    h.textContent = g.name;
    h.style.setProperty('--g', `var(--${g.color})`);
    shop.append(h);
    UPGRADES.forEach((u, i) => {
      if (u.group !== g.id) return;
      const row = shopRows[u.id] = document.createElement('button');
      row.className = 'row' + (u.max === 1 ? ' once' : '');
      row.style.setProperty('--g', `var(--${g.color})`);
      row.innerHTML = '<span class="k"></span><span class="n"></span><span class="c"></span><span class="d"><em></em><span></span></span><span class="m"></span><span class="ms"></span>';
      row.firstChild.textContent = u.key ?? '';
      row.children[1].append(u.name, document.createElement('b'));      // the level goes in the <b>
      row.onclick = event => buy(i, event.shiftKey);
      shop.append(row);
    });
  }
  const fitted = document.createElement('div');
  fitted.id = 'fitted';
  fitted.innerHTML = '<h2>MAXED & FITTED</h2><p></p>';
  shop.append(fitted);
  // repair and rebuild stay in view at the bottom
  const foot = document.createElement('div');
  foot.id = 'shop-foot';
  const fix = document.createElement('button');
  fix.className = 'row'; fix.id = 'repair';
  fix.innerHTML = '<span class="k"></span><span class="n">Repair engine<b></b></span><span class="c"></span><span class="d"></span>';
  fix.firstChild.textContent = REPAIR_KEY;
  fix.onclick = () => { if (state === 'playing') requestRepair(); };
  const rb = document.createElement('button');
  rb.className = 'row'; rb.id = 'rebuild';
  rb.innerHTML = '<span class="k">R</span><span class="n"></span><span class="c"></span><span class="d"></span><span class="prog"><span class="bar"><i></i></span><span class="eta"></span></span>';
  rb.onclick = requestRebuild;
  foot.append(fix, rb);
  shop.append(foot);
}

const _setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const ETA_SHOWN_UNDER = 3600;        // seconds
const SHOP_FADE_MS = 1050; // keep in sync with the .row.fading animation (delay + duration) in style.css
function refreshShop() {
  const { earned, knowhow, rebuildPoints: pts, rebuildSpan: [from, to] } = run;
  const now = performance.now(), offers = shopOffers(run, engine, buyStep), done = [], shown = new Set();
  const bulk = $('bulk'), [, ...steps] = bulk.children;
  bulk.classList.toggle('gone', !run.rebuilt);
  steps.forEach((button, i) => button.classList.toggle('on', BUY_STEPS[i] === buyStep));
  for (const { part: u, status, listed, affordable, levels, count, level, price, text, figure, milestone, summary } of offers) {
    shownLevels[u.id] = levels;
    const row = shopRows[u.id], [, n, c, d, m, ms] = row.children, maxed = status === 'maxed';
    _setText(n.lastChild, level);
    _setText(c, price);
    _setText(m, count);                  // under the hotkey, so that it takes no room from the name
    row.classList.toggle('counted', count !== '');
    // the figure leads the line, which is cut off where the row ends; hovering shows all of it
    const [lead, rest] = d.children, led = figure ? `${figure.text} · ` : '';
    _setText(lead, led);
    _setText(rest, text);
    lead.className = figure?.tone ?? '';
    _setText(ms, milestone?.text ?? '');
    ms.classList.toggle('reached', !!milestone?.reached);
    const full = led + text + (milestone ? ` · ${milestone.text}` : '');
    if (row.title !== full) row.title = full;
    row.classList.toggle('locked', status === 'locked' || status === 'excluded');
    row.classList.toggle('maxed', maxed);
    const fading = maxed && now - (fadeFrom[u.id] ?? -Infinity) < SHOP_FADE_MS;
    row.classList.toggle('fading', fading);
    row.classList.toggle('gone', !listed || maxed && !fading);
    if (maxed && !fading) done.push(summary); else if (listed) shown.add(u.group);
    row.classList.toggle('afford', affordable);
  }
  for (const g of GROUPS) groupHeads[g.id].classList.toggle('gone', !shown.has(g.id));
  const fitted = $('fitted'), list = done.join(' · ');
  fitted.classList.toggle('gone', !done.length);
  _setText(fitted.lastChild, list);
  if (fitted.title !== list) fitted.title = list;
  const fix = $('repair'), [, fixName, fixCost, fixText] = fix.children;
  fix.classList.toggle('gone', !run.wear);
  fix.classList.toggle('blown', run.exploded);
  _setText(fixName.lastChild, run.exploded ? 'blown' : `${wearText(run.wear)} worn`);
  _setText(fixCost, '$' + fmt(run.repairCost));
  _setText(fixText, run.exploded ? `Costs ${Math.round(REPAIR_SHARE * 100)}% of your money` : 'Takes it all away; at 100% it blows');
  const rb = $('rebuild'), [, n, c, d, prog] = rb.children, [bar, eta] = prog.children;
  const left = Math.max(0, to - earned), wait = income.secondsToEarn(left);
  n.innerHTML = `Rebuild engine<b>know-how ${knowhow}</b>`;
  _setText(c, pts ? `+${pts}` : '$' + fmt(REBUILD_AT));
  _setText(d, pts ? `Tear down for +${pts} · +${pts + 1} at $${fmt(to)} earned` : `Opens at $${fmt(REBUILD_AT)} earned · now +${knowhowPercent()}% $`);
  // before the first rebuild, income grows too steeply for a long estimate to be worth anything
  const vague = !run.rebuilt && (wait === null || wait > ETA_SHOWN_UNDER);
  _setText(eta, `$${fmt(left)} to go` + (vague ? '' : ` · ${wait === null ? '—' : '~' + fmtTime(wait)}`));
  bar.firstChild.style.width = `${(Math.min(1, Math.max(0, (earned - from) / (to - from))) * 100).toFixed(1)}%`;
  rb.classList.toggle('afford', pts > 0);
}
