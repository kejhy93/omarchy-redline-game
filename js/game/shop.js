'use strict';

function buy(index) {
  const u = UPGRADES[index];
  if (!u || state !== 'playing') return;
  if (!isUnlocked(u) || isMaxed(u)) return sound(140, 0.12, 'square', 110, 0.05);
  const c = costOf(u);
  if (money < c) { sound(160, 0.1, 'square', 130, 0.05); return toast(`Need $${fmt(c - money)} more`); }
  money -= c;
  L[u.id]++;
  const row = u.row;
  row.classList.add('bump'); setTimeout(() => row.classList.remove('bump'), 90);
  noise(0.08, 0.15, 3000);
  if (u.id === 'cyl') {
    appear[L.cyl - 1] = 0;
    toast(`Cylinder ${L.cyl} bolted on · redline -6%, per-piston parts cost more`);
    [330, 415, 494, 660].forEach((f, i) => setTimeout(() => sound(f, 0.3, 'triangle', f, 0.07), i * 70));
  } else if (u.id === 'throttle') {
    toast('Throttle fitted: hold REV or Space to rev');
    sound(440, 0.2, 'triangle', 880, 0.08);
  } else sound(620 + Math.min(L[u.id], 40) * 12, 0.08, 'triangle', 990, 0.07);
  persist();
  refreshShop();
}

// ---- the shop ---------------------------------------------------------------------------------
function buildShop() {
  const shop = $('shop');
  shop.innerHTML = '<h2>PARTS</h2>';
  // key-less cooling parts sit right after the water pump, with the rest of the cooling loop
  const keyed = UPGRADES.filter(u => !u.noKey), extra = UPGRADES.filter(u => u.noKey);
  const shown = keyed.flatMap(u => u.id === 'pump' ? [u, ...extra] : [u]);
  shown.forEach((u, j) => {
    const i = UPGRADES.indexOf(u);
    if (u.tuning && !shown[j - 1].tuning) shop.insertAdjacentHTML('beforeend', '<h2>TUNING</h2>');
    const row = u.row = document.createElement('button');
    row.className = 'row' + (u.cool ? ' cool' : '') + (u.tuning ? ' tune' : '') + (u.max === 1 ? ' once' : '') + (u.noKey ? ' nokey' : '');
    row.innerHTML = `<span class="k">${u.noKey ? '' : u.key ?? (i + 1) % 10}</span><span class="n"></span><span class="c"></span><span class="d"></span>`;
    row.onclick = () => buy(i);
    shop.append(row);
  });
  const rb = document.createElement('button');
  rb.className = 'row'; rb.id = 'rebuild';
  rb.innerHTML = '<span class="k">R</span><span class="n"></span><span class="c"></span><span class="d"></span>';
  rb.onclick = requestRebuild;
  shop.append(rb);
}

const _setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
function refreshShop() {
  const s = stats();
  UPGRADES.forEach((u, i) => {
    const row = u.row, [, n, c, d] = row.children;
    const unlocked = isUnlocked(u), maxed = isMaxed(u), cost = costOf(u);
    const lvl = u.id === 'cyl' || u.max === 1 ? '' : u.max ? `Lv ${L[u.id]}/${u.max}` : `Lv ${L[u.id]}`;
    n.innerHTML = `${u.name}<b>${lvl}</b>`;
    _setText(c, !unlocked ? 'locked' : maxed ? (u.max === 1 ? 'fitted' : 'max') : '$' + fmt(cost));
    const gain = u.cool && unlocked && !maxed && u.id !== 'ecu' ? coolingGain(u.id) : 0;
    _setText(d, !unlocked ? `Needs ${u.needs}`
      : gain >= 0.05 ? `${u.desc} · next: -${gain < 10 ? gain.toFixed(1) : Math.round(gain)} °C`
      : u.now && (L[u.id] || u.id === 'cyl' || u.id === 'cam') ? `${u.desc} · ${u.now(s)}` : u.desc);
    row.classList.toggle('locked', !unlocked);
    row.classList.toggle('maxed', maxed);
    row.classList.toggle('afford', unlocked && !maxed && money >= cost);
  });
  const rb = $('rebuild'), [, n, c, d] = rb.children, pts = rebuildPoints();
  n.innerHTML = `Rebuild engine<b>know-how ${knowhow}</b>`;
  _setText(c, pts ? `+${pts}` : '$' + fmt(REBUILD_AT));
  _setText(d, pts ? `Tear down for +${pts} know-how (+10% $ each, forever)` : `Opens at $${fmt(REBUILD_AT)} earned this run · now +${knowhow * 10}% $`);
  rb.classList.toggle('afford', pts > 0);
}
