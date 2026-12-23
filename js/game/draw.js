'use strict';

function draw(dt) {
  clock += dt;
  if (clock > toastUntil) $('toast').classList.remove('show');
  const { rpm, throttle, boost } = engine, L = run.parts;
  const now = engine.conditions(L);                        // worked out once, for the sound and the drawing alike
  const live = state !== 'paused';
  if (live) {
    const vr = 1.1 * Math.pow(Math.max(rpm, 0) / 1000, 0.8);     // slowed down so the eye can follow
    crankDeg += vr * 360 * dt;
    // coolant dashes: saturate the speed and cap the per-frame step well under half the dash period
    // (0.52), otherwise high RPM strobes the dashes into marching backwards (wagon-wheel effect)
    const flowRaw = now.turning ? 0.6 + 0.12 * Math.min(L.pump, 20) + rpm / 4000 : 0;
    flow += Math.min(0.09, dt * 2.6 * Math.tanh(flowRaw / 2.6));
    fanAngle += dt * now.fanSpeed;
    turboAngle += dt * (vr * 2 + boost * 28);              // the impeller follows boost: lags in, spins down after a lift
    for (let i = 0; i < 8; i++) appear[i] = i < L.cyl ? Math.min(1, appear[i] + dt * 1.5) : 0;
    // exhaust puffs on each exhaust stroke
    const n = L.cyl, order = FIRING_ORDERS[n - 1];
    for (let i = 0; i < n; i++) {
      const cyc = Math.floor((crankDeg - order.indexOf(i) * 720 / n - 200) / 720);
      if (lastCycle[i] !== undefined && cyc > lastCycle[i] && puffs.length < 70) {
        puffs.push({ x: 0, y: 0, vx: 1.5 + rpm / 2500 + Math.random(), vy: -0.4 - Math.random() * 0.5, life: 0, max: 1.2 + Math.random() * 0.6 });
      }
      lastCycle[i] = cyc;
    }
    for (const p of puffs) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.98; }
    puffs = puffs.filter(p => p.life < p.max);
    if (now.boiling > 0 && steam.length < 30 && Math.random() < dt * Math.min(12, 2.4 + 12 * now.boiling)) {
      steam.push({ x: (Math.random() - 0.5) * 1.4, y: 0, vx: (Math.random() - 0.5) * 0.6, vy: -1 - Math.random(), life: 0, max: 1.4 + Math.random() });
    }
    for (const p of steam) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    steam = steam.filter(p => p.life < p.max);
  }
  // solid mounts: the engine's vibration shakes the whole view, harder at idle and on a dog-box shift
  if (live && state === 'playing' && L.mounts && now.turning) shake = Math.max(shake, 0.006 * (1.3 - 0.5 * throttle));
  updateAudio(now);
  render2D(dt, now);
  texture.needsUpdate = true;

  _setText($('money'), '$' + fmt(run.money));
  _setText($('rate'), `$${fmt(income.rate)} / s${run.knowhow ? `  ·  ×${run.bonus.toFixed(1)} know-how` : ''}`);
  _setText($('sound-btn'), _muted ? 'OFF' : 'ON');
  const rev = $('rev');
  rev.classList.toggle('locked', !L.throttle);
  rev.classList.toggle('held', revButton);
  rev.classList.toggle('hot', now.overheating);
  rev.style.setProperty('--t', throttle.toFixed(3));
  _setText($('rev-sub'), !L.throttle ? 'locked' : now.overheating ? 'too hot' : revButton || throttle > 0.05 ? `${Math.round(rpm)}` : 'hold');
  shopTimer -= dt;
  if (shopTimer <= 0) { shopTimer = 0.12; refreshShop(); }
}
