import * as THREE from 'three';
import { seeded } from '../../solo/isles';
import { Masonry, at } from '../masonry';
import { PALETTE } from '../palette';

/** A colour of the window, this bright. */
export const glint = (hue: number, k: number) => new THREE.Color(PALETTE[hue].glow).multiplyScalar(k);

/** Glass with a light somewhere behind it. `emissiveIntensity` says how much. */
export function glassMaterial(light = 1) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.1, flatShading: true, emissive: 0xffffff, emissiveIntensity: light });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= vColor.rgb * 0.85;');
  };
  m.customProgramCacheKey = () => 'vale-glass';
  return m;
}
export const shardsMaterial = glassMaterial();
export const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true });
export const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.7, flatShading: true });
export const burning = new THREE.MeshBasicMaterial({ vertexColors: true });
burning.color.setScalar(1.6);
export const LEAD = 0x1d1d2c;

/** What colour a pane is, from where its middle is. Undefined leaves a hole with only lead in it. */
type Paint = (x: number, y: number, z: number, rnd: () => number) => THREE.Color | undefined;

const [a, b, c, mid, n, e1, e2] = Array.from({ length: 7 }, () => new THREE.Vector3());

/** Stained glass over any shape: each face becomes a pane, with a line of lead of the same width all round it. */
export class Leaded {
  readonly lead: Masonry;
  readonly rnd: () => number;
  /** Panes are sorted into as many lots as you like, so that they can come off one lot at a time. */
  private readonly lots: Array<{ pos: number[]; col: number[] }> = [];

  constructor(seed: number, private readonly line = 0.016) {
    this.lead = new Masonry(seed);
    this.rnd = seeded(seed + 7);
  }

  put(shape: THREE.BufferGeometry, paint: Paint, place?: THREE.Matrix4, lot: number | ((r: number) => number) = 0, line = this.line) {
    const g = (shape.index ? shape.toNonIndexed() : shape.clone());
    if (place) g.applyMatrix4(place);
    this.lead.add(g, LEAD, undefined, 0, 0.12);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      c.fromBufferAttribute(p, i + 2);
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
      const area = n.length() / 2;
      const [la, lb, lc] = [b.distanceTo(c), c.distanceTo(a), a.distanceTo(b)];
      const round = la + lb + lc;
      const inner = (2 * area) / round;
      if (!(inner > line * 1.5)) continue;
      mid.set(0, 0, 0).addScaledVector(a, la / round).addScaledVector(b, lb / round).addScaledVector(c, lc / round);
      const color = paint(mid.x, mid.y, mid.z, this.rnd);
      if (!color) continue;
      const which = typeof lot === 'number' ? lot : lot(this.rnd());
      while (this.lots.length <= which) this.lots.push({ pos: [], col: [] });
      const to = this.lots[which];
      n.normalize();
      const k = 1 - line / inner;
      for (const v of [a, b, c]) {
        v.sub(mid).multiplyScalar(k).add(mid).addScaledVector(n, 0.012);
        to.pos.push(v.x, v.y, v.z);
        to.col.push(color.r, color.g, color.b);
      }
    }
    return this;
  }

  /** Meshes for a parent: the lead, then each lot of glass. */
  into(parent: THREE.Object3D, glass: THREE.Material): THREE.Mesh[] {
    const made: THREE.Mesh[] = [];
    if (!this.lead.empty) made.push(new THREE.Mesh(this.lead.build(), metal));
    const panes = this.lots.map(({ pos, col }) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      return new THREE.Mesh(g, glass);
    });
    for (const m of [...made, ...panes]) { m.castShadow = true; parent.add(m); }
    return panes;
  }
}

/** Mostly one colour, now and then another, and no two panes the same strength. */
export const mostly = (main: number, others: number[], often = 0.2, low = 0.28, high = 1): Paint => (_x, _y, _z, rnd) =>
  glint(rnd() < often ? others[Math.floor(rnd() * others.length)] : main, low + rnd() * (high - low));

/** A splinter growing out of something. */
export const splinter = (w: Masonry, rnd: () => number, x: number, y: number, z: number, h: number, hue: number, tilt: number, roll: number, thick = 0.16) =>
  w.add(new THREE.ConeGeometry(h * thick, h, 4).translate(0, h * 0.42, 0).scale(1, 1, 0.55), glint(hue, 0.75 + rnd() * 0.5), at(x, y, z, 0, tilt, 1, roll), h * 0.02, 0.15);

/** What a creature is feeling, as far as that can be seen. */
export interface Mood {
  awake: boolean; phase: number;
  /** Gathering herself for one of the big ones. */
  ready?: 'whirl' | 'flash';
  /** Letting the stones do it. */
  singing?: boolean;
}
export const CALM: Mood = { awake: false, phase: 0 };

const down = new THREE.Vector3(0, -1, 0);
const dir = new THREE.Vector3();
/** Lays something modelled hanging straight down along the line between two points. */
export function lay(o: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  o.position.copy(from);
  o.quaternion.setFromUnitVectors(down, dir.subVectors(to, from).normalize());
}
export const eased = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
/** Moves every number in a pose, and every vector in it, some of the way to another. */
export function follow<T extends object>(now: T, to: T, k: number) {
  for (const key of Object.keys(now) as Array<keyof T>) {
    const v = now[key];
    if (typeof v === 'number') (now[key] as number) += ((to[key] as number) - v) * k;
    else (v as THREE.Vector3).lerp(to[key] as THREE.Vector3, k);
  }
}
