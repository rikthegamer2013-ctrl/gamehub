// Keyboard, touch and gamepad input. Buttons are context sensitive (the sim decides):
//   a = pass / switch player   b = shoot (hold) / tackle   c = through ball   d = lob-cross / slide
const KEYS = { j: 'a', k: 'b', l: 'c', i: 'd' };
const DIRS = { arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down', arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right' };
const PAD = [['a', 0], ['b', 1], ['d', 2], ['c', 3]];

export class FootballControls {
  constructor() {
    this.down = {};
    this.actions = [];
    this.held = {};
    this.stick = { x: 0, y: 0 };
    this.padPrev = {};
    this.padSprint = false;
    this.onPause = null;
    this.onCamera = null;
    this.onMute = null;
    this.kd = (e) => this.key(e, true);
    this.ku = (e) => this.key(e, false);
    this.blur = () => this.releaseAll();
  }

  attach() {
    window.addEventListener('keydown', this.kd);
    window.addEventListener('keyup', this.ku);
    window.addEventListener('blur', this.blur);
  }

  detach() {
    window.removeEventListener('keydown', this.kd);
    window.removeEventListener('keyup', this.ku);
    window.removeEventListener('blur', this.blur);
  }

  releaseAll() {
    this.down = {};
    this.stick = { x: 0, y: 0 };
    for (const b of Object.keys(this.held)) this.release(b);
  }

  key(e, isDown) {
    if (e.target?.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (DIRS[k]) {
      this.down[DIRS[k]] = isDown;
      e.preventDefault();
    } else if (k === 'shift' || k === ' ') {
      this.down['sprint' + k] = isDown;
      e.preventDefault();
    } else if (KEYS[k]) {
      if (e.repeat) return;
      if (isDown) this.press(KEYS[k]);
      else this.release(KEYS[k]);
    } else if (isDown && !e.repeat) {
      if (k === 'escape') this.onPause?.();
      else if (k === 'c') this.onCamera?.();
      else if (k === 'm') this.onMute?.();
    }
  }

  press(b) {
    if (this.held[b]) return;
    this.held[b] = performance.now();
    this.actions.push({ a: b === 'b' ? 'bd' : b });
  }

  release(b) {
    const at = this.held[b];
    if (!at) return;
    delete this.held[b];
    if (b === 'b') this.actions.push({ a: 'b', power: Math.min(1, (performance.now() - at) / 900) });
  }

  get power() {
    return this.held.b ? Math.min(1, (performance.now() - this.held.b) / 900) : 0;
  }

  setStick(x, y) {
    this.stick = { x, y };
  }

  pollPad() {
    const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
    if (!gp) return null;
    for (const [name, i] of PAD) {
      const now = !!gp.buttons[i]?.pressed;
      if (now && !this.padPrev[name]) this.press(name);
      else if (!now && this.padPrev[name]) this.release(name);
      this.padPrev[name] = now;
    }
    const start = !!gp.buttons[9]?.pressed;
    if (start && !this.padPrev.start) this.onPause?.();
    this.padPrev.start = start;
    this.padSprint = !!(gp.buttons[7]?.pressed || gp.buttons[5]?.pressed);
    const x = Math.abs(gp.axes[0]) > 0.2 ? gp.axes[0] : 0;
    const y = Math.abs(gp.axes[1]) > 0.2 ? gp.axes[1] : 0;
    return { x, y };
  }

  // screen directions: right = +x, up = away from the camera (-y)
  read() {
    const pad = this.pollPad();
    let x = (this.down.right ? 1 : 0) - (this.down.left ? 1 : 0);
    let y = (this.down.down ? 1 : 0) - (this.down.up ? 1 : 0);
    if (!x && !y && (this.stick.x || this.stick.y)) ({ x, y } = this.stick);
    if (!x && !y && pad) ({ x, y } = pad);
    const sprint = !!(this.down.sprintshift || this.down['sprint '] || this.held.sprint || this.padSprint);
    const actions = this.actions.splice(0).filter((a) => a.a !== 'sprint');
    return { mx: x, my: y, sprint, actions };
  }
}
