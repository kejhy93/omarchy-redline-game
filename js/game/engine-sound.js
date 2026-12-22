'use strict';

// ---- engine sound: synthesized live from RPM, cylinders and throttle -------------------------
let eng = null;
function engineAudio() {
  if (eng || !_audio || _audio.state !== 'running') return eng;
  const a = _audio;
  const master = a.createGain(); master.gain.value = 0;
  const comp = a.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4;
  comp.connect(master).connect(a.destination);
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3; lp.connect(comp);
  const shaper = a.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(2.6 * x); }
  shaper.curve = curve; shaper.connect(lp);
  const bus = a.createGain(); bus.gain.value = 0.5; bus.connect(shaper);
  const osc = (type, gain) => { const o = a.createOscillator(), g = a.createGain(); o.type = type; g.gain.value = gain; o.connect(g).connect(bus); o.start(); return { o, g }; };
  const fire = osc('sawtooth', 0.9);   // one pulse per combustion
  const lope = osc('square', 0.3);      // once per cycle: the lumpy idle
  const body = osc('triangle', 0.4);    // crank rotation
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
  return eng = { master, lp, fire, lope, body, bp, ng, tw, tg };
}

function updateAudio() {
  const e = engineAudio();
  if (!e) return;
  const t = _audio.currentTime, k = 0.04;
  const r = Math.max(rpm, 1), cycleHz = r / 120;
  e.fire.o.frequency.setTargetAtTime(cycleHz * L.cyl, t, k);
  e.lope.o.frequency.setTargetAtTime(cycleHz, t, k);
  e.body.o.frequency.setTargetAtTime(r / 60, t, k);
  e.lp.frequency.setTargetAtTime(160 + cycleHz * L.cyl * 7 + throttle * 1400, t, k);
  e.bp.frequency.setTargetAtTime(500 + r * 0.35, t, k);
  e.ng.gain.setTargetAtTime(0.02 + throttle * 0.12, t, k);
  e.tw.frequency.setTargetAtTime(1800 + r * 0.9, t, k);
  e.tg.gain.setTargetAtTime(L.turbo ? Math.min(0.02, 0.004 * L.turbo) * (0.3 + throttle) * (r / 3000) : 0, t, k);
  const running = state === 'playing' && rpm > 30;
  const level = _muted || !running ? 0 : volume * rumble * 0.45 * Math.min(1, rpm / 400);
  e.master.gain.setTargetAtTime(level, t, state === 'paused' ? 0.05 : 0.15);
}
