// three.js renderer for the race. World (x, y) -> three (x, height, y); heading a -> rotation.y = -a.
// The simulation stays 2D; this file only draws it. HUD is drawn on a separate 2D canvas (hud.js).
import * as THREE from 'three';
import { PIT, pointAt } from './tracks.js';
import { COMPOUNDS } from './physics.js';

const WALL_H = 16;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Q_FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

const col = (c) => new THREE.Color(c);
const shade = (c, k) => col(c).multiplyScalar(k);

function stripGeometry(T, step, left, right, yOff, colorFn) {
  // left/right: (i) => offset from the centre line (negative = left, using N = right-hand normal)
  const M = T.M;
  const n = Math.ceil(M / step);
  const pos = new Float32Array((n + 1) * 2 * 3);
  const colr = colorFn ? new Float32Array((n + 1) * 2 * 3) : null;
  const idx = [];
  for (let k = 0; k <= n; k++) {
    const i = (k * step) % M;
    const a = left(i);
    const b = right(i);
    const y = T.elev[i] + yOff;
    pos.set([T.X[i] + T.NX[i] * a, y, T.Y[i] + T.NY[i] * a], k * 6);
    pos.set([T.X[i] + T.NX[i] * b, y, T.Y[i] + T.NY[i] * b], k * 6 + 3);
    if (colorFn) {
      const c = colorFn(i, k);
      colr.set([c.r, c.g, c.b, c.r, c.g, c.b], k * 6);
    }
    if (k < n) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (colr) g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function wallGeometry(T, step, off, h, base, colorFn) {
  const M = T.M;
  const n = Math.ceil(M / step);
  const pos = new Float32Array((n + 1) * 2 * 3);
  const colr = new Float32Array((n + 1) * 2 * 3);
  const idx = [];
  for (let k = 0; k <= n; k++) {
    const i = (k * step) % M;
    const o = off(i);
    const x = T.X[i] + T.NX[i] * o;
    const z = T.Y[i] + T.NY[i] * o;
    const top = T.elev[i] + h;
    const bot = base === null ? T.elev[i] : base;
    pos.set([x, top, z, x, bot, z], k * 6);
    const c = colorFn(i, k);
    colr.set([c.r, c.g, c.b, c.r * 0.7, c.g * 0.7, c.b * 0.7], k * 6);
    if (k < n) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
  g.setIndex(idx);
  return g;
}

function textTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function roundTexture() {
  return textTexture(64, 64, (x) => {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
  });
}

// ---------------------------------------------------------------------------------
function makeCarModel(color) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: col(color), roughness: 0.35, metalness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15161d, roughness: 0.7 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f4f8, roughness: 0.5 });
  const parts = {};
  const add = (geo, mat, x, y, z, name) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    g.add(m);
    if (name) parts[name] = m;
    return m;
  };
  // car points along +X, +Y up, +Z to the right
  add(new THREE.BoxGeometry(34, 6, 9), bodyMat, -3, 6, 0, 'tub'); // main tub
  const nose = add(new THREE.ConeGeometry(4.2, 22, 12), bodyMat, 21, 5.5, 0, 'nose');
  nose.rotation.z = -Math.PI / 2;
  add(new THREE.BoxGeometry(14, 5, 8), bodyMat, -2, 4, 11, 'podR');
  add(new THREE.BoxGeometry(14, 5, 8), bodyMat, -2, 4, -11, 'podL');
  add(new THREE.BoxGeometry(18, 1.6, 0.8), white, -2, 9.2, 0); // stripe
  add(new THREE.BoxGeometry(10, 4, 6), dark, -3, 9, 0, 'cockpit');
  add(new THREE.SphereGeometry(2.6, 12, 10), white, -4, 12, 0, 'helmet');
  const halo = add(new THREE.TorusGeometry(3.4, 0.5, 6, 12, Math.PI), dark, -2, 11, 0);
  halo.rotation.set(0, Math.PI / 2, 0);
  // wings
  add(new THREE.BoxGeometry(5, 1.4, 30), dark, 31, 2.2, 0, 'fwing');
  add(new THREE.BoxGeometry(2, 5, 1.2), bodyMat, 31, 4, 14.5, 'fwingEndR');
  add(new THREE.BoxGeometry(2, 5, 1.2), bodyMat, 31, 4, -14.5, 'fwingEndL');
  add(new THREE.BoxGeometry(6, 1.6, 26), dark, -22, 15, 0, 'rwing');
  add(new THREE.BoxGeometry(5, 12, 1.2), bodyMat, -22, 11, 13, 'rwingEndR');
  add(new THREE.BoxGeometry(5, 12, 1.2), bodyMat, -22, 11, -13, 'rwingEndL');
  add(new THREE.BoxGeometry(3, 8, 2), dark, -22, 9, 0, 'rwingPost');
  // wheels
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x101015, roughness: 0.9 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xffd23b, roughness: 0.6, emissive: 0x332200 });
  parts.wheels = [];
  parts.caps = [];
  for (const [x, z, r, w] of [[19, -13, 5.5, 8], [19, 13, 5.5, 8], [-17, -13, 6.5, 11], [-17, 13, 6.5, 11]]) {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 18), tireMat);
    wh.rotation.x = Math.PI / 2;
    wh.position.set(x, r, z);
    g.add(wh);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.4, 14), capMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.copy(wh.position);
    g.add(cap);
    parts.wheels.push(wh);
    parts.caps.push(cap);
  }
  // turbo flame
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(3.2, 26, 10),
    new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  flame.rotation.z = Math.PI / 2;
  flame.position.set(-32, 7, 0);
  flame.visible = false;
  g.add(flame);
  parts.flame = flame;
  parts.bodyMat = bodyMat;
  parts.capMat = capMat;
  g.scale.setScalar(1.08);
  return { group: g, parts };
}

// ---------------------------------------------------------------------------------
export class Renderer3D {
  constructor(canvas, T) {
    this.T = T;
    this.canvas = canvas;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(62, 16 / 9, 4, 12000);
    this.view = 0; // 0 chase, 1 high, 2 hood
    this.hdg = null;
    this.camPos = new THREE.Vector3();
    this.cars = new Map();
    this.tmp = new THREE.Vector3();
    this.baseY = 0;
    this.buildGrid();
    this.buildWorld();
    this.buildParticles();
  }

  // spatial hash of centre-line samples, for height lookups at arbitrary (x, y)
  buildGrid() {
    const T = this.T;
    this.cell = 220;
    this.grid = new Map();
    for (let i = 0; i < T.M; i += 2) {
      const k = Math.floor(T.X[i] / this.cell) * 100003 + Math.floor(T.Y[i] / this.cell);
      let a = this.grid.get(k);
      if (!a) this.grid.set(k, (a = []));
      a.push(i);
    }
    let lo = Infinity;
    for (let i = 0; i < T.M; i++) lo = Math.min(lo, T.elev[i]);
    this.baseY = lo - 6;
  }

  heightAt(x, y) {
    const T = this.T;
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    let best = -1;
    let bd = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const a = this.grid.get((cx + dx) * 100003 + (cy + dy));
        if (!a) continue;
        for (const i of a) {
          const d = (T.X[i] - x) ** 2 + (T.Y[i] - y) ** 2;
          if (d < bd) {
            bd = d;
            best = i;
          }
        }
      }
    }
    if (best < 0) return this.baseY + 6;
    // only follow the hill while we are near the road
    const dist = Math.sqrt(bd);
    return dist < T.wallR[best] + 60 ? T.elev[best] : this.baseY + 6;
  }

  buildWorld() {
    const T = this.T;
    const th = T.theme;
    const night = T.def.theme === 'night';
    const sc = this.scene;
    const sky = night ? '#0a1330' : T.def.theme === 'snow' ? '#cfe0ee' : T.def.theme === 'desert' ? '#9ccbe8' : '#8ec5f0';
    sc.background = col(sky);
    sc.fog = new THREE.Fog(col(sky), 1400, 5200);

    sc.add(new THREE.HemisphereLight(night ? 0x6677aa : 0xffffff, col(th.ground), night ? 0.55 : 0.85));
    const sun = new THREE.DirectionalLight(night ? 0x9fb4ff : 0xfff2d8, night ? 0.5 : 1.1);
    sun.position.set(-600, 900, -400);
    sc.add(sun);

    // ground (big mowing-stripe texture)
    const b = T.bounds;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minY + b.maxY) / 2;
    const size = Math.max(b.maxX - b.minX, b.maxY - b.minY) + 9000;
    const stripe = textTexture(128, 128, (x, w, h) => {
      x.fillStyle = th.ground;
      x.fillRect(0, 0, w, h);
      x.fillStyle = th.ground2;
      x.fillRect(0, 0, w / 2, h / 2);
      x.fillRect(w / 2, h / 2, w / 2, h / 2);
    });
    stripe.wrapS = stripe.wrapT = THREE.RepeatWrapping;
    stripe.repeat.set(size / 520, size / 520);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: stripe, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, this.baseY, cz);
    sc.add(ground);

    // road + run-off + kerbs + walls
    let emax = 1;
    for (let i = 0; i < T.M; i++) emax = Math.max(emax, Math.abs(T.elev[i]));
    const hw = T.halfW;
    const roadBase = night ? 0.17 : 0.24;
    const road = new THREE.Mesh(
      stripGeometry(T, 1, () => -hw, () => hw, 0.5, (i) => {
        const e = T.elev[i] / emax;
        const v = roadBase + e * 0.05;
        return new THREE.Color(v, v + 0.01, v + 0.05);
      }),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
    );
    sc.add(road);
    // painted edge lines
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf2f2f6, side: THREE.DoubleSide });
    for (const sgn of [-1, 1]) {
      sc.add(new THREE.Mesh(stripGeometry(T, 1, () => sgn * (hw - 14) - 1.2, () => sgn * (hw - 14) + 1.2, 0.9), lineMat));
    }
    const runMat = new THREE.MeshStandardMaterial({ color: col(th.run), roughness: 1, side: THREE.DoubleSide });
    sc.add(new THREE.Mesh(stripGeometry(T, 2, (i) => -T.wallL[i], () => -hw, 0.3), runMat));
    sc.add(new THREE.Mesh(stripGeometry(T, 2, () => hw, (i) => T.wallR[i], 0.3), runMat));
    // kerbs
    const kc = (i, k) => ((k >> 1) & 1 ? new THREE.Color(0.9, 0.12, 0.12) : new THREE.Color(0.95, 0.95, 0.97));
    const kerbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    sc.add(new THREE.Mesh(stripGeometry(T, 2, () => -hw, () => -hw + 7, 0.8, kc), kerbMat));
    sc.add(new THREE.Mesh(stripGeometry(T, 2, () => hw - 7, () => hw, 0.8, kc), kerbMat));
    // walls (white/red blocks) + skirts that hold the road up on hills
    const wc = (i, k) => ((k >> 2) & 1 ? new THREE.Color(0.9, 0.12, 0.12) : new THREE.Color(0.95, 0.95, 0.97));
    const wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
    sc.add(new THREE.Mesh(wallGeometry(T, 2, (i) => -T.wallL[i], WALL_H, null, wc), wallMat));
    sc.add(new THREE.Mesh(wallGeometry(T, 2, (i) => T.wallR[i], WALL_H, null, wc), wallMat));
    const skirt = (sgn) =>
      new THREE.Mesh(
        wallGeometry(T, 2, (i) => sgn * (T.wallL[i] + 2), 0, this.baseY, () => shade(th.run, 0.55)),
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }),
      );
    sc.add(skirt(-1));
    sc.add(skirt(1));

    // pit lane
    if (T.pitLane?.length > 1) {
      const pts = T.pitLane;
      const lw = PIT.laneWidth / 2;
      const pos = [];
      const idx = [];
      pts.forEach((p, k) => {
        const q = pointAt(T, T.sEng + p.rel);
        const e = T.elev[q.i] + 0.7;
        pos.push(p.x + q.nx * lw, e, p.y + q.ny * lw, p.x - q.nx * lw, e, p.y - q.ny * lw);
        if (k < pts.length - 1) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      sc.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: night ? 0x2b2f3d : 0x4a4f63, roughness: 0.95, side: THREE.DoubleSide })));
    }
    // garages, boxes
    this.boxMarks = [];
    T.boxes.forEach((bx, k) => {
      const q = pointAt(T, T.sEng + bx.rel);
      const e = T.elev[q.i];
      const ang = -Math.atan2(bx.ty, bx.tx);
      const gar = new THREE.Mesh(new THREE.BoxGeometry(46, 26, 32), new THREE.MeshStandardMaterial({ color: 0x3b3f52, roughness: 0.8 }));
      gar.position.set(bx.bx, e + 13, bx.by);
      gar.rotation.y = ang;
      sc.add(gar);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(48, 3, 34), new THREE.MeshStandardMaterial({ color: 0x565b73 }));
      roof.position.set(bx.bx, e + 27, bx.by);
      roof.rotation.y = ang;
      sc.add(roof);
      const mark = new THREE.Mesh(
        new THREE.PlaneGeometry(56, 36),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }),
      );
      mark.rotation.x = -Math.PI / 2;
      mark.rotation.z = ang;
      mark.position.set(bx.x, e + 1.2, bx.y);
      sc.add(mark);
      this.boxMarks.push(mark);
    });
    // PIT sign
    {
      const l = T.pitLane[Math.min(T.pitLane.length - 1, 22)];
      const q = pointAt(T, T.sEng + l.rel);
      const tex = textTexture(256, 128, (x, w, h) => {
        x.fillStyle = '#1b2a8a';
        x.fillRect(0, 0, w, h);
        x.fillStyle = '#fff';
        x.font = 'bold 84px system-ui';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText('PIT', w / 2, h / 2 + 4);
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(70, 35), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      sign.position.set(l.x - q.nx * (PIT.laneWidth / 2 + 24), T.elev[q.i] + 40, l.y - q.ny * (PIT.laneWidth / 2 + 24));
      sign.rotation.y = -Math.atan2(q.ty, q.tx) + Math.PI / 2;
      sc.add(sign);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 40, 6), new THREE.MeshStandardMaterial({ color: 0x888 }));
      pole.position.set(sign.position.x, T.elev[q.i] + 20, sign.position.z);
      sc.add(pole);
    }

    // start / finish line + gantry
    {
      const p = pointAt(T, 0);
      const e = T.elev[p.i];
      const cols = Math.round((hw * 2) / 12);
      const tex = textTexture(64, cols * 16, (x, w, h) => {
        for (let k = 0; k < cols; k++)
          for (let r = 0; r < 4; r++) {
            x.fillStyle = (k + r) & 1 ? '#111' : '#f4f4f8';
            x.fillRect(r * 16, k * 16, 16, 16);
          }
      });
      const line = new THREE.Mesh(new THREE.PlaneGeometry(48, hw * 2), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      line.rotation.set(-Math.PI / 2, 0, 0);
      const holder = new THREE.Group();
      holder.add(line);
      holder.position.set(p.x, e + 1.1, p.y);
      holder.rotation.y = -Math.atan2(p.ty, p.tx);
      sc.add(holder);
      // gantry
      const gm = new THREE.MeshStandardMaterial({ color: 0x2b2f44, roughness: 0.6 });
      const gh = new THREE.Group();
      const post = (z) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(8, 90, 8), gm);
        m.position.set(0, 45, z);
        gh.add(m);
      };
      post(-hw - 16);
      post(hw + 16);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(14, 16, hw * 2 + 48), gm);
      beam.position.set(0, 92, 0);
      gh.add(beam);
      const bannerTex = textTexture(512, 64, (x, w, h) => {
        x.fillStyle = '#d6203a';
        x.fillRect(0, 0, w, h);
        x.fillStyle = '#fff';
        x.font = 'bold 40px system-ui';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText('TURBO GP', w / 2, h / 2);
      });
      for (const s of [1, -1]) {
        const ban = new THREE.Mesh(new THREE.PlaneGeometry(hw * 1.6, hw * 0.2), new THREE.MeshBasicMaterial({ map: bannerTex }));
        ban.position.set(8 * s, 92, 0);
        ban.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
        gh.add(ban);
      }
      gh.position.set(p.x, e, p.y);
      gh.rotation.y = -Math.atan2(p.ty, p.tx);
      sc.add(gh);
    }

    // trees / rocks (instanced)
    const trees = T.deco.filter((d) => !d.k);
    const rocks = T.deco.filter((d) => d.k);
    const dummy = new THREE.Object3D();
    const treeMat = new THREE.MeshStandardMaterial({ color: col(th.deco), roughness: 0.9, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3420, roughness: 1 });
    const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 2.6, 7), treeMat, Math.max(1, trees.length));
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.2, 1, 6), trunkMat, Math.max(1, trees.length));
    trees.forEach((d, k) => {
      const r = d.r * 1.1;
      const y = this.heightAt(d.x, d.y) > this.baseY + 10 ? this.baseY : this.baseY;
      dummy.position.set(d.x, y + r * 2.0, d.y);
      dummy.scale.set(r, r * 1.9, r);
      dummy.rotation.set(0, k, 0);
      dummy.updateMatrix();
      crown.setMatrixAt(k, dummy.matrix);
      dummy.position.set(d.x, y + r * 0.5, d.y);
      dummy.scale.set(r, r, r);
      dummy.updateMatrix();
      trunk.setMatrixAt(k, dummy.matrix);
    });
    sc.add(crown, trunk);
    const rockMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: col(th.deco2), roughness: 1, flatShading: true }), Math.max(1, rocks.length));
    rocks.forEach((d, k) => {
      dummy.position.set(d.x, this.baseY + d.r * 0.4, d.y);
      dummy.scale.set(d.r, d.r * 0.7, d.r);
      dummy.rotation.set(k, k * 2, 0);
      dummy.updateMatrix();
      rockMesh.setMatrixAt(k, dummy.matrix);
    });
    sc.add(rockMesh);

    // pit crew placeholders
    this.crew = [];
    for (let k = 0; k < 5; k++) {
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(3, 8, 4, 8), new THREE.MeshStandardMaterial({ color: k === 4 ? 0xffd23b : 0x3fa7ff }));
      m.visible = false;
      sc.add(m);
      this.crew.push(m);
    }
    this.blob = roundTexture();
  }

  buildParticles() {
    const mk = (n, size, blending) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setDrawRange(0, 0);
      const m = new THREE.PointsMaterial({
        size,
        map: this.blob || roundTexture(),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        sizeAttenuation: true,
        blending,
        opacity: 1,
      });
      const p = new THREE.Points(g, m);
      p.frustumCulled = false;
      this.scene.add(p);
      return { p, n };
    };
    this.blob = roundTexture();
    this.pSparks = mk(300, 7, THREE.AdditiveBlending);
    this.pSmoke = mk(300, 34, THREE.NormalBlending);
    this.pSkid = mk(720, 6, THREE.NormalBlending);
    this.pSkid.p.material.map = null;
    this.pSkid.p.material.opacity = 0.55;
    this.pSkid.p.material.needsUpdate = true;
    this.pDeb = mk(100, 8, THREE.NormalBlending);
    this.pDeb.p.material.map = null;
    this.pDeb.p.material.needsUpdate = true;
  }

  resize(w, h, dpr) {
    this.r.setPixelRatio(dpr || 1);
    this.r.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  }

  cycleView() {
    this.view = (this.view + 1) % 3;
    return ['Chase', 'High', 'Cockpit'][this.view];
  }

  carModel(car) {
    let m = this.cars.get(car.id);
    if (!m) {
      m = makeCarModel(car.color);
      m.shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(64, 40),
        new THREE.MeshBasicMaterial({ map: this.blob, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }),
      );
      m.shadow.rotation.x = -Math.PI / 2;
      this.scene.add(m.shadow);
      // name tag
      const tex = textTexture(256, 56, (x, w, h) => {
        x.fillStyle = 'rgba(0,0,0,0.6)';
        x.fillRect(0, 0, w, h);
        x.fillStyle = '#fff';
        x.font = 'bold 34px system-ui';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(car.name, w / 2, h / 2 + 2);
      });
      m.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      m.tag.scale.set(60, 13, 1);
      m.tag.renderOrder = 10;
      this.scene.add(m.tag);
      this.scene.add(m.group);
      this.cars.set(car.id, m);
    }
    return m;
  }

  carHeight(car) {
    const T = this.T;
    let f = car.s / T.ds;
    f = ((f % T.M) + T.M) % T.M;
    const i = Math.floor(f);
    const t = f - i;
    const j = (i + 1) % T.M;
    return { y: T.elev[i] + (T.elev[j] - T.elev[i]) * t, slope: T.slope[i] };
  }

  updateCar(car, me, time, showMarker) {
    const m = this.carModel(car);
    const P = m.parts;
    const { y, slope } = this.carHeight(car);
    const wrecked = car.state === 'wrecked';
    const g = m.group;
    g.position.set(car.x, y + 1.2, car.y);
    g.rotation.set(0, -car.a, 0, 'YXZ');
    // pitch with the hill; roll with lateral slip; wrecked cars lie on their side
    g.rotateZ(Math.atan(slope));
    if (wrecked) g.rotateX(Math.PI * 0.42);
    else g.rotateX(Math.max(-0.12, Math.min(0.12, -(car.steer || 0) * Math.min(1, (car.speed || 0) / 600) * 0.1)));
    // damage
    const dmg = car.dmg;
    P.fwing.visible = dmg < 25 && !wrecked;
    P.fwingEndR.visible = P.fwingEndL.visible = dmg < 25 && !wrecked;
    P.rwing.visible = P.rwingEndR.visible = P.rwingEndL.visible = P.rwingPost.visible = dmg < 50 && !wrecked;
    P.wheels[0].visible = P.caps[0].visible = dmg < 78 || wrecked;
    const comp = (COMPOUNDS[car.comp] || COMPOUNDS.M).color;
    P.capMat.color.set(comp);
    P.capMat.emissive.set(comp).multiplyScalar(0.18);
    const dark = wrecked ? 0.4 : 1 - Math.min(0.4, dmg / 250);
    P.bodyMat.color.set(car.color).multiplyScalar(dark);
    P.flame.visible = !!car.turboOn && !wrecked;
    if (P.flame.visible) {
      const f = 0.8 + Math.random() * 0.7;
      P.flame.scale.set(1, f, 1);
      P.flame.position.x = -32 - 13 * (f - 1);
    }
    // wheels spin hint (just rotate caps slightly): skipped for perf
    g.visible = true;
    P.bodyMat.transparent = car.ghost > 0 && !wrecked;
    P.bodyMat.opacity = P.bodyMat.transparent ? 0.45 + 0.35 * Math.sin(time * 22) : 1;
    m.shadow.position.set(car.x, y + 1.0, car.y);
    // flat on the ground, long side along the car
    m.shadow.quaternion.setFromAxisAngle(Y_AXIS, -car.a).multiply(Q_FLAT);
    m.tag.position.set(car.x, y + 52, car.y);
    // a tag right next to the camera would fill the screen
    m.tag.visible = car !== me && !wrecked && this.cam.position.distanceTo(m.tag.position) > 230;
    return y;
  }

  render(scene, dt, speedFrac) {
    const T = this.T;
    const me = scene.me;
    const live = new Set();
    for (const car of scene.cars) {
      live.add(car.id);
      this.updateCar(car, me, scene.time, scene.showMarker);
    }
    for (const [id, m] of this.cars) {
      if (!live.has(id)) {
        this.scene.remove(m.group, m.shadow, m.tag);
        this.cars.delete(id);
      }
    }

    // pit crews
    let crewShown = 0;
    for (const car of scene.cars) {
      if (car.state === 'pit' && car.pit && car.pit.phase === 'serv') {
        const b = T.boxes[car.slot % T.boxes.length];
        const q = pointAt(T, T.sEng + b.rel);
        const e = T.elev[q.i];
        const spots = [[-14, -20], [14, -20], [-14, 20], [14, 20], [30, 0]];
        spots.forEach(([a, o], k) => {
          const wob = Math.sin(scene.time * 14 + k * 1.7) * 3;
          const c = this.crew[k];
          c.visible = true;
          c.position.set(b.x + b.tx * (a + wob) + b.nx * o, e + 8, b.y + b.ty * (a + wob) + b.ny * o);
        });
        crewShown = 5;
        break;
      }
    }
    for (let k = crewShown; k < 5; k++) this.crew[k].visible = false;
    // our pit box blinks
    const mySlot = me ? me.slot % T.boxes.length : -1;
    this.boxMarks.forEach((m, k) => {
      const mine = k === mySlot;
      m.material.color.set(mine ? 0xffd23b : 0xffffff);
      m.material.opacity = mine ? 0.5 + 0.4 * Math.sin(scene.time * 6) : 0.3;
    });

    this.updateParticles(scene);
    this.updateCamera(scene, dt, speedFrac);
    this.r.render(this.scene, this.cam);
  }

  updateParticles(scene) {
    const hAt = (p) => (p._h !== undefined ? p._h : (p._h = this.heightAt(p.x, p.y)));
    const fill = (set, arr, fn) => {
      const pos = set.p.geometry.attributes.position;
      const clr = set.p.geometry.attributes.color;
      const n = Math.min(arr.length, set.n);
      for (let k = 0; k < n; k++) {
        const o = fn(arr[k]);
        pos.setXYZ(k, o[0], o[1], o[2]);
        clr.setXYZ(k, o[3], o[4], o[5]);
      }
      set.p.geometry.setDrawRange(0, n);
      pos.needsUpdate = clr.needsUpdate = true;
    };
    const cc = new THREE.Color();
    fill(this.pSparks, scene.sparks, (p) => {
      const f = Math.max(0, p.life / p.max);
      cc.set(p.color).multiplyScalar(f * 1.2);
      return [p.x, hAt({ x: p.x, y: p.y }) + 6 + (1 - f) * 8, p.y, cc.r, cc.g, cc.b];
    });
    fill(this.pSmoke, scene.smoke, (p) => {
      const t = 1 - p.life / p.max;
      cc.set(p.color).multiplyScalar(Math.max(0.05, (1 - t) * p.alpha * 1.4));
      return [p.x, hAt({ x: p.x, y: p.y }) + 8 + t * 22, p.y, cc.r, cc.g, cc.b];
    });
    fill(this.pSkid, scene.skids, (p) => {
      const f = Math.min(1, p.life / 4) * 0.25;
      return [p.x, hAt(p) + 1.1, p.y, f, f, f + 0.01];
    });
    fill(this.pDeb, scene.debris, (p) => {
      cc.set(p.color).multiplyScalar(Math.min(1, p.life / 1.5));
      return [p.x, hAt({ x: p.x, y: p.y }) + 3, p.y, cc.r, cc.g, cc.b];
    });
    // smoke/skids use colour as brightness over a normal blend: lighten against the road for readability
    this.pSmoke.p.material.opacity = 0.7;
    // fade gaps: Points have no per-vertex alpha, so dim colours stand in for transparency
  }

  updateCamera(scene, dt, speedFrac) {
    const me = scene.me;
    const cam = this.cam;
    const { y } = this.carHeight(me);
    const a = me.a;
    // smoothed heading (follow the car, but lazily so corners feel like corners)
    if (this.hdg === null) this.hdg = a;
    let da = a - this.hdg;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    this.hdg += da * (1 - Math.exp(-dt * (this.view === 2 ? 30 : 5)));
    const h = this.hdg;
    const fx = Math.cos(h);
    const fz = Math.sin(h);
    const sf = Math.min(1, speedFrac);
    let pos;
    let look;
    if (this.view === 0) {
      const dist = 105 + sf * 45;
      const hgt = 42 + sf * 20;
      pos = [me.x - fx * dist, y + hgt, me.y - fz * dist];
      look = [me.x + fx * 90, y + 14, me.y + fz * 90];
      cam.fov += (66 + sf * 16 - cam.fov) * (1 - Math.exp(-dt * 3));
    } else if (this.view === 1) {
      const dist = 80 + sf * 90;
      const hgt = 300 + sf * 140;
      pos = [me.x - fx * dist, y + hgt, me.y - fz * dist];
      look = [me.x + fx * 110, y, me.y + fz * 110];
      cam.fov += (58 - cam.fov) * (1 - Math.exp(-dt * 3));
    } else {
      pos = [me.x + Math.cos(a) * 6, y + 16, me.y + Math.sin(a) * 6];
      look = [me.x + Math.cos(a) * 200, y + 12, me.y + Math.sin(a) * 200];
      cam.fov += (80 + sf * 18 - cam.fov) * (1 - Math.exp(-dt * 3));
    }
    const sk = scene.shake || 0;
    cam.position.set(pos[0] + (Math.random() - 0.5) * sk, pos[1] + (Math.random() - 0.5) * sk * 0.6, pos[2] + (Math.random() - 0.5) * sk);
    cam.lookAt(look[0], look[1], look[2]);
    cam.updateProjectionMatrix();
    // hide our own body in the cockpit view so it does not block the screen
    const mm = this.cars.get(me.id);
    if (mm) mm.group.visible = this.view !== 2;
  }

  dispose() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => {
          m.map?.dispose?.();
          m.dispose();
        });
      }
    });
    this.r.dispose();
    this.r.forceContextLoss?.();
  }
}
