// three.js view of the FPS: map, characters, first-person weapon and effects.
import * as THREE from 'three';
import { charById, TEAM_COLORS, WEAPONS } from './data.js';
import { EYE } from './sim.js';

const col = (c) => new THREE.Color(c);

function tex(draw, size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// box whose texture repeats once every `tile` metres on every face
function boxGeo(w, h, d, tile = 2) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
    }
  }
  return g;
}

const part = (parent, geo, mat, x, y, z) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
};

// a weapon pointing towards -z, built from a few boxes
function makeWeapon(key) {
  const g = new THREE.Group();
  const dark = new THREE.MeshLambertMaterial({ color: 0x23262e });
  const mid = new THREE.MeshLambertMaterial({ color: 0x4a505e });
  const wood = new THREE.MeshLambertMaterial({ color: 0x8a5a33 });
  const green = new THREE.MeshLambertMaterial({ color: 0x4d6b3c });
  const steel = new THREE.MeshLambertMaterial({ color: 0xc9d0da });
  const B = (w, h, d, m, x, y, z) => part(g, new THREE.BoxGeometry(w, h, d), m, x, y, z);
  let muzzle = -0.6;
  if (key === 'rifle') {
    B(0.07, 0.11, 0.55, mid, 0, 0, 0); B(0.035, 0.035, 0.3, dark, 0, 0.02, -0.4); B(0.05, 0.17, 0.08, dark, 0, -0.12, 0.02); B(0.06, 0.09, 0.2, dark, 0, -0.02, 0.34); B(0.02, 0.05, 0.08, dark, 0, 0.08, -0.05);
  } else if (key === 'pistol') {
    B(0.055, 0.075, 0.25, mid, 0, 0, 0); B(0.05, 0.13, 0.07, dark, 0, -0.09, 0.07); muzzle = -0.15;
  } else if (key === 'revolver') {
    B(0.045, 0.05, 0.3, steel, 0, 0.02, -0.04); B(0.08, 0.08, 0.1, steel, 0, 0, 0.08); B(0.05, 0.14, 0.07, wood, 0, -0.09, 0.15); muzzle = -0.2;
  } else if (key === 'sniper') {
    B(0.065, 0.1, 0.5, green, 0, 0, 0.05); B(0.03, 0.03, 0.6, dark, 0, 0.02, -0.5); B(0.055, 0.055, 0.26, dark, 0, 0.11, 0); B(0.06, 0.12, 0.24, green, 0, -0.03, 0.4); B(0.045, 0.11, 0.07, dark, 0, -0.1, 0.05); muzzle = -0.82;
  } else if (key === 'smg') {
    B(0.075, 0.11, 0.3, dark, 0, 0, 0); B(0.035, 0.035, 0.14, mid, 0, 0.01, -0.2); B(0.045, 0.22, 0.06, mid, 0, -0.14, -0.04); muzzle = -0.3;
  } else if (key === 'shotgun') {
    B(0.05, 0.05, 0.65, dark, 0, 0.03, -0.2); B(0.045, 0.045, 0.45, mid, 0, -0.03, -0.14); B(0.07, 0.07, 0.18, wood, 0, -0.03, -0.18); B(0.065, 0.1, 0.28, wood, 0, -0.03, 0.28); muzzle = -0.55;
  } else if (key === 'rocket') {
    B(0.16, 0.16, 0.8, green, 0, 0.03, -0.05); B(0.19, 0.19, 0.1, dark, 0, 0.03, -0.46); B(0.19, 0.19, 0.08, dark, 0, 0.03, 0.34); B(0.05, 0.14, 0.07, dark, 0, -0.11, 0.05); muzzle = -0.55;
  } else if (key === 'knife') {
    B(0.015, 0.05, 0.3, steel, 0, 0.02, -0.14); B(0.03, 0.04, 0.13, dark, 0, 0.01, 0.08); muzzle = -0.3;
  }
  g.userData.muzzle = muzzle;
  return g;
}

export class FpsRenderer {
  constructor(canvas, game) {
    this.canvas = canvas;
    this.game = game;
    const map = game.map;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = col(map.sky);
    this.scene.fog = new THREE.Fog(col(map.sky), 45, 130);
    this.cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 400);
    this.cam.rotation.order = 'YXZ';
    this.scene.add(this.cam);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x55504a, map.night ? 0.8 : 1.15));
    const sun = new THREE.DirectionalLight(map.night ? 0x8fa0ff : 0xfff0d8, map.night ? 0.7 : 1.3);
    sun.position.set(20, 40, 12);
    this.scene.add(sun);
    this.effects = [];
    this.actors = new Map();
    this.shots = new Map(); // projectile meshes
    this.kick = 0;
    this.bob = 0;
    this.buildMap(map);
    this.buildPickups(game.pickups);
    this.view = null;
    this.viewKey = '';
    this.flashTex = tex((x, s) => {
      const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,220,1)');
      g.addColorStop(0.4, 'rgba(255,180,60,0.9)');
      g.addColorStop(1, 'rgba(255,120,0,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, s, s);
    });
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, blending: THREE.AdditiveBlending, depthTest: false }));
    this.flash.scale.set(0.22, 0.22, 1);
    this.flash.visible = false;
    this.cam.add(this.flash);
    this.flashT = 0;
  }

  buildMap(map) {
    const panel = tex((x, s) => {
      x.fillStyle = '#d8d8d8';
      x.fillRect(0, 0, s, s);
      for (let i = 0; i < 160; i++) {
        const v = 190 + Math.random() * 60;
        x.fillStyle = `rgb(${v},${v},${v})`;
        x.fillRect(Math.random() * s, Math.random() * s, 3, 3);
      }
      x.strokeStyle = 'rgba(0,0,0,0.28)';
      x.lineWidth = 3;
      x.strokeRect(1, 1, s - 2, s - 2);
    });
    const floorTex = panel.clone();
    floorTex.needsUpdate = true;
    floorTex.repeat.set(map.hw, map.hd);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(map.hw * 2, map.hd * 2), new THREE.MeshLambertMaterial({ color: col(map.floor), map: floorTex }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    const mats = {};
    for (const s of map.solids) {
      mats[s.c] ||= new THREE.MeshLambertMaterial({ color: col(map.colors[s.c]), map: panel, emissive: map.night && (s.c === 'pink' || s.c === 'cyan') ? col(map.colors[s.c]).multiplyScalar(0.55) : col(0x000000) });
      const w = s.x1 - s.x0;
      const h = s.y1 - s.y0;
      const d = s.z1 - s.z0;
      part(this.scene, boxGeo(w, h, d), mats[s.c], (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, (s.z0 + s.z1) / 2);
    }
  }

  buildPickups(list) {
    const icon = (bg, draw) => tex((x, s) => { x.fillStyle = bg; x.fillRect(0, 0, s, s); x.fillStyle = '#fff'; draw(x, s); });
    const hp = icon('#d63a4a', (x) => { x.fillRect(26, 12, 12, 40); x.fillRect(12, 26, 40, 12); });
    const am = icon('#c79a1e', (x) => { for (const i of [14, 28, 42]) { x.fillRect(i, 22, 8, 30); x.fillRect(i + 1, 12, 6, 10); } });
    this.pickupMeshes = list.map((k) => {
      const m = part(this.scene, new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial({ map: k.type === 'health' ? hp : am }), k.x, k.y + 0.6, k.z);
      return m;
    });
  }

  makeActor(p, teams) {
    const ch = charById(p.char);
    const color = teams ? TEAM_COLORS[p.team] : ch.color;
    const main = new THREE.MeshLambertMaterial({ color: col(color) });
    const dark = new THREE.MeshLambertMaterial({ color: col(color).multiplyScalar(0.45) });
    const skin = new THREE.MeshLambertMaterial({ color: 0xd9a577 });
    const black = new THREE.MeshLambertMaterial({ color: 0x16181f });
    const g = new THREE.Group();
    const bulk = ch.id === 'titan' ? 1.25 : ch.id === 'ghost' ? 0.88 : 1;
    const legGeo = new THREE.BoxGeometry(0.22 * bulk, 0.78, 0.24);
    legGeo.translate(0, -0.39, 0);
    const legs = [-0.14, 0.14].map((x) => part(g, legGeo, dark, x * bulk, 0.78, 0));
    part(g, new THREE.BoxGeometry(0.56 * bulk, 0.66, 0.34), main, 0, 1.12, 0);
    part(g, new THREE.BoxGeometry(0.4, 0.4, 0.4), skin, 0, 1.66, 0);
    // every character has its own headgear so it can be recognised at a distance
    if (ch.id === 'vanguard') part(g, new THREE.BoxGeometry(0.46, 0.18, 0.46), main, 0, 1.86, 0);
    else if (ch.id === 'falcon') { part(g, new THREE.BoxGeometry(0.48, 0.1, 0.6), dark, 0, 1.85, -0.06); part(g, new THREE.BoxGeometry(0.42, 0.3, 0.1), dark, 0, 1.68, 0.24); }
    else if (ch.id === 'titan') { part(g, new THREE.BoxGeometry(0.5, 0.42, 0.5), dark, 0, 1.74, 0.03); part(g, new THREE.BoxGeometry(0.96, 0.18, 0.4), dark, 0, 1.4, 0); }
    else if (ch.id === 'ghost') part(g, new THREE.BoxGeometry(0.46, 0.3, 0.46), black, 0, 1.76, 0);
    else { part(g, new THREE.SphereGeometry(0.28, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), dark, 0, 1.8, 0); part(g, new THREE.BoxGeometry(0.3, 0.36, 0.2), black, 0, 1.15, 0.28); }
    part(g, new THREE.BoxGeometry(0.34, 0.09, 0.05), black, 0, 1.7, -0.21); // visor shows where they look
    const arms = new THREE.Group();
    arms.position.set(0, 1.3, 0);
    g.add(arms);
    for (const x of [-0.34, 0.34]) part(arms, new THREE.BoxGeometry(0.14, 0.14, 0.5), main, x * bulk, 0, -0.18);
    const guns = ch.weapons.map((w) => {
      const gun = makeWeapon(w);
      gun.position.set(0.18, -0.02, -0.42);
      arms.add(gun);
      return gun;
    });
    const label = document.createElement('canvas');
    label.width = 256;
    label.height = 48;
    const x = label.getContext('2d');
    x.font = 'bold 28px system-ui';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.lineWidth = 6;
    x.strokeStyle = '#000';
    x.strokeText(p.name, 128, 26);
    x.fillStyle = teams ? color : '#fff';
    x.fillText(p.name, 128, 26);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(label), transparent: true }));
    tag.position.set(0, 2.22, 0);
    tag.scale.set(1.5, 0.28, 1);
    g.add(tag);
    this.scene.add(g);
    return { g, legs, arms, guns, tag, key: p.char + p.team, anim: 0, fall: 0 };
  }

  resize(w, h, dpr) {
    this.r.setPixelRatio(dpr);
    this.r.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  }

  tracer(from, to, color) {
    const g = new THREE.BufferGeometry().setFromPoints([from, to]);
    const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
    this.add(new THREE.Line(g, m), 0.09, (o, k) => (o.material.opacity = k * 0.85));
  }

  burst(x, y, z, color, size, life, grow = 1) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(size, 8, 6), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
    m.position.set(x, y, z);
    this.add(m, life, (o, k) => {
      o.material.opacity = k * 0.85;
      o.scale.setScalar(1 + (1 - k) * grow);
    });
  }

  add(obj, life, update) {
    this.scene.add(obj);
    this.effects.push({ obj, life, max: life, update });
    if (this.effects.length > 120) this.dropEffect(0);
  }

  dropEffect(i) {
    const e = this.effects[i];
    this.scene.remove(e.obj);
    e.obj.geometry.dispose();
    e.obj.material.dispose();
    this.effects.splice(i, 1);
  }

  event(e, meId) {
    if (e.type === 'shot') {
      const p = this.game.players.get(e.id);
      if (!p) return;
      const mine = e.id === meId;
      let from;
      if (mine) {
        this.kick = Math.min(1, this.kick + (WEAPONS[e.w].rpm < 150 ? 1 : 0.35));
        if (!WEAPONS[e.w].melee) this.flashT = 0.05;
        this.cam.updateMatrixWorld();
        from = new THREE.Vector3(0.18, -0.16, -0.9).applyMatrix4(this.cam.matrixWorld);
      } else from = new THREE.Vector3(p.x - Math.sin(p.yaw) * 0.7, p.y + 1.32, p.z - Math.cos(p.yaw) * 0.7);
      if (!mine && !WEAPONS[e.w].melee) this.burst(from.x, from.y, from.z, 0xffc44d, 0.14, 0.06, 0.5);
      for (const [x, y, z, hit] of e.ends) {
        this.tracer(from, new THREE.Vector3(x, y, z), 0xffe59a);
        this.burst(x, y, z, hit ? 0xff3b3b : 0xd9d3c4, 0.06, 0.18, 1.5);
      }
    } else if (e.type === 'explode') {
      this.burst(e.x, e.y, e.z, 0xff9a2b, e.r * 0.3, 0.35, 2.4);
      this.burst(e.x, e.y, e.z, 0xfff1b0, e.r * 0.18, 0.22, 1.8);
      this.burst(e.x, e.y + 0.3, e.z, 0x555555, e.r * 0.22, 0.8, 2);
    } else if (e.type === 'kill') {
      const p = this.game.players.get(e.on);
      if (p) this.burst(p.x, p.y + 1, p.z, 0xff4040, 0.35, 0.35, 2);
    }
  }

  // me: our player (or null); look: {yaw, pitch}; zoom factor
  render(dt, time, me, look, zoom, moving) {
    const game = this.game;
    const teams = game.mode === 'tdm';
    const live = new Set();
    for (const p of game.players.values()) {
      live.add(p.id);
      let a = this.actors.get(p.id);
      if (a && a.key !== p.char + p.team) {
        this.scene.remove(a.g);
        a = null;
      }
      if (!a) this.actors.set(p.id, (a = this.makeActor(p, teams)));
      a.g.visible = !(me && p.id === me.id);
      a.g.position.set(p.x, p.y, p.z);
      a.g.rotation.set(0, p.yaw, 0, 'YXZ');
      if (p.dead) {
        a.fall = Math.min(1, a.fall + dt * 4);
        a.g.rotation.x = a.fall * 1.5;
        if (p.respawnT < 1.6) a.g.visible = false;
      } else a.fall = 0;
      const speed = Math.hypot(p.vx || 0, p.vz || 0);
      a.anim += dt * speed * 1.7;
      const swing = Math.sin(a.anim) * Math.min(1, speed / 4) * 0.7;
      a.legs[0].rotation.x = swing;
      a.legs[1].rotation.x = -swing;
      a.arms.rotation.x = p.pitch;
      a.guns.forEach((g, i) => (g.visible = i === p.slot));
      a.tag.visible = !p.dead;
    }
    for (const [id, a] of this.actors) {
      if (!live.has(id)) {
        this.scene.remove(a.g);
        this.actors.delete(id);
      }
    }

    const seen = new Set();
    for (const q of game.projectiles) {
      seen.add(q.id);
      let m = this.shots.get(q.id);
      if (!m) {
        m = q.kind === 'rocket'
          ? new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.45), new THREE.MeshBasicMaterial({ color: 0xffb347 }))
          : new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshLambertMaterial({ color: 0x2f4a2a, emissive: 0x112200 }));
        this.scene.add(m);
        this.shots.set(q.id, m);
      }
      m.position.set(q.x, q.y, q.z);
      if (q.kind === 'rocket') {
        m.lookAt(q.x + q.vx, q.y + q.vy, q.z + q.vz);
        if (Math.random() < dt * 40) this.burst(q.x, q.y, q.z, 0x999999, 0.09, 0.3, 2);
      }
    }
    for (const [id, m] of this.shots) {
      if (!seen.has(id)) {
        this.scene.remove(m);
        m.geometry.dispose();
        this.shots.delete(id);
      }
    }
    game.pickups.forEach((k, i) => {
      const m = this.pickupMeshes[i];
      m.visible = k.t <= 0;
      m.rotation.y = time * 1.5;
      m.position.y = k.y + 0.6 + Math.sin(time * 3 + i) * 0.08;
    });
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.life -= dt;
      if (e.life <= 0) this.dropEffect(i);
      else e.update(e.obj, e.life / e.max);
    }

    // camera and first-person weapon
    const cam = this.cam;
    if (me) {
      const ox = me.ox || 0;
      const oy = me.oy || 0;
      const oz = me.oz || 0;
      cam.position.set(me.x + ox, me.y + oy + (me.dead ? 0.5 : EYE), me.z + oz);
      cam.rotation.set(me.dead ? -0.35 : look.pitch, look.yaw, me.dead ? 0.5 : 0);
    } else {
      const m = game.map;
      cam.position.set(Math.sin(time * 0.1) * m.hw, 18, Math.cos(time * 0.1) * m.hd);
      cam.lookAt(0, 0, 0);
    }
    const fov = 75 / zoom;
    cam.fov += (fov - cam.fov) * Math.min(1, dt * 14);
    cam.updateProjectionMatrix();

    const key = me && !me.dead ? charById(me.char).weapons[me.slot] : '';
    if (key !== this.viewKey) {
      if (this.view) cam.remove(this.view);
      this.view = key ? makeWeapon(key) : null;
      if (this.view) {
        this.view.scale.setScalar(0.72);
        cam.add(this.view);
      }
      this.viewKey = key;
      this.swap = 1;
    }
    this.kick = Math.max(0, this.kick - dt * 6);
    this.swap = Math.max(0, (this.swap || 0) - dt * 4);
    if (moving) this.bob += dt * 10;
    this.flashT -= dt;
    this.flash.visible = this.flashT > 0 && !!this.view && zoom < 2;
    if (this.view) {
      const w = WEAPONS[key];
      const aiming = zoom > 1.05;
      const reload = me.reloadT > 0 ? Math.sin(Math.min(1, 1 - me.reloadT / (w.reload || 1)) * Math.PI) : 0;
      this.view.visible = zoom < 2;
      this.view.position.set(
        (aiming ? 0.02 : 0.22) + Math.cos(this.bob * 0.5) * (moving ? 0.008 : 0),
        (aiming ? -0.15 : -0.2) + Math.abs(Math.sin(this.bob * 0.5)) * (moving ? 0.012 : 0) - reload * 0.2 - this.swap * 0.25,
        -0.45 + this.kick * 0.09 - (w.melee ? this.kick * 0.5 : 0),
      );
      this.view.rotation.set(this.kick * (w.melee ? -0.8 : 0.18) + reload * 0.7, w.melee ? 0.4 : 0, reload * 0.3);
      this.flash.position.set(this.view.position.x, this.view.position.y + 0.03, this.view.position.z + this.view.userData.muzzle * 0.72);
    }
    this.r.render(this.scene, cam);
  }

  dispose() {
    this.scene.traverse((o) => {
      o.geometry?.dispose?.();
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      ms.forEach((m) => {
        m.map?.dispose?.();
        m.dispose();
      });
    });
    this.r.dispose();
  }
}
