'use strict';

// ---- engine sound: synthesized live from RPM, cylinders and throttle -------------------------
// An AudioWorklet fires one exhaust pressure pulse per combustion, at the real four-stroke firing
// times. Each cylinder has its own small timing and strength quirk, so the cycle-rate burble comes
// out of the pulses themselves. Every firing also gets random jitter (rougher at idle with a big cam)
// and the odd misfire. The pulse train then goes through an exhaust-pipe comb resonance and muffler EQ.
const ENGINE_WORKLET = `
class EnginePulses extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 0, minValue: 0, maxValue: 20000, automationRate: 'k-rate' },
      { name: 'cyl', defaultValue: 1, minValue: 1, maxValue: 8, automationRate: 'k-rate' },
      { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'lumpy', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'pop', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    this.phase = 0;            // position in the 720 degree cycle, 0..1
    this.slot = 0;             // which firing comes next
    this.nextAt = 0;           // cycle phase of the next firing, jitter included
    this.p = [];               // live pulses
    this.seed = 12345;
  }
  rand() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }
  fire(rpm, cyl, thr, lumpy, pop) {
    const idle = Math.max(0, Math.min(1, 1 - (rpm - 600) / 2200));
    const firingHz = rpm / 120 * cyl, interval = 1 / Math.max(firingHz, 1);
    // each cylinder breathes a little differently: fixed per slot, so it repeats every cycle
    const quirk = 1 + 0.14 * Math.sin(this.slot * 1.7 + 0.4);
    let amp = quirk * (0.55 + 0.45 * thr) * (1 + (this.rand() - 0.5) * (0.12 + 0.4 * lumpy * idle));
    amp /= Math.sqrt(1 + firingHz / 70);
    if (this.rand() < 0.035 * lumpy * idle) amp *= 0.15;              // misfire on a lumpy idle
    const popping = pop > 0 && this.rand() < pop * 0.1;               // overrun crackle
    this.p.push({
      age: 0, amp,
      decay: Math.min(0.008, Math.max(0.0015, 0.35 * interval)),
      ringHz: 120 + 40 * this.rand() + rpm * 0.01, ring: 0.45 * amp,
      noise: amp * (0.12 + 0.35 * thr) + (popping ? 0.9 + this.rand() * 0.6 : 0),
      noiseDecay: popping ? 0.009 : 0.0025,
    });
    if (this.p.length > 24) this.p.shift();
  }
  scheduleNext(cyl, rpm, lumpy) {
    const idle = Math.max(0, Math.min(1, 1 - (rpm - 600) / 2200));
    const offset = 0.04 * Math.sin(this.slot * 2.3 + 1);              // uneven firing spacing
    const jitter = (this.rand() - 0.5) * (0.04 + 0.22 * lumpy * idle);
    this.nextAt = (this.slot + 0.5 + offset + jitter) / cyl;
  }
  process(_, outputs, params) {
    const out = outputs[0][0];
    const rpm = params.rpm[0], cyl = Math.round(params.cyl[0]), thr = params.throttle[0];
    const lumpy = params.lumpy[0], pop = params.pop[0];
    const dt = 1 / sampleRate, step = rpm / 120 * dt;
    for (let i = 0; i < out.length; i++) {
      this.phase += step;
      if (this.phase >= 1) { this.phase -= 1; this.slot = 0; this.scheduleNext(cyl, rpm, lumpy); }
      if (rpm > 20 && this.slot < cyl && this.phase >= this.nextAt) {
        this.fire(rpm, cyl, thr, lumpy, pop);
        this.slot++;
        if (this.slot < cyl) this.scheduleNext(cyl, rpm, lumpy);
      }
      let s = 0;
      for (let j = 0; j < this.p.length; j++) {
        const q = this.p[j], a = q.age;
        // sharp rise, exponential fall: the blowdown when the exhaust valve cracks open
        s += q.amp * (Math.exp(-a / q.decay) - Math.exp(-a / 0.0004));
        s += q.ring * Math.exp(-a / 0.012) * Math.sin(6.2832 * q.ringHz * a);
        s += q.noise * Math.exp(-a / q.noiseDecay) * (Math.random() * 2 - 1);
        q.age += dt;
      }
      out[i] = s;
      if (this.p.length && this.p[0].age > 0.06) this.p.shift();
    }
    return true;
  }
}
registerProcessor('engine-pulses', EnginePulses);
`;

let eng = null, engLoading = false, lastRpm = 0;
function engineAudio() {
  if (eng || engLoading || !_audio || _audio.state !== 'running' || !_audio.audioWorklet) return eng;
  engLoading = true;
  const url = URL.createObjectURL(new Blob([ENGINE_WORKLET], { type: 'application/javascript' }));
  _audio.audioWorklet.addModule(url).then(() => { eng = buildEngine(_audio); }).catch(() => {});
  return null;
}

function buildEngine(a) {
  const master = a.createGain(); master.gain.value = 0;
  const comp = a.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 4;
  comp.connect(master).connect(a.destination);
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.9; lp.connect(comp);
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
  const pulses = new AudioWorkletNode(a, 'engine-pulses');
  const pulseGain = a.createGain(); pulseGain.gain.value = 1.4;
  pulses.connect(pulseGain).connect(hp);
  // intake roar: looped noise through a band-pass, louder with throttle
  const buf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const ns = a.createBufferSource(); ns.buffer = buf; ns.loop = true;
  const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
  const ng = a.createGain(); ng.gain.value = 0;
  ns.connect(bp).connect(ng).connect(comp); ns.start();
  // turbo whistle
  const tw = a.createOscillator(), tg = a.createGain(); tw.type = 'sine'; tg.gain.value = 0;
  tw.connect(tg).connect(comp); tw.start();
  const p = name => pulses.parameters.get(name);
  return { master, lp, pipe, rpmP: p('rpm'), cylP: p('cyl'), thrP: p('throttle'), lumpyP: p('lumpy'), popP: p('pop'), bp, ng, tw, tg };
}

function updateAudio() {
  const e = engineAudio();
  if (!e) return;
  const t = _audio.currentTime, k = 0.04;
  const r = Math.max(rpm, 1), cycleHz = r / 120;
  // lifting off a high rev: the exhaust crackles on overrun
  const falling = rpm < lastRpm - 0.5;
  lastRpm = rpm;
  const pop = falling && throttle < 0.35 && rpm > 1400 ? Math.min(1, (rpm - 1400) / 1500) : 0;
  e.rpmP.setTargetAtTime(r, t, k);
  e.cylP.setValueAtTime(L.cyl, t);
  e.thrP.setTargetAtTime(throttle, t, k);
  e.lumpyP.setTargetAtTime(Math.min(1, L.cam * 0.2), t, 0.2);
  e.popP.setTargetAtTime(pop, t, 0.05);
  // longer crank, longer headers: more cylinders lower the pipe note a touch
  e.pipe.delayTime.setTargetAtTime(0.0042 + 0.0002 * L.cyl, t, 0.3);
  e.lp.frequency.setTargetAtTime(500 + cycleHz * L.cyl * 6 + throttle * 2200, t, k);
  e.bp.frequency.setTargetAtTime(500 + r * 0.35, t, k);
  e.ng.gain.setTargetAtTime(0.015 + throttle * 0.08, t, k);
  e.tw.frequency.setTargetAtTime(1800 + r * 0.9, t, k);
  e.tg.gain.setTargetAtTime(L.turbo ? Math.min(0.02, 0.004 * L.turbo) * (0.3 + throttle) * (r / 3000) : 0, t, k);
  const running = state === 'playing' && rpm > 30;
  const level = _muted || !running ? 0 : volume * rumble * 0.45 * Math.min(1, rpm / 400);
  e.master.gain.setTargetAtTime(level, t, state === 'paused' ? 0.05 : 0.15);
}
