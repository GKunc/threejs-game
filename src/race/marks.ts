import * as THREE from 'three';
import type { Car } from './race';

const COUNT = 1600;
/** Back wheels, measured from the middle of the car. */
const WHEEL = { back: 1.12, side: 0.8 };

/** Black lines left by sliding tyres. The oldest ones are reused once there are too many. */
export class TyreMarks {
  private readonly mesh: THREE.InstancedMesh;
  private readonly last = new Map<string, { x: number; z: number }>();
  private readonly o = new THREE.Object3D();
  private next = 0;

  constructor(scene: THREE.Scene) {
    const strip = new THREE.PlaneGeometry(1, 0.3).rotateX(-Math.PI / 2);
    const ink = new THREE.MeshBasicMaterial({ color: 0x2a2433, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.mesh = new THREE.InstancedMesh(strip, ink, COUNT);
    this.mesh.frustumCulled = false;
    this.clear();
    scene.add(this.mesh);
  }

  clear() {
    this.o.scale.set(0, 0, 0);
    this.o.updateMatrix();
    for (let i = 0; i < COUNT; i++) this.mesh.setMatrixAt(i, this.o.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.last.clear();
  }

  update(car: Car, sliding: boolean) {
    const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
    for (const side of [-WHEEL.side, WHEEL.side]) {
      const key = `${car.id}${side}`;
      if (!sliding) { this.last.delete(key); continue; }
      const now = { x: car.x - cos * WHEEL.back - sin * side, z: car.z - sin * WHEEL.back + cos * side };
      const was = this.last.get(key);
      const length = was ? Math.hypot(now.x - was.x, now.z - was.z) : 0;
      if (was && length < 0.5) continue;
      this.last.set(key, now);
      if (!was || length > 6) continue;
      this.o.position.set((now.x + was.x) / 2, 0.05, (now.z + was.z) / 2);
      this.o.rotation.y = -Math.atan2(now.z - was.z, now.x - was.x);
      this.o.scale.set(length, 1, 1);
      this.o.updateMatrix();
      this.mesh.setMatrixAt(this.next, this.o.matrix);
      this.mesh.instanceMatrix.needsUpdate = true;
      this.next = (this.next + 1) % COUNT;
    }
  }
}
