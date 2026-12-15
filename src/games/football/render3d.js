// three.js stadium renderer. Sim (x, y, z-up) -> three (x, z-up as Y, y as Z).
import * as THREE from 'three';
import { PITCH } from './sim.js';

const col = (c) => new THREE.Color(c);
const lum = (c) => { const k = col(c); return [k.r, k.g, k.b]; };
const colorDist = (a, b) => Math.hypot(...lum(a).map((v, i) => v - lum(b)[i]));

// pick shirt colours that can be told apart
export function kitsFor(teams) {
  const home = { shirt: teams[0].shirt, shorts: teams[0].shorts, trim: teams[0].trim };
  let away = { shirt: teams[1].shirt, shorts: teams[1].shorts, trim: teams[1].trim };
  // two "blues" or two "reds" clash even when one is lighter than the other
  const sameFamily = (a, b) => {
    const x = col(a).getHSL({}, THREE.SRGBColorSpace);
    const y = col(b).getHSL({}, THREE.SRGBColorSpace);
    const grey = (c) => c.s < 0.2 || c.l > 0.9 || c.l < 0.1;
    if (grey(x) || grey(y)) return false;
    const d = Math.abs(x.h - y.h);
    return Math.min(d, 1 - d) < 0.09;
  };
  if (colorDist(home.shirt, away.shirt) < 0.35 || sameFamily(home.shirt, away.shirt)) {
    const options = ['#f4f4f4', '#141414', '#ffd400', '#2bd4c4'];
    const best = options.sort((a, b) => colorDist(b, home.shirt) - colorDist(a, home.shirt))[0];
    away = { shirt: best, shorts: best, trim: colorDist(best, '#111111') > 0.6 ? '#111111' : '#ffffff' };
  }
  const gkOptions = ['#39e75f', '#ff8c1a', '#b14cff', '#ffe600'];
  const gk = [];
  for (const k of [home, away]) {
    const pick = gkOptions.find((c) => colorDist(c, home.shirt) > 0.45 && colorDist(c, away.shirt) > 0.45 && !gk.some((g) => g.shirt === c)) || '#888888';
    gk.push({ shirt: pick, shorts: '#111111', trim: '#111111', of: k });
  }
  return { out: [home, away], gk };
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class FootballRenderer {
  constructor(canvas, teams) {
    this.canvas = canvas;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = col('#0b1730');
    this.scene.fog = new THREE.Fog(col('#0b1730'), 140, 330);
    this.cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 600);
    this.view = 0;
    this.focus = new THREE.Vector3();
    this.kits = kitsFor(teams);
    this.teams = teams;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x33502f, 1.0));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(30, 60, 40);
    this.scene.add(sun);
    this.buildPitch();
    this.buildGoals();
    this.buildStadium();
    this.buildBall();
    this.players = [];
    this.tags = [];
    this.buildMarkers();
  }

  buildPitch() {
    const S = 12; // px per metre
    const M = 6;
    const W = (PITCH.hl + M) * 2;
    const H = (PITCH.hw + M) * 2;
    const tex = canvasTex(W * S, H * S, (x, w, h) => {
      x.fillStyle = '#2c7a39';
      x.fillRect(0, 0, w, h);
      for (let i = 0; i < 14; i++) {
        if (i % 2) continue;
        x.fillStyle = '#328843';
        x.fillRect((M + i * 7.5) * S, 0, 7.5 * S, h);
      }
      x.strokeStyle = 'rgba(255,255,255,0.92)';
      x.fillStyle = 'rgba(255,255,255,0.92)';
      x.lineWidth = 0.14 * S;
      x.translate(w / 2, h / 2);
      x.scale(S, S);
      x.lineWidth = 0.14;
      const { hl, hw, boxDepth, boxHW, spot, circle, goalHW } = PITCH;
      x.strokeRect(-hl, -hw, hl * 2, hw * 2);
      x.beginPath(); x.moveTo(0, -hw); x.lineTo(0, hw); x.stroke();
      x.beginPath(); x.arc(0, 0, circle, 0, Math.PI * 2); x.stroke();
      x.beginPath(); x.arc(0, 0, 0.25, 0, Math.PI * 2); x.fill();
      for (const s of [-1, 1]) {
        x.strokeRect(s > 0 ? hl - boxDepth : -hl, -boxHW, boxDepth, boxHW * 2);
        x.strokeRect(s > 0 ? hl - 5.5 : -hl, -goalHW - 5.5, 5.5, (goalHW + 5.5) * 2);
        x.beginPath(); x.arc(s * (hl - spot), 0, 0.22, 0, Math.PI * 2); x.fill();
        const a = Math.acos((boxDepth - spot) / circle);
        x.beginPath();
        if (s > 0) x.arc(hl - spot, 0, circle, Math.PI - a, Math.PI + a);
        else x.arc(-hl + spot, 0, circle, -a, a);
        x.stroke();
        for (const t of [-1, 1]) {
          x.beginPath();
          const start = s > 0 ? (t > 0 ? Math.PI : Math.PI / 2) : t > 0 ? -Math.PI / 2 : 0;
          x.arc(s * hl, t * hw, 1, start, start + Math.PI / 2);
          x.stroke();
        }
      }
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(420, 340), new THREE.MeshStandardMaterial({ color: 0x1d2a22, roughness: 1 }));
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -0.05;
    this.scene.add(outer);
  }

  buildGoals() {
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
    const { hl, goalHW, goalH } = PITCH;
    const netMat = new THREE.LineBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.45 });
    for (const s of [-1, 1]) {
      for (const z of [-goalHW, goalHW]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, goalH, 10), white);
        post.position.set(s * hl, goalH / 2, z);
        this.scene.add(post);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, goalHW * 2, 10), white);
      bar.rotation.x = Math.PI / 2;
      bar.position.set(s * hl, goalH, 0);
      this.scene.add(bar);
      const pts = [];
      const back = s * (hl + 2.1);
      const line = (a, b) => pts.push(...a, ...b);
      for (let z = -goalHW; z <= goalHW + 0.01; z += goalHW / 8) {
        line([back, 0, z], [back, goalH, z]);
        line([back, goalH, z], [s * hl, goalH, z]);
      }
      for (let y = 0; y <= goalH + 0.01; y += goalH / 5) {
        line([back, y, -goalHW], [back, y, goalHW]);
        for (const z of [-goalHW, goalHW]) line([back, y, z], [s * hl, y, z]);
      }
      for (let d = 0; d <= 2.1; d += 0.42) {
        line([s * (hl + d), goalH, -goalHW], [s * (hl + d), goalH, goalHW]);
        for (const z of [-goalHW, goalHW]) line([s * (hl + d), 0, z], [s * (hl + d), goalH, z]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.scene.add(new THREE.LineSegments(g, netMat));
      // corner flags
      for (const t of [-1, 1]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.5, 6), white);
        pole.position.set(s * hl, 0.75, t * PITCH.hw);
        this.scene.add(pole);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.4), new THREE.MeshBasicMaterial({ color: 0xffd23b, side: THREE.DoubleSide }));
        flag.position.set(s * hl - s * 0.3, 1.3, t * PITCH.hw);
        this.scene.add(flag);
      }
    }
  }

  buildStadium() {
    const { hl, hw } = PITCH;
    const concrete = new THREE.MeshStandardMaterial({ color: 0x3a4058, roughness: 0.95 });
    const rows = 7;
    const seats = [];
    // far side and both ends; the near side stays open for the broadcast camera
    const stands = [
      { axis: 'x', sign: -1, len: hl * 2 + 16, off: hw + 9 },
      { axis: 'z', sign: -1, len: hw * 2 + 10, off: hl + 9 },
      { axis: 'z', sign: 1, len: hw * 2 + 10, off: hl + 9 },
    ];
    for (const st of stands) {
      for (let r = 0; r < rows; r++) {
        const h = 1.2 + r * 1.1;
        const o = st.sign * (st.off + r * 1.7);
        const step = new THREE.Mesh(new THREE.BoxGeometry(st.axis === 'x' ? st.len : 1.7, h, st.axis === 'x' ? 1.7 : st.len), concrete);
        step.position.set(st.axis === 'x' ? 0 : o, h / 2, st.axis === 'x' ? o : 0);
        this.scene.add(step);
        for (let a = -st.len / 2 + 0.6; a < st.len / 2 - 0.5; a += 0.95) {
          if (Math.random() < 0.12) continue;
          seats.push([st.axis === 'x' ? a : o, h + 0.45, st.axis === 'x' ? o : a]);
        }
      }
    }
    const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.85, 0.55), new THREE.MeshLambertMaterial(), seats.length);
    const dummy = new THREE.Object3D();
    const palette = [this.kits.out[0].shirt, this.kits.out[0].shirt, this.kits.out[1].shirt, '#d9d9d9', '#2b2b35', '#8a5a3c'].map(col);
    seats.forEach((s, i) => {
      dummy.position.set(...s);
      dummy.updateMatrix();
      crowd.setMatrixAt(i, dummy.matrix);
      crowd.setColorAt(i, palette[Math.floor(Math.random() * palette.length)]);
    });
    this.scene.add(crowd);
    this.crowd = crowd;
    // advertising boards
    const board = canvasTex(1024, 64, (x, w, h) => {
      x.fillStyle = '#101a44';
      x.fillRect(0, 0, w, h);
      x.font = 'bold 40px system-ui';
      x.textBaseline = 'middle';
      const words = ['GAMEHUB', 'TURBO GP', 'FAIR PLAY', 'GAMEHUB FC'];
      words.forEach((t, i) => {
        x.fillStyle = i % 2 ? '#ffd23b' : '#ffffff';
        x.fillText(t, 20 + i * 256, h / 2);
      });
    });
    board.wrapS = THREE.RepeatWrapping;
    board.repeat.set(2, 1);
    const bm = new THREE.MeshBasicMaterial({ map: board });
    const far = new THREE.Mesh(new THREE.BoxGeometry(hl * 2 + 8, 0.95, 0.15), bm);
    far.position.set(0, 0.48, -(hw + 4.5));
    this.scene.add(far);
    for (const s of [-1, 1]) {
      const end = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 0.95, 0.15), bm);
      end.rotation.y = Math.PI / 2;
      end.position.set(s * (hl + 5), 0.48, 0);
      this.scene.add(end);
    }
    const lamp = new THREE.MeshBasicMaterial({ color: 0xfff6cc });
    for (const [x, z] of [[-hl - 20, -hw - 20], [hl + 20, -hw - 20]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 28, 8), concrete);
      pole.position.set(x, 14, z);
      this.scene.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(5, 2.4, 0.6), lamp);
      head.position.set(x, 28.5, z);
      head.lookAt(0, 0, 0);
      this.scene.add(head);
    }
  }

  buildBall() {
    const tex = canvasTex(128, 64, (x, w, h) => {
      x.fillStyle = '#ffffff';
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#151515';
      for (let i = 0; i < 8; i++) {
        x.beginPath();
        x.arc(8 + i * 16, i % 2 ? 20 : 44, 6, 0, Math.PI * 2);
        x.fill();
      }
    });
    // drawn a bit larger than life so it can be followed
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, emissive: 0x222222 }));
    this.scene.add(this.ball);
    this.shadowTex = canvasTex(64, 64, (x) => {
      const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(0,0,0,0.6)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, 64, 64);
    });
    this.shadowMat = new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false });
    this.shadowGeo = new THREE.PlaneGeometry(1, 1);
    this.ballShadow = this.shadow(0.8);
  }

  shadow(size) {
    const m = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    m.rotation.x = -Math.PI / 2;
    m.scale.set(size, size, 1);
    m.position.y = 0.02;
    this.scene.add(m);
    return m;
  }

  buildMarkers() {
    this.rings = ['#ffe23b', '#35e0ff'].map((c) => {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.98, 28), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.05;
      this.scene.add(m);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.55, 4), new THREE.MeshBasicMaterial({ color: c }));
      arrow.rotation.x = Math.PI;
      this.scene.add(arrow);
      return { ring: m, arrow };
    });
  }

  makePlayer(p) {
    const gk = p.role === 'GK';
    const kit = gk ? this.kits.gk[p.team] : this.kits.out[p.team];
    if (!this.geo) {
      const leg = new THREE.BoxGeometry(0.2, 0.82, 0.2);
      leg.translate(0, -0.41, 0);
      const arm = new THREE.BoxGeometry(0.13, 0.62, 0.13);
      arm.translate(0, -0.31, 0);
      this.geo = {
        leg, arm,
        boot: new THREE.BoxGeometry(0.34, 0.12, 0.2),
        hips: new THREE.BoxGeometry(0.32, 0.28, 0.5),
        torso: new THREE.BoxGeometry(0.34, 0.66, 0.54),
        head: new THREE.SphereGeometry(0.19, 14, 12),
        hair: new THREE.SphereGeometry(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      };
      this.skins = ['#f1c9a5', '#d9a577', '#a86f47', '#6f442a'].map((c) => new THREE.MeshLambertMaterial({ color: c }));
      this.hairs = ['#1b1410', '#4a2f1b', '#c79a4b', '#0d0d0d'].map((c) => new THREE.MeshLambertMaterial({ color: c }));
      this.boot = new THREE.MeshLambertMaterial({ color: 0x111111 });
    }
    const lam = (c) => new THREE.MeshLambertMaterial({ color: col(c) });
    const shirt = lam(kit.shirt);
    const shorts = lam(kit.shorts);
    const num = new THREE.MeshLambertMaterial({
      map: canvasTex(64, 80, (x) => {
        x.fillStyle = kit.shirt;
        x.fillRect(0, 0, 64, 80);
        x.fillStyle = colorDist(kit.trim, kit.shirt) > 0.4 ? kit.trim : colorDist(kit.shirt, '#000000') > 0.7 ? '#111111' : '#ffffff';
        x.font = 'bold 40px system-ui';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(String(p.num), 32, 36);
      }),
    });
    const skin = this.skins[(p.num * 7 + p.team) % 4];
    const g = new THREE.Group();
    const body = new THREE.Group(); // tilts for slides, dives and falls
    g.add(body);
    const add = (geo, mat, x, y, z, parent = body) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };
    // the player faces +X
    const legs = [-0.13, 0.13].map((z) => {
      const leg = add(this.geo.leg, skin, 0, 0.9, z);
      add(this.geo.boot, this.boot, 0.07, -0.8, 0, leg);
      return leg;
    });
    add(this.geo.hips, shorts, 0, 0.94, 0);
    add(this.geo.torso, [shirt, num, shirt, shirt, shirt, shirt], 0, 1.4, 0);
    const arms = [-0.36, 0.36].map((z) => add(this.geo.arm, gk ? shirt : skin, 0, 1.68, z));
    add(this.geo.head, skin, 0.02, 1.95, 0);
    add(this.geo.hair, this.hairs[(p.num * 3 + p.idx) % 4], 0, 1.98, 0);
    g.scale.setScalar(1.12);
    this.scene.add(g);
    return { g, body, legs, arms, shadow: this.shadow(1.3) };
  }

  tag(p) {
    let s = this.tags[p.id];
    if (!s) {
      const tex = canvasTex(256, 56, (x, w, h) => {
        x.fillStyle = 'rgba(0,0,0,0.6)';
        x.fillRect(0, 0, w, h);
        x.fillStyle = '#fff';
        x.font = 'bold 30px system-ui';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(`${p.num}  ${p.name}`, w / 2, h / 2 + 2, w - 12);
      });
      s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      s.renderOrder = 10;
      this.scene.add(s);
      this.tags[p.id] = s;
    }
    return s;
  }

  resize(w, h, dpr) {
    this.r.setPixelRatio(dpr);
    this.r.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  }

  cycleView() {
    this.view = (this.view + 1) % 3;
    return ['TV', 'Close', 'Top'][this.view];
  }

  // humans: [bool, bool]; me: which team the local player controls
  render(m, humans, me, dt, time) {
    const penalties = m.phase === 'pens' || m.restart?.type === 'penalty';
    for (const p of m.players) {
      const v = (this.players[p.id] ||= this.makePlayer(p));
      v.g.position.set(p.x, 0, p.y);
      v.g.rotation.y = -Math.atan2(p.fy, p.fx);
      v.shadow.position.set(p.x, 0.02, p.y);
      const speed = Math.hypot(p.vx, p.vy);
      const swing = Math.sin(p.anim * 2.6) * Math.min(1, speed / 6) * 0.9;
      v.legs[0].rotation.z = swing;
      v.legs[1].rotation.z = p.kickAnim > 0 ? 1.2 - p.kickAnim * 2 : -swing;
      v.arms[0].rotation.set(0, 0, -swing * 0.8);
      v.arms[1].rotation.set(0, 0, swing * 0.8);
      v.body.rotation.set(0, 0, 0);
      v.body.position.set(0, 0, 0);
      if (p.slide > 0) {
        v.body.rotation.z = 1.25;
        v.body.position.set(0.7, 0.15, 0);
      } else if (p.dive) {
        // lean towards the side the keeper is moving to (world y -> player's local z)
        const side = Math.sign(p.dive) * (p.fx >= 0 ? 1 : -1);
        v.body.rotation.x = side * 1.2;
        v.body.position.y = 0.45;
        v.arms[0].rotation.x = 2.6;
        v.arms[1].rotation.x = -2.6;
      } else if (p.stun > 0.4) {
        v.body.rotation.z = -1.35;
        v.body.position.set(-0.6, 0.2, 0);
      }
      // the ball is in the keeper's hands
      if (p.role === 'GK' && m.ball.owner === p.id && m.ball.z > 0.8) v.arms[0].rotation.z = v.arms[1].rotation.z = 1.4;
    }

    const b = m.ball;
    this.ball.position.set(b.x, b.z + 0.22, b.y);
    this.ball.rotation.z -= ((b.vx || 0) * dt) / 0.22;
    this.ball.rotation.x += ((b.vy || 0) * dt) / 0.22;
    this.ballShadow.position.set(b.x, 0.03, b.y);
    this.ballShadow.scale.setScalar(Math.max(0.35, 0.85 - b.z * 0.07));

    // markers over controlled players
    const shown = new Set();
    for (let t = 0; t < 2; t++) {
      const mark = this.rings[t === me ? 0 : 1];
      const p = humans[t] ? m.players[m.ctl[t]] : null;
      mark.ring.visible = mark.arrow.visible = !!p && !penalties;
      if (!p) continue;
      mark.ring.position.set(p.x, 0.05, p.y);
      mark.arrow.position.set(p.x, 3.15 + Math.sin(time * 5) * 0.12, p.y);
      shown.add(p.id);
    }
    if (!humans[1 - me]) this.rings[1].ring.visible = this.rings[1].arrow.visible = false;
    if (b.owner >= 0) shown.add(b.owner);
    if (penalties) shown.clear();
    this.tags.forEach((s, id) => s && (s.visible = shown.has(id)));
    for (const id of shown) {
      const p = m.players[id];
      const s = this.tag(p);
      s.visible = true;
      s.position.set(p.x, 3.85, p.y);
      const k = this.cam.position.distanceTo(s.position) * 0.0026;
      s.scale.set(k * 28, k * 6.2, 1);
    }

    this.updateCamera(m, dt, penalties);
    this.r.render(this.scene, this.cam);
  }

  updateCamera(m, dt, penalties) {
    const b = m.ball;
    const cam = this.cam;
    const narrow = cam.aspect < 1.5 ? 1.5 / cam.aspect : 1;
    let pos;
    let look;
    let fov;
    if (penalties) {
      const end = Math.sign(b.x) || 1;
      pos = [end * (PITCH.hl - 25), 6.4, 0];
      look = [end * PITCH.hl, 1.2, 0];
      fov = 40;
    } else {
      const k = 1 - Math.exp(-dt * 4);
      this.focus.x += (Math.max(-PITCH.hl + 14, Math.min(PITCH.hl - 14, b.x)) - this.focus.x) * k;
      this.focus.z += (b.y - this.focus.z) * k;
      const { x, z } = this.focus;
      if (this.view === 0) {
        pos = [x * 0.82, 30, z * 0.45 + 47];
        look = [x, 0, z * 0.62 - 3];
        fov = 29;
      } else if (this.view === 1) {
        pos = [x * 0.95, 14, z + 25];
        look = [x, 0.5, z - 1];
        fov = 40;
      } else {
        pos = [x, 62, z * 0.6 + 16];
        look = [x, 0, z * 0.6];
        fov = 40;
      }
    }
    cam.fov = Math.min(70, fov * narrow);
    if (this.wasPen !== penalties) cam.position.set(...pos);
    else cam.position.lerp(new THREE.Vector3(...pos), 1 - Math.exp(-dt * 6));
    this.wasPen = penalties;
    cam.lookAt(...look);
    cam.updateProjectionMatrix();
  }

  dispose() {
    this.scene.traverse((o) => {
      o.geometry?.dispose?.();
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      ms.forEach((mt) => {
        mt.map?.dispose?.();
        mt.dispose();
      });
    });
    this.r.dispose();
  }
}
