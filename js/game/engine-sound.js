'use strict';

// ---- engine sound: synthesized live from RPM, cylinders and throttle -------------------------
// An AudioWorklet fires one exhaust pressure pulse per combustion, at the real four-stroke firing
// times. Each cylinder has its own small timing and strength quirk, so the cycle-rate burble comes
// out of the pulses themselves. Every firing also gets random jitter (rougher at idle with a big cam)
// and the odd misfire. The pulse train then goes through an exhaust-pipe comb resonance and muffler EQ.
// A second output carries the mechanical clicks (valve ticks, knock) dry, since they come from the block.
// Bolt-ons shape it: headers set the firing-offset rumble, muffler and straight pipes open up the body, a cat
// delete crackles more; intake parts roar, velocity stacks add a resonance near the redline.
// Around it: starter, intake, turbo and blow-off (or surge flutter), supercharger whine, wastegate hiss, fan, boil, gear whine; panned like the drawing
// (exhaust and turbo right, intake and cooling left) and sent through a short garage reflection.
const ENGINE_WORKLET = `
class EnginePulses extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const k = (name, max = 1) => ({ name, defaultValue: 0, minValue: 0, maxValue: max, automationRate: 'k-rate' });
    return [k('rpm', 20000), { ...k('cyl', 8), defaultValue: 1 }, k('throttle'), k('lumpy'), k('pop'),
      k('cut'), k('crank'), k('miss'), k('knock'), k('tick'), k('tickTone'), k('tickCrisp'),
      { ...k('uneven', 3), defaultValue: 1 }, { ...k('crackle', 4), defaultValue: 1 }, k('bark'), k('rattle'), k('itb')];
  }
  constructor() {
    super();
    this.phase = 0;            // position in the 720 degree cycle, 0..1
    this.slot = 0;             // which firing comes next
    this.nextAt = 0;           // cycle phase of the next firing, jitter included
    this.p = [];               // live exhaust pulses
    this.m = [];               // live mechanical clicks (valve ticks, knock): mixed dry, after the exhaust
    this.wasCut = false;
    this.seed = 12345;
  }
  rand() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
  pulse(q) { this.p.push(q); if (this.p.length > 24) this.p.shift(); }
  click(q) { this.m.push(q); if (this.m.length > 32) this.m.shift(); }
  fire(rpm, cyl, thr, lumpy, pop, k) {
    const idle = Math.max(0, Math.min(1, 1 - (rpm - 600) / 2200));
    const firingHz = rpm / 120 * cyl, interval = 1 / Math.max(firingHz, 1);
    const side = cyl > 1 ? (this.slot % 2 ? -1 : 1) : 0;              // two exhaust banks, a touch apart
    // valvetrain: exhaust and intake valve of this cylinder crack open, a light tick each
    if (k.tick > 0) for (const at of [0.3, 0.68]) {
      const tone = 1 - 0.35 * k.tickTone;                             // more overlap: lazier, softer tick
      const crisp = 1 + 0.6 * k.tickCrisp;                            // a sport cam snaps the valves: brighter, shorter
      this.click({ wait: at * interval * 2, age: 0, amp: k.tick * (0.8 + 0.4 * this.rand()) * 0.05,
        hz: (2400 + 1200 * this.rand()) * tone * (1 + 0.4 * k.tickCrisp), decay: 0.0014 / tone / crisp,
        noise: k.tick * 0.03 * tone * crisp, noiseDecay: 0.0005 / crisp });
    }
    // light flywheel at idle: the clutch and gear teeth chatter, a dull loose rattle on each firing
    if (k.rattle > 0 && this.rand() < 0.7) this.click({ wait: 0.002 + 0.004 * this.rand(), age: 0, amp: 0.04 * k.rattle * idle,
      hz: 1400 + 500 * this.rand(), decay: 0.0025, noise: 0.025 * k.rattle * idle, noiseDecay: 0.0015 });
    if (k.crank > 0.5) {
      // starter cranking: no combustion, just the thump of each compression stroke
      this.pulse({ age: 0, amp: 0.3, decay: 0.03, ringHz: 55 + 15 * this.rand(), ring: 0.2, noise: 0.02, noiseDecay: 0.004, side });
      this.wasCut = false;                                            // a restart doesn't inherit a limiter pop
      return;
    }
    if (k.cut > 0.5) { this.wasCut = true; return; }                  // rev limiter: fuel cut, a silent slot
    if (this.rand() < 0.5 * k.miss) return;                           // catching after a cold start
    const quirk = 1 + 0.14 * Math.sin(this.slot * 1.7 + 0.4);         // each cylinder breathes a little differently
    let amp = quirk * (0.55 + 0.45 * thr) * (1 + (this.rand() - 0.5) * (0.12 + 0.4 * lumpy * idle));
    amp /= Math.sqrt(1 + firingHz / 70);
    if (this.rand() < 0.035 * lumpy * idle) amp *= 0.15;              // misfire on a lumpy idle
    // overrun crackle, and the bang when fuel comes back after a limiter cut
    const popping = (pop > 0 && this.rand() < pop * 0.1 * k.crackle) || (this.wasCut && this.rand() < 0.6);
    this.wasCut = false;
    // higher compression: a sharper, shorter bark with more of a crack in it
    this.pulse({
      age: 0, amp, side,
      decay: Math.min(0.008, Math.max(0.0015, 0.35 * interval)) * (1 - 0.3 * k.bark),
      ringHz: 120 + 40 * this.rand() + rpm * 0.01, ring: 0.45 * amp,
      noise: amp * (0.12 + 0.35 * thr) * (1 + 0.6 * k.bark) + (popping ? 0.9 + this.rand() * 0.6 : 0),
      noiseDecay: popping ? 0.009 : 0.0025,
    });
    // ITBs: each cylinder gulps through its own trumpet, a hollow intake pulse locked to the firing
    if (k.itb > 0) this.click({ wait: 0.55 * interval, age: 0, amp: 0.035 * k.itb * (0.4 + 0.6 * thr), hz: 600 + 3 * rpm / 60,
      decay: 0.004, noise: 0.01 * k.itb, noiseDecay: 0.002 });
    // knock: the charge detonates early and the block rings, a bright metallic ping
    if (k.knock > 0 && this.rand() < k.knock * 0.7) {
      this.click({ wait: 0.0008 + 0.0015 * this.rand(), age: 0, amp: 0.07 + 0.1 * k.knock, hz: 5200 + 2600 * this.rand(),
        decay: 0.004, noise: 0.04 * k.knock, noiseDecay: 0.0008, hz2: 1.53 });
    }
  }
  scheduleNext(cyl, rpm, lumpy, uneven) {
    const idle = Math.max(0, Math.min(1, 1 - (rpm - 600) / 2200));
    const offset = 0.04 * uneven * Math.sin(this.slot * 2.3 + 1);     // uneven firing spacing, set by the headers
    const jitter = (this.rand() - 0.5) * (0.04 + 0.22 * lumpy * idle);
    this.nextAt = (this.slot + 0.5 + offset + jitter) / cyl;
  }
  process(_, outputs, params) {
    const outL = outputs[0][0], outR = outputs[0][1] ?? outL, mech = outputs[1][0];
    const rpm = params.rpm[0], cyl = Math.round(params.cyl[0]), thr = params.throttle[0];
    const lumpy = params.lumpy[0], pop = params.pop[0];
    const k = { cut: params.cut[0], crank: params.crank[0], miss: params.miss[0], knock: params.knock[0], tick: params.tick[0], tickTone: params.tickTone[0], tickCrisp: params.tickCrisp[0], crackle: params.crackle[0], bark: params.bark[0], rattle: params.rattle[0], itb: params.itb[0] };
    const uneven = params.uneven[0];
    const dt = 1 / sampleRate, step = rpm / 120 * dt;
    for (let i = 0; i < outL.length; i++) {
      this.phase += step;
      if (this.phase >= 1) { this.phase -= 1; this.slot = 0; this.scheduleNext(cyl, rpm, lumpy, uneven); }
      if (rpm > 20 && this.slot < cyl && this.phase >= this.nextAt) {
        this.fire(rpm, cyl, thr, lumpy, pop, k);
        this.slot++;
        if (this.slot < cyl) this.scheduleNext(cyl, rpm, lumpy, uneven);
      }
      let l = 0, r = 0;
      for (let j = 0; j < this.p.length; j++) {
        const q = this.p[j], a = q.age;
        // sharp rise, exponential fall: the blowdown when the exhaust valve cracks open
        let s = q.amp * (Math.exp(-a / q.decay) - Math.exp(-a / 0.0004));
        s += q.ring * Math.exp(-a / 0.012) * Math.sin(6.2832 * q.ringHz * a);
        s += q.noise * Math.exp(-a / q.noiseDecay) * (Math.random() * 2 - 1);
        l += s * (1 - 0.12 * q.side); r += s * (1 + 0.12 * q.side);
        q.age += dt;
      }
      let m = 0;
      for (let j = 0; j < this.m.length; j++) {
        const q = this.m[j];
        if (q.wait > 0) { q.wait -= dt; continue; }
        const a = q.age, env = Math.exp(-a / q.decay);
        m += q.amp * env * (Math.sin(6.2832 * q.hz * a) + (q.hz2 ? 0.5 * Math.sin(6.2832 * q.hz * q.hz2 * a) : 0));
        m += q.noise * Math.exp(-a / q.noiseDecay) * (Math.random() * 2 - 1);
        q.age += dt;
      }
      outL[i] = l; outR[i] = r; mech[i] = m;
      if (this.p.length && this.p[0].age > 0.06) this.p.shift();
      if (this.m.length && this.m[0].age > 0.03) this.m.shift();
    }
    return true;
  }
}
registerProcessor('engine-pulses', EnginePulses);
`;

let eng = null, engLoading = false, engFailed = false, lastRpm = 0;
function engineAudio() {
  if (eng || engLoading || !_audio || _audio.state !== 'running' || !_audio.audioWorklet) return eng;
  engLoading = true;
  const url = URL.createObjectURL(new Blob([ENGINE_WORKLET], { type: 'application/javascript' }));
  _audio.audioWorklet.addModule(url).then(() => { eng = buildEngine(_audio); }).catch(() => { engFailed = true; });
  return null;
}

// true while the worklet is loading, so the cold start can wait to be heard
const enginePending = () => engLoading && !eng && !engFailed;

function buildEngine(a) {
  const master = a.createGain(); master.gain.value = 0;
  master.connect(a.destination);
  // garage: a few early reflections and a short, dark tail, low in the mix
  const roomIn = a.createGain(); roomIn.gain.value = 1;
  const roomOut = a.createBiquadFilter(); roomOut.type = 'lowpass'; roomOut.frequency.value = 2600;
  const roomG = a.createGain(); roomG.gain.value = 0.2;
  roomOut.connect(roomG).connect(a.destination);
  master.connect(roomIn);
  [[0.019, 0.55, -0.6], [0.031, 0.45, 0.6], [0.047, 0.35, -0.3], [0.058, 0.3, 0.4]].forEach(([time, g, pan]) => {
    const d = a.createDelay(0.1); d.delayTime.value = time;
    const dg = a.createGain(); dg.gain.value = g;
    const dp = a.createStereoPanner(); dp.pan.value = pan;
    roomIn.connect(d).connect(dg).connect(dp).connect(roomOut);
  });
  const tail = a.createDelay(0.2); tail.delayTime.value = 0.071;
  const tailFb = a.createGain(); tailFb.gain.value = 0.32;
  roomOut.connect(tail).connect(tailFb).connect(roomOut);
  const comp = a.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 4;
  comp.connect(master);
  const panner = pan => { const n = a.createStereoPanner(); n.pan.value = pan; n.connect(comp); return n; };
  const exhaustPan = panner(0.22), turboPan = panner(0.38), intakePan = panner(-0.28), coolPan = panner(-0.42), mechPan = panner(-0.1);
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.9; lp.connect(exhaustPan);
  const shaper = a.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(1.8 * x); }
  shaper.curve = curve; shaper.connect(lp);
  // muffler: boom in the low body, a scooped mid
  const body = a.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 110; body.Q.value = 0.9; body.gain.value = 6;
  const scoop = a.createBiquadFilter(); scoop.type = 'peaking'; scoop.frequency.value = 650; scoop.Q.value = 0.8; scoop.gain.value = -5;
  body.connect(scoop).connect(shaper);
  // exhaust pipe: a feedback delay whose length sets the resonance, damped as it bounces
  const pipeIn = a.createGain(); pipeIn.gain.value = 0.7;
  const pipe = a.createDelay(0.05); pipe.delayTime.value = 0.0045;
  const damp = a.createBiquadFilter(); damp.type = 'lowpass'; damp.frequency.value = 1800;
  const fb = a.createGain(); fb.gain.value = 0.5;
  pipeIn.connect(pipe).connect(damp).connect(fb).connect(pipeIn);
  pipeIn.connect(body);
  const hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 28; hp.connect(pipeIn);
  const pulses = new AudioWorkletNode(a, 'engine-pulses', { numberOfOutputs: 2, outputChannelCount: [2, 1] });
  const pulseGain = a.createGain(); pulseGain.gain.value = 1.4;
  pulses.connect(pulseGain, 0).connect(hp);
  // valve ticks and knock: straight from the block, only a high-pass to keep them crisp
  const mechHp = a.createBiquadFilter(); mechHp.type = 'highpass'; mechHp.frequency.value = 1200;
  const mechG = a.createGain(); mechG.gain.value = 1;
  pulses.connect(mechHp, 1).connect(mechG).connect(mechPan);
  // one shared noise loop; every noisy source starts it at a different spot
  const buf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const noiseThrough = (type, freq, q, out, offset) => {
    const ns = a.createBufferSource(); ns.buffer = buf; ns.loop = true;
    const f = a.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = a.createGain(); g.gain.value = 0;
    ns.connect(f).connect(g).connect(out); ns.start(0, offset);
    return { f, g };
  };
  const tone = (type, out) => {
    const o = a.createOscillator(), g = a.createGain(); o.type = type; g.gain.value = 0;
    o.connect(g).connect(out); o.start();
    return { o, g };
  };
  // intake roar: band-passed noise, louder with throttle; velocity stacks add a narrow resonance near the redline
  const intake = noiseThrough('bandpass', 500, 1.2, intakePan, 0);
  const stackRes = noiseThrough('bandpass', 900, 7, intakePan, 0.3);
  // supercharger: a gear-driven whine locked to RPM, with a harmonic; wastegate: a breathy hiss when it opens
  const scw = tone('triangle', intakePan), scw2 = tone('sine', intakePan);
  const wgHiss = noiseThrough('bandpass', 2600, 1.4, turboPan, 0.8);
  // turbo whistle: a fundamental and a quieter, slightly sharp partial so it isn't a test tone
  const tw = tone('sine', turboPan), tw2 = tone('triangle', turboPan);
  // cooling fan: a broadband whir and a faint blade-pass tone; boiling coolant: a fizzy high hiss
  const fan = noiseThrough('bandpass', 400, 0.8, coolPan, 0.5), fanTone = tone('triangle', coolPan);
  const boil = noiseThrough('highpass', 3200, 0.7, coolPan, 1.1);
  // ring-gear and timing-gear whine, with a narrow noise band so it has some grit
  const gear = tone('sine', mechPan), gear2 = tone('sine', mechPan), gearN = noiseThrough('bandpass', 500, 18, mechPan, 1.5);
  // gearbox mesh whine (quiet helical, loud straight-cut) and the solid mounts' low body boom
  const gbx = tone('triangle', mechPan), gbxN = noiseThrough('bandpass', 800, 25, mechPan, 1.7), mountBoom = tone('sine', mechPan);
  // starter motor: a buzzy saw through a band-pass
  const starterF = a.createBiquadFilter(); starterF.type = 'bandpass'; starterF.frequency.value = 900; starterF.Q.value = 1.4;
  starterF.connect(mechPan);
  const starter = tone('sawtooth', starterF);
  const p = name => pulses.parameters.get(name);
  return { a, buf, master, lp, pipe, body, scoop, pulseGain, turboPan, intake, stackRes, scw, scw2, wgHiss, tw, tw2, fan, fanTone, boil, gear, gear2, gearN, gbx, gbxN, mountBoom, mechPan, starter,
    rpmP: p('rpm'), cylP: p('cyl'), thrP: p('throttle'), lumpyP: p('lumpy'), popP: p('pop'),
    cutP: p('cut'), crankP: p('crank'), missP: p('miss'), knockP: p('knock'), tickP: p('tick'), tickToneP: p('tickTone'), tickCrispP: p('tickCrisp'),
    unevenP: p('uneven'), crackleP: p('crackle'), barkP: p('bark'), rattleP: p('rattle'), itbP: p('itb') };
}

// the blow-off valve venting: a short burst of filtered noise, louder the more boost it dumps
function playBlowoff(e, strength) {
  const a = e.a, t = a.currentTime;
  const ns = a.createBufferSource(); ns.buffer = e.buf;
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
  bp.frequency.setValueAtTime(3200, t); bp.frequency.exponentialRampToValueAtTime(1400, t + 0.45);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * strength, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
  ns.connect(bp).connect(g).connect(e.turboPan);
  ns.start(t, Math.random()); ns.stop(t + 0.55);
}

// compressor surge without a blow-off valve: the boost stutters back out through the turbo, "stu-tu-tu"
function playFlutter(e, strength) {
  const a = e.a, t = a.currentTime;
  const ns = a.createBufferSource(); ns.buffer = e.buf;
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.6; bp.frequency.value = 1700;
  const g = a.createGain(); g.gain.setValueAtTime(0.0001, t);
  for (let i = 0; i < 9; i++) {
    const at = t + i * 0.052, peak = 0.13 * strength * Math.pow(0.78, i);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
  }
  ns.connect(bp).connect(g).connect(e.turboPan);
  ns.start(t, Math.random()); ns.stop(t + 0.55);
}

// the wastegate cracking open: a loud raspy flutter out of the screamer pipe
function playWastegate(e, strength) {
  const a = e.a, t = a.currentTime;
  const ns = a.createBufferSource(); ns.buffer = e.buf;
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1; bp.frequency.value = 2200;
  const g = a.createGain(); g.gain.setValueAtTime(0.0001, t);
  for (let i = 0; i < 6; i++) {
    const at = t + i * 0.035, peak = 0.12 * strength * Math.pow(0.8, i);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
  }
  ns.connect(bp).connect(g).connect(e.turboPan);
  ns.start(t, Math.random()); ns.stop(t + 0.3);
}

// a gear going in: a hard metal clunk for a dog box, a soft click through a synchro box
function playClunk(e, dog) {
  const a = e.a, t = a.currentTime;
  const o = a.createOscillator(), og = a.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(dog ? 140 : 220, t); o.frequency.exponentialRampToValueAtTime(dog ? 60 : 120, t + 0.08);
  og.gain.setValueAtTime(dog ? 0.25 : 0.04, t); og.gain.exponentialRampToValueAtTime(0.0001, t + (dog ? 0.12 : 0.05));
  o.connect(og).connect(e.mechPan); o.start(t); o.stop(t + 0.15);
  const ns = a.createBufferSource(); ns.buffer = e.buf;
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = dog ? 2400 : 3500; bp.Q.value = 3;
  const g = a.createGain(); g.gain.setValueAtTime(dog ? 0.12 : 0.02, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  ns.connect(bp).connect(g).connect(e.mechPan); ns.start(t, Math.random()); ns.stop(t + 0.06);
}

// what the engine did since the last frame ('blowoff', 'flutter', 'shift'); updateAudio plays each once
const _toPlay = new Set();
const hearEngine = event => _toPlay.add(event);
const forgetEngineEvents = () => _toPlay.clear();   // a new engine must not play the old one's sounds

let wgOpen = false;
function updateAudio() {
  const { rpm, temp, throttle, boost, cranking, fuelCut, catchMiss, gear: gearNo } = engine, L = run.parts;
  const e = engineAudio(), played = _muted ? [] : [..._toPlay];
  _toPlay.clear();                      // muted or not loaded yet: the moment has passed, never play it late
  if (!e) return;
  const t = _audio.currentTime, k = 0.04;
  const r = Math.max(rpm, 1), cycleHz = r / 120;
  const cold = THREE.MathUtils.clamp((60 - temp) / 40, 0, 1);
  // lifting off a high rev: the exhaust crackles on overrun
  const falling = rpm < lastRpm - 0.5;
  lastRpm = rpm;
  const pop = falling && throttle < 0.35 && rpm > 1400 ? Math.min(1, (rpm - 1400) / 1500) : 0;
  e.rpmP.setTargetAtTime(r, t, cranking ? 0.01 : k);
  e.cylP.setValueAtTime(L.cyl, t);
  e.thrP.setTargetAtTime(throttle, t, k);
  e.lumpyP.setTargetAtTime(Math.min(1, L.cam * 0.2 + (L.fly ? 0.25 : 0)), t, 0.2);
  e.rattleP.setTargetAtTime(L.fly && !cranking ? Math.min(1, 0.5 + 0.1 * L.fly) * (1 - throttle) : 0, t, 0.2);
  e.barkP.setTargetAtTime(L.comp / 3, t, 0.3);
  e.itbP.setTargetAtTime(L.itb && !cranking ? 1 : 0, t, 0.3);
  e.popP.setTargetAtTime(pop, t, 0.05);
  // headers: a cast manifold or 4-1 rumbles unevenly, tri-Y smooths it, equal-length is an even scream
  e.unevenP.setTargetAtTime([1, 1.5, 0.7, 0.25][L.hdr], t, 0.3);
  e.crackleP.setTargetAtTime(1 + 0.9 * L.cat + 0.6 * L.pipes, t, 0.3);
  // muffler and straight pipes: less boom and scoop, louder and rawer (louder simply means louder)
  // straight pipes skip the muffler: its EQ goes flat (a 0 dB peaking filter passes the signal through untouched)
  e.body.gain.setTargetAtTime(L.pipes ? 0 : 6 - 2 * L.muf, t, 0.3);
  e.scoop.gain.setTargetAtTime(L.pipes ? 0 : -5 + 2 * L.muf, t, 0.3);
  e.pulseGain.gain.setTargetAtTime(1.4 * (1 + 0.15 * L.muf + 0.3 * L.pipes + 0.12 * L.cat), t, 0.3);
  e.cutP.setValueAtTime(fuelCut ? 1 : 0, t);
  e.crankP.setValueAtTime(cranking ? 1 : 0, t);
  e.missP.setTargetAtTime(catchMiss, t, 0.05);
  // knock: hot coolant, lots of spark advance and load
  // knock: hot coolant, lots of spark advance or compression, and load; better fuel pushes it back
  const knockAt = 95 - 4 * L.comp + 5 * L.race;
  const knock = cranking ? 0 : THREE.MathUtils.clamp((temp - knockAt) / 20, 0, 1) * Math.min(1, L.spark / 5 + 0.25 * L.comp) * (0.3 + 0.7 * throttle);
  e.knockP.setTargetAtTime(knock, t, 0.1);
  // valve tick: crisper with a sport cam, louder cold (oil not at the lifters yet), lost in the exhaust at high RPM
  const tick = (0.3 + 0.14 * Math.min(L.cam, 5)) * THREE.MathUtils.clamp(1 - (r - 1000) / 4500, 0.15, 1) * (1 + 0.8 * cold);
  e.tickP.setTargetAtTime(tick, t, 0.2);
  e.tickToneP.setTargetAtTime(L.overlap / 4, t, 0.3);
  e.tickCrispP.setTargetAtTime(Math.min(L.cam, 5) / 5, t, 0.3);
  // longer crank, longer headers: more cylinders lower the pipe note a touch
  e.pipe.delayTime.setTargetAtTime(0.0042 + 0.0002 * L.cyl, t, 0.3);
  e.lp.frequency.setTargetAtTime(500 + cycleHz * L.cyl * 6 + throttle * 2200 + 500 * L.muf + 1100 * L.pipes + 300 * L.cat, t, k);
  // intake: a cold air intake roars more, individual throttle bodies honk (narrower, louder)
  const roar = (1 + 0.25 * L.cai) * (L.itb ? 1.6 : 1);
  // a cold air intake sits the roar lower (deeper); ITBs lock it to the firing rate for a hollow howl
  const firingHz = cycleHz * L.cyl;
  e.intake.f.frequency.setTargetAtTime(L.itb ? 300 + firingHz * 4 : (500 + r * 0.35) * (1 - 0.1 * L.cai), t, k);
  e.intake.f.Q.setTargetAtTime(L.itb ? 4 : 1.2, t, 0.3);
  e.intake.g.gain.setTargetAtTime(cranking ? 0.01 : (0.015 + throttle * 0.08) * roar, t, k);
  const s = stats(L), top = THREE.MathUtils.clamp(r / s.redline, 0, 1);
  // velocity stacks are tuned to one RPM (~85% of the redline): the air column rings loudest there and fades either side
  const tuned = Math.exp(-(((top - 0.85) / 0.1) ** 2));
  e.stackRes.f.frequency.setTargetAtTime(firingHz * 2.5, t, k);
  e.stackRes.g.gain.setTargetAtTime(cranking ? 0 : 0.07 * L.stack / 3 * tuned * (0.3 + 0.7 * throttle), t, k);
  // supercharger whine: roots is low and lobey, twin-screw higher and purer, centrifugal climbs like a turbo with no lag
  const type = L.sc ? SC_TYPES.indexOf(scType(L.sc)) : -1;
  const scHz = type === 2 ? 1200 + top * top * 6500 : r / 60 * (type === 1 ? 14 : 8);
  e.scw.o.frequency.setTargetAtTime(scHz, t, k);
  e.scw2.o.frequency.setTargetAtTime(scHz * (type === 0 ? 1.5 : 2), t, k);
  const scLevel = L.sc && !cranking ? (0.012 + 0.03 * boost) * Math.min(1, 0.6 + 0.05 * L.sc) * Math.min(1, r / 1000) : 0;
  e.scw.g.gain.setTargetAtTime(type === 2 ? scLevel * 0.5 : scLevel, t, k);
  e.scw2.g.gain.setTargetAtTime(scLevel * (type === 0 ? 0.4 : 0.25), t, k);
  // wastegate: past ~75% boost it cracks open and hisses, flickering like a screamer pipe
  const wg = L.wg && L.turbo ? THREE.MathUtils.clamp((boost - 0.75) / 0.25, 0, 1) * (0.5 + 0.17 * L.wg) : 0;
  e.wgHiss.g.gain.setTargetAtTime(wg * 0.05 * (0.6 + 0.4 * Math.random()), t, 0.02);
  // and a loud burst the moment it cracks open
  if (wg > 0 && !wgOpen && !_muted) playWastegate(e, 0.5 + 0.17 * L.wg);
  wgOpen = wg > 0 ? true : boost < 0.7 ? false : wgOpen;
  // turbo: follows boost, not RPM, so it lags in and winds down after a lift
  const tb = L.turbo ? boost : 0;
  e.tw.o.frequency.setTargetAtTime(900 + tb * 5200, t, k);
  e.tw2.o.frequency.setTargetAtTime((900 + tb * 5200) * 2.03, t, k);
  const tLevel = 0.05 * tb * tb * Math.min(1, 0.6 + 0.1 * L.turbo);
  e.tw.g.gain.setTargetAtTime(tLevel, t, k);
  e.tw2.g.gain.setTargetAtTime(tLevel * 0.18, t, k);
  if (played.includes('blowoff')) playBlowoff(e, Math.min(1, boost / 0.55));
  if (played.includes('flutter')) playFlutter(e, Math.min(1, boost / 0.5));
  // fan: only audible once it's working hard, an early hint that it's getting hot
  const fanRate = L.fan && rpm > 30 ? 3 + 9 * THREE.MathUtils.clamp((temp - 50) / 60, 0, 1) : 0;
  const work = L.fan ? THREE.MathUtils.clamp((fanRate - 3) / 9, 0, 1) : 0, blades = 3 + Math.min(L.fan, 5);
  e.fan.f.frequency.setTargetAtTime(300 + 900 * work + 60 * blades, t, 0.3);
  e.fan.g.gain.setTargetAtTime(0.06 * work, t, 0.3);
  e.fanTone.o.frequency.setTargetAtTime(blades * fanRate * 9, t, 0.3);
  e.fanTone.g.gain.setTargetAtTime(0.012 * work * (5 / blades), t, 0.3);
  // boil: swells with the steam, with random bubbling bursts as it gets hotter
  const b = THREE.MathUtils.clamp((temp - (hotLine(L) - 3)) / 15, 0, 1);
  const bubble = Math.random() < 0.12 * b ? 2.5 : 0.6 + 0.6 * Math.random();
  e.boil.g.gain.setTargetAtTime(b * (0.025 + 0.04 * b) * bubble, t, 0.03);
  // gear whine at the flywheel's 40 teeth; heavier crank levels sit a little lower; it stands out on overrun
  const toothHz = 40 * r / 60 * (1 - 0.01 * Math.min(L.crank, 10));
  const whine = cranking ? 0 : (0.0022 + 0.004 * (1 - throttle) * (falling ? 1.5 : 1)) * Math.min(1, r / 1200);
  e.gear.o.frequency.setTargetAtTime(toothHz, t, k);
  e.gear.g.gain.setTargetAtTime(whine, t, k);
  e.gear2.o.frequency.setTargetAtTime(r / 60 * 23, t, k);
  e.gear2.g.gain.setTargetAtTime(whine * 0.5, t, k);
  e.gearN.f.frequency.setTargetAtTime(toothHz, t, k);
  e.gearN.g.gain.setTargetAtTime(whine * 3, t, k);
  // gearbox: the meshing gear pair sings at input RPM × its teeth, so the pitch climbs in a gear and drops at the shift;
  // straight-cut teeth scream, helical ones barely whisper. Silent in neutral.
  const meshHz = r / 60 * (17 + 4 * gearNo), gbxLevel = gearNo && !cranking ? (L.scg ? 0.014 : 0.002) * (0.5 + 0.5 * throttle + (falling ? 0.4 : 0)) * Math.min(1, r / 1500) : 0;
  e.gbx.o.frequency.setTargetAtTime(meshHz, t, 0.02);
  e.gbx.g.gain.setTargetAtTime(gbxLevel, t, 0.03);
  e.gbxN.f.frequency.setTargetAtTime(meshHz, t, 0.02);
  e.gbxN.g.gain.setTargetAtTime(gbxLevel * 2.5, t, 0.03);
  if (played.includes('shift')) playClunk(e, L.dog > 0);
  // solid mounts: the block's shake comes straight into the frame, a low boom at half the firing rate, worst at idle
  e.mountBoom.o.frequency.setTargetAtTime(Math.max(20, cycleHz * L.cyl / 2), t, k);
  e.mountBoom.g.gain.setTargetAtTime(L.mounts && !cranking ? 0.05 * (1 - 0.6 * Math.min(1, (r - 800) / 3000)) : 0, t, 0.1);
  // starter motor whirring while it cranks
  e.starter.o.frequency.setTargetAtTime(90 + r * 0.5, t, 0.02);
  e.starter.g.gain.setTargetAtTime(cranking ? 0.09 : 0, t, cranking ? 0.02 : 0.06);
  const running = state === 'playing' && (rpm > 30 || cranking);
  const level = _muted || !running ? 0 : volume * rumble * 0.45 * (cranking ? 1 : Math.min(1, rpm / 400));
  e.master.gain.setTargetAtTime(level, t, state === 'paused' ? 0.05 : 0.15);
}
