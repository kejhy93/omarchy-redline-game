'use strict';

// ---- engine sound: synthesized live from RPM, cylinders and throttle -------------------------
// An AudioWorklet fires one exhaust pressure pulse per combustion, at the real four-stroke firing
// times. Each cylinder has its own small timing and strength quirk, so the cycle-rate burble comes
// out of the pulses themselves. Every firing also gets random jitter (rougher at idle with a big cam)
// and the odd misfire. The pulse train then goes through an exhaust-pipe comb resonance and muffler EQ.
// A second output carries the mechanical clicks (valve ticks and clatter, knock) dry, since they come from the block.
// Bolt-ons shape it: headers set the firing-offset rumble, muffler and straight pipes open up the body, a cat
// delete crackles more; intake parts roar, velocity stacks add a resonance near the redline.
// Around it: starter, intake, turbo and blow-off (or surge flutter), supercharger whine, wastegate hiss, fan, boil, gear whine; panned like the drawing
// (exhaust and turbo right, intake and cooling left) and sent through a short garage reflection.
const ENGINE_WORKLET = `
class EnginePulses extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const k = (name, max = 1) => ({ name, defaultValue: 0, minValue: 0, maxValue: max, automationRate: 'k-rate' });
    return [k('rpm', 20000), { ...k('cyl', 16), defaultValue: 1 }, k('throttle'), k('lumpy'), k('pop'),
      k('cut'), k('crank'), k('miss'), k('knock'), k('tick'), k('tickTone'), k('tickCrisp'), k('clatter'),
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
    // valve float: the valves slam onto their seats late and bounce, a loose metallic clatter over the ticks
    if (k.clatter > 0) for (const at of [0.42, 0.8]) {
      if (this.rand() < 0.3 + 0.6 * k.clatter) this.click({ wait: (at + 0.12 * this.rand()) * interval * 2, age: 0, amp: 0.07 * k.clatter * (0.6 + 0.4 * this.rand()),
        hz: 1900 + 900 * this.rand(), decay: 0.0022, noise: 0.05 * k.clatter, noiseDecay: 0.0009 });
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
    amp /= Math.pow(1 + firingHz / 70, 0.25);                         // pulses crowd together at high revs: ease each one a little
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
    const k = { cut: params.cut[0], crank: params.crank[0], miss: params.miss[0], knock: params.knock[0], tick: params.tick[0], tickTone: params.tickTone[0], tickCrisp: params.tickCrisp[0], clatter: params.clatter[0], crackle: params.crackle[0], bark: params.bark[0], rattle: params.rattle[0], itb: params.itb[0] };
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

let eng = null, engLoading = false, engFailed = false;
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
  // the loudness that follows the revs comes after the compressor, which would flatten it again
  const revs = a.createGain(); revs.gain.value = 1;
  comp.connect(revs).connect(master);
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
  // what plays each voice of the mix: [audio parameter, glide], where the glide is how many seconds it takes to follow
  // (0 = at once), and a third number replaces it while cranking
  const p = name => pulses.parameters.get(name), k = 0.04;
  const voices = {
    rpm: [p('rpm'), k, 0.01], cyl: [p('cyl'), 0], throttle: [p('throttle'), k], lumpy: [p('lumpy'), 0.2], rattle: [p('rattle'), 0.2],
    bark: [p('bark'), 0.3], itb: [p('itb'), 0.3], pop: [p('pop'), 0.05], uneven: [p('uneven'), 0.3], crackle: [p('crackle'), 0.3],
    revLevel: [revs.gain, k], bodyDb: [body.gain, 0.3], scoopDb: [scoop.gain, 0.3], pulseLevel: [pulseGain.gain, 0.3],
    cut: [p('cut'), 0], crank: [p('crank'), 0], miss: [p('miss'), 0.05], knock: [p('knock'), 0.1],
    tick: [p('tick'), 0.2], tickTone: [p('tickTone'), 0.3], tickCrisp: [p('tickCrisp'), 0.3], clatter: [p('clatter'), 0.1],
    pipeDelay: [pipe.delayTime, 0.3], exhaustHz: [lp.frequency, k],
    intakeHz: [intake.f.frequency, k], intakeQ: [intake.f.Q, 0.3], intakeLevel: [intake.g.gain, k],
    stackHz: [stackRes.f.frequency, k], stackLevel: [stackRes.g.gain, k],
    scHz: [scw.o.frequency, k], sc2Hz: [scw2.o.frequency, k], scLevel: [scw.g.gain, k], sc2Level: [scw2.g.gain, k],
    wgHissLevel: [wgHiss.g.gain, 0.02],
    turboHz: [tw.o.frequency, k], turbo2Hz: [tw2.o.frequency, k], turboLevel: [tw.g.gain, k], turbo2Level: [tw2.g.gain, k],
    fanHz: [fan.f.frequency, 0.3], fanLevel: [fan.g.gain, 0.3], bladeHz: [fanTone.o.frequency, 0.3], bladeLevel: [fanTone.g.gain, 0.3],
    boilLevel: [boil.g.gain, 0.03],
    whineHz: [gear.o.frequency, k], whineLevel: [gear.g.gain, k], whine2Hz: [gear2.o.frequency, k], whine2Level: [gear2.g.gain, k],
    whineGritHz: [gearN.f.frequency, k], whineGritLevel: [gearN.g.gain, k],
    meshHz: [gbx.o.frequency, 0.02], meshLevel: [gbx.g.gain, 0.03], meshGritHz: [gbxN.f.frequency, 0.02], meshGritLevel: [gbxN.g.gain, 0.03],
    mountHz: [mountBoom.o.frequency, k], mountLevel: [mountBoom.g.gain, 0.1],
    starterHz: [starter.o.frequency, 0.02], starterLevel: [starter.g.gain, 0.06, 0.02],
  };
  return { a, buf, turboPan, mechPan, voices, level: master.gain };
}

// the blow-off valve venting: a short burst of filtered noise, louder the more boost it dumps
function playBlowoff(e, { strength, from }) {
  const a = e.a, t = a.currentTime;
  const ns = a.createBufferSource(); ns.buffer = e.buf;
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
  bp.frequency.setValueAtTime(3200, t); bp.frequency.exponentialRampToValueAtTime(1400, t + 0.45);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * strength, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
  ns.connect(bp).connect(g).connect(e.turboPan);
  ns.start(t, from); ns.stop(t + 0.55);
}

// compressor surge without a blow-off valve: the boost stutters back out through the turbo, "stu-tu-tu"
function playFlutter(e, { strength, from }) {
  const a = e.a, t = a.currentTime;
  const ns = a.createBufferSource(); ns.buffer = e.buf;
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.6; bp.frequency.value = 1700;
  const g = a.createGain(); g.gain.setValueAtTime(0.0001, t);
  for (let i = 0; i < 9; i++) {
    const at = t + i * 0.052, peak = 0.13 * strength * Math.pow(0.78, i);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
  }
  ns.connect(bp).connect(g).connect(e.turboPan);
  ns.start(t, from); ns.stop(t + 0.55);
}

// the wastegate cracking open: a loud raspy flutter out of the screamer pipe
function playWastegate(e, { strength, from }) {
  const a = e.a, t = a.currentTime;
  const ns = a.createBufferSource(); ns.buffer = e.buf;
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1; bp.frequency.value = 2200;
  const g = a.createGain(); g.gain.setValueAtTime(0.0001, t);
  for (let i = 0; i < 6; i++) {
    const at = t + i * 0.035, peak = 0.12 * strength * Math.pow(0.8, i);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
  }
  ns.connect(bp).connect(g).connect(e.turboPan);
  ns.start(t, from); ns.stop(t + 0.3);
}

// a gear going in: a hard metal clunk for a dog box, a soft click through a synchro box
function playClunk(e, { hard, from }) {
  const a = e.a, t = a.currentTime;
  const o = a.createOscillator(), og = a.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(hard ? 140 : 220, t); o.frequency.exponentialRampToValueAtTime(hard ? 60 : 120, t + 0.08);
  og.gain.setValueAtTime(hard ? 0.25 : 0.04, t); og.gain.exponentialRampToValueAtTime(0.0001, t + (hard ? 0.12 : 0.05));
  o.connect(og).connect(e.mechPan); o.start(t); o.stop(t + 0.15);
  const ns = a.createBufferSource(); ns.buffer = e.buf;
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = hard ? 2400 : 3500; bp.Q.value = 3;
  const g = a.createGain(); g.gain.setValueAtTime(hard ? 0.12 : 0.02, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  ns.connect(bp).connect(g).connect(e.mechPan); ns.start(t, from); ns.stop(t + 0.06);
}

// what the engine did since the last frame ('blowoff', 'flutter', 'shift'); updateAudio passes each to the mix once
const _toPlay = new Set();
const hearEngine = event => _toPlay.add(event);
const forgetEngineEvents = () => _toPlay.clear();   // a new engine must not play the old one's sounds

const PLAY_MOMENT = { wastegate: playWastegate, blowoff: playBlowoff, flutter: playFlutter, clunk: playClunk };
const soundMix = createSoundMix(Math.random);
// Plays the mix (sound-mix.js). `now`: engine.conditions()
function updateAudio(now) {
  const e = engineAudio(), events = [..._toPlay], { rpm, cranking } = engine;
  _toPlay.clear();                      // not loaded yet: the moment has passed, never play it late
  if (!e) return;
  const t = _audio.currentTime, { voices, moments } = soundMix(engine, now, run.parts, events);
  for (const name in voices) {
    const [param, glide, crankGlide = glide] = e.voices[name], k = cranking ? crankGlide : glide;
    if (k) param.setTargetAtTime(voices[name], t, k); else param.setValueAtTime(voices[name], t);
  }
  if (!_muted) for (const moment of moments) PLAY_MOMENT[moment.sound](e, moment);
  const running = state === 'playing' && (now.turning || cranking);
  const level = _muted || !running ? 0 : volume * rumble * 0.45 * (cranking ? 1 : Math.min(1, rpm / 400));
  e.level.setTargetAtTime(level, t, state === 'paused' ? 0.05 : 0.15);
}
