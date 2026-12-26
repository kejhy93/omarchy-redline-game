'use strict';

function draw(dt) {
  clock += dt;
  advanceToasts();
  awayClock.tick(Date.now());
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
  _setText($('rate'), `$${fmt(income.rate)} / s${revBonus(engine, L) > 1 ? `  ·  REV ×${REV_BONUS}` : ''}${run.knowhow ? `  ·  ×${run.bonus.toFixed(1)} know-how` : ''}`);
  _setText($('sound-btn'), _muted ? 'OFF' : 'ON');
  _setText($('confirm-btn'), confirmPerks ? 'ON' : 'OFF');
  if (state !== 'playing') dropPerkConfirm();           // paused: the first press is forgotten
  const guided = guideOn(guidePref, run.rebuilt);
  _setText($('guide-btn'), guided ? 'ON' : 'OFF');
  document.body.classList.toggle('guided', guided && state !== 'title');
  const says = guided ? guide.lines(run, engine) : { goal: '', warning: '' };
  _setText($('guide-goal'), says.goal);
  _setText($('guide-warn'), says.warning);
  const rev = $('rev');
  rev.classList.toggle('locked', !L.throttle);
  rev.classList.toggle('held', revButton || revToggle.on);
  rev.classList.toggle('hot', now.overheating);
  rev.style.setProperty('--t', throttle.toFixed(3));
  _setText($('rev-sub'), now.exploded ? 'blown' : !L.throttle ? 'locked' : now.overheating ? 'too hot' : revButton || throttle > 0.05 ? `${Math.round(rpm)}` : 'hold');
  const toggle = $('rev-toggle');
  toggle.classList.toggle('locked', !L.throttle || now.exploded);
  toggle.classList.toggle('on', revToggle.on);
  toggle.classList.toggle('hot', revToggle.on && now.overheating);
  _setText($('rev-toggle-sub'), revToggle.on ? `${Math.ceil(revToggle.left)}s left` : `${run.revSeconds}s · key '`);
  shopTimer -= dt;
  if (shopTimer <= 0) { shopTimer = 0.12; refreshShop(); refreshWorkshop(); }
}
