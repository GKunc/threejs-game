import * as THREE from 'three';
import { ARENA, type Land } from '../shared/land';
import { PALETTE } from './palette';
import { runeRing, runes } from './runes';

const SPARKS = 360;
const CINDERS = 260;
const STARS = 10;
const GOLD = new THREE.Color(1, 0.78, 0.36);

interface Particle { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number }
const particle = (): Particle => ({ p: new THREE.Vector3(0, -999, 0), v: new THREE.Vector3(), life: 0, max: 1 });

/** Sparks, shock waves, and the burst of embers and ash when somebody is beaten. */
export class Effects {
  private readonly sparks = Array.from({ length: SPARKS }, particle);
  private readonly sparkColors = new Float32Array(SPARKS * 3);
  private readonly tints = new Float32Array(SPARKS * 3);
  private readonly points: THREE.Points;
  private nextSpark = 0;

  private readonly cinders = Array.from({ length: CINDERS }, () => ({ ...particle(), axis: new THREE.Vector3(), spin: 0, size: 1, hot: new THREE.Color() }));
  private readonly lumps: THREE.InstancedMesh;
  private nextCinder = 0;

  private readonly waves: Array<{ mesh: THREE.Mesh; v: THREE.Vector3; age: number; life: number; grow: number; strength: number }> = [];
  private readonly flash = new THREE.PointLight(0xffffff, 0, 9, 1.6);
  /** Where steel met steel: a small sun, there and gone. */
  private readonly stars: Array<{ s: THREE.Sprite; age: number; life: number; size: number }>;
  private nextStar = 0;
  /** What it all falls onto. */
  land: Land = ARENA;

  constructor(private readonly scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.sparkColors, 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({
      size: 0.13, map: dot(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.points.frustumCulled = false;

    this.lumps = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.3), new THREE.MeshBasicMaterial(), CINDERS);
    this.lumps.frustumCulled = false;
    for (let i = 0; i < CINDERS; i++) this.lumps.setColorAt(i, new THREE.Color(1, 1, 1));
    const map = sunburst();
    this.stars = Array.from({ length: STARS }, () => {
      const s = new THREE.Sprite(nearer(new THREE.SpriteMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
      s.visible = false;
      scene.add(s);
      return { s, age: 0, life: 1, size: 1 };
    });
    scene.add(this.points, this.lumps, this.flash);
  }

  /** Rays of white gold, wherever something struck home. */
  private burstOf(at: THREE.Vector3, size: number) {
    const star = this.stars[this.nextStar];
    this.nextStar = (this.nextStar + 1) % STARS;
    star.s.position.copy(at);
    star.s.visible = true;
    star.age = 0;
    star.life = 0.16 + size * 0.045;
    star.size = size;
    (star.s.material as THREE.SpriteMaterial).rotation = Math.random() * Math.PI;
  }

  spark(at: THREE.Vector3, color: number, count: number, speed: number) {
    const c = new THREE.Color(color).lerp(GOLD, 0.6).multiplyScalar(1.5);
    this.burstOf(at, 0.9 + speed * 0.17);
    for (let i = 0; i < count; i++) {
      const n = this.nextSpark;
      this.nextSpark = (n + 1) % SPARKS;
      const s = this.sparks[n];
      s.p.copy(at);
      s.v.randomDirection().multiplyScalar(speed * (0.3 + Math.random() * 0.9));
      s.v.y += speed * 0.25;
      s.life = s.max = 0.22 + Math.random() * 0.35;
      this.tints.set([c.r, c.g, c.b], n * 3);
    }
    this.flash.position.copy(at);
    this.flash.color.set(color).lerp(new THREE.Color(1, 1, 1), 0.3);
    this.flash.intensity = Math.max(this.flash.intensity, count * 0.9);
  }

  /** Lumps of coal and ash, and among them a few in the colour of whoever it was. */
  burst(at: { x: number; y: number; z: number }, color: number | THREE.Color, count = 64, wide = 1) {
    const main = typeof color === 'number' ? new THREE.Color(PALETTE[color].tint) : color;
    for (let i = 0; i < count; i++) {
      const n = this.nextCinder;
      this.nextCinder = (n + 1) % CINDERS;
      const s = this.cinders[n];
      const y = Math.random();
      const a = Math.random() * Math.PI * 2;
      const r = 0.34 * wide * (1 - y * 0.5);
      s.p.set(at.x + Math.cos(a) * r, at.y + 0.1 + y * 1.7 * wide, at.z + Math.sin(a) * r);
      const out = 1.5 + Math.random() * 4;
      s.v.set(Math.cos(a) * out, 1.5 + Math.random() * 5, Math.sin(a) * out);
      s.axis.randomDirection();
      s.spin = 4 + Math.random() * 14;
      s.size = (0.08 + Math.random() * 0.2) * (0.6 + wide * 0.4);
      s.life = s.max = 1.4 + Math.random() * 1.1;
      if (i % 6 === 0) s.hot.copy(main); else if (i % 6 < 3) s.hot.setRGB(0.05, 0.045, 0.055); else if (i % 6 === 3) s.hot.setRGB(1.5, 0.92, 0.3); else s.hot.setRGB(1.3, 0.34, 0.05);
      s.hot.multiplyScalar(0.7 + Math.random() * 0.6);
    }
  }

  /** Rings of disturbed air, rolling out in front of whoever pushed. */
  push(x: number, y: number, z: number, yaw: number) {
    const dir = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    for (let i = 0; i < 3; i++) {
      const mesh = new THREE.Mesh(waveGeometry, waveMaterial.clone());
      mesh.position.set(x, y + 1.1, z).addScaledVector(dir, 0.5 - i * 0.5);
      mesh.rotation.y = yaw;
      this.scene.add(mesh);
      this.waves.push({ mesh, v: dir.clone().multiplyScalar(19), age: 0, life: 0.38, grow: 5, strength: 0.3 - i * 0.08 });
    }
  }

  /** A hoop of the fighter's own light, thrown out flat around them. */
  whirl(at: { x: number; y: number; z: number }, color: number) {
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(hoopGeometry, hoopMaterial.clone());
      (mesh.material as THREE.MeshBasicMaterial).color.set(PALETTE[color].glow);
      mesh.position.set(at.x, at.y + 0.95 - i * 0.55, at.z);
      this.scene.add(mesh);
      this.waves.push({ mesh, v: new THREE.Vector3(), age: 0, life: 0.42, grow: 8.5, strength: 0.75 - i * 0.3 });
    }
  }

  /** A palm on the ground: the air goes out in rings along it, and everything loose jumps. */
  heave(at: { x: number; y: number; z: number }, color: number) {
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(hoopGeometry, hoopMaterial.clone());
      (mesh.material as THREE.MeshBasicMaterial).color.set(i ? 0xe8dcc8 : PALETTE[color].glow);
      mesh.position.set(at.x, at.y + 0.1 + i * 0.34, at.z);
      this.scene.add(mesh);
      this.waves.push({ mesh, v: new THREE.Vector3(0, 1.4 * i, 0), age: -i * 0.03, life: 0.46, grow: 12.5 - i * 1.6, strength: 0.7 - i * 0.14 });
    }
    const grit = new THREE.Color(0x8c8478);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const r = 1.2 + Math.random() * 4.4;
      const n = this.nextCinder;
      this.nextCinder = (n + 1) % CINDERS;
      const s = this.cinders[n];
      s.p.set(at.x + Math.cos(a) * r, at.y + 0.1, at.z + Math.sin(a) * r);
      s.v.set(Math.cos(a) * 0.8, 5 + Math.random() * 4.5, Math.sin(a) * 0.8);
      s.axis.randomDirection();
      s.spin = 3 + Math.random() * 9;
      s.size = 0.06 + Math.random() * 0.13;
      s.life = s.max = 1 + Math.random() * 0.5;
      s.hot.copy(grit).multiplyScalar(0.5 + Math.random() * 0.6);
    }
  }

  /** Embers left hanging where somebody dashed through. */
  embers(at: { x: number; y: number; z: number }, color: number, count: number) {
    const c = new THREE.Color(PALETTE[color].glow).lerp(new THREE.Color(1, 1, 1), 0.3);
    for (let i = 0; i < count; i++) {
      const n = this.nextSpark;
      this.nextSpark = (n + 1) % SPARKS;
      const s = this.sparks[n];
      s.p.set(at.x + (Math.random() - 0.5) * 0.5, at.y + 0.2 + Math.random() * 1.6, at.z + (Math.random() - 0.5) * 0.5);
      s.v.set(0, 1.6 + Math.random(), 0);
      s.life = s.max = 0.35 + Math.random() * 0.4;
      this.tints.set([c.r, c.g, c.b], n * 3);
    }
  }

  /** Streaks running from the target back to whoever pulled. */
  pull(from: THREE.Vector3, to: THREE.Vector3) {
    for (let i = 0; i < 46; i++) {
      const n = this.nextSpark;
      this.nextSpark = (n + 1) % SPARKS;
      const s = this.sparks[n];
      s.p.lerpVectors(from, to, Math.random());
      s.p.x += (Math.random() - 0.5) * 0.7;
      s.p.y += (Math.random() - 0.5) * 0.9;
      s.p.z += (Math.random() - 0.5) * 0.7;
      s.v.subVectors(to, from).normalize().multiplyScalar(9 + Math.random() * 6);
      s.life = s.max = 0.2 + Math.random() * 0.25;
      this.tints.set([0.75, 0.85, 1], n * 3);
    }
  }

  update(dt: number) {
    const pos = this.points.geometry.attributes.position as THREE.BufferAttribute;
    this.sparks.forEach((s, i) => {
      s.life -= dt;
      const on = s.life > 0;
      if (on) {
        s.v.y -= 9 * dt;
        s.p.addScaledVector(s.v, dt);
      }
      const k = on ? s.life / s.max : 0;
      pos.setXYZ(i, s.p.x, on ? s.p.y : -999, s.p.z);
      for (let c = 0; c < 3; c++) this.sparkColors[i * 3 + c] = this.tints[i * 3 + c] * k;
    });
    pos.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;

    this.cinders.forEach((s, i) => {
      s.life -= dt;
      if (s.life > 0) {
        s.v.y -= 15 * dt;
        const from = s.p.y;
        s.p.addScaledVector(s.v, dt);
        const floor = s.v.y < 0 ? this.land.groundAt(s.p.x, s.p.z, from) + 0.04 : -Infinity;
        if (s.p.y < floor) {
          s.p.y = floor;
          s.v.set(s.v.x * 0.5, Math.abs(s.v.y) * 0.3, s.v.z * 0.5);
          s.spin *= 0.6;
        }
        rot.setFromAxisAngle(s.axis, s.spin * (s.max - s.life));
        scale.setScalar(s.size * Math.min(1, s.life * 2.5));
        // They go out as they cool.
        this.lumps.setColorAt(i, cooling.copy(s.hot).lerp(ash, 1 - (s.life / s.max) ** 1.4));
        matrix.compose(s.p, rot, scale);
      } else {
        matrix.makeScale(0, 0, 0);
      }
      this.lumps.setMatrixAt(i, matrix);
    });
    this.lumps.instanceMatrix.needsUpdate = this.lumps.instanceColor!.needsUpdate = true;

    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.age += dt;
      w.mesh.position.addScaledVector(w.v, dt);
      w.mesh.scale.setScalar(Math.max(0.01, 0.5 + w.age * w.grow));
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = w.strength * Math.max(0, 1 - w.age / w.life);
      if (w.age >= w.life) {
        w.mesh.removeFromParent();
        (w.mesh.material as THREE.Material).dispose();
        this.waves.splice(i, 1);
      }
    }
    for (const star of this.stars) {
      if (!star.s.visible) continue;
      star.age += dt;
      const k = star.age / star.life;
      star.s.visible = k < 1;
      star.s.scale.setScalar(star.size * (0.45 + 0.75 * Math.sqrt(Math.min(1, k))));
      (star.s.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - k) ** 1.5;
    }
    this.flash.intensity *= Math.exp(-16 * dt);
  }
}

/** A soft round dot, so sparks don't look like squares. */
function dot() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const fade = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  fade.addColorStop(0, '#fff');
  fade.addColorStop(0.35, 'rgba(255,255,255,0.8)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

const waveGeometry = new THREE.RingGeometry(0.93, 1, 48);
const waveMaterial = new THREE.MeshBasicMaterial({
  color: 0xe8dcc8, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});
/** Long thin rays, every other one short, round something too bright to look at. */
function sunburst() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.translate(128, 128);
  const rays = 22;
  for (let i = 0; i < rays; i++) {
    const long = i % 2 ? 60 + ((i * 37) % 23) : 96 + ((i * 53) % 30);
    const fade = g.createLinearGradient(0, 0, 0, -long);
    fade.addColorStop(0, 'rgba(255,250,232,1)');
    fade.addColorStop(0.45, 'rgba(255,206,110,0.8)');
    fade.addColorStop(1, 'rgba(255,150,40,0)');
    g.fillStyle = fade;
    g.save();
    g.rotate((i / rays) * Math.PI * 2 + Math.sin(i * 5.3) * 0.05);
    g.beginPath();
    g.moveTo(-5, 0); g.lineTo(0, -long); g.lineTo(5, 0);
    g.fill();
    g.restore();
  }
  const heart = g.createRadialGradient(0, 0, 0, 0, 0, 62);
  heart.addColorStop(0, 'rgba(255,255,255,1)');
  heart.addColorStop(0.3, 'rgba(255,238,190,0.85)');
  heart.addColorStop(1, 'rgba(255,180,70,0)');
  g.fillStyle = heart;
  g.fillRect(-128, -128, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** Draws something as if it were a pace closer, so that whoever is hit doesn't hide it. */
function nearer(m: THREE.SpriteMaterial) {
  m.color.setScalar(1.6);
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('gl_Position = projectionMatrix * mvPosition;', 'mvPosition.xyz *= 1.0 - 0.8 / max( 1.6, length( mvPosition.xyz ) ); gl_Position = projectionMatrix * mvPosition;');
  };
  m.customProgramCacheKey = () => 'nearer';
  return m;
}
const hoopGeometry = runeRing(1);
const hoopMaterial = new THREE.MeshBasicMaterial({
  map: runes(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});
const ash = new THREE.Color(0x1b191e);
const cooling = new THREE.Color();
const rot = new THREE.Quaternion();
const scale = new THREE.Vector3();
const matrix = new THREE.Matrix4();
