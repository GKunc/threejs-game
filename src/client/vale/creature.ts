import * as THREE from 'three';
import { Action, BLOWS, type PlayerState } from '../../shared/player';
import { seeded } from '../../solo/isles';
import type { BeastKind } from '../../vale/beasts';
import { Masonry, at } from '../masonry';
import { PALETTE } from '../palette';
import { bendLimb } from '../rig';
import { type Job, type Shape, type Weights, blend, both, chain, ellipsoid, limb, polygonise, rough } from '../sdf';
import { onShelf, once, order, putOnShelf } from '../shelf';
import { rod } from '../ships';
import { Bird } from './bird';
import { CALM, IRON, type Mood, Plated, burning, crust, glint, hot, metal, mostly, solid, spike as grown } from './ember';
import { Statue } from './statue';

/** What stands on four legs. The heron and Vorrel are made another way. */
export type Beastly = Exclude<BeastKind, 'heron' | 'saint'> | 'hart' | 'sheep';
type P3 = readonly [number, number, number];

/** The same bones for everything on four legs. */
const B = { Hips: 0, Spine: 1, Chest: 2, Neck: 3, Head: 4, Jaw: 5, Tail: 6, Tip: 7, LegRF: 8, LegLF: 11, LegRB: 14, LegLB: 17 } as const;
const LEGS = [B.LegRF, B.LegLF, B.LegRB, B.LegLB];

/** An animal as a list of joints, and how thick it is round each. Facing -z, standing on y = 0, right side given. */
interface Plan {
  spine: [hips: P3, waist: P3, chest: P3, neck: P3, head: P3, nose: P3];
  /** Radii at the same points. */
  thick: [number, number, number, number, number, number];
  tail: [P3, P3]; tailThick: [number, number];
  front: [P3, P3, P3, P3]; frontThick: [number, number, number, number];
  back: [P3, P3, P3, P3]; backThick: [number, number, number, number];
  extra?: Shape[];
  cell: number;
  color: number; rough: number; metal?: number;
  /** Ground covered in one full stride at a trot, and how high the feet come. */
  stride: number; lift: number;
  tint?: (x: number, y: number, z: number) => readonly [number, number, number];
}

const fur = (dark: number) => (x: number, y: number, z: number) => {
  const k = dark + Math.min(1, Math.max(0, y)) * 0.55 + Math.sin(x * 34 + z * 21) * 0.05 + Math.sin(z * 47 + y * 33) * 0.05;
  return [k, k, k * 1.04] as const;
};
const ears = (at: P3, tip: P3, r: number) => both(limb(at, tip, r, r * 0.25));

const FORMS: Record<Exclude<Beastly, 'alpha'>, Plan> = {
  hound: {
    spine: [[0, 0.74, 0.4], [0, 0.7, 0.05], [0, 0.72, -0.34], [0, 0.88, -0.62], [0, 0.98, -0.8], [0, 0.9, -1.08]],
    thick: [0.13, 0.13, 0.2, 0.12, 0.105, 0.05],
    tail: [[0, 0.78, 0.56], [0, 0.5, 1.02]], tailThick: [0.06, 0.02],
    front: [[0.13, 0.68, -0.4], [0.14, 0.44, -0.28], [0.13, 0.2, -0.34], [0.13, 0.04, -0.4]], frontThick: [0.09, 0.055, 0.035, 0.042],
    back: [[0.11, 0.72, 0.38], [0.13, 0.45, 0.24], [0.12, 0.24, 0.52], [0.12, 0.04, 0.44]], backThick: [0.12, 0.07, 0.035, 0.042],
    extra: [ears([0.06, 1.05, -0.76], [0.1, 1.24, -0.7], 0.035), both(ellipsoid([0.05, 0.94, -0.92], [0.05, 0.05, 0.12])), chain([[0, 0.88, -0.66], [0, 0.93, -0.2], [0, 0.86, 0.3]], [0.07, 0.07, 0.04])],
    cell: 0.032, color: 0x5d5566, rough: 0.95, stride: 1.5, lift: 0.17, tint: fur(0.42),
  },
  fenbull: {
    spine: [[0, 1.32, 0.92], [0, 1.36, 0.2], [0, 1.52, -0.62], [0, 1.36, -1.2], [0, 1.08, -1.62], [0, 0.76, -2.02]],
    thick: [0.46, 0.55, 0.66, 0.42, 0.3, 0.2],
    tail: [[0, 1.34, 1.36], [0, 0.6, 1.6]], tailThick: [0.08, 0.05],
    front: [[0.42, 1.24, -0.72], [0.48, 0.78, -0.56], [0.46, 0.36, -0.64], [0.46, 0.09, -0.7]], frontThick: [0.3, 0.2, 0.14, 0.17],
    back: [[0.34, 1.2, 0.84], [0.42, 0.78, 0.62], [0.4, 0.42, 1.02], [0.4, 0.09, 0.92]], backThick: [0.34, 0.2, 0.13, 0.17],
    extra: [ellipsoid([0, 1.94, -0.55], [0.4, 0.34, 0.6]), both(limb([0.2, 1.26, -1.6], [0.5, 1.4, -1.62], 0.09, 0.06)), chain([[0, 0.95, -1.3], [0, 0.78, -0.8], [0, 0.85, 0.2]], [0.22, 0.3, 0.24], 0.3)],
    cell: 0.075, color: 0x6f7a55, rough: 1, stride: 2.5, lift: 0.26, tint: fur(0.45),
  },
  cinderback: {
    spine: [[0, 1.02, 0.86], [0, 1.16, 0.2], [0, 1.26, -0.52], [0, 1.02, -1.02], [0, 0.82, -1.36], [0, 0.58, -1.86]],
    thick: [0.42, 0.56, 0.6, 0.42, 0.32, 0.15],
    tail: [[0, 1, 1.24], [0, 0.72, 1.5]], tailThick: [0.09, 0.03],
    front: [[0.4, 0.96, -0.6], [0.48, 0.6, -0.42], [0.46, 0.27, -0.52], [0.46, 0.08, -0.66]], frontThick: [0.29, 0.2, 0.14, 0.16],
    back: [[0.34, 0.92, 0.76], [0.42, 0.6, 0.56], [0.4, 0.3, 0.86], [0.4, 0.08, 0.72]], backThick: [0.32, 0.2, 0.12, 0.15],
    extra: [ears([0.2, 1.1, -1.24], [0.34, 1.32, -1.1], 0.08), both(limb([0.1, 0.56, -1.72], [0.22, 0.78, -1.86], 0.05, 0.015))],
    cell: 0.07, color: 0x6d5a72, rough: 1, stride: 2.1, lift: 0.22, tint: fur(0.42),
  },
  // Built round its own face, with everything else following on behind.
  boar: {
    spine: [[0, 1.0, 0.95], [0, 1.14, 0.25], [0, 1.32, -0.5], [0, 1.12, -1.02], [0, 0.9, -1.4], [0, 0.58, -2.0]],
    thick: [0.4, 0.55, 0.66, 0.52, 0.36, 0.17],
    tail: [[0, 1.06, 1.34], [0, 0.72, 1.52]], tailThick: [0.05, 0.02],
    front: [[0.36, 1.0, -0.6], [0.43, 0.62, -0.46], [0.41, 0.28, -0.54], [0.41, 0.07, -0.62]], frontThick: [0.29, 0.18, 0.1, 0.12],
    back: [[0.3, 0.95, 0.84], [0.38, 0.6, 0.64], [0.36, 0.3, 0.94], [0.36, 0.07, 0.82]], backThick: [0.33, 0.17, 0.09, 0.12],
    extra: [ellipsoid([0, 1.74, -0.4], [0.28, 0.32, 0.74]), ears([0.22, 1.16, -1.22], [0.38, 1.42, -1.04], 0.09), ellipsoid([0, 0.58, -2.02], [0.17, 0.15, 0.07])],
    cell: 0.07, color: 0x7d6660, rough: 0.9, stride: 2.2, lift: 0.24, tint: fur(0.42),
  },
  // Too long in the arm and too thin in the middle, and it goes on its knuckles as if it had learned to walk again by itself.
  lantern: {
    spine: [[0, 0.98, 0.52], [0, 1.24, 0.14], [0, 1.72, -0.24], [0, 2.02, -0.5], [0, 2.1, -0.72], [0, 1.96, -0.96]],
    thick: [0.19, 0.17, 0.33, 0.12, 0.17, 0.08],
    tail: [[0, 1, 0.7], [0, 0.7, 0.86]], tailThick: [0.06, 0.02],
    front: [[0.38, 1.78, -0.3], [0.56, 1.14, -0.2], [0.5, 0.42, -0.52], [0.5, 0.07, -0.6]], frontThick: [0.13, 0.085, 0.07, 0.1],
    back: [[0.17, 0.98, 0.5], [0.28, 0.68, 0.12], [0.24, 0.3, 0.46], [0.24, 0.05, 0.28]], backThick: [0.14, 0.09, 0.055, 0.075],
    extra: [both(chain([[0.12, 1.78, -0.42], [0.3, 1.6, -0.42], [0.26, 1.34, -0.12]], [0.05, 0.05, 0.04])), both(limb([0.44, 0.1, -0.62], [0.4, 0.05, -0.84], 0.04, 0.02)), both(limb([0.55, 0.1, -0.62], [0.58, 0.05, -0.84], 0.04, 0.02))],
    cell: 0.042, color: 0x47586a, rough: 0.6, stride: 2.3, lift: 0.3,
    tint: (x, y, z) => { const k = 0.42 + Math.min(1, y * 0.36) + Math.sin(y * 26 + x * 9 + z * 5) * 0.07; return [k * 0.92, k, k * 1.08]; },
  },
  hart: {
    spine: [[0, 1.22, 0.56], [0, 1.18, 0.08], [0, 1.22, -0.44], [0, 1.72, -0.86], [0, 1.98, -1.0], [0, 1.88, -1.3]],
    thick: [0.21, 0.22, 0.25, 0.1, 0.1, 0.055],
    tail: [[0, 1.3, 0.78], [0, 1.14, 0.94]], tailThick: [0.06, 0.025],
    front: [[0.17, 1.1, -0.48], [0.17, 0.76, -0.36], [0.15, 0.36, -0.44], [0.15, 0.05, -0.48]], frontThick: [0.12, 0.062, 0.038, 0.05],
    back: [[0.15, 1.16, 0.56], [0.18, 0.78, 0.36], [0.16, 0.46, 0.7], [0.16, 0.05, 0.58]], backThick: [0.17, 0.075, 0.036, 0.05],
    extra: [ears([0.07, 2.04, -0.96], [0.21, 2.14, -0.88], 0.035), chain([[0, 1.2, -0.6], [0, 1.5, -0.8], [0, 1.78, -0.94]], [0.16, 0.12, 0.085], 0.08)],
    cell: 0.034, color: 0xb98247, rough: 0.34, metal: 0.72, stride: 2.9, lift: 0.36,
    tint: (x, y, z) => {
      // Plates, with a dark seam between each and the next.
      const seam = Math.abs(((z * 4.4 + y * 1.3 + 20) % 1) - 0.5) < 0.045 || Math.abs(x) < 0.008 ? 0.35 : 1;
      const k = seam * (0.74 + Math.min(1, y * 0.5) * 0.36);
      return [k, k * 0.98, k * 0.94];
    },
  },
  sheep: {
    spine: [[0, 0.56, 0.3], [0, 0.6, 0.02], [0, 0.58, -0.26], [0, 0.66, -0.44], [0, 0.7, -0.54], [0, 0.6, -0.72]],
    thick: [0.25, 0.28, 0.25, 0.14, 0.1, 0.055],
    tail: [[0, 0.56, 0.5], [0, 0.44, 0.58]], tailThick: [0.07, 0.04],
    front: [[0.12, 0.44, -0.26], [0.12, 0.3, -0.22], [0.12, 0.16, -0.25], [0.12, 0.03, -0.27]], frontThick: [0.07, 0.04, 0.03, 0.035],
    back: [[0.12, 0.44, 0.28], [0.12, 0.3, 0.22], [0.12, 0.17, 0.32], [0.12, 0.03, 0.28]], backThick: [0.08, 0.045, 0.03, 0.035],
    extra: [ears([0.07, 0.74, -0.52], [0.19, 0.7, -0.5], 0.03)],
    cell: 0.05, color: 0xe6dcc8, rough: 1, stride: 0.9, lift: 0.07,
    tint: (x, y, z) => {
      const face = z < -0.5 || y < 0.3;
      const k = face ? 0.2 : 0.74 + Math.sin(x * 40) * Math.sin(y * 44) * Math.sin(z * 38) * 0.24;
      return [k, k, k];
    },
  },
};
const PLANS: Record<Beastly, Plan> = { ...FORMS, alpha: { ...FORMS.hound, color: 0x4a4048 } };

const mirror = ([x, y, z]: P3): P3 => [-x, y, z];
/** Where every bone starts, in the order of `B`. */
function jointsOf(p: Plan): P3[] {
  const [hips, waist, chest, neck, head] = p.spine;
  const legs = [p.front, p.front.map(mirror), p.back, p.back.map(mirror)].flatMap((l) => l.slice(0, 3)) as P3[];
  const jaw: P3 = [0, head[1] - p.thick[4] * 0.45, head[2] - p.thick[4] * 0.4];
  return [hips, waist, chest, neck, head, jaw, p.tail[0], [0, (p.tail[0][1] + p.tail[1][1]) / 2, (p.tail[0][2] + p.tail[1][2]) / 2], ...legs];
}

/** How much coarser it is from far off. */
const FAR_OFF = 2.4;
/** The body as one skin, each part of it following the bones it's nearest to. */
function* sculpt(p: Plan): Job {
  const [hips, waist, chest, neck, head, nose] = p.spine;
  const jaw: P3 = [0, head[1] - p.thick[4] * 0.62, head[2] - p.thick[4] * 0.3];
  const chin: P3 = [0, nose[1] - p.thick[5] * 1.15, nose[2] + 0.04];
  const leg = (pts: P3[], r: number[]) => both(chain(pts, r, 0.04));
  const k = p.cell * 1.7;
  const body = blend(k,
    chain([hips, waist, chest], [p.thick[0], p.thick[1], p.thick[2]], p.thick[1]),
    chain([chest, neck, head], [p.thick[2] * 0.8, p.thick[3], p.thick[4]], p.thick[3]),
    limb(head, nose, p.thick[4] * 0.86, p.thick[5]),
    limb(jaw, chin, p.thick[4] * 0.42, p.thick[5] * 0.6),
    limb(p.tail[0], p.tail[1], p.tailThick[0], p.tailThick[1]),
    leg(p.front, p.frontThick), leg(p.back, p.backThick), ...(p.extra ?? []),
  );
  const seg: Array<[bone: number, a: P3, b: P3, r: number]> = [
    [B.Hips, p.tail[0], hips, p.thick[0]], [B.Spine, waist, [0, (waist[1] + chest[1]) / 2, (waist[2] + chest[2]) / 2], p.thick[1]], [B.Chest, chest, [0, (chest[1] + neck[1]) / 2, (chest[2] + neck[2]) / 2], p.thick[2]],
    [B.Neck, neck, [0, (neck[1] + head[1]) / 2, (neck[2] + head[2]) / 2], p.thick[3]], [B.Head, head, nose, p.thick[4] * 0.8], [B.Jaw, jaw, chin, p.thick[5] * 0.7],
    [B.Tail, p.tail[0], [0, (p.tail[0][1] + p.tail[1][1]) / 2, (p.tail[0][2] + p.tail[1][2]) / 2], p.tailThick[0]], [B.Tip, [0, (p.tail[0][1] + p.tail[1][1]) / 2, (p.tail[0][2] + p.tail[1][2]) / 2], p.tail[1], p.tailThick[1]],
  ];
  [p.front, p.front.map(mirror), p.back, p.back.map(mirror)].forEach((l, i) => {
    const r = i < 2 ? p.frontThick : p.backThick;
    for (let j = 0; j < 3; j++) seg.push([LEGS[i] + j, l[j], l[j + 1], (r[j] + r[j + 1]) / 2]);
  });
  const weights = (x: number, y: number, z: number): Weights => seg.map(([bone, a, b, r]) => {
    // A leg never pulls on the other side.
    if (bone >= 8 && (bone - 8) % 6 < 3 !== x > 0 && Math.abs(x) > 0.015) return [bone, 0];
    const d = Math.max(0.004, limb(a, b, r * 0.8)(x, y, z) + r * 0.25);
    return [bone, 1 / d ** 4];
  });
  const pad = Math.max(...p.thick) + 0.12;
  const all = [...p.spine, p.tail[1], ...p.front, ...p.back];
  const lo = [0, 1, 2].map((i) => Math.min(...all.map((q) => (i === 0 ? -Math.abs(q[0]) : q[i]))) - pad) as unknown as [number, number, number];
  const hi = [0, 1, 2].map((i) => Math.max(...all.map((q) => (i === 0 ? Math.abs(q[0]) : q[i]))) + pad) as unknown as [number, number, number];
  lo[1] = -0.08;
  hi[1] += 0.42;
  return yield* polygonise(body, lo, hi, p.cell, { weights, tint: p.tint });
}

/** An alpha is a hound with a different coat. */
const bodyKey = (kind: Beastly) => `beast ${kind === 'alpha' ? 'hound' : kind}`;
const BEASTS = ['hart', 'sheep', 'hound', 'lantern', 'boar', 'fenbull', 'cinderback'] as const;
/** The two that are there from the start, and then everything. */
export const TAME = [bodyKey('hart'), bodyKey('sheep')];
const jobs = new Map<Beastly, Job>();
/** Works on the animals a little at a time, unless another thread is doing it. True once they're all there. */
export function prepareBeasts(deadline: number) {
  let coming = false;
  for (const kind of BEASTS) {
    if (onShelf(bodyKey(kind))) continue;
    if (order(bodyKey(kind))) { coming = true; continue; }
    if (!jobs.has(kind)) jobs.set(kind, sculpt(PLANS[kind]));
    const job = jobs.get(kind)!;
    while (performance.now() < deadline) {
      const r = job.next();
      if (r.done) { putOnShelf(bodyKey(kind), r.value); jobs.delete(kind); break; }
    }
    if (!onShelf(bodyKey(kind))) return false;
  }
  return !coming;
}
export function bodyOf(kind: Beastly): THREE.BufferGeometry {
  return once(bodyKey(kind), () => {
    const job = jobs.get(kind) ?? sculpt(PLANS[kind]);
    let r = job.next();
    while (!r.done) r = job.next();
    jobs.delete(kind);
    // How it looks from across a field is part of it.
    rough(r.value, PLANS[kind].cell * FAR_OFF);
    return r.value;
  });
}

type Tail<T extends unknown[]> = T extends [unknown, unknown, ...infer R] ? R : never;
type Trim = Array<[bone: number, geometry: THREE.BufferGeometry, material: THREE.Material, lamp?: boolean]>;
const trims = new Map<Beastly, Trim>();
/** The slag that has grown in them, and whatever else isn't flesh. Given in the animal's own space. */
function trimOf(kind: Beastly): Trim {
  if (trims.has(kind)) return trims.get(kind)!;
  const p = PLANS[kind];
  const rnd = seeded(kind.length * 31 + kind.charCodeAt(0));
  const made: Trim = [];
  const piece = (bone: number, material: THREE.Material, make: (w: Masonry) => void, lamp = false) => {
    const w = new Masonry(kind.length + bone);
    make(w);
    if (!w.empty) made.push([bone, w.build(), material, lamp]);
  };
  const spike = (w: Masonry, ...how: Tail<Parameters<typeof grown>>) => grown(w, rnd, ...how);
  const eyes = (color: THREE.ColorRepresentation, r: number, out = 0.62, up = 0.35) => piece(B.Head, burning, (w) => {
    const [, , , , head, nose] = p.spine;
    for (const s of [-1, 1]) w.add(new THREE.SphereGeometry(r, 6, 5), color, at(s * p.thick[4] * out, head[1] + p.thick[4] * up, head[2] + (nose[2] - head[2]) * 0.42), 0, 0);
  });
  const teeth = (n: number, long: number) => piece(B.Jaw, solid, (w) => {
    const nose = p.spine[5];
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) w.add(new THREE.ConeGeometry(long * 0.24, long, 4), 0xe6ddc4, at(s * p.thick[5] * 0.6, nose[1] - p.thick[5] * 0.6, nose[2] + 0.03 + i * 0.05));
  });

  if (kind === 'hound' || kind === 'alpha') {
    const many = kind === 'alpha' ? 1.7 : 1;
    eyes(hot(2.4), 0.021);
    teeth(4, 0.055);
    for (const [bone, z0, z1, y, h] of [[B.Chest, -0.6, -0.12, 0.92, 0.36], [B.Spine, -0.1, 0.16, 0.86, 0.26], [B.Hips, 0.2, 0.5, 0.84, 0.22], [B.Neck, -0.76, -0.62, 0.98, 0.24]] as const) piece(bone, crust, (w) => {
      for (let i = 0; i < 6 * many; i++) {
        const t = rnd();
        spike(w, (rnd() - 0.5) * 0.18, y, z0 + (z1 - z0) * t, h * (0.6 + rnd() * 0.8) * (many > 1 ? 1.25 : 1), 0.35 + rnd() * 0.5, (rnd() - 0.5) * 1.3);
      }
    });
    if (kind === 'alpha') piece(B.Head, crust, (w) => { for (const s of [-1, 1]) for (let i = 0; i < 3; i++) spike(w, s * 0.06, 1.05, -0.78 + i * 0.05, 0.3 - i * 0.05, 0.7 + i * 0.3, s * -0.5); });
  } else if (kind === 'fenbull') {
    eyes(glint(2, 2), 0.045, 0.66, 0.2);
    // A crown of reeds and drowned branches, grown round something hot.
    piece(B.Head, solid, (w) => {
      for (const s of [-1, 1]) {
        w.add(rod([s * 0.2, 1.3, -1.6], [s * 0.72, 1.5, -1.72], 0.11, 0.08, 6), 0xb9ad8c).add(rod([s * 0.72, 1.5, -1.72], [s * 0.98, 1.95, -1.95], 0.08, 0.05, 6), 0xb9ad8c).add(rod([s * 0.98, 1.95, -1.95], [s * 0.86, 2.36, -2.2], 0.05, 0.01, 6), 0xe0d6b8);
        w.add(rod([s * 0.7, 1.5, -1.72], [s * 0.86, 1.62, -2.12], 0.05, 0.01, 5), 0xe0d6b8);
      }
    });
    piece(B.Chest, solid, (w) => {
      for (let i = 0; i < 46; i++) {
        const a = (rnd() - 0.5) * 2.5;
        const h = 0.5 + rnd() * 0.75;
        w.add(new THREE.ConeGeometry(0.028, h, 3).translate(0, h / 2, 0), rnd() < 0.3 ? 0x8a7a48 : 0x5f7040, at(Math.sin(a) * 0.52, 1.86 + Math.cos(a) * 0.36 - 0.1, -1 + rnd() * 1.1, 0, (rnd() - 0.4) * 0.8, 1, -a * 0.8));
      }
      for (let i = 0; i < 26; i++) {
        const s = i % 2 ? 1 : -1;
        w.add(new THREE.PlaneGeometry(0.14, 0.7 + rnd() * 0.5), 0x46532f, at(s * (0.58 + rnd() * 0.1), 1.05, -1.05 + rnd() * 1.1, Math.PI / 2 + rnd() * 0.4, 0, 1, 0.1 * s), 0.03);
      }
    });
    piece(B.Chest, crust, (w) => { for (let i = 0; i < 9; i++) spike(w, (rnd() - 0.5) * 0.7, 2.05, -0.95 + rnd() * 0.9, 0.5 + rnd() * 0.5, 0.2 + rnd() * 0.5, (rnd() - 0.5)); });
    piece(B.Hips, solid, (w) => { for (let i = 0; i < 18; i++) w.add(new THREE.PlaneGeometry(0.13, 0.6 + rnd() * 0.4), 0x46532f, at((i % 2 ? 1 : -1) * 0.46, 1.05, 0.3 + rnd() * 0.9, Math.PI / 2, 0, 1), 0.03); });
  } else if (kind === 'cinderback') {
    eyes(hot(2.2), 0.036, 0.6, 0.25);
    for (const [bone, z0, z1, y, h] of [[B.Chest, -0.95, -0.15, 1.62, 1.15], [B.Spine, -0.1, 0.42, 1.55, 1], [B.Hips, 0.46, 1.1, 1.3, 0.72]] as const) piece(bone, crust, (w) => {
      for (let i = 0; i < 13; i++) {
        const s = (rnd() - 0.5) * 2;
        spike(w, s * 0.42, y - Math.abs(s) * 0.26, z0 + (z1 - z0) * rnd(), h * (0.55 + rnd() * 0.65), 0.25 + rnd() * 0.45, -s * 0.75, 0.24);
      }
    });
    piece(B.Head, solid, (w) => { for (const s of [-1, 1]) w.add(rod([s * 0.13, 0.56, -1.74], [s * 0.3, 0.86, -1.94], 0.05, 0.01, 6), 0xe6ddc4); });
  } else if (kind === 'boar') {
    eyes(glint(3, 2.6), 0.04, 0.78, 0.42);
    // It has had its face in too many fires: slag from the brow to the snout, cracked like mud, and more on the shoulders.
    const plate = (bone: number, shape: THREE.BufferGeometry, place: THREE.Matrix4) => {
      const held = new THREE.Group();
      new Plated(bone + 90, 0.013, 0.34).put(shape, mostly(0x36302f, [0x4c3b34, 0x252227], 0.4, 0.7, 1.2), place).into(held, solid, crust);
      for (const m of held.children as THREE.Mesh[]) made.push([bone, m.geometry, m.material as THREE.Material]);
    };
    plate(B.Head, new THREE.SphereGeometry(1, 6, 4, Math.PI - 0.25, Math.PI + 0.5, 0.2, 1.95), at(0, 0.88, -1.46, 0, -0.42, [0.5, 0.5, 0.72]));
    for (const s of [-1, 1]) plate(B.Chest, new THREE.SphereGeometry(1, 4, 4, Math.PI + (s > 0 ? 1.75 : -0.35), 1.75, 0.42, 1.5), at(0, 1.26, -0.48, 0, 0, [0.77, 0.8, 0.9]));
    piece(B.Head, solid, (w) => {
      for (const s of [-1, 1]) {
        w.add(rod([s * 0.16, 0.5, -1.74], [s * 0.46, 0.56, -1.98], 0.075, 0.065, 6), 0xd8ccb0).add(rod([s * 0.46, 0.56, -1.98], [s * 0.56, 0.98, -2.12], 0.065, 0.012, 6), 0xefe6cc);
        w.add(rod([s * 0.14, 0.62, -1.6], [s * 0.36, 0.86, -1.8], 0.05, 0.014, 6), 0xd8ccb0);
      }
    });
    // Bristles, and what it has put out, still hanging there.
    piece(B.Chest, solid, (w) => { for (let i = 0; i < 34; i++) { const h = 0.32 + rnd() * 0.42; w.add(new THREE.ConeGeometry(0.035, h, 4).translate(0, h / 2, 0), rnd() < 0.3 ? 0x5a4a44 : 0x241f26, at((rnd() - 0.5) * 0.34, 1.94, -1 + rnd() * 1.05, 0, 0.5 + rnd() * 0.5, 1, (rnd() - 0.5) * 0.9)); } });
    piece(B.Spine, solid, (w) => { for (let i = 0; i < 18; i++) { const h = 0.24 + rnd() * 0.3; w.add(new THREE.ConeGeometry(0.03, h, 4).translate(0, h / 2, 0), 0x241f26, at((rnd() - 0.5) * 0.3, 1.62, 0.05 + rnd() * 0.6, 0, 0.7 + rnd() * 0.4, 1, (rnd() - 0.5) * 0.9)); } });
    piece(B.Chest, metal, (w) => {
      for (const [x, y, z] of [[0.7, 1.3, -0.1], [-0.72, 1.36, 0.02], [0.66, 1.42, 0.24], [-0.62, 1.12, 0.3]]) {
        w.add(rod([x, y + 0.24, z], [x, y, z], 0.012, 0.012, 4), IRON).add(new THREE.ConeGeometry(0.1, 0.1, 6), IRON, at(x, y, z)).add(new THREE.CylinderGeometry(0.075, 0.06, 0.2, 6), 0x2c2c34, at(x, y - 0.15, z)).add(new THREE.CylinderGeometry(0.08, 0.08, 0.025, 6), IRON, at(x, y - 0.26, z));
      }
    });
    piece(B.Hips, crust, (w) => { for (let i = 0; i < 6; i++) spike(w, (rnd() - 0.5) * 0.5, 1.32, 0.55 + rnd() * 0.5, 0.24 + rnd() * 0.3, 0.4 + rnd() * 0.4, (rnd() - 0.5) * 1.2); });
  } else if (kind === 'lantern') {
    // It wears what it was carrying.
    eyes(glint(0, 2.4), 0.034, 0.5, 0.05);
    piece(B.Chest, burning, (w) => w.add(new THREE.DodecahedronGeometry(0.15), hot(1.5), at(0, 1.68, -0.56, 0.2, 0.2), 0.02));
    piece(B.Chest, crust, (w) => {
      for (let i = 0; i < 13; i++) spike(w, (rnd() - 0.5) * 0.4, 1.7 + rnd() * 0.3, -0.3 + rnd() * 0.36, 0.45 + rnd() * 0.7, 0.7 + rnd() * 0.6, (rnd() - 0.5) * 1.3);
      for (let i = 0; i < 6; i++) spike(w, (rnd() - 0.5) * 0.3, 1.62 + rnd() * 0.2, -0.5, 0.18 + rnd() * 0.12, -1.4, (rnd() - 0.5) * 2);
    });
    piece(B.Head, crust, (w) => { for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 2.4; spike(w, Math.sin(a) * 0.13, 2.18, -0.68, 0.34 + Math.cos(a) * 0.3, 0.35, -a * 0.8); } });
    const hang = (w: Masonry, x: number, y: number, z: number, light: boolean) => {
      if (light) return void w.add(new THREE.CylinderGeometry(0.07, 0.055, 0.17, 6), new THREE.Color(0xffc070), at(x, y - 0.48, z), 0, 0);
      w.add(rod([x, y, z], [x, y - 0.32, z], 0.012, 0.012, 4), 0x34344e).add(new THREE.ConeGeometry(0.11, 0.12, 6), 0x34344e, at(x, y - 0.35, z)).add(new THREE.CylinderGeometry(0.085, 0.07, 0.03, 6), 0x34344e, at(x, y - 0.58, z));
    };
    for (const light of [false, true]) {
      piece(B.Chest, light ? burning : metal, (w) => { hang(w, 0.42, 1.7, 0.05, light); hang(w, -0.38, 1.66, 0.12, light); hang(w, 0.1, 1.5, 0.3, light); }, light);
      piece(B.LegRF, light ? burning : metal, (w) => hang(w, 0.6, 1.25, -0.2, light), light);
      piece(B.LegLF + 1, light ? burning : metal, (w) => hang(w, -0.54, 0.8, -0.4, light), light);
    }
  } else if (kind === 'hart') {
    eyes(new THREE.Color(0xffc070), 0.024, 0.66, 0.2);
    piece(B.Head, metal, (w) => {
      for (const s of [-1, 1]) {
        const line: Array<[number, number, number]> = [[s * 0.05, 2.07, -0.98], [s * 0.2, 2.34, -0.86], [s * 0.4, 2.56, -0.88], [s * 0.46, 2.86, -1.02]];
        for (let i = 1; i < 4; i++) w.add(rod(line[i - 1], line[i], 0.034 - i * 0.005, 0.03 - i * 0.005, 6), 0xd9a45c);
        w.add(rod(line[1], [s * 0.22, 2.5, -1.14], 0.022, 0.008, 5), 0xd9a45c).add(rod(line[2], [s * 0.62, 2.72, -0.76], 0.02, 0.008, 5), 0xd9a45c).add(rod(line[2], [s * 0.36, 2.76, -1.12], 0.02, 0.008, 5), 0xd9a45c);
        for (const [x, y, z] of [[s * 0.22, 2.46, -1.14], [s * 0.62, 2.68, -0.76]]) w.add(new THREE.ConeGeometry(0.055, 0.06, 6), 0x34344e, at(x, y - 0.03, z)).add(new THREE.CylinderGeometry(0.045, 0.035, 0.02, 6), 0x34344e, at(x, y - 0.17, z));
      }
      w.add(new THREE.TorusGeometry(0.075, 0.012, 4, 12), 0x5f4431, at(0, 1.92, -1.17, 0, 0.3));
    });
    piece(B.Head, burning, (w) => {
      for (const s of [-1, 1]) for (const [x, y, z] of [[s * 0.22, 2.36, -1.14], [s * 0.62, 2.58, -0.76]]) w.add(new THREE.CylinderGeometry(0.038, 0.032, 0.095, 6), new THREE.Color(0xffb860), at(x, y, z), 0, 0);
    });
    piece(B.Chest, crust, (w) => {
      w.add(new THREE.DodecahedronGeometry(0.085), hot(1), at(0, 1.26, -0.7, 0, 0.25));
      // Brass studs, worn bright.
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) w.add(new THREE.CircleGeometry(0.05, 10), 0xe0b060, at(s * (0.247 - i * 0.004), 1.32 - i * 0.02, -0.5 + i * 0.13, (s * Math.PI) / 2));
    });
    // Saddle and cloth.
    piece(B.Spine, solid, (w) => {
      w.add(new THREE.CylinderGeometry(0.25, 0.27, 0.62, 12, 1, true, -1.9, 3.8).rotateX(Math.PI / 2), 0x7a2f38, at(0, 1.2, 0.06, 0, 0, [1.03, 1, 1]), 0.004);
      w.add(new THREE.CylinderGeometry(0.255, 0.255, 0.05, 12, 1, true, -1.9, 3.8).rotateX(Math.PI / 2), 0xe8b84f, at(0, 1.2, -0.25, 0, 0, [1.04, 1.02, 1])).add(new THREE.CylinderGeometry(0.255, 0.255, 0.05, 12, 1, true, -1.9, 3.8).rotateX(Math.PI / 2), 0xe8b84f, at(0, 1.2, 0.37, 0, 0, [1.06, 1.04, 1]));
      w.add(new THREE.SphereGeometry(0.2, 10, 6), 0x4a3024, at(0, 1.43, 0.06, 0, 0, [0.85, 0.32, 1.35]), 0.004);
      w.add(new THREE.SphereGeometry(0.12, 8, 6), 0x4a3024, at(0, 1.52, 0.3, 0, 0, [1.2, 0.75, 0.4])).add(new THREE.SphereGeometry(0.06, 8, 6), 0x4a3024, at(0, 1.53, -0.18, 0, 0, [0.8, 1.2, 0.8]));
      for (const s of [-1, 1]) w.add(rod([s * 0.23, 1.32, -0.04], [s * 0.3, 0.92, -0.1], 0.014, 0.014, 4), 0x4a3024).add(new THREE.TorusGeometry(0.055, 0.012, 4, 10), 0xd9a45c, at(s * 0.3, 0.86, -0.1));
    });
  }
  trims.set(kind, made);
  return made;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const V = () => new THREE.Vector3();

/** What an animal is doing with itself, beyond walking. Angles are in radians, distances in metres. */
interface Stance { pitch: number; drop: number; neck: number; head: number; jaw: number; paw: number; reach: number; sway: number }
const REST: Stance = { pitch: 0, drop: 0, neck: 0, head: 0, jaw: 0, paw: 0, reach: 0, sway: 0 };

/** One animal's bones, moved about by how fast it's going and what it's doing. */
export class Animal {
  readonly group = new THREE.Group();
  /** Where a rider sits, in the animal's own space. */
  readonly seat = new THREE.Vector3();
  /** Where each foot is, front ones first. */
  readonly feet = [0, 1, 2, 3].map(() => new THREE.Vector3());
  private readonly bones: THREE.Bone[];
  private readonly plan: Plan;
  private readonly joints: P3[];
  private readonly mesh: THREE.SkinnedMesh;
  private readonly near: THREE.BufferGeometry;
  private readonly lamps: THREE.Mesh[] = [];
  private readonly material: THREE.MeshStandardMaterial;
  private readonly now: Stance = { ...REST };
  private phase = Math.random();
  private gait = 0;
  private gallop = 0;
  private lookAt = 0;

  constructor(readonly kind: Beastly) {
    const p = this.plan = PLANS[kind];
    this.joints = jointsOf(p);
    this.bones = this.joints.map(([x, y, z]) => {
      const b = new THREE.Bone();
      b.position.set(x, y, z);
      this.group.add(b);
      return b;
    });
    const skeleton = new THREE.Skeleton(this.bones, this.joints.map(([x, y, z]) => new THREE.Matrix4().makeTranslation(-x, -y, -z)));
    this.material = new THREE.MeshStandardMaterial({ color: p.color, vertexColors: true, roughness: p.rough, metalness: p.metal ?? 0 });
    this.near = bodyOf(kind);
    this.mesh = new THREE.SkinnedMesh(this.near, this.material);
    this.mesh.bind(skeleton, new THREE.Matrix4());
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3.4);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
    for (const [bone, g, material, lamp] of trimOf(kind)) {
      const m = new THREE.Mesh(g, material);
      const [x, y, z] = this.joints[bone];
      m.position.set(-x, -y, -z);
      m.castShadow = material !== burning;
      this.bones[bone].add(m);
      if (lamp) this.lamps.push(m);
    }
  }

  /** The lanterns it carries, for as long as it wants them. */
  light(on: boolean) { for (const m of this.lamps) m.visible = on; }

  afar(far: boolean) { this.mesh.geometry = far ? rough(this.near, this.plan.cell * FAR_OFF) : this.near; }

  /** `slope` is how steeply the ground climbs in front, `air` how far off it the animal is. */
  move(dt: number, t: number, m: { speed: number; turn: number; slope: number; air: number; stance: Stance; quick: number; look?: number; breath: number }) {
    const { bones, joints, plan: p, now } = this;
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    for (const k of Object.keys(now) as Array<keyof Stance>) now[k] += (m.stance[k] - now[k]) * ease(m.quick);
    const top = p.stride * 3.6;
    this.gait += (clamp(m.speed / 1.2, 0, 1) - this.gait) * ease(8);
    this.gallop += (clamp((m.speed - top * 0.62) / (top * 0.35), 0, 1) - this.gallop) * ease(4);
    this.lookAt += ((m.look ?? 0) - this.lookAt) * ease(4);
    const long = p.stride * (0.72 + clamp(m.speed / top, 0, 1.6) * 0.85);
    this.phase = (this.phase + (m.speed / long) * dt) % 1;
    const wave = this.phase * Math.PI * 2;
    const g = this.gait;
    const run = this.gallop;
    const size = joints[B.Chest][1];
    const breath = Math.sin(t * m.breath) * (1 - g * 0.7);

    // The body: it bobs twice a stride at a trot, and rocks once a stride at a gallop.
    const bob = lerp(Math.cos(wave * 2) * 0.022, Math.sin(wave) * 0.07, run) * g * size;
    const rock = Math.cos(wave) * 0.12 * run * g;
    const pitch = m.slope * 0.85 + rock + now.pitch;
    const middle = v1.set(0, 0, 0).add(v2.set(...(joints[B.Spine] as [number, number, number])));
    middle.y += bob - now.drop * size + breath * 0.008 * size;
    bodyQ.setFromEuler(euler.set(pitch, clamp(m.turn * 0.2, -0.3, 0.3) + now.sway, clamp(m.turn * -0.07, -0.16, 0.16), 'YXZ'));
    const flex = rock * 0.9;
    hipsQ.copy(bodyQ).multiply(pitchQ(-flex * 0.8));
    chestQ.copy(bodyQ).multiply(pitchQ(flex * 0.6));
    const from = (a: number, b: number, q: THREE.Quaternion, to: THREE.Vector3) => to.set(joints[a][0] - joints[b][0], joints[a][1] - joints[b][1], joints[a][2] - joints[b][2]).applyQuaternion(q);
    place(bones[B.Spine], middle, bodyQ);
    const hips = from(B.Hips, B.Spine, hipsQ, v3).add(middle);
    place(bones[B.Hips], hips, hipsQ);
    const chest = from(B.Chest, B.Spine, chestQ, v4).add(middle);
    place(bones[B.Chest], chest, chestQ);
    this.seat.set(0, 0.36, 0).applyQuaternion(bodyQ).add(middle);

    // The neck keeps the head level while the body does what it likes.
    neckQ.copy(chestQ).slerp(levelQ.setFromEuler(euler.set(pitch * 0.25, 0, 0)), 0.6).multiply(yawQ(clamp(m.turn * 0.35 + this.lookAt * 0.5, -0.7, 0.7))).multiply(pitchQ(now.neck + breath * 0.02 - run * g * 0.22 + Math.cos(wave + 0.6) * 0.07 * g));
    const neck = from(B.Neck, B.Chest, q1.copy(chestQ).slerp(neckQ, 0.5), v5).add(chest);
    place(bones[B.Neck], neck, neckQ);
    const head = from(B.Head, B.Neck, neckQ, v6).add(neck);
    headQ.copy(neckQ).multiply(yawQ(this.lookAt * 0.5)).multiply(pitchQ(now.head - now.neck * 0.45 + run * g * 0.14 + Math.sin(t * 0.9 + this.phase) * 0.03 * (1 - g)));
    place(bones[B.Head], head, headQ);
    place(bones[B.Jaw], from(B.Jaw, B.Head, headQ, v7).add(head), jawQ.copy(headQ).multiply(pitchQ(now.jaw)));
    const wag = Math.sin(t * 1.7) * 0.16 * (1 - g) + Math.sin(wave) * 0.12 * g;
    tailQ.copy(hipsQ).multiply(yawQ(wag)).multiply(pitchQ(run * 0.7 + m.air * 0.4));
    const tail = from(B.Tail, B.Hips, hipsQ, v7).add(hips);
    place(bones[B.Tail], tail, tailQ);
    place(bones[B.Tip], from(B.Tip, B.Tail, tailQ, v8).add(tail), q1.copy(tailQ).multiply(yawQ(wag * 0.8)).multiply(pitchQ(run * 0.3)));

    // Legs. Diagonal pairs at a trot; at a gallop the back pair, then the front.
    const trot = [0, 0.5, 0.5, 0];
    const bound = [0.52, 0.62, 0, 0.1];
    LEGS.forEach((bone, i) => {
      const fore = i < 2;
      const s = i % 2 ? -1 : 1;
      const at = fore ? p.front : p.back;
      const [a, b, c, d] = at.map((q) => v9.clone().set(q[0] * s, q[1], q[2]));
      const phase = (this.phase + lerp(trot[i], bound[i], run)) % 1;
      // The faster they go, the sooner a foot has to leave the ground again, or it would be dragged along it.
      const duty = Math.min(lerp(0.58, 0.34, clamp(m.speed / top, 0, 1)), (size * 1.24) / long);
      const half = long * duty * 0.5;
      let travel: number;
      let lift = 0;
      let fold = 0;
      if (phase < duty) travel = lerp(-half, half, phase / duty);
      else {
        const u = (phase - duty) / (1 - duty);
        travel = lerp(half, -half, smooth(u));
        lift = Math.sin(u * Math.PI) * p.lift * lerp(0.6, 1.15, clamp(m.speed / top, 0, 1));
        fold = Math.sin(Math.min(1, u * 1.3) * Math.PI);
      }
      const foot = d.clone();
      foot.z += travel * g;
      foot.y += lift * g - foot.z * Math.tan(m.slope);
      // Off the ground everything is drawn up, front legs forward and back legs trailing.
      foot.lerp(v10.set(d.x, size * (fore ? 0.42 : 0.4), d.z + (fore ? -0.34 : 0.42) * size), m.air);
      if (fore) {
        // A blow with the paw: up and out, then down.
        const mine = s > 0 ? now.paw : now.paw * (now.reach > 0.4 ? 1 : 0.12);
        foot.y += mine * size * 0.72;
        foot.z -= Math.max(mine, 0) * size * 0.34 + now.reach * size * 0.12;
      }
      const base = fore ? chest : hips;
      const [home, turn] = fore ? [joints[B.Chest], chestQ] : [joints[B.Hips], hipsQ];
      const root = v11.set(a.x - home[0], a.y - home[1], a.z - home[2]).applyQuaternion(turn).add(base);
      const [ab, bc, cd] = [a.distanceTo(b), b.distanceTo(c), c.distanceTo(d)];
      // The last part of the leg leans with the stride and folds up behind on the way through.
      const lean = Math.atan2(c.z - d.z, c.y - d.y) + (travel / Math.max(half, 0.01)) * 0.3 * g * (fore ? 0.7 : 0.5) + fold * g * (fore ? 1.15 : 0.55) + m.air * 0.7;
      const low = v12.set(foot.x, foot.y + Math.cos(lean) * cd, foot.z + Math.sin(lean) * cd);
      const pole = v13.set(0, 0, 0).copy(b).sub(v14.copy(a).lerp(c, 0.5));
      pole.x = s * 0.05;
      const bent = bendLimb(root, low, ab, bc, pole);
      this.feet[i].copy(foot).sub(low).add(bent.end);
      const dir = (from_: THREE.Vector3, to: THREE.Vector3) => v14.copy(to).sub(from_).normalize();
      const out = v15.copy(pole).normalize();
      const u = dir(a, b);
      place(bones[bone], root, bent.upper(u.x, u.y, u.z, out.x, out.y, out.z));
      const l = dir(b, c);
      place(bones[bone + 1], bent.mid, bent.lower(l.x, l.y, l.z, out.x, out.y, out.z));
      const was = dir(c, d).clone();
      place(bones[bone + 2], bent.end, footQ.setFromUnitVectors(was, v14.copy(foot).sub(bent.end).normalize()));
    });
  }

  dispose() {
    this.material.dispose();
    this.mesh.skeleton.dispose();
  }
}

const [v1, v2, v3, v4, v5, v6, v7, v8, v9, v10, v11, v12, v13, v14, v15] = Array.from({ length: 15 }, V);
const [q1, bodyQ, hipsQ, chestQ, neckQ, headQ, jawQ, tailQ, levelQ, footQ, pitched, yawed] = Array.from({ length: 12 }, () => new THREE.Quaternion());
const euler = new THREE.Euler();
const pitchQ = (a: number) => pitched.set(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
const yawQ = (a: number) => yawed.set(0, Math.sin(a / 2), 0, Math.cos(a / 2));
function place(bone: THREE.Bone, to: THREE.Vector3, turn: THREE.Quaternion) {
  bone.position.copy(to);
  bone.quaternion.copy(turn);
}

const st = (s: Partial<Stance>): Stance => ({ ...REST, ...s });
/** How each blow looks: gathering, landing, and getting over it. */
const BLOW_STANCES: Record<number, [Stance, Stance, Stance]> = {
  [Action.Bite]: [st({ pitch: -0.1, drop: 0.12, neck: 0.35, head: -0.3, jaw: -0.75 }), st({ pitch: -0.05, neck: -0.55, head: 0.2, jaw: -0.1 }), st({ neck: -0.2 })],
  [Action.Pounce]: [st({ pitch: -0.22, drop: 0.3, neck: -0.2, head: 0.2, jaw: -0.4 }), st({ pitch: 0.16, neck: -0.1, jaw: -0.75, paw: 0.35, reach: 1 }), st({ pitch: -0.2, drop: 0.2 })],
  [Action.Swipe]: [st({ pitch: 0.16, neck: 0.15, jaw: -0.35, paw: 1.05, sway: -0.42 }), st({ pitch: -0.1, neck: -0.2, jaw: -0.5, paw: 0.2, sway: 0.62 }), st({ sway: 0.3, drop: 0.06 })],
  [Action.Slam]: [st({ pitch: 0.72, drop: -0.24, neck: 0.1, head: -0.3, jaw: -0.6, paw: 1.1, reach: 1 }), st({ pitch: -0.24, drop: 0.24, neck: -0.45, jaw: -0.3 }), st({ pitch: -0.12, drop: 0.16, neck: -0.2 })],
  [Action.Charge]: [st({ pitch: -0.1, drop: 0.14, neck: -0.45, head: -0.25, paw: 0.24 }), st({ pitch: -0.08, drop: 0.08, neck: -0.62, head: -0.3 }), st({ neck: -0.1, drop: 0.05 })],
};
/** Quake is a slam with the whole body behind it, and Dive a leap that comes down where it likes. */
BLOW_STANCES[Action.Quake] = [st({ pitch: 0.86, drop: -0.3, neck: 0.35, head: -0.4, jaw: -0.8, paw: 1.25, reach: 1 }), st({ pitch: -0.34, drop: 0.4, neck: -0.5, jaw: -0.3 }), st({ pitch: -0.2, drop: 0.3, neck: -0.3 })];
BLOW_STANCES[Action.Dive] = [st({ pitch: -0.12, drop: 0.46, neck: 0.3, head: -0.1, jaw: -0.3 }), st({ pitch: 0.24, neck: -0.2, jaw: -0.85, paw: 0.8, reach: 1 }), st({ pitch: -0.26, drop: 0.36, neck: -0.2 })];
/** The boar does with its head what the rest do with a paw. */
const TUSKS: typeof BLOW_STANCES = {
  [Action.Swipe]: [st({ pitch: -0.12, drop: 0.06, neck: -0.42, head: -0.1, sway: -0.5 }), st({ pitch: 0.1, neck: 0.5, head: 0.1, jaw: -0.4, sway: 0.62 }), st({ neck: 0.1, sway: 0.2 })],
  [Action.Charge]: [st({ pitch: 0.02, drop: 0.12, neck: -0.12, head: -0.22, paw: 0.42 }), st({ pitch: 0.02, drop: 0.04, neck: -0.16, head: -0.24 }), st({ neck: -0.1, drop: 0.05 })],
};
const STUNNED = st({ pitch: -0.24, drop: 0.32, neck: -0.62, head: -0.1, jaw: -0.3 });
const KNELT = st({ pitch: -0.34, drop: 0.44, neck: -0.5, head: -0.35 });

/** One of the vale's animals, in the place of a fighter. */
export class Creature {
  readonly root = new THREE.Group();
  readonly light: THREE.PointLight;
  readonly trail = new THREE.Object3D();
  readonly tip = V();
  state!: PlayerState;
  armed = true;
  /** On its knees, with nothing left. */
  down = false;
  readonly look = -1;
  /** How it feels about you. */
  mood: Mood = CALM;
  private readonly body: Animal | Bird | Statue;
  private readonly tag: THREE.Sprite;
  private readonly canvas = document.createElement('canvas');
  private taggedHp = -1;
  private lastYaw = 0;
  private turn = 0;
  private air = 0;
  private far = false;
  private hurt = 0;
  private readonly tall: boolean;

  /** From the ground to where you'd look it in the eye. */
  readonly height: number;

  constructor(readonly name: string, readonly color: number, readonly kind: BeastKind, private readonly size: number) {
    this.tall = kind !== 'hound' && kind !== 'alpha';
    this.height = { hound: 1.1, alpha: 1.1, fenbull: 2, cinderback: 1.9, lantern: 2.3, boar: 1.6, heron: 3.3, saint: 3.9 }[kind] * size;
    this.body = kind === 'heron' ? new Bird() : kind === 'saint' ? new Statue() : new Animal(kind);
    this.body.group.scale.setScalar(size);
    this.root.add(this.body.group);
    this.light = new THREE.PointLight(PALETTE[color].glow, kind === 'hound' ? 2.5 : 7, kind === 'hound' ? 5 : 9, 1.6);
    this.light.position.set(0, kind === 'hound' ? size : Math.max(1.9 * size, this.height * 0.7), kind === 'heron' ? -1.9 : 0);
    // Hers hangs over her head: any lower and it burns a white hole in her own armour.
    if (kind === 'saint') {
      [this.light.distance, this.light.decay] = [16, 1.3];
      this.light.position.set(0, this.height * 1.3, -0.5);
    }
    this.root.add(this.light);
    this.canvas.width = 512;
    this.canvas.height = 128;
    const map = new THREE.CanvasTexture(this.canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, fog: false }));
    this.tag.scale.set(2.2, 0.55, 1);
    this.tag.position.y = this.height + 0.9;
    this.root.add(this.tag);
  }

  get base() { return this.tip; }

  seenFrom(distance: number) {
    this.body.group.visible = distance < 190;
    this.tag.visible = distance < 34 && this.state?.maxHp < 170;
    const far = distance > (this.far ? 24 : 28);
    if (far === this.far) return;
    this.far = far;
    this.body.afar(far);
  }

  update(p: PlayerState, dt: number, t: number) {
    this.state = p;
    const alive = p.action !== Action.Dead;
    this.root.visible = alive;
    if (!alive) return;
    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.y = p.yaw;
    const turned = Math.atan2(Math.sin(p.yaw - this.lastYaw), Math.cos(p.yaw - this.lastYaw)) / Math.max(dt, 0.001);
    this.lastYaw = p.yaw;
    this.turn += (clamp(turned, -3, 3) - this.turn) * (1 - Math.exp(-6 * dt));
    this.air += ((p.grounded ? 0 : 1) - this.air) * (1 - Math.exp(-(p.grounded ? 20 : 12) * dt));
    const speed = Math.hypot(p.vx, p.vz) / this.size;
    const pace = p.grounded ? Math.max(speed, Math.abs(this.turn) * 0.35) : speed;
    if (this.body instanceof Animal) {
      const { stance, quick } = this.stanceOf(p);
      this.body.move(dt, t + p.id, { speed: pace, turn: this.turn, slope: 0, air: this.air, stance, quick, breath: this.down ? 3.4 : 2.1 });
      if (this.kind === 'lantern') this.body.light(this.mood.phase === 0 || (this.down && Math.sin(t * 23) > 0.6));
    } else this.body.act(p, dt, t, this.mood, { speed: pace, turn: this.turn, air: this.air });
    if (Math.round(p.hp) !== this.taggedHp) {
      if (this.taggedHp > p.hp) this.hurt = 1;
      this.drawTag(Math.round(p.hp), p.maxHp);
    }
    this.hurt *= Math.exp(-6 * dt);
    this.body.group.position.set((Math.random() - 0.5) * this.hurt * 0.09, 0, (Math.random() - 0.5) * this.hurt * 0.09);
    this.light.intensity = this.down ? 5 + Math.sin(t * 2.4) * 3
      : this.kind === 'saint' ? (this.mood.awake ? 15 + this.mood.phase * 8 : 2.5)
      : this.kind === 'heron' ? 2.6
      : this.kind === 'lantern' && this.mood.phase > 0 ? 2.2 : this.tall ? 5 : 1.5;
    this.tip.set(p.x, p.y + 1, p.z);
  }

  private stanceOf(p: PlayerState): { stance: Stance; quick: number } {
    if (this.down) return { stance: KNELT, quick: 3 };
    if (p.action === Action.Stun) return { stance: STUNNED, quick: 7 };
    const blow = BLOWS[p.action];
    const three = (this.kind === 'boar' && TUSKS[p.action]) || BLOW_STANCES[p.action];
    if (!blow || !three) return { stance: REST, quick: 7 };
    if (p.actionT < blow.windup) return { stance: three[0], quick: blow.heavy ? 6 : 9 };
    if (p.action === Action.Dive && !p.grounded) return { stance: three[1], quick: 12 };
    if (p.actionT < blow.windup + blow.active) return { stance: three[1], quick: 30 };
    return { stance: three[2], quick: 8 };
  }

  private drawTag(hp: number, max: number) {
    this.taggedHp = hp;
    const g = this.canvas.getContext('2d')!;
    g.clearRect(0, 0, 512, 128);
    g.font = '600 46px Grenze, Georgia, serif';
    g.textAlign = 'center';
    g.lineJoin = 'round';
    g.lineWidth = 9;
    g.strokeStyle = 'rgba(22,26,51,0.85)';
    g.strokeText(this.name, 256, 62, 500);
    g.fillStyle = '#f5ead4';
    g.fillText(this.name, 256, 62, 500);
    g.fillStyle = '#161a33';
    g.fillRect(146, 84, 220, 20);
    g.fillStyle = PALETTE[this.color].tint;
    g.fillRect(150, 88, 212 * Math.max(0, hp / max), 12);
    this.tag.material.map!.needsUpdate = true;
  }

  dispose() {
    this.root.removeFromParent();
    this.light.dispose();
    this.body.dispose();
    this.tag.material.map?.dispose();
    this.tag.material.dispose();
  }
}

export const IDLE = REST;
export const GRAZING = st({ pitch: -0.06, neck: -1.15, head: 0.1 });
