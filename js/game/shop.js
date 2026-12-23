'use strict';

function buy(index) {
  const u = UPGRADES[index];
  if (!u || state !== 'playing') return;
  const { refused, short } = run.buy(u), L = run.parts;
  if (refused === 'maxed') return; // maxed rows are hidden, so their hotkeys stay silent
  if (refused === 'locked') return sound(140, 0.12, 'square', 110, 0.05);
  if (refused === 'money') { sound(160, 0.1, 'square', 130, 0.05); return toast(`Need $${fmt(short)} more`); }
  if (isMaxed(u, L)) u.fadeFrom = performance.now(); // show "max"/"fitted" for a beat, then fold the row away
  const row = u.row;
  row.classList.add('bump'); setTimeout(() => row.classList.remove('bump'), 90);
  noise(0.08, 0.15, 3000);
  if (u.id === 'cyl') {
    appear[L.cyl - 1] = 0;
    toast(`Cylinder ${L.cyl} bolted on · redline ${pct(EFFECTS.cyl.redlineLoss)}, per-piston parts cost more`);
    [330, 415, 494, 660].forEach((f, i) => setTimeout(() => sound(f, 0.3, 'triangle', f, 0.07), i * 70));
  } else if (u.excludes && L[u.id] === 1) {
    toast(`${u.name} fitted · no ${UPGRADES.find(x => x.id === u.excludes).name.toLowerCase()} this run`);
    sound(520, 0.15, 'triangle', 780, 0.07);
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
  shop.innerHTML = '';
  for (const g of GROUPS) {
    const h = g.h = document.createElement('h2');
    h.textContent = g.name;
    h.style.setProperty('--g', `var(--${g.color})`);
    shop.append(h);
    UPGRADES.forEach((u, i) => {
      if (u.group !== g.id) return;
      const row = u.row = document.createElement('button');
      row.className = 'row' + (u.max === 1 ? ' once' : '');
      row.style.setProperty('--g', `var(--${g.color})`);
      row.innerHTML = '<span class="k"></span><span class="n"></span><span class="c"></span><span class="d"></span>';
      row.firstChild.textContent = u.key;
      row.onclick = () => buy(i);
      shop.append(row);
    });
  }
  const fitted = document.createElement('div');
  fitted.id = 'fitted';
  fitted.innerHTML = '<h2>MAXED & FITTED</h2><p></p>';
  shop.append(fitted);
  const rb = document.createElement('button');
  rb.className = 'row'; rb.id = 'rebuild';
  rb.innerHTML = '<span class="k">R</span><span class="n"></span><span class="c"></span><span class="d"></span><span class="prog"><span class="bar"><i></i></span><span class="eta"></span></span>';
  rb.onclick = requestRebuild;
  shop.append(rb);
}

const _setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const SHOP_FADE_MS = 1050; // keep in sync with the .row.fading animation (delay + duration) in style.css
function refreshShop() {
  const L = run.parts, { money, earned, knowhow, rebuildPoints: pts, rebuildSpan: [from, to] } = run;
  const s = stats(L), now = performance.now(), done = [];
  UPGRADES.forEach((u, i) => {
    const row = u.row, [, n, c, d] = row.children;
    const unlocked = isUnlocked(u, L), maxed = isMaxed(u, L), cost = costOf(u, L);
    const lvl = u.id === 'cyl' || u.max === 1 ? '' : u.max ? `Lv ${L[u.id]}/${u.max}` : `Lv ${L[u.id]}`;
    n.innerHTML = `${u.name}<b>${lvl}</b>`;
    _setText(c, excludedBy(u, L) ? 'excluded' : !unlocked ? 'locked' : maxed ? (u.max === 1 ? 'fitted' : 'max') : '$' + fmt(cost));
    const gain = u.cool && unlocked && !maxed && u.id !== 'ecu' ? engine.coolingGain(L, u.id) : 0;
    const ex = excludedBy(u, L);
    _setText(d, ex ? `Can't fit with the ${ex.name.toLowerCase()}`
      : !unlocked ? `Needs ${u.needs}`
      : gain >= 0.05 ? `${u.desc} · next: -${gain < 10 ? gain.toFixed(1) : Math.round(gain)} °C`
      : u.now && (L[u.id] || u.id === 'cyl' || u.id === 'cam') ? `${u.desc} · ${u.now(s, L)}` : u.desc);
    row.classList.toggle('locked', !unlocked);
    row.classList.toggle('maxed', maxed);
    const fading = maxed && now - (u.fadeFrom || -Infinity) < SHOP_FADE_MS;
    row.classList.toggle('fading', fading);
    row.classList.toggle('gone', maxed && !fading);
    if (maxed && !fading) done.push(u);
    row.classList.toggle('afford', unlocked && !maxed && money >= cost);
  });
  for (const g of GROUPS) g.h.classList.toggle('gone', UPGRADES.every(u => u.group !== g.id || u.row.classList.contains('gone')));
  const fitted = $('fitted'), list = done.map(u => u.id === 'cyl' ? `${L.cyl} cylinders` : u.max === 1 ? u.name : `${u.name} ${L[u.id]}/${u.max}`).join(' · ');
  fitted.classList.toggle('gone', !done.length);
  _setText(fitted.lastChild, list);
  if (fitted.title !== list) fitted.title = list;
  const rb = $('rebuild'), [, n, c, d, prog] = rb.children, [bar, eta] = prog.children;
  const left = Math.max(0, to - earned), wait = income.secondsToEarn(left);
  n.innerHTML = `Rebuild engine<b>know-how ${knowhow}</b>`;
  _setText(c, pts ? `+${pts}` : '$' + fmt(REBUILD_AT));
  _setText(d, pts ? `Tear down for +${pts} · +${pts + 1} at $${fmt(to)} earned` : `Opens at $${fmt(REBUILD_AT)} earned · now +${knowhowPercent()}% $`);
  _setText(eta, `$${fmt(left)} to go · ${wait === null ? '—' : '~' + fmtTime(wait)}`);
  bar.firstChild.style.width = `${(Math.min(1, Math.max(0, (earned - from) / (to - from))) * 100).toFixed(1)}%`;
  rb.classList.toggle('afford', pts > 0);
}
