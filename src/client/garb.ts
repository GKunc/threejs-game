import * as THREE from 'three';
import { Bone, COLLAR, type Piece, armWeights, bodyWeights, collarAt, piece, torso } from './human';
import type { V3 } from './locks';
import { Masonry, at } from './masonry';
import { once } from './shelf';
import { ARM_Y, type Weights, blend, both, limb, polygonise, pushWeights, skinned, smax } from './sdf';

/*
 * What goes over the plain robe: cloaks, capes, and the quilting that Edda Voss sews in. Everything hangs from the same bones as the robe.
 */

/** How somebody's things are put on them. */
export interface Fitting {
  wear(what: THREE.BufferGeometry | Piece, m: THREE.Material, shadow?: boolean): THREE.Object3D;
  cloth(color: THREE.ColorRepresentation, roughness?: number, extra?: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial;
  /** Keeps the legs from coming through. */
  overLegs(m: THREE.Material, gap: number): void;
  glow(): THREE.Material;
  /** The colour of their blade, as cloth. */
  dye: THREE.Color;
}

interface Cut {
  /** The height of the hem, how far it stands out by then, and how deep the folds are. */
  hem: number; flare: number; folds: number;
  /** Reed-edged: strips of different lengths. */
  ragged?: boolean;
  /** How far down it has been torn: below that, it's in strips that fly about on their own. */
  torn?: number;
  main: number;
  /** Bands of another colour, from and to as a share of the way down. */
  bands?: Array<[from: number, to: number, color: number]>;
}
/** The colour of the robe under each, and the cut of what goes over it. Without a wool it's whatever they had on. */
const GARBS: Record<string, { wool?: number; cloak?: Cut; cape?: Cut }> = {
  // White, because it's dyed after it's cut: every monk's is a different blue.
  novice: {
    cloak: { hem: 0.3, flare: 1.2, folds: 1.35, torn: 0.6, main: 0xffffff },
    cape: { hem: 1.37, flare: 0.94, folds: 0.6, main: 0xe4e4e4, bands: [[0.9, 1, 0xffd58a]] },
  },
  marsh: { wool: 0x7a7654, cloak: { hem: 0.5, flare: 1.05, folds: 1.3, ragged: true, main: 0x64784f } },
  ferry: {
    wool: 0x8f9298,
    cloak: { hem: 0.62, flare: 0.9, folds: 0.8, main: 0x5f7a9a, bands: [[0.93, 1, 0xd9c7a0]] },
    cape: { hem: 1.27, flare: 1, folds: 0.55, main: 0x6d89a9, bands: [[0.86, 1, 0xd9c7a0]] },
  },
  // Nobody but the pedlar has this one, and most of it is pack.
  pedlar: { wool: 0x7a6248, cape: { hem: 1.3, flare: 0.95, folds: 0.6, main: 0x5d6f4c } },
  pilgrim: { wool: 0xd9ceb8, cloak: { hem: 0.4, flare: 1.1, folds: 1.1, main: 0xe6dcc6 }, cape: { hem: 1.36, flare: 0.86, folds: 0.4, main: 0xd8ccb2 } },
  ember: { wool: 0x37323a, cloak: { hem: 0.44, flare: 1.15, folds: 1.25, main: 0x2e2931, bands: [[0.95, 1, 0x140f12]] }, cape: { hem: 1.38, flare: 0.92, folds: 0.6, main: 0x38323c } },
};
export const woolOf = (garb: string | undefined, wool: number) => GARBS[garb ?? '']?.wool ?? wool;
export const isCloaked = (garb: string | undefined) => !!garb && !!GARBS[garb]?.cloak;

const ease = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const NECK = 1.532;
/** Where a cloak is, going round from the right side over the back to the left, and from the collar down. */
function cloakAt(cut: Cut, a: number, v: number, out = 0): [number, number, number] {
  const over = ease(0, 0.13, v);
  const fold = (Math.sin(a * 9 + 0.5) * 0.6 + Math.sin(a * 15 + 2.3) * 0.4) * cut.folds * ease(0.1, 0.9, v);
  const rx = 0.09 + 0.103 * over + v * 0.13 * cut.flare + fold * 0.012 + out;
  const rz = 0.1 + 0.035 * over + v * 0.17 * cut.flare + fold * 0.03 + out;
  // The shoulders slope, so the edge sits lower at the sides than in the middle of the back.
  return [Math.cos(a) * rx, NECK + (cut.hem - NECK) * v - Math.abs(Math.cos(a)) ** 3 * over * 0.05 * (1 - v), 0.012 + Math.sin(a) * rz];
}
const cloakWeights = (x: number, v: number): Weights => {
  const hem = ease(0.2, 0.8, v);
  const hips = (1 - hem) * ease(0.25, 0.6, v) * 0.6;
  // Something of the legs in it near the bottom, or it would hang like a board.
  const leg = hem * ease(0.6, 1, v) * 0.16;
  return [[Bone.Chest, 1 - hem - hips], [Bone.Hips, hips], [Bone.Hem, hem - leg], [Bone.ThighR, x > 0 ? leg : 0], [Bone.ThighL, x > 0 ? 0 : leg]];
};
/** The free edges: near the neck it wraps round, and further down it leaves the arms alone. */
const side = (v: number) => 0.42 * ease(0.02, 0.16, v) - 0.3 * ease(0.3, 1, v);

const shadeOf = (fold: number, v: number) => 0.88 + fold * 0.24 - (v > 0.985 ? 0.1 : 0);
const colorAt = (cut: Cut, v: number) => cut.bands?.find(([from, to]) => v >= from && v <= to)?.[2] ?? cut.main;

/** A torn cloak: how many strips, and how many columns there are in each. */
const [STRIPS, WIDE] = [11, 5];
const cloakGeometry = (key: string, cut: Cut) => once(`cloak-${key}`, () => {
  const [across, rows] = [56, 22];
  const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [];
  const c = new THREE.Color();
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= across; i++) {
    const u = i / across;
    // A row on each side of every change of colour would be better, but the rows are close enough together.
    let v = j / rows;
    if (cut.ragged && j > rows - 4) {
      // Strips, cut as they came.
      const strip = Math.floor(u * 19);
      const long = 0.9 + ((strip * 37) % 11) / 90;
      v = 0.82 + ((v - 0.82) / 0.18) * (long - 0.82) * ((u * 19) % 1 > 0.86 && j === rows ? 0.35 : 1);
    }
    let across_ = u, own = 0;
    if (cut.torn && v > cut.torn) {
      const strip = Math.min(STRIPS - 1, Math.floor(i / WIDE)), last = strip === STRIPS - 1 ? across + 1 - STRIPS * WIDE : 0;
      own = ((strip * 37 + 5) % 11) / 10;
      const down = (v - cut.torn) / (1 - cut.torn), middle = (strip * WIDE + (WIDE - 1 + last) / 2) / across;
      // Narrower towards the end, and no two of them as long.
      across_ = middle + (u - middle) * (1 - down ** 1.6 * (0.1 + own * 0.4));
      v = cut.torn + (v - cut.torn) * (0.62 + own * 0.38);
    }
    const s = side(v);
    const a = s + across_ * (Math.PI - s * 2);
    const [x, y, z] = cloakAt(cut, a, v, cut.torn && v > cut.torn ? (v - cut.torn) * (own - 0.4) * 0.09 : 0);
    pos.push(x, y, z);
    const fold = (Math.sin(a * 9 + 0.5) * 0.6 + Math.sin(a * 15 + 2.3) * 0.4) * ease(0.1, 0.9, v);
    c.set(colorAt(cut, j / rows)).multiplyScalar(shadeOf(fold, v) * (cut.ragged ? 0.9 + ((Math.floor(u * 19) * 53) % 7) / 32 : cut.torn ? 1 - own * 0.16 : 1));
    col.push(c.r, c.g, c.b);
    pushWeights(cloakWeights(x, v), si, sw);
    const slit = cut.torn && (j + 1) / rows > cut.torn && i % WIDE === WIDE - 1 && i < WIDE * (STRIPS - 1);
    if (j < rows && i < across && !slit) {
      const p = j * (across + 1) + i;
      tris.push(p, p + across + 1, p + 1, p + 1, p + across + 1, p + across + 2);
    }
  }
  return skinned(pos, null, col, si, sw, tris);
});

/** A strip of a cloak between two heights, just proud of it: a band to be dyed, or a seam to be lit. */
const bandOn = (key: string, cut: Cut, from: number, to: number) => once(`band-${key}-${from}`, () => {
  const across = 56;
  const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [];
  for (let j = 0; j <= 2; j++) for (let i = 0; i <= across; i++) {
    const v = from + ((to - from) * j) / 2;
    const s = side(v);
    const a = s + (i / across) * (Math.PI - s * 2);
    const [x, y, z] = cloakAt(cut, a, v, 0.005);
    pos.push(x, y, z);
    const k = j === 1 ? 1 : 0.8;
    col.push(k, k, k);
    pushWeights(cloakWeights(x, v), si, sw);
    if (j < 2 && i < across) {
      const p = j * (across + 1) + i;
      tris.push(p, p + across + 1, p + 1, p + 1, p + across + 1, p + across + 2);
    }
  }
  return skinned(pos, null, col, si, sw, tris);
});

/** The flame of the Beacon, sewn on the back. */
const flameOn = (key: string, cut: Cut) => once(`flame-${key}`, () => {
  // Three tongues: a small one on either side, and the tall one leaning over.
  const s = new THREE.Shape();
  const r = 0.095;
  const curve = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) => s.bezierCurveTo(x1 * r, y1 * r, x2 * r, y2 * r, x * r, y * r);
  s.moveTo(0, -r);
  curve(-0.75, -1, -1.15, -0.35, -0.92, 0.3);
  curve(-0.86, 0.6, -0.8, 0.75, -0.86, 1.05);
  curve(-0.6, 0.95, -0.45, 0.7, -0.4, 0.42);
  curve(-0.42, 1.05, -0.1, 1.45, 0.24, 2.1);
  curve(0.36, 1.5, 0.3, 1.05, 0.4, 0.62);
  curve(0.55, 0.75, 0.66, 0.95, 0.68, 1.25);
  curve(1.05, 0.8, 1.1, 0.4, 1.02, 0.1);
  curve(1.1, -0.5, 0.7, -1, 0, -1);
  const flat = new THREE.ShapeGeometry(s, 10);
  const p = flat.attributes.position;
  const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const v = (NECK - (1.09 + p.getY(i))) / (NECK - cut.hem);
    const [x, y, z] = cloakAt(cut, Math.PI / 2 - p.getX(i) / 0.2, v, 0.009);
    pos.push(x, y, z);
    col.push(1, 1, 1);
    pushWeights(cloakWeights(x, v), si, sw);
  }
  return skinned(pos, null, col, si, sw, [...flat.index!.array]);
});

/** Lines of light down the back, where the cinders are stitched in. */
const seamsOn = (key: string, cut: Cut) => once(`seams-${key}`, () => {
  const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [];
  const heat = new THREE.Color();
  for (const [a0, from] of [[0.72, 0.3], [1.12, 0.44], [Math.PI / 2, 0.24], [Math.PI - 1.12, 0.44], [Math.PI - 0.72, 0.3]]) {
    const rows = 26;
    for (let j = 0; j <= rows; j++) {
      const v = from + ((0.95 - from) * j) / rows;
      const start = pos.length / 3;
      for (const d of [-1, 1]) {
        const [x, y, z] = cloakAt(cut, a0 + d * 0.02 + Math.sin(j * 0.9) * 0.012, v, 0.012);
        pos.push(x, y, z);
        // Stitches: lit, and then not.
        heat.set(0xff5a14).multiplyScalar(j % 3 === 2 ? 0.05 : 0.25 + 0.95 * (j / rows) ** 1.6);
        col.push(heat.r, heat.g, heat.b);
        pushWeights(cloakWeights(x, v), si, sw);
      }
      if (j < rows) tris.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
    }
  }
  return skinned(pos, null, col, si, sw, tris);
});

/** A short cape over both shoulders, all the way round. */
const capeGeometry = (key: string, cut: Cut) => once(`cape-${key}`, () => {
  const [around, rows] = [60, 10];
  const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [];
  const c = new THREE.Color();
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= around; i++) {
    const v = j / rows;
    const a = (i / around) * Math.PI * 2;
    const over = ease(0, 0.6, v);
    const fold = Math.sin(a * 11 + 1) * cut.folds * ease(0.3, 1, v);
    const rx = 0.098 + (0.155 * over + 0.026 * v) * cut.flare + fold * 0.007;
    const rz = 0.092 + (0.062 * over + 0.03 * v) * cut.flare + fold * 0.007;
    // Up behind the neck, down at the front, and lower over the arms than between them.
    const y = NECK - 0.004 + Math.sin(a) * 0.012 * (1 - v) + (cut.hem - NECK) * v ** 1.25 - 0.02 * Math.abs(Math.cos(a)) * v;
    pos.push(Math.cos(a) * rx, y, 0.014 + Math.sin(a) * rz);
    c.set(colorAt(cut, v)).multiplyScalar(0.92 + fold * 0.18);
    col.push(c.r, c.g, c.b);
    pushWeights([[Bone.Chest, 1]], si, sw);
    if (j < rows && i < around) {
      const p = j * (around + 1) + i;
      tris.push(p, p + around + 1, p + 1, p + 1, p + around + 1, p + around + 2);
    }
  }
  return skinned(pos, null, col, si, sw, tris);
});

/** Makes something hard follow a single bone. */
function rigidly(g: THREE.BufferGeometry, bones: (x: number, y: number) => number) {
  const p = g.attributes.position;
  const si: number[] = [], sw: number[] = [];
  for (let i = 0; i < p.count; i++) pushWeights([[bones(p.getX(i), p.getY(i)), 1]], si, sw);
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return g;
}
const armBone = (x: number) => (Math.abs(x) < 0.455 ? (x > 0 ? Bone.UpperR : Bone.UpperL) : x > 0 ? Bone.ForeR : Bone.ForeL);

/** Stitched across both ways, so that what's inside stays where it is: 0 at the seams, 1 in the middle of each lozenge. */
const lozenge = (u: number, v: number) => Math.abs(Math.sin((u + v) * Math.PI) * Math.sin((u - v) * Math.PI)) ** 0.42;
const arm = limb([0.15, ARM_Y - 0.012, 0.012], [0.45, ARM_Y - 0.008, 0.012], 0.073, 0.063);
const cuff = limb([0.45, ARM_Y - 0.008, 0.012], [0.575, ARM_Y - 0.022, 0.012], 0.063, 0.084);
const around = (y: number, z: number) => Math.atan2(z - 0.012, y - ARM_Y + 0.01);

/** Quilting over the shoulders, and from the second time on over the forearms as well. */
const paddingPiece = (much: number) => once(`cut padding ${much}`, () => piece(`padding-${much}`, (k) => polygonise(both((x, y, z) => {
  const a = around(y, z) / Math.PI;
  const upper = smax(arm(x, y, z) - 0.006 - 0.0125 * lozenge(x / 0.05, a * 5), Math.abs(x - 0.262) - 0.098, 0.014);
  if (much < 2) return upper;
  return Math.min(upper, smax(cuff(x, y, z) - 0.005 - 0.01 * lozenge(x / 0.044, a * 5), Math.abs(x - 0.532) - 0.05, 0.012));
}), [-0.6, ARM_Y - 0.125, -0.115], [0.6, ARM_Y + 0.11, 0.14], 0.0125 * k, {
  weights: armWeights,
  tint: (x, y, z) => {
    const ax = Math.abs(x), t = 0.62 + 0.44 * lozenge(ax < 0.4 ? ax / 0.05 : ax / 0.044, around(y, z) / Math.PI * 5);
    return [t, t, t];
  },
}), 0.66));

/** A quilted vest, open at the front so that the colours show. */
const vestPiece = () => once('cut vest', () => piece('vest', (k) => {
  const body = blend(0.03, torso, both(arm));
  const at_ = (x: number, z: number) => Math.atan2(x, -z) / Math.PI;
  return polygonise((x, y, z) => {
    const ax = Math.abs(x);
    // Its edges: down the front beside the collar, round the arms, at the neck and over the sash.
    const front = z < 0.02 ? Math.max(collarAt(y), 0) + COLLAR + 0.007 - ax : -0.05;
    const sides = Math.max(ax - 0.168, 1.088 - y, y - 1.515, 0.075 - Math.hypot(x, z - 0.02));
    return smax(body(x, y, z) - 0.006 - 0.0125 * lozenge(at_(x, z) * 8, y / 0.062), Math.max(front, sides), 0.012);
  }, [-0.18, 1.07, -0.16], [0.18, 1.53, 0.17], 0.0125 * k, {
    weights: (x, y, z) => (Math.abs(x) > 0.13 && y > 1.3 ? armWeights(x, y, z) : bodyWeights(y)),
    tint: (x, y, z) => { const t = 0.62 + 0.44 * lozenge(at_(x, z) * 8, y / 0.062); return [t, t, t]; },
  });
}, 0.66));

/** And in the end, plates over the padding: each one tucked under the one above it. */
const LAMES: Array<[from: number, to: number, r: number, spread: number]> = [[0.262, 0.342, 0.094, 0.02], [0.215, 0.292, 0.1015, 0.006], [0.12, 0.242, 0.108, -0.006]];
const platesPiece = () => once('cut plates', () => piece('plates', (k) => {
  const steel: V3 = [0.3, 0.32, 0.36], gold: V3 = [0.6, 0.4, 0.12];
  return polygonise(both((x, y, z) => {
    const ay = y - ARM_Y + 0.01, az = z - 0.012;
    let d = 1;
    LAMES.forEach(([from, to, r, spread], i) => {
      // Round the shoulder it's a dome, and further down each is a little wider at its lower edge.
      const t = (x - from) / (to - from);
      const wide = i === 2 ? r * Math.sqrt(Math.max(0.05, 1 - Math.max(0, (0.2 - x) / 0.092) ** 2)) : r - 0.005 + 0.007 * t;
      // A rolled edge.
      const brim = 0.0045 * Math.exp(-(((x - to + 0.005) / 0.0042) ** 2));
      d = Math.min(d, smax(Math.hypot(ay, az * 0.93) - wide - brim, Math.max(x - to, from - x, -ay + spread), 0.0035));
    });
    // The rivets it all hangs from.
    for (const [rx, r] of [[0.232, 0.1125], [0.283, 0.106], [0.332, 0.0995]]) for (const s of [0.55, -0.55]) d = Math.min(d, Math.hypot(x - rx + 0.012, ay - Math.cos(s * 1.9) * r, az * 0.93 - Math.sin(s * 1.9) * r) - 0.0052);
    return d;
  }), [-0.36, ARM_Y - 0.04, -0.13], [0.36, ARM_Y + 0.12, 0.15], 0.0085 * k, {
    weights: (x) => [[armBone(x), 1]],
    tint: (x) => {
      const ax = Math.abs(x);
      let on = 0;
      for (const [, to] of LAMES) on = Math.max(on, Math.exp(-(((ax - to + 0.005) / 0.0055) ** 2)));
      return [0, 1, 2].map((i) => (steel[i] + (gold[i] - steel[i]) * Math.min(1, on * 1.4)) * 2.2) as V3;
    },
  });
}, 0.6));

/** Every piece of it there is. */
export const quilting = () => [paddingPiece(1), paddingPiece(2), vestPiece(), platesPiece()];

/** Everything Tansy Fob owns, and is prepared to part with. */
const packGeometry = () => once('pack', () => {
  const w = new Masonry(53);
  const [leather, dark, brass, iron] = [0x8a5a34, 0x5a3a24, 0xc9a352, 0x565c68];
  const roll = (r: number, long: number) => new THREE.CylinderGeometry(r, r, long, 12).rotateZ(Math.PI / 2);
  w.add(new THREE.BoxGeometry(0.46, 0.6, 0.27), leather, at(0, 1.21, 0.33), 0, 0.05);
  w.add(new THREE.BoxGeometry(0.49, 0.26, 0.3), dark, at(0, 1.42, 0.335), 0, 0.04);
  for (const s of [-1, 1]) {
    w.add(new THREE.BoxGeometry(0.045, 0.64, 0.02), 0x3f2a1c, at(s * 0.13, 1.21, 0.485));
    w.add(new THREE.BoxGeometry(0.06, 0.05, 0.03), brass, at(s * 0.13, 1.27, 0.49));
    // Pockets, and both of them full.
    w.add(new THREE.BoxGeometry(0.11, 0.24, 0.2), 0x76502f, at(s * 0.275, 1.08, 0.33), 0, 0.05);
    // The straps, over the shoulders and back under the arms.
    w.add(new THREE.TorusGeometry(0.155, 0.018, 6, 18, Math.PI * 1.15).scale(1, 1.05, 1.8).rotateY(Math.PI / 2), 0x3f2a1c, at(s * 0.125, 1.375, 0.03, 0.35));
  }
  // A blanket on top and another below, and cloth by the yard.
  w.add(roll(0.095, 0.62), 0x9a4a3c, at(0, 1.64, 0.33), 0, 0.04);
  for (const x of [-0.18, 0.18]) w.add(roll(0.101, 0.04), dark, at(x, 1.64, 0.33));
  w.add(roll(0.075, 0.54), 0x4f6d86, at(0, 0.86, 0.33), 0, 0.04);
  for (const [x, h, c] of [[-0.14, 0.36, 0xd2a13c], [-0.05, 0.28, 0x3f7f74], [0.05, 0.42, 0x7d4f86], [0.14, 0.31, 0xd9cdb4]]) w.add(new THREE.CylinderGeometry(0.036, 0.036, h, 9), c, at(x, 1.62 + h / 2, 0.42, 0.1, 0, 1, x * -0.8), 0, 0.03);
  // Pans, on the outside, so you hear them first.
  w.add(new THREE.CylinderGeometry(0.115, 0.09, 0.05, 14).rotateZ(Math.PI / 2), iron, at(0.36, 1.22, 0.35), 0, 0.04);
  w.add(new THREE.BoxGeometry(0.016, 0.2, 0.03), iron, at(0.36, 1.42, 0.35));
  w.add(new THREE.CylinderGeometry(0.075, 0.06, 0.09, 12), brass, at(-0.36, 1.1, 0.36), 0, 0.04);
  w.add(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 4), 0x2b2119, at(-0.36, 1.23, 0.36));
  return rigidly(w.build(), () => Bone.Chest);
});

export function dress(garb: string | undefined, quilt: number, wool: number, fit: Fitting) {
  const both = { side: THREE.DoubleSide } as const;
  const g = garb ? GARBS[garb] : undefined;
  if (quilt > 0) {
    const pad = fit.cloth(new THREE.Color(wool).multiplyScalar(0.74), 1);
    fit.wear(paddingPiece(Math.min(quilt, 2)), pad, true);
    if (quilt > 1) fit.wear(vestPiece(), pad, true);
    if (quilt > 2) fit.wear(platesPiece(), fit.cloth(0xffffff, 0.4, { metalness: 0.8 }), true);
  }
  if (!g || !garb) return;
  // Night and deep water, with a little of their own colour in it.
  const dyed = garb === 'novice' ? new THREE.Color(0x15505f).lerp(fit.dye, 0.09) : 0xffffff;
  if (g.cloak) {
    const m = fit.cloth(dyed, 0.95, both);
    fit.overLegs(m, 0.045);
    fit.wear(cloakGeometry(garb, g.cloak), m, true);
    if (garb === 'pilgrim') {
      const bright = fit.cloth(fit.dye, 0.85, { ...both, emissive: fit.dye, emissiveIntensity: 0.08 });
      fit.overLegs(bright, 0.052);
      fit.wear(bandOn(garb, g.cloak, 0.86, 0.95), bright);
      fit.wear(flameOn(garb, g.cloak), bright);
    }
    if (garb === 'ember') {
      const lit = fit.glow();
      fit.overLegs(lit, 0.058);
      fit.wear(seamsOn(garb, g.cloak), lit);
    }
  }
  if (garb === 'pedlar') fit.wear(packGeometry(), fit.cloth(0xffffff, 0.8, both), true);
  if (g.cape) fit.wear(capeGeometry(garb, g.cape), fit.cloth(dyed, 0.95, both), true);
}
