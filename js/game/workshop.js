'use strict';

// ---- the workshop panel: spending know-how on perks ----------------------------------------------
// Opens at any time, without stopping the game. While it is open the number keys buy perks and no key buys a part.
// Buying takes a second press on the same row (see perks.js). Uses the perks (perks.js); the run does the buying.

const perkRows = [];
const perkConfirm = createPerkConfirm();
const confirmNow = () => Date.now() / 1000;            // real time: see createPerkConfirm()
PERKS.forEach((_, i) => { ACTIONS[`perk_${i}`] = [`Digit${i + 1}`, `Numpad${i + 1}`]; });

const workshopOpen = () => $('workshop').classList.contains('show');
// Whatever takes the player's eye off a row calls this, so that a later press can't be the second one.
function dropPerkConfirm() {
  if (perkConfirm.drop()) refreshWorkshop();
}
function showWorkshop(on) {
  if (!on) perkConfirm.drop();
  $('workshop').classList.toggle('show', on);
  if (on) $('settings').classList.remove('show');       // they share the same room
  if (on) showCrewTab(false);                            // it opens on the perks, which the number keys buy
  refreshWorkshop();
}

function buildWorkshop() {
  PERKS.forEach((perk, i) => {
    const row = perkRows[i] = document.createElement('button');
    row.className = 'row';
    row.innerHTML = '<span class="k"></span><span class="n"></span><span class="c"></span><span class="d"></span>';
    row.firstChild.textContent = i + 1;
    row.children[1].append(perk.name, document.createElement('b'));
    row.onclick = () => buyPerk(i);
    $('perks').append(row);
  });
  $('workshop-btn').onclick = () => showWorkshop(!workshopOpen());
  $('workshop-close').onclick = () => showWorkshop(false);
  buildCrewPanel();
}

// what know-how would multiply income by with this many points unspent, as the player reads it
const bonusText = points => `+${Math.round(KNOWHOW_BONUS * points * 100)}%`;

function buyPerk(index) {
  const perk = PERKS[index];
  if (!perk || state !== 'playing') return;
  const level = perkLevel(perk, run.perks);
  if (perkStatus(perk, run.perks) !== 'open' || run.knowhow < perk.costs[level]) perkConfirm.drop();   // nothing to confirm
  else if (confirmPerks && !perkConfirm.press(perk.id, level, confirmNow())) {
    sound(520, 0.08, 'triangle', 520, 0.05);
    return refreshWorkshop();                             // the row now says what a second press does
  }
  const { refused, short } = run.buyPerk(perk);
  if (refused === 'maxed') return refreshWorkshop();
  if (refused) refreshWorkshop();                        // another row may have been waiting
  if (refused === 'locked') return sound(140, 0.12, 'square', 110, 0.05);
  if (refused === 'knowhow') { sound(160, 0.1, 'square', 130, 0.05); return toast(`Need ${short} more know-how`); }
  toast(`${perk.name} Lv ${run.perks[perk.id]} · know-how now pays ${bonusText(run.knowhow)}`);
  [440, 554, 659].forEach((f, i) => setTimeout(() => sound(f, 0.2, 'triangle', f, 0.07), i * 80));
  persist();
  refreshShop();                                        // income, and so the payback times, just changed
  refreshWorkshop();
}

function refreshWorkshop() {
  if (!workshopOpen()) return;
  const { knowhow, perks } = run;
  _setText($('workshop-knowhow'), `${knowhow} unspent know-how · ${bonusText(knowhow)} $`);
  refreshCrewPanel();
  PERKS.forEach((perk, i) => {
    const row = perkRows[i], [, n, c, d] = row.children;
    const level = perkLevel(perk, perks), status = perkStatus(perk, perks), cost = perk.costs[level];
    _setText(n.lastChild, `Lv ${level}/${perk.costs.length}`);
    const armed = perkConfirm.waits(perk.id, level, confirmNow());
    _setText(c, status === 'maxed' ? 'max' : status === 'locked' ? 'locked' : armed ? `${cost} · sure?` : `${cost}`);
    const affordable = status === 'open' && knowhow >= cost;
    // what it gives, and what buying it does to income
    const text = armed ? `Press ${i + 1} or click again · $ bonus → ${bonusText(knowhow - cost)}`
      : status === 'maxed' ? perk.effect(perk.values[level])
      : status === 'locked' ? `Needs ${PERKS.find(p => p.id === perk.needs.id).name}`
      : `Next: ${perk.effect(perk.values[level + 1])} · ${affordable ? `$ bonus → ${bonusText(knowhow - cost)}` : `${cost - knowhow} more`}`;
    _setText(d, text);
    if (row.title !== text) row.title = text;
    row.classList.toggle('armed', armed);
    row.classList.toggle('afford', affordable);
    row.classList.toggle('locked', status === 'locked');
    row.classList.toggle('maxed', status === 'maxed');
  });
}
