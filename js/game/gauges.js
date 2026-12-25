'use strict';

// round gauges and readouts along the bottom, drawn straight in screen pixels
function drawGauges(c, W, H) {
  // REV sits at the far left; the gauges and readouts follow it, and the whole dashboard shrinks to fit
  // the space left of the shop on narrow windows, so nothing hides behind anything else.
  const shopW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--shopw')) || 340;
  const k = THREE.MathUtils.clamp((innerWidth - shopW - 40) / 770, 0.55, 1);
  $('rev').style.setProperty('--k', k.toFixed(3));
  $('rev-toggle').style.setProperty('--k', k.toFixed(3));
  const { rpm, temp, throttle, torque, power, heatGen, heatOut, gear: gearNo } = engine, L = run.parts;
  const s = stats(L), d = DPR * k;
  const gr = 62 * d, gy = H - 86 * d;
  const gauge = (cx, value, min, max, warn, title, unit, ticks, tickLabel) => {
    const a0 = Math.PI * 0.75, sweep = Math.PI * 1.5, ang = v => a0 + sweep * THREE.MathUtils.clamp((v - min) / (max - min), 0, 1);
    c.beginPath(); c.arc(cx, gy, gr + 6 * d, 0, Math.PI * 2);
    c.fillStyle = mix(P.background, P.foreground, LIGHT ? 0.05 : 0.06); c.fill();
    c.strokeStyle = rgba(P.foreground, 0.25); c.lineWidth = 1.5 * d; c.stroke();
    c.lineWidth = 5 * d;
    c.beginPath(); c.arc(cx, gy, gr - 4 * d, a0, ang(warn)); c.strokeStyle = rgba(P.foreground, 0.25); c.stroke();
    c.beginPath(); c.arc(cx, gy, gr - 4 * d, ang(warn), a0 + sweep); c.strokeStyle = P.red; c.stroke();
    c.font = `${Math.round(10 * d)}px ui-monospace, monospace`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const t of ticks) {
      const a = ang(t);
      c.strokeStyle = P.foreground; c.lineWidth = 1.5 * d; c.beginPath();
      c.moveTo(cx + Math.cos(a) * (gr - 10 * d), gy + Math.sin(a) * (gr - 10 * d)); c.lineTo(cx + Math.cos(a) * (gr - 17 * d), gy + Math.sin(a) * (gr - 17 * d)); c.stroke();
      c.fillStyle = rgba(P.foreground, 0.7);
      c.fillText(tickLabel(t), cx + Math.cos(a) * (gr - 27 * d), gy + Math.sin(a) * (gr - 27 * d));
    }
    const a = ang(value), hot = value >= warn;
    c.strokeStyle = hot ? P.red : P.accent; c.lineWidth = 3 * d; c.lineCap = 'round'; c.beginPath();
    c.moveTo(cx - Math.cos(a) * 8 * d, gy - Math.sin(a) * 8 * d); c.lineTo(cx + Math.cos(a) * (gr - 8 * d), gy + Math.sin(a) * (gr - 8 * d)); c.stroke();
    c.beginPath(); c.arc(cx, gy, 5 * d, 0, Math.PI * 2); c.fillStyle = P.foreground; c.fill();
    c.font = `bold ${Math.round(15 * d)}px ui-monospace, monospace`; c.fillStyle = hot ? P.red : P.foreground;
    c.fillText(unit, cx, gy + 30 * d);
    c.font = `${Math.round(10 * d)}px ui-monospace, monospace`; c.fillStyle = rgba(P.foreground, 0.6);
    c.fillText(title, cx, gy + 47 * d);
  };
  const rmax = Math.ceil((s.redline + 600) / 1000) * 1000;
  const rstep = rmax > 8000 ? 2000 : 1000;
  const rticks = []; for (let t = 0; t <= rmax; t += rstep) rticks.push(t);
  const x1 = 232 * d, x2 = x1 + 150 * d;
  gauge(x1, rpm, 0, rmax, s.redline, 'RPM', Math.round(rpm).toString(), rticks, t => t / 1000);
  gauge(x2, temp, 20, 140, hotLine(L), 'COOLANT', `${Math.round(temp)}°C`, [20, 50, 80, 110, 140], t => t);

  // readouts
  const tx = x2 + gr + 30 * d;
  const rows = [
    ['POWER', `${fmt(power)} kW`, P.foreground],
    ['TORQUE', `${fmt(torque)} Nm`, P.foreground],
    ['HEAT IN / OUT', `${fmt(heatGen)} / ${fmt(Math.max(0, heatOut))} kW`, heatGen > heatOut * 1.05 && temp > 90 ? P.orange : P.foreground],
    // the bonus of the gear on show, so the two always agree; the pay can briefly be in another one (engine.payingGear)
    L.gbox ? ['GEAR', `${gearNo || 'N'} / ${gearCount(L)}${gearNo ? `  +${Math.round(gearBonus(L, gearNo) * 100)}% $` : ''}`, gearNo ? P.blue : P.foreground]
      : ['CYLINDERS', `${L.cyl}`, P.foreground],
    [L.throttle ? 'THROTTLE' : 'INCOME', L.throttle ? `${Math.round(throttle * 100)}%` : `$${fmt(income.rate)}/s`, throttle > 0.05 ? P.green : P.foreground],
  ];
  // once the run has had a fault: what they take together, and the worst of them
  if (run.faults.length) {
    const total = totalLoss(engine.losses), worst = FAULTS.reduce((a, b) => (engine.losses[b.id] ?? 0) > (engine.losses[a.id] ?? 0) ? b : a);
    rows.push(['LOSSES', total >= 0.005 ? `${pct(-total)} ${worst.name}` : 'none', total >= 0.005 ? P.orange : P.foreground]);
  }
  if (run.wear) rows.push(['WEAR', run.exploded ? 'BLOWN' : wearText(run.wear), run.wear >= 0.75 ? P.red : run.wear >= 0.5 ? P.orange : P.foreground]);
  c.textAlign = 'left'; c.textBaseline = 'middle';
  rows.forEach(([k, v, col], i) => {
    const y = gy + (i - (rows.length - 1) / 2) * 24 * d;
    c.font = `${Math.round(11 * d)}px ui-monospace, monospace`; c.fillStyle = rgba(P.foreground, 0.55); c.fillText(k, tx, y);
    c.font = `${Math.round(15 * d)}px ui-monospace, monospace`; c.fillStyle = col; c.fillText(v, tx + 130 * d, y);
  });
}
