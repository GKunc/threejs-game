import * as THREE from 'three';
import { ARENA, type Land } from '../shared/land';
import { PALETTE } from './palette';

const SPARKS = 360;
const SHARDS = 260;

interface Particle { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number }
const particle = (): Particle => ({ p: new THREE.Vector3(0, -999, 0), v: new THREE.Vector3(), life: 0, max: 1 });

/** Sparks, shock waves, and the burst of stained glass when somebody is beaten. */
export class Effects {
  private readonly sparks = Array.from({ length: SPARKS }, particle);
  private readonly sparkColors = new Float32Array(SPARKS * 3);
  private readonly tints = new Float32Array(SPARKS * 3);
  private readonly points: THREE.Points;
  private nextSpark = 0;

  private readonly shards = Array.from({ length: SHARDS }, () => ({ ...particle(), axis: new THREE.Vector3(), spin: 0, size: 1 }));
  private readonly glass: THREE.InstancedMesh;
  private nextShard = 0;

  private readonly waves: Array<{ mesh: THREE.Mesh; v: THREE.Vector3; age: number; life: number; grow: number; strength: number }> = [];
  private readonly flash = new THREE.PointLight(0xffffff, 0, 9, 1.6);
  /** What broken glass falls onto. */
  land: Land = ARENA;

  constructor(private readonly scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.sparkColors, 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({
      size: 0.13, map: dot(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.points.frustumCulled = false;

    const shard = new THREE.BufferGeometry();
    shard.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.6, 0, -0.42, -0.4, 0, 0.5, -0.25, 0], 3));
    shard.computeVertexNormals();
    this.glass = new THREE.InstancedMesh(
      shard, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0.88 }), SHARDS,
    );
    this.glass.frustumCulled = false;
    for (let i = 0; i < SHARDS; i++) this.glass.setColorAt(i, new THREE.Color(1, 1, 1));
    scene.add(this.points, this.glass, this.flash);
  }

  spark(at: THREE.Vector3, color: number, count: number, speed: number) {
    const c = new THREE.Color(color).lerp(new THREE.Color(1, 1, 1), 0.45);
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

  shatter(at: { x: number; y: number; z: number }, color: number | THREE.Color, count = 64, wide = 1) {
    const main = typeof color === 'number' ? new THREE.Color(PALETTE[color].glass) : color;
    for (let i = 0; i < count; i++) {
      const n = this.nextShard;
      this.nextShard = (n + 1) % SHARDS;
      const s = this.shards[n];
      const y = Math.random();
      const a = Math.random() * Math.PI * 2;
      const r = 0.34 * wide * (1 - y * 0.5);
      s.p.set(at.x + Math.cos(a) * r, at.y + 0.1 + y * 1.7 * wide, at.z + Math.sin(a) * r);
      const out = 1.5 + Math.random() * 4;
      s.v.set(Math.cos(a) * out, 1.5 + Math.random() * 5, Math.sin(a) * out);
      s.axis.randomDirection();
      s.spin = 4 + Math.random() * 14;
      s.size = (0.1 + Math.random() * 0.24) * (0.6 + wide * 0.4);
      s.life = s.max = 1.4 + Math.random() * 1.1;
      const tint = i % 5 === 0 && typeof color === 'number' ? new THREE.Color(PALETTE[(color + 3) % PALETTE.length].glass) : main.clone();
      this.glass.setColorAt(n, tint.multiplyScalar(0.7 + Math.random() * 0.8));
    }
    this.glass.instanceColor!.needsUpdate = true;
  }

  /** A pale dome that rolls out in front of whoever pushed. */
  push(x: number, y: number, z: number, yaw: number) {
    const dir = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    for (let i = 0; i < 3; i++) {
      const mesh = new THREE.Mesh(waveGeometry, waveMaterial.clone());
      mesh.position.set(x, y + 1.1, z).addScaledVector(dir, 0.5 - i * 0.5);
      mesh.rotation.y = yaw;
      this.scene.add(mesh);
      this.waves.push({ mesh, v: dir.clone().multiplyScalar(19), age: 0, life: 0.38, grow: 7, strength: 0.13 });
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

    this.shards.forEach((s, i) => {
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
        matrix.compose(s.p, rot, scale);
      } else {
        matrix.makeScale(0, 0, 0);
      }
      this.glass.setMatrixAt(i, matrix);
    });
    this.glass.instanceMatrix.needsUpdate = true;

    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.age += dt;
      w.mesh.position.addScaledVector(w.v, dt);
      w.mesh.scale.setScalar(0.5 + w.age * w.grow);
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = w.strength * Math.max(0, 1 - w.age / w.life);
      if (w.age >= w.life) {
        w.mesh.removeFromParent();
        (w.mesh.material as THREE.Material).dispose();
        this.waves.splice(i, 1);
      }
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

const waveGeometry = new THREE.SphereGeometry(1, 20, 12, Math.PI * 1.18, Math.PI * 0.64, Math.PI * 0.2, Math.PI * 0.6);
const waveMaterial = new THREE.MeshBasicMaterial({
  color: 0xcfdcff, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});
const hoopGeometry = new THREE.RingGeometry(0.86, 1, 56).rotateX(-Math.PI / 2);
const hoopMaterial = new THREE.MeshBasicMaterial({
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});
const rot = new THREE.Quaternion();
const scale = new THREE.Vector3();
const matrix = new THREE.Matrix4();
