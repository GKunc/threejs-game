import * as THREE from 'three';
import { FLASH, THROW, WHIRL } from '../shared/config';
import { Action, type PlayerState, isGliding, strikeOf, swingOf } from '../shared/player';
import type { Dress } from '../shared/protocol';
import { Masonry, at } from './masonry';
import { CALM as CALM_MOOD, type Mood, burning, crust, hot, metal, spike } from './vale/ember';
import { seeded } from '../solo/isles';
import { Bone, GRIP, JOINTS, LENGTHS, LID_OPEN, LID_SHUT, LOOKS, type Person, makePerson } from './human';
import { PALETTE } from './palette';
import { bendLimb, frame } from './rig';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const BLADE = 1.25;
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
const RIDING = pose([0.13, 1.12, -0.34], [-0.9, 0.3, -0.3], [-0.13, 1.12, -0.34], 0.06, 0);
const CALM = pose([0.1, 1.0, -0.27], [-0.9, 0.3, -0.3], [-0.12, 0.99, -0.29], 0, 0);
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
const PULL_POSES = [
  pose([0.38, 1.04, 0.06], [0.3, 0.8, 0.35], [-0.08, 1.46, -0.66], 0.15, -0.45),
  pose([0.36, 1.06, 0.02], [0.2, 0.8, 0.4], [-0.32, 1.14, -0.02], -0.18, 0.5),
];

const geo = {
  hilt: new THREE.CylinderGeometry(0.0165, 0.019, 0.27, 10).translate(0, -0.01, 0),
  guard: new THREE.CylinderGeometry(0.026, 0.021, 0.035, 10).translate(0, 0.118, 0),
  pommel: new THREE.SphereGeometry(0.024, 10, 8).translate(0, -0.15, 0),
  core: new THREE.CapsuleGeometry(0.017, BLADE, 4, 8).translate(0, BLADE / 2 + 0.15, 0),
  halo: new THREE.CapsuleGeometry(0.042, BLADE + 0.02, 4, 10).translate(0, BLADE / 2 + 0.15, 0),
  aura: new THREE.CapsuleGeometry(0.1, BLADE + 0.02, 4, 12).translate(0, BLADE / 2 + 0.15, 0),
};
const mats = {
  metal: new THREE.MeshStandardMaterial({ color: 0xcdb170, metalness: 0.7, roughness: 0.35 }),
  grip: new THREE.MeshStandardMaterial({ color: 0x2b2024, roughness: 0.8 }),
};
// Undyed wool and earth pigments, so the blades own all the bright colour.
const WOOL = [0xc9b79a, 0x8a6f5a, 0xa8a5a0, 0x6d5a63, 0xb58b6b, 0x7c8274];

/** Bots are called Brother or Sister, so give them a face to match. Everybody in a room looks different. */
export function pickLook(name: string, id: number, taken: Set<number>) {
  const fits = LOOKS.slice(0, 8).map((_, i) => i).filter((i) =>
    name.startsWith('Sister ') ? LOOKS[i].woman : name.startsWith('Brother ') ? !LOOKS[i].woman : true);
  const from = (id * 3) % fits.length;
  const order = [...fits.slice(from), ...fits.slice(0, from)];
  return order.find((i) => !taken.has(i)) ?? order[0];
}

export function makeSword(color: number) {
  const sword = new THREE.Group();
  // Three nested layers: a pale core, a solid coloured sheath, and a faint aura for the bloom to catch.
  const tint = new THREE.Color(color);
  const core = new THREE.MeshBasicMaterial({ color: tint.clone().lerp(new THREE.Color(1, 1, 1), 0.72) });
  const halo = new THREE.MeshBasicMaterial({ color: tint.clone().multiplyScalar(1.5), transparent: true, opacity: 0.8, depthWrite: false });
  const aura = new THREE.MeshBasicMaterial({
    color: tint, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  sword.add(
    new THREE.Mesh(geo.hilt, mats.grip), new THREE.Mesh(geo.guard, mats.metal), new THREE.Mesh(geo.pommel, mats.metal),
    new THREE.Mesh(geo.core, core), new THREE.Mesh(geo.halo, halo), new THREE.Mesh(geo.aura, aura),
  );
  return sword;
}

const UP = V(0, 1, 0);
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
  private readonly sword: THREE.Group;
  private readonly shield: THREE.Mesh;
  private readonly tag?: THREE.Sprite;
  private readonly tagCanvas = document.createElement('canvas');
  private readonly now = { hand: REST.hand.clone(), dir: REST.dir.clone(), off: REST.off.clone(), lean: 0, twist: 0, both: 0 };
  private readonly trailPoints: Array<{ a: THREE.Vector3; b: THREE.Vector3; age: number }> = [];
  private taggedHp = -1;

  // Smoothed quantities that make movement look like it has weight behind it.
  private stride = 0;
  private running = 0;
  private airborne = 0;
  private hipYaw = 0;
  private crouch = 0;
  private crouchSpeed = 0;
  private wasFalling = 0;
  private lastYaw = 0;
  private shuffle = 0;
  private readonly drift = V(0, 0, 0);
  private gliding = 0;
  private readonly cloth: THREE.Mesh;
  private nextBlink = 1;

  constructor(readonly name: string, readonly color: number, id: number, isMe: boolean, readonly look: number, robe = WOOL[id % WOOL.length], private readonly calm = false, size = 1, dress?: Dress) {
    const glow = PALETTE[color].glow;
    const quenched = dress === 'quenched' || dress === 'warden';
    this.person = makePerson(look, robe, quenched ? 0x6a4a3e : PALETTE[color].tint, quenched);
    this.person.group.scale.multiplyScalar(size);
    this.sword = makeSword(glow);
    this.person.group.add(this.sword);
    this.root.add(this.person.group);
    if (dress === 'charred') this.char();
    else if (quenched) this.quench(dress === 'warden');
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
      new THREE.RingGeometry(0.62, 0.72, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }),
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
    grow(Bone.Head, (w) => { for (let i = 0; i < 8; i++) { const a = -0.5 - (i / 7) * 2; spike(w, rnd, Math.sin(a) * 0.088, 1.725 + Math.cos(i) * 0.014, Math.cos(a) * -0.088 + 0.03, 0.1 + Math.sin((i / 7) * Math.PI) * 0.16, Math.cos(a) * -0.3 + 0.1, -Math.sin(a) * 0.5, 0.14); } });
  }

  /** How far they are from whoever is looking. */
  seenFrom(distance: number) {
    this.person.group.visible = distance < 130;
    // Right up against the camera, a name would cover everything.
    // One with a bar of health across the screen doesn't need it written over their head as well.
    if (this.tag) this.tag.visible = distance > 3.2 && !(this.mood.awake && this.state.maxHp >= 170);
    const far = distance > (this.far ? 17 : 20);
    if (far === this.far) return;
    this.far = far;
    this.person.afar(far);
  }
  private far = false;

  update(p: PlayerState, dt: number, t: number) {
    this.state = p;
    const alive = p.action !== Action.Dead;
    // The moment of defeat is a burst of embers (see effects.ts), so there's no body to draw.
    this.root.visible = alive;
    if (!alive) {
      this.trailPoints.length = 0;
      this.drawTrail(dt);
      return;
    }

    this.root.position.set(p.x, p.y, p.z);
    // A whirl is a full turn on the spot, blade out. Only the drawing turns: where they're facing stays put.
    const turn = p.action === Action.Whirl ? smooth(clamp((p.actionT - WHIRL.windup + 1) / (WHIRL.active + 2), 0, 1)) : 0;
    this.root.rotation.y = p.yaw + turn * Math.PI * 2;
    this.root.updateMatrixWorld();
    this.animate(p, dt, t);

    this.sword.visible = this.light.visible = p.blade === 1 && this.armed && !this.seat && !this.down;
    this.shield.visible = p.shield > 0 && !this.down;
    this.shield.scale.setScalar(1 + Math.sin(t * 9) * 0.03);

    this.person.group.updateMatrixWorld(true);
    this.base.set(0, 0.3, 0).applyMatrix4(this.sword.matrixWorld);
    this.tip.set(0, BLADE + 0.17, 0).applyMatrix4(this.sword.matrixWorld);
    // Out near the tip, so it lights the floor and opponents without dyeing its owner.
    this.light.position.copy(this.base).lerp(this.tip, 0.85);
    this.root.worldToLocal(this.light.position);

    if (strikeOf(p) && p.blade) this.trailPoints.unshift({ a: this.base.clone(), b: this.tip.clone(), age: 0 });
    this.drawTrail(dt);
    if (this.tag && Math.round(p.hp) !== this.taggedHp) this.drawTag(Math.round(p.hp), p.maxHp);
  }

  private animate(p: PlayerState, dt: number, t: number) {
    const { bones, eyes, lids, hands } = this.person;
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
    const run = this.running * (1 - this.airborne);
    const turned = Math.abs(Math.atan2(Math.sin(p.yaw - this.lastYaw), Math.cos(p.yaw - this.lastYaw))) / Math.max(dt, 0.001);
    this.lastYaw = p.yaw;
    // Turning on the spot takes small steps, or the feet would skate round.
    this.shuffle += (clamp(turned / 5, 0, 1) * (1 - this.running) - this.shuffle) * ease(8);
    // Landing bends the knees; a spring straightens them again.
    if (p.grounded && this.wasFalling < -3) this.crouchSpeed += clamp(-this.wasFalling * 0.13, 0, 1.7);
    this.wasFalling = p.grounded ? 0 : p.vy;
    const stance = 0.035 + (p.guardT > 0 ? 0.07 : 0) + dash * 0.17 + run * 0.035 + (p.action === Action.Swing3 && p.actionT > 7 ? 0.09 : 0)
      + (p.action === Action.Swing4 || p.action === Action.Whirl ? 0.1 : 0);
    this.crouchSpeed += ((stance - this.crouch) * 190 - this.crouchSpeed * 22) * Math.min(dt, 0.03);
    this.crouch = clamp(this.crouch + this.crouchSpeed * Math.min(dt, 0.03), 0, 0.34);
    this.drift.x += (side - this.drift.x) * ease(7);
    this.drift.z += (-forward - this.drift.z) * ease(7);

    // ---- Upper body pose
    const { target, snap } = this.poseFor(p);
    const n = this.now;
    const k = ease(snap ? 55 : 14);
    n.hand.lerp(target.hand, k);
    n.dir.lerp(target.dir, k).normalize();
    n.off.lerp(target.off, k);
    n.lean += (target.lean - n.lean) * k;
    n.twist += (target.twist - n.twist) * k;
    n.both += (target.both - n.both) * ease(20);

    // ---- Steps
    const length = 1.05 + speed * 0.29;
    this.stride = (this.stride + (Math.max(speed, this.shuffle * 1.6) / length) * dt) % 1;
    const wave = this.stride * Math.PI * 2;
    const bounce = Math.cos(wave * 2) * 0.028 * run;
    const breathe = Math.sin(t * 1.9 + p.id) * (1 - run);

    // Hips turn towards where the legs are going, and backwards means stepping back, not turning round.
    let heading = speed > 0.6 ? Math.atan2(-side, forward) : 0;
    if (Math.abs(heading) > 1.75) heading -= Math.sign(heading) * Math.PI;
    this.hipYaw += (clamp(heading, -0.95, 0.95) * this.running - this.hipYaw) * ease(10);

    // In the saddle you lean into a gallop, and nothing else you do with your feet matters.
    const lean = this.seat ? clamp(speed / 11, 0, 1.7) : clamp(forward / 7, -1.2, 1.2);
    const tilt = this.seat ? 0 : clamp(side / 7, -1.2, 1.2);
    const body = q1.setFromEuler(euler.set(-lean * (0.12 + dash * 0.24 + this.gliding * 0.5), 0, -tilt * (0.08 + dash * 0.24 + this.gliding * 0.2)));
    const hips = v1.set(tilt * -0.02, JOINTS[Bone.Hips][1] - this.crouch + bounce + breathe * 0.004, lean * 0.03);
    if (this.seat) hips.lerp(this.seat, this.seated);
    this.knelt += ((this.down ? 1 : 0) - this.knelt) * ease(5);
    if (this.knelt > 0.01) hips.lerp(v10.set(0, 0.31, 0.16), this.knelt);
    // Sitting on their heels, with the robe in a heap round them.
    bones[Bone.Hem].scale.set(1 + this.knelt * 0.22, 1 - this.knelt * 0.66, 1 + this.knelt * 0.3);
    const hipsQ = q2.copy(body).multiply(yawQ(this.hipYaw + Math.sin(wave) * 0.12 * run));
    const chestQ = q3.copy(body).multiply(yawQ(n.twist - Math.sin(wave) * 0.1 * run)).multiply(pitchQ(-n.lean + breathe * 0.012));
    const spineQ = q4.copy(hipsQ).slerp(chestQ, 0.5);
    const spine = v2.copy(joint(Bone.Spine)).sub(joint(Bone.Hips)).applyQuaternion(hipsQ).add(hips);
    const chest = v3.copy(joint(Bone.Chest)).sub(joint(Bone.Spine)).applyQuaternion(spineQ).add(spine);
    const head = v4.copy(joint(Bone.Head)).sub(joint(Bone.Chest)).applyQuaternion(chestQ).add(chest);
    // Eyes stay on the opponent while the shoulders turn.
    const gaze = q5.copy(chestQ).slerp(pitchQ(clamp(p.pitch, -0.6, 0.6) * 0.7), p.action === Action.Stun ? 0.2 : 0.78);

    place(bones[Bone.Hips], hips, hipsQ);
    place(bones[Bone.Spine], spine, spineQ);
    place(bones[Bone.Chest], chest, chestQ);
    place(bones[Bone.Head], head, gaze);
    // The hem of the robe lags behind, and lifts in a fall.
    q6.setFromEuler(euler.set(clamp(this.drift.z * -0.055, -0.5, 0.5) * -1, 0, clamp(this.drift.x * 0.05, -0.4, 0.4) * -1));
    place(bones[Bone.Hem], v5.copy(joint(Bone.Hem)).sub(joint(Bone.Hips)).applyQuaternion(hipsQ).add(hips), q6.multiply(yawQ(this.hipYaw * 0.6)));

    // ---- Arms
    const toChest = (v: THREE.Vector3) => v.sub(joint(Bone.Chest)).applyQuaternion(chestQ).add(chest);
    const free = (1 - n.both) * run;
    const sway = Math.sin(wave) * free;
    const grip = toChest(v6.copy(n.hand).add(v7.set(0, breathe * 0.006, sway * (p.action === Action.None ? 0.09 : 0))));
    const dir = v8.copy(n.dir).applyQuaternion(chestQ);
    const right = this.arm(1, grip, dir, chest, chestQ, null);
    this.sword.position.copy(right.fist);
    this.sword.quaternion.setFromUnitVectors(UP, dir);

    const offRest = toChest(v9.copy(n.off).add(v7.set(0, -sway * 0.04, -sway * 0.2)));
    const onHilt = v10.copy(dir).multiplyScalar(-0.085).add(right.fist);
    const gesture = p.action === Action.Push || p.action === Action.Pull;
    this.arm(-1, offRest.lerp(onHilt, n.both), n.both > 0.5 ? dir : null, chest, chestQ, gesture ? 'palm' : null);
    const calling = p.action === Action.Throw || p.action === Action.Stun;
    show(hands.right, p.blade === 1 && this.armed ? 'fist' : calling ? 'open' : 'loose');
    show(hands.left, gesture || p.action === Action.Stun ? 'open' : n.both > 0.5 ? 'fist' : 'loose');

    // ---- Legs
    for (const s of [1, -1] as const) this.leg(s, hips, hipsQ, { side, forward, speed, run, length });
    this.spread(t);

    // ---- Face
    this.nextBlink -= dt;
    if (this.nextBlink < -0.13) this.nextBlink = 1.5 + Math.random() * 4;
    const lid = p.action === Action.Stun ? -0.1 : this.nextBlink < 0 ? LID_SHUT : LID_OPEN;
    for (const l of lids) l.rotation.x += (lid - l.rotation.x) * ease(45);
    for (const e of eyes) e.rotation.set(clamp(p.pitch, -0.3, 0.3) * 0.4, clamp(-n.twist * 0.2, -0.25, 0.25), 0);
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
  private arm(s: 1 | -1, fist: THREE.Vector3, along: THREE.Vector3 | null, chest: THREE.Vector3, chestQ: THREE.Quaternion, gesture: 'palm' | null) {
    const { bones } = this.person;
    const at = s > 0 ? Bone.UpperR : Bone.UpperL;
    const shoulder = a1.copy(joint(at)).sub(joint(Bone.Chest)).applyQuaternion(chestQ).add(chest);
    // Shoulders move with a reach: a little towards the target, more the farther it is.
    const reach = a2.copy(fist).sub(shoulder);
    const far = clamp((reach.length() - 0.36) / 0.3, 0, 1);
    shoulder.addScaledVector(reach.normalize(), far * 0.055);

    const pole = a3.set(s * 0.38, -1, 0.6).applyQuaternion(chestQ);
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

  private leg(s: 1 | -1, hips: THREE.Vector3, hipsQ: THREE.Quaternion, m: { side: number; forward: number; speed: number; run: number; length: number }) {
    const { bones, legs } = this.person;
    const at = s > 0 ? Bone.ThighR : Bone.ThighL;
    const top = a1.copy(joint(at)).sub(joint(Bone.Hips)).applyQuaternion(hipsQ).add(hips);
    const phase = (this.stride + (s > 0 ? 0 : 0.5)) % 1;
    const duty = lerp(0.6, 0.4, this.running);
    const half = Math.min(0.4, (m.length * duty) / 2);
    let travel: number;
    let lift = 0;
    let roll: number;
    if (phase < duty) {
      // On the ground: heel first, then flat, then pushing off the toes.
      const u = phase / duty;
      travel = lerp(half, -half, u);
      roll = u < 0.25 ? lerp(0.28, 0, u * 4) : u > 0.6 ? -((u - 0.6) / 0.4) * 0.75 : 0;
      lift = u > 0.6 ? ((u - 0.6) / 0.4) * 0.075 : 0;
    } else {
      // In the air: the heel kicks up behind, then the knee drives through.
      const u = (phase - duty) / (1 - duty);
      travel = lerp(-half, half, smooth(u)) - Math.sin(u * Math.PI) * 0.1 * this.running;
      lift = Math.sin(Math.min(1, u * 1.15) * Math.PI) * (0.09 + 0.24 * this.running) + (1 - u) * 0.075;
      roll = lerp(-1.15 * this.running - 0.3, 0.28, smooth(u));
    }

    const step = Math.max(m.run, this.shuffle * 0.3);
    const move = a2.set(m.side, 0, -m.forward);
    if (m.speed > 0.05) move.divideScalar(m.speed); else move.set(0, 0, 0);
    // Standing, the feet are staggered like a fencer's: right foot forward.
    const width = 0.115 + this.crouch * 0.28;
    const ankle = a3.set(s * width, JOINTS[Bone.FootR][1], s > 0 ? -0.15 : 0.2);
    ankle.lerp(a4.set(s * 0.085, JOINTS[Bone.FootR][1], 0.02).addScaledVector(move, travel), m.run);
    ankle.y += lift * step;
    let toes = roll * step;
    // Off the ground: one knee up, the other leg trailing.
    if (this.airborne > 0.01) {
      a4.set(s * 0.1, s > 0 ? 0.42 : 0.24, s > 0 ? -0.12 : 0.26).lerp(a6.set(s * 0.11, 0.42, 0.62 + s * 0.05), this.gliding);
      ankle.lerp(a4, this.airborne * 0.9);
      toes = lerp(toes, s > 0 && this.gliding < 0.5 ? -0.35 : -0.9, this.airborne);
    }
    if (this.knelt > 0.01) {
      ankle.lerp(a4.set(s * 0.09, 0.09, 0.3), this.knelt);
      toes = lerp(toes, -1.25, this.knelt);
    }
    const heading = this.hipYaw + (s > 0 ? -0.05 : 0.32 * (1 - m.run) * (1 - this.knelt));
    const pole = a5.set(-Math.sin(heading) + s * 0.12, 0.1, -Math.cos(heading));
    if (this.seat) {
      // Astride, with the ball of each foot in a stirrup.
      ankle.lerp(a4.set(s * 0.33, hips.y - 0.6, hips.z - 0.03), this.seated);
      toes = lerp(toes, 0.12, this.seated);
      pole.set(s * 0.55, 0.25, -1);
    }
    const limbs = bendLimb(top, ankle, LENGTHS.thigh, LENGTHS.shin, pole);
    place(bones[at], top, limbs.upper(0, -1, 0, 0, 0, -1));
    place(bones[at + 1], limbs.mid, limbs.lower(0, -1, 0, 0, 0, -1));
    const i = s > 0 ? 0 : 3;
    legs[i].copy(top);
    legs[i + 1].copy(limbs.mid);
    legs[i + 2].copy(limbs.end);
    place(bones[at + 2], limbs.end, footQ.copy(yawQ(heading)).multiply(pitchQ(toes)));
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
      if (t < hit) return { target: mix(a, b, smooth((t - swing.windup) / (hit - swing.windup))), snap: true };
      return { target: mix(b, c, smooth(Math.min(1, (t - hit) / 3))), snap: true };
    }
    if (p.action === Action.Whirl) return { target: WHIRL_POSES[t < WHIRL.windup - 1 || t > WHIRL.windup + WHIRL.active + 3 ? 0 : 1], snap: t >= WHIRL.windup - 1 };
    if (p.action === Action.Flash) return { target: FLASH_POSES[t < FLASH.windup + 1 ? 0 : 1], snap: true };
    if (p.action === Action.Push) return { target: PUSH_POSES[p.actionT < 3 ? 0 : 1], snap: p.actionT >= 3 };
    if (p.action === Action.Pull) return { target: PULL_POSES[p.actionT < 4 ? 0 : 1], snap: false };
    if (p.action === Action.Throw) return { target: p.actionT < THROW.fire ? SWING_POSES[0][0] : EMPTY, snap: p.actionT >= THROW.fire };
    if (this.seat) return { target: RIDING, snap: false };
    if (p.action === Action.Stun) return { target: STUN, snap: false };
    if (p.guardT > 0) return { target: GUARD, snap: true };
    if (isGliding(p)) return { target: GLIDE_POSE, snap: false };
    if (!this.armed) return { target: CALM, snap: false };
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
    const g = this.tagCanvas.getContext('2d')!;
    g.clearRect(0, 0, 512, 128);
    g.font = '600 50px Grenze, Georgia, serif';
    g.textAlign = 'center';
    g.lineJoin = 'round';
    g.lineWidth = 9;
    g.strokeStyle = 'rgba(22,26,51,0.85)';
    g.strokeText(this.name, 256, 62, 500);
    g.fillStyle = '#f5ead4';
    g.fillText(this.name, 256, 62, 500);
    if (this.calm) {
      (this.tag!.material as THREE.SpriteMaterial).map!.needsUpdate = true;
      return;
    }
    g.fillStyle = '#161a33';
    g.fillRect(146, 84, 220, 20);
    g.fillStyle = PALETTE[this.color].tint;
    g.fillRect(150, 88, 212 * Math.max(0, hp / max), 12);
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
const [q1, q2, q3, q4, q5, q6, handQ, footQ, yawed, pitched] = Array.from({ length: 10 }, () => new THREE.Quaternion());
const euler = new THREE.Euler();
const yawQ = (a: number) => yawed.set(0, Math.sin(a / 2), 0, Math.cos(a / 2));
const pitchQ = (a: number) => pitched.set(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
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
