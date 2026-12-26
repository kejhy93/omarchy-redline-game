'use strict';

// ---- drawing -----------------------------------------------------------------------------------
const S = 3.2, R = 0.75, ROD = 2.6;
const DECK = -4.5;                        // where the head sits on the block
const PLENUM = -7.35;                     // the height of the intake plenum, over the cam cover
// where each cylinder's intake runner and exhaust primary stand, from its centre line: between its cams and the next one's
const RUNNER = -1.35, PRIMARY = 1.42;
const BELT_X = -S / 2 - 0.55;             // the plane of the belts, at the front of the engine
const CROWN = 0.93, SKIRT = 0.3;          // how far the piston reaches above and below its wrist pin

// the moving bottom end at `phase` degrees of the 720° cycle, measured from the cylinder's own crank axis
function pistonAt(phase, parts) {
  const th = phase * Math.PI / 180;
  const e = parts.pin ? 0.16 : 0;                                   // desaxé: wrist pin off the bore's centre line
  const wrist = -(R * Math.cos(th) + Math.sqrt(ROD * ROD - (R * Math.sin(th) - e) ** 2));
  return { e, wrist, pinX: R * Math.sin(th), pinY: -R * Math.cos(th),
    crown: wrist - CROWN, dome: parts.comp ? 0.03 + 0.04 * parts.comp : 0 };      // higher compression: a domed crown
}
const BANK_RISE = 11.9;              // how far above the near bank a V engine's far bank is drawn
// The banks of an engine: which cylinders each holds, and where it sits. Up to INLINE_MAX there is one row; past it a V,
// drawn as the same row twice: the even-numbered cylinders (CYL 2, 4, ...) behind, higher up and half a spacing along, as their crank throws are.
function banksOf(n) {
  const count = n > INLINE_MAX ? 2 : 1;
  return Array.from({ length: count }, (_, b) => ({
    dx: b * S / 2, dy: -b * BANK_RISE,
    cyls: Array.from({ length: Math.ceil((n - b) / count) }, (_, k) => ({ i: k * count + b, x: k * S })),
  }));
}
// where cylinder i of n stands: its bore's centre line, and its crankshaft's height
function cylinderAt(n, i) {
  const banks = banksOf(n), { dx, dy } = banks[i % banks.length];
  return { x: Math.floor(i / banks.length) * S + dx, y: dy };
}
const layout = L => {
  const n = L.cyl, banks = banksOf(n), row = banks[0].cyls.length, vee = banks.length > 1;
  const fanR = L.fan ? Math.min(2.1, 1.5 + 0.03 * L.fan) : 0;
  const xR = -S / 2 - 2.9, xF = (row - 1) * S + S / 2 + 2.0 + (vee ? S / 2 : 0);   // the far bank sticks out half a spacing
  const coldX = Math.min(xR - 3.2, xR - 1.45 - fanR * 2);   // a far bank's cold pipe runs left of the fan and the labels
  return { n, xR, xF, fanR, coldX, left: vee ? coldX - 0.3 : xR - 1 - (fanR ? fanR * 2 + 0.3 : 0.4), right: xF + (L.gbox ? 4.3 : 3.4), top: -9.2 - (vee ? BANK_RISE : 0), bottom: 3.3 };
};

// The shaded metals of one frame, each made once and used by every part of its kind. Those of a cylinder's parts run across
// its own axis at x = 0, and are painted with the canvas moved there.
function metals(c, { L, fg, bw, xF, fr, tailY, coolHot, coolCold }) {
  const tone = t => mix(P.background, fg, t), across = (w, base) => shade(c, -w, 0, w, 0, base), down = (top, bottom, base) => shade(c, 0, top, 0, bottom, base);
  const fire = c.createLinearGradient(0, -4.85, 0, -3);                  // painted as strong as the burn
  fire.addColorStop(0, rgba(P.yellow, 0.95)); fire.addColorStop(1, rgba(P.orange, 0.5));
  const jacket = c.createLinearGradient(0, -1.55, 0, -4.5);              // cool water enters low, leaves hot at the head
  jacket.addColorStop(0, rgba(coolCold, 0.35)); jacket.addColorStop(1, rgba(coolHot, 0.35));
  return {
    fire, jacket, cover: down(-7.05, -5.85, tone(0.24)), head: down(-5.85, DECK, tone(0.2)), block: down(DECK, -1.2, tone(0.14)), pan: down(1.4, 2.4, tone(0.2)),
    bore: across(bw / 2, tone(0.08)), piston: across(bw / 2, mix(P.background, P.accent, 0.45)), steel: across(0.5, tone(0.45)),
    crank: shade(c, -0.8, -0.8, 0.8, 0.8, tone(0.32)), follower: across(0.9, tone(0.5)), plenum: down(PLENUM - 0.2, PLENUM + 0.2, tone(0.34)),
    tank: down(-6.2, -5.5, tone(0.26)), lowTank: down(0.3, 1.0, tone(0.26)),
    can: down(tailY - 0.38, tailY + 0.38, tone(0.3)), turbo: shade(c, xF - 1, tailY - 1, xF + 1, tailY + 1, mix(P.background, P.magenta, 0.35)),
    blower: down(-4.3, -3.3, mix(P.background, P.magenta, 0.35)), flywheel: shade(c, xF - fr, -fr, xF + fr, fr, tone(0.24)),
    gearbox: down(-1.1, 1.1, tone(0.26)),
  };
}

// Which labels to paint, and where, so that no two lie over each other. `labels` are in screen pixels, `measure(text, size)`
// gives a text's width and `unit` is the pixels one engine unit takes. A label that would cover another moves a line or two up
// or down, or is left out. `avoid` holds [left, top, right, bottom] of thin parts no label may sit on: it slides off them
// sideways. A small engine says less: cylinders by number alone, and no fine print.
function placeLabels(labels, measure, unit, avoid = []) {
  const taken = [], placed = [];
  // first the ones that sit inside their part, then the cylinder numbers, so they stay in a row, then the parts'
  const rank = l => l.size > 11 || l.text === 'ECU' ? 0 : /^CYL /.test(l.text) ? 1 : 2;
  for (const l of [...labels].sort((a, b) => rank(a) - rank(b))) {
    if (unit < 24 && l.size < 10 && rank(l) === 2) continue;
    const text = rank(l) === 1 && S * unit < 44 ? l.text.slice(4) : l.text, size = Math.max(10, l.size);
    const w = measure(text, size), h = size * 1.1, left = l.x - (l.align === 'center' ? w / 2 : l.align === 'right' ? w : 0);
    // where it may start: at its own place, or just clear of one side of a part to avoid
    const starts = [left, ...avoid.flatMap(a => [a[2] + 3, a[0] - 3 - w])].filter(at => Math.abs(at - left) <= w);
    const hits = (box, t) => box[0] < t[2] && t[0] < box[2] && box[1] < t[3] && t[1] < box[3];
    search: for (const lines of [0, -1, 1, -2, 2]) for (const at of starts) {
      const y = l.y + lines * h, box = [at - 2, y - h / 2, at + w + 2, y + h / 2];
      if (taken.some(t => hits(box, t)) || avoid.some(a => hits(box, a))) continue;
      taken.push(box); placed.push({ ...l, text, size, y, x: l.x + at - left });
      break search;
    }
  }
  return placed;
}

// `now`: engine.conditions()
function render2D(dt, now) {
  const L = run.parts;
  const c = ctx, W = cv.width, H = cv.height;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = P.background;
  c.fillRect(0, 0, W, H);

  // fit the engine into the space left of the shop, above the gauges; ease when it grows
  const shopW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--shopw')) || 340;
  const room = $('guide').offsetHeight;                              // the guide's two lines, when it is up
  const ax = 20, ay = 90 + (room && room + 10), aw = innerWidth - shopW - 50, ah = innerHeight - ay - 175;
  const lay = layout(L);
  const goal = [lay.left, lay.right, lay.top, lay.bottom];
  if (!view) view = goal.slice();
  else for (let i = 0; i < 4; i++) view[i] = THREE.MathUtils.damp(view[i], goal[i], 3, dt);
  const [vl, vr, vt, vb] = view;
  const scale = Math.max(1, Math.min(aw / (vr - vl), ah / (vb - vt))) * DPR;
  const ox = ax * DPR + (aw * DPR - (vr - vl) * scale) / 2 - vl * scale;
  const oy = ay * DPR + (ah * DPR - (vb - vt) * scale) / 2 - vt * scale;
  const px = n => n * DPR / scale;
  const toScreen = (x, y) => [x * scale + ox, y * scale + oy];

  // blueprint grid over the whole window
  c.setTransform(scale, 0, 0, scale, ox, oy);
  const x0 = Math.floor(-ox / scale), x1 = Math.ceil((W - ox) / scale), y0 = Math.floor(-oy / scale), y1 = Math.ceil((H - oy) / scale);
  c.lineWidth = px(1);
  for (let pass = 0; pass < 2; pass++) {
    c.strokeStyle = rgba(P.muted, pass ? (LIGHT ? 0.55 : 0.5) : (LIGHT ? 0.25 : 0.22));
    c.beginPath();
    for (let x = x0; x <= x1; x++) if ((x % 5 === 0) === !!pass) { c.moveTo(x, y0); c.lineTo(x, y1); }
    for (let y = y0; y <= y1; y++) if ((y % 5 === 0) === !!pass) { c.moveTo(x0, y); c.lineTo(x1, y); }
    c.stroke();
  }

  const labels = drawEngine(c, { engine, L, now, lay, px, motion: { ...motion, clock }, milestones: run.milestones });

  // labels in screen space so they stay crisp, each with a rim of background to stand out from the parts under it
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 3 * DPR; c.strokeStyle = P.background;
  const font = size => `${Math.round(size * DPR)}px ui-monospace, monospace`;
  const onScreen = labels.map(l => { const [x, y] = toScreen(l.x, l.y); return { ...l, x: x / DPR, y: y / DPR }; });
  const measure = (text, size) => { c.font = font(size); return c.measureText(text).width / DPR; };
  const avoid = [...labels.avoid, ...labels.markers].map(([x0, y0, x1, y1]) => [...toScreen(x0, y0), ...toScreen(x1, y1)].map(v => v / DPR));
  for (const l of placeLabels(onScreen, measure, scale / DPR, avoid)) {
    c.font = font(l.size); c.textAlign = l.align; c.fillStyle = l.color;
    c.strokeText(l.text, l.x * DPR, l.y * DPR);
    c.fillText(l.text, l.x * DPR, l.y * DPR);
  }

  // blown or overheating banner
  if (now.exploded) {
    const [sx] = toScreen((vl + vr) / 2, 0);
    c.font = `bold ${Math.round(20 * DPR)}px ui-monospace, monospace`;
    c.textAlign = 'center'; c.fillStyle = P.red;
    c.fillText(`ENGINE BLOWN · REPAIR IT WITH ${REPAIR_KEY}`, sx, (ay - 6) * DPR);
  } else if (now.overheating && Math.floor(clock * 2.5) % 2 === 0) {
    const [sx] = toScreen((vl + vr) / 2, 0);
    c.font = `bold ${Math.round(20 * DPR)}px ui-monospace, monospace`;
    c.textAlign = 'center'; c.fillStyle = P.red;
    c.fillText(`OVERHEATING · ECU CUT ${Math.round((1 - engine.derate) * 100)}% RPM · ADD COOLING`, sx, (ay - 6) * DPR);
  }

  drawGauges(c, W, H);
}

// Draws the engine on `c`, already scaled to the engine's own units (`px` turns screen pixels into them). `motion` holds what the
// animation has reached: crankDeg, beltTurn, flow, fanAngle, turboAngle, clock, puffs, steam, debris, smoke, sinceBlast, appear, misses. Returns the labels to paint over it.
function drawEngine(c, { engine, L, now, lay, px, motion, milestones = true }) {
  const { rpm, temp, throttle, derate, gear: gearNo } = engine, { crankDeg, flow } = motion;
  const heat = THREE.MathUtils.clamp((temp - 50) / 70, 0, 1);
  const fg = P.foreground, line = mix(fg, P.red, Math.max(0, heat - 0.35) * 1.4);
  const fill = mix(P.background, fg, LIGHT ? 0.07 : 0.08), fill2 = mix(P.background, fg, LIGHT ? 0.13 : 0.15);
  const coolHot = mix(P.cyan, P.red, heat), coolCold = mix(P.cyan, P.red, heat * 0.45);
  const n = L.cyl, banks = banksOf(n), end = (banks[0].cyls.length - 1) * S, { xR, xF, fanR, coldX } = lay;
  const bw = 1.9 * (1 + Math.min(0.24, 0.012 * L.bore));
  const strokeRect = (x, y, w, h, f, s, lw = 2) => { if (f) { c.fillStyle = f; c.fillRect(x, y, w, h); } if (s) { c.strokeStyle = s; c.lineWidth = px(lw); c.strokeRect(x, y, w, h); } };
  const circle = (x, y, r, f, s, lw = 2) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); if (f) { c.fillStyle = f; c.fill(); } if (s) { c.strokeStyle = s; c.lineWidth = px(lw); c.stroke(); } };
  const poly = (pts, s, w, dash) => {
    c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
    c.strokeStyle = s; c.lineWidth = w; c.lineJoin = 'round'; c.lineCap = 'round';
    if (dash) { c.setLineDash(dash); c.lineDashOffset = -flow; }
    c.stroke(); c.setLineDash([]);
  };
  // a round pipe: its far side in shade, and a glint along it
  const tube = (pts, col, w) => { poly(pts, mix(col, SHADE, 0.35), w); poly(pts, col, w * 0.66); poly(pts, mix(col, LIT, 0.4), w * 0.18); };
  const labels = [];
  let shift = { dx: 0, dy: 0 };                                      // of the bank being drawn
  const label = (text, x, y, color = DIM, size = 11, align = 'center') => labels.push({ text, x: x + shift.dx, y: y + shift.dy, color, size, align });
  const rTop = -6.2, rBot = 1.0;                                      // the radiator
  const exCol = mix(fg, P.orange, 0.35 + heat * 0.5), pipeCol = mix(P.background, exCol, 0.6);
  const collY = -8.6, tailY = L.turbo ? -7.6 : collY;                 // the exhaust collector and the tailpipe
  const end2 = end + S / 2;                                           // the block's flywheel end
  const fr = L.fly ? 1.4 - Math.min(0.3, 0.03 * L.fly) : 1.45 + Math.min(0.5, 0.05 * L.crank);   // the flywheel
  const order = FIRING_ORDERS[n - 1];
  const phaseOf = i => (((crankDeg - order.indexOf(i) * 720 / n) % 720) + 720) % 720;            // cylinder i in its 720° cycle
  const plenumEnd = end + S / 2 - 0.1;                                // charge air comes into the plenum here
  const picture = { ...motion, milestones, c, px, strokeRect, circle, poly, tube, label, L, now, throttle, derate, gearNo, rpm, heat, fg, line, fill, fill2,
    coolHot, coolCold, n, banks, end, end2, xR, xF, fanR, coldX, bw, rTop, rBot, exCol, pipeCol, collY, tailY, plenumEnd, fr, phaseOf };
  // A bank layer draws one row of cylinders from x = 0, so it is drawn once for every bank, each moved to its place. What it
  // says about the whole engine goes through `note`, which only the near bank writes.
  const drawBank = (layer, bank, b) => {
    shift = bank;
    c.save(); c.translate(bank.dx, bank.dy);
    layer({ ...picture, bank, far: b > 0, cyls: bank.cyls, end: (bank.cyls.length - 1) * S, note: b ? () => {} : label });
    c.restore();
    shift = { dx: 0, dy: 0 };
  };
  picture.metal = metals(c, picture);
  // the far bank is behind everything on the near one
  for (const group of ENGINE_LAYERS) {
    if (!Array.isArray(group)) group(picture);
    else for (let b = banks.length - 1; b >= 0; b--) for (const layer of group) drawBank(layer, banks[b], b);
  }
  // a V has thin runs between its banks that a label would be lost on: the far crankshaft's way down, the far collector's and
  // the intake trunk
  labels.avoid = banks.slice(1).flatMap(({ dx, dy }) => [
    [end2 + dx - 0.15, dy, end2 + dx + 0.15, -1.6],
    [xF - 0.2, collY + dy, xF + 0.2, tailY],
    [-S / 2 - 0.25, PLENUM + dy, -S / 2 + 0.15, PLENUM],
  ]);
  // and no label may sit on a marker
  const r = px(MARKER_R);
  labels.markers = markers(picture).map(({ x, y }) => [x - r, y - r, x + r, y + r]);
  return labels;
}

// the cooling loop's pipes, behind everything
function drawCoolingPipes({ poly, fg, banks, coolHot, coolCold, xR, coldX }) {
  const hotPipe = [[-S / 2, -5.0], [xR + 1.4, -5.0], [xR + 1.4, -5.8], [xR + 0.8, -5.8]];
  const coldPipe = [[xR + 0.8, 0.6], [-S / 2 - 0.45, 0.6], [-S / 2 - 0.45, -1.8], [-S / 2, -1.8]];
  const pipes = [[hotPipe, coolHot], [coldPipe, coolCold]];
  // the far bank of a V has its own two into the radiator's tanks, round the outside of the labels
  for (const { dx, dy } of banks.slice(1)) pipes.unshift(
    [[[dx - S / 2, dy - 5.0], [xR - 2.7, dy - 5.0], [xR - 2.7, -5.85], [xR - 0.8, -5.85]], coolHot],
    [[[xR - 0.8, 0.6], [coldX, 0.6], [coldX, dy - 1.8], [dx - S / 2, dy - 1.8]], coolCold]);
  for (const [pts, col] of pipes) {
    poly(pts, mix(P.background, fg, 0.25), 0.42);
    poly(pts, mix(P.background, col, 0.45), 0.3);
    poly(pts, col, 0.14, [0.22, 0.3]);
  }
}

// from the far bank of a V down to the flywheel: behind everything, and dropping short of the chargers and the wastegate
function drawFarCrankshaft({ poly, fg, banks, end2, xF }) {
  for (const { dx, dy, cyls } of banks.slice(1))
    poly([[cyls.at(-1).x + S / 2 + dx, dy], [end2 + dx, dy], [end2 + dx, -1.6], [xF, 0]], mix(P.background, fg, 0.55), 0.26);
}

// the heat exchanger: more core rows with every level
function drawRadiator({ c, px, strokeRect, label, L, fg, line, metal, coolHot, coolCold, xR, rTop, rBot }) {
  strokeRect(xR - 0.8, rTop, 1.6, 0.7, metal.tank, line, 1.5);
  strokeRect(xR - 0.8, rBot - 0.7, 1.6, 0.7, metal.lowTank, line, 1.5);
  const coreGrad = c.createLinearGradient(0, rTop + 0.7, 0, rBot - 0.7);
  coreGrad.addColorStop(0, rgba(coolHot, 0.35)); coreGrad.addColorStop(1, rgba(coolCold, 0.2));
  strokeRect(xR - 0.7, rTop + 0.7, 1.4, rBot - rTop - 1.4, coreGrad, fg, 1.5);
  const fins = Math.min(34, 6 + L.rad);
  c.strokeStyle = rgba(fg, 0.6); c.lineWidth = px(1); c.beginPath();
  for (let i = 1; i < fins; i++) { const y = rTop + 0.7 + (rBot - rTop - 1.4) * i / fins; c.moveTo(xR - 0.7, y); c.lineTo(xR + 0.7, y); }
  c.stroke();
  c.strokeStyle = rgba(coolHot, 0.8); c.lineWidth = px(1.5); c.beginPath();
  for (const dx of [-0.35, 0, 0.35]) { c.moveTo(xR + dx, rTop + 0.7); c.lineTo(xR + dx, rBot - 0.7); }
  c.stroke();
  label(`RADIATOR ${L.rad ? 'LV ' + L.rad : 'STOCK'}`, xR, rTop - 0.45);
}

// in front of the radiator
function drawFan({ c, px, circle, label, L, now, fg, fill2, xR, fanR, rTop, rBot, fanAngle }) {
  if (!fanR) return;
  const fx = xR - 1.1 - fanR, fy = (rTop + rBot) / 2;
  circle(fx, fy, fanR, rgba(P.cyan, 0.06), mix(fg, P.cyan, 0.4), 1.5);
  const blades = now.fanBlades;
  c.fillStyle = rgba(P.cyan, LIGHT ? 0.45 : 0.35); c.strokeStyle = P.cyan; c.lineWidth = px(1.5);
  for (let i = 0; i < blades; i++) {
    const a = fanAngle + i * Math.PI * 2 / blades;
    c.beginPath(); c.moveTo(fx, fy);
    c.quadraticCurveTo(fx + Math.cos(a - 0.5) * fanR * 0.7, fy + Math.sin(a - 0.5) * fanR * 0.7, fx + Math.cos(a) * fanR * 0.9, fy + Math.sin(a) * fanR * 0.9);
    c.quadraticCurveTo(fx + Math.cos(a + 0.35) * fanR * 0.5, fy + Math.sin(a + 0.35) * fanR * 0.5, fx, fy);
    c.fill(); c.stroke();
  }
  circle(fx, fy, 0.22, fill2, fg);
  c.strokeStyle = rgba(P.cyan, 0.35); c.lineWidth = px(1.5); c.setLineDash([0.2, 0.25]); c.lineDashOffset = -fanAngle * 0.3;
  c.beginPath(); for (const dy of [-1, -0.3, 0.4, 1.1]) { c.moveTo(fx + fanR + 0.1, fy + dy * fanR * 0.6); c.lineTo(xR - 0.75, fy + dy * fanR * 0.6); } c.stroke(); c.setLineDash([]);
  label(`FAN LV ${L.fan}`, fx, fy + fanR + 0.55);
}

// on the return line
function drawWaterPump({ c, px, circle, label, L, line, fill2, flow }) {
  const pumpX = -S / 2 - 1.1;
  circle(pumpX, 0.6, 0.48, fill2, line);
  c.strokeStyle = P.cyan; c.lineWidth = px(2); c.beginPath();
  const pumpBlades = 4 + Math.min(L.pump, 4);
  for (let i = 0; i < pumpBlades; i++) { const a = flow * 2.2 + i * Math.PI * 2 / pumpBlades; c.moveTo(pumpX, 0.6); c.lineTo(pumpX + Math.cos(a) * 0.38, 0.6 + Math.sin(a) * 0.38); }
  c.stroke();
  label(`PUMP${L.pump ? ' LV ' + L.pump : ''}`, pumpX, 1.55);
}

// below the radiator: hot oil out of the pan, through the fins, back in
function drawOilCooler({ c, px, strokeRect, poly, label, L, heat, fg, line, xR }) {
  if (!L.oil) return;
  const oy = 1.75, ow = 1.5, oh = 0.75, oilCol = mix(P.yellow, P.red, heat * 0.6);
  for (const [y, a] of [[oy + 0.2, 0.8], [oy + oh - 0.2, 0.5]])
    poly([[-S / 2 + 0.3, y], [xR + ow / 2, y]], rgba(oilCol, a), 0.12, [0.16, 0.22]);
  strokeRect(xR - ow / 2, oy, ow, oh, rgba(P.yellow, 0.12), line, 1.5);
  const rows = Math.min(10, 3 + L.oil);
  c.strokeStyle = rgba(fg, 0.55); c.lineWidth = px(1); c.beginPath();
  for (let i = 1; i < rows; i++) { const x = xR - ow / 2 + ow * i / rows; c.moveTo(x, oy); c.lineTo(x, oy + oh); }
  c.stroke();
  label(`OIL COOLER LV ${L.oil}`, xR, oy + oh + 0.45);
}

// the path of a belt tight round `pulleys`, each [x, y, radius], listed clockwise on screen
function beltPath(c, pulleys) {
  const lean = pulleys.map(([x, y, r], i) => {                   // where the belt leaves each pulley for the next
    const [x2, y2, r2] = pulleys[(i + 1) % pulleys.length];
    return Math.atan2(y2 - y, x2 - x) - Math.acos((r - r2) / Math.hypot(x2 - x, y2 - y));
  });
  c.beginPath();
  pulleys.forEach(([x, y, r], i) => c.arc(x, y, r, lean.at(i - 1), lean[i]));
  c.closePath();
}

// a rubber belt whose teeth or ribs run `travel` units along, and its pulleys, each turned to its `angle`
function drawBelt({ c, px, circle, fg, fill2 }, pulleys, angles, travel, width) {
  beltPath(c, pulleys);
  c.strokeStyle = mix(P.background, fg, 0.55); c.lineWidth = width; c.stroke();
  c.setLineDash([0.07, 0.09]); c.lineDashOffset = -travel; c.strokeStyle = P.background; c.lineWidth = width * 0.4; c.stroke(); c.setLineDash([]);
  pulleys.forEach(([x, y, r], i) => {
    circle(x, y, r - width / 2, fill2, fg, 1.2);
    c.strokeStyle = fg; c.lineWidth = px(1.2); c.beginPath();
    for (let k = 0; k < 3; k++) { const a = angles[i] + k * Math.PI * 2 / 3; c.moveTo(x, y); c.lineTo(x + Math.cos(a) * (r - width / 2), y + Math.sin(a) * (r - width / 2)); }
    c.stroke();
    circle(x, y, 0.07, fg);
  });
}

// the crank drives the camshafts at half its speed, by a pulley twice the size
function drawTimingBelt(picture) {
  const { poly, L, fg, crankDeg, beltTurn } = picture, turn = crankDeg * Math.PI / 180, camY = BUCKET - camBase(L);
  poly([[BELT_X, camY], [-S / 2 + 0.2, camY]], mix(P.background, fg, 0.55), 0.12);           // the camshaft's nose
  // the pulleys keep time with the cams and the crank; only the teeth are held back, so they never seem to run backwards
  drawBelt(picture, [[BELT_X, camY, 0.48], [BELT_X, 0, 0.24]], [turn / 2, turn], beltTurn * 0.24, 0.11);
}

// the other belt on the crank: it turns the alternator and the water pump
function drawAccessoryBelt(picture) {
  const turn = picture.crankDeg * Math.PI / 180, travel = picture.beltTurn * 0.34;      // the crank's pulley drives it
  const pulleys = [[BELT_X - 0.7, -0.85, 0.3], [BELT_X, 0, 0.34], [BELT_X - 0.55, 0.6, 0.24]];
  const [alternator, , pump] = pulleys.map(([, , r]) => travel / r);
  drawBelt(picture, pulleys, [alternator, turn, pump], travel, 0.08);
}

// when it boils
function drawSteam({ circle, fg, xR, rTop, steam }) {
  for (const p of steam) circle(xR + p.x, rTop + p.y, 0.08 + p.life * 0.22, rgba(fg, 0.22 * (1 - p.life / p.max) ** 2));
}

// out of each exhaust port, up in front of the cam cover into the collector, which runs on to the turbo or the tailpipe: a
// far bank's comes down to it
function drawManifold({ c, poly, tube, note, L, bank, far, cyls, end, xF, collY, tailY, exCol, pipeCol, appear }) {
  // headers: thinner tubular primaries, red, with a bright weld seam; the type shows in the label
  const hdrCol = mix(P.background, mix(exCol, P.red, 0.6), 0.75);
  for (const { i, x } of cyls) {
    c.globalAlpha = appear[i];
    const prim = [[x + PRIMARY - 0.04, -5.3], [x + PRIMARY, -5.65], [x + PRIMARY, collY]];
    if (L.hdr) { tube(prim, hdrCol, 0.26); poly(prim, rgba(P.red, 0.7), 0.05); }
    else tube(prim, pipeCol, 0.34);
  }
  c.globalAlpha = 1;
  if (L.hdr) note(HEADER_TYPES[L.hdr].toUpperCase(), end / 2 + 1.8, collY - 0.45, P.red, 10);
  const out = (L.turbo ? xF : xF + 0.2) - bank.dx;
  tube([[PRIMARY, collY], [out, collY], ...(far || L.turbo ? [[out, tailY - bank.dy]] : [])], pipeCol, 0.4);
}

function drawTailpipe({ tube, L, xF, tailY, exCol, pipeCol }) {
  const tailStart = L.turbo ? xF + 0.95 : xF + 0.2;
  tube([[tailStart, tailY], [xF + 2.6, tailY]], L.pipes ? mix(P.background, mix(exCol, P.red, 0.4), 0.8) : pipeCol, 0.4);
}

// a plenum over the cam cover, with a runner down into each intake port. Individual throttle bodies sit on the runners.
function drawIntakeManifold({ c, px, poly, tube, fg, line, metal, cyls, end, appear }) {
  const alloy = mix(P.background, fg, 0.3);
  for (const { i, x } of cyls) {
    c.globalAlpha = appear[i];
    const runner = [[x + RUNNER + 0.05, -5.3], [x + RUNNER, -5.65], [x + RUNNER, PLENUM]];
    poly(runner, line, 0.34); tube(runner, alloy, 0.28);
  }
  c.globalAlpha = 1;
  c.beginPath(); c.roundRect(-S / 2, PLENUM - 0.2, end + S - 0.1, 0.4, 0.2);
  c.fillStyle = metal.plenum; c.fill(); c.strokeStyle = line; c.lineWidth = px(1.5); c.stroke();
}

// a V's two plenums breathe through one trunk, which rises from the throttle's end of the near one
function drawInductionTrunk({ poly, tube, banks, fg, line }) {
  for (const { dx, dy } of banks.slice(1)) {
    const trunk = [[-S / 2 + 0.1, PLENUM], [-S / 2 - 0.05, PLENUM - 0.4], [-S / 2 - 0.05, PLENUM + dy], [dx - S / 2 + 0.2, PLENUM + dy]];
    poly(trunk, line, 0.4); tube(trunk, mix(P.background, fg, 0.3), 0.34);
  }
}

// the catalytic converter, then the muffler, on the tailpipe
function drawCatAndMuffler({ c, px, strokeRect, label, L, fg, line, metal, xF, tailY }) {
  const catX = xF + 1.35, mufX = xF + 2.2;
  if (L.cat) {
    c.setLineDash([0.12, 0.1]); strokeRect(catX - 0.3, tailY - 0.28, 0.6, 0.56, null, rgba(P.red, 0.8), 1.2); c.setLineDash([]);
    label('CAT DELETE', catX, tailY - 0.55, P.red, 9);
  } else {
    c.beginPath(); c.roundRect(catX - 0.3, tailY - 0.28, 0.6, 0.56, 0.12); c.fillStyle = metal.can; c.fill(); c.strokeStyle = line; c.lineWidth = px(1.5); c.stroke();
    c.strokeStyle = rgba(fg, 0.4); c.lineWidth = px(1); c.beginPath();
    for (const dx of [-0.15, 0, 0.15]) { c.moveTo(catX + dx, tailY - 0.2); c.lineTo(catX + dx, tailY + 0.2); }
    c.stroke();
  }
  if (L.pipes) label('STRAIGHT PIPES', mufX, tailY + 0.6, P.red, 9);
  else {
    const mh = L.muf ? 0.5 : 0.75;
    c.beginPath(); c.roundRect(mufX - 0.32, tailY - mh / 2, 0.64, mh, 0.2); c.fillStyle = metal.can; c.fill();
    c.strokeStyle = L.muf ? mix(line, P.red, 0.5) : line; c.lineWidth = px(1.5); c.stroke();
    if (L.muf) {
      // a perforated straight-through core
      c.strokeStyle = rgba(P.red, 0.6); c.lineWidth = px(1); c.setLineDash([0.04, 0.06]); c.beginPath();
      c.moveTo(mufX - 0.3, tailY); c.lineTo(mufX + 0.3, tailY); c.stroke(); c.setLineDash([]);
      label('FREE-FLOW', mufX, tailY + 0.6, P.red, 9);
    }
  }
}

// on the collector before the turbo, venting through a screamer pipe
function drawWastegate({ circle, poly, label, L, now, fg, line, fill2, xF, collY, pipeCol }) {
  if (!(L.wg && L.turbo)) return;
  const wx = xF - 1.4, open = now.wastegate;
  poly([[wx, collY], [wx, collY + 0.6]], pipeCol, 0.16);
  circle(wx, collY, 0.2, fill2, open > 0 ? P.magenta : line, 1.5);
  if (open > 0) for (let k = 0; k < 3; k++) circle(wx + (Math.random() - 0.5) * 0.15, collY + 0.72 + k * 0.18, 0.05 + 0.05 * k, rgba(fg, 0.3 * open));
  label(`WG ${L.wg}`, wx, collY - 0.45, P.magenta, 9);
}

// out of the tailpipe
function drawPuffs({ circle, fg, xF, tailY, puffs }) {
  for (const p of puffs) circle(xF + 2.7 + p.x, tailY + p.y, 0.1 + p.life * 0.3, rgba(LIGHT ? P.muted : fg, 0.3 * (1 - p.life / p.max) ** 2));
}

// a snail: volute spiral and a fast impeller
function drawTurbo({ c, px, circle, tube, label, L, fg, metal, xF, tailY, plenumEnd, turboAngle }) {
  if (!L.turbo) return;
  if (!L.ic) tube([[xF - 0.3, PLENUM], [plenumEnd, PLENUM]], mix(P.background, P.magenta, 0.55), 0.22);   // straight into the intake
  c.beginPath();
  for (let a = 0; a <= Math.PI * 2.1; a += 0.1) { const r = 0.6 + a * 0.07; c.lineTo(xF + Math.cos(a) * r, tailY + Math.sin(a) * r); }
  c.fillStyle = metal.turbo; c.fill();
  c.strokeStyle = P.magenta; c.lineWidth = px(2); c.stroke();
  circle(xF, tailY, 0.56, mix(P.background, P.magenta, 0.12), mix(P.background, P.magenta, 0.6), 1.2);      // the compressor's eye
  c.strokeStyle = mix(P.magenta, fg, 0.3); c.lineWidth = px(1.5); c.beginPath();
  for (let i = 0; i < 7; i++) { const a = turboAngle + i * Math.PI * 2 / 7; c.moveTo(xF, tailY); c.quadraticCurveTo(xF + Math.cos(a + 0.6) * 0.3, tailY + Math.sin(a + 0.6) * 0.3, xF + Math.cos(a) * 0.5, tailY + Math.sin(a) * 0.5); }
  c.stroke();
  label(`TURBO LV ${L.turbo}`, xF + 0.2, PLENUM - 1.7, P.magenta);
}

// a belt-driven blower over the flywheel, two lobed rotors turning with the crank
function drawSupercharger({ c, px, circle, poly, tube, label, L, fg, metal, xF, plenumEnd, crankDeg }) {
  if (!L.sc) return;
  const sx = xF - 0.1, sy = -3.8, type = SC_TYPES.indexOf(scType(L.sc));
  const from = type === 2 ? sy : sy + 0.45;                // a snail is round: its belt comes out from behind it
  poly([[sx - 0.35, from], [xF - 0.42, 0]], rgba(fg, 0.6), 0.06);
  poly([[sx + 0.35, from], [xF + 0.42, 0]], rgba(fg, 0.6), 0.06);
  circle(xF, 0, 0.45, null, rgba(fg, 0.6), 1.2);
  if (!L.ic) tube([[sx, sy - 0.45], [sx, PLENUM], [plenumEnd, PLENUM]], mix(P.background, P.magenta, 0.55), 0.22);
  if (type === 2) {
    // centrifugal: a small snail like the turbo's
    c.beginPath();
    for (let a = 0; a <= Math.PI * 2.1; a += 0.1) { const r = 0.32 + a * 0.04; c.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r); }
    c.fillStyle = metal.blower; c.fill(); c.strokeStyle = P.magenta; c.lineWidth = px(2); c.stroke();
    c.strokeStyle = mix(P.magenta, fg, 0.3); c.lineWidth = px(1.2); c.beginPath();
    for (let i = 0; i < 6; i++) { const a = crankDeg * 0.05 + i * Math.PI / 3; c.moveTo(sx, sy); c.lineTo(sx + Math.cos(a) * 0.28, sy + Math.sin(a) * 0.28); }
    c.stroke();
  } else {
    c.beginPath(); c.roundRect(sx - 0.65, sy - 0.45, 1.3, 0.9, 0.2);
    c.fillStyle = metal.blower; c.fill(); c.strokeStyle = P.magenta; c.lineWidth = px(2); c.stroke();
    const lobes = type === 1 ? 4 : 3, rot = crankDeg * Math.PI / 180 * 1.5;
    for (const [rx, dir] of [[sx - 0.3, 1], [sx + 0.3, -1]]) {
      c.strokeStyle = mix(P.magenta, fg, 0.3); c.lineWidth = px(1.3); c.beginPath();
      for (let i = 0; i < lobes; i++) { const a = dir * rot + i * Math.PI * 2 / lobes; c.moveTo(rx, sy); c.lineTo(rx + Math.cos(a) * 0.26, sy + Math.sin(a) * 0.26); }
      c.stroke();
      circle(rx, sy, 0.06, fg);
    }
  }
  label(`${scType(L.sc).toUpperCase()} SC LV ${L.sc}`, sx, sy + 0.8, P.magenta, 10);
}

// the hot charge air drops through it, then rises into the end of the intake plenum
function drawIntercooler({ c, px, strokeRect, tube, label, L, fg, xF, tailY, end2, plenumEnd }) {
  if (!L.ic) return;
  const ix = xF + 0.9, iy = -5.7, iw = 1.7, ih = 1.3;
  const charge = mix(P.magenta, P.cyan, 0.6);
  if (L.sc || L.turbo) {             // an explosion can take the charger and leave the intercooler
    tube(L.sc ? [[xF + 0.55, -3.8], [xF + 0.7, -3.8], [xF + 0.7, iy + 0.3], [ix, iy + 0.3]] : [[xF + 0.55, tailY + 0.5], [xF + 0.55, iy + 0.3], [ix, iy + 0.3]], mix(P.background, P.magenta, 0.55), 0.22);
    tube([[ix, iy + ih - 0.3], [end2 + 0.5, iy + ih - 0.3], [end2 + 0.5, PLENUM], [plenumEnd, PLENUM]], mix(P.background, charge, 0.55), 0.22);
  }
  const g = c.createLinearGradient(ix, 0, ix + iw, 0);
  g.addColorStop(0, rgba(P.magenta, 0.25)); g.addColorStop(1, rgba(P.cyan, 0.25));
  strokeRect(ix, iy, iw, ih, g, mix(fg, P.cyan, 0.4), 1.5);
  c.strokeStyle = rgba(fg, 0.5); c.lineWidth = px(1); c.beginPath();
  const finsIC = 4 + 3 * L.ic;
  for (let i = 1; i < finsIC; i++) { const x = ix + iw * i / finsIC; c.moveTo(x, iy + 0.08); c.lineTo(x, iy + ih - 0.08); }
  c.stroke();
  label(`INTERCOOLER LV ${L.ic}`, ix + iw / 2, L.sc ? iy - 0.35 : iy + ih + 0.45, mix(P.cyan, P.magenta, 0.3));
}

// on the turbo outlet
function drawBlowOffValve({ strokeRect, poly, tube, label, L, fill2, xF, tailY }) {
  if (!(L.bov && L.turbo)) return;
  const bx = xF + 0.55, by = tailY + 0.85;
  if (!L.ic) tube([[bx, tailY + 0.5], [bx, by]], mix(P.background, P.magenta, 0.55), 0.22);
  strokeRect(bx - 0.16, by - 0.15, 0.32, 0.3, fill2, P.magenta, 1.5);
  poly([[bx + 0.16, by], [bx + 0.32, by - 0.12]], P.magenta, 0.06);
  label('BOV', bx + 0.62, by, P.magenta, 9);
}

function drawBlock({ c, strokeRect, line, metal, cyls, end }) {
  strokeRect(-S / 2, -4.6, end + S, 3.4, metal.block, line, 2);
  // water jacket between and beside the bores
  c.fillStyle = metal.jacket;
  for (let i = 0; i <= cyls.length; i++) c.fillRect(i * S - S / 2 - 0.09, -4.35, 0.18, 2.8);
  c.fillRect(-S / 2 + 0.1, -4.5, end + S - 0.2, 0.12);
}

// The valve train at `phase`: a camshaft over each valve pushes it open through a bucket follower. y grows downwards.
const SEAT = -4.73, BUCKET = -6.1, LIFT = 0.32;          // a closed valve's face, its follower's top, and the most it opens
const camBase = parts => 0.22 - 0.01 * Math.min(parts.cam, 6);      // a sport cam's base circle is smaller, so its lobe lifts more
const boreWidth = parts => 1.9 * (1 + Math.min(0.24, 0.012 * parts.bore));
// how far the cam holds a valve open: exhaust 180–360, intake 360–540, each longer by the overlap
function camLift(phase, side, parts) {
  const ov = valveOverlap(parts) / 2, t = (((phase - (side === 'in' ? 360 : 180) + ov) % 720) + 720) % 720;      // exhaust closes late, intake opens early
  return t < 180 + 2 * ov ? Math.sin(t / (180 + 2 * ov) * Math.PI) * LIFT : 0;
}
// how far the valve really is off its seat. Floating valves come off the cam: they bounce twice on their seats after closing.
function valveLift(phase, side, parts, float) {
  const ov = valveOverlap(parts) / 2, late = (((phase - (side === 'in' ? 540 : 360) - ov) % 720) + 720) % 720;
  return camLift(phase, side, parts) || (late < 160 ? Math.abs(Math.sin(late / 80 * Math.PI)) * 0.24 * float * (1 - late / 160) : 0);
}
// The cam's outline round its shaft at (x, y): what now points down is what presses the follower, and the point `b` degrees
// further round gets there 2b crank degrees later, as the cam turns at half crank speed.
function camOutline(phase, side, parts, x) {
  const base = camBase(parts), y = BUCKET - base;
  return Array.from({ length: 60 }, (_, k) => {
    const b = k * Math.PI / 30, r = base + camLift(phase + 12 * k, side, parts);
    return [x + r * Math.sin(b), y + r * Math.cos(b)];
  });
}

// how strongly floating valves glow, 0 to 1: it can be seen by the time the player is told of the fault, then grows
const floatGlow = float => 0.25 * Math.min(1, float * FAULT_MAX / FAULT_SHOWS_AT) + 0.55 * float;
// the pent roof of the combustion chamber, from left to right, `w` either side of the bore's centre line
function chamberRoof(c, w) {
  for (const [at, y] of [[-1, DECK], [-0.84, -4.72], [-0.2, -4.86], [0.2, -4.86], [0.84, -4.72], [1, DECK]]) c.lineTo(at * w, y);
}

// the head on the block, with its chambers, ports and spring pockets, and the cam cover with a window cut into it over each
// cylinder. Everything that moves in them is drawn over it.
function drawHead({ c, px, strokeRect, L, fg, line, fill, metal, cyls, end, bw, appear }) {
  c.beginPath(); c.roundRect(-S / 2 + 0.06, -7.05, end + S - 0.12, 1.2, [0.4, 0.4, 0, 0]);
  c.fillStyle = metal.cover; c.fill(); c.strokeStyle = line; c.lineWidth = px(2); c.stroke();
  for (const { i, x } of cyls) {
    c.save(); c.translate(x, 0);                          // one head, drawn about its own cylinder
    c.globalAlpha = appear[i];
    strokeRect(-1.2, -6.95, 2.4, 1.1, P.background, mix(P.background, fg, 0.3), 1);
    strokeRect(-S / 2 + 0.06, -5.85, S - 0.12, 1.35, metal.head, line, 1.5);
    c.beginPath(); chamberRoof(c, bw / 2); c.closePath(); c.fillStyle = P.background; c.fill(); c.strokeStyle = line; c.lineWidth = px(1.2); c.stroke();
    // intake port on the left, exhaust port on the right
    for (const [side, out] of [[-1, 1.3], [1, 1.38]]) {
      for (const [col, w] of [[line, 0.42], [P.background, 0.34]]) {
        c.beginPath(); c.moveTo(side * bw * 0.27, -4.76); c.quadraticCurveTo(side * bw * 0.4, -5.3, side * out, -5.3);
        c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'butt'; c.stroke();
      }
      strokeRect(side * bw * 0.27 - 0.21, -5.85, 0.42, 0.6, fill, mix(P.background, fg, 0.35), 1);       // spring pocket
    }
    c.restore();
  }
  c.globalAlpha = 1;
}

// bore, valves, cams, spark, piston, rod and crank web of each one
function drawCylinders({ c, px, strokeRect, circle, poly, label, L, now, fg, line, fill2, metal, far, cyls, bw, phaseOf, misses, clock, appear }) {
  for (const { i, x: bore } of cyls) {
    const x = 0;                                          // drawn about its own crank axis, wherever that is
    c.save(); c.translate(bore, 0);
    c.globalAlpha = appear[i];
    const phase = phaseOf(i);
    const { e, wrist, pinX, pinY, crown: top, dome } = pistonAt(phase, L);
    const adv = sparkAdvance(L), sinceSpark = (phase + adv) % 720;   // spark fires adv° before TDC
    // bore
    strokeRect(x - bw / 2, DECK, bw, 3.25, metal.bore, line, 1.5);
    // the charge, from the piston up into the chamber in the head
    const charge = paint => {
      const w = bw / 2 - 0.03;
      c.beginPath(); c.moveTo(-w, top); c.lineTo(-w, DECK); chamberRoof(c, w); c.lineTo(w, top); c.closePath();
      c.fillStyle = paint; c.fill();
    };
    // combustion: bright on the power stroke
    const missed = misses[i], burn = missed ? 0 : sinceSpark < 20 ? sinceSpark / 20 : sinceSpark < 140 + adv ? 1 - (sinceSpark - 20) / (120 + adv) : 0;
    if (burn > 0) { c.globalAlpha = appear[i] * burn; charge(metal.fire); c.globalAlpha = appear[i]; }
    // intake charge (cool blue) on the intake stroke
    if (phase > 360 && phase < 540) charge(rgba(P.cyan, 0.18 * Math.sin((phase - 360) / 180 * Math.PI)));
    // valves, each with its spring, follower and cam
    for (const [side, vx, col] of [['in', -bw * 0.27, P.cyan], ['ex', bw * 0.27, P.orange]]) {
      const lift = valveLift(phase, side, L, now.valveFloat), seat = SEAT + lift, cap = BUCKET + 0.14 + lift;
      // head, stem and bucket, in one piece
      c.beginPath();
      for (const [dx, y] of [[-0.27, seat], [-0.21, seat - 0.08], [-0.05, seat - 0.16], [-0.05, cap], [-0.2, cap], [-0.2, BUCKET + lift],
        [0.2, BUCKET + lift], [0.2, cap], [0.05, cap], [0.05, seat - 0.16], [0.21, seat - 0.08], [0.27, seat]]) c.lineTo(vx + dx, y);
      c.closePath(); c.fillStyle = mix(P.background, col, 0.6); c.fill(); c.strokeStyle = col; c.lineWidth = px(1.2); c.stroke();
      // the spring, squeezed as the valve opens: stiffer ones have more turns at every level, the last with titanium retainers
      const turns = 3 + 2 * L.springs;
      poly(Array.from({ length: turns + 1 }, (_, k) => [vx + (k % 2 ? 0.17 : -0.17), cap + (-5.25 - cap) * k / turns]),
        L.springs ? P.yellow : mix(P.background, fg, 0.6), px(1.5));
      if (L.springs) poly([[vx - 0.2, cap], [vx + 0.2, cap]], L.springs >= 3 ? P.accent : fg, px(3));
      // over the valve and its spring, which would otherwise hide it, and wider than the stem, to show as a halo round it
      if (now.valveFloat > 0) poly([[vx, BUCKET + lift], [vx, seat - 0.02]], rgba(P.red, floatGlow(now.valveFloat)), Math.max(px(9), 0.22));
      // cam lobe on the follower, on its shaft
      c.beginPath(); for (const [cx, cy] of camOutline(phase, side, L, vx)) c.lineTo(cx, cy); c.closePath();
      c.fillStyle = metal.follower; c.fill(); c.strokeStyle = L.cam ? P.yellow : fg; c.lineWidth = px(1.5); c.stroke();
      circle(vx, BUCKET - camBase(L), 0.07, fg);
    }
    // spark plug, down through the head into the chamber, and its spark
    strokeRect(-0.07, -5.95, 0.14, 0.4, mix(P.background, fg, 0.75), null);                 // insulator
    strokeRect(-0.15, -5.55, 0.3, 0.17, mix(P.background, fg, 0.45), fg, 1);                // hex
    strokeRect(-0.1, -5.38, 0.2, 0.54, mix(P.background, fg, 0.35), fg, 1);                 // thread
    poly([[0, -4.84], [0, -4.74]], fg, 0.05);
    if (sinceSpark < 24 && !missed) {
      c.strokeStyle = P.yellow; c.lineWidth = px(2); c.beginPath();
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + clock * 20; c.moveTo(x, -4.7); c.lineTo(x + Math.cos(a) * 0.22, -4.7 + Math.sin(a) * 0.22); }
      c.stroke();
    }
    // crank: the counterweight opposite the pin, and the web that carries the pin
    const out = Math.atan2(pinY, pinX), web = (r, spread) => [r * Math.cos(out + spread), r * Math.sin(out + spread)];
    c.beginPath(); c.arc(0, 0, 1.0, out + Math.PI - 1.15, out + Math.PI + 1.15); c.lineTo(...web(0.34, 1.9)); c.lineTo(...web(0.34, -1.9)); c.closePath();
    c.fillStyle = metal.crank; c.fill(); c.strokeStyle = line; c.lineWidth = px(1.5); c.stroke();
    c.beginPath(); c.moveTo(...web(0.36, 1.7)); c.lineTo(pinX - 0.3 * Math.sin(out), pinY + 0.3 * Math.cos(out));
    c.arc(pinX, pinY, 0.3, out + Math.PI / 2, out - Math.PI / 2, true); c.lineTo(...web(0.36, -1.7)); c.arc(0, 0, 0.36, out - 1.7, out + 1.7); c.closePath();
    c.fillStyle = metal.crank; c.fill(); c.strokeStyle = line; c.stroke();
    circle(0, 0, 0.24, fill2, fg, 2);
    // piston: crown, ring grooves and a skirt cut away for the rod
    const pw = bw - 0.1, foot = wrist + SKIRT;
    c.beginPath(); c.moveTo(-pw / 2, top);
    if (dome) c.ellipse(0, top, pw * 0.36, dome, 0, Math.PI, Math.PI * 2);
    c.lineTo(pw / 2, top); c.lineTo(pw / 2, foot); c.lineTo(pw * 0.3, foot);
    c.quadraticCurveTo(pw * 0.26, wrist - 0.2, 0, wrist - 0.2); c.quadraticCurveTo(-pw * 0.26, wrist - 0.2, -pw * 0.3, foot);
    c.lineTo(-pw / 2, foot); c.closePath();
    c.fillStyle = metal.piston; c.fill(); c.strokeStyle = P.accent; c.lineWidth = px(2); c.stroke();
    c.strokeStyle = rgba(P.accent, 0.8); c.lineWidth = px(1.2); c.beginPath();
    for (const dy of [0.13, 0.25, 0.37]) for (const side of [-1, 1]) { c.moveTo(side * pw / 2, top + dy); c.lineTo(side * pw * 0.28, top + dy); }
    c.stroke();
    // con rod: wide at the crank end, narrow at the piston, on a split big-end bearing
    const along = Math.atan2(pinY - wrist, pinX - e), across = [-Math.sin(along), Math.cos(along)];
    const at = (px_, py, w) => [px_ + across[0] * w, py + across[1] * w];
    c.beginPath(); c.moveTo(...at(e, wrist, 0.11)); c.lineTo(...at(pinX, pinY, 0.2)); c.lineTo(...at(pinX, pinY, -0.2)); c.lineTo(...at(e, wrist, -0.11)); c.closePath();
    const steel = metal.steel;
    c.fillStyle = steel; c.fill(); c.strokeStyle = fg; c.lineWidth = px(1.2); c.stroke();
    poly([[e, wrist], [pinX, pinY]], mix(P.background, fg, 0.2), 0.07);
    circle(pinX, pinY, 0.32, steel, fg, 1.2); circle(pinX, pinY, 0.19, fill2, fg, 1.5);
    circle(e, wrist, 0.18, steel, fg, 1.2); circle(e, wrist, 0.09, P.background, e ? P.yellow : fg, 1.5);
    label(`CYL ${i + 1}`, bore, far ? 1.7 : 2.95, burn > 0.3 ? P.orange : DIM);
    c.restore();
  }
  c.globalAlpha = 1;
}

// iridium plugs: a bright threaded shank down through each head to a fine tip in the chamber, with more thread every level
function drawIridiumPlugs({ c, px, strokeRect, poly, note, L, fg, cyls, end, appear }) {
  if (!L.plugs) return;
  const metal = mix(fg, P.cyan, 0.5), turns = 2 + 2 * L.plugs;
  for (const { i, x } of cyls) {
    c.globalAlpha = appear[i];
    strokeRect(x - 0.13, -5.6, 0.26, 0.7, mix(P.background, metal, 0.35), metal, 1.5);
    c.strokeStyle = metal; c.lineWidth = px(1); c.beginPath();
    for (let k = 1; k < turns; k++) { const y = -5.6 + 0.7 * k / turns; c.moveTo(x - 0.13, y + 0.03); c.lineTo(x + 0.13, y - 0.03); }
    c.stroke();
    poly([[x, -4.9], [x, -4.66]], metal, 0.05);
  }
  c.globalAlpha = 1;
  note(`IRIDIUM ${L.plugs}`, end + S / 2 + 0.15, -4.15, metal, 9, 'left');
}

// a coil on top of every plug, between the cams: a turn more of winding with every level
function drawCoilPacks({ c, px, strokeRect, note, L, fill2, cyls, appear }) {
  if (!L.coils) return;
  for (const { i, x } of cyls) {
    c.globalAlpha = appear[i];
    strokeRect(x - 0.12, -6.95, 0.24, 1.0, fill2, P.yellow, 1.5);
    c.strokeStyle = P.yellow; c.lineWidth = px(1.2); c.beginPath();
    for (let k = 0; k <= L.coils; k++) { const y = -6.8 + 0.5 * k / L.coils; c.moveTo(x - 0.12, y + 0.05); c.lineTo(x + 0.12, y - 0.05); }
    c.stroke();
  }
  c.globalAlpha = 1;
  note('COILS', -S / 2 - 1.15, -6.7, P.yellow, 9, 'right');
}

// one per cylinder, angled into the intake side of its head: fatter with every level, spraying on the intake stroke
function drawInjectors({ c, poly, L, fg, cyls, phaseOf, appear }) {
  if (!L.inj) return;
  const w = 0.13 + 0.01 * Math.min(L.inj, 8);
  for (const { i, x } of cyls) {
    const phase = phaseOf(i);
    c.globalAlpha = appear[i];
    const body = [[x - 1.05, -5.95], [x - 0.93, -5.55]];
    poly(body, fg, w + 0.05); poly(body, P.orange, w);
    poly([[x - 0.93, -5.55], [x - 0.85, -5.28]], fg, 0.07);                      // the nozzle, into the port
    if (phase > 360 && phase < 540) for (const dx of [-0.1, 0.02, 0.14]) poly([[x - 0.84, -5.24], [x - 0.76 + dx, -4.96]], rgba(P.orange, 0.7), 0.025);
  }
  c.globalAlpha = 1;
}

// the main shaft through to the flywheel, behind the cranks, rods and pistons that move on it. drawFarCrankshaft brings a V's other one there.
function drawCrankshaft({ poly, fg, far, end, xF }) {
  poly([[-S / 2 - 0.25, 0], [far ? end + S / 2 : xF, 0]], mix(P.background, fg, 0.55), 0.26);
}

// crankcase, and under the near bank the oil pan
function drawCrankcase({ c, px, label, L, rpm, line, metal, bank, far, end, n, xF, clock }) {
  // crankcase
  c.beginPath(); c.roundRect(-S / 2, -1.2, end + S, 2.6, [0, 0, 0.5, 0.5]);
  c.strokeStyle = line; c.lineWidth = px(2.5); c.stroke();
  if (!far) {
    c.beginPath(); c.moveTo(-S / 2 + 0.2, 1.4); c.lineTo(-S / 2 + 0.6, 2.4); c.lineTo(end + S / 2 - 0.6, 2.4); c.lineTo(end + S / 2 - 0.2, 1.4); c.fillStyle = metal.pan; c.fill(); c.stroke();
    c.beginPath();
    for (let x = -S / 2 + 0.45; x <= end + S / 2 - 0.45; x += 0.1) c.lineTo(x, 1.9 + Math.sin(x * 3 + clock * 4) * 0.04 * Math.min(1, rpm / 800));
    c.strokeStyle = rgba(P.yellow, 0.7); c.lineWidth = px(1.5); c.stroke();
    if (L.comp) label(`COMPRESSION ${compressionRatio(L)}`, end / 2, 2.15, DIM, 9);
  }
  if (far) label(`V${n}`, xF - bank.dx + 0.3, 2.4, P.accent, 13, 'left');
}

// bigger with the forged crank, smaller and drilled when it's the light one
function drawFlywheel({ c, px, circle, label, L, fg, metal, xF, fr, crankDeg }) {
  const rot = crankDeg * Math.PI / 180;
  circle(xF, 0, fr, metal.flywheel, fg, 2);
  c.strokeStyle = rgba(fg, 0.7); c.lineWidth = px(1.2); c.beginPath();
  for (let i = 0; i < 40; i++) { const a = rot + i * Math.PI / 20; c.moveTo(xF + Math.cos(a) * fr, Math.sin(a) * fr); c.lineTo(xF + Math.cos(a) * (fr - 0.14), Math.sin(a) * (fr - 0.14)); }
  c.stroke();
  c.strokeStyle = P.accent; c.lineWidth = px(3); c.beginPath();
  for (let i = 0; i < 5; i++) { const a = rot + i * Math.PI * 2 / 5; c.moveTo(xF + Math.cos(a) * 0.3, Math.sin(a) * 0.3); c.lineTo(xF + Math.cos(a) * (fr - 0.3), Math.sin(a) * (fr - 0.3)); }
  c.stroke();
  circle(xF, 0, fr - 0.3, null, rgba(fg, 0.5), 1);
  if (L.fly) for (let i = 0; i < 5; i++) {
    const a = rot + (i + 0.5) * Math.PI * 2 / 5;
    circle(xF + Math.cos(a) * fr * 0.6, Math.sin(a) * fr * 0.6, 0.2, P.background, rgba(fg, 0.6), 1);
  }
  circle(xF, 0, 0.3, fg);
  label(L.fly ? `LIGHT FLYWHEEL LV ${L.fly}` : `FLYWHEEL${L.crank ? ' LV ' + L.crank : ''}`, xF, fr + 0.6, L.fly ? P.accent : DIM);
}

// along the head at the injectors' tops, behind the valve gear, coloured by the fuel in it
function drawFuelRail({ poly, note, L, fg, end }) {
  if (!L.race) return;
  const fuelCol = [fg, P.yellow, P.green, P.blue][L.race];
  poly([[-1.25, -5.95], [end + S / 2 - 0.5, -5.95]], rgba(fuelCol, 0.85), 0.11);      // from just before the first injector
  // a short tag (98, E85, RACE): all that fits between the radiator and the timing belt
  note(FUEL_TYPES[L.race].replace(/^pump | fuel$/i, '').toUpperCase(), BELT_X - 0.6, -6.3, fuelCol, 9, 'right');
}

// a cone filter out past the block, piped to the throttle and on into the plenum
function drawColdAirIntake({ c, px, tube, label, L, fg }) {
  if (!L.cai) return;
  const ax2 = -S / 2 - 1.55, ay2 = PLENUM;
  tube([[ax2 + 0.1, ay2], [-S / 2 + 0.1, ay2]], mix(P.background, P.cyan, 0.5), 0.26);
  c.beginPath(); c.moveTo(ax2 + 0.15, ay2 - 0.22); c.lineTo(ax2 - 0.75, ay2 - 0.4); c.lineTo(ax2 - 0.75, ay2 + 0.4); c.lineTo(ax2 + 0.15, ay2 + 0.22); c.closePath();
  c.fillStyle = rgba(P.cyan, 0.15); c.fill(); c.strokeStyle = mix(fg, P.cyan, 0.5); c.lineWidth = px(1.5); c.stroke();
  c.strokeStyle = rgba(fg, 0.45); c.lineWidth = px(1); c.beginPath();
  for (let i = 1; i < 3 + L.cai * 2; i++) { const t2 = i / (3 + L.cai * 2), xx = ax2 + 0.15 - 0.9 * t2, hh = 0.22 + 0.18 * t2; c.moveTo(xx, ay2 - hh); c.lineTo(xx, ay2 + hh); }
  c.stroke();
  label(`COLD AIR LV ${L.cai}`, ax2 - 0.3, ay2 - 0.7, DIM, 9);
}

// individual throttle bodies: one butterfly per cylinder, velocity stack trumpets on top. An explosion can leave the
// trumpets without the bodies, and they still add torque, so they show alone, standing on the plenum.
function drawThrottleBodies({ c, px, note, L, throttle, fg, cyls, appear }) {
  if (!L.itb && !L.stack) return;
  const stackLen = L.stack ? 0.2 + 0.15 * L.stack : 0;
  for (const { i, x } of cyls) {
    c.globalAlpha = appear[i];
    const tx = x + RUNNER;
    if (stackLen) {
      c.beginPath(); c.moveTo(tx - 0.2, PLENUM - 0.22); c.quadraticCurveTo(tx - 0.2, PLENUM - 0.22 - stackLen, tx - 0.36, PLENUM - 0.28 - stackLen);
      c.moveTo(tx + 0.2, PLENUM - 0.22); c.quadraticCurveTo(tx + 0.2, PLENUM - 0.22 - stackLen, tx + 0.36, PLENUM - 0.28 - stackLen);
      c.strokeStyle = mix(fg, P.orange, 0.5); c.lineWidth = px(2); c.stroke();
    }
    if (!L.itb) continue;
    c.strokeStyle = mix(fg, P.green, throttle); c.lineWidth = px(2);
    c.beginPath(); c.arc(tx, PLENUM, 0.22, 0, Math.PI * 2); c.fillStyle = P.background; c.fill(); c.stroke();
    c.beginPath(); const ta = Math.PI / 2 - throttle * Math.PI / 2.2; c.moveTo(tx - Math.cos(ta) * 0.22, PLENUM - Math.sin(ta) * 0.22); c.lineTo(tx + Math.cos(ta) * 0.22, PLENUM + Math.sin(ta) * 0.22); c.stroke();
  }
  c.globalAlpha = 1;
  const text = !L.itb ? `STACKS LV ${L.stack}` : L.stack ? `ITB + STACKS LV ${L.stack}` : 'ITB';
  note(text, -S / 2 - 0.45, PLENUM - 0.5 - stackLen, L.itb && throttle > 0.1 ? P.green : DIM, 10, 'right');
}

// blue blocks under the oil pan, buzzing with the engine
function drawSolidMounts({ strokeRect, label, L, now, end }) {
  if (!L.mounts) return;
  for (const mx of [-S / 2 + 0.5, end + S / 2 - 0.5]) {
    const j = now.turning ? (Math.random() - 0.5) * 0.03 : 0;
    strokeRect(mx - 0.3 + j, 2.4, 0.6, 0.32, rgba(P.blue, 0.35), P.blue, 1.5);
  }
  label('SOLID MOUNTS', -S / 2 + 0.1, 2.6, P.blue, 9, 'right');
}

// bolted behind the flywheel: the engaged gear, and a gear pair (straight or helical teeth)
function drawGearbox({ c, px, circle, label, L, gearNo, fg, line, metal, xF, fr, crankDeg }) {
  if (!L.gbox) return;
  const gx = xF + fr + 0.25, gw = 1.75, gh = 2.2;
  c.beginPath(); c.moveTo(gx, -gh / 2); c.lineTo(gx + gw, -gh / 2 + 0.3); c.lineTo(gx + gw, gh / 2 - 0.3); c.lineTo(gx, gh / 2); c.closePath();
  c.fillStyle = metal.gearbox; c.fill(); c.strokeStyle = gearNo ? P.blue : line; c.lineWidth = px(2); c.stroke();
  const spin = crankDeg * Math.PI / 180 * (gearNo ? gearRatio(gearNo) : 0.2);
  for (const [cx, cy, gr, dir] of [[gx + 0.55, -0.35, 0.38, 1], [gx + 0.55 + 0.38 + 0.28, -0.35, 0.26, -1.46]]) {
    circle(cx, cy, gr, null, rgba(fg, 0.7), 1.2);
    c.strokeStyle = rgba(fg, 0.7); c.lineWidth = px(1.2); c.beginPath();
    const teeth = Math.round(gr * 30);
    for (let i = 0; i < teeth; i++) {
      const a = spin * dir + i * Math.PI * 2 / teeth, skew = L.scg ? 0 : 0.18;   // helical teeth lean, straight-cut ones don't
      c.moveTo(cx + Math.cos(a) * gr, cy + Math.sin(a) * gr); c.lineTo(cx + Math.cos(a + skew) * (gr + 0.08), cy + Math.sin(a + skew) * (gr + 0.08));
    }
    c.stroke();
  }
  label(gearNo ? String(gearNo) : 'N', gx + gw / 2, 0.55, gearNo ? P.blue : DIM, 16);
  label(`${gearCount(L)}-SPEED`, gx + gw / 2, gh / 2 + 0.4, P.blue, 9);
  if (L.scg) label(L.dog ? 'DOG BOX' : 'STRAIGHT-CUT', gx + gw / 2, gh / 2 + 0.75, P.blue, 9);
}

// the single one: lights up when revving
function drawThrottleBody({ c, px, label, L, throttle, fg }) {
  if (!L.throttle || L.itb) return;
  const tx = -S / 2 - 0.3, ty = PLENUM;
  c.strokeStyle = mix(fg, P.green, throttle); c.lineWidth = px(2);
  c.beginPath(); c.arc(tx, ty, 0.3, 0, Math.PI * 2); c.fillStyle = P.background; c.fill(); c.stroke();
  c.beginPath(); const ta = Math.PI / 2 - throttle * Math.PI / 2.2; c.moveTo(tx - Math.cos(ta) * 0.3, ty - Math.sin(ta) * 0.3); c.lineTo(tx + Math.cos(ta) * 0.3, ty + Math.sin(ta) * 0.3); c.stroke();
  label('THROTTLE', tx, ty - 0.6, throttle > 0.1 ? P.green : DIM);
}

// a box up over the radiator: one lit lamp per map level, glowing red while it pulls power
function drawEcu({ c, px, strokeRect, circle, label, L, derate, fg, fill2, xR }) {
  if (!L.ecu) return;
  const ex = xR - 1.25, ey = -8.3, ew = 1.0, eh = 0.75, cutting = derate < 0.999;
  c.strokeStyle = rgba(fg, 0.6); c.lineWidth = px(1); c.beginPath();
  for (let i = 0; i < 5; i++) { const x = ex + 0.15 + i * 0.175; c.moveTo(x, ey + eh); c.lineTo(x, ey + eh + 0.12); }
  c.stroke();
  strokeRect(ex, ey, ew, eh, fill2, cutting ? P.red : mix(fg, P.cyan, 0.4), 1.5);
  for (let i = 0; i < 3; i++) circle(ex + 0.25 + i * 0.25, ey + 0.5, 0.07, i < L.ecu ? (cutting ? P.red : P.cyan) : rgba(fg, 0.2));
  label('ECU', ex + ew / 2, ey + 0.22, cutting ? P.red : DIM, 9);
}

// screwed into the flywheel end of the block, listening: a wire up to the head, a lamp per level, and rings when it hears a ping
function drawKnockSensor({ c, px, strokeRect, circle, poly, label, L, now, fg, line, fill2, end2 }) {
  if (!L.ksensor) return;
  const y = -2.45, hears = now.knock > 0.05, col = hears ? P.red : P.cyan;
  poly([[end2 + 0.3, y], [end2 + 0.3, y - 0.45], [end2 + 0.12, y - 0.7], [end2 + 0.12, -4.35]], rgba(fg, 0.6), 0.05);
  strokeRect(end2, y - 0.09, 0.16, 0.18, fill2, line, 1.2);
  strokeRect(end2 + 0.16, y - 0.2, 0.56, 0.4, fill2, col, 1.5);
  for (let i = 0; i < 3; i++) circle(end2 + 0.28 + i * 0.16, y, 0.05, i < L.ksensor ? col : rgba(fg, 0.2));
  if (hears) for (let i = 0; i < 2; i++) {
    c.beginPath(); c.arc(end2, y, 0.35 + 0.22 * i, Math.PI * 0.75, Math.PI * 1.25);
    c.strokeStyle = rgba(P.red, Math.min(1, now.knock) * (0.9 - 0.35 * i)); c.lineWidth = px(2); c.stroke();
  }
  label('KNOCK SENSOR', end2 + 0.1, y + 0.42, hears ? P.red : DIM, 9, 'left');
}

// An exploded engine: scorched, a jagged hole in every cylinder, smoke, and for a moment the flash and the pieces flying out.
function drawWreck({ c, px, circle, now, n, fg, debris, smoke, sinceBlast }) {
  if (!now.exploded) return;
  const at = i => { const { x, y } = cylinderAt(n, i); return { x, y: y - 3.2 }; };      // the middle of its bore
  for (let i = 0; i < n; i++) {
    const { x, y } = at(i);
    c.fillStyle = rgba(P.background, 0.55); c.fillRect(x - S / 2, y - 3, S, 7.4);
    c.beginPath();
    for (let j = 0; j < 14; j++) {                                     // the same ragged edge every frame
      const a = j * Math.PI / 7, r = j % 2 ? 0.55 + 0.12 * ((i + j) % 3) : 1.05 + 0.18 * ((i * 2 + j) % 4);
      c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 1.2);
    }
    c.closePath();
    c.fillStyle = P.background; c.fill(); c.strokeStyle = P.red; c.lineWidth = px(2.5); c.stroke();
    c.strokeStyle = rgba(P.red, 0.7); c.lineWidth = px(1.5); c.beginPath();
    for (const [dx, dy] of [[-1.35, -2.1], [1.3, -1.7], [1.4, 1.9], [-1.25, 2.3]]) {   // cracks running out of the hole
      c.moveTo(x + dx * 0.5, y + dy * 0.5); c.lineTo(x + dx * 0.8, y + dy * 0.6); c.lineTo(x + dx * 0.85, y + dy * 0.85); c.lineTo(x + dx, y + dy);
    }
    c.stroke();
  }
  for (const p of smoke) circle(at(p.cylinder).x + p.x, at(p.cylinder).y - 0.4 + p.y, 0.25 + p.life * 0.4, rgba(LIGHT ? P.muted : fg, 0.22 * (1 - p.life / p.max)));
  if (sinceBlast === null) return;                                       // it blew in an earlier visit
  const flash = 1 - sinceBlast / 0.7;
  if (flash > 0) for (let i = 0; i < n; i++) {
    const { x, y } = at(i);
    circle(x, y, 1 + sinceBlast * 6, rgba(P.orange, 0.6 * flash));
    circle(x, y, 0.6 + sinceBlast * 3.5, rgba(P.yellow, 0.8 * flash));
  }
  for (const p of debris) {
    const x = at(p.cylinder).x + p.x, y = at(p.cylinder).y + p.y;
    c.beginPath();
    for (const a of [0, 2, 3.6]) c.lineTo(x + Math.cos(p.angle + a) * p.size, y + Math.sin(p.angle + a) * p.size);
    c.closePath(); c.fillStyle = rgba(p.size > 0.22 ? P.orange : fg, Math.min(1, 2 * (1 - p.life / p.max))); c.fill();
  }
}

// The one marker every part with a milestone wears, however many it has passed: a star in a ring. Where it sits on each:
const MARKER_AT = {
  bore: ({ bw }) => [-bw / 2, DECK + 0.6],                                   // the first cylinder's wall
  inj: () => [-1.1, -6.1],                                                   // the top of the first injector
  turbo: ({ xF, tailY }) => [xF + 0.8, tailY - 0.7],
  sc: ({ xF }) => [xF + 0.6, -4.35],
  rad: ({ xR, rTop, rBot }) => [xR, (rTop + rBot) / 2],                     // the middle of the core, clear of its label
  fan: ({ xR, fanR, rTop, rBot }) => [xR - 1.1 - fanR * 1.7, (rTop + rBot) / 2 - fanR * 0.7],
  oil: ({ xR }) => [xR - 0.75, 1.75],                                        // its far corner, clear of the pump's label
  pump: () => [-S / 2 - 1.55, 0.2],
};
const MARKER_R = 7;                  // screen pixels, so it reads however small the engine is drawn
// where the markers are, as { id, x, y }
const markers = picture => Object.entries(MARKER_AT)
  .filter(([id]) => milestonesReached(UPGRADES.find(u => u.id === id), picture.L[id], picture.milestones))
  .map(([id, at]) => { const [x, y] = at(picture); return { id, x, y }; });
function drawMilestones(picture) {
  const { c, px, circle, L } = picture, r = px(MARKER_R);
  for (const { x, y } of markers(picture)) {
    circle(x, y, r, P.background, P.yellow, 1.5);
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5 - Math.PI / 2, out = r * (i % 2 ? 0.35 : 0.8);
      c.lineTo(x + Math.cos(a) * out, y + Math.sin(a) * out);
    }
    c.closePath(); c.fillStyle = P.yellow; c.fill();
  }
}

// Everything on the engine, back to front; the layers in an inner list make up a bank, and are drawn once for each. Each one draws itself and decides alone whether it shows, so fitting one part can
// never hide another: tests/engine-drawing.test.js checks that for the whole catalogue.
const ENGINE_LAYERS = [
  drawCoolingPipes, drawFarCrankshaft, drawRadiator, drawFan, drawOilCooler, drawSteam, drawSupercharger, drawIntercooler, drawInductionTrunk,
  [drawBlock, drawHead, drawFuelRail, drawCrankshaft, drawCylinders, drawIridiumPlugs, drawInjectors, drawCoilPacks, drawManifold,
    drawIntakeManifold, drawCrankcase, drawThrottleBodies],
  drawWaterPump, drawAccessoryBelt, [drawTimingBelt],
  drawTailpipe, drawCatAndMuffler, drawWastegate, drawPuffs, drawTurbo, drawBlowOffValve,
  drawFlywheel, drawColdAirIntake, drawSolidMounts,
  drawGearbox, drawThrottleBody, drawEcu, drawKnockSensor, drawMilestones, drawWreck,
];
