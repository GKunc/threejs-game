import * as THREE from 'three';
import { seeded } from '../../solo/isles';
import { Masonry, at } from '../masonry';
import { PALETTE } from '../palette';

/** The light of a blade colour, this bright. */
export const glint = (hue: number, k: number) => new THREE.Color(PALETTE[hue].glow).multiplyScalar(k);
/** A coal, this hot. */
export const hot = (k: number) => new THREE.Color(0xff5a14).multiplyScalar(k);

/** Rough, dark, and lit from inside wherever its colour is bright. `emissiveIntensity` says how much. */
export function emberMaterial(light = 1) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, emissive: 0xffffff, emissiveIntensity: light });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= vColor.rgb * smoothstep(0.12, 0.5, vColor.r);');
  };
  m.customProgramCacheKey = () => 'vale-ember';
  return m;
}
export const crust = emberMaterial();
export const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true });
export const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.7, flatShading: true });
export const burning = new THREE.MeshBasicMaterial({ vertexColors: true });
burning.color.setScalar(1.6);
export const IRON = 0x24232d;

/** What colour a plate is, from where its middle is. Undefined leaves a gap. */
type Paint = (x: number, y: number, z: number, rnd: () => number) => THREE.Color | undefined;

const cold = new THREE.Color();
const [a, b, c, mid, n, e1, e2] = Array.from({ length: 7 }, () => new THREE.Vector3());

/** Plates over any shape: each face becomes one, and `line` is how much of what's underneath shows between them. */
export class Plated {
  private readonly under = { pos: [] as number[], col: [] as number[] };
  readonly rnd: () => number;
  /** Plates are sorted into as many lots as you like, so that they can come off one lot at a time. */
  private readonly lots: Array<{ pos: number[]; col: number[] }> = [];

  /** `heat` is the share of what's underneath that is still alight. */
  constructor(seed: number, private readonly line = 0.016, private readonly heat = 0) {
    this.rnd = seeded(seed + 7);
  }

  put(shape: THREE.BufferGeometry, paint: Paint, place?: THREE.Matrix4, lot: number | ((r: number) => number) = 0, line = this.line) {
    const g = (shape.index ? shape.toNonIndexed() : shape.clone());
    if (place) g.applyMatrix4(place);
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
      n.normalize();
      if (line) {
        const glow = this.rnd() < this.heat ? hot(0.35 + this.rnd() * 0.75) : cold.set(IRON).multiplyScalar(0.7 + this.rnd() * 0.5);
        for (const v of [a, b, c]) { this.under.pos.push(v.x, v.y, v.z); this.under.col.push(glow.r, glow.g, glow.b); }
      }
      if (!(inner > line * 1.5)) continue;
      mid.set(0, 0, 0).addScaledVector(a, la / round).addScaledVector(b, lb / round).addScaledVector(c, lc / round);
      const color = paint(mid.x, mid.y, mid.z, this.rnd);
      if (!color) continue;
      const which = typeof lot === 'number' ? lot : lot(this.rnd());
      while (this.lots.length <= which) this.lots.push({ pos: [], col: [] });
      const to = this.lots[which];
      // Cracks run from nothing to twice the width, and no two scabs sit equally high.
      const lift = line ? 0.006 + this.rnd() * 0.03 : 0;
      for (const v of [a, b, c]) {
        if (line) v.sub(mid).multiplyScalar(1 - (line * this.rnd() * 1.7) / inner).add(mid).addScaledVector(n, lift);
        to.pos.push(v.x, v.y, v.z);
        to.col.push(color.r, color.g, color.b);
      }
    }
    return this;
  }

  /** Meshes for a parent: what's underneath, then each lot of plates. */
  into(parent: THREE.Object3D, plates: THREE.Material, under: THREE.Material = metal): THREE.Mesh[] {
    const mesh = ({ pos, col }: { pos: number[]; col: number[] }, material: THREE.Material) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      return new THREE.Mesh(g, material);
    };
    const made = this.under.pos.length ? [mesh(this.under, under)] : [];
    const lots = this.lots.map((l) => mesh(l, plates));
    for (const m of [...made, ...lots]) { m.castShadow = true; parent.add(m); }
    return lots;
  }
}

/** Mostly one colour, now and then another, and no two quite the same strength. */
export const mostly = (main: THREE.ColorRepresentation, others: THREE.ColorRepresentation[], often = 0.2, low = 0.7, high = 1.15): Paint => (_x, _y, _z, rnd) =>
  new THREE.Color(rnd() < often ? others[Math.floor(rnd() * others.length)] : main).multiplyScalar(low + rnd() * (high - low));

/** A spike of slag that has grown out of something: burned black, except where it hasn't finished. */
export const spike = (w: Masonry, rnd: () => number, x: number, y: number, z: number, h: number, tilt: number, roll: number, thick = 0.16) =>
  w.add(new THREE.ConeGeometry(h * thick, h, 5).translate(0, h * 0.42, 0).scale(1, 1, 0.7), rnd() < 0.24 ? hot(0.6 + rnd() * 0.5) : new THREE.Color(0x2a262b).multiplyScalar(0.7 + rnd() * 0.7), at(x, y, z, 0, tilt, 1, roll), h * 0.03, 0.15);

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
