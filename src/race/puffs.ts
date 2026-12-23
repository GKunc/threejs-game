import * as THREE from 'three';
import { picture } from './shapes';

/** `grow` is how many times bigger it is at the end than at the start. */
export interface Kind { size: number; grow: number; life: number; rise: number; scatter: number; follow: number; count: number }

/** Smoke hangs and swells, dust is lower and shorter, sparks fly and drop. */
export const SMOKE: Kind = { size: 0.4, grow: 2.8, life: 0.8, rise: 0.7, scatter: 1.6, follow: 0.12, count: 1 };
export const DUST: Kind = { size: 0.36, grow: 2.6, life: 0.65, rise: 0.9, scatter: 2.4, follow: 0.2, count: 1 };
export const SPARK: Kind = { size: 0.13, grow: 0.3, life: 0.35, rise: 2.6, scatter: 9, follow: 0.7, count: 3 };

/** Soft round blobs that always face you, for smoke, dust and sparks. */
export class Puffs {
  private readonly mesh: THREE.InstancedMesh;
  private readonly list: Array<{ age: number; life: number; size: number; grow: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; fall: number }>;
  private next = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly fade: THREE.InstancedBufferAttribute;
  private readonly at = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();

  /** `soft` is how far in from the edge each blob starts to fade, from 0 (crisp) to 1. */
  constructor(scene: THREE.Scene, private readonly room: number, soft: number, opacity: number) {
    const map = picture(64, 64, (g) => {
      const blend = g.createRadialGradient(32, 32, 32 * (1 - soft), 32, 32, 32);
      blend.addColorStop(0, 'rgba(255,255,255,1)');
      blend.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = blend;
      g.fillRect(0, 0, 64, 64);
    });
    const material = new THREE.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false });
    // Three.js can colour each copy differently but not fade each one, so that part is added here.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = `attribute float fade;\nvarying float shown;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nshown = fade;')}`;
      shader.fragmentShader = `varying float shown;\n${shader.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a *= shown;\n#include <opaque_fragment>')}`;
    };
    const card = new THREE.PlaneGeometry(2, 2);
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(room), 1);
    card.setAttribute('fade', this.fade);
    this.mesh = new THREE.InstancedMesh(card, material, room);
    this.list = Array.from({ length: room }, () => ({ age: 9, life: 1, size: 0, grow: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fall: 0 }));
    this.mesh.frustumCulled = false;
    for (let i = 0; i < room; i++) this.mesh.setColorAt(i, new THREE.Color(1, 1, 1));
    scene.add(this.mesh);
  }

  add(kind: Kind, x: number, z: number, vx: number, vz: number, color: THREE.Color) {
    const j = () => Math.random() - 0.5;
    for (let n = 0; n < kind.count; n++) {
      const i = this.next;
      this.next = (i + 1) % this.room;
      Object.assign(this.list[i], {
        age: 0, life: kind.life * (0.7 + Math.random() * 0.6), size: kind.size * (0.7 + Math.random() * 0.6), grow: kind.grow,
        x: x + j() * 0.4, y: 0.2 + Math.random() * 0.2, z: z + j() * 0.4,
        vx: vx * kind.follow + j() * kind.scatter, vy: kind.rise * (0.5 + Math.random()), vz: vz * kind.follow + j() * kind.scatter,
        fall: kind === SPARK ? 9 : 0,
      });
      this.mesh.setColorAt(i, color);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number, camera: THREE.Camera) {
    camera.getWorldQuaternion(this.quat);
    this.list.forEach((p, i) => {
      if (p.age > p.life && !p.size) return;
      p.age += dt;
      const t = Math.min(1, p.age / p.life);
      p.vy -= p.fall * dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      const s = p.size * (1 + (p.grow - 1) * Math.sqrt(t));
      if (t === 1) p.size = 0;
      // Fade out anything close to the camera, so your own smoke never hides the road.
      const near = Math.hypot(p.x - camera.position.x, p.z - camera.position.z);
      this.fade.setX(i, (1 - t) * Math.min(1, t * 8) * Math.min(1, Math.max(0, (near - 2.5) / 3.5)));
      this.mesh.setMatrixAt(i, this.matrix.compose(this.at.set(p.x, p.y + s * 0.85, p.z), this.quat, this.scale.setScalar(s)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fade.needsUpdate = true;
  }
}
