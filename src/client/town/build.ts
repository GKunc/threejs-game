import * as THREE from 'three';
import { ARENA_RADIUS as R, PILLARS, PILLAR_COUNT, PLINTHS } from '../../shared/config';
import { seeded } from '../../solo/isles';
import { Masonry, at, banner } from '../masonry';
import { once } from '../shelf';
import { rod } from '../ships';
import { Stuff, type StuffId } from '../surface';

/*
 * The old town, where matches are fought. The floor, its ten columns and four drums stand exactly where the rules say they do.
 * Everything else is there to be looked at, and keeps its distance: the floor is the top of a bastion that stands in the harbour,
 * half of an amphitheatre curves round one side of it, the town climbs a hill on another, and the rest is sea.
 */

/** How high the harbour stands. Whoever goes over the edge goes into it. */
export const SEA = -10.5;
const BED = -14;
const QUAY = -6.5;
/** The amphitheatre: how far away it is, and where it starts and stops, in degrees. */
const BOWL = { r: 44, from: 166, to: 328, bays: 28 };

const TRAVERTINE = 0xcdb894;
const WORN = 0xb39c7c;
const DARK = 0x8a7860;
const BASTION = 0xa8947a;
const CLAY = [0xa9694c, 0x99593f, 0xb47a58, 0x8d5540, 0xad8060];
const WALLS = [0xd9bd8e, 0xcea57c, 0xe2d2ae, 0xc4957a, 0xe8dfc8, 0xd3b48e, 0xbd8a6c, 0xdfc8a0, 0xd8b377, 0xe4d6b8];
const SHUTTERS = [0x47695a, 0x3f5f78, 0x6b4a34, 0x55704a, 0x7a3b30];
const HOLE = 0x1c1a26;
const LEAF = [0x33452c, 0x3f5230, 0x2c3d28];
/** What has got into the walls goes red before anything else does. */
const CREEPER = [0xb03a22, 0xd9862a, 0x8a2c1c, 0xc9592a];
/** Somebody's home. */
const LIT = 0xffb45c;
/** The glass in the lanterns between the arches. */
const TEAL = 0x57e6d6;

const rad = THREE.MathUtils.degToRad;
const { smoothstep, lerp } = THREE.MathUtils;
/** So many degrees round from due east, clockwise as seen from above, and so far out. */
const spot = (deg: number, r: number): [x: number, z: number] => [Math.cos(rad(deg)) * r, Math.sin(rad(deg)) * r];
/** Which way something there has to be turned to look at the middle. */
const inward = (deg: number) => Math.atan2(-Math.cos(rad(deg)), -Math.sin(rad(deg)));
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const bump = (x: number, z: number) => Math.sin(x * 0.031 + Math.sin(z * 0.022) * 2) * 0.5 + Math.sin(z * 0.043 + Math.sin(x * 0.027) * 1.7) * 0.35 + Math.sin(x * 0.11 + z * 0.09) * 0.15;

/** Where the land begins. */
const shoreAt = (deg: number) => lerp(BOWL.r, 36, smoothstep(apart(deg, 200), 134, 150));
/** How high the ground is out there. Nobody ever stands on it. */
export function heightAt(x: number, z: number) {
  const r = Math.hypot(x, z);
  const deg = (Math.atan2(z, x) * 180) / Math.PI;
  const land = smoothstep(apart(deg, 113), 44, 58);
  const town = 1 - smoothstep(apart(deg, 22), 40, 85);
  const out = Math.max(0, r - 46);
  const hill = QUAY + lerp(26, 46, town) * (1 - Math.exp(-out / lerp(210, 150, town))) + bump(x, z) * 4 * smoothstep(r, 60, 130);
  const far = smoothstep(r, 270, 780) * (75 + bump(x * 0.6 + 90, z * 0.6) * 62 + bump(x * 2.1, z * 2.1) * 14);
  // A headland or two on the other side of the water.
  const across = smoothstep(r, 420, 760) * (bump(x * 0.7, z * 0.7 + 300) * 44 + 6);
  return lerp(BED - 3 + Math.max(0, across), hill + far, land);
}

/** Part of a ring standing upright, like the stones over an arch. Angles go round from the right, over the top. */
function arc(r0: number, r1: number, a0: number, a1: number, depth: number, n = 12) {
  const s = new THREE.Shape();
  for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r1, Math.sin(a) * r1); }
  for (let i = n; i >= 0; i--) { const a = lerp(a0, a1, i / n); s.lineTo(Math.cos(a) * r0, Math.sin(a) * r0); }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -depth / 2);
}
/** A wall with a round-headed opening in it, standing on the origin, its face at z = 0. */
function opening(w: number, h: number, wide: number, spring: number, depth: number, n = 12) {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(-wide / 2, 0), new THREE.Vector2(-wide / 2, spring)]);
  for (let i = 1; i < n; i++) { const a = Math.PI * (1 - i / n); s.lineTo((Math.cos(a) * wide) / 2, spring + (Math.sin(a) * wide) / 2); }
  for (const [x, y] of [[wide / 2, spring], [wide / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]]) s.lineTo(x, y);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -depth);
}
/** A stretch of column with hollows all down it. */
function fluted(bottom: number, top: number, h: number, flutes: number, cut = 0.08, capped = false) {
  const g = new THREE.CylinderGeometry(top, bottom, h, flutes * 2, 1, !capped);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const n = Math.round((Math.atan2(p.getZ(i), p.getX(i)) / (Math.PI * 2)) * flutes * 2 + flutes * 4);
    if (n % 2) p.setXYZ(i, p.getX(i) * (1 - cut), p.getY(i), p.getZ(i) * (1 - cut));
  }
  // Its edges are sharp, so it mustn't be taken for something round.
  return new THREE.BufferGeometry().copy(g);
}
/** One face of a roof that comes to a point: `w` along the eaves, `long` up the slope. */
const face = (w: number, long: number) => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -w / 2, 0, long, w / 2, 0, long], 3));

export interface Fall { x: number; y: number; z: number; turn: number; wide: number }
export interface Rooted { x: number; y: number; z: number; turn: number; size: number }
export interface Streets {
  /** What you fight on and among, then the amphitheatre, then the town a slice at a time. */
  near: THREE.BufferGeometry; bowl: THREE.BufferGeometry[]; blocks: THREE.BufferGeometry[];
  land: THREE.BufferGeometry; boats: Array<{ g: THREE.BufferGeometry; x: number; z: number; turn: number }>;
  falls: Fall[];
  /** Windows with somebody behind them and lanterns with something in them: whatever shines by itself. */
  lights: THREE.BufferGeometry;
  lanterns: Array<{ x: number; y: number; z: number }>;
  trees: Rooted[];
}
export const streetsOf = () => once('town', () => new Builders().streets);

/** Everybody who ever built anything there. */
class Builders {
  readonly streets: Streets;
  private readonly near = new Masonry(61);
  private readonly bowl = [62, 63, 64, 65].map((n) => new Masonry(n));
  private readonly blocks = Array.from({ length: 8 }, (_, n) => new Masonry(70 + n));
  private readonly falls: Fall[] = [];
  private readonly lights = new Masonry(80);
  private readonly lanterns: Streets['lanterns'] = [];
  private readonly trees: Rooted[] = [];
  /** Who's at home. Asked separately, so that it changes nothing else. */
  private readonly home = seeded(1717);
  private readonly rnd = seeded(808);

  constructor() {
    this.bastion();
    this.arcade();
    this.drums();
    this.amphitheatre();
    this.aqueduct();
    this.landmarks();
    this.houses();
    this.mole();
    this.greenery();
    this.streets = {
      near: this.near.build(), bowl: this.bowl.map((b) => b.build()), blocks: this.blocks.filter((b) => !b.empty).map((b) => b.build()),
      land: land(), boats: this.fleet(), falls: this.falls, lights: this.lights.build(), lanterns: this.lanterns, trees: this.trees,
    };
  }

  private made(work: Masonry, stuff: StuffId | undefined, build: () => void) {
    const before = work.stuff;
    work.stuff = stuff;
    build();
    work.stuff = before;
  }
  private pick<T>(of: readonly T[]) { return of[Math.floor(this.rnd() * of.length)]; }
  private blockAt(x: number, z: number) { return this.blocks[Math.floor(((Math.atan2(z, x) / (Math.PI * 2) + 1) % 1) * this.blocks.length)]; }

  /** What the floor stands on. No wider than the floor, because people fall past it. */
  private bastion() {
    const w = this.near;
    this.made(w, Stuff.stone, () => {
      w.add(new THREE.CylinderGeometry(R + 0.2, R + 0.2, 0.34, 80, 1, true), TRAVERTINE, at(0, -0.17, 0));
      w.add(new THREE.CylinderGeometry(R + 0.2, R + 0.02, 0.3, 80, 1, true), WORN, at(0, -0.49, 0));
      w.add(new THREE.CylinderGeometry(R + 0.1, R + 0.1, 0.4, 80, 1, true), WORN, at(0, -2.9, 0));
    });
    this.made(w, Stuff.ashlar, () => {
      w.add(new THREE.CylinderGeometry(R, R, 13.6, 80, 1, true), BASTION, at(0, -7.4, 0));
      for (let i = 0; i < 20; i++) {
        const deg = (i + 0.5) * 18;
        const [x, z] = spot(deg, R);
        w.box(1.2, 11, 0.5, x, -8.5, z, WORN, inward(deg), 0.02);
      }
    });
    for (let i = 0; i < 20; i += 2) {
      const [x, z] = spot(i * 18, R + 0.03);
      w.add(new THREE.CircleGeometry(0.9, 14, 0, Math.PI), HOLE, at(x, -6, z, inward(i * 18) + Math.PI));
      w.add(new THREE.PlaneGeometry(1.8, 2.4), HOLE, at(x, -7.2, z, inward(i * 18) + Math.PI));
      this.made(w, Stuff.stone, () => { w.add(arc(0.9, 1.2, 0, Math.PI, 0.16, 10), TRAVERTINE, at(x, -6, z, inward(i * 18) + Math.PI)); });
    }
  }

  /** Ten columns with arches from one to the next. Some of it has come down. */
  private arcade() {
    const w = this.near;
    const spring = 6.2;
    this.made(w, Stuff.stone, () => {
      for (const p of PILLARS) {
        const turn = -Math.atan2(p.z, p.x);
        const put = (g: THREE.BufferGeometry, y: number, color = TRAVERTINE, rough = 0) => w.add(g, color, at(p.x, y, p.z, turn), rough);
        put(new THREE.BoxGeometry(1.34, 0.26, 1.34), 0.13, WORN, 0.015);
        put(new THREE.CylinderGeometry(0.62, 0.68, 0.2, 24), 0.36);
        put(new THREE.CylinderGeometry(0.55, 0.6, 0.14, 24), 0.53);
        put(fluted(0.53, 0.45, 4.75, 20), 2.97);
        put(new THREE.CylinderGeometry(0.5, 0.48, 0.1, 24), 5.38);
        put(new THREE.CylinderGeometry(0.6, 0.44, 0.6, 16), 5.72, WORN);
        for (let i = 0; i < 16; i++) {
          // Leaves, in two rows, curling outwards at the top.
          const [a, high] = [(i / 8) * Math.PI + (i > 7 ? Math.PI / 8 : 0), i > 7];
          w.add(new THREE.ConeGeometry(0.17, high ? 0.42 : 0.34, 4), TRAVERTINE, at(p.x + Math.cos(a) * (high ? 0.56 : 0.5), high ? 5.83 : 5.58, p.z + Math.sin(a) * (high ? 0.56 : 0.5), -a + Math.PI / 2, 0.5, [1, 1, 0.45]));
        }
        put(new THREE.BoxGeometry(1.3, 0.2, 1.3), 6.1, TRAVERTINE, 0.012);
      }
    });
    for (let i = 0; i < PILLAR_COUNT; i++) {
      const [a, b] = [PILLARS[i], PILLARS[(i + 1) % PILLAR_COUNT]];
      const span = Math.hypot(b.x - a.x, b.z - a.z);
      const turn = -Math.atan2(b.z - a.z, b.x - a.x);
      const m = at((a.x + b.x) / 2, spring, (a.z + b.z) / 2, turn);
      const put = (g: THREE.BufferGeometry, color: number, k = at(0, 0, 0), rough = 0) => w.add(g, color, m.clone().multiply(k), rough);
      const r = span / 2 - 0.58;
      const kind = 'whole bare broken whole whole bare broken broken whole whole'.split(' ')[i];
      if (kind === 'broken') {
        this.made(w, Stuff.stone, () => {
          put(arc(r, r + 0.62, Math.PI - 0.5, Math.PI, 0.86, 3), TRAVERTINE, undefined, 0.05);
          put(arc(r, r + 0.62, 0, 0.32 + this.rnd() * 0.5, 0.86, 3), TRAVERTINE, undefined, 0.05);
        });
        continue;
      }
      this.made(w, Stuff.stone, () => {
        for (let k = 0; k < 13; k++) {
          // Every stone of the arch for itself, and one in the middle that holds the rest.
          const key = k === 6;
          put(arc(r, r + (key ? 0.7 : 0.52), (k / 13) * Math.PI + 0.006, ((k + 1) / 13) * Math.PI - 0.006, key ? 1.12 : 1, 1), k % 2 ? TRAVERTINE : 0xc6ae89);
        }
      });
      this.lantern(m.clone().multiply(at(0, r - 0.06, 0)));
      if (kind === 'bare') continue;
      const top = r + 0.95;
      this.made(w, Stuff.ashlar, () => { put(opening(span + 0.04, top, r * 2 + 0.5, 0.01, 0.8, 16).translate(0, 0, 0.4), TRAVERTINE); });
      this.made(w, Stuff.stone, () => {
        put(new THREE.BoxGeometry(span + 0.2, 0.2, 1.06), WORN, at(0, top + 0.1, 0));
        put(new THREE.BoxGeometry(span + 0.42, 0.26, 1.42), TRAVERTINE, at(0, top + 0.33, 0), 0.02);
        // What's left of the wall that stood on it.
        for (let x = -span / 2 + 0.6; x < span / 2 - 0.5; x += 0.95) if (this.rnd() < 0.42) put(new THREE.BoxGeometry(0.9, 0.3 + this.rnd() * 0.5, 0.7), WORN, at(x, top + 0.62, 0, (this.rnd() - 0.5) * 0.1), 0.05);
      });
    }
  }

  /** On a chain from the middle of an arch: an iron cage with a point at both ends, and green fire in it. */
  private lantern(m: THREE.Matrix4) {
    const w = this.near;
    const iron = 0x2c2a3a;
    const put = (g: THREE.BufferGeometry, k: THREE.Matrix4, to = w, color = iron) => to.add(g, color, m.clone().multiply(k), 0, 0.04);
    const down = 1.7;
    this.made(w, Stuff.metal, () => {
      put(new THREE.CylinderGeometry(0.018, 0.018, down, 5), at(0, -down / 2, 0));
      put(new THREE.TorusGeometry(0.07, 0.016, 5, 10), at(0, -down, 0));
      put(new THREE.ConeGeometry(0.27, 0.24, 6), at(0, -down - 0.2, 0));
      put(new THREE.CylinderGeometry(0.29, 0.25, 0.05, 6), at(0, -down - 0.34, 0));
      put(new THREE.CylinderGeometry(0.2, 0.24, 0.06, 6), at(0, -down - 0.92, 0));
      put(new THREE.ConeGeometry(0.14, 0.2, 6), at(0, -down - 1.03, 0, 0, Math.PI));
      for (let i = 0; i < 6; i++) put(new THREE.CylinderGeometry(0.016, 0.016, 0.56, 4), at(Math.sin((i / 6) * 6.283) * 0.22, -down - 0.62, Math.cos((i / 6) * 6.283) * 0.22));
    });
    put(new THREE.CylinderGeometry(0.19, 0.17, 0.52, 6), at(0, -down - 0.62, 0), this.lights, TEAL);
    const p = new THREE.Vector3(0, -down - 0.62, 0).applyMatrix4(m);
    this.lanterns.push({ x: p.x, y: p.y, z: p.z });
  }

  /** Four pieces of a far bigger column. People stand on them. */
  private drums() {
    const w = this.near;
    this.made(w, Stuff.stone, () => {
      for (const p of PLINTHS) {
        w.post(p.r + 0.1, p.r + 0.06, 0.2, 32, p.x, 0, p.z, WORN);
        w.add(fluted(p.r, p.r - 0.03, p.top - 0.36, 22, 0.07), TRAVERTINE, at(p.x, 0.2 + (p.top - 0.36) / 2, p.z));
        w.post(p.r + 0.02, p.r + 0.02, 0.16, 32, p.x, p.top - 0.16, p.z, TRAVERTINE);
      }
    });
  }

  /** Half of an amphitheatre, seen from the inside of the curve. It has been a quarry for the rest of the town ever since. */
  private amphitheatre() {
    const { r, from, to, bays } = BOWL;
    const step = (to - from) / bays;
    const w = 2 * r * Math.tan(rad(step / 2)) + 0.06;
    const tiers = [[-6.2, 8], [1.8, 7.6], [9.4, 6.8]] as const;
    /** How many of its storeys are still there. */
    const left = [1, 2, 2, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 3, 3, 3, 4, 3, 2, 3, 2, 2, 1, 2, 1];
    for (let i = 0; i < bays; i++) {
      const deg = from + (i + 0.5) * step;
      const [x, z] = spot(deg, r);
      const work = this.bowl[Math.floor((i / bays) * this.bowl.length)];
      const turn = inward(deg);
      const put = (stuff: StuffId | undefined, g: THREE.BufferGeometry, color: number, m: THREE.Matrix4, rough = 0, vary = 0.07) =>
        this.made(work, stuff, () => { work.add(g, color, at(x, 0, z, turn).multiply(m), rough, vary); });
      // The foot of it stands in the water.
      put(Stuff.ashlar, new THREE.BoxGeometry(w + 0.1, 8.4, 3), DARK, at(0, BED + 4, -1.1));
      put(Stuff.stone, new THREE.BoxGeometry(w + 0.1, 0.5, 3.5), WORN, at(0, -6.35, -1.1));
      for (const [n, [y, h]] of tiers.entries()) {
        if (n >= left[i]) break;
        const wide = n === 2 ? 2.2 : 2.7;
        const spring = h - 1.5 - wide / 2 - 0.5;
        put(Stuff.ashlar, opening(w, h, wide, spring, 2.3, 10), n ? TRAVERTINE : 0xc7af8a, at(0, y, 0));
        put(Stuff.stone, arc(wide / 2, wide / 2 + 0.42, 0, Math.PI, 0.3, 10), TRAVERTINE, at(0, y + spring, 0.02));
        for (const s of [-1, 1]) put(Stuff.stone, new THREE.BoxGeometry(0.55, 0.24, 0.34), WORN, at((wide / 2 + 0.2) * s, y + spring - 0.1, 0.04));
        // Half a column between one arch and the next.
        put(Stuff.stone, new THREE.BoxGeometry(1, 0.5, 0.7), WORN, at(w / 2, y + 0.25, 0.12));
        put(Stuff.stone, new THREE.CylinderGeometry(0.34, 0.4, h - 1.9, 12, 1, true), TRAVERTINE, at(w / 2, y + 0.5 + (h - 1.9) / 2, 0.12));
        put(Stuff.stone, new THREE.CylinderGeometry(0.52, 0.36, 0.4, 12), TRAVERTINE, at(w / 2, y + h - 1.2, 0.12));
        put(Stuff.stone, new THREE.BoxGeometry(w + 0.12, 0.62, 0.62), TRAVERTINE, at(0, y + h - 0.7, 0.1));
        put(Stuff.stone, new THREE.BoxGeometry(w + 0.2, 0.36, 1.2), WORN, at(0, y + h - 0.2, 0.25), 0.02);
        // The passage behind. Higher up you can see right through.
        if (n < 2) put(Stuff.ashlar, new THREE.BoxGeometry(w + 0.6, h, 0.6), 0x6a5a48, at(0, y + h / 2, -5.4));
        if (n < 2) put(Stuff.ashlar, new THREE.BoxGeometry(w + 0.6, 0.6, 4), 0x7a6a56, at(0, y + h - 0.5, -3.6));
      }
      const top = left[i] > 3 ? 16.2 : tiers[left[i] - 1][0] + tiers[left[i] - 1][1];
      if (left[i] > 3) {
        const h = 4.6;
        put(Stuff.ashlar, new THREE.BoxGeometry(w, h, 1.7), TRAVERTINE, at(0, top + h / 2, -0.9));
        if (i % 2) put(undefined, new THREE.BoxGeometry(1, 1.3, 0.1), HOLE, at(0, top + 2.3, -0.02));
        if (i % 2) put(Stuff.stone, new THREE.BoxGeometry(1.5, 0.24, 0.4), WORN, at(0, top + 1.55, 0));
        put(Stuff.stone, new THREE.BoxGeometry(0.7, h, 0.3), TRAVERTINE, at(w / 2, top + h / 2, 0.02));
        put(Stuff.stone, new THREE.BoxGeometry(w + 0.2, 0.5, 2.6), WORN, at(0, top + h, -0.6), 0.02);
        for (const s of [-1, 1]) put(Stuff.stone, new THREE.BoxGeometry(0.4, 0.5, 0.7), WORN, at(s * 1.2, top + 3.4, 0.2));
      } else for (let k = 0; k < 9; k++) {
        // Where it broke off.
        const h = 0.4 + this.rnd() * (left[i] < 3 ? 2.6 : 1.4);
        put(Stuff.ashlar, new THREE.BoxGeometry(0.6 + this.rnd() * 1.1, h, 1 + this.rnd()), k % 3 ? TRAVERTINE : WORN, at((this.rnd() - 0.5) * w * 0.9, top + h / 2 - 0.1, -0.4 - this.rnd() * 1.4, this.rnd() * 0.3), 0.07);
      }
      if (i % 5 === 2 && left[i] > 1) banner(work, 1.7, 6.4, i % 2 ? 0xc23a2c : 0xd89a2c, at(x, 0, z, turn).multiply(at(w / 2, 7.4, 0.95)));
    }
    for (const [i, wide] of [[6, 2.4], [13, 2.4], [19, 2.2]]) {
      const deg = from + (i + 0.5) * step;
      const [x, z] = spot(deg, r - 0.5);
      this.falls.push({ x, y: 2.05, z, turn: inward(deg), wide });
      const work = this.bowl[Math.floor((i / bays) * this.bowl.length)];
      this.made(work, Stuff.stone, () => { work.add(new THREE.BoxGeometry(wide + 0.5, 0.3, 1.6), WORN, at(x, 1.86, z, inward(deg)), 0.03); });
    }
  }

  /** It brings water down from the hills, and lost its last few arches a long time ago. The water never heard. */
  private aqueduct() {
    const [ax, az] = spot(338, 39.5);
    const [bx, bz] = spot(351, 122);
    const long = Math.hypot(bx - ax, bz - az);
    const turn = -Math.atan2(bz - az, bx - ax);
    const wide = 7.2;
    const n = Math.floor(long / wide);
    const top = 9.4;
    for (let i = 0; i < n; i++) {
      const k = ((i + 0.5) * wide) / long;
      const [x, z] = [lerp(ax, bx, k), lerp(az, bz, k)];
      const work = this.blockAt(x, z);
      const foot = Math.min(heightAt(x, z), i === 0 ? BED : 99) - 1;
      this.made(work, Stuff.ashlar, () => {
        const [low, high] = [2.2 - foot, top - 2.2];
        if (low > 3) work.add(opening(wide + 0.02, low, 4.6, Math.max(0.4, low - 3.3), 2.6, 12).translate(0, 0, 1.3), DARK + 0x0a0a0a, at(x, foot, z, turn));
        work.add(opening(wide + 0.02, high, 4.4, 3.6, 2, 12).translate(0, 0, 1), WORN, at(x, 2.2, z, turn));
      });
      this.made(work, Stuff.stone, () => {
        work.add(new THREE.BoxGeometry(wide + 0.04, 0.4, 3), WORN, at(x, 2.2, z, turn));
        for (const s of [-1, 1]) work.add(new THREE.BoxGeometry(wide + 0.04, 0.9, 0.5), TRAVERTINE, at(x, top + 0.4, z, turn).multiply(at(0, 0, 0.95 * s)));
      });
    }
    this.falls.push({ x: ax, y: top + 0.25, z: az, turn: turn - Math.PI / 2, wide: 1.5 });
  }

  /** What isn't a house, so that no house gets built there. */
  private readonly taken: Array<[x: number, z: number, r: number]> = [];

  private landmarks() {
    this.campanile(3, 60);
    this.church(27, 92);
    const [tx, tz] = spot(46, 58);
    this.tower(tx, tz, 5.4, 21, 0xc79e7a, inward(46) + 0.2);
    const [ux, uz] = spot(238, 92);
    this.tower(ux, uz, 6, 34, 0xd2a070, 0.4);
    const [vx, vz] = spot(296, 78);
    this.tower(vx, vz, 5, 29, 0xbd8f70, 0.9);
  }

  /** Four piers and a roof over a bell, on top of whatever is there. */
  private belfry(w: Masonry, side: number, m: THREE.Matrix4, color: number) {
    for (let i = 0; i < 4; i++) {
      const k = m.clone().multiply(at(0, 0, 0, (i * Math.PI) / 2));
      this.made(w, Stuff.stone, () => {
        w.add(opening(side, 5, side * 0.46, 2.6, 0.7, 10).translate(0, 0, side / 2), color, k.clone().multiply(at(0, 0, 0)));
        w.add(new THREE.BoxGeometry(side + 0.5, 0.35, 0.5), TRAVERTINE, k.clone().multiply(at(0, 5.1, side / 2)));
      });
      const long = (side / 2 + 0.6) / Math.cos(0.62);
      this.made(w, Stuff.tiles, () => { w.add(face(side + 1.2, long), CLAY[1], k.clone().multiply(at(0, 5.2 + Math.sin(0.62) * long, 0, 0, 0.62)), 0, 0.05); });
    }
    w.add(new THREE.SphereGeometry(side * 0.13, 12, 8), 0xc98f4e, m.clone().multiply(at(0, 3.4, 0, 0, 0, [1, 1.3, 1])));
  }

  private campanile(deg: number, r: number) {
    const [x, z] = spot(deg, r);
    const y = heightAt(x, z) - 1;
    this.taken.push([x, z, 6.5]);
    const w = this.blockAt(x, z);
    const m = at(x, y, z, inward(deg) + 0.12);
    const [side, h] = [6.4, 27];
    const put = (g: THREE.BufferGeometry, color: number, k: THREE.Matrix4, rough = 0) => w.add(g, color, m.clone().multiply(k), rough, 0.05);
    this.made(w, Stuff.ashlar, () => { put(new THREE.BoxGeometry(side + 0.7, 6, side + 0.7), BASTION, at(0, 3, 0)); put(new THREE.BoxGeometry(side, h - 6, side), 0xb98566, at(0, 6 + (h - 6) / 2, 0)); });
    this.made(w, Stuff.stone, () => {
      for (const k of [0, 1, 2, 3]) {
        const q = at(0, 0, 0, (k * Math.PI) / 2);
        for (const s of [-1, 1]) put(new THREE.BoxGeometry(0.8, h - 6, 0.24), 0xc99c7c, q.clone().multiply(at(s * (side / 2 - 0.4), 6 + (h - 6) / 2, side / 2 + 0.06)));
        for (const yy of [10, 15, 20]) put(new THREE.BoxGeometry(0.5, 1.7, 0.1), HOLE, q.clone().multiply(at(0, yy, side / 2 + 0.02)));
      }
      for (const yy of [6, 12.5, 18, 23, h]) put(new THREE.BoxGeometry(side + 0.6, 0.4, side + 0.6), TRAVERTINE, at(0, yy, 0));
    });
    this.belfry(w, side - 0.6, m.clone().multiply(at(0, h + 0.2, 0)), 0xd0a888);
  }

  private tower(x: number, z: number, side: number, h: number, color: number, turn: number) {
    const w = this.blockAt(x, z);
    const m = at(x, heightAt(x, z) - 1, z, turn);
    this.taken.push([x, z, side]);
    this.made(w, Stuff.plaster, () => { w.add(new THREE.BoxGeometry(side, h, side), color, m.clone().multiply(at(0, h / 2, 0)), 0, 0.04); });
    this.made(w, Stuff.ashlar, () => { w.add(new THREE.BoxGeometry(side + 0.4, 4.4, side + 0.4), WORN, m.clone().multiply(at(0, 2.2, 0))); });
    for (let k = 0; k < 4; k++) for (let y = 7; y < h - 2; y += 4.2) {
      const q = m.clone().multiply(at(0, y, 0, (k * Math.PI) / 2));
      w.add(new THREE.BoxGeometry(0.8, 1.5, 0.1), HOLE, q.clone().multiply(at(0, 0, side / 2 + 0.01)));
      this.made(w, Stuff.stone, () => { w.add(new THREE.BoxGeometry(1.2, 0.18, 0.24), TRAVERTINE, q.clone().multiply(at(0, -0.85, side / 2 + 0.06))); });
    }
    this.belfry(w, side, m.clone().multiply(at(0, h, 0)), color);
  }

  private church(deg: number, r: number) {
    const [x, z] = spot(deg, r);
    const y = heightAt(x, z) - 1.5;
    this.taken.push([x, z, 15]);
    const w = this.blockAt(x, z);
    const m = at(x, y, z, inward(deg));
    const put = (stuff: StuffId | undefined, g: THREE.BufferGeometry, color: number, k: THREE.Matrix4) => this.made(w, stuff, () => { w.add(g, color, m.clone().multiply(k), 0, 0.04); });
    put(Stuff.plaster, new THREE.BoxGeometry(13, 13, 22), 0xe8d3a6, at(0, 6.5, 0));
    this.gable(w, m.clone().multiply(at(0, 13, 0, Math.PI / 2)), 22, 13, 0.5, 0xe8d3a6, CLAY[0]);
    for (const s of [-1.5, -0.5, 0.5, 1.5]) put(Stuff.stone, new THREE.CylinderGeometry(0.5, 0.58, 9.4, 14), TRAVERTINE, at(s * 3.3, 5.4, 13));
    put(Stuff.stone, new THREE.BoxGeometry(12.4, 1.1, 3.2), TRAVERTINE, at(0, 10.6, 12.4));
    const s = new THREE.Shape([new THREE.Vector2(-6.4, 0), new THREE.Vector2(6.4, 0), new THREE.Vector2(0, 3.1)]);
    put(Stuff.stone, new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false }), TRAVERTINE, at(0, 11.15, 10.9));
    put(undefined, new THREE.BoxGeometry(2.6, 5.6, 0.1), HOLE, at(0, 3.6, 11.04));
    put(Stuff.stone, new THREE.CylinderGeometry(6.6, 6.6, 6, 32), 0xe2cda4, at(0, 18.4, -3));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      put(undefined, new THREE.BoxGeometry(1, 2.6, 0.1), HOLE, at(0, 18.6, -3, a).multiply(at(0, 0, 6.6)));
      put(Stuff.stone, new THREE.BoxGeometry(0.5, 5.4, 0.4), TRAVERTINE, at(0, 18.4, -3, a + Math.PI / 12).multiply(at(0, 0, 6.7)));
    }
    put(Stuff.stone, new THREE.CylinderGeometry(7.3, 7, 0.6, 32), TRAVERTINE, at(0, 21.6, -3));
    put(Stuff.slate, new THREE.SphereGeometry(6.7, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0x6d9080, at(0, 21.8, -3, 0, 0, [1, 1.12, 1]));
    for (let i = 0; i < 12; i++) put(Stuff.slate, arc(6.7, 6.95, 0, Math.PI / 2, 0.26, 8), 0x86a593, at(0, 21.8, -3, (i / 12) * Math.PI * 2, 0, [1, 1.12, 1]));
    put(Stuff.stone, new THREE.CylinderGeometry(1.1, 1.3, 3, 12), TRAVERTINE, at(0, 30.6, -3));
    put(Stuff.slate, new THREE.ConeGeometry(1.5, 2, 12), 0x6d9080, at(0, 33.1, -3));
  }

  /** A roof with two sides, its ridge along x, and the triangles of wall that hold it up. */
  private gable(w: Masonry, m: THREE.Matrix4, long: number, deep: number, pitch: number, wall: number, color: number) {
    const over = 0.5;
    const rise = (deep / 2) * Math.tan(pitch);
    const slope = (deep / 2 + over) / Math.cos(pitch);
    const mid = (deep / 2 + over) / 2;
    this.made(w, Stuff.tiles, () => {
      for (const s of [0, 1]) w.add(new THREE.BoxGeometry(long + over * 1.4, 0.18, slope), color, m.clone().multiply(at(0, 0, 0, s * Math.PI)).multiply(at(0, rise - mid * Math.tan(pitch) + 0.1, mid, 0, pitch)), 0, 0.06);
    });
    this.made(w, Stuff.stone, () => { w.add(new THREE.CylinderGeometry(0.17, 0.17, long + over * 1.4, 6).rotateZ(Math.PI / 2), color, m.clone().multiply(at(0, rise + 0.16, 0))); });
    const tri = new THREE.Shape([new THREE.Vector2(-deep / 2, 0), new THREE.Vector2(deep / 2, 0), new THREE.Vector2(0, rise)]);
    this.made(w, Stuff.plaster, () => { w.add(new THREE.ExtrudeGeometry(tri, { depth: long, bevelEnabled: false }).translate(0, 0, -long / 2).rotateY(Math.PI / 2), wall, m, 0, 0.02); });
  }

  /** `much` is how closely anybody will ever look at it: 2 on the quay, 0 up the hill. */
  private house(x: number, z: number, turn: number, wide: number, deep: number, floors: number, much: number) {
    const w = this.blockAt(x, z);
    let y = Infinity;
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const v = new THREE.Vector3((a * wide) / 2, 0, (b * deep) / 2).applyMatrix4(at(x, 0, z, turn));
      y = Math.min(y, heightAt(v.x, v.z));
    }
    const h = floors * 2.9 + 0.9;
    const m = at(x, y, z, turn);
    const wall = this.pick(WALLS);
    const color = this.pick(CLAY);
    const shutter = this.pick(SHUTTERS);
    const put = (stuff: StuffId | undefined, g: THREE.BufferGeometry, c: number, k: THREE.Matrix4, rough = 0, vary = 0.05) => this.made(w, stuff, () => { w.add(g, c, m.clone().multiply(k), rough, vary); });
    put(Stuff.plaster, new THREE.BoxGeometry(wide, h + 2, deep), wall, at(0, h / 2 - 1, 0), 0, 0.09);
    // Some have the side to the water, and some the end.
    const end = this.rnd() < 0.36;
    this.gable(w, m.clone().multiply(at(0, h, 0, end ? Math.PI / 2 : 0)), end ? deep : wide, end ? wide : deep, 0.36 + this.rnd() * 0.12, wall, color);
    const n = Math.max(1, Math.floor((wide - 0.6) / 2.1));
    for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
      const [px, py] = [((i + 0.5) / n - 0.5) * (wide - 0.6), 0.9 + f * 2.9 + (f ? 1.05 : 0.6)];
      const door = f === 0 && much > 1 && (i + Math.round(x)) % 2 === 0;
      if (door) {
        put(undefined, new THREE.BoxGeometry(1.35, 2.4, 0.08), HOLE, at(px, 1.2, deep / 2 + 0.01));
        put(Stuff.stone, arc(0.68, 0.95, 0, Math.PI, 0.2, 8), TRAVERTINE, at(px, 2.4, deep / 2 + 0.02));
        for (const s of [-1, 1]) put(Stuff.stone, new THREE.BoxGeometry(0.28, 2.4, 0.2), TRAVERTINE, at(px + s * 0.8, 1.2, deep / 2 + 0.02));
        if (this.rnd() < 0.55) put(Stuff.cloth, new THREE.BoxGeometry(2.1, 0.05, 1.7), this.pick([0xc84a36, 0xe8ddc4, 0xd9a03a + 1, 0x4f7a86]), at(px, 3.05, deep / 2 + 0.78, 0, 0.42));
        continue;
      }
      put(undefined, new THREE.BoxGeometry(0.86, 1.35, 0.08), HOLE, at(px, py, deep / 2 + 0.005));
      if (this.home() < (much ? 0.42 : 0.3)) this.window(m.clone().multiply(at(px, py, deep / 2 + 0.05)), 0.78, 1.26, much > 0);
      if (much < 1) continue;
      put(Stuff.stone, new THREE.BoxGeometry(1.15, 0.12, 0.26), TRAVERTINE, at(px, py - 0.74, deep / 2 + 0.06));
      const ajar = this.rnd() * 0.5;
      for (const s of [-1, 1]) put(Stuff.wood, new THREE.BoxGeometry(0.44, 1.38, 0.06), shutter, at(px + s * 0.66, py, deep / 2 + 0.07 + ajar * 0.12, -s * ajar));
    }
    if (much > 0) {
      put(Stuff.ashlar, new THREE.BoxGeometry(wide + 0.14, 2.9, deep + 0.14), WORN, at(0, -0.65, 0));
      put(Stuff.stone, new THREE.BoxGeometry(wide + 0.24, 0.18, deep + 0.24), TRAVERTINE, at(0, h - 0.1, 0));
      // The sides have a few windows as well.
      for (const s of [-1, 1]) for (let f = 1; f < floors; f++) {
        const k = at((s * wide) / 2, 1.95 + f * 2.9, (this.rnd() - 0.5) * deep * 0.5);
        put(undefined, new THREE.BoxGeometry(0.08, 1.2, 0.8), HOLE, k);
        if (this.home() < 0.4) this.window(m.clone().multiply(k).multiply(at(s * 0.045, 0, 0, (s * Math.PI) / 2)), 0.72, 1.12, false);
      }
    }
    if (this.rnd() < 0.7) {
      const [cx, cz] = [(this.rnd() - 0.5) * wide * 0.7, (this.rnd() < 0.5 ? -1 : 1) * deep * 0.22];
      put(Stuff.plaster, new THREE.BoxGeometry(0.7, 2.6, 0.7), wall, at(cx, h + 1.2, cz));
      put(Stuff.stone, new THREE.BoxGeometry(0.95, 0.14, 0.95), color, at(cx, h + 2.6, cz));
    }
  }

  /** Lamplight behind leaded glass. Close to, you can count the panes. */
  private window(m: THREE.Matrix4, wide: number, high: number, leaded: boolean) {
    const [across, up] = leaded ? [2, 3] : [1, 1];
    const gap = leaded ? 0.05 : 0;
    const tone = new THREE.Color(LIT).multiplyScalar(0.75 + this.home() * 0.45).getHex();
    for (let i = 0; i < across; i++) for (let j = 0; j < up; j++) {
      this.lights.add(new THREE.PlaneGeometry(wide / across - gap, high / up - gap), tone, m.clone().multiply(at(((i + 0.5) / across - 0.5) * wide, ((j + 0.5) / up - 0.5) * high, 0)), 0, 0.12);
    }
  }

  private houses() {
    /** Up the hill from the quay, a row at a time. The first is low, so that you look over its roofs at the rest. */
    const rows: Array<[r: number, from: number, to: number, gap: number]> = [
      [42.5, 345, 417, 0.03], [52, 334, 419, 0.08], [62, 332, 420, 0.1], [73, 332, 421, 0.14], [85, 332, 422, 0.18], [99, 332, 423, 0.24], [116, 330, 423, 0.34], [138, 328, 424, 0.45], [166, 326, 425, 0.58],
      // And what can be seen through the arches.
      [70, 176, 334, 0.55], [92, 172, 332, 0.6], [124, 172, 330, 0.7],
    ];
    for (const [r, from, to, gap] of rows) {
      for (let deg = from; deg < to;) {
        const wide = 5.4 + this.rnd() * 4.4;
        const across = ((wide + 0.5) / r) * (180 / Math.PI);
        const here = deg + across / 2;
        deg += across;
        if (this.rnd() < gap) { deg += this.rnd() * across * 0.6; continue; }
        const [x, z] = spot(here, r + (this.rnd() - 0.5) * 2);
        if (heightAt(x, z) < QUAY - 0.6 || this.taken.some(([a, b, c]) => Math.hypot(a - x, b - z) < c + wide * 0.6)) continue;
        // Nor under the aqueduct.
        const [q, s] = [spot(338, 39.5), spot(351, 122)];
        const t = Math.max(0, Math.min(1, ((x - q[0]) * (s[0] - q[0]) + (z - q[1]) * (s[1] - q[1])) / ((s[0] - q[0]) ** 2 + (s[1] - q[1]) ** 2)));
        if (Math.hypot(x - lerp(q[0], s[0], t), z - lerp(q[1], s[1], t)) < 6.5) continue;
        this.house(x, z, inward(here) + (this.rnd() - 0.5) * 0.24, wide, 6 + this.rnd() * 2.4, (r < 45 ? 1 : 2) + Math.floor(this.rnd() * (r < 45 ? 1.8 : 2.5)), from < 300 || r > 90 ? 0 : r < 60 ? 2 : 1);
      }
    }
  }

  /** The wall along the water, and the arm of it that keeps the waves out, with a fort at the end. */
  private mole() {
    for (let deg = 330; deg < 424; deg += 4) {
      const mid = deg + 2;
      const r = shoreAt(mid % 360);
      const [x, z] = spot(mid, r + 1);
      if (heightAt(...spot(mid, r + 3)) < QUAY - 2.5) continue;
      const w = this.blockAt(x, z);
      const long = 2 * r * Math.tan(rad(2)) + 0.5;
      this.made(w, Stuff.ashlar, () => { w.box(long, QUAY - BED, 2.4, x, (QUAY + BED) / 2, z, BASTION, inward(mid)); });
      this.made(w, Stuff.stone, () => {
        w.box(long, 0.34, 2.9, x, QUAY + 0.1, z, TRAVERTINE, inward(mid), 0.02);
        const [px, pz] = spot(mid, r + 0.6);
        w.post(0.2, 0.26, 0.8, 10, px, QUAY + 0.2, pz, DARK);
      });
    }
    const [ax, az] = spot(163, 52);
    const [bx, bz] = spot(136, 104);
    const n = 13;
    for (let i = 0; i <= n; i++) {
      const [x, z] = [lerp(ax, bx, i / n), lerp(az, bz, i / n) + Math.sin((i / n) * Math.PI) * 9];
      const w = this.blockAt(x, z);
      this.made(w, Stuff.ashlar, () => { w.box(7.4, 6, 5, x, SEA - 1.2, z, BASTION, -Math.atan2(bz - az + Math.cos((i / n) * Math.PI) * 28, bx - ax), 0.03); });
      this.made(w, Stuff.rock, () => { for (let k = 0; k < 3; k++) w.add(new THREE.DodecahedronGeometry(1.1 + this.rnd()), 0x9a8a74, at(x + (this.rnd() - 0.5) * 8, SEA - 0.2, z + 2.6 + this.rnd() * 2, this.rnd() * 6), 0.2); });
    }
    const w = this.blockAt(bx, bz);
    this.made(w, Stuff.ashlar, () => {
      w.post(9.4, 8.2, 15, 32, bx, BED, bz, BASTION);
      w.post(8.9, 8.9, 1.6, 32, bx, BED + 15, bz, WORN);
      for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; w.box(0.8, 1.2, 1.7, bx + Math.cos(a) * 8.5, BED + 17.2, bz + Math.sin(a) * 8.5, WORN, -a, 0.03); }
      w.post(3.4, 2.7, 13, 20, bx, BED + 15, bz, TRAVERTINE);
    });
    this.made(w, Stuff.stone, () => {
      w.post(3.4, 3.4, 0.5, 20, bx, BED + 28, bz, WORN);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; w.post(0.2, 0.2, 2.6, 8, bx + Math.cos(a) * 1.9, BED + 28.5, bz + Math.sin(a) * 1.9, TRAVERTINE); }
    });
    this.made(w, Stuff.slate, () => { w.add(new THREE.ConeGeometry(2.7, 2.4, 16), 0x6d9080, at(bx, BED + 32.3, bz)); });
  }

  /** Cypresses, whatever sheds its leaves this time of year, and what has taken root in the walls. */
  private greenery() {
    const cypress = (x: number, z: number, h: number) => {
      const w = this.blockAt(x, z);
      const g = new THREE.LatheGeometry([[0, 0], [0.55, 0.06], [0.92, 0.2], [1, 0.36], [0.86, 0.58], [0.55, 0.8], [0.22, 0.95], [0, 1]].map(([r, y]) => new THREE.Vector2(r * h * 0.105, y * h)), 13);
      this.made(w, Stuff.turf, () => { w.add(new THREE.BufferGeometry().copy(g), this.pick(LEAF), at(x, heightAt(x, z) + 0.5, z, this.rnd() * 6), h * 0.017, 0.12); });
      this.made(w, Stuff.bark, () => { w.post(0.2, 0.16, 1.2, 6, x, heightAt(x, z) - 0.3, z, 0x5e4a3a); });
    };
    for (let i = 0; i < 150; i++) {
      const [deg, r] = [this.rnd() * 262 + 166, 50 + this.rnd() ** 0.8 * 190];
      const [x, z] = spot(deg, r);
      if (heightAt(x, z) < QUAY - 0.4 || (r < 58 && deg < 342) || this.taken.some(([a, b, c]) => Math.hypot(a - x, b - z) < c)) continue;
      // In rows, the way people plant them.
      if (i % 3) for (let k = 0; k < 3; k++) cypress(x + k * 2.6, z + k * 1.1, 7 + this.rnd() * 6); else this.trees.push({ x, y: heightAt(x, z), z, turn: this.rnd() * 6.28, size: 0.85 + this.rnd() * 0.5 });
    }
    // And a row of them on the quay, so that there's something to sit under.
    for (let deg = 346; deg < 416; deg += 7.5) {
      const [x, z] = spot(deg + this.home() * 3, 38.6);
      if (heightAt(x, z) > QUAY - 0.6) this.trees.push({ x, y: heightAt(x, z), z, turn: this.home() * 6.28, size: 0.72 + this.home() * 0.26 });
    }
    const { r, from, to } = BOWL;
    for (let i = 0; i < 44; i++) {
      const deg = from + this.rnd() * (to - from);
      const [x, z] = spot(deg, r - 0.75);
      const y = [-6.1, 1.8, 9.3][Math.floor(this.rnd() * 2.5)];
      this.creeper(this.bowl[Math.min(3, Math.floor(((deg - from) / (to - from)) * 4))], at(x, y, z, inward(deg)), 1.4 + this.rnd() * 2.6, 1.4 + this.rnd() * 3.6);
    }
    // The same round the edge of the floor, but only below it.
    for (let i = 0; i < 13; i++) {
      const deg = this.rnd() * 360;
      this.creeper(this.near, at(...(([x, z]) => [x, -0.7, z] as const)(spot(deg, R + 0.05)), inward(deg) + Math.PI), 1.2 + this.rnd() * 1.6, 1 + this.rnd() * 2);
    }
  }

  /** Ivy, hanging down a wall from a ledge in strands of different lengths. */
  private creeper(w: Masonry, m: THREE.Matrix4, wide: number, long: number) {
    const strands = Array.from({ length: Math.ceil(wide * 2.2) }, (_, i, all = Math.ceil(wide * 2.2)) => ({ x: ((i + this.rnd()) / all - 0.5) * wide, long: long * (0.3 + this.rnd() * 0.7) }));
    for (const color of CREEPER) {
      const pos: number[] = [];
      for (const s of strands) for (let y = this.rnd() * 0.1; y < s.long; y += 0.1 + this.rnd() * 0.12) {
        const size = 0.15 + this.rnd() * 0.17 * (1.3 - y / s.long);
        const leaf = at(s.x + (this.rnd() - 0.5) * (0.62 - (0.34 * y) / s.long), 0.12 - y, 0.05 + this.rnd() * 0.2 * (1.2 - y / s.long), (this.rnd() - 0.5) * 1.5, -0.35 - this.rnd() * 0.5, size, (this.rnd() - 0.5) * 1.4);
        // Folded down the middle.
        for (const [a, b, c] of [[0, 1, 0], [-0.75, 0.15, -0.25], [0, -1, 0], [0, 1, 0], [0, -1, 0], [0.75, 0.15, -0.25]]) pos.push(...new THREE.Vector3(a, b, c).applyMatrix4(leaf));
      }
      this.made(w, Stuff.turf, () => { w.add(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)), color, m, 0, 0.12); });
    }
  }

  private fleet(): Streets['boats'] {
    return ([[74, 62, 0.4, 0xc84a36, 1.1], [104, 58, 2.4, 0xe8ddc4, 1], [118, 128, 1.1, 0xe8ddc4, 1.7], [92, 176, -0.5, 0xd8963a, 1.8], [80, 112, 2, 0xe8ddc4, 1.3], [128, 236, 0.8, 0xe8ddc4, 2], [101, 300, 2.8, 0xc84a36, 2]] as const).map(([deg, r, turn, sail, size], i) => {
      const w = new Masonry(90 + i);
      const put = (stuff: StuffId | undefined, g: THREE.BufferGeometry, color: number, k: THREE.Matrix4) => this.made(w, stuff, () => { w.add(g, color, new THREE.Matrix4().makeScale(size, size, size).multiply(k), 0, 0.05); });
      put(Stuff.wood, new THREE.BufferGeometry().copy(new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)), i % 2 ? 0x3f5f78 : 0x7a4a34, at(0, 0.5, 0, 0, 0, [1.15, 1.1, 3.6]));
      put(Stuff.wood, new THREE.TorusGeometry(1, 0.07, 6, 20).rotateX(Math.PI / 2), 0xe3d2ac, at(0, 0.52, 0, 0, 0, [1.17, 1.4, 3.65]));
      put(Stuff.wood, new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2), 0x9a7650, at(0, 0.34, 0, 0, 0, [1.08, 1, 3.4]));
      put(Stuff.wood, rod([0, 0.3, -0.4], [0, 6, -0.2], 0.09, 0.05, 7), 0x7a5a40, at(0, 0, 0));
      put(Stuff.wood, rod([0, 1.7, -3.1], [0, 7.6, 2.1], 0.06, 0.04, 6), 0x7a5a40, at(0.1, 0, 0));
      // One three-cornered sail, full of wind.
      const s = new THREE.PlaneGeometry(1, 1, 5, 6);
      const p = s.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const [u, v] = [p.getX(k) + 0.5, p.getY(k) + 0.5];
        const top = new THREE.Vector3(0, lerp(1.75, 7.5, u), lerp(-3, 2, u));
        const low = new THREE.Vector3(0, lerp(1.7, 1.1, u), lerp(-3, 2.7, u));
        const q = low.lerp(top, v);
        p.setXYZ(k, 0.12 + Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.75, q.y, q.z);
      }
      const back = s.clone();
      back.setIndex([...s.index!.array].reverse());
      for (const g of [s, back]) put(Stuff.cloth, g, sail, at(0, 0, 0));
      const [x, z] = spot(deg, r);
      return { g: w.build(), x, z, turn };
    });
  }
}

/** The ground out there, from the water's edge to the mountains. */
function land() {
  const outs = [0, 3, 8, 15, 24, 36, 50, 68, 90, 118, 150, 190, 240, 300, 370, 450, 540, 650, 780, 940];
  const n = 180;
  const pos: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= n; i++) for (const out of outs) {
    const deg = (i / n) * 360;
    const [x, z] = spot(deg, shoreAt(deg) + 1.4 + out);
    pos.push(x, heightAt(x, z), z);
  }
  const m = outs.length;
  for (let i = 0; i < n; i++) for (let j = 0; j < m - 1; j++) {
    const a = i * m + j;
    index.push(a, a + m, a + 1, a + 1, a + m, a + m + 1);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const normal = g.attributes.normal;
  const color = new Float32Array(pos.length);
  const [c, paved, dry, green, rock] = [new THREE.Color(), new THREE.Color(0xb3a084), new THREE.Color(0xb48a48), new THREE.Color(0x7d6f34), new THREE.Color(0xa08a70)];
  for (let i = 0; i < pos.length / 3; i++) {
    const [x, y, z] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const r = Math.hypot(x, z);
    c.copy(dry).lerp(green, smoothstep(bump(x * 1.7 + 40, z * 1.7), -0.35, 0.45));
    c.lerp(rock, smoothstep(1 - normal.getY(i), 0.1, 0.3) * 0.85 + smoothstep(y, 70, 150) * 0.3);
    c.lerp(paved, 1 - smoothstep(r, 56, 96));
    if (y < SEA + 1.5) c.lerp(rock, 0.8);
    color.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g;
}
