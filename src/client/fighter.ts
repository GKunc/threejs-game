import * as THREE from 'three';
import { SWINGS, THROW } from '../shared/config';
import { Action, type PlayerState } from '../shared/player';
import { PALETTE } from './palette';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const BLADE = 1.25;
const TRAIL = 16;

interface Pose { hand: THREE.Vector3; dir: THREE.Vector3; off: THREE.Vector3; lean: number; twist: number }
const pose = (hand: number[], dir: number[], off: number[], lean = 0, twist = 0): Pose => ({
  hand: V(hand[0], hand[1], hand[2]), dir: V(dir[0], dir[1], dir[2]).normalize(), off: V(off[0], off[1], off[2]), lean, twist,
});

// Fighter space: +x is their right, -z is forward.
const REST = pose([0.3, 1.0, -0.34], [-0.3, 0.8, -0.5], [-0.32, 0.92, -0.12]);
const GUARD = pose([0.24, 1.08, -0.46], [-0.72, 0.68, -0.12], [-0.12, 1.16, -0.44], -0.05, 0.12);
const STUN = pose([0.55, 1.15, 0.12], [0.8, 0.4, 0.4], [-0.55, 1.2, 0.1], -0.4);
const EMPTY = pose([0.42, 1.25, -0.42], [0, 0, -1], [-0.32, 0.95, -0.15]);
const SWING_POSES: Pose[][] = [
  [
    pose([0.5, 1.4, 0.08], [0.55, 0.55, 0.62], [-0.3, 1.1, -0.3], 0, -0.55),
    pose([0.14, 1.2, -0.62], [0.05, 0.05, -1], [-0.3, 1.0, -0.2], 0.12, 0.05),
    pose([-0.42, 1.0, -0.3], [-0.92, -0.2, -0.25], [-0.4, 0.9, 0.1], 0.08, 0.6),
  ],
  [
    pose([-0.4, 1.32, -0.06], [-0.75, 0.45, 0.5], [-0.4, 1.0, 0.05], 0, 0.6),
    pose([0.1, 1.16, -0.62], [0, 0, -1], [-0.3, 1.0, 0.1], 0.12, 0),
    pose([0.55, 1.02, -0.16], [0.94, -0.15, -0.2], [-0.34, 1.05, -0.2], 0.08, -0.6),
  ],
  [
    pose([0.12, 1.9, 0.12], [0, 0.55, 0.85], [-0.02, 1.82, 0.12], -0.22, 0),
    pose([0.06, 1.55, -0.5], [0, 0.35, -0.95], [-0.06, 1.48, -0.48], 0.15, 0),
    pose([0.03, 0.82, -0.58], [0, -0.42, -0.9], [-0.08, 0.86, -0.52], 0.42, 0),
  ],
];
const PUSH_POSES = [
  pose([0.4, 1.0, 0.05], [0.2, 0.8, 0.4], [-0.3, 1.3, 0.05], -0.12, 0.5),
  pose([0.42, 1.0, 0.1], [0.3, 0.8, 0.35], [-0.12, 1.42, -0.74], 0.2, -0.4),
];
const PULL_POSES = [
  pose([0.42, 1.0, 0.1], [0.3, 0.8, 0.35], [-0.12, 1.42, -0.74], 0.15, -0.4),
  pose([0.4, 1.0, 0.05], [0.2, 0.8, 0.4], [-0.38, 1.05, 0.06], -0.2, 0.5),
];

const geo = {
  robe: new THREE.LatheGeometry([[0.46, 0.04], [0.4, 0.3], [0.29, 0.68], [0.21, 0.98]].map(([x, y]) => new THREE.Vector2(x, y)), 9),
  chest: new THREE.CylinderGeometry(0.27, 0.215, 0.46, 9).translate(0, 1.2, 0),
  sash: new THREE.CylinderGeometry(0.235, 0.24, 0.11, 9).translate(0, 0.98, 0),
  tail: new THREE.BoxGeometry(0.1, 0.44, 0.03).translate(0.1, 0.74, -0.31),
  mantle: new THREE.ConeGeometry(0.4, 0.36, 9, 1, true).translate(0, 1.44, 0),
  hood: new THREE.SphereGeometry(0.205, 9, 7).scale(1, 1.12, 1.08).translate(0, 1.67, 0.02),
  peak: new THREE.ConeGeometry(0.15, 0.3, 7).rotateX(1.15).translate(0, 1.79, 0.18),
  face: new THREE.SphereGeometry(0.15, 9, 7).scale(1, 1.15, 0.6).translate(0, 1.65, -0.14),
  eye: new THREE.SphereGeometry(0.02, 6, 4),
  sleeve: new THREE.CylinderGeometry(0.1, 0.075, 1, 7).translate(0, 0.5, 0).rotateX(Math.PI / 2),
  hand: new THREE.SphereGeometry(0.06, 7, 5),
  foot: new THREE.BoxGeometry(0.13, 0.1, 0.26),
  hilt: new THREE.CylinderGeometry(0.03, 0.036, 0.26, 8),
  core: new THREE.CapsuleGeometry(0.017, BLADE, 4, 8).translate(0, BLADE / 2 + 0.15, 0),
  halo: new THREE.CapsuleGeometry(0.042, BLADE + 0.02, 4, 10).translate(0, BLADE / 2 + 0.15, 0),
  aura: new THREE.CapsuleGeometry(0.1, BLADE + 0.02, 4, 12).translate(0, BLADE / 2 + 0.15, 0),
};
const mats = {
  face: new THREE.MeshBasicMaterial({ color: 0x0b0d1c }),
  skin: new THREE.MeshStandardMaterial({ color: 0xc79a7e, roughness: 0.8 }),
  metal: new THREE.MeshStandardMaterial({ color: 0xb9a26a, metalness: 0.7, roughness: 0.35 }),
  boot: new THREE.MeshStandardMaterial({ color: 0x3a2f35, roughness: 1 }),
};
// Undyed wool and earth pigments, so the blades own all the bright colour.
const WOOL = [0xc9b79a, 0x8a6f5a, 0xa8a5a0, 0x6d5a63, 0xb58b6b, 0x7c8274];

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
    new THREE.Mesh(geo.hilt, mats.metal), new THREE.Mesh(geo.core, core),
    new THREE.Mesh(geo.halo, halo), new THREE.Mesh(geo.aura, aura),
  );
  return sword;
}

const UP = V(0, 1, 0);
const tmp = V(0, 0, 0);
const smooth = (t: number) => t * t * (3 - 2 * t);

export class Fighter {
  readonly root = new THREE.Group();
  readonly light: THREE.PointLight;
  readonly trail: THREE.Mesh;
  readonly tip = V(0, 0, 0);
  readonly base = V(0, 0, 0);
  state!: PlayerState;

  private readonly body = new THREE.Group();
  private readonly upper = new THREE.Group();
  private readonly sword: THREE.Group;
  private readonly sleeves: THREE.Mesh[] = [];
  private readonly hands: THREE.Mesh[] = [];
  private readonly feet: THREE.Mesh[] = [];
  private readonly shield: THREE.Mesh;
  private readonly tag?: THREE.Sprite;
  private readonly tagCanvas = document.createElement('canvas');
  private readonly now = { hand: REST.hand.clone(), dir: REST.dir.clone(), off: REST.off.clone(), lean: 0, twist: 0 };
  private readonly trailPoints: Array<{ a: THREE.Vector3; b: THREE.Vector3; age: number }> = [];
  private stride = 0;
  private taggedHp = -1;

  constructor(readonly name: string, readonly color: number, id: number, isMe: boolean) {
    const glow = PALETTE[color].glow;
    const wool = new THREE.MeshStandardMaterial({ color: WOOL[id % WOOL.length], roughness: 1, flatShading: true });
    const dyed = new THREE.MeshStandardMaterial({
      color: PALETTE[color].glass, roughness: 0.8, flatShading: true, emissive: glow, emissiveIntensity: 0.25,
    });
    const eyes = new THREE.MeshBasicMaterial({ color: new THREE.Color(glow).lerp(new THREE.Color(1, 1, 1), 0.5) });
    const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };

    add(this.body, geo.robe, wool);
    add(this.upper, geo.chest, wool);
    add(this.upper, geo.mantle, wool);
    add(this.upper, geo.hood, wool);
    add(this.upper, geo.peak, wool);
    add(this.upper, geo.face, mats.face);
    add(this.body, geo.sash, dyed);
    add(this.body, geo.tail, dyed);
    for (const x of [-0.055, 0.055]) add(this.upper, geo.eye, eyes).position.set(x, 1.67, -0.225);
    for (let i = 0; i < 2; i++) {
      this.sleeves.push(add(this.upper, geo.sleeve, wool));
      this.hands.push(add(this.upper, geo.hand, mats.skin));
      this.feet.push(add(this.root, geo.foot, mats.boot));
    }
    this.sword = makeSword(glow);
    this.upper.add(this.sword);
    this.body.add(this.upper);
    this.root.add(this.body);

    this.light = new THREE.PointLight(glow, 5, 6, 1.7);
    this.root.add(this.light);

    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(1.05, 16, 12),
      new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: isMe ? 0.05 : 0.12, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.shield.position.y = 0.95;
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
      this.tag.position.y = 2.35;
      this.root.add(this.tag);
    }
  }

  update(p: PlayerState, dt: number, t: number) {
    this.state = p;
    const alive = p.action !== Action.Dead;
    // The moment of defeat is a burst of glass (see effects.ts), so there's no body to draw.
    this.root.visible = alive;
    if (!alive) {
      this.trailPoints.length = 0;
      this.drawTrail(dt);
      return;
    }

    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.y = p.yaw;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    const forward = -(p.vx * sin + p.vz * cos);
    const side = p.vx * cos - p.vz * sin;
    const speed = Math.hypot(forward, side);

    const { target, snap } = this.poseFor(p);
    const k = 1 - Math.exp(-(snap ? 55 : 14) * dt);
    const n = this.now;
    n.hand.lerp(target.hand, k);
    n.dir.lerp(target.dir, k).normalize();
    n.off.lerp(target.off, k);
    n.lean += (target.lean - n.lean) * k;
    n.twist += (target.twist - n.twist) * k;

    this.stride += speed * dt * 1.9;
    const airborne = !p.grounded;
    const moving = Math.min(1, speed / 5);
    const dash = p.dashT > 0 ? 1 : 0;
    const bob = airborne ? 0 : Math.abs(Math.sin(this.stride)) * 0.06 * moving;
    const breathe = Math.sin(t * 2 + p.id) * 0.012;
    this.body.position.y = bob - (p.guardT > 0 ? 0.07 : 0) - dash * 0.2;
    // Dashes and knock-backs are far faster than running, so cap the lean or people end up lying down.
    const tilt = (v: number) => Math.max(-1.2, Math.min(1.2, v / 7));
    this.body.rotation.x = -tilt(forward) * (0.13 + dash * 0.25);
    this.body.rotation.z = -tilt(side) * (0.1 + dash * 0.25);
    this.upper.rotation.set(-n.lean, n.twist, 0);
    this.upper.position.y = breathe;

    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      const hand = i === 0 ? n.hand : n.off;
      const shoulder = tmp.set(0.23 * s, 1.36, 0);
      const sleeve = this.sleeves[i];
      sleeve.position.copy(shoulder);
      sleeve.scale.z = shoulder.distanceTo(hand);
      this.hands[i].position.copy(hand);
      // lookAt works in world space, so aim with a plain rotation instead.
      sleeve.quaternion.setFromUnitVectors(FORWARD, tmp2.copy(hand).sub(shoulder).normalize());
      const swing = Math.sin(this.stride + (i ? Math.PI : 0));
      const foot = this.feet[i];
      foot.position.set(0.13 * s + (side / 7) * swing * 0.25, airborne ? 0.12 : Math.max(0.05, Math.cos(this.stride + (i ? Math.PI : 0)) * 0.14 * moving + 0.05), -(forward / 7) * swing * 0.3);
      foot.rotation.x = airborne ? 0.5 : 0;
    }

    this.sword.visible = p.blade === 1;
    this.light.visible = p.blade === 1;
    this.sword.position.copy(n.hand);
    this.sword.quaternion.setFromUnitVectors(UP, n.dir);
    this.shield.visible = p.shield > 0;
    this.shield.scale.setScalar(1 + Math.sin(t * 9) * 0.03);

    this.root.updateMatrixWorld();
    this.base.set(0, 0.3, 0).applyMatrix4(this.sword.matrixWorld);
    this.tip.set(0, BLADE + 0.17, 0).applyMatrix4(this.sword.matrixWorld);
    this.light.position.copy(tmp.copy(this.base).lerp(this.tip, 0.5));
    this.root.worldToLocal(this.light.position);

    const cutting = p.action >= Action.Swing1 && p.action <= Action.Swing3;
    if (cutting && p.blade) this.trailPoints.unshift({ a: this.base.clone(), b: this.tip.clone(), age: 0 });
    this.drawTrail(dt);
    if (this.tag && Math.round(p.hp) !== this.taggedHp) this.drawTag(Math.round(p.hp));
  }

  private poseFor(p: PlayerState): { target: Pose; snap: boolean } {
    const swing = SWINGS[p.action - 1];
    if (p.action >= Action.Swing1 && p.action <= Action.Swing3) {
      const [a, b, c] = SWING_POSES[p.action - 1];
      const t = p.actionT;
      const hit = swing.windup + swing.active / 2;
      if (t < swing.windup) return { target: a, snap: false };
      if (t < hit) return { target: mix(a, b, smooth((t - swing.windup) / (hit - swing.windup))), snap: true };
      return { target: mix(b, c, smooth(Math.min(1, (t - hit) / 3))), snap: true };
    }
    if (p.action === Action.Push) return { target: PUSH_POSES[p.actionT < 3 ? 0 : 1], snap: p.actionT >= 3 };
    if (p.action === Action.Pull) return { target: PULL_POSES[p.actionT < 4 ? 0 : 1], snap: false };
    if (p.action === Action.Throw) return { target: p.actionT < THROW.fire ? SWING_POSES[0][0] : EMPTY, snap: p.actionT >= THROW.fire };
    if (p.action === Action.Stun) return { target: STUN, snap: false };
    if (p.guardT > 0) return { target: GUARD, snap: true };
    return { target: p.blade ? REST : EMPTY, snap: false };
  }

  private drawTrail(dt: number) {
    const life = 0.13;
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

  private drawTag(hp: number) {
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
    g.fillStyle = '#161a33';
    g.fillRect(146, 84, 220, 20);
    g.fillStyle = PALETTE[this.color].glass;
    g.fillRect(150, 88, 212 * Math.max(0, hp / 100), 12);
    (this.tag!.material as THREE.SpriteMaterial).map!.needsUpdate = true;
  }

  dispose() {
    this.root.removeFromParent();
    this.trail.removeFromParent();
    this.trail.geometry.dispose();
    this.light.dispose();
    this.tag?.material.map?.dispose();
    this.tag?.material.dispose();
  }
}

const FORWARD = V(0, 0, 1);
const tmp2 = V(0, 0, 0);
const mixed = pose([0, 0, 0], [0, 1, 0], [0, 0, 0]);
function mix(a: Pose, b: Pose, t: number): Pose {
  mixed.hand.lerpVectors(a.hand, b.hand, t);
  mixed.dir.lerpVectors(a.dir, b.dir, t).normalize();
  mixed.off.lerpVectors(a.off, b.off, t);
  mixed.lean = a.lean + (b.lean - a.lean) * t;
  mixed.twist = a.twist + (b.twist - a.twist) * t;
  return mixed;
}
