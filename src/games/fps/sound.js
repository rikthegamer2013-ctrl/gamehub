// Synthesised gunfire and feedback sounds (WebAudio, no files).
const SHOT = {
  rifle: [900, 0.09, 0.22], pistol: [1400, 0.08, 0.2], sniper: [500, 0.3, 0.4], smg: [1600, 0.05, 0.16],
  shotgun: [600, 0.22, 0.4], revolver: [800, 0.18, 0.32], rocket: [350, 0.35, 0.3], knife: [3000, 0.07, 0.08],
};

export class FpsSound {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  start() {
    try {
      if (this.ctx) return void this.ctx.resume();
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, len);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch {}
  }

  blast(freq, dur, vol) {
    try {
      const t = this.ctx.currentTime;
      const s = this.ctx.createBufferSource();
      s.buffer = this.noise;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(freq * 3, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(80, freq * 0.3), t + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(f).connect(g).connect(this.master);
      s.start(t, Math.random() * 0.5, dur);
    } catch {}
  }

  beep(freq, dur, vol = 0.12, type = 'square') {
    try {
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + dur);
    } catch {}
  }

  shot(weapon, distance) {
    const [f, d, v] = SHOT[weapon] || SHOT.rifle;
    const k = 1 / (1 + distance * 0.09);
    if (k > 0.08) this.blast(f * (0.5 + k * 0.5), d, v * k);
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.7;
  }

  close() {
    try {
      this.ctx?.close();
    } catch {}
    this.ctx = null;
  }
}
