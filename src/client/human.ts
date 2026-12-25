import * as THREE from 'three';
import {
  ARM_Y, type Job, type Shape, type Skin, type Weights, ball, blend, both, carve, chain, ellipsoid, limb, joined, polygonise, rough, roughly, pushWeights,
  skinned, slab, smax, smin,
} from './sdf';
import { airy } from './atmosphere';
import { fromShelf, onShelf, once, order, putOnShelf } from './shelf';
import { type Complexion, DROP, EYE_R, ROUND_BY, browGeometry, clothed, eyeball, hairlets, hairline, hairy, lashGeometry, living, openingOf, outfit, skinned as fleshed, toothed } from './flesh';
import { dress, quilting, woolOf } from './garb';
import { type Tint, bare, carried, headGeometry, headOf, jawAt, mouthful } from './heads';
import { type Combed, type Growth, type V3, combed, grow, peeled } from './locks';

/*
 * The people. Everybody shares one skeleton and one set of robes; heads, hair and beards differ.
 * Modelled in metres, facing -z, arms straight out to the sides. +x is their right.
 */

export const Bone = {
  Hips: 0, Spine: 1, Chest: 2, Head: 3,
  UpperR: 4, ForeR: 5, HandR: 6, UpperL: 7, ForeL: 8, HandL: 9,
  ThighR: 10, ShinR: 11, FootR: 12, ThighL: 13, ShinL: 14, FootL: 15, Hem: 16,
  /** The chin, and what's tied up at the back. */
  Jaw: 17, Tail: 18, ToesR: 19, ToesL: 20,
} as const;

/** Where each bone sits in the pose the meshes are modelled in. */
export const JOINTS: Array<readonly [number, number, number]> = [
  [0, 0.95, 0], [0, 1.06, 0], [0, 1.24, 0], [0, 1.56 - DROP, 0.02],
  [0.185, ARM_Y, 0.01], [0.455, ARM_Y, 0.01], [0.7, ARM_Y, 0.01],
  [-0.185, ARM_Y, 0.01], [-0.455, ARM_Y, 0.01], [-0.7, ARM_Y, 0.01],
  [0.095, 0.92, 0], [0.1, 0.5, 0], [0.1, 0.09, 0.02],
  [-0.095, 0.92, 0], [-0.1, 0.5, 0], [-0.1, 0.09, 0.02], [0, 0.98, 0],
  [0, 1.652 - DROP, 0], [0, 1.66 - DROP, 0.112], [0.102, 0.02, -0.08], [-0.102, 0.02, -0.08],
];
export const LENGTHS = { upperArm: 0.27, foreArm: 0.245, thigh: 0.42, shin: 0.411 };
/** Middle of a closed fist, measured from the right wrist. The left is its mirror image. */
export const GRIP = new THREE.Vector3(0.082, 0, -0.022);

type HairStyle = 'crop' | 'bald' | 'tied' | 'bun' | 'bob' | 'loose' | 'braid' | 'shaved';
export interface Look {
  woman: boolean; skin: number; hair: number; eyes: number; style: HairStyle;
  beard: 0 | 1 | 2; size: number;
  /** 0 for somebody young, and 1 for the oldest there is. */
  age: number; freckles?: number;
}
/** In the same order as their faces, which are in tools/faces/people.py. */
export const LOOKS: Look[] = [
  { woman: false, skin: 0xe0ac8a, hair: 0x5a3a24, eyes: 0x4b6b7a, style: 'crop', beard: 0, size: 1.02, age: 0.35 },
  { woman: true, skin: 0xf0c3a4, hair: 0x9c4a22, eyes: 0x4f7a52, style: 'bun', beard: 0, size: 0.96, age: 0.08, freckles: 1 },
  { woman: false, skin: 0x7d4f35, hair: 0x17110f, eyes: 0x3a2417, style: 'bald', beard: 2, size: 1.04, age: 0.5 },
  { woman: true, skin: 0x8d5a3c, hair: 0x1b1312, eyes: 0x3a2417, style: 'shaved', beard: 0, size: 0.98, age: 0.12 },
  { woman: false, skin: 0xd9a07a, hair: 0x2a1d18, eyes: 0x4a3524, style: 'tied', beard: 1, size: 1, age: 0.28 },
  { woman: true, skin: 0xe3b28c, hair: 0x231a1c, eyes: 0x3d2a1e, style: 'bob', beard: 0, size: 0.94, age: 0.16 },
  { woman: false, skin: 0xecc0a0, hair: 0xb9b4ac, eyes: 0x5c7f96, style: 'crop', beard: 2, size: 0.98, age: 1 },
  { woman: true, skin: 0xc68a62, hair: 0x4a2b1a, eyes: 0x5a4326, style: 'braid', beard: 0, size: 0.96, age: 0.2, freckles: 0.45 },
  // Nobody else has this one: it's the last monk's.
  { woman: true, skin: 0xe6cdbd, hair: 0xd3ccd2, eyes: 0x8d82c4, style: 'loose', beard: 0, size: 0.99, age: 0.35 },
];

/** A mesh that takes a while to make. Everyone wearing it shares one copy. */
export interface Piece { key: string; start: () => Job; /** The same thing for somebody right in front of you. */ fine?: Piece; /** What to do with it once it's there. */ made?: () => THREE.BufferGeometry }
const started = new Map<string, Job>();
const FINE = 0.46;
export const piece = (key: string, start: (fine: number) => Job, fine = FINE): Piece => ({ key, start: () => start(1), fine: fine < 1 ? { key: `${key}+`, start: () => start(fine) } : undefined });
/** Works on a piece until the deadline. True once it's done. */
function advance({ key, start }: Piece, deadline: number): boolean {
  if (onShelf(key)) return true;
  if (!started.has(key)) started.set(key, start());
  const job = started.get(key)!;
  do {
    const r = job.next();
    if (r.done) {
      putOnShelf(key, r.value);
      started.delete(key);
      return true;
    }
  } while (performance.now() < deadline);
  return false;
}
function finish(p: Piece) {
  advance(p, Infinity);
  return fromShelf<THREE.BufferGeometry>(p.key)!;
}
/** Fits something made for the usual head to somebody's own, and sets it down on the shoulders. */
function* settled(i: number, job: Job): Job {
  const g = yield* job;
  yield;
  return carried(i, g).translate(0, -DROP, 0);
}

const step = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const near = (x: number, y: number, z: number, c: readonly number[], r: number) =>
  1 - step(r * 0.4, r, Math.hypot(x - c[0], y - c[1], z - c[2]));
const rigid = (bone: number): Skin['weights'] => () => [[bone, 1]];

// ---------- Head ----------

/** Lips, lids, stubble and brows for the plain look, where there's no better paint than the corners of the mesh. */
const plainFace = (look: Look, grows = growsIn(look)): Tint => (x, y, z, lips, lids, ear) => {
  const ax = Math.abs(x);
  const lip = step(0.9, -0.5, lips) * (look.woman ? 0.9 : 0.6), gap = step(-3.6, -5, lips), deep = step(-5.5, -7.5, lips);
  const upper = step(-0.0015, 0.0015, y - 1.6722 - (ax - 0.0305) * 0.03);
  const lash = step(1.2, 0, Math.abs(lids)) * (0.25 + upper * (look.woman ? 0.6 : 0.4)), socket = lids > -0.5 ? step(13, 1, lids) : 0;
  const blush = near(ax, y, z, [0.044, 1.644, -0.079], 0.036) * 0.5 + near(ax, y, z, [0, 1.638, -0.112], 0.022) * 0.45 + ear * 0.4;
  const stubble = look.woman ? 0 : step(0.006, -0.007, y - 1.622 - step(-0.07, 0, z) * 0.038) * step(0.012, -0.012, z) * step(1.535, 1.56, y) * step(0, 2.5, lips) * (look.beard ? 0.1 : 0.2);
  const over = browLine(ax), brow = z < -0.04 ? step(look.woman ? 0.0046 : 0.0058, 0.0012, Math.abs(y - over)) * step(0.0085, 0.0165, ax) * step(0.058, 0.047, ax) * (look.woman ? 0.62 : 0.78) : 0;
  const crown = look.style === 'bald' ? 0 : step(-0.002, 0.012, grows(x, y, z)) * (1 - ear) * (look.style === 'shaved' ? 0.75 : 1);
  const c: V3 = [1 - stubble - lip * 0.09 - socket * 0.05, 1 - stubble - lip * 0.42 - blush * 0.2 - socket * 0.13, 1 - stubble * 0.8 - lip * 0.4 - blush * 0.22 - socket * 0.13];
  const dark = (1 - gap * 0.55) * (1 - deep * 0.8) * (1 - lash * 0.75);
  // As dark as the hair is, next to the skin.
  const own = hairOnSkin(look);
  const hair = Math.max(brow, crown);
  return [c[0] * dark * (1 - hair) + own[0] * hair, c[1] * dark * (1 - hair) + own[1] * hair, c[2] * dark * (1 - hair) + own[2] * hair];
};
/** Brows stay darker than the hair does when it goes white. */
const browColor = ({ hair, skin }: Look) => {
  const c = new THREE.Color(hair), pale = step(0.12, 0.5, c.g);
  return c.lerp(new THREE.Color(0x4a4340), pale * 0.6).lerp(new THREE.Color(skin), 0.12);
};
const hairOnSkin = (look: Look) => {
  const [h, k] = [new THREE.Color(look.hair), new THREE.Color(look.skin)];
  return [h.r / k.r, h.g / k.g, h.b / k.b].map((v) => Math.min(1, v * 1.1 + 0.06));
};

/** The rougher one for across the square, and the finer one for a talk. */
const headPiece = (i: number): Piece => {
  const both_ = () => once(`heads ${i}`, () => { const g = headGeometry(i, DROP, plainFace(LOOKS[i])); roughly(g[1], g[2]); return g; });
  return { key: `head${i}`, start: function* () { yield; return both_()[1]; }, fine: { key: `head${i}+`, start: function* () { yield; return both_()[0]; } } };
};
/** For under a helmet, where nothing of a face may stick out. */
const hiddenPiece = (i: number): Piece => ({ key: `hidden${i}`, start: function* () {
  yield;
  const g = once(`heads ${i}`, () => headGeometry(i, DROP, plainFace(LOOKS[i])))[1].clone(), at = g.getAttribute('position').clone() as THREE.BufferAttribute;
  for (let k = 0; k < at.count; k++) {
    const [x, y, z] = [at.getX(k), at.getY(k), at.getZ(k) - 0.012], far = Math.hypot(x, z), most = 0.088 + 0.1 * step(1.535, 1.5, y);
    if (far > most) at.setXYZ(k, (x * most) / far, y, (z * most) / far + 0.012);
  }
  g.setAttribute('position', at);
  return g;
} });
const browPiece = (i: number): Piece => ({ key: `brow${i}`, start: function* () { yield; return browGeometry(i, LOOKS[i].woman, LOOKS[i].age, Bone.Head).translate(0, -DROP, 0); } });
const lashPiece = (i: number): Piece => ({ key: `lash${i}`, start: function* () { yield; return lashGeometry(headOf(i), LOOKS[i].woman, Bone.Head).translate(0, -DROP, 0); } });
/** Teeth and a tongue, for when somebody opens their mouth. */
const teethPiece = (i: number): Piece => ({ key: `teeth${i}`, start: function* () {
  yield;
  const { teeth, tongue } = mouthful(i, DROP);
  const pos: number[] = [], nor: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [];
  for (const [{ p, n, index }, bone, c] of [[teeth[0], Bone.Head, [0.62, 0.56, 0.47]], [teeth[1], Bone.Jaw, [0.5, 0.44, 0.36]], [tongue, Bone.Jaw, [0.3, 0.08, 0.07]]] as const) {
    const start = pos.length / 3;
    for (let j = 0; j < p.length; j += 3) {
      const isTongue = c[1] < 0.5, y = p[j + 1] - (isTongue ? 0.005 : 0), z = p[j + 2] + (isTongue ? 0.006 : 0);
      // Darker further in.
      const l = 0.08 + 0.92 * step(-0.055, -0.094, z);
      pos.push(p[j], y, z); nor.push(n[j], n[j + 1], n[j + 2]); col.push(c[0] * l, c[1] * l, c[2] * l);
      pushWeights([[bone, 1]], si, sw);
    }
    for (const t of index) tris.push(start + t);
  }
  return skinned(pos, nor, col, si, sw, tris);
} });

const strands = (x: number, y: number, z: number, amount: number) =>
  Math.sin(Math.atan2(x, z) * 34 + y * 30) * Math.sin(y * 70 + x * 40) * amount;

/** How high the brow is there. */
const browLine = (x: number) => 1.6905 + 0.0072 * step(0.01, 0.036, x) - 0.0075 * step(0.036, 0.054, x);

/** How far a place is inside where the hair grows, along the skin. The skin is painted by the same line. */
function growsIn(look: Look): Shape {
  const line = hairline(look.woman, look.age), round_ = ROUND_BY.map((v) => (v * Math.PI) / 180);
  const steep = line.slice(1).map((v, i) => (v - line[i]) / ((round_[i + 1] - round_[i]) * 0.08));
  return (x, y, z) => {
    const a = Math.atan2(Math.abs(x), -z);
    let i = 0;
    while (i < round_.length - 2 && a > round_[i + 1]) i++;
    const t = Math.max(0, Math.min(1, (a - round_[i]) / (round_[i + 1] - round_[i])));
    const g = ((steep[Math.max(0, i - 1)] + steep[i]) * (1 - t) + (steep[i] + steep[Math.min(steep.length - 1, i + 1)]) * t) / 2;
    return (y - line[i] - (line[i + 1] - line[i]) * (step(0, 1, t) * 0.4 + t * 0.6)) / Math.sqrt(1 + g * g);
  };
}
const ears = both(ellipsoid([0.0835, 1.6545, 0.009], [0.018, 0.031, 0.024]));
const KNOT: V3 = [0, 1.803, 0.05];
const BRAID: V3[] = Array.from({ length: 9 }, (_, i) => [i % 2 ? 0.005 : -0.005, 1.665 - i * 0.034, 0.112 + Math.min(i, 5) * 0.012]);

/** How far back a bob is from its front edge: the hairline above, and below that, a line down past the corner of the eye. */
/** Where hair that hangs is cut. Long hair goes down inside the collar. */
const endOf = (style: HairStyle) => (z: number) => (style === 'loose' ? 1.49 : 1.583 + Math.max(0, 0.02 - z) * 0.1);
const hangs = ({ style }: Look) => style === 'bob' || style === 'loose';
const bobFront = (grows: Shape, long: boolean): Shape => (x, y, z) => {
  const high = step(1.675, 1.715, y);
  return (z + 0.03 + (long ? -0.042 * step(1.625, 1.55, y) : 0.02 * step(1.66, 1.59, y))) * (1 - high) + (grows(x, y, z) - 0.002) * high;
};

function hairShape(look: Look): Shape {
  const { style } = look;
  const crop = style === 'crop';
  const grows = growsIn(look);
  // Short at the sides and full on top, or all one length and drawn tight.
  const thick = (x: number, y: number, z: number) => style === 'shaved' ? 0.0025 : crop ? 0.0055 + (0.0165 - look.age * 0.006) * step(1.7, 1.765, y - Math.abs(x) * 0.12 + z * 0.04) : 0.0115 + (look.woman ? 0.0055 * step(1.715, 1.765, y) * step(0.06, -0.04, z) : 0);
  // Thin where it starts, and thicker further in.
  const cap: Shape = (x, y, z) => bare(x, y, z) - thick(x, y, z) * (style === 'shaved' ? 1 : 0.1 + 0.9 * step(0, crop ? 0.026 : 0.034, grows(x, y, z))) + strands(x, y, z, style === 'shaved' ? 0 : crop ? 0.0003 : 0.0006);
  const start: Shape = (x, y, z) => grows(x, y, z) - 0.002;
  const tidy = carve(0.003, cap, start, ears);
  switch (style) {
    case 'bald': case 'shaved': case 'crop': return tidy;
    case 'bun': return blend(0.012, tidy, ball(KNOT, 0.036), limb([0, 1.765, 0.045], KNOT, 0.022));
    case 'tied': return blend(0.012, tidy, chain([[0, 1.712, 0.1], [0, 1.675, 0.127], [0, 1.575, 0.129], [0, 1.475, 0.145]], [0.017, 0.02, 0.019, 0.006]));
    case 'braid': return blend(0.012, tidy, blend(0.006, ...BRAID.map((p, i) => ellipsoid(p, [0.0215 - i * 0.0011, 0.023, 0.0195]))));
    case 'bob': case 'loose': {
      const long = style === 'loose';
      const fall = both(long
        ? chain([[0.054, 1.735, -0.022], [0.076, 1.67, -0.008], [0.079, 1.6, 0.002], [0.066, 1.5, 0.016]], [0.02, 0.021, 0.021, 0.02], 0.02)
        : chain([[0.056, 1.735, -0.03], [0.0775, 1.67, -0.018], [0.0745, 1.585, -0.018]], [0.02, 0.0205, 0.0145], 0.02));
      const back = long ? blend(0.03, ellipsoid([0, 1.645, 0.05], [0.082, 0.09, 0.058]), both(limb([0.03, 1.62, 0.07], [0.028, 1.5, 0.07], 0.036, 0.032))) : ellipsoid([0, 1.645, 0.048], [0.08, 0.08, 0.056]);
      // Enough of it to go over the ears.
      const over = both(ellipsoid([0.077, 1.652, 0.012], [0.025, 0.05, 0.043]));
      return carve(0.008, blend(0.022, cap, fall, back, over), bobFront(grows, long), (_x, y, z) => y - endOf(style)(z));
    }
  }
}

const away = (x: number, y: number, z: number, to: V3): V3 => {
  const l = Math.hypot(x - to[0], y - to[1], z - to[2]) || 1;
  return [(x - to[0]) / l, (y - to[1]) / l, (z - to[2]) / l];
};
/** Off the forehead it has to go up before it can go back. */
const up = (z: number) => step(0.03, -0.07, z) * 1.1;
/** Which way each kind of hair is combed. */
function combOf({ style }: Look): Combed {
  switch (style) {
    case 'bun': return (x, y, z) => {
      const [a, b, c] = away(x, y, z, KNOT);
      // Drawn back to it, and wound round it.
      const wound = step(0.052, 0.038, Math.hypot(x, y - KNOT[1], z - KNOT[2]));
      return [-a * (1 - wound) + b * wound, -b * (1 - wound) - a * wound + up(z), -c + wound * c * 0.6];
    };
    case 'tied': return (x, y, z) => {
      const [a, b, c] = away(x, y, z, [0, 1.712, 0.106]);
      const tail = step(0.098, 0.116, z) * step(1.727, 1.707, y);
      return [-a * (1 - tail), -b * (1 - tail) - tail + up(z), -c * (1 - tail) + tail * 0.12];
    };
    case 'braid': return (x, y, z) => {
      const [a, b, c] = away(x, y, z, [0, 1.665, 0.109]);
      const tail = step(0.095, 0.107, z) * step(1.685, 1.66, y);
      return [-a * (1 - tail) + tail * Math.sign(Math.sin((1.665 - y) * 92)) * 0.75, -b * (1 - tail) - tail + up(z), -c * (1 - tail)];
    };
    case 'bob': case 'loose': return (x, y, z) => {
      const top = step(1.72, 1.765, y), middle = style === 'loose' ? 0.003 : 0.018;
      const front = step(0, -0.05, z) * step(1.67, 1.71, y);
      // Along the parting it goes back before it goes over.
      const parted = Math.exp(-(((x - middle) / 0.02) ** 2)) * front;
      return [Math.sign(x - middle) * (top + front * 0.9) * (1 - parted * 0.75) - x * 1.6 * (1 - top), (-0.25 - (1 - top)) * (1 - parted) + parted * 0.5, 0.25 * top + parted + (z < 0 ? 0.02 + front * 0.5 : 0.05) * (1 - top)];
    };
    // Brushed back off the forehead and over to one side, and down at the sides.
    default: return (x, y, z) => {
      const top = step(1.7, 1.75, y - Math.abs(x) * 0.25), behind = step(0.02, 0.07, z);
      return [(0.55 + x * 4) * top * (1 - behind) + x * 2 * behind, (0.5 * step(0, -0.07, z) - 0.1) * top - 0.75 * (1 - top) - behind * 0.6, 0.8 * top + 0.62 * (1 - top) * (1 - behind) + 0.25 * behind];
    };
  }
}
/** Where a strand is, among its neighbours. */
const acrossOf = ({ style }: Look) => (x: number, y: number, z: number) => {
  if (style === 'bun') return Math.hypot(x, y - KNOT[1], z - KNOT[2]) < 0.044 ? Math.hypot(x, y - KNOT[1]) : Math.atan2(x, y - KNOT[1] - (z - KNOT[2])) * 0.075;
  if (style === 'tied' || style === 'braid') return z > 0.103 && y < 1.69 ? Math.atan2(x, z - 0.109) * 0.02 + (style === 'braid' ? y * 0.9 : 0) : Math.atan2(x, y - 1.69) * 0.075;
  return Math.atan2(x, z - 0.03) * 0.08;
};
/** The tail and the braid hang from the back of the head. */
const hairWeights = ({ style }: Look): Skin['weights'] => (_x, y, z) => {
  const w = z > 0.09 && (style === 'tied' || style === 'braid') ? step(1.665, 1.608, y) : 0;
  return [[Bone.Tail, w], [Bone.Head, 1 - w]];
};

const hairPiece = (i: number) => LOOKS[i].style === 'bald' ? null : piece(`hair${i}`, function* (k) {
  const look = LOOKS[i];
  const grows = growsIn(look);
  const g = yield* polygonise(hairShape(look), [-0.125, 1.34, -0.115], [0.125, 1.85, 0.2], 0.0078 * k, {
    weights: hairWeights(look),
    tint: (x, y, z) => { const t = 0.86 + strands(x, y, z, 0.34); return [t, t, t]; },
  });
  const front = bobFront(grows, look.style === 'loose');
  combed(g, combOf(look), acrossOf(look), hangs(look)
    // It hangs over the ears and the neck, and only the ends of it are thin.
    ? (x, y, z) => Math.min((front(x, y, z) - 0.002) * 2 + 0.015 * step(1.725, 1.7, y), (y - endOf(look.style)(z) + 0.005) * 0.9)
    : (x, y, z) => Math.min((grows(x, y, z) - 0.004) * 2, ears(x, y, z)),
    // What hangs beside a face is seen from in front, where it's cut.
    hangs(look) ? (x, y, z) => (front(x, y, z) - 0.002) * 2 + 0.03 * step(1.725, 1.7, y) : undefined);
  yield;
  return carried(i, peeled(g, bare)).translate(0, -DROP, 0);
}, 0.7);

const anyWay = (rnd: () => number): V3 => {
  const [u, a] = [rnd() * 2 - 1, rnd() * Math.PI * 2];
  const h = Math.sqrt(1 - u * u);
  return [Math.cos(a) * h, u, Math.sin(a) * h];
};

/** Locks lying on the hair, over its edge and onto the skin. */
const lockPiece = (i: number) => LOOKS[i].style === 'bald' || LOOKS[i].style === 'shaved' ? null : piece(`locks${i}`, () => {
  const look = LOOKS[i];
  const { style } = look;
  const hair = hairShape(look), grows = growsIn(look);
  const on: Shape = (x, y, z) => Math.min(hair(x, y, z), bare(x, y, z) - 0.001);
  const drawn = style === 'bun' || style === 'tied' || style === 'braid';
  const heart: V3 = [0, 1.69, 0.005];
  const root = (rnd: () => number): V3 | null => {
    const d = anyWay(rnd);
    const l = toSurface(on, heart, d);
    const p: V3 = [heart[0] + d[0] * l, heart[1] + d[1] * l, heart[2] + d[2] * l];
    return p[1] > (style === 'loose' ? 1.52 : 1.59) && (hangs(look) || grows(...p) > 0.006 && ears(...p) > 0.001) ? p : null;
  };
  const base = { on, comb: combOf(look), weights: hairWeights(look), root, stop: (hangs(look) ? (x, y, z) => bobFront(grows, style === 'loose')(x, y, z) + 0.006 : (x, y, z) => Math.min(grows(x, y, z) + 0.004, ears(x, y, z))) as Shape };
  /** Along where it starts, so that nobody can see where that is. */
  const edge = (rnd: () => number): V3 | null => { const p = root(rnd); return p && grows(...p) > 0.0035 && grows(...p) < 0.016 * (0.4 + rnd()) && p[1] > 1.655 && p[2] < 0.03 ? p : null; };
  const all: Growth[] = [drawn
    ? { ...base, count: 820, long: [0.05, 0.1], wide: [0.008, 0.013], lift: [0.0016, 0.0008], steps: 7, seed: 11 + i }
    : hangs(look)
      ? { ...base, count: style === 'loose' ? 1100 : 900, long: [0.06, 0.12], wide: [0.009, 0.014], lift: [0.003, 0.0012], steps: 8, seed: 11 + i }
      : { ...base, count: 2300, long: [0.022, 0.046], wide: [0.0035, 0.0065], lift: [0.0034, 0.0036], steps: 5, seed: 11 + i },
  { ...base, root: edge, count: 700, tries: 60, long: style === 'crop' ? [0.02, 0.036] : [0.032, 0.056], wide: [0.003, 0.006], lift: style === 'crop' ? [0.0032, 0.0026] : [0.0018, 0.0012], steps: 5, soft: true, seed: 211 + i }];
  // Not one of them lies quite as it was told to.
  all.push({ ...base, count: 700, single: true, long: style === 'crop' ? [0.016, 0.034] : [0.03, 0.07], wide: [0.00023, 0.00034], lift: style === 'crop' ? [0.0045, 0.0065] : [0.0028, 0.0038], steps: 6, seed: 711 + i });
  // A few that got away, in front of the ears.
  if (drawn) all.push({
    ...base, count: look.woman ? 46 : 16, tries: 400, long: [0.05, 0.105], wide: [0.003, 0.0065], lift: [0.0035, 0.0075], steps: 8, soft: true, seed: 401 + i, stop: undefined,
    on: (x, y, z) => bare(x, y, z) - 0.0012, comb: (x, y) => [x * (2 + (1.72 - y) * 22), -1, 0.16 - step(1.69, 1.64, y) * 0.3],
    root: (rnd) => { const p = root(rnd), a = p && Math.atan2(Math.abs(p[0]), -p[2]); return p && a! > 0.86 && a! < 1.14 && grows(...p) < 0.011 ? p : null; },
  });
  if (style === 'tied' || style === 'braid') {
    const path: V3[] = style === 'braid' ? BRAID : [[0, 1.69, 0.117], [0, 1.65, 0.128], [0, 1.59, 0.129], [0, 1.53, 0.136], [0, 1.49, 0.142]];
    all.push({
      ...base, count: 240, long: style === 'braid' ? [0.02, 0.034] : [0.06, 0.1], wide: [0.005, 0.009], lift: [0.0016, 0.0026], steps: 5, seed: 31 + i,
      root: (rnd) => {
        const c = path[Math.floor(rnd() * path.length)], d = anyWay(rnd), l = toSurface(hair, c, d);
        return l > 0.06 ? null : [c[0] + d[0] * l, c[1] + d[1] * l, c[2] + d[2] * l];
      },
    });
  }
  return settled(i, grow(all));
});

/** Single hairs along where it starts: few at first, on bare skin, and closer and closer together further in. */
const fringePiece = (i: number, plain: boolean) => LOOKS[i].style === 'bald' || LOOKS[i].style === 'shaved' ? null : piece(`fringe${i}${plain}`, () => {
  const look = LOOKS[i], { style } = look;
  const hair = hairShape(look), grows = growsIn(look), crop = style === 'crop', most = hangs(look) ? 0.95 : Math.PI;
  const on: Shape = (x, y, z) => Math.min(hair(x, y, z), bare(x, y, z) - 0.0004);
  /** Nobody's hairline was drawn with a ruler. */
  const wander = (a: number) => (Math.sin(a * 23 + i) + Math.sin(a * 41 + i * 3) * 0.7 + Math.sin(a * 9 + i * 5)) * 0.0007;
  const along = (from: number, to: number) => (rnd: () => number): V3 | null => {
    const s = rnd() < 0.5 ? -1 : 1, a = most * rnd() ** 1.25, [dx, dz] = [Math.sin(a), -Math.cos(a)];
    const d = from + (to - from) * Math.sqrt(rnd()) + wander(a * s);
    // How far in goes evenly with how high up.
    const [low, high] = [grows(dx, 1.6, dz), grows(dx, 1.7, dz)], y = 1.6 + ((d - low) / (high - low)) * 0.1;
    const l = toSurface(bare, [0, y, 0], [dx, 0, dz]), p: V3 = [dx * l * s, y, dz * l];
    return ears(...p) > 0.0005 ? p : null;
  };
  const base = { on, comb: combOf(look), weights: hairWeights(look), single: true };
  const few = plain ? 0.45 : 1, thick: [number, number] = plain ? [0.0004, 0.00056] : [0.00023, 0.00034];
  return settled(i, grow([
    { ...base, count: (crop ? 4400 : 3800) * few, root: along(-0.002, crop ? 0.015 : 0.011), long: crop ? [0.014, 0.03] : [0.026, 0.05], wide: thick, lift: crop ? [0.0026, 0.003] : [0.0016, 0.0014], steps: plain ? 4 : 5, seed: 511 + i },
    // Down that never grew long.
    { ...base, count: 700 * few, root: along(-0.0045, 0.003), long: [0.004, 0.011], wide: [0.0002, 0.0003], lift: [0.0008, 0.0014], steps: 3, seed: 611 + i },
  ]));
});

function beardShape(look: Look): Shape {
  const long = look.beard === 2;
  // Thin wherever it stops.
  const full: Shape = (x, y, z) => step(0, 0.022, beardTop(x, y, z)) * step(-0.002, 0.014, beardBack(x, y, z)) * (z < -0.05 ? step(-0.001, 0.014, mouthGap(x, y, z)) : 1);
  const grow_: Shape = (x, y, z) => bare(x, y, z) - (long ? 0.012 : 0.0055) * full(x, y, z) + strands(x, y, z, 0.0012);
  const body = long ? blend(0.022, grow_, limb([0, 1.572, -0.078], [0, 1.51, -0.086], 0.024, 0.011)) : grow_;
  const trimmed = carve(0.004, body, beardTop, beardBack, mouthGap, (_x, y, z) => y - 1.5 - step(-0.05, 0, z) * 0.05);
  return blend(0.004, trimmed, both(chain([[0.002, 1.6205, -0.1105], [0.0155, 1.6165, -0.106], [0.0275, 1.604, -0.094]], [0.0032, 0.0034, 0.0024])));
}
/** Below nothing above where it starts on the cheeks. */
const beardTop: Shape = (x, y, z) => 1.619 + step(-0.075, -0.018, z) * 0.044 - Math.max(0, 0.03 - Math.abs(x)) * 0.06 - y;
/** In front of the ear, and round under it. */
const beardBack: Shape = (x, y, z) => Math.min(0.01 * step(1.628, 1.602, y) - 0.007 - z, ears(x, y, z) - 0.001);
const mouthGap = ellipsoid([0, 1.6035, -0.108], [0.0262, 0.0128, 0.03]);
const beardComb: Combed = (x, y, z) => {
  const lip = step(1.606, 1.615, y) * step(0.034, 0.024, Math.abs(x)) * step(-0.08, -0.092, z);
  return [-x * 6 * (1 - lip) + Math.sign(x) * lip * 0.85, -1, -0.25 * (1 - lip)];
};

const beardPiece = (i: number) => !LOOKS[i].beard ? null : piece(`beard${i}`, function* (k) {
  const g = yield* polygonise(beardShape(LOOKS[i]), [-0.09, 1.48, -0.13], [0.09, 1.675, 0.02], 0.0064 * k, {
    weights: beardWeights,
    tint: (x, y, z) => { const t = 0.86 + strands(x, y, z, 0.3); return [t, t, t]; },
  });
  combed(g, beardComb, (x, _y, z) => Math.atan2(x, 0.025 - z) * 0.085, (x, y, z) => Math.min(beardTop(x, y, z) - 0.002, z < -0.06 ? mouthGap(x, y, z) * 1.6 : 1, beardBack(x, y, z) - 0.002, (bare(x, y, z) + 0.0002) * 6));
  yield;
  return carried(i, peeled(g, bare)).translate(0, -DROP, 0);
}, 0.6);
const beardWeights: Skin['weights'] = (x, y, z) => {
  const j = jawAt(x, y, z);
  return [[Bone.Head, 1 - j], [Bone.Jaw, j]];
};
const whiskerPiece = (i: number) => !LOOKS[i].beard ? null : piece(`whiskers${i}`, () => {
  const look = LOOKS[i];
  const long = look.beard === 2;
  const beard = beardShape(look);
  const on: Shape = (x, y, z) => Math.min(beard(x, y, z), bare(x, y, z) - 0.0006);
  const base = { on, comb: beardComb, weights: beardWeights, wide: [0.0032, 0.0052] as [number, number], steps: 4, stop: ((x, y, z) => mouthGap(x, y, z) + 0.0022) as Shape };
  const from = (heart: V3, ok: (p: V3) => boolean) => (rnd: () => number): V3 | null => {
    const d = anyWay(rnd);
    if (d[2] > 0.35) return null;
    const l = toSurface(on, heart, d);
    const p: V3 = [heart[0] + d[0] * l, heart[1] + d[1] * l, heart[2] + d[2] * l];
    return p[2] < 0.002 && ok(p) ? p : null;
  };
  const chin = from([0, 1.585, -0.04], (p) => p[1] < 1.665 && p[1] > 1.5 && Math.min(beardTop(...p), beardBack(...p)) > 0.005);
  return settled(i, grow([
    { ...base, count: long ? 900 : 950, root: chin, long: long ? [0.024, 0.042] : [0.01, 0.017], lift: long ? [0.0034, 0.003] : [0.0018, 0.0028], seed: 51 + i },
  ]));
});

/** And the same for a beard: round its edge, and all of what's on the lip. */
const stubblePiece = (i: number, plain: boolean) => !LOOKS[i].beard ? null : piece(`stubble${i}${plain}`, () => {
  const look = LOOKS[i], long = look.beard === 2, beard = beardShape(look);
  const on: Shape = (x, y, z) => Math.min(beard(x, y, z), bare(x, y, z) - 0.0003);
  /** How far in from the edge, whichever is nearest. */
  const within: Shape = (x, y, z) => Math.min(beardTop(x, y, z), z < -0.06 ? mouthGap(x, y, z) : 1, beardBack(x, y, z), y - 1.5 - step(-0.05, 0, z) * 0.05);
  const onLip = (p: V3) => p[1] > 1.6135 - step(0.004, 0.027, Math.abs(p[0])) * 0.007 && p[1] < 1.6262 && Math.abs(p[0]) < 0.03 && p[2] < -0.08;
  const from = (heart: V3, ok: (p: V3, rnd: () => number) => boolean) => (rnd: () => number): V3 | null => {
    const d = anyWay(rnd);
    if (d[2] > 0.35) return null;
    const l = toSurface(bare, heart, d), p: V3 = [heart[0] + d[0] * l, heart[1] + d[1] * l, heart[2] + d[2] * l];
    return ok(p, rnd) ? p : null;
  };
  const base = { on, comb: beardComb, weights: beardWeights, single: true, tries: 60, steps: plain ? 3 : 4, stop: ((x, y, z) => mouthGap(x, y, z) + 0.004) as Shape };
  const few = plain ? 0.45 : 1, wide: [number, number] = plain ? [0.0004, 0.00056] : [0.00023, 0.00034];
  return settled(i, grow([
    { ...base, wide, count: 3000 * few, long: long ? [0.01, 0.022] : [0.005, 0.0105], lift: long ? [0.0022, 0.0026] : [0.0014, 0.0024], seed: 151 + i,
      root: from([0, 1.59, -0.04], (p, rnd) => { const d = within(...p); return !onLip(p) && d > -0.002 && d < 0.014 && rnd() < (d + 0.0025) / 0.007; }) },
    // Down over the edge of the lip, but not into the mouth.
    { ...base, wide, count: 2000 * few, long: [0.006, 0.0125], lift: plain ? [0.0038, 0.0034] : [0.0022, 0.0028], seed: 171 + i, on: (x, y, z) => bare(x, y, z) - 0.0002, stop: (x, y) => y - 1.6115 + step(0.004, 0.027, Math.abs(x)) * 0.0085,
      root: from([0, 1.61, -0.07], (p, rnd) => onLip(p) && rnd() < step(1.6265, 1.6225, p[1]) * step(0.03, 0.024, Math.abs(p[0])) * (0.35 + 0.65 * step(0.0006, 0.003, Math.abs(p[0])))) },
  ]));
});

// ---------- Hands and arms ----------

type Grip = 'fist' | 'open' | 'loose';

function handShape(grip: Grip): Shape {
  const wx = 0.7;
  const palm = slab([wx + 0.05, ARM_Y, 0.01], [0.043, 0.041, 0.0145], 0.013);
  const digits: Shape[] = [];
  // Fingers are thicker at the joints than between them, and flat at the ends where the nails are.
  const finger = (points: Array<readonly [number, number, number]>, radii: number[]) => blend(0.004, chain(points as V3[], radii.map((r) => r * 0.93)), ...points.slice(1, -1).map((p, k) => ball(p, radii[k + 1] * 1.06)));
  for (let i = 0; i < 4; i++) {
    const y = ARM_Y + 0.0305 - i * 0.0203;
    const len = [0.92, 1, 0.95, 0.78][i];
    const root = wx + 0.086;
    const fan = (k: number) => ARM_Y + (y - ARM_Y) * k;
    if (grip === 'open') digits.push(finger([[root, y, 0.01], [root + 0.043 * len, fan(1.18), 0.006], [root + 0.08 * len, fan(1.28), -0.003]], [0.0103, 0.0092, 0.0073]));
    // At rest, each finger curls a little more than the one before.
    else if (grip === 'loose') digits.push(finger([[root, y, 0.01], [root + 0.036 * len, fan(1.02), -0.006 - i * 0.002], [root + 0.05 * len, fan(1.02), -0.032 - i * 0.002], [root + 0.042 * len, fan(1), -0.05]], [0.0106, 0.0096, 0.0086, 0.0072]));
    else digits.push(finger([[root, y, 0.012], [wx + 0.109, y, -0.008], [wx + 0.1, y, -0.036], [wx + 0.072, y, -0.038]], [0.0112, 0.0108, 0.0098, 0.0085]));
  }
  const thumb = grip === 'open'
    ? chain([[wx + 0.022, ARM_Y + 0.03, 0.002], [wx + 0.052, ARM_Y + 0.064, -0.01], [wx + 0.078, ARM_Y + 0.078, -0.014]], [0.016, 0.0112, 0.0085])
    : grip === 'loose' ? chain([[wx + 0.022, ARM_Y + 0.03, 0], [wx + 0.052, ARM_Y + 0.05, -0.02], [wx + 0.082, ARM_Y + 0.046, -0.034]], [0.0165, 0.0115, 0.0085])
    : chain([[wx + 0.022, ARM_Y + 0.03, 0], [wx + 0.05, ARM_Y + 0.047, -0.022], [wx + 0.082, ARM_Y + 0.043, -0.041]], [0.017, 0.0118, 0.009]);
  const wrist = limb([wx - 0.05, ARM_Y, 0.01], [wx + 0.02, ARM_Y, 0.01], 0.0275, 0.026);
  // Knuckles, the cords behind them, and the ball of the thumb.
  const back = blend(0.006, ...[0, 1, 2, 3].flatMap((i) => {
    const y = ARM_Y + 0.0305 - i * 0.0203;
    return [ball([wx + 0.087, y, 0.0165], 0.0082), limb([wx + 0.02, ARM_Y + (y - ARM_Y) * 0.35, 0.0175], [wx + 0.082, y, 0.0185], 0.003, 0.0036)];
  }));
  return blend(0.009, wrist, palm, thumb, limb([wx + 0.02, ARM_Y + 0.022, -0.002], [wx + 0.045, ARM_Y + 0.036, -0.008], 0.0155, 0.0125), back, blend(0.0022, ...digits));
}

const rightHand = (grip: Grip) => piece(`hand-${grip}`, (k) =>
  polygonise(handShape(grip), [0.64, ARM_Y - 0.065, -0.06], [0.89, ARM_Y + 0.1, 0.045], 0.0068 * k, {
    weights: (x) => { const w = step(0.675, 0.715, x); return [[Bone.ForeR, 1 - w], [Bone.HandR, w]]; },
    tint: (x) => { const t = step(0.8, 0.9, x) * 0.12; return [1, 1 - t, 1 - t]; },
  }));

const leftHand = (grip: Grip, fine = false) => once(`left-${grip}${fine}`, () => {
  const g = finish(fine ? rightHand(grip).fine! : rightHand(grip)).clone();
  const { position, normal, skinIndex } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    position.setX(i, -position.getX(i));
    normal.setX(i, -normal.getX(i));
    for (let c = 0; c < 4; c++) {
      const bone = skinIndex.getComponent(i, c);
      if (bone >= Bone.UpperR && bone <= Bone.HandR) skinIndex.setComponent(i, c, bone + 3);
    }
  }
  // Mirroring turns triangles inside out, so reverse them.
  const index = g.index!;
  for (let i = 0; i < index.count; i += 3) {
    const t = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, t);
  }
  return g;
});

export const armWeights: Skin['weights'] = (x, y) => {
  const s = x > 0 ? 0 : 3;
  const ax = Math.abs(x);
  const chest = 1 - step(0.13, 0.225, ax - (ARM_Y - y) * 0.15);
  const fore = step(0.4, 0.51, ax);
  return [[Bone.Chest, chest], [Bone.UpperR + s, (1 - chest) * (1 - fore)], [Bone.ForeR + s, (1 - chest) * fore]];
};

/** Leather wraps on the forearms, showing below the sleeve. */
const bracerPiece = piece('bracer', (k) => {
  const wrap = limb([0.5, ARM_Y, 0.01], [0.675, ARM_Y, 0.01], 0.042, 0.0315);
  return polygonise(both((x, y, z) => smax(wrap(x, y, z) - 0.0016 * Math.sin((x + y * 0.35) * 260), Math.abs(x - 0.59) - 0.088, 0.006)),
    [-0.7, ARM_Y - 0.06, -0.05], [0.7, ARM_Y + 0.06, 0.07], 0.0105 * k, { weights: armWeights });
});

// ---------- Clothes ----------

export const torso: Shape = blend(0.06,
  ellipsoid([0, 1.33, 0.004], [0.158, 0.17, 0.106]),
  limb([-0.15, 1.435, 0.014], [0.15, 1.435, 0.014], 0.06),
  ellipsoid([0, 1.09, 0.002], [0.146, 0.17, 0.103]),
  ellipsoid([0, 0.96, 0.006], [0.152, 0.12, 0.112]),
  both(limb([0.02, 1.525, 0.03], [0.13, 1.455, 0.016], 0.036, 0.05)),
);
/** Half the width of the collar's opening at a height, and half the width of its bands. */
export const collarAt = (y: number) => 0.064 - ((1.5 - y) / 0.42) * 0.072;
export const COLLAR = 0.022;

const sleeve: Shape = both((x, y, z) => {
  const round_ = Math.atan2(z - 0.01, y - ARM_Y);
  const fold = (0.0042 * Math.sin(x * 96 + Math.sin(round_ * 2 + x * 9) * 1.7) + 0.0026 * Math.sin(x * 61 - round_ * 1.5)) * step(0.22, 0.42, x) * step(0.6, 0.53, x);
  const outer = smin(
    limb([0.15, ARM_Y - 0.012, 0.012], [0.45, ARM_Y - 0.008, 0.012], 0.071, 0.06)(x, y, z),
    limb([0.45, ARM_Y - 0.008, 0.012], [0.575, ARM_Y - 0.022, 0.012], 0.06, 0.082)(x, y, z), 0.03);
  const end = x - 0.575;
  const hollow = limb([0.56, ARM_Y - 0.021, 0.012], [0.64, ARM_Y - 0.03, 0.012], 0.049, 0.062)(x, y, z);
  return smax(smax(outer - fold, end, 0.008), -hollow, 0.006);
});

/** Cloth pulled in by the sash, hanging from the shoulders. */
const hung: Shape = (x, y, z) => {
  const a = Math.atan2(x, -z);
  const low = step(1.3, 1.1, y) * step(1.02, 1.07, y);
  return torso(x, y, z) - 0.0052 * Math.sin(a * 11 + Math.sin(y * 21) * 0.8) * low - 0.0042 * Math.sin(a * 4 + (y - 1.2) * 26 * Math.sign(x)) * step(1.02, 1.15, y) * step(1.46, 1.36, y) - low * 0.004;
};

const tunicPiece = piece('tunic', (k) => polygonise(
  carve(0.012, blend(0.03, hung, sleeve), limb([0, 1.47, 0.012], [0, 1.6, 0.02], 0.058, 0.08)),
  [-0.62, 0.86, -0.15], [0.62, 1.56, 0.16], 0.0155 * k, {
    weights: (x, y, z) => {
      if (Math.abs(x) > 0.13 && y > 1.3) return armWeights(x, y, z);
      return bodyWeights(y);
    },
    // Undyed linen shows in the V of the collar.
    tint: (x, y, z) => {
      const inside = z < 0 && y > 1.2 && Math.abs(x) < collarAt(y) ? 1 : 0;
      return [1 + inside * 0.75, 1 + inside * 0.8, 1 + inside * 0.85];
    },
  }), 0.62);

export const bodyWeights = (y: number): Weights => {
  const chest = step(1.12, 1.3, y);
  const hips = 1 - step(0.95, 1.1, y);
  return [[Bone.Chest, chest], [Bone.Hips, hips], [Bone.Spine, Math.max(0, 1 - chest - hips)]];
};

/** Distance along a ray from inside the body to where it leaves the cloth. */
function toSurface(f: Shape, from: readonly [number, number, number], dir: readonly [number, number, number]) {
  let inside = 0;
  let outside = 0.3;
  for (let i = 0; i < 14; i++) {
    const m = (inside + outside) / 2;
    if (f(from[0] + dir[0] * m, from[1] + dir[1] * m, from[2] + dir[2] * m) < 0) inside = m; else outside = m;
  }
  return inside;
}

/** Where the pattern goes on a band: across it from -1 to 1, along it in metres, and 1 for there being one. */
const withTrim = (g: THREE.BufferGeometry, sewn: number[]) => g.setAttribute('trim', new THREE.Float32BufferAttribute(sewn, 3));

/** The coloured collar: from the hood down the chest, meeting at the sash. */
const stoleGeometry = () => once('stole', () => {
  const chest = blend(0.03, torso, sleeve);
  const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [], sewn: number[] = [];
  const rows = 44;
  const across = [[-1, -0.004], [-0.86, 0.008], [0, 0.0095], [0.86, 0.008], [1, -0.004]];
  for (const s of [1, -1]) {
    const start = pos.length / 3;
    for (let j = 0; j <= rows; j++) for (const [u, out] of across) {
      const y = 1.495 - (j / rows) * 0.465;
      const x = s * collarAt(y) + u * COLLAR;
      // The right side laps over the left.
      const z = -toSurface(chest, [x, y, 0], [0, 0, -1]) - out - (s > 0 ? 0.004 : 0);
      pos.push(x, y, z);
      const shade = Math.abs(u) === 1 ? 0.6 : 1;
      col.push(shade, shade, shade);
      sewn.push(u, 1.495 - y, 1);
      pushWeights(bodyWeights(y), si, sw);
    }
    const n = across.length;
    for (let j = 0; j < rows; j++) for (let i = 0; i < n - 1; i++) {
      const q = start + j * n + i;
      tris.push(q, q + 1, q + n, q + 1, q + n + 1, q + n);
    }
  }
  return withTrim(skinned(pos, null, col, si, sw, tris), sewn);
});

/** A hood, worn down: a roll of cloth round the neck and a pouch on the back. */
const cowlPiece = piece('cowl', (k) => {
  const roll: Shape = (x, y, z) => {
    const zz = z - 0.022;
    const a = Math.atan2(zz, x);
    // Dips at the front and rides up behind, the way a heavy collar does.
    const cy = 1.518 + Math.sin(a) * 0.022 - Math.max(0, -Math.sin(a)) ** 4 * 0.034;
    const ring = Math.hypot(x / 1.12, zz) - 0.088;
    return Math.hypot(ring, (y - cy) * 0.86) - 0.0305 - 0.0035 * Math.sin(a * 9 + y * 60);
  };
  // The empty hood drapes from the collar, gathers to a point, and gapes at the top.
  const drape = blend(0.05,
    ellipsoid([0, 1.475, 0.105], [0.118, 0.07, 0.055]),
    ellipsoid([0, 1.395, 0.122], [0.082, 0.095, 0.042]),
    limb([0, 1.36, 0.122], [0, 1.275, 0.112], 0.04, 0.012));
  const folds: Shape = (x, y, z) => drape(x, y, z) + 0.0032 * Math.cos((y + x * x * 9 + x * 0.12) * 66) * step(0.03, 0.08, z) * step(1.29, 1.36, y);
  const pouch = carve(0.025, folds, ellipsoid([0, 1.552, 0.125], [0.082, 0.05, 0.03]));
  return polygonise(blend(0.035, roll, pouch), [-0.15, 1.24, -0.12], [0.15, 1.6, 0.21], 0.012 * k, { weights: rigid(Bone.Chest) });
}, 0.6);

const trouserPiece = piece('trousers', (k) => polygonise(both(blend(0.02,
  limb([0.09, 0.93, 0.004], [0.1, 0.52, -0.002], 0.082, 0.062),
  limb([0.1, 0.52, -0.002], [0.1, 0.33, 0.014], 0.062, 0.044),
)), [-0.2, 0.26, -0.11], [0.2, 0.8, 0.11], 0.017 * k, {
  weights: (x, y) => {
    const s = x > 0 ? 0 : 3;
    const hip = step(0.86, 0.99, y);
    const shin = step(0.57, 0.44, y);
    return [[Bone.Hips, hip], [Bone.ThighR + s, (1 - hip) * (1 - shin)], [Bone.ShinR + s, shin]];
  },
}), 1);

const bootPiece = piece('boots', (k) => {
  const shape = both(blend(0.022,
    limb([0.1, 0.38, 0.014], [0.1, 0.12, 0.022], 0.064, 0.047),
    limb([0.1, 0.05, 0.05], [0.103, 0.038, -0.115], 0.046, 0.04),
    limb([0.1, 0.1, 0.012], [0.102, 0.05, -0.07], 0.046, 0.04),
  ));
  const cuff = both((x, y, z) => Math.hypot(Math.hypot(x - 0.1, z - 0.014) - 0.062, (y - 0.375) * 0.6) - 0.011);
  return polygonise((x, y, z) => smax(smin(shape(x, y, z), cuff(x, y, z), 0.01), Math.max(0.004 - y, y - 0.41), 0.01),
    [-0.18, -0.035, -0.18], [0.18, 0.43, 0.12], 0.0135 * k, {
      weights: (x, y, z) => {
        const s = x > 0 ? 0 : 3;
        const foot = step(0.15, 0.075, y + Math.max(0, z) * 0.3);
        const toes = foot * step(-0.055, -0.105, z);
        return [[Bone.ShinR + s, 1 - foot], [Bone.FootR + s, foot - toes], [x > 0 ? Bone.ToesR : Bone.ToesL, toes]];
      },
      tint: (_x, y) => { const t = y < 0.018 ? 0.55 : 1; return [t, t, t]; },
    });
}, 0.62);

const WAIST = 1.0;
const HEM = 0.37;
const skirtRadius = (a: number, v: number) => {
  const fold = v * (0.07 * Math.sin(a * 9 + 0.6) + 0.045 * Math.sin(a * 14 + 2.1));
  const flare = 1 + v * (0.68 + fold);
  return { x: 0.153 * flare, z: 0.117 * (flare + v * 0.32), fold };
};
/** Cloth follows the legs more the lower it hangs, and trails behind when its wearer moves. */
const clothWeights = (x: number, v: number, front: number): Weights => {
  const right = step(-0.1, 0.1, x);
  const free = step(0, 0.55, v);
  const low = step(0.6, 1, v) * 0.22;
  const hem = v * (0.44 - front * 0.3);
  const leg = free * (1 - hem);
  return [[Bone.Hips, (1 - free) * (1 - hem)], [Bone.Hem, hem], [Bone.ThighR, leg * right * (1 - low)], [Bone.ThighL, leg * (1 - right) * (1 - low)]];
};

/** Smooths the shading where the first and last columns of a tube meet. */
function closeSeam(g: THREE.BufferGeometry, around: number, rows: number) {
  const n = g.attributes.normal;
  for (let j = 0; j < rows; j++) {
    const p = j * (around + 1);
    const q = p + around;
    const v = new THREE.Vector3(n.getX(p) + n.getX(q), n.getY(p) + n.getY(q), n.getZ(p) + n.getZ(q)).normalize();
    n.setXYZ(p, v.x, v.y, v.z);
    n.setXYZ(q, v.x, v.y, v.z);
  }
  return g;
}

const skirtGeometry = (fine = false) => once(`skirt${fine}`, () => {
  const around = fine ? 144 : 72;
  const rows = fine ? 30 : 14;
  const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= around; i++) {
    const v = j / rows;
    const a = (i / around) * Math.PI * 2;
    const r = skirtRadius(a, v);
    const x = Math.cos(a) * r.x;
    pos.push(x, WAIST + (HEM - WAIST) * v + r.fold * 0.05, Math.sin(a) * r.z + 0.004);
    const shade = 0.9 + r.fold * 2.1 - (j === rows ? 0.1 : 0);
    col.push(shade, shade, shade);
    pushWeights(clothWeights(x, v, Math.max(0, -Math.sin(a))), si, sw);
    if (j < rows && i < around) {
      const p = j * (around + 1) + i;
      tris.push(p, p + 1, p + around + 1, p + 1, p + around + 2, p + around + 1);
    }
  }
  return closeSeam(skinned(pos, null, col, si, sw, tris), around, rows + 1);
});

/** Two coloured tails hanging from the sash over the front of the robe. */
const tailGeometry = () => once('tails', () => {
  const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [], sewn: number[] = [];
  const rows = 24;
  const across = 6;
  for (const [centre, end] of [[0.036, 0.88], [-0.036, 0.8]]) {
    const start = pos.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= across; i++) {
      const v = (j / rows) * end;
      const u = (i / across) * 2 - 1;
      const x = centre * (1 + v * 0.5) + u * 0.029;
      const a = Math.atan2(-Math.sqrt(Math.max(0, 1 - (x / 0.2) ** 2)), x / 0.2);
      const z = Math.sin(a) * skirtRadius(a, v).z - 0.012;
      pos.push(x, WAIST + 0.02 + (HEM - WAIST) * v, z);
      const t = j === rows ? 0.7 : 1 - Math.abs(u) * 0.08;
      col.push(t, t, t);
      sewn.push(u, v * (WAIST - HEM), 1);
      pushWeights(clothWeights(x, v, 1), si, sw);
      if (j < rows && i < across) {
        const p = start + j * (across + 1) + i;
        tris.push(p, p + across + 1, p + 1, p + 1, p + across + 1, p + across + 2);
      }
    }
  }
  return withTrim(skinned(pos, null, col, si, sw, tris), sewn);
});

/** A band round the waist. The profile lists height and how far it stands out, bottom to top. */
export const bandGeometry = (key: string, y: number, profile: Array<[number, number]>) => once(key, () => {
  const around = 48;
  const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [];
  profile.forEach(([dy, out], j) => {
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const r = toSurface(torso, [0, y + dy, 0.004], [c, 0, s]) + out;
      pos.push(c * r, y + dy, s * r + 0.004);
      const shade = 0.55 + Math.min(1, Math.max(0, out) / 0.013) * 0.45;
      col.push(shade, shade, shade);
      pushWeights(bodyWeights(y), si, sw);
      if (j < profile.length - 1 && i < around) {
        const q = j * (around + 1) + i;
        tris.push(q, q + around + 1, q + 1, q + 1, q + around + 1, q + around + 2);
      }
    }
  });
  return closeSeam(skinned(pos, null, col, si, sw, tris), around, profile.length);
});
const sashGeometry = () => bandGeometry('sash', 1.035, [
  [-0.056, -0.008], [-0.052, 0.013], [-0.034, 0.018], [-0.024, 0.0125], [0, 0.017], [0.024, 0.0125], [0.034, 0.018], [0.052, 0.013], [0.056, -0.008],
]);
const beltGeometry = () => bandGeometry('belt', 1.035, [[-0.016, 0.008], [-0.015, 0.0235], [0, 0.025], [0.015, 0.0235], [0.016, 0.008]]);

const bucklePiece = piece('buckle', (k) => polygonise(
  carve(0.003, slab([0, 1.035, -0.128], [0.026, 0.021, 0.008], 0.005), slab([0, 1.035, -0.135], [0.016, 0.011, 0.02], 0.003)),
  [-0.035, 1.005, -0.145], [0.035, 1.065, -0.112], 0.0035 * (k + 1) / 2, { weights: (_x, y) => bodyWeights(y) }));

/** Several things in one, so that they're drawn in one go. The first few throw a shadow. Nobody can see a buckle's, nor `small` things from far off. */
const together = (key: string, parts: Array<Piece | ((fine: boolean) => THREE.BufferGeometry)>, shades: number, small = 0): Piece => {
  const start = (fine: boolean) => function* (): Job {
    const made: THREE.BufferGeometry[] = [];
    for (const p of parts) made.push(typeof p === 'function' ? p(fine) : yield* ((fine && p.fine) || p).start());
    const g = joined(made, shades);
    return fine ? g : roughly(g, joined(made.slice(0, made.length - small).map((m) => rough(m)), shades));
  };
  return { key, start: start(false), fine: { key: `${key}+`, start: start(true) } };
};
/** What everybody wears, whatever goes over it. What can be seen from both sides has to be drawn another way than what can't. */
const robePiece = together('robe', [tunicPiece, trouserPiece, bootPiece, cowlPiece, bracerPiece, beltGeometry, bucklePiece], 3, 1);
const clothPiece = together('cloth', [skirtGeometry, stoleGeometry, sashGeometry, tailGeometry], 1);

/**
 * Hip, knee and ankle of each leg. The robe is held outside these, so knees push the cloth instead of poking through.
 * Of several things in one, each has a gap of its own, or none if it doesn't hang that low.
 */
function overLegs(m: THREE.MeshStandardMaterial, legs: THREE.Vector3[], gap: number | number[]) {
  const before = m.onBeforeCompile.bind(m);
  const key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms.legs = { value: legs };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec3 legs[6];
        vec3 clear(vec3 p, vec3 a, vec3 b, float r) {
          vec3 ab = b - a;
          vec3 axis = a + ab * clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
          vec3 away = p - axis;
          float d = max(length(away), 0.001);
          return p + away / d * max(0.0, r - d);
        }
        // How far out the cloth has to go to lie over a leg that has come up under it, and past it on either side.
        float drape(vec3 p, vec3 way, vec3 a, vec3 b, float r, float from, float upTo) {
          vec3 u = b - a, w = p - a;
          float uu = dot(u, u), un = dot(u, way), wn = dot(w, way);
          float s = clamp((dot(u, w) - un * wn) / max(uu - un * un, 0.0004), 0.0, 1.0);
          float t = s * un - wn;
          float d = length(w + way * t - u * s);
          return clamp(t + sqrt(max(r * r - d * d, 0.0)), 0.0, 0.42) * smoothstep(r + 0.085, r * 0.75, d) * smoothstep(from, from + 0.4, s) * (1.0 - smoothstep(upTo * 0.4, upTo, s));
        }`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        float gap = ${typeof gap === 'number' ? gap.toFixed(3) : `float[${gap.length}](${gap.map((g) => g.toFixed(3)).join()})[int(part)]`};
        if (gap > 0.0) {
          vec3 way = normalize((skinMatrix * vec4(position.x, 0.0, position.z, 0.0)).xyz + vec3(0.0, 0.0001, 0.0));
          float out_ = 0.0;
          for (int i = 0; i < 6; i += 3) {
            out_ = max(out_, drape(transformed, way, legs[i], legs[i + 1], 0.092 + gap, 0.12, 9.0));
            out_ = max(out_, drape(transformed, way, legs[i + 1], legs[i + 2], 0.082 + gap, -1.0, 0.8));
          }
          transformed += way * out_;
          // It folds under the belt, and never over it.
          float over = transformed.y - max(legs[0].y, legs[3].y) - 0.035 - gap;
          transformed.y -= over > 0.0 ? over * over / (over + 0.05) * step(0.02, 1.0 - position.y) : 0.0;
          for (int i = 0; i < 6; i += 3) {
            transformed = clear(transformed, legs[i], legs[i + 1], 0.092 + gap);
            transformed = clear(transformed, legs[i + 1], legs[i + 2], 0.074 + gap);
          }
        }`);
  };
  m.customProgramCacheKey = () => `${key()} legs${gap}`;
}

// ---------- Putting a person together ----------

export interface Person {
  /** Contains the skin and clothes. Bones live in the same space. */
  group: THREE.Group;
  bones: THREE.Bone[];
  /** Hip, knee and ankle, right then left: keep these up to date so the robe hangs clear of the legs. */
  legs: THREE.Vector3[];
  eyes: THREE.Object3D[];
  /** Three shapes for each hand; show one at a time. */
  hands: Record<'right' | 'left', Record<Grip, THREE.Object3D>>;
  /** Someone a long way off needs neither eyelids nor sixty thousand triangles, and someone up close needs more of both. */
  seen: (far: boolean, close: boolean) => void;
  /** Whether what they need close up is still being made. */
  waiting: () => boolean;
  /** What the face is doing. x shuts the eyes, y draws the corners of the mouth back, z rounds the lips, and w lifts the brows. */
  doing: THREE.Vector4;
  dispose: () => void;
}

/** Around anybody, whatever they're doing. */
const REACH = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.4);

/** `covered` leaves out the hair, for people with something over it. `garb` is what goes over the plain robe, and `quilt` how well it's padded. */
export function makePerson(lookIndex: number, plain: number, dye: THREE.ColorRepresentation, covered = false, garb?: string, quilt = 0): Person {
  const wool = woolOf(garb, plain);
  const look = LOOKS[lookIndex];
  const group = new THREE.Group();
  const bones = JOINTS.map(([x, y, z]) => {
    const b = new THREE.Bone();
    b.position.set(x, y, z);
    group.add(b);
    return b;
  });
  const skeleton = new THREE.Skeleton(bones, JOINTS.map(([x, y, z]) => new THREE.Matrix4().makeTranslation(-x, -y, -z)));
  const made: THREE.Material[] = [];
  const material = (color: THREE.ColorRepresentation, roughness = 0.95, extra: THREE.MeshStandardMaterialParameters = {}) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, vertexColors: true, ...extra });
    made.push(m);
    return m;
  };
  const worn: Array<{ mesh: THREE.SkinnedMesh; near: THREE.BufferGeometry; fine?: Piece; always?: boolean }> = [];
  const wear = (what: THREE.BufferGeometry | Piece, m: THREE.Material, shadow = false, fine?: Piece) => {
    const mesh = new THREE.SkinnedMesh('key' in what ? finish(what) : what, m);
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.boundingSphere = REACH;
    worn.push({ mesh, near: mesh.geometry, fine: fine ?? ('key' in what ? what.fine : undefined) });
    mesh.castShadow = shadow;
    if (mesh.geometry.attributes.part) {
      mesh.onBeforeShadow = (_r, _o, _c, _s, g) => { g.drawRange.count = g.groups[0].count; };
      mesh.onAfterShadow = (_r, _o, _c, _s, g) => { g.drawRange.count = Infinity; };
    }
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const doing = { value: new THREE.Vector4() };
  const head = headOf(lookIndex);
  const orb = new THREE.Vector4(head.eye[0], head.eye[1] - DROP, head.eye[2], head.size);
  const face: Complexion = { woman: look.woman, hair: look.hair, age: look.age, freckles: look.freckles ?? 0, stubble: look.woman ? 0 : look.beard ? 0.4 : 0.8, shaven: look.style !== 'bald' && !covered };
  const skin = fleshed(living(material(look.skin, 0.62, { emissive: look.skin, emissiveIntensity: 0.07 }), doing, orb), face);
  const hair = hairy(material(look.hair, 0.6), false);
  const dark = (share: number) => new THREE.Color(wool).multiplyScalar(share);
  // A little darker than the blade, or the white one glows and hides its wearer's face.
  const cord = new THREE.Color(dye).multiplyScalar(0.7);
  const leather = { color: new THREE.Color(0x4a3024), rough: 0.65, kind: 'leather' } as const, dyed = { color: cord, rough: 0.85, lit: 0.1, kind: 'cloth', coarse: 0.6, trim: true } as const;
  // In the order they're in in the shapes.
  const robe = outfit(material(0xffffff), [
    { color: dark(1), rough: 0.95, kind: 'cloth', folds: 0.0065 },
    { color: dark(0.42), rough: 1, kind: 'cloth', coarse: 1.2 },
    leather,
    { color: dark(0.8), rough: 1, kind: 'cloth', coarse: 1.5 },
    leather,
    leather,
    { color: new THREE.Color(0xc9a352), rough: 0.35, metal: 0.75, kind: 'metal' },
  ]);
  const cloth = outfit(material(0xffffff, 0.95, { side: THREE.DoubleSide }), [{ color: dark(0.92), rough: 0.95, kind: 'cloth', folds: 0.006 }, dyed, dyed, dyed]);
  const legs = Array.from({ length: 6 }, (_, i) => new THREE.Vector3(i < 3 ? 0.1 : -0.1, 0.92 - (i % 3) * 0.4, 0));
  overLegs(cloth, legs, [0.006, 0, 0, 0.02]);

  wear(covered ? hiddenPiece(lookIndex) : headPiece(lookIndex), skin, true);
  worn[0].always = true;
  // What there is at every setting but the better ones.
  const drawn: THREE.Object3D[] = [];
  const [locks, beard] = covered ? [null, null] : [hairPiece(lookIndex), beardPiece(lookIndex)];
  const cap = locks && wear(locks, hair, true);
  if (beard) wear(beard, hair);
  // And what there is only then.
  const close: Array<{ mesh: THREE.SkinnedMesh; piece: Piece; plain: boolean; rich: boolean }> = [];
  /** `plain` for what there is up close at every setting, or without `rich`, only at the simpler ones. */
  const add = (p: Piece | null, m: THREE.Material, plain = false, rich = true) => {
    if (!p) return;
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), m);
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.boundingSphere = REACH;
    mesh.receiveShadow = true;
    mesh.visible = false;
    group.add(mesh);
    close.push({ mesh, piece: p, plain, rich });
  };
  const lash = hairlets(new THREE.Color(look.hair).multiplyScalar(0.3), doing, orb), bristle = hairlets(browColor(look), doing, orb);
  made.push(lash, bristle);
  if (!covered) {
    add(browPiece(lookIndex), bristle, true);
    add(lashPiece(lookIndex), lash, true);
    add(teethPiece(lookIndex), toothed(material(0xffffff, 0.4, { envMapIntensity: 0.2 })), true);
    const card = hairy(material(look.hair, 0.6), true);
    add(lockPiece(lookIndex), card);
    add(whiskerPiece(lookIndex), card);
    for (const plain of [false, true]) for (const p of [fringePiece(lookIndex, plain), stubblePiece(lookIndex, plain)]) add(p, card, plain, !plain);
  }
  wear(robePiece, robe, true);
  wear(clothPiece, cloth, true);
  // Whatever goes over the robe is made of something as well.
  const sewn = (color: THREE.ColorRepresentation, roughness = 0.95, extra: THREE.MeshStandardMaterialParameters = {}) => {
    const kind = extra.metalness ? 'metal' : roughness < 0.82 ? 'leather' : 'cloth';
    return clothed(material(color, roughness, extra), { kind, coarse: roughness === 1 ? 1.4 : 1, folds: kind === 'cloth' && !extra.emissive ? 0.004 : 0 });
  };
  dress(garb, quilt, wool, { wear, cloth: sewn, overLegs: (m, gap) => overLegs(m as THREE.MeshStandardMaterial, legs, gap), dye: cord, glow: () => {
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    m.color.setScalar(1.6);
    made.push(m);
    return m;
  } });

  // Eyes are little balls that sit in the sockets and turn with the head. There are plain ones, and ones with something behind them.
  const lively: THREE.Object3D[] = [];
  const white = new THREE.MeshStandardMaterial({ color: 0xcfc6bb, roughness: 0.6 });
  const iris = new THREE.MeshStandardMaterial({ color: look.eyes, roughness: 0.55 });
  const pupil = new THREE.MeshBasicMaterial({ color: 0x0c0a0c });
  made.push(white, iris, pupil);
  const opening = openingOf(head);
  // They lie on the ball, so they have to be as round as it is.
  const discs = once('iris', () => [0.0056, 0.0026].map((r, i) => new THREE.SphereGeometry(EYE_R + 0.0001 + i * 0.0001, 20, 4, 0, Math.PI * 2, 0, Math.asin(r / EYE_R)).rotateX(-Math.PI / 2)));
  const eyes = ([1, -1] as const).map((s) => {
    const eye = new THREE.Group();
    eye.position.set(orb.x * s, orb.y - JOINTS[Bone.Head][1], orb.z - JOINTS[Bone.Head][2]);
    eye.scale.setScalar(orb.w / EYE_R);
    const plain_ = [new THREE.Mesh(once('eye', () => new THREE.SphereGeometry(EYE_R, 20, 14).rotateX(-Math.PI / 2)), white), ...discs.map((d, i) => new THREE.Mesh(d, i ? pupil : iris))];
    const real = new THREE.Mesh(once('eyeball', () => new THREE.SphereGeometry(EYE_R, 40, 30).rotateX(-Math.PI / 2)), eyeball(look.eyes, doing, s, opening));
    made.push(real.material);
    real.receiveShadow = true;
    eye.add(...plain_, real);
    drawn.push(...plain_);
    lively.push(real);
    if (!covered) bones[Bone.Head].add(eye);
    return eye;
  });

  // The left one waits for the right.
  const left = (grip: Grip): Piece => ({ ...rightHand(grip).fine!, made: () => leftHand(grip, true) });
  const hands = {
    right: { fist: wear(rightHand('fist'), skin), open: wear(rightHand('open'), skin), loose: wear(rightHand('loose'), skin) },
    left: { fist: wear(leftHand('fist'), skin, false, left('fist')), open: wear(leftHand('open'), skin, false, left('open')), loose: wear(leftHand('loose'), skin, false, left('loose')) },
  };
  const slim = look.woman ? 0.965 : 1;
  group.scale.set(look.size * slim, look.size, look.size * slim);

  let state = 1;
  let lacking = false;
  for (const o of lively) o.visible = false;
  return {
    group, bones, legs, eyes, hands, doing: doing.value,
    seen: (far, near_) => {
      const rich = airy.rich > 0 && !far;
      const now = far ? 0 : !rich ? (near_ ? 4 : 1) : near_ ? 3 : 2;
      if (now === state && !lacking) return;
      state = now;
      lacking = false;
      const got = (p?: Piece) => {
        if (!p) return undefined;
        if (onShelf(p.key)) return p.made ? p.made() : fromShelf<THREE.BufferGeometry>(p.key);
        hurry(p);
        lacking = true;
        return undefined;
      };
      for (const w of worn) w.mesh.geometry = far ? rough(w.near) : ((now === 3 || (now === 4 && w.always)) && got(w.fine)) || w.near;
      for (const c of close) {
        const g = (now === 3 && c.rich) || (now === 4 && c.plain) ? got(c.piece) : undefined;
        if (g) c.mesh.geometry = g;
        c.mesh.visible = !!g;
      }
      // Somebody with a shaved head has it painted on.
      if (cap) cap.visible = !(rich && look.style === 'shaved');
      for (const o of drawn) o.visible = !far && !rich;
      for (const o of lively) o.visible = rich;
      for (const e of eyes) e.visible = !far;
    },
    waiting: () => lacking,
    dispose: () => {
      for (const m of made) m.dispose();
      skeleton.dispose();
    },
  };
}

const SHARED = [robePiece, clothPiece, rightHand('fist'), rightHand('open'), rightHand('loose')];

const everything = (look: number) => [...SHARED, headPiece(look), hairPiece(look), beardPiece(look)].filter((p) => p !== null);

const todo: Piece[] = [];

/** Whether this person can be drawn without a pause to build them. If not, they go to the front of the queue. */
export function isReady(look: number) {
  const missing = everything(look).filter((p) => !onShelf(p.key));
  if (missing.length && !missing.every((p) => order(p.key, true))) todo.unshift(...missing);
  return missing.length === 0;
}

/** Works through everybody's meshes a little every frame, so nobody's arrival causes a hitch. */
export function prepareLooks() {
  todo.push(...[...LOOKS.keys()].flatMap(everything));
  work();
}
/** Something that's wanted as soon as may be. */
function hurry(p: Piece) {
  if (!todo.some((t) => t.key === p.key)) todo.push(p);
  work();
}
let working = false;
function work() {
  if (working) return;
  working = true;
  let last = performance.now();
  const next = () => {
    const now = performance.now();
    // A slow machine draws few frames, so it has to do more in each or it would never finish.
    const deadline = now + Math.min(50, Math.max(5, (now - last) * 0.4));
    last = now;
    // Another thread does it if there is one. If it ever gives up, what's left is still on this list.
    while (todo.length && (onShelf(todo[0].key) || (!order(todo[0].key) && advance(todo[0], deadline)))) todo.shift();
    for (const p of todo) if (!order(p.key)) break;
    if (todo.length) requestAnimationFrame(next); else working = false;
  };
  next();
}

/** Makes any piece there is, by name, with everything that goes with it. For the other thread, which has nothing better to do. */
export function makePiece(key: string) {
  const looks = [...LOOKS.keys()];
  const worn = [...SHARED, ...looks.flatMap((i) => [headPiece(i), hiddenPiece(i), hairPiece(i), beardPiece(i)]), ...quilting()];
  const close = looks.flatMap((i) => [browPiece(i), lashPiece(i), teethPiece(i), lockPiece(i), whiskerPiece(i), ...[false, true].flatMap((plain) => [fringePiece(i, plain), stubblePiece(i, plain)])]);
  const mine = [...worn, ...close].flatMap((p) => (p ? [p, p.fine] : [])).find((p) => p?.key === key);
  if (!mine) throw new Error(`There's no such piece as ${key}`);
  const g = finish(mine);
  // What it looks like from far away is only ever asked of what's worn all the time.
  if (worn.some((p) => p?.key === key)) rough(g);
  for (const grip of ['fist', 'open', 'loose'] as const) {
    if (key === `hand-${grip}`) rough(leftHand(grip));
    if (key === `hand-${grip}+`) leftHand(grip, true);
  }
}
