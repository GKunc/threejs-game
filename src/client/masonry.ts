import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from '../solo/isles';

/** Collects pieces of stone, wood and leaf and turns them into one mesh, so an isle full of ruins costs one draw call. */
/** Bakes everything in a group that never moves into one mesh per material, so that it's drawn in one go. */
export function fuse(group: THREE.Object3D) {
  group.updateMatrixWorld(true);
  const home = group.matrixWorld.clone().invert();
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const casts = new Set<THREE.Material>();
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(home.clone().multiply(o.matrixWorld));
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    if (!by.has(o.material)) by.set(o.material, []);
    by.get(o.material)!.push(g);
    if (o.castShadow) casts.add(o.material);
  });
  group.clear();
  for (const [material, parts] of by) {
    const m = new THREE.Mesh(mergeGeometries(parts), material);
    m.castShadow = m.receiveShadow = casts.has(material);
    group.add(m);
  }
}

export class Masonry {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly rnd: () => number;

  constructor(seed: number) { this.rnd = seeded(Math.abs(Math.round(seed))); }

  /** `rough` moves corners about, as a share of nothing in particular: 0.05 is worn, 0.3 is a boulder. */
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, at?: THREE.Matrix4, rough = 0, vary = 0.1) {
    let part = g.index ? g.toNonIndexed() : g.clone();
    for (const name of Object.keys(part.attributes)) if (name !== 'position') part.deleteAttribute(name);
    if (rough) part = this.wear(part, rough);
    if (at) part.applyMatrix4(at);
    part.computeVertexNormals();
    const c = new THREE.Color(color);
    const k = 1 - vary + this.rnd() * vary * 2;
    const n = part.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 3) {
      // Each face a touch different, or flat stone looks like plastic.
      const f = k * (0.95 + this.rnd() * 0.1);
      for (let v = 0; v < 3; v++) colors.set([c.r * f, c.g * f, c.b * f], (i + v) * 3);
    }
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(part);
    return this;
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, turn = 0, rough = 0) {
    return this.add(new THREE.BoxGeometry(w, h, d), color, at(x, y, z, turn), rough);
  }

  /** A round post standing on y. */
  post(bottom: number, top: number, h: number, sides: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, rough = 0, turn = 0) {
    return this.add(new THREE.CylinderGeometry(top, bottom, h, sides), color, at(x, y + h / 2, z, turn), rough);
  }

  private wear(g: THREE.BufferGeometry, amount: number) {
    const p = g.attributes.position;
    // Corners shared between faces have to move together.
    const moved = new Map<string, [number, number, number]>();
    for (let i = 0; i < p.count; i++) {
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 100)).join();
      if (!moved.has(key)) moved.set(key, [0, 0, 0].map(() => (this.rnd() - 0.5) * 2 * amount) as [number, number, number]);
      const m = moved.get(key)!;
      p.setXYZ(i, p.getX(i) + m[0], p.getY(i) + m[1], p.getZ(i) + m[2]);
    }
    return g;
  }

  /** Takes over the pieces of another. */
  take(other: Masonry) {
    this.parts.push(...other.parts.splice(0));
    return this;
  }

  get empty() { return this.parts.length === 0; }

  build() {
    const g = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    return g;
  }
}

const euler = new THREE.Euler();
const quat = new THREE.Quaternion();
/** Where something goes: a place, a turn around the upright, and optionally a tilt and a size. */
export function at(x: number, y: number, z: number, turn = 0, tilt = 0, size: number | [number, number, number] = 1, roll = 0) {
  const s = typeof size === 'number' ? [size, size, size] : size;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), quat.setFromEuler(euler.set(tilt, turn, roll, 'YXZ')), new THREE.Vector3(s[0], s[1], s[2]),
  );
}

/** The outline of a pointed-arch window, standing on the origin. */
export function lancetShape(w: number, h: number, inset = 0, close = true) {
  const s = new THREE.Shape();
  const half = w / 2 - inset;
  const spring = h - w * 0.95;
  const foot = inset;
  s.moveTo(-half, foot);
  s.lineTo(-half, spring);
  s.quadraticCurveTo(-half, h - w * 0.32, 0, h - inset * 1.35);
  s.quadraticCurveTo(half, h - w * 0.32, half, spring);
  s.lineTo(half, foot);
  if (close) s.closePath();
  return s;
}

/** Stone around the glass. */
export function lancetFrame(w: number, h: number, thick: number, depth: number) {
  const s = lancetShape(w + thick * 2, h + thick * 1.2);
  s.holes.push(lancetShape(w, h, 0.02));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 7 });
  return g.translate(0, 0, -depth / 2);
}
