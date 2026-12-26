'use strict';

// ---- the crew chief's controls: the workshop's second tab -----------------------------------------
// Switches, the wear that calls for a repair, and the groups auto-buy takes from. Mouse only. The run holds the settings;
// the crew chief (crew.js) acts on them.

const CREW_JOBS = [['repair', 'autoRepair'], ['cool', 'autoCool'], ['buy', 'autoBuy']];   // setting, and its perk
const crewGroups = {};                   // the tick for each group, by id

const crewTabShown = () => $('workshop').classList.contains('crew');
function showCrewTab(on) {
  $('workshop').classList.toggle('crew', on);
  dropPerkConfirm();                     // the row that waited for a second press is out of sight, or was
  refreshCrewPanel();
}

function changeCrew(change) {
  if (state !== 'playing') return;
  run.setCrew(change);
  persist();
  refreshCrewPanel();
}

function buildCrewPanel() {
  $('perks-tab').onclick = () => showCrewTab(false);
  $('crew-tab').onclick = () => showCrewTab(true);
  for (const [job] of CREW_JOBS) $(`crew-${job}`).onclick = () => changeCrew({ [job]: !run.crew[job] });
  $('crew-at').oninput = e => changeCrew({ repairAt: e.target.value / 100 });
  for (const g of GROUPS) {
    const tick = crewGroups[g.id] = document.createElement('button');
    tick.style.setProperty('--g', `var(--${g.color})`);
    tick.onclick = () => changeCrew({ groups: run.crew.groups.includes(g.id) ? run.crew.groups.filter(id => id !== g.id) : [...run.crew.groups, g.id] });
    $('crew-groups').append(tick);
  }
}

function refreshCrewPanel() {
  const { crew, perks } = run;
  $('crew-tab').classList.toggle('on', crewTabShown());
  $('perks-tab').classList.toggle('on', !crewTabShown());
  for (const [job, perk] of CREW_JOBS) {
    const button = $(`crew-${job}`), bought = perks[perk] > 0;
    button.disabled = !bought;
    button.classList.toggle('on', bought && crew[job]);
    _setText(button, !bought ? 'needs perk' : crew[job] ? 'ON' : 'OFF');
  }
  const at = Math.round(crew.repairAt * 100);
  $('crew-at').disabled = !perks.autoRepair;
  if (Number($('crew-at').value) !== at) $('crew-at').value = at;
  _setText($('crew-at-text'), `${at}%`);
  for (const g of GROUPS) {
    const tick = crewGroups[g.id], ticked = crew.groups.includes(g.id);
    tick.disabled = !perks.autoBuy;
    tick.classList.toggle('on', ticked);
    tick.setAttribute('aria-pressed', ticked);
    _setText(tick, `${ticked ? '☑' : '☐'} ${g.name}`);
  }
}
