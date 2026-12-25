'use strict';

function draw(dt) {
  clock += dt;
  advanceToasts();
  const { rpm, throttle } = engine, L = run.parts;
  // worked out once, for the sound and the drawing alike; the wear is the run's, not the engine's
  const now = { ...engine.conditions(L), wear: run.wear, exploded: run.exploded };
  const live = state !== 'paused';
  if (live) motion.advance(dt, engine, now, L);
  // solid mounts: the engine's vibration shakes the whole view, harder at idle and on a dog-box shift
  if (live && state === 'playing' && L.mounts && now.turning) shake = Math.max(shake, 0.006 * (1.3 - 0.5 * throttle));
  // a badly worn engine shakes itself apart, harder the closer it gets
  if (live && state === 'playing' && now.wear > 0.5 && now.turning) shake = Math.max(shake, 0.02 * (now.wear - 0.5));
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
  _setText($('rev-sub'), !L.throttle ? 'locked' : now.exploded ? 'blown' : now.overheating ? 'too hot' : revButton || throttle > 0.05 ? `${Math.round(rpm)}` : 'hold');
  shopTimer -= dt;
  if (shopTimer <= 0) { shopTimer = 0.12; refreshShop(); }
}
