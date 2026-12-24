import * as THREE from 'three';
import {
  type Job, type Shape, type Skin, type Weights, ball, blend, both, carve, chain, ellipsoid, limb, polygonise, rough, pushWeights,
  skinned, slab, smax, smin,
} from './sdf';
import { dress, woolOf } from './garb';

/*
 * The people. Everybody shares one skeleton and one set of robes; heads, hair and beards differ.
 * Modelled in metres, facing -z, arms straight out to the sides. +x is their right.
 */

export const Bone = {
  Hips: 0, Spine: 1, Chest: 2, Head: 3,
  UpperR: 4, ForeR: 5, HandR: 6, UpperL: 7, ForeL: 8, HandL: 9,
  ThighR: 10, ShinR: 11, FootR: 12, ThighL: 13, ShinL: 14, FootL: 15, Hem: 16,
} as const;

const ARM_Y = 1.45;
/** Heads are modelled at a convenient height, then lowered by this much onto the shoulders. */
const DROP = 0.026;
/** Where each bone sits in the pose the meshes are modelled in. */
export const JOINTS: Array<readonly [number, number, number]> = [
  [0, 0.95, 0], [0, 1.06, 0], [0, 1.24, 0], [0, 1.56 - DROP, 0.02],
  [0.185, ARM_Y, 0.01], [0.455, ARM_Y, 0.01], [0.7, ARM_Y, 0.01],
  [-0.185, ARM_Y, 0.01], [-0.455, ARM_Y, 0.01], [-0.7, ARM_Y, 0.01],
  [0.095, 0.92, 0], [0.1, 0.5, 0], [0.1, 0.09, 0.02],
  [-0.095, 0.92, 0], [-0.1, 0.5, 0], [-0.1, 0.09, 0.02], [0, 0.98, 0],
];
export const LENGTHS = { upperArm: 0.27, foreArm: 0.245, thigh: 0.42, shin: 0.411 };
/** Middle of a closed fist, measured from the right wrist. The left is its mirror image. */
export const GRIP = new THREE.Vector3(0.082, 0, -0.022);

type HairStyle = 'tonsure' | 'crop' | 'bald' | 'tied' | 'bun' | 'bob' | 'braid' | 'shaved';
export interface Look {
  woman: boolean; skin: number; hair: number; eyes: number; style: HairStyle;
  beard: 0 | 1 | 2; jaw: number; nose: number; size: number;
}
export const LOOKS: Look[] = [
  { woman: false, skin: 0xe0ac8a, hair: 0x5a3a24, eyes: 0x4b6b7a, style: 'tonsure', beard: 0, jaw: 1.04, nose: 1.1, size: 1.02 },
  { woman: true, skin: 0xf0c3a4, hair: 0x9c4a22, eyes: 0x4f7a52, style: 'bun', beard: 0, jaw: 0.9, nose: 0.88, size: 0.96 },
  { woman: false, skin: 0x7d4f35, hair: 0x17110f, eyes: 0x3a2417, style: 'bald', beard: 2, jaw: 1.06, nose: 1.12, size: 1.04 },
  { woman: true, skin: 0x8d5a3c, hair: 0x1b1312, eyes: 0x3a2417, style: 'shaved', beard: 0, jaw: 0.92, nose: 1, size: 0.98 },
  { woman: false, skin: 0xd9a07a, hair: 0x2a1d18, eyes: 0x4a3524, style: 'tied', beard: 1, jaw: 1, nose: 1, size: 1 },
  { woman: true, skin: 0xe3b28c, hair: 0x231a1c, eyes: 0x3d2a1e, style: 'bob', beard: 0, jaw: 0.93, nose: 0.85, size: 0.94 },
  { woman: false, skin: 0xecc0a0, hair: 0xb9b4ac, eyes: 0x5c7f96, style: 'crop', beard: 2, jaw: 1.02, nose: 1.2, size: 0.98 },
  { woman: true, skin: 0xc68a62, hair: 0x4a2b1a, eyes: 0x5a4326, style: 'braid', beard: 0, jaw: 0.9, nose: 0.95, size: 0.96 },
  // Nobody else has this one: it's the last monk's.
  { woman: true, skin: 0xe6cdbd, hair: 0xd3ccd2, eyes: 0x8d82c4, style: 'braid', beard: 0, jaw: 0.88, nose: 1.06, size: 0.99 },
];

const cache = new Map<string, unknown>();
export function once<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

/** A mesh that takes a while to make. Everyone wearing it shares one copy. */
interface Piece { key: string; start: () => Job }
const started = new Map<string, Job>();
const piece = (key: string, start: () => Job): Piece => ({ key, start });
/** Works on a piece until the deadline. True once it's done. */
function advance({ key, start }: Piece, deadline: number): boolean {
  if (cache.has(key)) return true;
  if (!started.has(key)) started.set(key, start());
  const job = started.get(key)!;
  do {
    const r = job.next();
    if (r.done) {
      cache.set(key, r.value);
      started.delete(key);
      return true;
    }
  } while (performance.now() < deadline);
  return false;
}
function finish(p: Piece) {
  advance(p, Infinity);
  return cache.get(p.key) as THREE.BufferGeometry;
}
/** Sets a finished piece of the head down on the shoulders. */
function* lowered(job: Job): Job {
  return (yield* job).translate(0, -DROP, 0);
}

const step = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const near = (x: number, y: number, z: number, c: readonly number[], r: number) =>
  1 - step(r * 0.4, r, Math.hypot(x - c[0], y - c[1], z - c[2]));
const rigid = (bone: number): Skin['weights'] => () => [[bone, 1]];

// ---------- Head ----------

const EYE: readonly [number, number, number] = [0.0325, 1.676, -0.0755];
const EYE_R = 0.0145;

function skull(look: Look): Shape {
  const j = look.jaw;
  return blend(0.028,
    ellipsoid([0, 1.708, 0.012], [0.077, 0.094, 0.097]),
    ellipsoid([0, 1.648, -0.022], [0.062 * j, 0.082, 0.069]),
    both(limb([0.046 * j, 1.622, 0.004], [0.012, 1.578, -0.058], 0.021, 0.019)),
    ball([0, 1.574, -0.063], look.woman ? 0.015 : 0.0195),
  );
}

function headShape(look: Look): Shape {
  const n = look.nose;
  const face = blend(0.014, skull(look),
    both(ball([0.043, 1.653, -0.058], look.woman ? 0.0225 : 0.021)),
    both(limb([0.012, 1.6965, -0.0845], [0.046, 1.697, -0.066], look.woman ? 0.008 : 0.0115, 0.008)),
    limb([0, 1.69, -0.088], [0, 1.654, -0.088 - 0.019 * n], 0.0075, 0.0095 * n),
  );
  const nose = blend(0.008, face,
    ball([0, 1.649, -0.09 - 0.02 * n], 0.0118 * n),
    both(ball([0.0115 * n, 1.6455, -0.094 - 0.008 * n], 0.0078 * n)),
  );
  const sockets = carve(0.013, nose, both(ellipsoid([EYE[0], EYE[1] - 0.001, -0.0985], [0.0185, 0.0125, 0.017])));
  const full = look.woman ? 1.25 : 1;
  const lips = blend(0.0065, sockets,
    both(limb([0.004, 1.6165, -0.0895], [0.0265, 1.6145, -0.077], 0.0046 * full, 0.003)),
    both(limb([0, 1.6062, -0.0865], [0.017, 1.6082, -0.0815], 0.0058 * full, 0.004)),
  );
  const mouth = carve(0.003, lips, both(limb([0, 1.6118, -0.0975], [0.029, 1.6146, -0.0795], 0.0024, 0.0016)));
  const ear = carve(0.006,
    ellipsoid([0.079, 1.668, 0.012], [0.0105, 0.031, 0.0195]),
    ellipsoid([0.09, 1.671, 0.008], [0.0075, 0.02, 0.0115]),
  );
  const throat = look.woman ? 0.046 : 0.056;
  return blend(0.014, mouth, both(ear), limb([0, 1.61, 0.018], [0, 1.43, 0.022], throat, throat * 1.12));
}

const neckWeights: Skin['weights'] = (_x, y) => {
  const w = step(1.47, 1.57, y);
  return [[Bone.Chest, 1 - w], [Bone.Head, w]];
};

const headPiece = (i: number) => piece(`head${i}`, () => {
  const look = LOOKS[i];
  return lowered(polygonise(headShape(look), [-0.11, 1.42, -0.135], [0.11, 1.82, 0.125], 0.0068, {
    weights: neckWeights,
    tint: (x, y, z) => {
      const ax = Math.abs(x);
      const lips = z < -0.078 ? near(ax * 0.52, y, z, [0, 1.6115, -0.092], 0.017) : 0;
      const blush = near(ax, y, z, [0.046, 1.648, -0.07], 0.034) * 0.5 + near(ax, y, z, [0, 1.648, -0.112], 0.022) * 0.5 + near(ax, y, z, [0.088, 1.67, 0.01], 0.03) * 0.4;
      const lid = near(ax, y, z, EYE, 0.026) * 0.22;
      const stubble = look.woman ? 0 : step(1.63, 1.585, y) * step(0.03, -0.03, z) * 0.14;
      const red = lips * (look.woman ? 0.55 : 0.3);
      return [1 - lid * 0.7 - stubble - red * 0.2, 1 - lid - stubble - blush * 0.18 - red * 0.75, 1 - lid * 0.8 - stubble * 0.8 - blush * 0.16 - red * 0.65];
    },
  }));
});

/** Brows and lashes in the hair colour, so the eyes read from a distance. */
const browPiece = (i: number) => piece(`brow${i}`, () => {
  const { woman } = LOOKS[i];
  const t = woman ? 0.0026 : 0.0044;
  return lowered(polygonise(blend(0.003,
    both(chain([[0.0135, 1.7, -0.0955], [0.031, 1.7055, -0.0905], [0.05, 1.699, -0.073]], [t, t * 1.05, t * 0.5])),
    both(chain([[0.018, 1.6825, -0.0885], [0.032, 1.6895, -0.0915], [0.049, 1.6815, -0.079]], [0.0014, woman ? 0.0025 : 0.0017, woman ? 0.0021 : 0.0013])),
  ), [-0.065, 1.67, -0.11], [0.065, 1.72, -0.055], 0.0025, { weights: rigid(Bone.Head) }));
});

const strands = (x: number, y: number, z: number, amount: number) =>
  Math.sin(Math.atan2(x, z) * 34 + y * 30) * Math.sin(y * 70 + x * 40) * amount;

function hairShape(look: Look): Shape {
  const { style } = look;
  const base = skull(look);
  const thick = style === 'shaved' ? 0.0035 : style === 'crop' ? 0.012 : 0.0145;
  const cap: Shape = (x, y, z) => base(x, y, z) - thick * step(1.6, 1.68, y) + strands(x, y, z, style === 'shaved' ? 0 : 0.0016);
  // The face is a window cut out of a full head of hair; its edge makes the hairline.
  const window_ = ellipsoid([0, 1.648, -0.112], [0.071, look.woman ? 0.106 : 0.112, 0.083]);
  const nape: Shape = (_x, y, z) => y - (z > 0.02 ? 1.615 : 1.652);
  const ears = both(ellipsoid([0.09, 1.66, 0.004], [0.02, 0.036, 0.027]));
  const tidy = carve(0.008, cap, window_, nape, ears);
  switch (style) {
    case 'bald': case 'shaved': return tidy;
    case 'crop': return carve(0.01, blend(0.02, tidy, ellipsoid([0, 1.775, -0.045], [0.056, 0.026, 0.045])), window_);
    case 'tonsure': return carve(0.006, tidy, ellipsoid([0, 1.815, 0.02], [0.061, 0.05, 0.066]));
    case 'bun': return blend(0.012, tidy, ball([0, 1.785, 0.088], 0.037), limb([0, 1.76, 0.07], [0, 1.785, 0.088], 0.02));
    case 'tied': return blend(0.012, tidy, chain([[0, 1.72, 0.108], [0, 1.68, 0.135], [0, 1.58, 0.135], [0, 1.48, 0.15]], [0.017, 0.02, 0.019, 0.006]));
    case 'braid': {
      const beads: Shape[] = [];
      for (let i = 0; i < 9; i++) beads.push(ellipsoid([i % 2 ? 0.005 : -0.005, 1.67 - i * 0.034, 0.118 + Math.min(i, 5) * 0.012], [0.0215 - i * 0.0011, 0.023, 0.0195]));
      return blend(0.012, tidy, blend(0.006, ...beads));
    }
    case 'bob': {
      const fall = both(chain([[0.06, 1.74, -0.012], [0.083, 1.67, -0.006], [0.079, 1.595, -0.012]], [0.024, 0.021, 0.013], 0.02));
      const back = ellipsoid([0, 1.655, 0.055], [0.083, 0.082, 0.056]);
      return carve(0.012, blend(0.022, carve(0.008, cap, nape), fall, back), window_);
    }
  }
}

const hairPiece = (i: number) => LOOKS[i].style === 'bald' ? null : piece(`hair${i}`, () => lowered(polygonise(hairShape(LOOKS[i]), [-0.115, 1.34, -0.125], [0.115, 1.85, 0.205], 0.0082, {
    weights: (_x, y, z) => {
      // A long braid rests on the back, so its lower half goes with the chest.
      const w = z > 0.09 ? step(1.42, 1.62, y) : 1;
      return [[Bone.Chest, 1 - w], [Bone.Head, w]];
    },
    tint: (x, y, z) => { const t = 0.86 + strands(x, y, z, 0.34); return [t, t, t]; },
})));

const beardPiece = (i: number) => !LOOKS[i].beard ? null : piece(`beard${i}`, () => {
  const look = LOOKS[i];
  const long = look.beard === 2;
  const jaw = skull(look);
  const grow: Shape = (x, y, z) => jaw(x, y, z) - (long ? 0.013 : 0.0065) * step(1.655, 1.6, y) + strands(x, y, z, 0.0018);
  const body = long ? blend(0.022, grow, limb([0, 1.575, -0.066], [0, 1.515, -0.078], 0.026, 0.012)) : grow;
  const trimmed = carve(0.006, body,
    (_x, y, z) => 1.628 + step(-0.055, 0, z) * 0.03 - y,
    (_x, _y, z) => 0.012 - z,
    ellipsoid([0, 1.6125, -0.098], [0.0225, 0.0105, 0.022]),
  );
  const moustache = both(chain([[0.002, 1.628, -0.1035], [0.018, 1.6235, -0.0945], [0.028, 1.61, -0.079]], [0.0052, 0.005, 0.0028]));
  return lowered(polygonise(blend(0.005, trimmed, moustache), [-0.09, 1.48, -0.125], [0.09, 1.67, 0.03], 0.0066, {
    weights: rigid(Bone.Head),
    tint: (x, y, z) => { const t = 0.86 + strands(x, y, z, 0.3); return [t, t, t]; },
  }));
});

// ---------- Hands and arms ----------

type Grip = 'fist' | 'open' | 'loose';

function handShape(grip: Grip): Shape {
  const wx = 0.7;
  const palm = slab([wx + 0.05, ARM_Y, 0.01], [0.043, 0.041, 0.0145], 0.013);
  const digits: Shape[] = [];
  for (let i = 0; i < 4; i++) {
    const y = ARM_Y + 0.0305 - i * 0.0203;
    const len = [0.92, 1, 0.95, 0.78][i];
    const root = wx + 0.086;
    const fan = (k: number) => ARM_Y + (y - ARM_Y) * k;
    if (grip === 'open') digits.push(chain([[root, y, 0.01], [root + 0.043 * len, fan(1.18), 0.006], [root + 0.08 * len, fan(1.28), -0.003]], [0.0103, 0.0092, 0.0073]));
    // At rest, each finger curls a little more than the one before.
    else if (grip === 'loose') digits.push(chain([[root, y, 0.01], [root + 0.036 * len, fan(1.02), -0.006 - i * 0.002], [root + 0.05 * len, fan(1.02), -0.032 - i * 0.002], [root + 0.042 * len, fan(1), -0.05]], [0.0106, 0.0096, 0.0086, 0.0072]));
    else digits.push(chain([[root, y, 0.012], [wx + 0.109, y, -0.008], [wx + 0.1, y, -0.036], [wx + 0.072, y, -0.038]], [0.0112, 0.0108, 0.0098, 0.0085]));
  }
  const thumb = grip === 'open'
    ? chain([[wx + 0.022, ARM_Y + 0.03, 0.002], [wx + 0.052, ARM_Y + 0.064, -0.01], [wx + 0.078, ARM_Y + 0.078, -0.014]], [0.016, 0.0112, 0.0085])
    : grip === 'loose' ? chain([[wx + 0.022, ARM_Y + 0.03, 0], [wx + 0.052, ARM_Y + 0.05, -0.02], [wx + 0.082, ARM_Y + 0.046, -0.034]], [0.0165, 0.0115, 0.0085])
    : chain([[wx + 0.022, ARM_Y + 0.03, 0], [wx + 0.05, ARM_Y + 0.047, -0.022], [wx + 0.082, ARM_Y + 0.043, -0.041]], [0.017, 0.0118, 0.009]);
  const wrist = limb([wx - 0.05, ARM_Y, 0.01], [wx + 0.02, ARM_Y, 0.01], 0.0275, 0.026);
  return blend(0.012, wrist, palm, thumb, blend(0.0025, ...digits));
}

const rightHand = (grip: Grip) => piece(`hand-${grip}`, () =>
  polygonise(handShape(grip), [0.64, ARM_Y - 0.065, -0.06], [0.89, ARM_Y + 0.1, 0.045], 0.0068, {
    weights: (x) => { const w = step(0.675, 0.715, x); return [[Bone.ForeR, 1 - w], [Bone.HandR, w]]; },
    tint: (x) => { const t = step(0.8, 0.9, x) * 0.12; return [1, 1 - t, 1 - t]; },
  }));

const leftHand = (grip: Grip) => once(`left-${grip}`, () => {
  const g = finish(rightHand(grip)).clone();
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

const armWeights: Skin['weights'] = (x, y) => {
  const s = x > 0 ? 0 : 3;
  const ax = Math.abs(x);
  const chest = 1 - step(0.13, 0.225, ax - (ARM_Y - y) * 0.15);
  const fore = step(0.4, 0.51, ax);
  return [[Bone.Chest, chest], [Bone.UpperR + s, (1 - chest) * (1 - fore)], [Bone.ForeR + s, (1 - chest) * fore]];
};

/** Leather wraps on the forearms, showing below the sleeve. */
const bracerPiece = piece('bracer', () => {
  const wrap = limb([0.5, ARM_Y, 0.01], [0.675, ARM_Y, 0.01], 0.042, 0.0315);
  return polygonise(both((x, y, z) => smax(wrap(x, y, z) - 0.0016 * Math.sin((x + y * 0.35) * 260), Math.abs(x - 0.59) - 0.088, 0.006)),
    [-0.7, ARM_Y - 0.06, -0.05], [0.7, ARM_Y + 0.06, 0.07], 0.0105, { weights: armWeights });
});

// ---------- Clothes ----------

const torso: Shape = blend(0.06,
  ellipsoid([0, 1.33, 0.004], [0.158, 0.17, 0.106]),
  limb([-0.15, 1.435, 0.014], [0.15, 1.435, 0.014], 0.06),
  ellipsoid([0, 1.09, 0.002], [0.146, 0.17, 0.103]),
  ellipsoid([0, 0.96, 0.006], [0.152, 0.12, 0.112]),
  both(limb([0.02, 1.525, 0.03], [0.13, 1.455, 0.016], 0.036, 0.05)),
);
/** Half the width of the collar's opening at a height, and half the width of its bands. */
const collarAt = (y: number) => 0.064 - ((1.5 - y) / 0.42) * 0.072;
const COLLAR = 0.022;

const sleeve: Shape = both((x, y, z) => {
  const fold = 0.0035 * Math.sin(x * 120 + Math.sin(y * 60) * 1.5) * step(0.3, 0.45, x) * step(0.6, 0.5, x);
  const outer = smin(
    limb([0.15, ARM_Y - 0.012, 0.012], [0.45, ARM_Y - 0.008, 0.012], 0.071, 0.06)(x, y, z),
    limb([0.45, ARM_Y - 0.008, 0.012], [0.575, ARM_Y - 0.022, 0.012], 0.06, 0.082)(x, y, z), 0.03);
  const end = x - 0.575;
  const hollow = limb([0.56, ARM_Y - 0.021, 0.012], [0.64, ARM_Y - 0.03, 0.012], 0.049, 0.062)(x, y, z);
  return smax(smax(outer - fold, end, 0.008), -hollow, 0.006);
});

const tunicPiece = piece('tunic', () => polygonise(
  carve(0.012, blend(0.03, torso, sleeve), limb([0, 1.47, 0.012], [0, 1.6, 0.02], 0.058, 0.08)),
  [-0.62, 0.86, -0.15], [0.62, 1.56, 0.16], 0.0155, {
    weights: (x, y, z) => {
      if (Math.abs(x) > 0.13 && y > 1.3) return armWeights(x, y, z);
      return bodyWeights(y);
    },
    // Undyed linen shows in the V of the collar.
    tint: (x, y, z) => {
      const inside = z < 0 && y > 1.2 && Math.abs(x) < collarAt(y) ? 1 : 0;
      return [1 + inside * 0.75, 1 + inside * 0.8, 1 + inside * 0.85];
    },
  }));

const bodyWeights = (y: number): Weights => {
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

/** The coloured collar: from the hood down the chest, meeting at the sash. */
const stoleGeometry = () => once('stole', () => {
  const chest = blend(0.03, torso, sleeve);
  const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [];
  const rows = 22;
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
      pushWeights(bodyWeights(y), si, sw);
    }
    const n = across.length;
    for (let j = 0; j < rows; j++) for (let i = 0; i < n - 1; i++) {
      const q = start + j * n + i;
      tris.push(q, q + 1, q + n, q + 1, q + n + 1, q + n);
    }
  }
  return skinned(pos, null, col, si, sw, tris);
});

/** A hood, worn down: a roll of cloth round the neck and a pouch on the back. */
const cowlPiece = piece('cowl', () => {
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
  return polygonise(blend(0.035, roll, pouch), [-0.15, 1.24, -0.12], [0.15, 1.6, 0.21], 0.012, { weights: rigid(Bone.Chest) });
});

const trouserPiece = piece('trousers', () => polygonise(both(blend(0.02,
  limb([0.09, 0.93, 0.004], [0.1, 0.52, -0.002], 0.082, 0.062),
  limb([0.1, 0.52, -0.002], [0.1, 0.33, 0.012], 0.062, 0.056),
)), [-0.2, 0.26, -0.11], [0.2, 0.8, 0.11], 0.017, {
  weights: (x, y) => {
    const s = x > 0 ? 0 : 3;
    const hip = step(0.86, 0.99, y);
    const shin = step(0.57, 0.44, y);
    return [[Bone.Hips, hip], [Bone.ThighR + s, (1 - hip) * (1 - shin)], [Bone.ShinR + s, shin]];
  },
}));

const bootPiece = piece('boots', () => {
  const shape = both(blend(0.022,
    limb([0.1, 0.38, 0.014], [0.1, 0.12, 0.022], 0.064, 0.047),
    limb([0.1, 0.05, 0.05], [0.103, 0.038, -0.115], 0.046, 0.04),
    limb([0.1, 0.1, 0.012], [0.102, 0.05, -0.07], 0.046, 0.04),
  ));
  const cuff = both((x, y, z) => Math.hypot(Math.hypot(x - 0.1, z - 0.014) - 0.062, (y - 0.375) * 0.6) - 0.011);
  return polygonise((x, y, z) => smax(smin(shape(x, y, z), cuff(x, y, z), 0.01), Math.max(0.004 - y, y - 0.41), 0.01),
    [-0.18, -0.01, -0.18], [0.18, 0.43, 0.12], 0.0135, {
      weights: (x, y, z) => {
        const s = x > 0 ? 0 : 3;
        const foot = step(0.15, 0.075, y + Math.max(0, z) * 0.3);
        return [[Bone.ShinR + s, 1 - foot], [Bone.FootR + s, foot]];
      },
      tint: (_x, y) => { const t = y < 0.018 ? 0.55 : 1; return [t, t, t]; },
    });
});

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

const skirtGeometry = () => once('skirt', () => {
  const around = 72;
  const rows = 14;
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
  const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], tris: number[] = [];
  const rows = 10;
  for (const [centre, end] of [[0.036, 0.88], [-0.036, 0.8]]) {
    const start = pos.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= 2; i++) {
      const v = (j / rows) * end;
      const x = centre * (1 + v * 0.5) + (i - 1) * 0.029;
      const a = Math.atan2(-Math.sqrt(Math.max(0, 1 - (x / 0.2) ** 2)), x / 0.2);
      const z = Math.sin(a) * skirtRadius(a, v).z - 0.012;
      pos.push(x, WAIST + 0.02 + (HEM - WAIST) * v, z);
      const t = j >= rows - 1 ? 0.7 : 1 - Math.abs(i - 1) * 0.08;
      col.push(t, t, t);
      pushWeights(clothWeights(x, v, 1), si, sw);
      if (j < rows && i < 2) {
        const p = start + j * 3 + i;
        tris.push(p, p + 3, p + 1, p + 1, p + 3, p + 4);
      }
    }
  }
  return skinned(pos, null, col, si, sw, tris);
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

const bucklePiece = piece('buckle', () => polygonise(
  carve(0.003, slab([0, 1.035, -0.128], [0.026, 0.021, 0.008], 0.005), slab([0, 1.035, -0.135], [0.016, 0.011, 0.02], 0.003)),
  [-0.035, 1.005, -0.145], [0.035, 1.065, -0.112], 0.0035, { weights: (_x, y) => bodyWeights(y) }));

const eyeGeometry = () => once('eye', () => {
  const g = new THREE.SphereGeometry(EYE_R, 14, 12);
  g.rotateX(-Math.PI / 2);
  return g;
});

/** Hip, knee and ankle of each leg. The robe is held outside these, so knees push the cloth instead of poking through. */
function overLegs(m: THREE.MeshStandardMaterial, legs: THREE.Vector3[], gap: number) {
  m.onBeforeCompile = (shader) => {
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
        }`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        for (int i = 0; i < 6; i += 3) {
          transformed = clear(transformed, legs[i], legs[i + 1], ${(0.092 + gap).toFixed(3)});
          transformed = clear(transformed, legs[i + 1], legs[i + 2], ${(0.074 + gap).toFixed(3)});
        }`);
  };
  m.customProgramCacheKey = () => `legs${gap}`;
}

// ---------- Putting a person together ----------

export const LID_OPEN = 0.42;
export const LID_SHUT = -0.75;

export interface Person {
  /** Contains the skin and clothes. Bones live in the same space. */
  group: THREE.Group;
  bones: THREE.Bone[];
  /** Hip, knee and ankle, right then left: keep these up to date so the robe hangs clear of the legs. */
  legs: THREE.Vector3[];
  eyes: THREE.Object3D[];
  /** Rotate about x: LID_OPEN to look out, LID_SHUT to blink. */
  lids: THREE.Object3D[];
  /** Three shapes for each hand; show one at a time. */
  hands: Record<'right' | 'left', Record<Grip, THREE.Object3D>>;
  /** Someone a long way off needs neither eyelids nor sixty thousand triangles. */
  afar: (far: boolean) => void;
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
  const worn: Array<{ mesh: THREE.SkinnedMesh; near: THREE.BufferGeometry }> = [];
  /** Only the larger pieces throw shadows; nobody can see a buckle's. */
  const wear = (what: THREE.BufferGeometry | Piece, m: THREE.Material, shadow = false) => {
    const mesh = new THREE.SkinnedMesh('key' in what ? finish(what) : what, m);
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.boundingSphere = REACH;
    worn.push({ mesh, near: mesh.geometry });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const skin = material(look.skin, 0.62, { emissive: look.skin, emissiveIntensity: 0.07 });
  const hair = material(look.hair, 0.6);
  const cloth = material(wool, 0.95);
  const robe = material(new THREE.Color(wool).multiplyScalar(0.92), 0.95, { side: THREE.DoubleSide });
  const hood = material(new THREE.Color(wool).multiplyScalar(0.8), 1);
  // A little darker than the blade, or the white one glows and hides its wearer's face.
  const cord = new THREE.Color(dye).multiplyScalar(0.7);
  const dyed = material(cord, 0.85, { side: THREE.DoubleSide, emissive: cord, emissiveIntensity: 0.1 });
  const tails = material(cord, 0.85, { side: THREE.DoubleSide, emissive: cord, emissiveIntensity: 0.1 });
  const legs = Array.from({ length: 6 }, (_, i) => new THREE.Vector3(i < 3 ? 0.1 : -0.1, 0.92 - (i % 3) * 0.4, 0));
  overLegs(robe, legs, 0.006);
  overLegs(tails, legs, 0.02);
  const leather = material(0x4a3024, 0.65);
  const dark = material(new THREE.Color(wool).multiplyScalar(0.42), 1);
  const brass = material(0xc9a352, 0.35, { metalness: 0.75 });

  wear(headPiece(lookIndex), skin, true);
  const small: THREE.Object3D[] = [wear(browPiece(lookIndex), hair)];
  const [locks, beard] = covered ? [null, null] : [hairPiece(lookIndex), beardPiece(lookIndex)];
  if (locks) wear(locks, hair, true);
  if (beard) wear(beard, hair);
  wear(tunicPiece, cloth, true);
  wear(stoleGeometry(), dyed);
  wear(cowlPiece, hood);
  wear(bracerPiece, leather);
  wear(trouserPiece, dark, true);
  wear(bootPiece, leather, true);
  wear(skirtGeometry(), robe, true);
  wear(tailGeometry(), tails);
  wear(sashGeometry(), dyed);
  wear(beltGeometry(), leather);
  small.push(wear(bucklePiece, brass));
  dress(garb, quilt, wool, { wear, cloth: material, overLegs: (m, gap) => overLegs(m as THREE.MeshStandardMaterial, legs, gap), dye: cord, glow: () => {
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    m.color.setScalar(1.6);
    made.push(m);
    return m;
  } });

  // Eyes are little balls that sit in the sockets and turn with the head.
  const white = new THREE.MeshStandardMaterial({ color: 0xe9e1d6, roughness: 0.6 });
  const iris = new THREE.MeshStandardMaterial({ color: look.eyes, roughness: 0.55 });
  const pupil = new THREE.MeshBasicMaterial({ color: 0x0c0a0c });
  made.push(white, iris, pupil);
  const discs = once('iris', () => [new THREE.CircleGeometry(0.0079, 16), new THREE.CircleGeometry(0.0038, 12)]);
  const eyes = [1, -1].map((s) => {
    const eye = new THREE.Group();
    eye.position.set(EYE[0] * s, EYE[1] - DROP - JOINTS[Bone.Head][1], EYE[2] - JOINTS[Bone.Head][2]);
    eye.add(new THREE.Mesh(eyeGeometry(), white));
    discs.forEach((d, i) => {
      const m = new THREE.Mesh(d, i ? pupil : iris);
      m.position.z = -(EYE_R * 0.9 + 0.0012 + i * 0.0006);
      m.rotation.y = Math.PI;
      eye.add(m);
    });
    bones[Bone.Head].add(eye);
    return eye;
  });

  // Upper lids, resting slightly closed. Turning them down makes a blink.
  const lidSkin = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.skin).multiplyScalar(0.8), roughness: 0.6 });
  made.push(lidSkin);
  const lids = eyes.map((eye) => {
    const lid = new THREE.Mesh(once('lid', () => new THREE.SphereGeometry(EYE_R * 1.09, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2)), lidSkin);
    lid.position.copy(eye.position);
    bones[Bone.Head].add(lid);
    return lid;
  });

  const hands = {
    right: { fist: wear(rightHand('fist'), skin), open: wear(rightHand('open'), skin), loose: wear(rightHand('loose'), skin) },
    left: { fist: wear(leftHand('fist'), skin), open: wear(leftHand('open'), skin), loose: wear(leftHand('loose'), skin) },
  };
  const slim = look.woman ? 0.965 : 1;
  group.scale.set(look.size * slim, look.size, look.size * slim);

  return {
    group, bones, legs, eyes, lids, hands,
    afar: (far) => {
      for (const w of worn) w.mesh.geometry = far ? rough(w.near) : w.near;
      for (const o of [...small, ...eyes, ...lids]) o.visible = !far;
    },
    dispose: () => {
      for (const m of made) m.dispose();
      skeleton.dispose();
    },
  };
}

const SHARED = [tunicPiece, cowlPiece, bracerPiece, trouserPiece, bootPiece, bucklePiece, rightHand('fist'), rightHand('open'), rightHand('loose')];

const everything = (look: number) => [...SHARED, headPiece(look), browPiece(look), hairPiece(look), beardPiece(look)].filter((p) => p !== null);

const todo: Piece[] = [];

/** Whether this person can be drawn without a pause to build them. If not, they go to the front of the queue. */
export function isReady(look: number) {
  const missing = everything(look).filter((p) => !cache.has(p.key));
  if (missing.length) todo.unshift(...missing);
  return missing.length === 0;
}

/** Works through everybody's meshes a little every frame, so nobody's arrival causes a hitch. */
export function prepareLooks() {
  todo.push(...[...LOOKS.keys()].flatMap(everything));
  let last = performance.now();
  const next = () => {
    const now = performance.now();
    // A slow machine draws few frames, so it has to do more in each or it would never finish.
    const deadline = now + Math.min(50, Math.max(5, (now - last) * 0.4));
    last = now;
    while (todo.length && advance(todo[0], deadline)) todo.shift();
    if (todo.length) requestAnimationFrame(next);
  };
  next();
}
