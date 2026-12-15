// Keyboard + touch + gamepad -> one control state.
export class Controls {
  constructor() {
    this.k = { left: false, right: false, gas: false, brake: false, turbo: false };
    this.t = { left: false, right: false, gas: false, brake: false, turbo: false }; // touch buttons
    this.onPit = null;
    this.onPause = null;
    this.onMute = null;
    this.pitEdge = false;
    this._down = (e) => this.key(e, true);
    this._up = (e) => this.key(e, false);
    this._blur = () => {
      for (const n in this.k) this.k[n] = false;
    };
  }

  attach() {
    window.addEventListener('keydown', this._down);
    window.addEventListener('keyup', this._up);
    window.addEventListener('blur', this._blur);
  }

  detach() {
    window.removeEventListener('keydown', this._down);
    window.removeEventListener('keyup', this._up);
    window.removeEventListener('blur', this._blur);
  }

  key(e, down) {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return;
    const map = {
      ArrowLeft: 'left', a: 'left', A: 'left',
      ArrowRight: 'right', d: 'right', D: 'right',
      ArrowUp: 'gas', w: 'gas', W: 'gas',
      ArrowDown: 'brake', s: 'brake', S: 'brake',
      ' ': 'turbo', Shift: 'turbo',
    };
    const name = map[e.key];
    if (name) {
      e.preventDefault();
      this.k[name] = down;
    } else if (down && !e.repeat && (e.key === 'p' || e.key === 'P')) {
      this.onPit?.();
    } else if (down && !e.repeat && (e.key === 'Escape')) {
      this.onPause?.();
    } else if (down && !e.repeat && (e.key === 'm' || e.key === 'M')) {
      this.onMute?.();
    }
  }

  setTouch(name, v) {
    this.t[name] = v;
  }

  // read the combined state: { steer, thr, brk, turbo }
  read() {
    let left = this.k.left || this.t.left;
    let right = this.k.right || this.t.right;
    let gas = this.k.gas || this.t.gas;
    let brake = this.k.brake || this.t.brake;
    let turbo = this.k.turbo || this.t.turbo;
    let steer = (right ? 1 : 0) - (left ? 1 : 0);
    let thr = gas ? 1 : 0;
    let brk = brake ? 1 : 0;
    // gamepad (optional)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && [...pads].find((p) => p && p.connected);
    if (gp) {
      const ax = gp.axes[0] || 0;
      if (Math.abs(ax) > 0.12) steer = ax;
      const rt = gp.buttons[7]?.value || 0;
      const lt = gp.buttons[6]?.value || 0;
      if (rt > 0.05) thr = Math.max(thr, rt);
      if (lt > 0.05) brk = Math.max(brk, lt);
      if (gp.buttons[0]?.pressed) turbo = true;
      const y = !!gp.buttons[3]?.pressed;
      if (y && !this.pitEdge) this.onPit?.();
      this.pitEdge = y;
    }
    return { steer, thr, brk, turbo };
  }
}
