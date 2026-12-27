import * as THREE from 'three';
import { FLASH, HEAVE, THROW, WHIRL } from '../shared/config';
import { Action, type PlayerState, isGliding, strikeOf, swingOf } from '../shared/player';
import type { Dress } from '../shared/protocol';
import { Masonry, at } from './masonry';
import { CALM as CALM_MOOD, type Mood, burning, crust, hot, metal, spike } from './vale/ember';
import { seeded } from '../solo/isles';
import { Flip } from './flip';
import { ANKLE, Gait, type Going, type Placed, TOO_FAST } from './gait';
import { Bone, GRIP, JOINTS, LENGTHS, LOOKS, type Person, makePerson } from './human';
import { nameplate } from './ornament';
import { PALETTE } from './palette';
import { bendLimb, frame } from './rig';
import { runeRing, runes } from './runes';
import { isCloaked } from './garb';
import { type Edge, dropSword, edgeOf, makeSword } from './swords';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const TRAIL = 16;

interface Pose {
  hand: THREE.Vector3; dir: THREE.Vector3; off: THREE.Vector3; lean: number; twist: number;
  /** 1 puts the left hand on the hilt as well. */
  both: number;
}
const pose = (hand: number[], dir: number[], off: number[], lean = 0, twist = 0, both = 0): Pose => ({
  hand: V(hand[0], hand[1], hand[2]), dir: V(dir[0], dir[1], dir[2]).normalize(), off: V(off[0], off[1], off[2]), lean, twist, both,
});

// Fighter space: +x is their right, -z is forward. Hand positions are for the middle of the fist.
const REST = pose([0.2, 1.08, -0.36], [-0.22, 0.78, -0.58], [-0.3, 0.98, -0.1], 0.03, -0.1);
const RUN = pose([0.34, 1.02, -0.16], [0.25, 0.45, -0.86], [-0.24, 1.1, -0.26], 0.12, 0);
const GUARD = pose([0.16, 1.16, -0.43], [-0.62, 0.76, -0.2], [-0.1, 1.1, -0.4], -0.02, 0.05, 1);
const STUN = pose([0.52, 1.2, 0.08], [0.8, 0.4, 0.4], [-0.52, 1.26, 0.06], -0.38);
const EMPTY = pose([0.36, 1.28, -0.44], [0, 0.3, -1], [-0.32, 1.02, -0.12], 0.05, 0.1);
// Arms out, face down, the robe filled with wind.
const GLIDE_POSE = pose([0.66, 1.52, -0.02], [0.72, 0.06, -0.55], [-0.66, 1.52, -0.02], 0.5, 0);
// Curled up in a somersault, with the blade out of the way of the knees and the other hand on one.
const CURLED = pose([0.46, 1.12, -0.16], [0.86, 0.3, 0.4], [-0.2, 0.96, -0.42], 0.5, 0);
const RIDING = pose([0.13, 1.12, -0.34], [-0.9, 0.3, -0.3], [-0.13, 1.12, -0.34], 0.06, 0);
/** With nothing to do: arms down, one hand on the belt, or both in front. */
const CALMS = [
  pose([0.29, 0.87, -0.05], [-0.9, 0.3, -0.3], [-0.29, 0.87, -0.03], 0, 0),
  pose([0.2, 1.05, -0.17], [-0.9, 0.3, -0.3], [-0.29, 0.87, -0.04], 0, 0.06),
  pose([0.065, 0.99, -0.25], [-0.9, 0.3, -0.3], [-0.075, 0.985, -0.27], 0.02, 0),
];
const CALM = CALMS[0];
/** Running with nothing in them. */
const EMPTY_RUN = pose([0.26, 1.09, -0.17], [-0.9, 0.3, -0.3], [-0.26, 1.09, -0.17], 0.12, 0);
/** Telling somebody something. */
const TELLING = pose([0.2, 1.08, -0.3], [-0.9, 0.3, -0.3], [-0.24, 0.98, -0.22], 0.02, 0.05);
const KNELT = pose([0.14, 0.94, -0.28], [-0.9, 0.3, -0.3], [-0.14, 0.94, -0.28], 0.3, 0);
/** Arms a little out from the sides and the face up, as if it had started to rain. */
const SINGING = pose([0.44, 1.22, -0.2], [0.3, -0.92, -0.2], [-0.44, 1.26, -0.2], -0.3, 0);
const SWING_POSES: Pose[][] = [
  [
    pose([0.42, 1.48, 0.0], [0.5, 0.6, 0.62], [-0.28, 1.22, -0.26], 0, -0.6),
    pose([0.12, 1.28, -0.52], [0.05, 0.05, -1], [-0.3, 1.08, -0.16], 0.14, 0.05),
    pose([-0.3, 1.08, -0.36], [-0.92, -0.2, -0.25], [-0.36, 1.0, 0.08], 0.1, 0.65),
  ],
  [
    pose([-0.28, 1.4, -0.2], [-0.72, 0.5, 0.48], [-0.36, 1.08, 0.04], 0, 0.65),
    pose([0.08, 1.24, -0.53], [0, 0, -1], [-0.32, 1.08, 0.06], 0.14, 0),
    pose([0.5, 1.12, -0.16], [0.94, -0.15, -0.2], [-0.3, 1.12, -0.2], 0.1, -0.65),
  ],
  [
    pose([0.08, 1.88, 0.02], [0, 0.5, 0.87], [0, 1.85, 0.05], -0.2, 0, 1),
    pose([0.05, 1.55, -0.46], [0, 0.35, -0.95], [-0.04, 1.48, -0.44], 0.16, 0, 1),
    pose([0.03, 0.98, -0.5], [0, -0.42, -0.9], [-0.05, 0.98, -0.46], 0.45, 0, 1),
  ],
];
// Fourth Cut: both hands, from behind the right shoulder all the way round to the left.
const FOURTH_POSES = [
  pose([0.44, 1.34, 0.04], [0.75, 0.2, 0.62], [0.2, 1.3, -0.12], -0.06, -0.95, 1),
  pose([0.1, 1.18, -0.54], [0.1, -0.02, -1], [-0.04, 1.14, -0.48], 0.2, 0, 1),
  pose([-0.4, 1.12, -0.24], [-0.85, -0.08, 0.4], [-0.44, 1.08, -0.14], 0.12, 0.95, 1),
];
const WHIRL_POSES = [
  pose([0.44, 0.94, 0.12], [0.62, -0.2, 0.75], [-0.16, 1.26, -0.4], 0.16, -0.95),
  pose([0.58, 1.16, -0.26], [0.86, -0.06, -0.5], [-0.52, 1.2, 0.02], 0.1, 0.1),
];
const FLASH_POSES = [
  pose([0.36, 1.1, 0.04], [0.5, 0.1, 0.85], [-0.1, 1.24, -0.46], 0.2, -0.7),
  pose([0.52, 1.2, -0.3], [0.96, 0.02, -0.28], [-0.36, 1.12, 0.12], 0.34, 0.35),
];
const PUSH_POSES = [
  pose([0.36, 1.06, 0.02], [0.2, 0.8, 0.4], [-0.24, 1.38, -0.12], -0.1, 0.5),
  pose([0.38, 1.04, 0.06], [0.3, 0.8, 0.35], [-0.08, 1.46, -0.66], 0.2, -0.45),
];
// Up with an open hand, and down with it on the ground.
const HEAVE_POSES = [
  pose([0.4, 1.02, 0.08], [0.35, 0.75, 0.4], [-0.2, 1.98, -0.2], -0.24, 0.15),
  pose([0.46, 1.2, 0.14], [0.45, 0.72, 0.45], [-0.04, 0.72, -0.62], 0.82, -0.3),
];
const PULL_POSES = [
  pose([0.38, 1.04, 0.06], [0.3, 0.8, 0.35], [-0.08, 1.46, -0.66], 0.15, -0.45),
  pose([0.36, 1.06, 0.02], [0.2, 0.8, 0.4], [-0.32, 1.14, -0.02], -0.18, 0.5),
];

// Undyed wool and earth pigments, so the blades own all the bright colour.
const WOOL = [0xc9b79a, 0x8a6f5a, 0xa8a5a0, 0x6d5a63, 0xb58b6b, 0x7c8274];

/** What's worn on the road, with a lantern to it. */
const LANTERNED: Record<string, true> = { novice: true, marsh: true, ferry: true, pilgrim: true };
const seaLight = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.2, 2.2, 2.2) });

/** Bots are called Brother or Sister, so give them a face to match. Everybody in a room looks different. */
export function pickLook(name: string, id: number, taken: Set<number>) {
  const fits = LOOKS.slice(0, 8).map((_, i) => i).filter((i) =>
    name.startsWith('Sister ') ? LOOKS[i].woman : name.startsWith('Brother ') ? !LOOKS[i].woman : true);
  const from = (id * 3) % fits.length;
  const order = [...fits.slice(from), ...fits.slice(0, from)];
  return order.find((i) => !taken.has(i)) ?? order[0];
}

const UP = V(0, 1, 0);
/** What a somersault goes round: the middle of somebody curled up. */
const MIDDLE = 1;
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const joint = (b: number) => V(...(JOINTS[b] as [number, number, number]));

export class Fighter {
  readonly root = new THREE.Group();
  readonly light: THREE.PointLight;
  readonly trail: THREE.Mesh;
  readonly tip = V(0, 0, 0);
  readonly base = V(0, 0, 0);
  state!: PlayerState;
  /** Someone with nobody to fight keeps their blade put away. */
  armed = true;
  /** Where they're sitting, in their own space, when they're on something's back. */
  seat?: THREE.Vector3;
  private seated = 0;
  /** Down on both knees. */
  down = false;
  private knelt = 0;
  mood: Mood = CALM_MOOD;

  private readonly person: Person;
  private sword: THREE.Group;
  private hilt = 0;
  private edge: Edge = edgeOf(0);
  private readonly shield: THREE.Mesh;
  private readonly tag?: THREE.Sprite;
  private readonly tagCanvas = document.createElement('canvas');
  private readonly now = { hand: REST.hand.clone(), dir: REST.dir.clone(), off: REST.off.clone(), lean: 0, twist: 0, both: 0 };
  private readonly trailPoints: Array<{ a: THREE.Vector3; b: THREE.Vector3; age: number }> = [];
  private taggedHp = -1;

  // Smoothed quantities that make movement look like it has weight behind it.
  private readonly gait: Gait;
  private readonly manner: { arms: number; stoop: number };
  private running = 0;
  private airborne = 0;
  private readonly flip = new Flip();
  private hipYaw = 0;
  private crouch = 0;
  private crouchSpeed = 0;
  private wasFalling = 0;
  private lastYaw = 0;
  private readonly drift = V(0, 0, 0);
  private gliding = 0;
  private readonly cloth: THREE.Mesh;
  private nextBlink = 1;
  /** How far their mouth is open. */
  private speech = 0;
  /** The ground where a foot might go, given somewhere to start looking down from. Without it, it's as flat as a floor. */
  ground?: (x: number, z: number, from: number) => number;
  /** Something they're looking at, in the world: whoever is talking to them, or walking past. */
  watching?: THREE.Vector3;
  /** Whether they're saying something. */
  talking = false;
  private said = 0;
  private readonly glance = { yaw: 0, pitch: 0, eyeX: 0, eyeY: 0, dartX: 0, dartY: 0, next: 0 };
  private bank = 0;
  private readonly speeds = { hand: V(0, 0, 0), dir: V(0, 0, 0), off: V(0, 0, 0), lean: [0], twist: [0], both: [0] };
  /** Things that hang, and swing when whoever is wearing them stops. */
  private readonly hem = new Swing(70, 7.5);
  private readonly tail = new Swing(85, 6);
  /** The weight of the body, which would rather go on as it was. */
  private readonly give = new Swing(120, 13);

  constructor(readonly name: string, readonly color: number, id: number, isMe: boolean, readonly look: number, robe = WOOL[id % WOOL.length], private readonly calm = false, size = 1, dress?: Dress, readonly garb = '', readonly quilt = 0) {
    // Nobody walks quite like anybody else, and those who have done it longest take their time over it.
    const old = clamp((LOOKS[look].age - 0.5) * 2, 0, 1), own = Math.sin(id * 12.9 + look * 4.7);
    this.gait = new Gait(1 + own * 0.035 + old * 0.05);
    this.manner = { arms: 1 + Math.sin(id * 7.3 + look) * 0.14 - old * 0.25, stoop: old * 0.07 };
    const glow = PALETTE[color].glow;
    const quenched = dress === 'quenched' || dress === 'warden';
    this.person = makePerson(look, robe, quenched ? 0x6a4a3e : PALETTE[color].tint, quenched, garb, quilt);
    this.person.group.scale.multiplyScalar(size);
    this.sword = makeSword(glow);
    this.person.group.add(this.sword);
    this.root.add(this.person.group);
    if (dress === 'charred') this.char();
    else if (quenched) this.quench(dress === 'warden');
    else if (garb && garb in LANTERNED) this.hang(isMe);
    // The spread robe: on each side, from the fist to the hip and back to the hem.
    this.cloth = new THREE.Mesh(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(CLOTH.length * 6), 3)),
      new THREE.MeshStandardMaterial({ color: robe, roughness: 0.95, side: THREE.DoubleSide, flatShading: true }),
    );
    this.cloth.castShadow = true;
    this.cloth.frustumCulled = false;
    this.root.add(this.cloth);

    this.light = new THREE.PointLight(glow, 4, 6, 1.7);
    this.root.add(this.light);

    this.shield = new THREE.Mesh(
      runeRing(0.74),
      new THREE.MeshBasicMaterial({ color: glow, map: runes(), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.shield.position.y = 0.06;
    this.root.add(this.shield);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3));
    const index: number[] = [];
    for (let i = 0; i < TRAIL - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(index);
    this.trail = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.trail.frustumCulled = false;

    if (!isMe) {
      this.tagCanvas.width = 512;
      this.tagCanvas.height = 128;
      const texture = new THREE.CanvasTexture(this.tagCanvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false, fog: false }));
      this.tag.scale.set(2.4, 0.6, 1);
      this.tag.position.y = 2.2 * (size * 0.8 + 0.2);
      this.root.add(this.tag);
    }
  }

  /** Something hard fixed to one of their bones, given where it is on somebody standing with their arms out. */
  private fix(bone: number, material: THREE.Material, make: (w: Masonry) => void) {
    const w = new Masonry(bone + 3);
    make(w);
    const m = new THREE.Mesh(w.build(), material);
    m.position.copy(joint(bone)).negate();
    m.castShadow = true;
    this.person.bones[bone].add(m);
    return m;
  }

  /** A little of the sea light in a cage, on the belt. Yours is bright enough to see by. */
  private hang(bright: boolean) {
    const [x, y, z] = [-0.215, 0.83, -0.075];
    const brass = 0xc9a352;
    const cage = this.fix(Bone.Hips, metal, (w) => {
      w.add(new THREE.ConeGeometry(0.043, 0.036, 6), brass, at(x, y + 0.062, z));
      w.add(new THREE.CylinderGeometry(0.041, 0.034, 0.014, 6), brass, at(x, y - 0.05, z));
      w.add(new THREE.TorusGeometry(0.014, 0.004, 4, 10), brass, at(x, y + 0.092, z));
      for (let n = 0; n < 6; n++) { const a = (n / 6) * Math.PI * 2; w.add(new THREE.CylinderGeometry(0.0032, 0.0032, 0.1, 4), brass, at(x + Math.cos(a) * 0.036, y, z + Math.sin(a) * 0.036)); }
    });
    const flame = this.fix(Bone.Hips, seaLight, (w) => w.add(new THREE.SphereGeometry(0.03, 10, 8), 0x46dccb, at(x, y, z, 0, 0, [1, 1.35, 1])));
    this.small.push(cage, flame);
    if (!bright) return;
    const l = new THREE.PointLight(0x46dccb, 1.5, 3.6, 1.8);
    l.position.set(x * 1.5, y, z - 0.12).sub(joint(Bone.Hips));
    this.person.bones[Bone.Hips].add(l);
  }

  /** The order that put the lights out. They wear a lantern with its shutters closed, and see out between the slats. */
  private quench(warden: boolean) {
    const [soot, iron, edge] = [0x211f27, 0x3b3743, warden ? 0x9a6f38 : 0x5a4a44];
    const [x0, z0, low, high, wide] = [0, 0.012, 1.525, 1.79, 0.137];
    const side = (n: number) => at(x0, 0, z0, (n / 6) * Math.PI * 2);
    this.fix(Bone.Head, metal, (w) => {
      w.add(new THREE.CylinderGeometry(wide * 0.88, wide * 0.8, high - low, 6).rotateY(Math.PI / 6), soot, at(x0, (low + high) / 2, z0));
      for (let n = 0; n < 6; n++) {
        const post = (n / 6) * Math.PI * 2 + Math.PI / 6;
        w.add(new THREE.CylinderGeometry(0.0125, 0.0125, high - low + 0.02, 5), edge, at(x0 + Math.sin(post) * wide * 1.02, (low + high) / 2, z0 + Math.cos(post) * wide * 1.02));
        for (let k = 0; k < 5; k++) w.add(new THREE.BoxGeometry(wide * 0.97, 0.046, 0.009), k % 2 ? iron : 0x4a4552, side(n).multiply(at(0, low + 0.033 + k * 0.05, wide * 0.89, 0, 0.5)));
      }
      w.add(new THREE.CylinderGeometry(wide * 1.12, wide * 1.12, 0.022, 6).rotateY(Math.PI / 6), edge, at(x0, low - 0.006, z0));
      w.add(new THREE.CylinderGeometry(wide * 0.32, wide * 1.3, 0.095, 6).rotateY(Math.PI / 6), iron, at(x0, high + 0.045, z0));
      w.add(new THREE.CylinderGeometry(wide * 0.26, wide * 0.32, 0.04, 6), edge, at(x0, high + 0.11, z0)).add(new THREE.TorusGeometry(0.036, 0.008, 5, 12), edge, at(x0, high + 0.155, z0));
      // Those who give the orders have spikes round the rim, bent from the Beacon's own cage.
      if (warden) for (let n = 0; n < 6; n++) { const a = (n / 6) * Math.PI * 2; w.add(new THREE.ConeGeometry(0.016, 0.17, 4), edge, at(x0 + Math.sin(a) * wide * 1.12, high + 0.085, z0 + Math.cos(a) * wide * 1.12, a, 0.3)); }
    });
    this.fix(Bone.Head, burning, (w) => {
      for (const n of [2, 3, 4]) for (let k = 0; k < 4; k++) w.add(new THREE.BoxGeometry(wide * 0.8, 0.0095, 0.005), hot(k === 2 ? 1.2 : 0.42), side(n).multiply(at(0, low + 0.058 + k * 0.05, wide * 0.885)), 0, 0.15);
    });
    for (const [bone, s] of [[Bone.UpperR, 1], [Bone.UpperL, -1]] as const) this.fix(bone, metal, (w) => {
      for (let n = 0; n < (warden ? 4 : 3); n++) w.add(new THREE.CylinderGeometry(0.098 - n * 0.006, 0.112 - n * 0.006, 0.075, 7, 1, false, Math.PI * 0.1, Math.PI * 0.8).rotateZ(-s * Math.PI / 2).rotateX(-Math.PI / 2 + (s < 0 ? Math.PI : 0)), n % 2 ? soot : iron, at(s * (0.21 + n * 0.055), 1.478, 0.005, 0, 0, 1, s * -0.05));
    });
    this.fix(Bone.Chest, metal, (w) => {
      // A closed shutter over the heart.
      for (let k = 0; k < 4; k++) w.add(new THREE.BoxGeometry(0.2 - k * 0.014, 0.05, 0.016), k % 2 ? soot : iron, at(0, 1.395 - k * 0.05, -0.152 + k * 0.006, 0, 0.42));
      for (const s of [-1, 1]) w.add(new THREE.BoxGeometry(0.018, 0.22, 0.03), edge, at(s * 0.106, 1.32, -0.142));
    });
  }

  /** Somebody who has listened to the embers for too long: they have started to answer. */
  private char() {
    const rnd = seeded(77);
    const grow = (bone: number, make: (w: Masonry) => void) => this.fix(bone, crust, make);
    grow(Bone.Chest, (w) => {
      for (let i = 0; i < 15; i++) spike(w, rnd, (rnd() - 0.62) * 0.34, 1.24 + rnd() * 0.24, 0.07 + rnd() * 0.05, 0.2 + rnd() * 0.36, 0.6 + rnd() * 0.7, (rnd() - 0.4) * 1.1, 0.13);
      for (let i = 0; i < 5; i++) spike(w, rnd, -0.02 - rnd() * 0.1, 1.28 + rnd() * 0.12, -0.12, 0.08 + rnd() * 0.08, -1.1, 0.4 + rnd(), 0.18);
    });
    grow(Bone.UpperL, (w) => { for (let i = 0; i < 9; i++) spike(w, rnd, -0.2 - rnd() * 0.14, 1.49, 0.01 + (rnd() - 0.5) * 0.08, 0.14 + rnd() * 0.26, (rnd() - 0.3) * 0.8, 0.1 + rnd() * 0.8, 0.15); });
    grow(Bone.ForeL, (w) => { for (let i = 0; i < 8; i++) spike(w, rnd, -0.48 - rnd() * 0.18, 1.48, 0.02 + (rnd() - 0.5) * 0.06, 0.1 + rnd() * 0.14, (rnd() - 0.3), 0.5 + rnd() * 0.5, 0.18); });
    // Half a crown, on the side she turned to the stones.
    grow(Bone.Head, (w) => { for (let i = 0; i < 8; i++) { const a = -0.5 - (i / 7) * 2; spike(w, rnd, Math.sin(a) * 0.07, 1.722 + Math.cos(i) * 0.014, Math.cos(a) * -0.074 + 0.026, 0.1 + Math.sin((i / 7) * Math.PI) * 0.16, Math.cos(a) * -0.3 + 0.1, -Math.sin(a) * 0.5, 0.14); } });
  }

  /** Changes blades. */
  private take(hilt: number) {
    dropSword(this.sword);
    this.hilt = hilt;
    this.edge = edgeOf(hilt);
    this.sword = makeSword(PALETTE[this.color].glow, hilt);
    this.person.group.add(this.sword);
  }

  /** How far they are from whoever is looking. */
  seenFrom(distance: number) {
    this.person.group.visible = distance < 130;
    // Right up against the camera, a name would cover everything.
    // One with a bar of health across the screen doesn't need it written over their head as well.
    if (this.tag) this.tag.visible = distance > 3.2 && !(this.mood.awake && this.state.maxHp >= 170);
    this.far = distance > (this.far ? 17 : 20);
    this.close = distance < (this.close ? 9 : 7.5);
    this.person.seen(this.far, this.close);
    for (const m of this.small) m.visible = !this.far;
  }
  /** What nobody could make out from a distance. */
  private readonly small: THREE.Object3D[] = [];
  private far = false;
  private close = false;

  update(p: PlayerState, dt: number, t: number) {
    this.state = p;
    const alive = p.action !== Action.Dead;
    // The moment of defeat is a burst of embers (see effects.ts), so there's no body to draw.
    this.root.visible = alive;
    if (!alive) {
      this.trailPoints.length = 0;
      this.flip.stop();
      this.drawTrail(dt);
      return;
    }

    this.root.position.set(p.x, p.y, p.z);
    // A whirl is a full turn on the spot, blade out. Only the drawing turns: where they're facing stays put.
    const turn = p.action === Action.Whirl ? smooth(clamp((p.actionT - WHIRL.windup + 1) / (WHIRL.active + 2), 0, 1)) : 0;
    this.root.rotation.y = p.yaw + turn * Math.PI * 2;
    this.root.updateMatrixWorld();
    this.animate(p, dt, t);

    if (p.hilt !== this.hilt) this.take(p.hilt);
    this.sword.visible = this.light.visible = p.blade === 1 && this.armed && !this.seat && !this.down;
    this.shield.visible = p.shield > 0 && !this.down;
    this.shield.scale.setScalar(1 + Math.sin(t * 9) * 0.03);

    this.person.group.updateMatrixWorld(true);
    this.base.set(0, this.edge.from + 0.15, 0).applyMatrix4(this.sword.matrixWorld);
    this.tip.set(0, this.edge.to, 0).applyMatrix4(this.sword.matrixWorld);
    // Out near the tip, so it lights the floor and opponents without dyeing its owner.
    this.light.position.copy(this.base).lerp(this.tip, 0.85);
    this.root.worldToLocal(this.light.position);

    if (strikeOf(p) && p.blade) this.trailPoints.unshift({ a: this.base.clone(), b: this.tip.clone(), age: 0 });
    this.drawTrail(dt);
    if (this.tag && Math.round(p.hp) !== this.taggedHp) this.drawTag(Math.round(p.hp), p.maxHp);
  }

  private animate(p: PlayerState, dt: number, t: number) {
    const { bones, eyes, hands, doing } = this.person;
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    // Movement as the fighter sees it: right, and forward.
    const side = p.vx * cos - p.vz * sin;
    const forward = -(p.vx * sin + p.vz * cos);
    const speed = Math.hypot(side, forward);
    const dash = p.dashT > 0 ? 1 : 0;

    // ---- Smoothed state
    this.running += (clamp(speed / 5.5, 0, 1) - this.running) * ease(12);
    this.airborne += ((p.grounded ? 0 : 1) - this.airborne) * ease(p.grounded ? 22 : 12);
    this.gliding += ((isGliding(p) ? 1 : 0) - this.gliding) * ease(9);
    this.seated += ((this.seat ? 1 : 0) - this.seated) * ease(14);
    if (this.seat) { this.running = this.airborne = this.gliding = 0; }
    const { flip } = this;
    if (this.seat || this.down) flip.stop();
    else flip.update(dt, p, side, forward, p.action !== Action.None || p.guardT > 0 || dash > 0 || isGliding(p));
    this.roll();
    const run = this.running * (1 - this.airborne);
    const swung = Math.atan2(Math.sin(p.yaw - this.lastYaw), Math.cos(p.yaw - this.lastYaw));
    this.lastYaw = p.yaw;
    this.bank += (clamp((swung / Math.max(dt, 0.001)) * speed * 0.012, -0.22, 0.22) - this.bank) * ease(6);
    // Landing bends the knees; a spring straightens them again.
    if (p.grounded && this.wasFalling < -3) this.crouchSpeed += clamp(-this.wasFalling * 0.13, 0, 1.7);
    this.wasFalling = p.grounded ? 0 : p.vy;
    const { push } = this.gait;
    const stance = 0.035 + (p.guardT > 0 ? 0.07 : 0) + clamp(Math.hypot(push.side, push.forward) - 1.5, 0, 5) * 0.016 * (1 - dash) + dash * 0.17 + run * 0.035 + (p.action === Action.Swing3 && p.actionT > 7 ? 0.09 : 0)
      + (p.action === Action.Swing4 || p.action === Action.Whirl ? 0.1 : 0) + (p.action === Action.Heave && p.actionT > HEAVE.windup - 3 ? 0.27 : 0);
    this.crouchSpeed += ((stance - this.crouch) * 190 - this.crouchSpeed * 22) * Math.min(dt, 0.03);
    this.crouch = clamp(this.crouch + this.crouchSpeed * Math.min(dt, 0.03), 0, 0.34);
    this.drift.x += (side - this.drift.x) * ease(7);
    this.drift.z += (-forward - this.drift.z) * ease(7);

    // ---- Upper body pose
    const { target, snap } = this.poseFor(p);
    const n = this.now;
    // Everything starts gently and stops gently. A cut has less time for either.
    const quick = snap ? 62 : 17;
    const v = this.speeds;
    glide(n.hand, v.hand, target.hand, quick, dt);
    glide(n.dir, v.dir, target.dir, quick, dt).normalize();
    glide(n.off, v.off, target.off, snap ? 40 : 14, dt);
    n.lean = settle(n.lean, v.lean, target.lean, snap ? 46 : 13, dt);
    n.twist = settle(n.twist, v.twist, target.twist, snap ? 52 : 15, dt);
    n.both = settle(n.both, v.both, target.both, 26, dt);

    const breathe = Math.sin(t * 1.9 + p.id) * (1 - run);

    // Hips turn towards where the legs are going, and backwards means stepping back, not turning round.
    let heading = speed > 0.6 ? Math.atan2(-side, forward) : 0;
    if (Math.abs(heading) > 1.75) heading -= Math.sign(heading) * Math.PI;
    // On guard, or slowly, they keep facing whoever it is, and step sideways.
    const round = lerp(0.42, 1.15, smooth(clamp((speed - 3.6) / 2.6, 0, 1)));
    this.hipYaw += (clamp(heading, -round, round) * Math.min(1, this.running * 1.6) - this.hipYaw) * ease(10);
    const { gait } = this;
    if (this.seat || this.down) gait.forget();
    else gait.update(dt, this.goingBy(p, side, forward, speed, dash));
    const { lead, run: racing } = gait;
    const idle = (1 - run) * (1 - this.seated) * (1 - this.knelt) * (1 - this.airborne);
    // Nobody stands still: the weight goes from one foot to the other, every few seconds.
    const rest = Math.sin(t * 0.43 + p.id * 1.7) + Math.sin(t * 0.29 + p.id) * 0.5;
    const shift = clamp(rest, -1, 1) * idle * (this.armed ? 0.4 : 1);

    // In the saddle you lean into a gallop, and nothing else you do with your feet matters.
    const lean = this.seat ? clamp(speed / 11, 0, 1.7) : clamp(forward / 7, -1.2, 1.2);
    const tilt = this.seat ? 0 : clamp(side / 7, -1.2, 1.2);
    // Both hands on the hilt keep the shoulders from swinging.
    const free = 1 - n.both * 0.8;
    const body = q1.setFromEuler(euler.set(-lean * (0.12 + dash * 0.24 + this.gliding * 0.5), 0, -tilt * (0.08 + dash * 0.24 + this.gliding * 0.2) + this.bank + shift * 0.012));
    // Getting up to speed throws the weight forwards, and stopping throws it back.
    const shove = 1 - Math.max(this.seated, this.airborne, dash);
    this.give.to(clamp(gait.push.forward * -0.045, -0.26, 0.2) * shove, clamp(gait.push.side * -0.035, -0.2, 0.2) * shove, dt);
    body.multiply(q6.setFromEuler(euler.set(this.give.x, 0, this.give.z)));
    const hips = v1.set(tilt * -0.02 + shift * 0.017 + gait.sway, JOINTS[Bone.Hips][1] - this.crouch + gait.bob + breathe * 0.004 - Math.abs(shift) * 0.004, lean * 0.03 - n.lean * 0.05);
    if (this.seat) hips.lerp(this.seat, this.seated);
    this.knelt += ((this.down ? 1 : 0) - this.knelt) * ease(5);
    if (this.knelt > 0.01) hips.lerp(v10.set(0, 0.31, 0.16), this.knelt);
    // Sitting on their heels, with the robe in a heap round them.
    bones[Bone.Hem].scale.set(1 + this.knelt * 0.22, 1 - this.knelt * 0.66, 1 + this.knelt * 0.3);
    // A cloak spreads out over the hart behind them.
    if (this.seat && isCloaked(this.garb)) bones[Bone.Hem].scale.set(1, 1 - this.seated * 0.62, 1 + this.seated * 0.75);
    const hipsQ = q2.copy(body).multiply(yawQ(this.hipYaw + gait.twist * 0.75 + n.twist * 0.28 * (1 - this.running * 0.6) + lead * lerp(0.09, 0.15, racing))).multiply(rollQ(shift * -0.035 + gait.over));
    const chestQ = q3.copy(body).multiply(yawQ(n.twist + this.hipYaw * 0.28 - lead * lerp(0.05, this.armed ? 0.14 : 0.2, racing) * free)).multiply(pitchQ(-n.lean - this.manner.stoop + breathe * 0.012 + gait.bob * 0.7)).multiply(rollQ(shift * 0.03 - gait.over * 0.45));
    if (!this.seat && !this.down) this.reach(hips, hipsQ);
    const spineQ = q4.copy(hipsQ).slerp(chestQ, 0.5);
    const spine = v2.copy(joint(Bone.Spine)).sub(joint(Bone.Hips)).applyQuaternion(hipsQ).add(hips);
    const chest = v3.copy(joint(Bone.Chest)).sub(joint(Bone.Spine)).applyQuaternion(spineQ).add(spine);
    const head = v4.copy(joint(Bone.Head)).sub(joint(Bone.Chest)).applyQuaternion(chestQ).add(chest);
    // Eyes stay on the opponent while the shoulders turn.
    const gaze = q5.copy(chestQ).slerp(pitchQ(clamp(p.pitch, -0.6, 0.6) * 0.7), p.action === Action.Stun ? 0.2 : 0.78 * (1 - this.flip.tuck));
    this.look_(p, dt, t, head, idle);
    gaze.multiply(yawQ(this.glance.yaw)).multiply(pitchQ(this.glance.pitch));

    place(bones[Bone.Hips], hips, hipsQ);
    place(bones[Bone.Spine], spine, spineQ);
    place(bones[Bone.Chest], chest, chestQ);
    place(bones[Bone.Head], head, gaze);
    place(bones[Bone.Jaw], v5.copy(joint(Bone.Jaw)).sub(joint(Bone.Head)).applyQuaternion(gaze).add(head), q6.copy(gaze).multiply(pitchQ(-this.speech)));
    place(bones[Bone.Tail], v5.copy(joint(Bone.Tail)).sub(joint(Bone.Head)).applyQuaternion(gaze).add(head), q6.copy(gaze).slerp(chestQ, 0.6).multiply(q7.setFromEuler(euler.set(Math.max(-0.06, this.tail.x), 0, this.tail.z))));
    // The hem of the robe lags behind, and lifts in a fall.
    this.hem.to(clamp(this.drift.z * 0.055, -0.5, 0.5), clamp(this.drift.x * -0.05, -0.4, 0.4) - clamp(swung / Math.max(dt, 0.001), -6, 6) * 0.012, dt);
    // Hair flies out behind, and the other way from where the head is going.
    this.tail.to(clamp(this.drift.z * -0.05 + (p.grounded ? 0 : p.vy * -0.03) - gait.bob * 3, -0.1, 0.9), clamp(this.drift.x * -0.04, -0.4, 0.4) + clamp(swung / Math.max(dt, 0.001), -8, 8) * 0.05, dt);
    q6.setFromEuler(euler.set(this.hem.x, 0, this.hem.z));
    place(bones[Bone.Hem], v5.copy(joint(Bone.Hem)).sub(joint(Bone.Hips)).applyQuaternion(hipsQ).add(hips), q6.multiply(yawQ(this.hipYaw * 0.92 + gait.twist * 0.7)));

    // ---- Arms
    const toChest = (v: THREE.Vector3) => v.sub(joint(Bone.Chest)).applyQuaternion(chestQ).add(chest);
    // Each arm goes with the other leg: from the shoulder in a walk, and with the elbow bent and high in a run.
    const loose = (1 - n.both) * this.manner.arms, still = p.action === Action.None ? 1 : 0, talk = this.said * (this.armed ? 0.4 : 1);
    const swingBy = (k: number, much: number, fast: number) => v7.set(0, 0, 0)
      .add(c1.set(0, 0.05 * k * k + 0.02 * k, -0.2 * k).multiplyScalar(1 - fast))
      .add(c2.set(-0.055 * k, 0.09 * k + 0.03 * k * k, -0.25 * k).multiplyScalar(fast)).multiplyScalar(much * (1 - this.airborne));
    const goes = lead * gait.going;
    const grip = toChest(v6.copy(n.hand).add(c3.set(0, breathe * 0.006, 0))
      .add(swingBy(-goes, loose * still * (this.armed ? 0.42 : 1), racing))
      .add(c4.set(0.04 + Math.sin(t * 1.3) * 0.03, 0.05 + Math.sin(t * 2.2 + 2) * 0.05, -0.04 + Math.sin(t * 1.9 + 1) * 0.03).multiplyScalar(this.said * (this.armed ? 0 : 1))));
    const dir = v8.copy(n.dir).add(c1.set(0, -goes * 0.16 * racing * loose * still, 0)).normalize().applyQuaternion(chestQ);
    const right = this.arm(1, grip, dir, chest, chestQ, null, racing * gait.going * (this.armed ? 0.4 : 1));
    this.sword.position.copy(right.fist);
    this.sword.quaternion.setFromUnitVectors(UP, dir);

    // People talk with their hands.
    const offRest = toChest(v9.copy(n.off).add(c1.set((Math.sin(t * 1.7) * 0.05 - 0.05) * talk, (0.07 + Math.sin(t * 2.6 + 1) * 0.05) * talk, -(0.05 + Math.sin(t * 2.1) * 0.04) * talk))
      .add(swingBy(goes, loose * still, racing).multiply(c4.set(-1, 1, 1))));
    const onHilt = v10.copy(dir).multiplyScalar(-this.edge.off).add(right.fist);
    const gesture = p.action === Action.Push || p.action === Action.Pull || p.action === Action.Heave;
    this.arm(-1, offRest.lerp(onHilt, n.both), n.both > 0.5 ? dir : null, chest, chestQ, gesture ? 'palm' : null, racing * gait.going * (1 - n.both));
    const calling = p.action === Action.Throw || p.action === Action.Stun;
    show(hands.right, p.blade === 1 && this.armed ? 'fist' : calling ? 'open' : 'loose');
    show(hands.left, gesture || p.action === Action.Stun ? 'open' : n.both > 0.5 ? 'fist' : 'loose');

    // ---- Legs
    for (const s of [1, -1] as const) this.leg(s, hips, hipsQ);
    this.spread(t);

    // ---- Face
    this.nextBlink -= dt;
    if (this.nextBlink < -0.13) this.nextBlink = 1.5 + Math.random() * 4;
    const stunned = p.action === Action.Stun;
    // The upper lid follows the eye down, and a little of the way up.
    const lid = stunned ? 0.35 : this.nextBlink < 0 ? 1 : 0.04 - clamp(this.glance.eyeY, -0.4, 0.12) * 1.1 + (this.armed ? 0.06 : 0);
    doing.x += (lid - doing.x) * ease(45);
    // Lips go wide for some sounds and round for others, and what's meant shows in the brows.
    const vowel = Math.sin(t * 7.9 + Math.sin(t * 3.1) * 1.7), meant = Math.max(0, Math.sin(t * 0.9 + p.id) - 0.35) * 1.3;
    const fierce = this.armed && p.action !== Action.None ? 1 : 0;
    doing.y += ((stunned ? 0.3 : fierce * 0.25 + this.said * (0.1 + Math.max(0, vowel) * 0.3)) - doing.y) * ease(14);
    doing.z += (this.said * Math.max(0, -vowel) * 0.55 - doing.z) * ease(14);
    doing.w += ((this.said * meant * 0.8 - (this.armed ? 0.25 : 0) - fierce * 0.45) - doing.w) * ease(6);
    for (const e of eyes) e.rotation.set(clamp(clamp(p.pitch, -0.3, 0.3) * 0.4 + this.glance.eyeY, -0.4, 0.4), clamp(-n.twist * 0.2 + this.glance.eyeX, -0.5, 0.5), 0);
  }

  /** Turns all of them round the middle, and the cloth between their arms with them. */
  private roll() {
    const { group } = this.person, { turn, axis } = this.flip;
    group.quaternion.setFromAxisAngle(a1.set(axis.x, 0, axis.z), turn * Math.PI * 2);
    group.position.set(0, -MIDDLE * group.scale.y, 0).applyQuaternion(group.quaternion);
    group.position.y += MIDDLE * group.scale.y;
    this.cloth.quaternion.copy(group.quaternion);
    this.cloth.position.copy(group.position);
  }

  /** What the feet need to know. */
  private goingBy(p: PlayerState, side: number, forward: number, speed: number, dash: number): Going {
    const wide = 0.115 + this.crouch * 0.28, { action } = p;
    // With a blade out they stand like a fencer, right foot forward, and wider with a cut behind it. Otherwise, any old way.
    const far = (action >= Action.Swing1 && action <= Action.Swing3) || action === Action.Swing4 || action === Action.Push ? 0.16 : p.guardT > 0 ? 0.05 : 0;
    const stand: Going['stand'] = this.armed ? [[wide, -0.15 - far, -0.05], [-wide, 0.2 + far, 0.32]]
      : p.id % 2 ? [[0.105, -0.03, -0.16], [-0.1, 0.05, 0.2]] : [[0.1, 0.05, -0.24], [-0.105, -0.035, 0.12]];
    let loose: readonly [Placed, Placed] | undefined;
    if (!p.grounded) {
      // One knee up and the other leg trailing, and then both reaching for the ground.
      const fall = clamp((-p.vy - 1) / 8, 0, 1), g = this.gliding;
      const { tuck } = this.flip;
      const air = (s: number, y: number, z: number, pitch: number): Placed => [lerp(s * 0.1, s * 0.11, g), lerp(lerp(y, 0.42, g), 0.6, tuck), lerp(lerp(z, 0.62 + s * 0.05, g), -0.2 - s * 0.03, tuck), lerp(lerp(pitch, -0.9, g), -0.5, tuck)];
      loose = [air(1, lerp(0.44, 0.2, fall), lerp(-0.16, -0.2, fall), lerp(-0.35, -0.15, fall)), air(-1, lerp(0.24, 0.17, fall), lerp(0.32, 0.12, fall), lerp(-1.05, -0.6, fall))];
    } else if (dash || speed > TOO_FAST) {
      // Too fast for steps: a long, low stride, or dug in and sliding.
      const [x, z] = [side / speed, -forward / speed], ahead = forward / speed;
      loose = dash ? [[0.09 + x * 0.4, 0.15, z * 0.4, 0.12 * ahead], [-0.09 - x * 0.46, 0.2, z * -0.46, -1.1 * Math.max(0.2, ahead)]]
        : [[0.13 + x * 0.3, ANKLE, z * 0.34, 0], [-0.13 - x * 0.14, ANKLE, z * -0.2, -0.5 * Math.max(0, ahead)]];
    } else if (action === Action.Whirl) loose = [[wide, ANKLE, -0.1, -0.12], [-wide, 0.13, 0.2, -0.6]];
    const from = p.y + 0.5;
    return {
      x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: p.vx, vz: p.vz, hips: this.hipYaw, size: this.person.group.scale.x, tall: this.person.group.scale.y, stand, loose,
      ground: this.ground && !this.far ? (x, z) => this.ground!(x, z, from) : undefined,
    };
  }

  /** Lets the hips down as far as it takes for the feet that are on the ground to stay there. */
  private reach(hips: THREE.Vector3, hipsQ: THREE.Quaternion) {
    const long = (LENGTHS.thigh + LENGTHS.shin) * 0.992;
    let drop = 0;
    for (const f of this.gait.feet) {
      if (f.hold < 0.01) continue;
      const top = a1.copy(joint(f.s > 0 ? Bone.ThighR : Bone.ThighL)).sub(joint(Bone.Hips)).applyQuaternion(hipsQ).add(hips);
      const out = Math.min(long * 0.86, Math.hypot(f.at[0] - top.x, f.at[2] - top.z));
      const over = (top.y - f.at[1] - Math.sqrt(long * long - out * out)) * f.hold;
      // A little before the knee is straight, so that it never snaps.
      const soft = 0.03, bend = over < -soft ? 0 : over > soft ? over : (over + soft) ** 2 / (4 * soft);
      drop = Math.max(drop, bend);
    }
    hips.y -= Math.min(drop, 0.34);
  }

  /** Where the head and the eyes turn to, and what the mouth is doing. */
  private look_(p: PlayerState, dt: number, t: number, head: THREE.Vector3, idle: number) {
    const g = this.glance;
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    let [yaw, pitch] = [0, 0];
    let eyes = 0;
    if (this.watching && p.action === Action.None) {
      const to = v10.copy(this.watching);
      this.root.worldToLocal(to).divideScalar(this.person.group.scale.y).sub(head);
      const [a, b] = [Math.atan2(-to.x, -to.z), Math.atan2(to.y, Math.hypot(to.x, to.z))];
      // Nobody looks at something behind them for long.
      if (Math.abs(a) < 1.7) { yaw = clamp(a, -1.05, 1.05); pitch = clamp(b, -0.5, 0.45); eyes = 1; }
    }
    // Without anything to look at, they look about.
    if (!eyes && !this.armed) { yaw = (Math.sin(t * 0.31 + p.id * 2.3) + Math.sin(t * 0.53 + p.id)) * 0.2 * idle; pitch = Math.sin(t * 0.41 + p.id * 1.3) * 0.05 * idle; }
    // The eyes get there first, and the head does the rest of it.
    g.yaw += (yaw * 0.78 - g.yaw) * ease(4.5);
    g.pitch += (pitch * 0.7 + Math.sin(t * 2.7) * 0.022 * this.said + Math.max(0, Math.sin(t * 1.1)) * 0.03 * this.said - g.pitch) * ease(5);
    if ((g.next -= dt) < 0) {
      // Eyes jump. They never slide, except after something that moves.
      g.next = 0.35 + Math.random() * (eyes ? 1.6 : 2.6);
      const much = eyes ? 0.05 : 0.16;
      g.dartX = (Math.random() - 0.5) * 2 * much;
      g.dartY = (Math.random() - 0.5) * much;
    }
    g.eyeX += (clamp(yaw - g.yaw, -0.42, 0.42) + g.dartX - g.eyeX) * ease(38);
    g.eyeY += (clamp(pitch - g.pitch, -0.3, 0.3) + g.dartY - g.eyeY) * ease(38);
    this.said += ((this.talking ? 1 : 0) - this.said) * ease(5);
    // Syllables: quick, uneven, and with gaps between the words.
    const word = Math.max(0, Math.sin(t * 5.3 + Math.sin(t * 1.9) * 2) + 0.55);
    const open = (0.35 + 0.65 * Math.abs(Math.sin(t * 15.7 + Math.sin(t * 6.1) * 1.4))) * Math.min(1, word) * 0.125 * this.said;
    this.speech += (open + (p.action === Action.Stun ? 0.12 : 0) + this.running * 0.02 - this.speech) * ease(26);
  }

  /** Stretches the cloth between hands, sides and hem, as far as the arms have opened. */
  private spread(t: number) {
    this.cloth.visible = this.gliding > 0.04;
    if (!this.cloth.visible) return;
    const { bones } = this.person;
    const pos = this.cloth.geometry.attributes.position as THREE.BufferAttribute;
    let n = 0;
    for (const s of [1, -1] as const) {
      const fist = bones[s > 0 ? Bone.HandR : Bone.HandL].position;
      const elbow = bones[(s > 0 ? Bone.UpperR : Bone.UpperL) + 1].position;
      const shoulder = bones[s > 0 ? Bone.UpperR : Bone.UpperL].position;
      const hip = bones[Bone.Hips].position;
      const foot = bones[s > 0 ? Bone.FootR : Bone.FootL].position;
      const flap = Math.sin(t * 13 + s) * 0.035;
      const at: Record<string, THREE.Vector3> = {
        fist, elbow, shoulder,
        side: c1.set(hip.x + s * 0.12, hip.y + 0.1, hip.z + 0.05),
        tail: c2.copy(foot).lerp(hip, 0.25).add(c4.set(s * 0.14, 0.05 + flap, 0.05)),
      };
      // The free edge bellies up between the hand and the hem.
      at.edge = c3.copy(fist).lerp(at.tail, 0.52).lerp(at.side, 0.24).add(c4.set(0, 0.1 + flap, 0));
      for (const name of CLOTH) {
        const v = at[name];
        const k = this.gliding;
        pos.setXYZ(n++, lerp(at.side.x, v.x, k), lerp(at.side.y, v.y, k), lerp(at.side.z, v.z, k));
      }
    }
    pos.needsUpdate = true;
  }

  /** Reaches for a point and bends the elbow to suit. Returns where the fist actually ended up. */
  private arm(s: 1 | -1, fist: THREE.Vector3, along: THREE.Vector3 | null, chest: THREE.Vector3, chestQ: THREE.Quaternion, gesture: 'palm' | null, tucked = 0) {
    const { bones } = this.person;
    const at = s > 0 ? Bone.UpperR : Bone.UpperL;
    const shoulder = a1.copy(joint(at)).sub(joint(Bone.Chest)).applyQuaternion(chestQ).add(chest);
    // Shoulders move with a reach: a little towards the target, more the farther it is.
    const reach = a2.copy(fist).sub(shoulder);
    const far = clamp((reach.length() - 0.36) / 0.3, 0, 1);
    shoulder.addScaledVector(reach.normalize(), far * 0.055);

    // Running, the elbows go back and not down.
    const pole = a3.set(s * lerp(0.38, 0.3, tucked), lerp(-1, -0.55, tucked), lerp(0.6, 1, tucked)).applyQuaternion(chestQ);
    const offset = a4.copy(GRIP);
    offset.x *= s;
    const wrist = a5.copy(fist).addScaledVector(reach, -0.08);
    let limbs = bendLimb(shoulder, wrist, LENGTHS.upperArm, LENGTHS.foreArm, pole);
    for (let i = 0; i < 2; i++) {
      const fore = a6.copy(limbs.end).sub(limbs.mid).normalize();
      if (along) {
        // Thumb side along the hilt; knuckles as near the forearm's direction as the wrist allows.
        frame(handQ, s, fore, along);
      } else if (gesture) {
        // Palm towards the target, fingers up.
        frame(handQ, s, a7.set(0, 1, -0.25).applyQuaternion(chestQ).addScaledVector(fore, 0.25).normalize(), a8.set(s, 0, 0).applyQuaternion(chestQ).negate());
      } else {
        frame(handQ, s, fore, a8.set(-s * 0.35, 0.5, -0.8).applyQuaternion(chestQ));
      }
      wrist.copy(offset).applyQuaternion(handQ).negate().add(fist);
      limbs = bendLimb(shoulder, wrist, LENGTHS.upperArm, LENGTHS.foreArm, pole);
    }
    place(bones[at], shoulder, limbs.upper(s, 0, 0, 0, 0, 1));
    place(bones[at + 1], limbs.mid, limbs.lower(s, 0, 0, 0, 0, 1));
    place(bones[at + 2], limbs.end, handQ);
    return { fist: a9.copy(offset).applyQuaternion(handQ).add(limbs.end) };
  }

  private leg(s: 1 | -1, hips: THREE.Vector3, hipsQ: THREE.Quaternion) {
    const { bones, legs } = this.person;
    const at = s > 0 ? Bone.ThighR : Bone.ThighL;
    const top = a1.copy(joint(at)).sub(joint(Bone.Hips)).applyQuaternion(hipsQ).add(hips);
    const f = this.gait.feet[s > 0 ? 0 : 1];
    const ankle = a3.set(f.at[0], f.at[1], f.at[2]);
    let toes = f.pitch + f.tilt, flat = f.bent;
    let heading = f.yaw;
    if (this.knelt > 0.01) {
      ankle.lerp(a4.set(s * 0.09, 0.09, 0.3), this.knelt);
      toes = lerp(toes, -1.25, this.knelt);
      heading = lerp(heading, 0, this.knelt);
      flat *= 1 - this.knelt;
    }
    // The knee goes where the foot does, and the hips, and never quite inwards.
    const knee = lerp(heading, this.hipYaw + this.gait.twist * 0.75, 0.4);
    const pole = a5.set(-Math.sin(knee) + s * 0.1 * Math.cos(knee), 0.1, -Math.cos(knee) - s * 0.1 * Math.sin(knee));
    if (this.seat) {
      // Astride, with the ball of each foot in a stirrup.
      ankle.lerp(a4.set(s * 0.33, hips.y - 0.6, hips.z - 0.03), this.seated);
      toes = lerp(toes, 0.12, this.seated);
      heading = lerp(heading, s * -0.05, this.seated);
      flat *= 1 - this.seated;
      pole.set(s * 0.55, 0.25, -1);
    }
    let limbs = bendLimb(top, ankle, LENGTHS.thigh, LENGTHS.shin, pole);
    // Nobody runs with their knees up to their belt.
    const high = f.down || this.seat ? 0 : limbs.mid.y - top.y + 0.18 - this.flip.tuck * 0.5;
    if (high > 0) {
      ankle.y -= high * 1.1;
      limbs = bendLimb(top, ankle, LENGTHS.thigh, LENGTHS.shin, pole);
    }
    place(bones[at], top, limbs.upper(0, -1, 0, 0, 0, -1));
    place(bones[at + 1], limbs.mid, limbs.lower(0, -1, 0, 0, 0, -1));
    const i = s > 0 ? 0 : 3;
    legs[i].copy(top);
    legs[i + 1].copy(limbs.mid);
    legs[i + 2].copy(limbs.end);
    place(bones[at + 2], limbs.end, footQ.copy(yawQ(heading)).multiply(pitchQ(toes)));
    // The toes stay down while the heel comes up.
    const ball = s > 0 ? Bone.ToesR : Bone.ToesL;
    a6.copy(joint(ball)).sub(joint(at + 2)).applyQuaternion(footQ).add(limbs.end);
    place(bones[ball], a6, footQ.multiply(pitchQ(Math.max(0, -f.pitch) * flat)));
  }

  private poseFor(p: PlayerState): { target: Pose; snap: boolean } {
    if (this.down) return { target: KNELT, snap: false };
    if (this.mood.singing) return { target: SINGING, snap: false };
    if (this.mood.ready && p.action === Action.None) return { target: (this.mood.ready === 'whirl' ? WHIRL_POSES : FLASH_POSES)[0], snap: false };
    const swing = swingOf(p);
    const t = p.actionT;
    if (swing) {
      const [a, b, c] = SWING_POSES[p.action - 1] ?? FOURTH_POSES;
      const hit = swing.windup + swing.active / 2;
      if (t < swing.windup) return { target: a, snap: false };
      if (t < hit) return { target: arc(a, b, smooth((t - swing.windup) / (hit - swing.windup))), snap: true };
      return { target: arc(b, c, smooth(Math.min(1, (t - hit) / 3))), snap: true };
    }
    if (p.action === Action.Whirl) return { target: WHIRL_POSES[t < WHIRL.windup - 1 || t > WHIRL.windup + WHIRL.active + 3 ? 0 : 1], snap: t >= WHIRL.windup - 1 };
    if (p.action === Action.Flash) return { target: FLASH_POSES[t < FLASH.windup + 1 ? 0 : 1], snap: true };
    if (p.action === Action.Push) return { target: PUSH_POSES[p.actionT < 3 ? 0 : 1], snap: p.actionT >= 3 };
    if (p.action === Action.Pull) return { target: PULL_POSES[p.actionT < 4 ? 0 : 1], snap: false };
    if (p.action === Action.Heave) return { target: HEAVE_POSES[t < HEAVE.windup - 2 ? 0 : 1], snap: t >= HEAVE.windup - 2 && t < HEAVE.windup + 4 };
    if (p.action === Action.Throw) return { target: p.actionT < THROW.fire ? SWING_POSES[0][0] : EMPTY, snap: p.actionT >= THROW.fire };
    if (this.seat) return { target: RIDING, snap: false };
    if (p.action === Action.Stun) return { target: STUN, snap: false };
    if (p.guardT > 0) return { target: GUARD, snap: true };
    if (isGliding(p)) return { target: GLIDE_POSE, snap: false };
    if (this.flip.tuck > 0.2) return { target: CURLED, snap: false };
    if (!this.armed) return { target: this.talking ? TELLING : mix(this.running < 0.2 ? CALMS[p.id % 3] : CALM, EMPTY_RUN, this.gait.run * this.gait.going), snap: false };
    if (!p.blade) return { target: EMPTY, snap: false };
    return { target: mix(REST, RUN, clamp(this.running * 1.3 - 0.2, 0, 1)), snap: false };
  }

  private drawTrail(dt: number) {
    // The big moves leave a longer streak.
    const life = this.state.action === Action.Whirl || this.state.action === Action.Flash || this.state.action === Action.Swing4 ? 0.22 : 0.13;
    for (const q of this.trailPoints) q.age += dt;
    while (this.trailPoints.length && (this.trailPoints.length > TRAIL || this.trailPoints[this.trailPoints.length - 1].age > life)) this.trailPoints.pop();
    this.trail.visible = this.trailPoints.length > 1;
    if (!this.trail.visible) return;
    const pos = this.trail.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.trail.geometry.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color(PALETTE[this.color].glow);
    for (let i = 0; i < TRAIL; i++) {
      const q = this.trailPoints[Math.min(i, this.trailPoints.length - 1)];
      const fade = i < this.trailPoints.length ? Math.max(0, 1 - q.age / life) ** 1.5 : 0;
      pos.setXYZ(i * 2, q.a.x, q.a.y, q.a.z);
      pos.setXYZ(i * 2 + 1, q.b.x, q.b.y, q.b.z);
      col.setXYZ(i * 2, c.r * fade * 0.2, c.g * fade * 0.2, c.b * fade * 0.2);
      col.setXYZ(i * 2 + 1, c.r * fade, c.g * fade, c.b * fade);
    }
    pos.needsUpdate = col.needsUpdate = true;
  }

  private drawTag(hp: number, max: number) {
    this.taggedHp = hp;
    nameplate(this.tagCanvas, this.name, this.calm ? undefined : hp / max, PALETTE[this.color].tint);
    (this.tag!.material as THREE.SpriteMaterial).map!.needsUpdate = true;
  }

  dispose() {
    this.root.removeFromParent();
    this.trail.removeFromParent();
    this.trail.geometry.dispose();
    this.light.dispose();
    this.cloth.geometry.dispose();
    (this.cloth.material as THREE.Material).dispose();
    this.person.dispose();
    dropSword(this.sword);
    this.tag?.material.map?.dispose();
    this.tag?.material.dispose();
  }
}

// Scratch values, reused every frame so eight fighters don't keep the garbage collector busy.
const [v1, v2, v3, v4, v5, v6, v7, v8, v9, v10] = Array.from({ length: 10 }, () => V(0, 0, 0));
/** The cloth on one side, as triangles between named points. */
const CLOTH = ['shoulder', 'elbow', 'side', 'elbow', 'fist', 'edge', 'elbow', 'edge', 'side', 'side', 'edge', 'tail'];
const [c1, c2, c3, c4] = Array.from({ length: 4 }, () => V(0, 0, 0));
const [a1, a2, a3, a4, a5, a6, a7, a8, a9] = Array.from({ length: 9 }, () => V(0, 0, 0));
const [q1, q2, q3, q4, q5, q6, q7, handQ, footQ, yawed, pitched, rolled] = Array.from({ length: 12 }, () => new THREE.Quaternion());
const euler = new THREE.Euler();
const yawQ = (a: number) => yawed.set(0, Math.sin(a / 2), 0, Math.cos(a / 2));
const pitchQ = (a: number) => pitched.set(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
const rollQ = (a: number) => rolled.set(0, 0, Math.sin(a / 2), Math.cos(a / 2));

/** Moves something towards where it should be: starting gently, stopping gently, and never past it. */
function settle(x: number, speed: number[], to: number, quick: number, dt: number) {
  const w = quick * dt;
  const keep = 1 / (1 + w + 0.48 * w * w + 0.235 * w * w * w);
  const off = x - to;
  const go = (speed[0] + quick * off) * dt;
  speed[0] = (speed[0] - quick * go) * keep;
  return to + (off + go) * keep;
}
const one = [0];
function glide(v: THREE.Vector3, speed: THREE.Vector3, to: THREE.Vector3, quick: number, dt: number) {
  for (const k of ['x', 'y', 'z'] as const) {
    one[0] = speed[k];
    v[k] = settle(v[k], one, to[k], quick, dt);
    speed[k] = one[0];
  }
  return v;
}
/** Something that hangs: it goes past where it should be, and comes back. */
class Swing {
  x = 0;
  z = 0;
  private vx = 0;
  private vz = 0;
  constructor(private readonly stiff: number, private readonly drag: number) {}
  to(x: number, z: number, dt: number) {
    const steps = Math.max(1, Math.ceil(dt * 90));
    const h = Math.min(dt, 0.12) / steps;
    for (let i = 0; i < steps; i++) {
      this.vx += ((x - this.x) * this.stiff - this.vx * this.drag) * h;
      this.vz += ((z - this.z) * this.stiff - this.vz * this.drag) * h;
      this.x += this.vx * h;
      this.z += this.vz * h;
    }
  }
}
function show(hand: Record<string, THREE.Object3D>, grip: string) {
  for (const k in hand) hand[k].visible = k === grip;
}
function place(bone: THREE.Bone, at: THREE.Vector3, turn: THREE.Quaternion) {
  bone.position.copy(at);
  bone.quaternion.copy(turn);
}

const mixed = pose([0, 0, 0], [0, 1, 0], [0, 0, 0]);
function mix(a: Pose, b: Pose, t: number): Pose {
  mixed.hand.lerpVectors(a.hand, b.hand, t);
  mixed.dir.lerpVectors(a.dir, b.dir, t).normalize();
  mixed.off.lerpVectors(a.off, b.off, t);
  mixed.lean = lerp(a.lean, b.lean, t);
  mixed.twist = lerp(a.twist, b.twist, t);
  mixed.both = lerp(a.both, b.both, t);
  return mixed;
}
/** The same for a cut: the hand goes round the shoulders instead of straight through them. */
function arc(a: Pose, b: Pose, t: number): Pose {
  const m = mix(a, b, t);
  const [ra, rb] = [Math.hypot(a.hand.x, a.hand.z - 0.02), Math.hypot(b.hand.x, b.hand.z - 0.02)];
  const r = Math.hypot(m.hand.x, m.hand.z - 0.02) || 1;
  const k = lerp(1, lerp(ra, rb, t) / r, 0.75);
  m.hand.x *= k;
  m.hand.z = 0.02 + (m.hand.z - 0.02) * k;
  return m;
}
