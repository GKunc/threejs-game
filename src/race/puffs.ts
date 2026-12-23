import * as THREE from 'three';

const COUNT = 120;

/** Tyre smoke and dust: little faceted puffs that swell and shrink away. */
export class Puffs {
  private readonly mesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true, transparent: true, opacity: 0.75 }), COUNT,
  );
  private readonly list = Array.from({ length: COUNT }, () => ({ age: 9, life: 1, size: 0, x: 0, y: 0, z: 0, vx: 0, vz: 0, spin: 0 }));
  private next = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();

  constructor(scene: THREE.Scene) {
    this.mesh.frustumCulled = false;
    for (let i = 0; i < COUNT; i++) this.mesh.setColorAt(i, new THREE.Color(1, 1, 1));
    scene.add(this.mesh);
  }

  add(x: number, z: number, vx: number, vz: number, size: number, color: THREE.Color) {
    const i = this.next;
    this.next = (i + 1) % COUNT;
    const j = () => Math.random() - 0.5;
    Object.assign(this.list[i], { age: 0, life: 0.5 + Math.random() * 0.4, size, x: x + j() * 0.4, y: 0.15, z: z + j() * 0.4, vx: vx * 0.25 + j() * 2, vz: vz * 0.25 + j() * 2, spin: Math.random() * 6 });
    this.mesh.setColorAt(i, color);
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number) {
    this.list.forEach((p, i) => {
      p.age += dt;
      const t = Math.min(1, p.age / p.life);
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.y += 1.1 * dt;
      const s = p.size * Math.sin(Math.PI * Math.sqrt(t));
      this.quat.setFromEuler(this.euler.set(p.spin + t, p.spin, 0));
      this.matrix.compose(new THREE.Vector3(p.x, p.y, p.z), this.quat, new THREE.Vector3(s, s, s));
      this.mesh.setMatrixAt(i, this.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
