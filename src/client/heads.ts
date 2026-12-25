import * as THREE from 'three';
import { HEADS, SIZES, UNIT } from './faces';
import type { Shape } from './sdf';

/*
 * Heads. One mesh of a head and neck, pulled into the shape of everybody there is: see tools/faces.
 *
 * Because it's the same mesh for all of them, a place on one is a place on all the others. There is a usual head,
 * nobody's, where everything is laid out: lips, freckles, where hair starts and which way it's combed. Every other
 * head knows where each bit of itself is on that one.
 */

/** Between the eyes. */
const MIDDLE = [0, 1.676, -0.0725] as const;
/** Where the neck ends, down in the collar. */
const FOOT = 1.42;

type Nums = Float32Array;

let packed = '';
/** The numbers in faces.ts. They're a good part of the whole game, so they're only downloaded once, and every other thread is told what they are. */
export const knowFaces = (numbers: string) => { packed = numbers; };

function unpacked() {
  if (!packed) throw new Error('Nobody has said what faces look like');
  const text = atob(packed), n = text.length / 2;
  const all = new Int16Array(n);
  for (let i = 0; i < n; i++) all[i] = text.charCodeAt(i) | (text.charCodeAt(n + i) << 8);
  let part = 0, at = 0;
  const next = () => all.subarray(at, (at += SIZES[part++]));
  const far = () => Float32Array.from(next(), (v) => v * UNIT);
  const share = () => Float32Array.from(next(), (v) => v / 1000);
  /** Steps inside, below nothing, and millimetres outside. */
  const steps = () => Float32Array.from(next(), (v) => v / 100);
  const some = () => ({ which: next(), by: far() });
  const thing = () => ({ quads: next(), at: far() });
  return {
    quads: next(), usual: far(), lips: steps(), lids: steps(), light: share(), jaw: share(), ear: share(),
    others: Array.from({ length: HEADS }, far), eyes: far(), upper: next(), lower: next(),
    shut: Array.from({ length: HEADS }, some), wide: some(), round: some(), lift: some(),
    teeth: [thing(), thing()], tongue: thing(),
  };
}

/** How the mesh goes together, once left has been made out of right and the neck is long enough. */
function woven() {
  const d = unpacked();
  const half = d.usual.length / 3;
  // The other side of each place, or itself if it's in the middle.
  const other = new Int32Array(half);
  let n = half;
  for (let i = 0; i < half; i++) other[i] = Math.abs(d.usual[i * 3]) < 1e-5 ? i : n++;
  const quads: number[] = [...d.quads];
  for (let i = 0; i < d.quads.length; i += 4) for (const k of [3, 2, 1, 0]) quads.push(other[d.quads[i + k]]);
  // The neck, from where it was cut.
  const edges = new Map<number, [number, number]>();
  const key = (a: number, b: number) => Math.min(a, b) * 65536 + Math.max(a, b);
  for (let i = 0; i < quads.length; i += 4) for (let k = 0; k < 4; k++) {
    const a = quads[i + k], b = quads[i + ((k + 1) & 3)], e = key(a, b);
    if (edges.has(e)) edges.delete(e); else edges.set(e, [a, b]);
  }
  const hem: Array<[from: number, step: number]> = [];
  let above = new Map<number, number>([...new Set([...edges.values()].flat())].map((i) => [i, i]));
  for (let step = 1; step <= 3; step++) {
    const below = new Map([...above.keys()].map((i) => { hem.push([i, step / 3]); return [i, n++]; }));
    for (const [a, b] of edges.values()) quads.push(above.get(b)!, above.get(a)!, below.get(a)!, below.get(b)!);
    above = below;
  }
  /** From half of something to the whole of it. `flip` for what points somewhere. */
  const whole = (v: ArrayLike<number>, k: number, flip = false) => {
    const out = new Float32Array(n * k);
    for (let i = 0; i < half; i++) for (let c = 0; c < k; c++) {
      out[i * k + c] = v[i * k + c];
      if (other[i] !== i) out[other[i] * k + c] = v[i * k + c] * (flip && !c ? -1 : 1);
    }
    hem.forEach(([from], j) => { for (let c = 0; c < k; c++) out[(n - hem.length + j) * k + c] = out[from * k + c]; });
    return out;
  };
  const sparse = ({ which, by }: { which: Int16Array; by: Nums }) => {
    const v = new Float32Array(half * 3);
    which.forEach((i, j) => v.set(by.subarray(j * 3, j * 3 + 3), i * 3));
    return whole(v, 3, true);
  };
  const shape = (v: Nums) => {
    const p = whole(v, 3, true);
    hem.forEach(([from, down], j) => {
      const i = (n - hem.length + j) * 3;
      p[i] = p[from * 3] * (1 - 0.1 * down);
      p[i + 1] = p[from * 3 + 1] + (FOOT - p[from * 3 + 1]) * down;
      p[i + 2] = 0.024 + (p[from * 3 + 2] - 0.024) * (1 - 0.06 * down);
    });
    return p;
  };
  const centred = Float32Array.from(d.usual, (v, i) => v + MIDDLE[i % 3]);
  return { d, n, quads: Int32Array.from(quads), whole, sparse, shape, usual: shape(centred), centred, net: net(Int32Array.from(quads), n) };
}

/** What's needed to make a mesh of quads four times as fine, and smooth. */
function net(quads: Int32Array, n: number) {
  const which = new Map<number, number>();
  const ends: number[] = [], sides: number[] = [], round = new Int32Array(quads.length);
  for (let i = 0; i < quads.length; i += 4) for (let k = 0; k < 4; k++) {
    const a = quads[i + k], b = quads[i + ((k + 1) & 3)], key = Math.min(a, b) * 65536 + Math.max(a, b);
    let e = which.get(key);
    if (e === undefined) { which.set(key, e = which.size); ends.push(a, b); sides.push(i / 4, -1); } else sides[e * 2 + 1] = i / 4;
    round[i + k] = e;
  }
  const E = which.size, Q = quads.length / 4;
  const fine = new Uint32Array(Q * 24), coarse = new Uint32Array(Q * 6);
  for (let i = 0; i < Q; i++) {
    const f = n + E + i;
    for (let k = 0; k < 4; k++) fine.set([quads[i * 4 + k], n + round[i * 4 + k], f, quads[i * 4 + k], f, n + round[i * 4 + ((k + 3) & 3)]], i * 24 + k * 6);
    const [a, b, c, d] = quads.subarray(i * 4, i * 4 + 4);
    coarse.set([a, b, c, a, c, d], i * 6);
  }
  return { n, E, Q, quads, ends: Int32Array.from(ends), sides: Int32Array.from(sides), fine, coarse };
}

type Net = ReturnType<typeof net>;

/** Catmull and Clark's way: a new place in the middle of every face and every edge, and the old ones eased in between them. */
function smoothed({ n, E, Q, quads, ends, sides }: Net, v: Nums, k: number): Nums {
  const out = new Float32Array((n + E + Q) * k);
  const face = (n + E) * k, edge = n * k;
  const many = new Uint8Array(n), rim = new Uint8Array(n);
  const f = new Float32Array(n * k), r = new Float32Array(n * k);
  for (let q = 0; q < Q; q++) for (let c = 0; c < k; c++) {
    let s = 0;
    for (let j = 0; j < 4; j++) s += v[quads[q * 4 + j] * k + c];
    out[face + q * k + c] = s / 4;
    for (let j = 0; j < 4; j++) f[quads[q * 4 + j] * k + c] += s / 4;
  }
  for (let i = 0; i < quads.length; i++) many[quads[i]]++;
  for (let e = 0; e < E; e++) {
    const a = ends[e * 2], b = ends[e * 2 + 1], s = sides[e * 2], t = sides[e * 2 + 1];
    if (t < 0) rim[a] = rim[b] = 1;
    for (let c = 0; c < k; c++) {
      const m = (v[a * k + c] + v[b * k + c]) / 2;
      out[edge + e * k + c] = t < 0 ? m : (m + (out[face + s * k + c] + out[face + t * k + c]) / 2) / 2;
      r[a * k + c] += m; r[b * k + c] += m;
    }
  }
  for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) {
    const m = many[i], j = i * k + c;
    out[j] = rim[i] ? v[j] : (f[j] / m + (2 * r[j]) / m + (m - 3) * v[j]) / m;
  }
  return out;
}

function normals(p: Nums, index: Uint32Array) {
  const out = new Float32Array(p.length);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const j of [a, b, c]) { out[j] += x; out[j + 1] += y; out[j + 2] += z; }
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    out[i] /= l; out[i + 1] /= l; out[i + 2] /= l;
  }
  return out;
}

let kept: ReturnType<typeof begin> | undefined;
function begin() {
  const w = woven();
  const { net: t, d } = w;
  const fine = (v: Nums, k: number) => smoothed(t, v, k);
  const lips = fine(w.whole(d.lips, 1), 1), lids = fine(w.whole(d.lids, 1), 1);
  const light = fine(w.whole(d.light, 1), 1), ear = fine(w.whole(d.ear, 1), 1), jaw = fine(w.whole(d.jaw, 1), 1);
  const usual = fine(w.usual, 3);
  const marks = new Float32Array(lips.length * 4);
  for (let i = 0; i < lips.length; i++) marks.set([lips[i], lids[i], light[i], ear[i]], i * 4);
  // Nobody sees the back of the mouth from over there.
  const L = w.whole(d.lips, 1), I = w.whole(d.lids, 1);
  const coarse: number[] = [];
  for (let i = 0; i < t.Q; i++) {
    const q = t.quads.subarray(i * 4, i * 4 + 4);
    if (!q.every((j) => L[j] < -7 || I[j] < -3)) coarse.push(...t.coarse.subarray(i * 6, i * 6 + 6));
  }
  const move = (v: { which: Int16Array; by: Nums }) => fine(w.sparse(v), 3);
  return { w, fine, usual, marks, jaw, coarse: Uint32Array.from(coarse), wide: move(d.wide), round: move(d.round), lift: move(d.lift) };
}
const all = () => (kept ??= begin());

export interface Head {
  /** Where it all is, and which way it faces. The first of them are enough for a rougher one. */
  at: Nums; normal: Nums; shut: Nums;
  /** The eyes: how far from the middle, how big, and the edges of the lids from the nose outwards, each a place and how it moves to shut. */
  eye: readonly [number, number, number]; size: number; upper: Lid; lower: Lid;
}
export type Lid = Array<{ p: readonly [number, number, number]; shut: readonly [number, number, number] }>;

const heads = new Map<number, Head>();
/** Somebody's head, at the height it was modelled at. */
export function headOf(i: number): Head {
  let h = heads.get(i);
  if (!h) heads.set(i, h = shaped(i));
  return h;
}
function shaped(i: number): Head {
  const { w, fine, wide, lift } = all();
  const own = w.d.others[i];
  const at = fine(w.shape(Float32Array.from(own, (v, j) => v + w.centred[j])), 3);
  // Nobody is quite the same on both sides.
  const lean = Math.sin(i * 7.3 + 1), brow = Math.sin(i * 4.1 + 2);
  for (let j = 0; j < at.length; j += 3) {
    const side = at[j] * lean > 0 ? 1 : 0, high = at[j] * brow > 0 ? 1 : 0;
    for (let c = 0; c < 3; c++) at[j + c] += wide[j + c] * 0.07 * side + lift[j + c] * 0.13 * high * Math.abs(brow);
    at[j] += Math.sin((at[j + 1] - 1.6) * 24) * 0.0006 * lean;
  }
  const shut = fine(w.sparse(w.d.shut[i]), 3);
  const lid = (which: Int16Array): Lid => Array.from(which, (j) => ({ p: [at[j * 3], at[j * 3 + 1], at[j * 3 + 2]], shut: [shut[j * 3], shut[j * 3 + 1], shut[j * 3 + 2]] }));
  return { at, normal: normals(at, w.net.fine), shut, eye: [w.d.eyes[i * 2], MIDDLE[1], MIDDLE[2]], size: w.d.eyes[i * 2 + 1], upper: lid(w.d.upper), lower: lid(w.d.lower) };
}

const cached = <T>(make: () => T) => { let v: T | undefined; return () => (v ??= make()); };
const attribute = (v: Nums, k: number) => new THREE.BufferAttribute(v, k);
/** What everybody's head has in common goes to the graphics card once. */
const common = cached(() => {
  const { usual, marks, jaw, wide, round, lift } = all();
  const n = jaw.length;
  const at = new Uint16Array(n * 4), much = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const y = usual[i * 3 + 1], t = Math.max(0, Math.min(1, (y - 1.47) / 0.09)), h = t * t * (3 - 2 * t), j = Math.min(h, jaw[i]);
    at.set([2, 3, 17, 0], i * 4);
    much.set([1 - h, h - j, j, 0], i * 4);
  }
  return {
    usual: attribute(usual, 3), marks: attribute(marks, 4), wideBy: attribute(wide, 3), roundBy: attribute(round, 3), liftBy: attribute(lift, 3),
    skinIndex: new THREE.BufferAttribute(at, 4), skinWeight: attribute(much, 4),
  };
});
export type Tint = (x: number, y: number, z: number, lips: number, lids: number, ear: number) => readonly [number, number, number];

/** For somebody far away: a net thrown over the head and tied to the nearest places on it, tighter in front. It goes straight across eyes and mouths. */
const loose = cached(() => {
  const { usual, marks } = all();
  const [ROWS, COLS] = [21, 26];
  const ways: number[] = [], which: number[] = [];
  for (let j = 0; j < usual.length / 3; j++) {
    if (marks[j * 4 + 3] > 0.12 || marks[j * 4] < -5.5 || marks[j * 4 + 1] < -0.5) continue;
    const [x, y, z] = [0, 1, 2].map((c) => usual[j * 3 + c] - HEART[c]), l = Math.hypot(x, y, z);
    ways.push(x / l, y / l, z / l);
    which.push(j);
  }
  const net: number[] = [];
  for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) {
    const t = (col / COLS) * Math.PI * 2 - Math.PI, turn = t - 0.42 * Math.sin(t), down = 0.02 + (row / (ROWS - 1)) * 2.86;
    const [x, y, z] = [Math.sin(turn) * Math.sin(down), Math.cos(down), -Math.cos(turn) * Math.sin(down)];
    let best = -2, at = 0;
    for (let k = 0; k < which.length; k++) {
      const near = ways[k * 3] * x + ways[k * 3 + 1] * y + ways[k * 3 + 2] * z;
      if (near > best) { best = near; at = which[k]; }
    }
    net.push(at);
  }
  const index: number[] = [];
  const tri = (a: number, b: number, c: number) => { if (a !== b && b !== c && a !== c) index.push(a, b, c); };
  for (let row = 0; row + 1 < ROWS; row++) for (let col = 0; col < COLS; col++) {
    const next = (col + 1) % COLS, [a, b, c, d] = [net[row * COLS + col], net[row * COLS + next], net[(row + 1) * COLS + col], net[(row + 1) * COLS + next]];
    tri(a, b, c);
    tri(b, d, c);
  }
  // Ears, or somebody bald would lose them.
  const ear = (j: number) => marks[j * 4 + 3] > 0.12, cage = all().coarse, tied = new Map<string, number>();
  const tie = (j: number) => {
    const key = [0, 1, 2].map((c) => Math.round(usual[j * 3 + c] / 0.013)).join();
    if (!tied.has(key)) tied.set(key, j);
    return tied.get(key)!;
  };
  for (let i = 0; i < cage.length; i += 3) if (ear(cage[i]) && ear(cage[i + 1]) && ear(cage[i + 2])) tri(tie(cage[i]), tie(cage[i + 1]), tie(cage[i + 2]));
  return Uint16Array.from(index);
});

/** Somebody's head to wear: the finer one, and one with a quarter of the faces, and one for far away. `drop` lowers it onto the shoulders. */
export function headGeometry(i: number, drop: number, tint: Tint) {
  const { w, usual, marks, coarse } = all();
  const h = headOf(i);
  const p = h.at.slice();
  for (let j = 1; j < p.length; j += 3) p[j] -= drop;
  const color = new Float32Array(p.length);
  for (let j = 0; j < p.length / 3; j++) {
    const c = tint(usual[j * 3], usual[j * 3 + 1], usual[j * 3 + 2], marks[j * 4], marks[j * 4 + 1], marks[j * 4 + 3]), l = 0.45 + 0.55 * Math.min(1, marks[j * 4 + 2] * 1.15);
    color.set([c[0] * l, c[1] * l, c[2] * l], j * 3);
  }
  const shared = common();
  const own = { position: attribute(p, 3), normal: attribute(h.normal, 3), color: attribute(color, 3), shutBy: attribute(h.shut, 3) };
  return [w.net.fine, coarse, loose()].map((index) => {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries({ ...own, ...shared })) g.setAttribute(name, a);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    return g;
  });
}

// ---------- The usual head ----------

const ROUND = 256, UP = 160;
const HEART = [0, 1.69, 0] as const;
/** How far it is from the middle of the head to the skin, every way there is, leaving out the ears. */
const reach = cached(() => {
  const { usual, marks, w } = all();
  const table = new Float32Array(ROUND * UP);
  const index = w.net.fine;
  const turn = (x: number, z: number) => (Math.atan2(x, -z) / (Math.PI * 2) + 0.5) * ROUND;
  const p = [0, 1, 2].map(() => [0, 0, 0]);
  for (let i = 0; i < index.length; i += 3) {
    let skip = false;
    const at: number[][] = [];
    for (let k = 0; k < 3; k++) {
      const j = index[i + k];
      if (marks[j * 4 + 3] > 0.12 || marks[j * 4] < -5.5 || marks[j * 4 + 1] < -0.5) skip = true;
      for (let c = 0; c < 3; c++) p[k][c] = usual[j * 3 + c] - HEART[c];
      const l = Math.hypot(...p[k]);
      at.push([turn(p[k][0], p[k][2]), (Math.acos(p[k][1] / l) / Math.PI) * UP]);
    }
    if (skip) continue;
    const vs = at.map((a) => a[1]);
    let us = at.map((a) => a[0]);
    // Across the back it starts again from nothing, and over the poles it's everywhere at once.
    if (Math.max(...us) - Math.min(...us) > ROUND / 2) us = us.map((u) => (u < ROUND / 2 ? u + ROUND : u));
    const pole = Math.min(...vs) < 1.5 || Math.max(...vs) > UP - 1.5;
    const [u0, u1] = pole ? [0, ROUND - 1] : [Math.ceil(Math.min(...us) - 0.5), Math.floor(Math.max(...us) - 0.5)];
    const [a, b, c] = p;
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    for (let v = Math.max(0, Math.ceil(Math.min(...vs) - 0.5) - (pole ? 1 : 0)); v <= Math.min(UP - 1, Math.floor(Math.max(...vs) - 0.5) + (pole ? 1 : 0)); v++) for (let u = u0; u <= u1; u++) {
      const d = way(u + 0.5, v + 0.5);
      const P = [d[1] * f[2] - d[2] * f[1], d[2] * f[0] - d[0] * f[2], d[0] * f[1] - d[1] * f[0]];
      const det = e[0] * P[0] + e[1] * P[1] + e[2] * P[2];
      if (Math.abs(det) < 1e-14) continue;
      const s = -(a[0] * P[0] + a[1] * P[1] + a[2] * P[2]) / det;
      const q = [-a[1] * e[2] + a[2] * e[1], -a[2] * e[0] + a[0] * e[2], -a[0] * e[1] + a[1] * e[0]];
      const t = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det, l = (f[0] * q[0] + f[1] * q[1] + f[2] * q[2]) / det;
      if (s < -1e-3 || t < -1e-3 || s + t > 1.002 || l <= 0) continue;
      const j = v * ROUND + (u % ROUND);
      table[j] = Math.max(table[j], l);
    }
  }
  // Where the ears were, straight across.
  for (let n = 0; n < 60; n++) {
    let left = 0;
    const was = table.slice();
    for (let v = 0; v < UP; v++) for (let u = 0; u < ROUND; u++) if (!was[v * ROUND + u]) {
      let s = 0, m = 0;
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const r = was[Math.max(0, Math.min(UP - 1, v + y)) * ROUND + ((u + x + ROUND) % ROUND)]; if (r) { s += r; m++; } }
      if (m) table[v * ROUND + u] = s / m; else left++;
    }
    if (!left && n > 0) break;
  }
  return table;
});
const way = (u: number, v: number) => {
  const a = (u / ROUND - 0.5) * Math.PI * 2, b = (v / UP) * Math.PI;
  return [Math.sin(a) * Math.sin(b), Math.cos(b), -Math.cos(a) * Math.sin(b)];
};

/** Roughly how far a place is outside the usual head without its ears, or, below nothing, inside. */
export const bare: Shape = (x, y, z) => {
  const table = reach();
  const dx = x - HEART[0], dy = y - HEART[1], dz = z - HEART[2], l = Math.hypot(dx, dy, dz) || 1e-6;
  const u = (Math.atan2(dx, -dz) / (Math.PI * 2) + 0.5) * ROUND - 0.5, v = Math.max(0, Math.min(UP - 1.001, (Math.acos(dy / l) / Math.PI) * UP - 0.5));
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  const r = (p: number, q: number) => table[q * ROUND + ((p + ROUND) % ROUND)];
  const near = (r(i, j) * (1 - a) + r(i + 1, j) * a) * (1 - b) + (r(i, j + 1) * (1 - a) + r(i + 1, j + 1) * a) * b;
  return l - near;
};

/** Moves something made for the usual head onto somebody's own. */
export function carried(i: number, g: THREE.BufferGeometry) {
  const { usual } = all();
  const { at } = headOf(i);
  const near = places();
  const p = g.attributes.position;
  for (let j = 0; j < p.count; j++) {
    const x = p.getX(j), y = p.getY(j), z = p.getZ(j);
    let sum = 1e-9, mx = 0, my = 0, mz = 0;
    // Wider and wider, until there's something there.
    for (let r = 1; r < 8 && sum < 1e-6; r++) near(x, y, z, r, (k) => {
      const d = (usual[k * 3] - x) ** 2 + (usual[k * 3 + 1] - y) ** 2 + (usual[k * 3 + 2] - z) ** 2;
      const m = 1 / (d + 9e-6) ** 1.5;
      sum += m; mx += (at[k * 3] - usual[k * 3]) * m; my += (at[k * 3 + 1] - usual[k * 3 + 1]) * m; mz += (at[k * 3 + 2] - usual[k * 3 + 2]) * m;
    });
    p.setXYZ(j, x + mx / sum, y + my / sum, z + mz / sum);
  }
  p.needsUpdate = true;
  return g;
}
const CELL = 0.012;
const places = cached(() => {
  const { usual, marks, w } = all();
  const cells = new Map<number, number[]>();
  const at = (v: number) => Math.floor(v / CELL) + 64;
  for (let k = 0; k < w.n; k++) {
    // Only what shows: not the ears, which would pull at everything round them, nor the mouth.
    if (marks[k * 4 + 3] > 0.12 || marks[k * 4] < -5.5 || marks[k * 4 + 1] < -0.5) continue;
    const c = at(usual[k * 3]) * 65536 + at(usual[k * 3 + 1] - 1.6) * 256 + at(usual[k * 3 + 2]);
    if (cells.has(c)) cells.get(c)!.push(k); else cells.set(c, [k]);
  }
  return (x: number, y: number, z: number, r: number, each: (k: number) => void) => {
    const a = at(x), b = at(y - 1.6), c = at(z);
    for (let i = a - r; i <= a + r; i++) for (let j = b - r; j <= b + r; j++) for (let k = c - r; k <= c + r; k++) {
      const list = cells.get(i * 65536 + j * 256 + k);
      if (list) for (const n of list) each(n);
    }
  };
});

/** Finds places on the front of the usual head, for putting single hairs exactly on somebody's own skin. */
const front = cached(() => {
  const { usual, normal, index, marks } = { ...all(), normal: normals(all().usual, all().w.net.fine), index: all().w.net.fine };
  const cells = new Map<number, number[]>();
  const at = (v: number) => Math.floor(v / 0.004) + 100;
  for (let i = 0; i < index.length; i += 3) {
    const t = [index[i], index[i + 1], index[i + 2]];
    if (t.some((j) => normal[j * 3 + 2] > -0.05 || usual[j * 3 + 2] > 0 || marks[j * 4 + 1] < -0.5)) continue;
    const xs = t.map((j) => at(usual[j * 3])), ys = t.map((j) => at(usual[j * 3 + 1] - 1.6));
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
      const c = x * 1024 + y;
      if (cells.has(c)) cells.get(c)!.push(i); else cells.set(c, [i]);
    }
  }
  return (x: number, y: number) => {
    let best = 1, found: { t: number[]; k: number[] } | null = null;
    for (const i of cells.get(at(x) * 1024 + at(y - 1.6)) ?? []) {
      const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
      const ux = usual[b] - usual[a], uy = usual[b + 1] - usual[a + 1], vx = usual[c] - usual[a], vy = usual[c + 1] - usual[a + 1], px = x - usual[a], py = y - usual[a + 1];
      const det = ux * vy - uy * vx;
      if (Math.abs(det) < 1e-14) continue;
      const s = (px * vy - py * vx) / det, t = (ux * py - uy * px) / det;
      if (s < -1e-4 || t < -1e-4 || s + t > 1.0002) continue;
      const z = usual[a + 2] + (usual[b + 2] - usual[a + 2]) * s + (usual[c + 2] - usual[a + 2]) * t;
      if (z < best) { best = z; found = { t: [a, b, c], k: [1 - s - t, s, t] }; }
    }
    return found;
  };
});
/** Where a place on the front of the usual face is on somebody's own, which way it faces, and how it moves with the brows. */
export function onFace(i: number, x: number, y: number) {
  const hit = front()(x, y);
  if (!hit) return null;
  const { at, normal } = headOf(i), { lift } = all();
  const mix = (v: Nums) => [0, 1, 2].map((c) => hit.t.reduce((s, j, k) => s + v[j + c] * hit.k[k], 0)) as [number, number, number];
  return { p: mix(at), n: mix(normal), lift: mix(lift) };
}

/** Teeth and a tongue, moved to where somebody's mouth is. */
export function mouthful(i: number, drop: number) {
  const { w, usual } = all();
  const { at } = headOf(i);
  // The middle of the lips goes one way or another, and what's behind them goes along.
  let k = 0;
  for (let j = 1; j < w.n; j++) if (Math.hypot(usual[j * 3], usual[j * 3 + 1] - 1.605, usual[j * 3 + 2] + 0.1) < Math.hypot(usual[k * 3], usual[k * 3 + 1] - 1.605, usual[k * 3 + 2] + 0.1)) k = j;
  // Down a little too, so that the edge of the upper ones is where the lips meet.
  const by = [0, at[k * 3 + 1] - usual[k * 3 + 1] - drop - 0.0082, at[k * 3 + 2] - usual[k * 3 + 2] - 0.004];
  const made = [...w.d.teeth, w.d.tongue].map(({ quads, at: p }) => {
    const t = net(Int32Array.from(quads), p.length / 3);
    const v = smoothed(t, p, 3);
    for (let j = 0; j < v.length; j++) v[j] += MIDDLE[j % 3] + by[j % 3];
    return { p: v, n: normals(v, t.fine), index: t.fine };
  });
  return { teeth: made.slice(0, 2), tongue: made[2] };
}

/** How much of a place goes with the chin when the mouth opens. */
export function jawAt(x: number, y: number, z: number) {
  const { usual, jaw } = all();
  let sum = 1e-9, m = 0;
  for (let r = 1; r < 8 && sum < 1e-6; r++) places()(x, y, z, r, (k) => {
    const w = 1 / ((usual[k * 3] - x) ** 2 + (usual[k * 3 + 1] - y) ** 2 + (usual[k * 3 + 2] - z) ** 2 + 9e-6) ** 1.5;
    sum += w; m += jaw[k] * w;
  });
  return m / sum;
}
