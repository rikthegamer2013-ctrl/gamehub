// Tiny WebAudio synth: engine, crash, beeps. Every call is wrapped so audio can never break the game.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.eng = null;
  }

  start() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const o = this.ctx.createOscillator();
        const o2 = this.ctx.createOscillator();
        const f = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        o.type = 'sawtooth';
        o2.type = 'square';
        f.type = 'lowpass';
        f.frequency.value = 900;
        g.gain.value = 0;
        o.connect(f);
        o2.connect(f);
        f.connect(g);
        g.connect(this.ctx.destination);
        o.start();
        o2.start();
        this.eng = { o, o2, f, g };
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  setEngine(speedRatio, throttle, turbo) {
    try {
      if (!this.eng) return;
      const t = this.ctx.currentTime;
      const base = 55 + speedRatio * 210 + (turbo ? 40 : 0);
      this.eng.o.frequency.setTargetAtTime(base, t, 0.05);
      this.eng.o2.frequency.setTargetAtTime(base * 0.5, t, 0.05);
      this.eng.f.frequency.setTargetAtTime(500 + speedRatio * 1400 + throttle * 500, t, 0.05);
      this.eng.g.gain.setTargetAtTime(this.muted ? 0 : 0.035 + throttle * 0.03, t, 0.08);
    } catch {}
  }

  stopEngine() {
    try {
      if (this.eng) this.eng.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    } catch {}
  }

  beep(freq = 660, dur = 0.12, vol = 0.12) {
    try {
      if (!this.ctx || this.muted) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'square';
      o.frequency.value = freq;
      g.gain.value = vol;
      o.connect(g);
      g.connect(this.ctx.destination);
      const t = this.ctx.currentTime;
      g.gain.setTargetAtTime(0, t + dur * 0.6, 0.03);
      o.start(t);
      o.stop(t + dur + 0.1);
    } catch {}
  }

  crash(intensity = 0.5) {
    try {
      if (!this.ctx || this.muted) return;
      const len = Math.floor(this.ctx.sampleRate * 0.25);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1400;
      g.gain.value = Math.min(0.5, 0.12 + intensity * 0.4);
      src.buffer = buf;
      src.connect(f);
      f.connect(g);
      g.connect(this.ctx.destination);
      src.start();
    } catch {}
  }

  setMuted(m) {
    this.muted = m;
    if (m) this.stopEngine();
  }

  close() {
    try {
      this.stopEngine();
      this.ctx?.close();
    } catch {}
    this.ctx = null;
    this.eng = null;
  }
}
