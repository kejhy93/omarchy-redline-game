'use strict';

// ---- the sound mix: what the engine should sound like right now ----------------------------------
// The rules alone, as plain numbers: no audio nodes, so they run without a browser (see tests/sound-mix.test.js).
// engine-sound.js plays them. Uses the engine's formulas (engine.js) and the parts catalogue (upgrades.js).
// Voices ending in Hz are frequencies, those ending in Level are loudness (gain); the rest say so where they are set.

// `random` (0..1) makes the wastegate flicker and the coolant bubble
function createSoundMix(random) {
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  let lastRpm = 0, wgOpen = false;

  // Call it once per frame. `now`: engine.conditions() and the run's wear. `events`: what the engine did since the last call.
  // Returns `voices`, a number for everything that sounds all the time, and `moments`, the sounds that start now:
  // { sound: 'wastegate' | 'blowoff' | 'flutter', strength: up to about 1, from } or { sound: 'clunk', hard, from }, where
  // `from` (0..1) is the spot to start in the recorded noise, so no two are the same.
  return function mix(engine, now, parts, events) {
    const { rpm, throttle, boost, cranking, fuelCut, catchMiss, gear } = engine, moments = [];
    const r = Math.max(rpm, 1), cycleHz = r / 120, firingHz = cycleHz * parts.cyl;
    const top = clamp(r / stats(parts).redline, 0, 1);
    const falling = rpm < lastRpm - 0.5;
    lastRpm = rpm;

    // intake: a cold air intake roars more, individual throttle bodies honk (narrower, louder)
    const roar = (1 + 0.25 * parts.cai) * (parts.itb ? 1.6 : 1);
    // velocity stacks are tuned to one RPM (~85% of the redline): the air column rings loudest there and fades either side
    const tuned = Math.exp(-(((top - 0.85) / 0.1) ** 2));

    // supercharger whine: roots is low and lobey, twin-screw higher and purer, centrifugal climbs like a turbo with no lag
    const type = parts.sc ? SC_TYPES.indexOf(scType(parts.sc)) : -1;
    const scHz = type === 2 ? 1200 + top * top * 6500 : r / 60 * (type === 1 ? 14 : 8);
    const scLevel = parts.sc && !cranking ? (0.012 + 0.03 * boost) * Math.min(1, 0.6 + 0.05 * parts.sc) * Math.min(1, r / 1000) : 0;

    // wastegate: past ~75% boost it cracks open and hisses, flickering like a screamer pipe
    const wg = now.wastegate * (0.5 + 0.17 * parts.wg);
    const wgHissLevel = wg * 0.05 * (0.6 + 0.4 * random());
    // and a loud burst the moment it cracks open
    if (wg > 0 && !wgOpen) moments.push({ sound: 'wastegate', strength: 0.5 + 0.17 * parts.wg, from: random() });
    wgOpen = wg > 0 ? true : boost < 0.7 ? false : wgOpen;

    // turbo: follows boost, not RPM, so it lags in and winds down after a lift
    const tb = parts.turbo ? boost : 0, turboHz = 900 + tb * 5200;
    const turboLevel = 0.05 * tb * tb * Math.min(1, 0.6 + 0.1 * parts.turbo);
    if (events.includes('blowoff')) moments.push({ sound: 'blowoff', strength: Math.min(1, boost / 0.55), from: random() });
    if (events.includes('flutter')) moments.push({ sound: 'flutter', strength: Math.min(1, boost / 0.5), from: random() });

    // fan: only audible once it's working hard, an early hint that it's getting hot
    const { fanWork, fanSpeed, fanBlades, boiling } = now;
    // boil: swells with the steam, with random bubbling bursts as it gets hotter
    const bubble = random() < 0.12 * boiling ? 2.5 : 0.6 + 0.6 * random();

    // gear whine at the flywheel's 40 teeth; heavier crank levels sit a little lower; it stands out on overrun
    const toothHz = 40 * r / 60 * (1 - 0.01 * Math.min(parts.crank, 10));
    const whine = cranking ? 0 : (0.0022 + 0.004 * (1 - throttle) * (falling ? 1.5 : 1)) * Math.min(1, r / 1200);
    // gearbox: the meshing gear pair sings at input RPM × its teeth, so the pitch climbs in a gear and drops at the shift;
    // straight-cut teeth scream, helical ones barely whisper. Silent in neutral.
    const meshHz = r / 60 * (17 + 4 * gear);
    const meshLevel = gear && !cranking ? (parts.scg ? 0.014 : 0.002) * (0.5 + 0.5 * throttle + (falling ? 0.4 : 0)) * Math.min(1, r / 1500) : 0;
    if (events.includes('shift')) moments.push({ sound: 'clunk', hard: parts.dog > 0, from: random() });

    const voices = {
      // ---- the firing pulses: 0 to 1 unless a range is given
      rpm: r,
      cyl: parts.cyl,
      throttle,
      lumpy: Math.min(1, parts.cam * 0.2 + (parts.fly ? 0.25 : 0)),
      rattle: parts.fly && !cranking ? Math.min(1, 0.5 + 0.1 * parts.fly) * (1 - throttle) : 0,
      bark: parts.comp / 3,
      itb: parts.itb && !cranking ? 1 : 0,
      // lifting off a high rev: the exhaust crackles on overrun
      pop: falling && throttle < 0.35 && rpm > 1400 ? Math.min(1, (rpm - 1400) / 1500) : 0,
      // headers: a cast manifold or 4-1 rumbles unevenly, tri-Y smooths it, equal-length is an even scream (0 to 3)
      uneven: [1, 1.5, 0.7, 0.25][parts.hdr],
      crackle: 1 + 0.9 * parts.cat + 0.6 * parts.pipes,                 // 1 to 4
      // muffler and straight pipes: less boom and scoop (in dB), louder and rawer (louder simply means louder)
      // straight pipes skip the muffler: its EQ goes flat (a 0 dB peaking filter passes the signal through untouched)
      bodyDb: parts.pipes ? 0 : 6 - 2 * parts.muf,
      scoopDb: parts.pipes ? 0 : -5 + 2 * parts.muf,
      pulseLevel: 1.4 * (1 + 0.15 * parts.muf + 0.3 * parts.pipes + 0.12 * parts.cat),
      // the whole engine gets louder towards the redline: a soft idle, a loud top end
      revLevel: cranking ? 1 : 0.7 + 0.6 * top,
      cut: fuelCut ? 1 : 0,
      crank: cranking ? 1 : 0,
      miss: Math.max(catchMiss, Math.min(1, 2 * now.misfire)),          // half of this is the share of firings that stay silent
      knock: now.knock,
      // valve tick: crisper with a sport cam, louder cold (oil not at the lifters yet), lost in the exhaust at high RPM
      tick: (0.3 + 0.14 * Math.min(parts.cam, 5)) * clamp(1 - (r - 1000) / 4500, 0.15, 1) * (1 + 0.8 * now.cold),
      // valves that float slam shut late and bounce; past half its life a worn engine rattles the same way
      clatter: Math.max(now.valveFloat, 1.4 * Math.max(0, now.wear - 0.5)),
      tickTone: parts.overlap / 4,
      tickCrisp: Math.min(parts.cam, 5) / 5,
      // longer crank, longer headers: more cylinders lower the pipe note a touch (the pipe's delay, in seconds)
      pipeDelay: 0.0042 + 0.0002 * parts.cyl,
      exhaustHz: 500 + cycleHz * parts.cyl * 6 + throttle * 2200 + 500 * parts.muf + 1100 * parts.pipes + 300 * parts.cat,
      // ---- everything around them
      // a cold air intake sits the roar lower (deeper); ITBs lock it to the firing rate for a hollow howl
      intakeHz: parts.itb ? 300 + firingHz * 4 : (500 + r * 0.35) * (1 - 0.1 * parts.cai),
      intakeQ: parts.itb ? 4 : 1.2,                                     // how narrow the roar is
      intakeLevel: cranking ? 0.01 : (0.015 + throttle * 0.08) * roar,
      stackHz: firingHz * 2.5,
      stackLevel: cranking ? 0 : 0.07 * parts.stack / 3 * tuned * (0.3 + 0.7 * throttle),
      scHz,
      sc2Hz: scHz * (type === 0 ? 1.5 : 2),
      scLevel: type === 2 ? scLevel * 0.5 : scLevel,
      sc2Level: scLevel * (type === 0 ? 0.4 : 0.25),
      wgHissLevel,
      turboHz,
      turbo2Hz: turboHz * 2.03,
      turboLevel,
      turbo2Level: turboLevel * 0.18,
      fanHz: 300 + 900 * fanWork + 60 * fanBlades,
      fanLevel: 0.06 * fanWork,
      bladeHz: fanBlades * fanSpeed * 9,
      bladeLevel: 0.012 * fanWork * (5 / fanBlades),
      boilLevel: boiling * (0.025 + 0.04 * boiling) * bubble,
      whineHz: toothHz,
      whineLevel: whine,
      whine2Hz: r / 60 * 23,
      whine2Level: whine * 0.5,
      whineGritHz: toothHz,
      whineGritLevel: whine * 3,
      meshHz,
      meshLevel,
      meshGritHz: meshHz,
      meshGritLevel: meshLevel * 2.5,
      // solid mounts: the block's shake comes straight into the frame, a low boom at half the firing rate, worst at idle
      mountHz: Math.max(20, cycleHz * parts.cyl / 2),
      mountLevel: parts.mounts && !cranking ? 0.05 * (1 - 0.6 * Math.min(1, (r - 800) / 3000)) : 0,
      // starter motor whirring while it cranks
      starterHz: 90 + r * 0.5,
      starterLevel: cranking ? 0.09 : 0,
    };
    return { voices, moments };
  };
}
