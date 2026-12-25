import * as THREE from 'three';
import { type Job, type Shape, type Weights, pushWeights } from './sdf';

/*
 * Growing hair: locks that start on a surface, follow it the way it's combed, and leave it a little. Each is a
 * ribbon with strands drawn on it. Shared by hair, beards and eyebrows.
 */

export type V3 = [number, number, number];
export type Combed = (x: number, y: number, z: number) => V3;

export const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function slope(f: Shape, x: number, y: number, z: number, e = 0.0016): V3 {
  const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e);
  const n: V3 = [a - b - c + d, -a - b + c + d, -a + b - c + d];
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}

export interface Growth {
  count: number;
  /** Somewhere for the next one to start, or nothing if that wasn't a good place. */
  root(rnd: () => number): V3 | null;
  /** What they lie on. */
  on: Shape;
  /** Where they mustn't go: inside this. */
  stop?: Shape;
  comb: Combed;
  long: [number, number]; wide: [number, number];
  /** How far they stand off what they lie on, halfway along and at the tip. */
  lift: [number, number];
  steps?: number;
  weights: (x: number, y: number, z: number) => Weights;
  seed: number;
}

/** Ribbons, \`steps\` long each. Works a few at a time. */
export function* grow(all: Growth[]): Job {
  const pos: number[] = [], nor: number[] = [], flow: number[] = [], lock: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [];
  for (const g of all) {
    const rnd = seeded(g.seed);
    const steps = g.steps ?? 6;
    let made = 0;
    for (let tries = 0; made < g.count && tries < g.count * 6; tries++) {
      if (tries % 12 === 0) yield;
      const at = g.root(rnd);
      if (!at) continue;
      made++;
      let [x, y, z] = at;
      const long = g.long[0] + (g.long[1] - g.long[0]) * rnd();
      const wide = g.wide[0] + (g.wide[1] - g.wide[0]) * rnd();
      const which = rnd(), deep = rnd();
      // One in a few has its own ideas.
      const stray = rnd() < 0.07 ? 1.6 + rnd() * 1.6 : 0.6 + rnd() * 0.6;
      const sway = (rnd() - 0.5) * 0.35;
      let t: V3 | undefined;
      const path: Array<{ p: V3; n: V3; t: V3 }> = [];
      for (let j = 0; j <= steps; j++) {
        const v = j / steps;
        const n = slope(g.on, x, y, z);
        const off = (v < 0.5 ? -0.0012 + (g.lift[0] + 0.0012) * Math.sin(v * Math.PI) : g.lift[0] + (g.lift[1] - g.lift[0]) * (v - 0.5) * 2) * stray + deep * 0.0012;
        const d = off - g.on(x, y, z);
        x += n[0] * d; y += n[1] * d; z += n[2] * d;
        if (g.stop && g.stop(x, y, z) < 0) break;
        const c = g.comb(x, y, z);
        // Along the surface, and not all at once.
        const into = c[0] * n[0] + c[1] * n[1] + c[2] * n[2];
        let w: V3 = [c[0] - n[0] * into, c[1] - n[1] * into, c[2] - n[2] * into];
        const l = Math.hypot(...w) || 1;
        w = [w[0] / l, w[1] / l, w[2] / l];
        const a: V3 = [n[1] * w[2] - n[2] * w[1], n[2] * w[0] - n[0] * w[2], n[0] * w[1] - n[1] * w[0]];
        w = [w[0] + a[0] * sway, w[1] + a[1] * sway, w[2] + a[2] * sway];
        if (t) w = [w[0] * 0.55 + t[0] * 0.45, w[1] * 0.55 + t[1] * 0.45, w[2] * 0.55 + t[2] * 0.45];
        const m = Math.hypot(...w) || 1;
        t = [w[0] / m, w[1] / m, w[2] / m];
        path.push({ p: [x, y, z], n, t });
        const ds = long / steps;
        x += t[0] * ds; y += t[1] * ds; z += t[2] * ds;
      }
      if (path.length < 3) { made--; continue; }
      const start = pos.length / 3;
      path.forEach(({ p, n, t: way }, j) => {
        const v = j / (path.length - 1);
        const s: V3 = [n[1] * way[2] - n[2] * way[1], n[2] * way[0] - n[0] * way[2], n[0] * way[1] - n[1] * way[0]];
        const half = wide * 0.5 * (1 - v * v * 0.45);
        for (const k of [-1, 1]) {
          pos.push(p[0] + s[0] * half * k, p[1] + s[1] * half * k, p[2] + s[2] * half * k);
          const r = [n[0] + s[0] * k * 0.5, n[1] + s[1] * k * 0.5, n[2] + s[2] * k * 0.5];
          const q = Math.hypot(...r);
          nor.push(r[0] / q, r[1] / q, r[2] / q);
          flow.push(...way);
          lock.push((k + 1) / 2, v, which, deep);
          pushWeights(g.weights(...p), si, sw);
        }
        if (j) { const q = start + j * 2 - 2; tris.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
      });
    }
  }
  return ribbon(pos, nor, flow, lock, si, sw, tris);
}

function ribbon(pos: number[], nor: number[], flow: number[], lock: number[], si: number[], sw: number[], tris: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3));
  g.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 3));
  g.setAttribute('lock', new THREE.Float32BufferAttribute(lock, 4));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(tris);
  return g;
}

/** Single hairs, for brows: slivers standing on the skin. */
export function* bristles(on: Shape, hairs: Array<{ at: V3; way: V3; long: number; wide: number }>, bone: number): Job {
  const pos: number[] = [], nor: number[] = [], flow: number[] = [], lock: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [];
  let i = 0;
  for (const h of hairs) {
    if (i++ % 6 === 0) yield;
    let [x, y, z] = h.at;
    const start = pos.length / 3;
    const rows = 3;
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      const n = slope(on, x, y, z);
      const d = 0.0002 + Math.sin(v * 2.4) * 0.0011 - on(x, y, z);
      x += n[0] * d; y += n[1] * d; z += n[2] * d;
      const s: V3 = [n[1] * h.way[2] - n[2] * h.way[1], n[2] * h.way[0] - n[0] * h.way[2], n[0] * h.way[1] - n[1] * h.way[0]];
      const half = h.wide * 0.5 * (1 - v * 0.85);
      for (const k of [-1, 1]) {
        pos.push(x + s[0] * half * k, y + s[1] * half * k, z + s[2] * half * k);
        nor.push(...n);
        flow.push(...h.way);
        lock.push(h.at[0] * 3.1, v, 0, 1);
        pushWeights([[bone, 1]], si, sw);
      }
      if (j < rows) { const q = start + j * 2; tris.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
      const ds = h.long / rows;
      x += h.way[0] * ds; y += h.way[1] * ds; z += h.way[2] * ds;
    }
  }
  const g = ribbon(pos, nor, flow, lock, si, sw, tris);
  // Too thin to shine.
  (g.attributes.color.array as Float32Array).fill(0.85);
  return g;
}

/** Tells a solid mesh of hair which way it's combed. \`edge\` is how far each place is from where the hair stops. */
export function combed(g: THREE.BufferGeometry, comb: Combed, across: (x: number, y: number, z: number) => number, edge: Shape) {
  const p = g.attributes.position, n = g.attributes.normal;
  const flow = new Float32Array(p.count * 3), lock = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const c = comb(x, y, z);
    const into = c[0] * n.getX(i) + c[1] * n.getY(i) + c[2] * n.getZ(i);
    const w = [c[0] - n.getX(i) * into, c[1] - n.getY(i) * into, c[2] - n.getZ(i) * into];
    const l = Math.hypot(...w) || 1;
    flow.set([w[0] / l, w[1] / l, w[2] / l], i * 3);
    lock.set([across(x, y, z), y * 0.8 + z * 0.6, 0, Math.max(0, Math.min(1, edge(x, y, z) / 0.02))], i * 4);
  }
  g.setAttribute('flow', new THREE.BufferAttribute(flow, 3));
  g.setAttribute('lock', new THREE.BufferAttribute(lock, 4));
  return g;
}

/** Leaves out whatever is out of sight inside something else. */
export function peeled(g: THREE.BufferGeometry, inside: Shape, by = 0.0035) {
  const p = g.attributes.position, index = g.index!;
  const hidden = Array.from({ length: p.count }, (_, i) => inside(p.getX(i), p.getY(i), p.getZ(i)) < -by);
  const left: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (!(hidden[a] && hidden[b] && hidden[c])) left.push(a, b, c);
  }
  g.setIndex(left);
  return g;
}
