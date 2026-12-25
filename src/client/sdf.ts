import * as THREE from 'three';

/**
 * Organic shapes from code. A shape is a function giving the distance to its surface (negative
 * inside); simple shapes blend smoothly into each other, then `polygonise` wraps them in a mesh.
 */
/** Bodies are sculpted with their arms straight out, this high up. */
export const ARM_Y = 1.45;

export type Shape = (x: number, y: number, z: number) => number;
type P3 = readonly [number, number, number];

export const ellipsoid = (c: P3, r: P3): Shape => {
  const m = Math.min(r[0], r[1], r[2]);
  return (x, y, z) => {
    const px = (x - c[0]) / r[0];
    const py = (y - c[1]) / r[1];
    const pz = (z - c[2]) / r[2];
    const k0 = Math.sqrt(px * px + py * py + pz * pz);
    const k1 = Math.sqrt((px / r[0]) ** 2 + (py / r[1]) ** 2 + (pz / r[2]) ** 2);
    return k1 < 1e-6 ? -m : (k0 * (k0 - 1)) / k1;
  };
};

export const ball = (c: P3, r: number): Shape => (x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r;

/** A limb: a rounded stick whose thickness changes from `ra` to `rb`. */
export const limb = (a: P3, b: P3, ra: number, rb = ra): Shape => {
  const bx = b[0] - a[0];
  const by = b[1] - a[1];
  const bz = b[2] - a[2];
  const l2 = bx * bx + by * by + bz * bz || 1;
  return (x, y, z) => {
    const px = x - a[0];
    const py = y - a[1];
    const pz = z - a[2];
    const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / l2));
    return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
  };
};

export const chain = (points: P3[], radii: number[], k = 0.006): Shape =>
  blend(k, ...points.slice(1).map((p, i) => limb(points[i], p, radii[i], radii[i + 1])));

export const slab = (c: P3, half: P3, round: number): Shape => (x, y, z) => {
  const dx = Math.abs(x - c[0]) - half[0] + round;
  const dy = Math.abs(y - c[1]) - half[1] + round;
  const dz = Math.abs(z - c[2]) - half[2] + round;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dy, dz), 0) - round;
};

export const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

export const blend = (k: number, ...shapes: Shape[]): Shape => (x, y, z) => {
  let d = shapes[0](x, y, z);
  for (let i = 1; i < shapes.length; i++) d = smin(d, shapes[i](x, y, z), k);
  return d;
};
export const carve = (k: number, from: Shape, ...cuts: Shape[]): Shape => (x, y, z) => {
  let d = from(x, y, z);
  for (const c of cuts) d = smax(d, -c(x, y, z), k);
  return d;
};
/** The same shape on both sides of the body. */
export const both = (s: Shape): Shape => (x, y, z) => s(Math.abs(x), y, z);

export type Weights = Array<[bone: number, weight: number]>;
export interface Skin {
  weights: (x: number, y: number, z: number) => Weights;
  /** Multiplies the material colour at a point: lips, blush, shadow. */
  tint?: (x: number, y: number, z: number) => readonly [number, number, number];
}

/** Phones get a coarser mesh. Set before anything is built. */
export const detail = { coarseness: 1 };

/** Unfinished work. Each step takes a millisecond or so; the last one hands over the result. */
export type Job = Generator<void, THREE.BufferGeometry>;

/** Naive surface nets: one vertex per cell the surface passes through, pulled exactly onto it. */
export function* polygonise(f: Shape, min: P3, max: P3, size: number, skin: Skin): Job {
  const cell = size * detail.coarseness;
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / cell) + 1);
  const [nx, ny, nz] = n;
  const v = new Float32Array(nx * ny * nz).fill(1);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);

  // Look at coarse blocks first; most are nowhere near the surface and can be skipped.
  const B = 5;
  const reach = Math.sqrt(3) * B * 0.5 * cell * 1.35 + cell;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) {
    yield;
    for (let i = 0; i < nx; i += B) {
      const c = f(min[0] + (i + B / 2) * cell, min[1] + (j + B / 2) * cell, min[2] + (k + B / 2) * cell);
      const far = Math.abs(c) > reach;
      for (let kk = k; kk < Math.min(k + B, nz); kk++) for (let jj = j; jj < Math.min(j + B, ny); jj++) for (let ii = i; ii < Math.min(i + B, nx); ii++) {
        v[at(ii, jj, kk)] = far ? c : f(min[0] + ii * cell, min[1] + jj * cell, min[2] + kk * cell);
      }
    }
  }

  const index = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const si: number[] = [];
  const sw: number[] = [];
  const e = cell * 0.35;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    if (i === 0 && j % 8 === 0) yield;
    let inside = 0;
    for (let c = 0; c < 8; c++) if (v[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))] < 0) inside++;
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, hits = 0;
    for (let c = 0; c < 8; c++) for (let a = 0; a < 3; a++) {
      if (c & (1 << a)) continue;
      const d = c | (1 << a);
      const va = v[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
      const vb = v[at(i + (d & 1), j + ((d >> 1) & 1), k + (d >> 2))];
      if (va < 0 === vb < 0) continue;
      const t = va / (va - vb);
      sx += (c & 1) + (a === 0 ? t : 0);
      sy += ((c >> 1) & 1) + (a === 1 ? t : 0);
      sz += (c >> 2) + (a === 2 ? t : 0);
      hits++;
    }
    let x = min[0] + (i + sx / hits) * cell;
    let y = min[1] + (j + sy / hits) * cell;
    let z = min[2] + (k + sz / hits) * cell;
    // Four samples at the corners of a tetrahedron give both the slope and the distance.
    const a = f(x + e, y - e, z - e);
    const b = f(x - e, y - e, z + e);
    const c = f(x - e, y + e, z - e);
    const d = f(x + e, y + e, z + e);
    let gx = a - b - c + d;
    let gy = -a - b + c + d;
    let gz = -a + b - c + d;
    const g = Math.hypot(gx, gy, gz) || 1;
    gx /= g; gy /= g; gz /= g;
    const off = Math.max(-cell, Math.min(cell, (a + b + c + d) / 4));
    x -= gx * off; y -= gy * off; z -= gz * off;
    index[at(i, j, k)] = pos.length / 3;
    pos.push(x, y, z);
    nor.push(gx, gy, gz);
    // Creases catch less light: compare how far we moved with how far away the surface got.
    let ao = 1;
    for (const h of [0.012, 0.04]) ao -= (Math.max(0, h - f(x + gx * h, y + gy * h, z + gz * h)) / h) * 0.42;
    ao = Math.max(0.35, ao);
    const t = skin.tint?.(x, y, z) ?? [1, 1, 1];
    col.push(t[0] * ao, t[1] * ao, t[2] * ao);
    pushWeights(skin.weights(x, y, z), si, sw);
  }

  const tris: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) tris.push(a, c, b, a, d, c); else tris.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const here = v[at(i, j, k)] < 0;
    if (here !== v[at(i + 1, j, k)] < 0) quad(index[at(i, j - 1, k - 1)], index[at(i, j, k - 1)], index[at(i, j, k)], index[at(i, j - 1, k)], !here);
    if (here !== v[at(i, j + 1, k)] < 0) quad(index[at(i - 1, j, k - 1)], index[at(i - 1, j, k)], index[at(i, j, k)], index[at(i, j, k - 1)], !here);
    if (here !== v[at(i, j, k + 1)] < 0) quad(index[at(i - 1, j - 1, k)], index[at(i, j - 1, k)], index[at(i, j, k)], index[at(i - 1, j, k)], !here);
  }
  return skinned(pos, nor, col, si, sw, tris);
}

const roughs = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** Says what to show of something far away, for what falls apart when it's simplified. */
export const roughly = (g: THREE.BufferGeometry, far: THREE.BufferGeometry) => { roughs.set(g, far); return g; };
/** The same surface for somebody far away: points closer together than `cell` are treated as one, and what's left flat is dropped. */
export const farOf = (g: THREE.BufferGeometry) => roughs.get(g);
export function rough(g: THREE.BufferGeometry, cell = 0.036) {
  const known = roughs.get(g);
  if (known) return known;
  const pos = g.attributes.position;
  const first = new Map<number, number>();
  const stand = new Uint32Array(pos.count);
  const n = (v: number) => Math.round(v / cell) + 128;
  for (let i = 0; i < pos.count; i++) {
    const key = n(pos.getX(i)) + 512 * (n(pos.getY(i)) + 512 * n(pos.getZ(i)));
    const f = first.get(key);
    if (f === undefined) first.set(key, i);
    stand[i] = f ?? i;
  }
  const index = g.index;
  const out: number[] = [];
  for (let i = 0; i < (index ? index.count : pos.count); i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => stand[index ? index.getX(i + k) : i + k]);
    if (a !== b && b !== c && a !== c) out.push(a, b, c);
  }
  const far = new THREE.BufferGeometry();
  for (const name in g.attributes) far.setAttribute(name, g.attributes[name]);
  far.setIndex(out);
  roughs.set(g, far);
  return far;
}

const LAYOUT = [['position', 3], ['normal', 3], ['color', 3], ['skinIndex', 4], ['skinWeight', 4], ['trim', 3]] as const;
/**
 * Several shapes in one, so that they're drawn in one go. Every point of it knows which of them it's from, by `part`.
 * The first group is the part of it that throws a shadow, which is the first so many shapes.
 */
export function joined(shapes: THREE.BufferGeometry[], shades: number) {
  const g = new THREE.BufferGeometry();
  const index = new Uint32Array(shapes.reduce((n, s) => n + s.index!.count, 0));
  let points = 0, corners = 0;
  // Where each point goes. Whatever no triangle uses is left behind.
  const places = shapes.map((s, i) => {
    const to = new Int32Array(s.attributes.position.count).fill(-1);
    for (const v of s.index!.array) index[corners++] = to[v] < 0 ? to[v] = points++ : to[v];
    if (i === shades - 1) g.addGroup(0, corners);
    return to;
  });
  const each = (size: number, from: (i: number) => ArrayLike<number> | undefined, out: Float32Array | Uint16Array) => {
    places.forEach((to, i) => {
      const a = from(i);
      if (a) for (let v = 0; v < to.length; v++) if (to[v] >= 0) for (let c = 0; c < size; c++) out[to[v] * size + c] = a[v * size + c];
    });
    return new THREE.BufferAttribute(out, size);
  };
  for (const [name, size] of LAYOUT) g.setAttribute(name, each(size, (i) => shapes[i].attributes[name]?.array, new (name === 'skinIndex' ? Uint16Array : Float32Array)(points * size)));
  g.setAttribute('part', each(1, (i) => new Float32Array(places[i].length).fill(i), new Float32Array(points)));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

export function pushWeights(w: Weights, si: number[], sw: number[]) {
  const top = w.filter((e) => e[1] > 0.001).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0) || 1;
  for (let i = 0; i < 4; i++) {
    si.push(top[i]?.[0] ?? 0);
    sw.push((top[i]?.[1] ?? 0) / sum);
  }
}

export function skinned(pos: number[], nor: number[] | null, col: number[], si: number[], sw: number[], tris: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(tris);
  if (nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  else g.computeVertexNormals();
  return g;
}
