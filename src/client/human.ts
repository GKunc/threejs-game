import * as THREE from 'three';
import {
  ARM_Y, type Job, type Shape, type Skin, type Weights, ball, blend, both, carve, chain, ellipsoid, limb, polygonise, rough, pushWeights,
  skinned, slab, smax, smin,
} from './sdf';
import { airy } from './atmosphere';
import { type Complexion, DROP, EYE, EYE_R, LID_R, clothed, eyeball, hairy, lashGeometry, lashes, lidGeometry, lidSkin, plainLid, skinned as fleshed } from './flesh';
import { dress, woolOf } from './garb';
import { type Combed, type Growth, type V3, bristles, combed, grow, peeled, seeded as seededBy } from './locks';

/*
 * The people. Everybody shares one skeleton and one set of robes; heads, hair and beards differ.
 * Modelled in metres, facing -z, arms straight out to the sides. +x is their right.
 */

export const Bone = {
  Hips: 0, Spine: 1, Chest: 2, Head: 3,
  UpperR: 4, ForeR: 5, HandR: 6, UpperL: 7, ForeL: 8, HandL: 9,
  ThighR: 10, ShinR: 11, FootR: 12, ThighL: 13, ShinL: 14, FootL: 15, Hem: 16,
  /** The chin, and what's tied up at the back. */
  Jaw: 17, Tail: 18,
} as const;

/** Where each bone sits in the pose the meshes are modelled in. */
export const JOINTS: Array<readonly [number, number, number]> = [
  [0, 0.95, 0], [0, 1.06, 0], [0, 1.24, 0], [0, 1.56 - DROP, 0.02],
  [0.185, ARM_Y, 0.01], [0.455, ARM_Y, 0.01], [0.7, ARM_Y, 0.01],
  [-0.185, ARM_Y, 0.01], [-0.455, ARM_Y, 0.01], [-0.7, ARM_Y, 0.01],
  [0.095, 0.92, 0], [0.1, 0.5, 0], [0.1, 0.09, 0.02],
  [-0.095, 0.92, 0], [-0.1, 0.5, 0], [-0.1, 0.09, 0.02], [0, 0.98, 0],
  [0, 1.652 - DROP, 0], [0, 1.66 - DROP, 0.112],
];
export const LENGTHS = { upperArm: 0.27, foreArm: 0.245, thigh: 0.42, shin: 0.411 };
/** Middle of a closed fist, measured from the right wrist. The left is its mirror image. */
export const GRIP = new THREE.Vector3(0.082, 0, -0.022);

type HairStyle = 'tonsure' | 'crop' | 'bald' | 'tied' | 'bun' | 'bob' | 'braid' | 'shaved';
export interface Look {
  woman: boolean; skin: number; hair: number; eyes: number; style: HairStyle;
  beard: 0 | 1 | 2; jaw: number; nose: number; size: number;
  /** 0 for somebody young, and 1 for the oldest there is. */
  age: number; freckles?: number;
}
export const LOOKS: Look[] = [
  { woman: false, skin: 0xe0ac8a, hair: 0x5a3a24, eyes: 0x4b6b7a, style: 'tonsure', beard: 0, jaw: 1.04, nose: 1.1, size: 1.02, age: 0.35 },
  { woman: true, skin: 0xf0c3a4, hair: 0x9c4a22, eyes: 0x4f7a52, style: 'bun', beard: 0, jaw: 0.9, nose: 0.88, size: 0.96, age: 0.08, freckles: 1 },
  { woman: false, skin: 0x7d4f35, hair: 0x17110f, eyes: 0x3a2417, style: 'bald', beard: 2, jaw: 1.06, nose: 1.12, size: 1.04, age: 0.5 },
  { woman: true, skin: 0x8d5a3c, hair: 0x1b1312, eyes: 0x3a2417, style: 'shaved', beard: 0, jaw: 0.92, nose: 1, size: 0.98, age: 0.12 },
  { woman: false, skin: 0xd9a07a, hair: 0x2a1d18, eyes: 0x4a3524, style: 'tied', beard: 1, jaw: 1, nose: 1, size: 1, age: 0.28 },
  { woman: true, skin: 0xe3b28c, hair: 0x231a1c, eyes: 0x3d2a1e, style: 'bob', beard: 0, jaw: 0.93, nose: 0.85, size: 0.94, age: 0.16 },
  { woman: false, skin: 0xecc0a0, hair: 0xb9b4ac, eyes: 0x5c7f96, style: 'crop', beard: 2, jaw: 1.02, nose: 1.2, size: 0.98, age: 1 },
  { woman: true, skin: 0xc68a62, hair: 0x4a2b1a, eyes: 0x5a4326, style: 'braid', beard: 0, jaw: 0.9, nose: 0.95, size: 0.96, age: 0.2, freckles: 0.45 },
  // Nobody else has this one: it's the last monk's.
  { woman: true, skin: 0xe6cdbd, hair: 0xd3ccd2, eyes: 0x8d82c4, style: 'braid', beard: 0, jaw: 0.88, nose: 1.06, size: 0.99, age: 0.62 },
];

const cache = new Map<string, unknown>();
export function once<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

/** A mesh that takes a while to make. Everyone wearing it shares one copy. */
export interface Piece { key: string; start: () => Job; /** The same thing for somebody right in front of you. */ fine?: Piece; /** What to do with it once it's there. */ made?: () => THREE.BufferGeometry }
const started = new Map<string, Job>();
const FINE = 0.46;
export const piece = (key: string, start: (fine: number) => Job, fine = FINE): Piece => ({ key, start: () => start(1), fine: fine < 1 ? { key: `${key}+`, start: () => start(fine) } : undefined });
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


function skull(look: Look): Shape {
  const j = look.jaw;
  const w = look.woman;
  return blend(0.026,
    ellipsoid([0, 1.711, 0.014], [0.0755, 0.0925, 0.0965]),
    ellipsoid([0, 1.728, -0.036], [0.057, 0.053, 0.05]),
    ellipsoid([0, 1.646, -0.026], [0.0545 * j, 0.076, 0.06]),
    both(limb([0.0525 * j, 1.607, 0.004], [0.0165 * j, 1.5655, -0.0635], w ? 0.0135 : 0.0165, w ? 0.0105 : 0.0135)),
    ellipsoid([0, 1.5655, -0.0665], w ? [0.0135, 0.0125, 0.0125] : [0.019 * j, 0.0145, 0.0145]),
  );
}

/** Where the lips meet, at a distance from the middle. */
const seam = (x: number) => 1.6125 + 3.2 * x * x - 0.0006 * Math.exp(-((x / 0.005) ** 2));

/** `lidded` closes the skin round the eyes, for skin that leaves the opening out by itself. `open` cuts a real one. */
function headShape(look: Look, lidded = false, open = false): Shape {
  const n = look.nose;
  const w = look.woman;
  const face = blend(0.016, skull(look),
    // Cheekbones, the ridge over the eyes, and the teeth behind the mouth.
    both(ellipsoid([0.0475, 1.6555, -0.0485], w ? [0.0165, 0.0135, 0.0185] : [0.0165, 0.0125, 0.0195])),
    both(limb([0.0135, 1.6965, -0.0805], [0.0475, 1.6975, -0.0625], w ? 0.0065 : 0.0098, w ? 0.006 : 0.0078)),
    ellipsoid([0, 1.612, -0.0655], [0.0315, 0.0275, 0.0245]),
    // Something in the cheeks.
    both(ellipsoid([0.0395, 1.627, -0.0395], [0.0195 * look.jaw, 0.0335, 0.0305])),
  );
  const sockets = carve(0.012, face, both(ellipsoid([EYE[0] + 0.0005, EYE[1] + 0.0008, -0.0975], [0.0192, 0.0108, 0.0182])));
  const full_ = lidded ? blend(0.012, sockets, both(ball(EYE, LID_R - 0.0004))) : sockets;
  // Or really open, a little further than the lids that go in it are.
  const round_ = open ? carve(0.0015, full_, both(ellipsoid([EYE[0] + 0.0002, EYE[1] + 0.0009, EYE[2] - 0.0145], [0.0142, 0.0072, 0.0085]))) : full_;
  const nose = blend(0.0085, round_,
    limb([0, 1.6905, -0.0835], [0, 1.6555, -0.0905 - 0.0125 * n], 0.0062, 0.0078 * n),
    ball([0, 1.6485, -0.0935 - 0.0165 * n], 0.0088 * n),
    // Its sides, down to the cheeks.
    both(limb([0.0065, 1.676, -0.0795], [0.0088 * n, 1.6495, -0.0895], 0.0062, 0.0082 * n)),
    both(ellipsoid([0.0122 * n, 1.6445, -0.0915 - 0.0055 * n], [0.0062 * n, 0.0066, 0.0088])),
    limb([0, 1.6415, -0.0925 - 0.0135 * n], [0, 1.6365, -0.0895], 0.0042),
  );
  const nostrils = carve(0.0035, nose, both(ellipsoid([0.0066 * n, 1.6372, -0.0925 - 0.0085 * n], [0.0036 * n, 0.0045, 0.0062])));
  const full = w ? 1.22 : 1;
  const lips = blend(0.0055, nostrils,
    both(chain([[0.0035, 1.6172, -0.0915], [0.0135, 1.6172, -0.0885], [0.0245, 1.6148, -0.0785]], [0.0043 * full, 0.0041 * full, 0.0018], 0.004)),
    both(chain([[0, 1.6068, -0.0895], [0.0105, 1.6074, -0.0875], [0.0232, 1.6125, -0.0782]], [0.0056 * full, 0.0051 * full, 0.0018], 0.004)),
  );
  const mouth = carve(0.0028, lips,
    both(chain([[0, seam(0), -0.0975], [0.012, seam(0.012), -0.0945], [0.027, seam(0.027), -0.0785]], [0.0016, 0.0015, 0.0011], 0.002)),
    // The groove under the nose, and the lines from its wings to the corners of the mouth.
    limb([0, 1.633, -0.0985], [0, 1.6245, -0.0985], 0.0034, 0.004),
  );
  const lines = carve(0.009, mouth, both(limb([0.0205, 1.643, -0.0905], [0.0345, 1.613, -0.0755], 0.0025, 0.0016)));
  const ear = blend(0.003,
    carve(0.004, ellipsoid([0.0765, 1.6685, 0.013], [0.0082, 0.027, 0.0172]), ellipsoid([0.0868, 1.6695, 0.0105], [0.0088, 0.0175, 0.0105])),
    // The rim, and the lobe.
    chain([[0.0785, 1.679, -0.0035], [0.0835, 1.6945, 0.0085], [0.086, 1.692, 0.024], [0.0845, 1.674, 0.0315], [0.08, 1.652, 0.02]], [0.0026, 0.0032, 0.0034, 0.003, 0.003], 0.003),
    ellipsoid([0.0765, 1.6455, 0.0075], [0.0036, 0.0065, 0.006]),
  );
  const throat = w ? 0.0445 : 0.0535;
  const neck = blend(0.02,
    limb([0, 1.61, 0.022], [0, 1.43, 0.026], throat, throat * 1.14),
    // The cords from behind the ears down to the collarbones.
    both(limb([0.052, 1.625, 0.03], [0.014, 1.462, -0.026], 0.0115, 0.0095)),
    ...(w ? [] : [ellipsoid([0, 1.522, -0.031], [0.0085, 0.013, 0.011])]),
  );
  return blend(0.012, lines, both(ear), neck);
}

/** How much of a place on the face goes with the chin: everything under the lips' meeting, and less towards the ears. */
const chinward = (x: number, y: number, z: number) => {
  const ax = Math.abs(x);
  const mouth = step(0.036, 0.024, ax) * step(-0.058, -0.074, z);
  const line = seam(Math.min(ax, 0.026)) * mouth + 1.628 * (1 - mouth);
  const soft = 0.0034 * mouth + 0.022 * (1 - mouth);
  return step(line + soft, line - soft, y) * step(0, -0.045, z) * step(1.53, 1.56, y - z * 0.2 - 0.01);
};
const faceWeights: Skin['weights'] = (x, y, z) => {
  const w = step(1.47, 1.57, y);
  const j = chinward(x, y, z);
  return [[Bone.Chest, 1 - w], [Bone.Head, w * (1 - j)], [Bone.Jaw, w * j]];
};

/** For somebody right in front of you there are two: one for skin that can leave the eyes open, and one for the plain look. */
const headPiece = (i: number, plain = false) => piece(plain ? `face${i}` : `head${i}`, (k) => {
  const look = LOOKS[i];
  return lowered(polygonise(headShape(look, k < 1, plain), [-0.11, 1.42, -0.135], [0.11, 1.82, 0.125], 0.0068 * k, {
    weights: faceWeights,
    tint: (x, y, z) => {
      const ax = Math.abs(x);
      // The shape of the lips, and the line where they meet.
      const m = seam(ax), full = Math.max(0, 1 - (ax * ax) / 0.00063), lip = look.woman ? 1.1 : 0.94;
      const within = y > m ? (0.0078 * full ** 0.7 - 0.0012 * Math.exp(-ax * ax / 0.000012)) * lip - y + m : 0.0092 * full ** 0.75 * lip - m + y;
      const lips = z < -0.07 && full > 0 ? step(-0.002, 0.0016, within) : 0;
      const gap = z < -0.07 ? step(0.0031, 0.0006, Math.abs(y - m)) * step(0.027, 0.021, ax) * 0.5 : 0;
      const blush = near(ax, y, z, [0.046, 1.648, -0.07], 0.034) * 0.5 + near(ax, y, z, [0, 1.648, -0.112], 0.022) * 0.5 + near(ax, y, z, [0.088, 1.67, 0.01], 0.03) * 0.4;
      const lid = near(ax, y, z, EYE, 0.026) * 0.22;
      const stubble = look.woman ? 0 : step(1.63, 1.585, y) * step(0.03, -0.03, z) * 0.14;
      const red = lips * (look.woman ? 0.55 : 0.3);
      const dark = 1 - gap;
      return [(1 - lid * 0.7 - stubble - red * 0.2) * dark, (1 - lid - stubble - blush * 0.18 - red * 0.75) * dark, (1 - lid * 0.8 - stubble * 0.8 - blush * 0.16 - red * 0.65) * dark];
    },
  }));
}, 0.54);

/** Brows and lashes in the hair colour, so the eyes read from a distance. */
const browPiece = (i: number) => piece(`brow${i}`, () => {
  const { woman } = LOOKS[i];
  const t = woman ? 0.0026 : 0.0044;
  return lowered(polygonise(
    both(chain([[0.0135, 1.7, -0.0955], [0.031, 1.7055, -0.0905], [0.05, 1.699, -0.073]], [t, t * 1.05, t * 0.5])),
    [-0.065, 1.67, -0.11], [0.065, 1.72, -0.055], 0.0025, { weights: rigid(Bone.Head) }));
});

const strands = (x: number, y: number, z: number, amount: number) =>
  Math.sin(Math.atan2(x, z) * 34 + y * 30) * Math.sin(y * 70 + x * 40) * amount;

/** The face is a window cut out of a full head of hair, and so are the ears and the neck. Its edge makes the hairline. */
const windowIn = (look: Look) => ellipsoid([0, 1.643, -0.112], [0.071, look.woman ? 0.099 : 0.104, 0.083]);
const nape: Shape = (_x, y, z) => y - (z > 0.02 ? 1.615 : 1.652);
const ears = both(ellipsoid([0.09, 1.662, 0.006], [0.021, 0.038, 0.028]));
const BRAID: V3[] = Array.from({ length: 9 }, (_, i) => [i % 2 ? 0.005 : -0.005, 1.67 - i * 0.034, 0.118 + Math.min(i, 5) * 0.012]);

function hairShape(look: Look): Shape {
  const { style } = look;
  const base = skull(look);
  const thick = style === 'shaved' ? 0.0035 : style === 'crop' ? 0.012 : 0.0145;
  const window_ = windowIn(look);
  // Thin where it starts, and thicker further in.
  const cap: Shape = (x, y, z) => base(x, y, z) - thick * step(1.6, 1.68, y) * (style === 'shaved' ? 1 : style === 'bob' ? 0.55 + 0.45 * step(0, 0.03, window_(x, y, z)) : 0.32 + 0.68 * step(0, 0.034, window_(x, y, z))) + strands(x, y, z, style === 'shaved' ? 0 : 0.0012);
  const tidy = carve(0.008, cap, window_, nape, ears);
  switch (style) {
    case 'bald': case 'shaved': return tidy;
    case 'crop': return carve(0.01, blend(0.02, tidy, ellipsoid([0, 1.778, -0.035], [0.056, 0.026, 0.045])), window_);
    case 'tonsure': return carve(0.006, tidy, ellipsoid([0, 1.815, 0.02], [0.061, 0.05, 0.066]));
    case 'bun': return blend(0.012, tidy, ball([0, 1.785, 0.088], 0.037), limb([0, 1.76, 0.07], [0, 1.785, 0.088], 0.02));
    case 'tied': return blend(0.012, tidy, chain([[0, 1.72, 0.108], [0, 1.68, 0.135], [0, 1.58, 0.135], [0, 1.48, 0.15]], [0.017, 0.02, 0.019, 0.006]));
    case 'braid': return blend(0.012, tidy, blend(0.006, ...BRAID.map((p, i) => ellipsoid(p, [0.0215 - i * 0.0011, 0.023, 0.0195]))));
    case 'bob': {
      const fall = both(chain([[0.06, 1.74, -0.012], [0.083, 1.67, -0.004], [0.08, 1.592, -0.008]], [0.024, 0.0235, 0.0165], 0.02));
      const back = ellipsoid([0, 1.655, 0.055], [0.083, 0.082, 0.056]);
      return carve(0.012, blend(0.022, carve(0.008, cap, nape), fall, back), window_);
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
      const [a, b, c] = away(x, y, z, [0, 1.785, 0.088]);
      // Drawn back to it, and wound round it.
      const wound = step(0.052, 0.038, Math.hypot(x, y - 1.785, z - 0.088));
      return [-a * (1 - wound) + b * wound, -b * (1 - wound) - a * wound + up(z), -c + wound * c * 0.6];
    };
    case 'tied': return (x, y, z) => {
      const [a, b, c] = away(x, y, z, [0, 1.722, 0.112]);
      const tail = step(0.104, 0.122, z) * step(1.735, 1.715, y);
      return [-a * (1 - tail), -b * (1 - tail) - tail + up(z), -c * (1 - tail) + tail * 0.12];
    };
    case 'braid': return (x, y, z) => {
      const [a, b, c] = away(x, y, z, [0, 1.67, 0.115]);
      const tail = step(0.1, 0.112, z) * step(1.69, 1.665, y);
      return [-a * (1 - tail) + tail * Math.sign(Math.sin((1.67 - y) * 92)) * 0.75, -b * (1 - tail) - tail + up(z), -c * (1 - tail)];
    };
    case 'bob': return (x, y, z) => {
      const top = step(1.745, 1.785, y);
      const front = step(0, -0.05, z) * step(1.68, 1.72, y);
      return [Math.sign(x - 0.018) * (top + front * 0.9) - x * 1.6 * (1 - top), -0.25 - (1 - top), 0.25 * top + (z < 0 ? 0.02 + front * 0.5 : 0.05) * (1 - top)];
    };
    default: return (x, y, z) => {
      const [a, b, c] = away(x, y, z, [0.012, 1.8, 0.05]);
      const front = step(-0.02, -0.07, z);
      return [a + front * 0.35, b - 0.45, c - front * 0.2];
    };
  }
}
/** Where a strand is, among its neighbours. */
const acrossOf = ({ style }: Look) => (x: number, y: number, z: number) => {
  if (style === 'bun') return Math.hypot(x, y - 1.785, z - 0.088) < 0.045 ? Math.hypot(x, y - 1.785) : Math.atan2(x, y - 1.785 - (z - 0.088)) * 0.075;
  if (style === 'tied' || style === 'braid') return z > 0.108 && y < 1.7 ? Math.atan2(x, z - 0.115) * 0.02 + (style === 'braid' ? y * 0.9 : 0) : Math.atan2(x, y - 1.7) * 0.075;
  return Math.atan2(x, z - 0.03) * 0.08;
};
/** The tail and the braid hang from the back of the head. */
const hairWeights = ({ style }: Look): Skin['weights'] => (_x, y, z) => {
  const w = z > 0.095 && (style === 'tied' || style === 'braid') ? step(1.672, 1.615, y) : 0;
  return [[Bone.Tail, w], [Bone.Head, 1 - w]];
};

const hairPiece = (i: number) => LOOKS[i].style === 'bald' ? null : piece(`hair${i}`, function* (k) {
  const look = LOOKS[i];
  const window_ = windowIn(look);
  const g = yield* polygonise(hairShape(look), [-0.115, 1.34, -0.125], [0.115, 1.85, 0.205], 0.0082 * k, {
    weights: hairWeights(look),
    tint: (x, y, z) => { const t = 0.86 + strands(x, y, z, 0.34); return [t, t, t]; },
  });
  const head = headShape(look);
  combed(g, combOf(look), acrossOf(look), look.style === 'bob'
    // It hangs over the ears and the neck, and only the ends of it are thin.
    ? (x, y, z) => Math.min(window_(x, y, z) * 1.4, (y - 1.588 - Math.max(0, 0.02 - z) * 0.1) * 0.9)
    : (x, y, z) => Math.min(window_(x, y, z), z > 0.09 ? 1 : nape(x, y, z), ears(x, y, z), z < 0.05 ? (head(x, y, z) + 0.0006) * 7 : 1));
  return peeled(g, head).translate(0, -DROP, 0);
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
  const hair = hairShape(look), bone = skull(look);
  const on: Shape = (x, y, z) => Math.min(hair(x, y, z), bone(x, y, z) - 0.0016);
  const drawn = style === 'bun' || style === 'tied' || style === 'braid';
  const heart: V3 = [0, 1.7, 0.012];
  const root = (rnd: () => number): V3 | null => {
    const d = anyWay(rnd);
    const l = toSurface(hair, heart, d);
    const p: V3 = [heart[0] + d[0] * l, heart[1] + d[1] * l, heart[2] + d[2] * l];
    return bone(...p) > 0.0028 && p[1] > 1.6 && windowIn(look)(...p) > (drawn ? 0.008 : 0.002) ? p : null;
  };
  const window_ = windowIn(look);
  const fringe = style === 'bob' ? 0.003 : 0.007;
  const base = { on, comb: combOf(look), weights: hairWeights(look), root, stop: ((x, y, z) => window_(x, y, z) + fringe) as Shape };
  const all: Growth[] = [drawn
    ? { ...base, count: 620, long: [0.05, 0.1], wide: [0.007, 0.011], lift: [0.0016, 0.0008], steps: 7, seed: 11 + i }
    : style === 'bob'
      ? { ...base, count: 760, long: [0.06, 0.12], wide: [0.008, 0.013], lift: [0.0032, 0.0014], steps: 8, seed: 11 + i }
      : { ...base, count: 900, long: [0.026, 0.044], wide: [0.006, 0.01], lift: [0.0036, 0.0052], steps: 5, seed: 11 + i }];
  if (style === 'tied' || style === 'braid') {
    const path: V3[] = style === 'braid' ? BRAID : [[0, 1.7, 0.125], [0, 1.66, 0.136], [0, 1.6, 0.136], [0, 1.54, 0.142], [0, 1.5, 0.147]];
    all.push({
      ...base, count: 240, long: style === 'braid' ? [0.02, 0.034] : [0.06, 0.1], wide: [0.005, 0.009], lift: [0.0016, 0.0026], steps: 5, seed: 31 + i,
      root: (rnd) => {
        const c = path[Math.floor(rnd() * path.length)], d = anyWay(rnd), l = toSurface(hair, c, d);
        return l > 0.06 ? null : [c[0] + d[0] * l, c[1] + d[1] * l, c[2] + d[2] * l];
      },
    });
  }
  return lowered(grow(all));
});

function beardShape(look: Look): Shape {
  const long = look.beard === 2;
  const jaw = skull(look);
  const grow_: Shape = (x, y, z) => jaw(x, y, z) - (long ? 0.013 : 0.0065) * step(1.655, 1.6, y) + strands(x, y, z, 0.0014);
  const body = long ? blend(0.022, grow_, limb([0, 1.575, -0.066], [0, 1.515, -0.078], 0.026, 0.012)) : grow_;
  const trimmed = carve(0.006, body, beardTop, (_x, _y, z) => 0.012 - z, mouthGap);
  return blend(0.005, trimmed, both(chain([[0.002, 1.6295, -0.0965], [0.018, 1.6245, -0.0905], [0.0285, 1.61, -0.077]], [0.0046, 0.0046, 0.0028])));
}
const beardTop: Shape = (x, y, z) => 1.626 + step(-0.055, 0, z) * 0.032 - Math.max(0, 0.03 - Math.abs(x)) * 0.1 - y;
const mouthGap = ellipsoid([0, 1.611, -0.098], [0.0245, 0.0112, 0.026]);
const beardComb: Combed = (x, y, z) => {
  const lip = step(1.612, 1.622, y) * step(0.032, 0.022, Math.abs(x)) * step(-0.07, -0.085, z);
  return [-x * 7 * (1 - lip) + Math.sign(x) * lip * 1.3, -1, -0.25 * (1 - lip)];
};

const beardPiece = (i: number) => !LOOKS[i].beard ? null : piece(`beard${i}`, function* (k) {
  const g = yield* polygonise(beardShape(LOOKS[i]), [-0.09, 1.48, -0.125], [0.09, 1.67, 0.03], 0.0066 * k, {
    weights: beardWeights,
    tint: (x, y, z) => { const t = 0.86 + strands(x, y, z, 0.3); return [t, t, t]; },
  });
  const head = headShape(LOOKS[i]);
  combed(g, beardComb, (x, y) => Math.atan2(x, 0.11) * 0.09 + y * 0.02, (x, y, z) => Math.min(beardTop(x, y, z), z < -0.06 ? mouthGap(x, y, z) * 1.6 : 1, 0.012 - z, (head(x, y, z) + 0.0004) * 6));
  return peeled(g, head).translate(0, -DROP, 0);
}, 0.6);
const beardWeights: Skin['weights'] = (x, y, z) => {
  const j = chinward(x, y, z);
  return [[Bone.Head, 1 - j], [Bone.Jaw, j]];
};
const whiskerPiece = (i: number) => !LOOKS[i].beard ? null : piece(`whiskers${i}`, () => {
  const look = LOOKS[i];
  const long = look.beard === 2;
  const beard = beardShape(look), face = headShape(look);
  const on: Shape = (x, y, z) => Math.min(beard(x, y, z), face(x, y, z) - 0.0008);
  const base = { on, comb: beardComb, weights: beardWeights, wide: [0.005, 0.008] as [number, number], steps: 4, stop: ((x, y, z) => mouthGap(x, y, z) + 0.0022) as Shape };
  const from = (heart: V3, ok: (p: V3) => boolean) => (rnd: () => number): V3 | null => {
    const d = anyWay(rnd);
    if (d[2] > 0.35) return null;
    const l = toSurface(beard, heart, d);
    const p: V3 = [heart[0] + d[0] * l, heart[1] + d[1] * l, heart[2] + d[2] * l];
    return p[2] < 0.012 && ok(p) ? p : null;
  };
  const chin = from([0, 1.585, -0.03], (p) => p[1] < 1.64 && face(...p) > 0.0015);
  return lowered(grow([
    { ...base, count: long ? 620 : 560, root: chin, long: long ? [0.024, 0.042] : [0.012, 0.02], lift: long ? [0.0034, 0.003] : [0.0022, 0.0034], seed: 51 + i },
    { ...base, count: 130, root: from([0, 1.62, -0.07], (p) => p[1] > 1.615 && p[1] < 1.633 && Math.abs(p[0]) < 0.03 && p[2] < -0.07), long: [0.009, 0.015], lift: [0.0018, 0.0022], seed: 71 + i },
  ]));
});

/** Brows, a hair at a time: up at the start, along in the middle, and down at the end. */
const bristlePiece = (i: number) => piece(`bristles${i}`, () => {
  const look = LOOKS[i];
  const rnd = seededBy(90 + i);
  const thick = look.woman ? 0.0024 : 0.0038 + look.age * 0.0006;
  const hairs = [1, -1].flatMap((side) => Array.from({ length: look.woman ? 230 : 300 }, () => {
    const t = rnd() ** 0.9;
    const x = 0.0105 + t * 0.0405;
    const y = 1.6985 + 0.0052 * step(0, 0.55, t) - 0.0075 * step(0.55, 1, t) + (rnd() - 0.5) * 2 * thick * (1 - t * 0.72) * (0.6 + 0.4 * step(0, 0.15, t));
    const a = 0.95 * (1 - step(0, 0.3, t)) + 0.3 - 0.75 * step(0.5, 0.95, t) + (rnd() - 0.5) * 0.35;
    const way: V3 = [Math.cos(a) * side, Math.sin(a), 0.12 + t * 0.55];
    return { at: [x * side, y, -0.088 + t * 0.02] as V3, way, long: 0.0042 + rnd() * 0.003 + (look.woman ? 0 : look.age * 0.0025), wide: 0.00026 + rnd() * 0.00014 };
  }));
  return lowered(bristles(headShape(look, true), hairs, Bone.Head));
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
  limb([0.1, 0.52, -0.002], [0.1, 0.33, 0.012], 0.062, 0.056),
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
    [-0.18, -0.01, -0.18], [0.18, 0.43, 0.12], 0.0135 * k, {
      weights: (x, y, z) => {
        const s = x > 0 ? 0 : 3;
        const foot = step(0.15, 0.075, y + Math.max(0, z) * 0.3);
        return [[Bone.ShinR + s, 1 - foot], [Bone.FootR + s, foot]];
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

const eyeGeometry = () => once('eye', () => {
  const g = new THREE.SphereGeometry(EYE_R, 20, 14);
  g.rotateX(-Math.PI / 2);
  return g;
});

/** Hip, knee and ankle of each leg. The robe is held outside these, so knees push the cloth instead of poking through. */
function overLegs(m: THREE.MeshStandardMaterial, legs: THREE.Vector3[], gap: number) {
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
        }`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        for (int i = 0; i < 6; i += 3) {
          transformed = clear(transformed, legs[i], legs[i + 1], ${(0.092 + gap).toFixed(3)});
          transformed = clear(transformed, legs[i + 1], legs[i + 2], ${(0.074 + gap).toFixed(3)});
        }`);
  };
  m.customProgramCacheKey = () => `${key()} legs${gap}`;
}

// ---------- Putting a person together ----------

export const LID_OPEN = -0.05;
export const LID_SHUT = -0.58;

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
  /** Someone a long way off needs neither eyelids nor sixty thousand triangles, and someone up close needs more of both. */
  seen: (far: boolean, close: boolean) => void;
  /** Whether what they need close up is still being made. */
  waiting: () => boolean;
  /** 0 with the eyes open, and 1 with them shut. */
  blink: (much: number) => void;
  /** How far the mouth is open, in radians of jaw. */
  part: (much: number) => void;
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
  const worn: Array<{ mesh: THREE.SkinnedMesh; near: THREE.BufferGeometry; fine?: Piece | (() => THREE.BufferGeometry); plain?: Piece }> = [];
  /** Only the larger pieces throw shadows; nobody can see a buckle's. */
  const wear = (what: THREE.BufferGeometry | Piece, m: THREE.Material, shadow = false, fine?: Piece | (() => THREE.BufferGeometry)) => {
    const mesh = new THREE.SkinnedMesh('key' in what ? finish(what) : what, m);
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.boundingSphere = REACH;
    worn.push({ mesh, near: mesh.geometry, fine: fine ?? ('key' in what ? what.fine : undefined) });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const parted = { value: 0 };
  const face: Complexion = { woman: look.woman, hair: look.hair, age: look.age, freckles: look.freckles ?? 0, stubble: look.woman ? 0 : look.beard ? 0.5 : 1, shaven: look.style === 'shaved', lips: look.woman ? 1.1 : 0.94 };
  const skin = fleshed(material(look.skin, 0.62, { emissive: look.skin, emissiveIntensity: 0.07 }), face, parted);
  const hair = hairy(material(look.hair, 0.6), false);
  const cloth = clothed(material(wool, 0.95), { kind: 'cloth', folds: 0.0065 });
  const robe = material(new THREE.Color(wool).multiplyScalar(0.92), 0.95, { side: THREE.DoubleSide });
  const hood = clothed(material(new THREE.Color(wool).multiplyScalar(0.8), 1), { kind: 'cloth', coarse: 1.5 });
  // A little darker than the blade, or the white one glows and hides its wearer's face.
  const cord = new THREE.Color(dye).multiplyScalar(0.7);
  const dyed = clothed(material(cord, 0.85, { side: THREE.DoubleSide, emissive: cord, emissiveIntensity: 0.1 }), { kind: 'cloth', coarse: 0.6, trim: true });
  const tails = material(cord, 0.85, { side: THREE.DoubleSide, emissive: cord, emissiveIntensity: 0.1 });
  const legs = Array.from({ length: 6 }, (_, i) => new THREE.Vector3(i < 3 ? 0.1 : -0.1, 0.92 - (i % 3) * 0.4, 0));
  overLegs(robe, legs, 0.006);
  overLegs(tails, legs, 0.02);
  clothed(robe, { kind: 'cloth', folds: 0.006 });
  clothed(tails, { kind: 'cloth', coarse: 0.6, trim: true });
  const leather = clothed(material(0x4a3024, 0.65), { kind: 'leather' });
  const dark = clothed(material(new THREE.Color(wool).multiplyScalar(0.42), 1), { kind: 'cloth', coarse: 1.2 });
  const brass = clothed(material(0xc9a352, 0.35, { metalness: 0.75 }), { kind: 'metal' });

  wear(headPiece(lookIndex), skin, true);
  worn[0].plain = headPiece(lookIndex, true).fine;
  // What there is at every setting but the better ones, up close.
  const drawn: THREE.Object3D[] = [wear(browPiece(lookIndex), hair)];
  const small: THREE.Object3D[] = [];
  const [locks, beard] = covered ? [null, null] : [hairPiece(lookIndex), beardPiece(lookIndex)];
  const cap = locks && wear(locks, hair, true);
  if (beard) wear(beard, hair);
  // And what there is only then.
  const close: Array<{ mesh: THREE.SkinnedMesh; piece: Piece }> = [];
  const add = (p: Piece | null, m: THREE.Material) => {
    if (!p) return;
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), m);
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.boundingSphere = REACH;
    mesh.receiveShadow = true;
    mesh.visible = false;
    group.add(mesh);
    close.push({ mesh, piece: p });
  };
  add(bristlePiece(lookIndex), hair);
  if (!covered) {
    const card = hairy(material(look.hair, 0.6), true);
    add(lockPiece(lookIndex), card);
    add(whiskerPiece(lookIndex), card);
  }
  wear(tunicPiece, cloth, true);
  wear(stoleGeometry(), dyed);
  wear(cowlPiece, hood);
  wear(bracerPiece, leather);
  wear(trouserPiece, dark, true);
  wear(bootPiece, leather, true);
  wear(skirtGeometry(), robe, true, () => skirtGeometry(true));
  wear(tailGeometry(), tails);
  wear(sashGeometry(), dyed);
  wear(beltGeometry(), leather);
  const buckle = wear(bucklePiece, brass);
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

  // Eyes are little balls that sit in the sockets and turn with the head.
  const shut = { value: 0 };
  const socket = new THREE.MeshBasicMaterial({ color: 0x1c0b09, side: THREE.BackSide });
  made.push(socket);
  /** The better eyes, lids and lashes, instead of the ones that are drawn. */
  const living: THREE.Object3D[] = [];
  const white = new THREE.MeshStandardMaterial({ color: 0xe9e1d6, roughness: 0.6 });
  const iris = new THREE.MeshStandardMaterial({ color: look.eyes, roughness: 0.55 });
  const pupil = new THREE.MeshBasicMaterial({ color: 0x0c0a0c });
  made.push(white, iris, pupil);
  // They lie on the ball, so they have to be as round as it is.
  const discs = once('iris', () => [0.0064, 0.0029].map((r, i) => new THREE.SphereGeometry(EYE_R + 0.0002 + i * 0.0002, 20, 4, 0, Math.PI * 2, 0, Math.asin(r / EYE_R)).rotateX(-Math.PI / 2)));
  const eyes = [1, -1].map((s) => {
    const eye = new THREE.Group();
    eye.position.set(EYE[0] * s, EYE[1] - DROP - JOINTS[Bone.Head][1], EYE[2] - JOINTS[Bone.Head][2]);
    const ball_ = new THREE.Mesh(eyeGeometry(), white);
    eye.add(ball_);
    drawn.push(ball_);
    discs.forEach((d, i) => {
      const m = new THREE.Mesh(d, i ? pupil : iris);
      eye.add(m);
      drawn.push(m);
    });
    const real = new THREE.Mesh(once('eyeball', () => new THREE.SphereGeometry(EYE_R, 40, 30).rotateX(-Math.PI / 2)), eyeball(look.eyes, shut, s as 1 | -1));
    made.push(real.material);
    real.receiveShadow = true;
    // Behind it, where you'd otherwise see out of the back of their head.
    const cup = new THREE.Mesh(once('cup', () => new THREE.SphereGeometry(LID_R * 0.99, 20, 14)), socket);
    eye.add(real, cup);
    living.push(real, cup);
    bones[Bone.Head].add(eye);
    return eye;
  });

  // Upper lids, resting slightly closed. Turning them down makes a blink.
  const lidColor = new THREE.Color(look.skin).multiplyScalar(0.9), lineColor = new THREE.Color(look.hair).multiplyScalar(0.4).lerp(lidColor, look.woman ? 0.05 : 0.35);
  const drawnLid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide, emissive: look.skin, emissiveIntensity: 0.06 });
  made.push(drawnLid);
  const lidded = lidSkin(material(look.skin, 0.55, { vertexColors: false, side: THREE.DoubleSide }), face, shut);
  const lashed = lashes(face, shut);
  made.push(lashed);
  const lids = eyes.map((eye, i) => {
    const s = i ? -1 : 1;
    const [lid, low] = [true, false].map((upper) => new THREE.Mesh(once(`lid${s}${upper}${lookIndex}`, () => plainLid(s, upper, lidColor, upper ? lineColor : lidColor.clone().lerp(lineColor, 0.4))), drawnLid));
    const real = new THREE.Mesh(once(`lid${s}`, () => lidGeometry(s)), lidded);
    real.receiveShadow = true;
    const hairs = new THREE.Mesh(once(`lash${s}`, () => lashGeometry(s)), lashed);
    for (const m of [lid, low, real, hairs]) { m.position.copy(eye.position); bones[Bone.Head].add(m); }
    drawn.push(lid, low);
    living.push(real);
    small.push(hairs);
    return lid;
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
  for (const o of [...living, ...small]) o.visible = false;
  return {
    group, bones, legs, eyes, lids, hands,
    seen: (far, near_) => {
      const rich = airy.rich > 0 && !far;
      const now = far ? 0 : !rich ? (near_ ? 4 : 1) : near_ ? 3 : 2;
      if (now === state && !lacking) return;
      state = now;
      lacking = false;
      const got = (p: Piece | (() => THREE.BufferGeometry) | undefined) => {
        if (!p) return undefined;
        if (typeof p === 'function') return p();
        if (cache.has(p.key)) return p.made ? p.made() : cache.get(p.key) as THREE.BufferGeometry;
        hurry(p);
        lacking = true;
        return undefined;
      };
      for (const w of worn) w.mesh.geometry = far ? rough(w.near) : (now === 3 && got(w.fine)) || (now === 4 && got(w.plain)) || w.near;
      let ready = now === 3;
      for (const c of close) {
        const g = now === 3 ? got(c.piece) : undefined;
        if (g) c.mesh.geometry = g;
        c.mesh.visible = !!g;
        ready &&= !!g;
      }
      // Somebody with a shaved head has it painted on.
      if (cap) cap.visible = !(rich && look.style === 'shaved');
      for (const o of drawn) o.visible = !far && !rich;
      if (rich && !ready) drawn[0].visible = true;
      for (const o of living) o.visible = rich;
      for (const o of small) o.visible = now === 3;
      for (const e of [...eyes, buckle]) e.visible = !far;
    },
    waiting: () => lacking,
    blink: (much) => { shut.value = much; },
    part: (much) => { parted.value = much; },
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
    while (todo.length && advance(todo[0], deadline)) todo.shift();
    if (todo.length) requestAnimationFrame(next); else working = false;
  };
  next();
}
