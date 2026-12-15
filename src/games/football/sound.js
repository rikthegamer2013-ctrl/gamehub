// Small WebAudio synth: crowd, kicks, whistle, cheers. No audio files.
export class MatchSound {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  start() {
    try {
      if (this.ctx) return void this.ctx.resume();
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(ctx.destination);
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = last * 0.96 + (Math.random() * 2 - 1) * 0.12;
        d[i] = last;
      }
      this.noise = buf;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 650;
      f.Q.value = 0.6;
      this.crowd = ctx.createGain();
      this.crowd.gain.value = 0.09;
      src.connect(f).connect(this.crowd).connect(this.master);
      src.start();
    } catch {}
  }

  tone(freq, dur, vol, type = 'square', when = 0, slide = 0) {
    try {
      const t = this.ctx.currentTime + when;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + dur);
    } catch {}
  }

  kick(v = 15) {
    this.tone(150, 0.09, Math.min(0.35, 0.08 + v / 120), 'sine', 0, 50);
  }

  whistle(long) {
    const d = long ? 0.7 : 0.25;
    this.tone(2350, d, 0.06);
    this.tone(2480, d, 0.05);
    if (long) this.tone(2350, 0.9, 0.06, 'square', 0.85);
  }

  swell(level, seconds) {
    try {
      const g = this.crowd.gain;
      const t = this.ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(level, t + 0.15);
      g.linearRampToValueAtTime(0.09, t + seconds);
    } catch {}
  }

  event(e) {
    if (e.type === 'kick') this.kick(e.v);
    else if (e.type === 'goal') { this.swell(0.6, 4); this.tone(330, 0.5, 0.05, 'sawtooth'); }
    else if (e.type === 'save' || e.type === 'post') this.swell(0.3, 2);
    else if (e.type === 'shot') this.swell(0.2, 1.5);
    else if (e.type === 'whistle') this.whistle(e.long);
    else if (e.type === 'foul' || e.type === 'offside') this.whistle(false);
    else if (e.type === 'post') this.tone(900, 0.2, 0.15, 'triangle');
    else if (e.type === 'pen') this.swell(e.result === 'scored' ? 0.55 : 0.3, 2.5);
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 1;
  }

  close() {
    try {
      this.ctx?.close();
    } catch {}
    this.ctx = null;
  }
}
