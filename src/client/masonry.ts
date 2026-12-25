import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from '../solo/isles';
import { onShelf, once } from './shelf';
import { Stuff, type StuffId, likely, upright } from './surface';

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

/** How many of something to draw, once it's been said where they are. With none at all there's no need to ask the card for anything. */
export function fill(mesh: THREE.InstancedMesh, count: number) {
  mesh.count = count;
  mesh.visible = count > 0;
  mesh.instanceMatrix.needsUpdate = true;
}

const side = new THREE.Vector3();
const other = new THREE.Vector3();
/** Whether something is meant to be round, however few sides it has. */
function rounded(g: THREE.BufferGeometry) {
  const p = (g as unknown as { parameters?: { radialSegments?: number; widthSegments?: number; segments?: number; detail?: number } }).parameters;
  if (!p) return false;
  if (g.type === 'IcosahedronGeometry' || g.type === 'DodecahedronGeometry') return (p.detail ?? 0) > 0;
  return /^(Cylinder|Cone|Sphere|Torus|Lathe|Capsule)Geometry$/.test(g.type) && (p.radialSegments ?? p.widthSegments ?? p.segments ?? 0) >= 5;
}

/** Collects pieces of stone, wood and leaf and turns them into one mesh, so an isle full of ruins costs one draw call. */
export class Masonry {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly rnd: () => number;

  /** With a name it's only ever built once, and another thread may have done that already. */
  constructor(seed: number, private readonly name?: string) { this.rnd = seeded(Math.abs(Math.round(seed))); }

  /** Whether it's standing already, and has no use for more stone. */
  get done() { return this.name !== undefined && onShelf(this.name); }

  /** What the pieces that follow are made of, if their colour wouldn't tell. */
  stuff?: StuffId;

  /** `rough` moves corners about, as a share of nothing in particular: 0.05 is worn, 0.3 is a boulder. */
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, at?: THREE.Matrix4, rough = 0, vary = 0.1) {
    if (this.done) return this;
    const stuff = this.stuff ?? likely(color);
    // Twenty flat faces are enough for a crystal, but not for an apple or a sack.
    if (g.type === 'IcosahedronGeometry' && (g as THREE.IcosahedronGeometry).parameters.detail === 0) {
      g = new THREE.IcosahedronGeometry((g as THREE.IcosahedronGeometry).parameters.radius, 2);
      rough *= 0.5;
    }
    let part = g.index ? g.toNonIndexed() : g.clone();
    const round = rounded(g) && rough < 0.06 && stuff !== Stuff.rock;
    for (const name of Object.keys(part.attributes)) if (name !== 'position' && !(round && name === 'normal')) part.deleteAttribute(name);
    this.lay(part, g, stuff, at);
    if (rough) part = this.wear(part, rough);
    if (at) part.applyMatrix4(at);
    if (!round) part.computeVertexNormals();
    const c = new THREE.Color(color);
    const k = 1 - vary + this.rnd() * vary * 2;
    const n = part.attributes.position.count;
    const normal = part.attributes.normal;
    const colors = new Float32Array(n * 3);
    let f = k;
    for (let i = 0; i < n; i += 3) {
      // Each side a touch different, or flat stone looks like plastic.
      const turned = !i || Math.abs(normal.getX(i) - normal.getX(i - 1)) + Math.abs(normal.getY(i) - normal.getY(i - 1)) + Math.abs(normal.getZ(i) - normal.getZ(i - 1)) > 0.05;
      const r = this.rnd();
      if (turned && !round) f = k * (0.95 + r * 0.1);
      for (let v = 0; v < 3; v++) colors.set([c.r * f, c.g * f, c.b * f], (i + v) * 3);
    }
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(part);
    return this;
  }

  /** How a picture of the stuff lies on it: in metres, with the grain along the longer side. Boxes know where their corners are, too. */
  private lay(part: THREE.BufferGeometry, g: THREE.BufferGeometry, stuff: StuffId, at?: THREE.Matrix4) {
    const p = part.attributes.position;
    const n = p.count;
    const e = at?.elements;
    const size = e ? [Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10])] : [1, 1, 1];
    const box = g.type === 'BoxGeometry' ? (g as THREE.BoxGeometry).parameters : undefined;
    part.computeBoundingBox();
    const { min, max } = part.boundingBox!;
    const long = [(max.x - min.x) * size[0], (max.y - min.y) * size[1], (max.z - min.z) * size[2]];
    const half = box && [(box.width / 2) * size[0], (box.height / 2) * size[1], (box.depth / 2) * size[2]];
    const lay = new Float32Array(n * 2);
    const edge = new Float32Array(n * 4);
    const stands = upright(stuff);
    const [ou, ov] = [this.shift(), stands ? 0 : this.shift()];
    // Courses go all the way round a tower.
    const drum = stands && g.type === 'CylinderGeometry' ? Math.max((g as THREE.CylinderGeometry).parameters.radiusTop, (g as THREE.CylinderGeometry).parameters.radiusBottom) * size[0] : 0;
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const scale = new THREE.Vector3(...size);
    for (let i = 0; i < n; i += 3) {
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(p, i + k).multiply(scale);
      side.subVectors(v[1], v[0]).cross(other.subVectors(v[2], v[0]));
      const m = [Math.abs(side.x), Math.abs(side.y), Math.abs(side.z)];
      const flat = m[0] >= m[1] && m[0] >= m[2] ? 0 : m[1] >= m[2] ? 1 : 2;
      let [a, b] = [(flat + 1) % 3, (flat + 2) % 3];
      if (stands) [a, b] = flat === 1 ? [0, 2] : [flat === 0 ? 2 : 0, 1];
      else if (long[b] > long[a]) [a, b] = [b, a];
      const middle = drum && Math.atan2(v[0].z + v[1].z + v[2].z, v[0].x + v[1].x + v[2].x);
      for (let k = 0; k < 3; k++) {
        const t = v[k].getComponent(b);
        let s = v[k].getComponent(a);
        if (drum && flat !== 1) {
          const off = Math.atan2(v[k].z, v[k].x) - middle;
          s = (middle + Math.atan2(Math.sin(off), Math.cos(off))) * drum;
        }
        lay.set([s + ou, t + ov], (i + k) * 2);
        // Centred, because that's how boxes come.
        if (half) edge.set([s, t, half[a], half[b]], (i + k) * 4);
      }
    }
    part.setAttribute('lay', new THREE.BufferAttribute(lay, 2));
    part.setAttribute('edge', new THREE.BufferAttribute(edge, 4));
    part.setAttribute('stuff', new THREE.BufferAttribute(new Float32Array(n).fill(stuff), 1));
  }
  private shifts = 0;
  /** Somewhere else on the picture for every piece, without using up any of the random numbers that decide shapes. */
  private shift() { return ((this.shifts += 0.6180339887) % 1) * 7; }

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

  get empty() { return this.parts.length === 0 && !this.done; }

  build(): THREE.BufferGeometry { return this.name === undefined ? this.join() : once(this.name, () => this.join()); }
  private join() {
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

/** The outline of a pointed arch, standing on the origin. */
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

/** The stone round a pointed arch. */
export function lancetFrame(w: number, h: number, thick: number, depth: number) {
  const s = lancetShape(w + thick * 2, h + thick * 1.2);
  s.holes.push(lancetShape(w, h, 0.02));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 7 });
  return g.translate(0, 0, -depth / 2);
}

/** A long cloth hung from its top edge, which is at the origin, with a flame sewn on it. `torn` is how much of the end has gone. */
export function banner(work: Masonry, w: number, h: number, color: THREE.ColorRepresentation, place: THREE.Matrix4, torn = 0) {
  const long = h * (1 - torn);
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  if (torn) {
    // Rags, longer on one side than on the other.
    for (let n = 0; n <= 6; n++) s.lineTo(-w / 2 + (w * n) / 6, -long * (0.72 + (n / 6) * 0.2) - (n % 2 ? h * 0.13 : 0));
  } else { s.lineTo(-w / 2, -h); s.lineTo(0, -h + w * 0.45); s.lineTo(w / 2, -h); }
  s.lineTo(w / 2, 0);
  s.closePath();
  const cloth = new THREE.Color(color).lerp(new THREE.Color(0x4a3c3a), 0.35);
  const sheet = (g: THREE.Shape, depth: number) => new THREE.ExtrudeGeometry(g, { depth, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -depth / 2);
  work.add(sheet(s, 0.05), cloth, place, 0, 0.05);
  work.add(new THREE.BoxGeometry(w + 0.35, 0.12, 0.14), 0x5a4636, place);
  if (long * 0.62 < w) return;
  const f = new THREE.Shape();
  const [r, y] = [w * 0.27, -Math.min(h * 0.42, long * 0.45)];
  f.moveTo(0, y + r * 1.7);
  f.bezierCurveTo(r * 0.2, y + r * 0.8, r, y + r * 0.4, r * 0.85, y - r * 0.35);
  f.bezierCurveTo(r * 0.7, y - r, -r * 0.7, y - r, -r * 0.85, y - r * 0.35);
  f.bezierCurveTo(-r, y + r * 0.3, -r * 0.25, y + r * 0.5, 0, y + r * 1.7);
  work.add(sheet(f, 0.08), 0xe6d3a8, place, 0, 0.04);
}

/** Wooden slats across an arch, tilted to keep the rain out. */
export function louvre(work: Masonry, w: number, h: number, color: THREE.ColorRepresentation, place: THREE.Matrix4) {
  work.add(new THREE.ShapeGeometry(lancetShape(w, h), 5), 0x1c1a26, place, 0, 0.02);
  for (let y = 0.14; y < h - w * 0.4; y += 0.3) work.add(new THREE.BoxGeometry(w * (y > h - w ? 0.72 : 0.98), 0.2, 0.05), color, place.clone().multiply(at(0, y, 0.05, 0, -0.6)), 0, 0.14);
}
