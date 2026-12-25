import * as THREE from 'three';
import { Action, BLOWS, type PlayerState } from '../../shared/player';
import { Masonry, at } from '../masonry';
import { bendLimb } from '../rig';
import { rod } from '../ships';
import { IRON, type Mood, Plated, burning, eased, emberMaterial, follow, hot, lay, metal, mostly, solid } from './ember';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const [SOOT, CHAR, RUST, BRONZE] = [0x2b2933, 0x3a3540, 0x5a3a2e, 0x8a6636];
/** How much of what's under the plates is still alight. */
const HEAT = 0.26;
const WAIST = 2.08;
const [SLEEVE, WRIST] = [0.86, 0.84];

interface Pose {
  kneel: number; drop: number; lean: number; twist: number; bow: number; roll: number;
  /** Hands, from the waist, and which way the top of the staff points. */
  right: THREE.Vector3; left: THREE.Vector3; staff: THREE.Vector3;
}
const pose = (p: Partial<Pose> = {}): Pose => ({ kneel: 0, drop: 0, lean: 0, twist: 0, bow: 0.12, roll: 0, right: V(0.72, 0.42, -0.62), left: V(-0.62, 0.02, -0.46), staff: V(0.06, 1, -0.06), ...p });
const ASLEEP = pose({ kneel: 1, lean: 0.16, bow: 0.62, right: V(0.07, 0.42, -0.86), left: V(-0.07, 0.2, -0.88), staff: V(0, 1, 0.02) });
const REELING = pose({ kneel: 0.42, lean: 0.42, bow: 0.55, roll: 0.12, right: V(0.42, 0.45, -1), left: V(0.24, 0.1, -1), staff: V(-0.14, 1, 0.12) });
const BLOWN: Record<number, [Pose, Pose, Pose]> = {
  [Action.Reap]: [
    pose({ twist: -1.05, lean: 0.02, bow: 0.2, right: V(0.95, 0.3, -0.35), left: V(0.42, 0.24, -0.8), staff: V(0.86, 0.16, -0.32) }),
    pose({ twist: 1.05, lean: 0.24, drop: 0.12, bow: 0.3, right: V(0.05, -0.05, -1.12), left: V(-0.4, -0.02, -0.92), staff: V(0.12, -0.3, -1) }),
    pose({ twist: 0.86, lean: 0.2, drop: 0.08, right: V(-0.2, 0, -1.05), left: V(-0.5, 0, -0.8), staff: V(-0.5, -0.14, -0.86) }),
  ],
  [Action.Quake]: [
    pose({ lean: -0.16, bow: -0.3, right: V(0.24, 1.72, -0.62), left: V(-0.16, 1.44, -0.66), staff: V(0, 1, 0.05) }),
    pose({ lean: 0.3, drop: 0.3, bow: 0.42, right: V(0.2, -0.12, -1), left: V(-0.16, -0.32, -1), staff: V(0, 1, -0.06) }),
    pose({ lean: 0.24, drop: 0.24, bow: 0.5, right: V(0.2, -0.06, -0.98), left: V(-0.16, -0.26, -0.98), staff: V(0, 1, -0.04) }),
  ],
  [Action.Call]: [
    pose({ lean: -0.2, bow: -0.62, right: V(0.94, 1.06, -0.3), left: V(-0.98, 1.36, -0.3), staff: V(0.2, 1, 0) }),
    pose({ lean: -0.2, bow: -0.62, right: V(0.94, 1.06, -0.3), left: V(-0.98, 1.36, -0.3), staff: V(0.2, 1, 0) }),
    pose({ lean: -0.04, bow: -0.2, right: V(0.8, 0.7, -0.5), left: V(-0.86, 0.6, -0.6), staff: V(0.1, 1, 0) }),
  ],
};
const lathe = (pts: Array<[number, number]>, sides: number, start = 0, round = Math.PI * 2) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), sides, start, round);

/** The first of the Quenched: four and a half metres of black iron with the fire still in it, a shut lantern for a head, and a lamplighter's hook. */
export class Statue {
  readonly group = new THREE.Group();
  private readonly heat = emberMaterial(0.35);
  private readonly robe = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly staff = new THREE.Group();
  private readonly arms: Array<{ upper: THREE.Group; fore: THREE.Group; hand: THREE.Mesh }> = [];
  /** What comes off at each turn of the fight. */
  private readonly lots: THREE.Object3D[][] = [[], [], []];
  /** The light between the slats. */
  private readonly eyes: THREE.Mesh;
  private readonly now = pose({ kneel: 1, lean: 0.16, bow: 0.62, right: V(0.07, 0.42, -0.86), left: V(-0.07, 0.2, -0.88), staff: V(0, 1, 0.02) });
  private step = 0;
  private gait = 0;

  constructor() {
    const { heat, group } = this;
    // A third of the plates go each time, from all over.
    const chance = (r: number) => (r < 0.34 ? 1 : r < 0.72 ? 2 : 0);
    const keep = (parent: THREE.Object3D, l: Plated) => l.into(parent, solid, heat).forEach((m, i) => this.lots[i].push(m));
    const iron = mostly(CHAR, [SOOT, SOOT, RUST], 0.45, 0.75, 1.2);
    const trim = mostly(BRONZE, [RUST], 0.25, 0.8, 1.15);

    const robe = new Plated(5, 0.014, HEAT);
    robe.put(lathe([[1.2, 0], [1.14, 0.34], [1, 0.95], [0.8, 1.55], [0.6, WAIST + 0.06]], 13), (x, y, z, k) => (y < 0.3 ? trim : iron)(x, y, z, k), undefined, chance);
    keep(this.robe, robe);
    // Straps from the belt to the hem.
    const straps = new Masonry(6);
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2 + 0.3; straps.add(rod([Math.sin(a) * 1.19, 0.02, Math.cos(a) * 1.19], [Math.sin(a) * 0.64, WAIST, Math.cos(a) * 0.64], 0.05, 0.035, 4), IRON); }
    this.robe.add(shaded(straps.build(), metal));
    group.add(this.robe);

    const chest = new Plated(7, 0.013, HEAT);
    chest.put(lathe([[0.58, -0.04], [0.66, 0.4], [0.76, 0.92], [0.62, 1.2], [0.24, 1.36]], 11), iron, at(0, 0, 0, 0, 0, [1, 1, 0.74]), chance);
    chest.put(new THREE.CylinderGeometry(0.62, 0.62, 0.16, 11, 1, true), trim, at(0, 0.02, 0, 0, 0, [1, 1, 0.82]));
    keep(this.torso, chest);
    // The cloak goes altogether, the first time.
    const cloak = new THREE.Group();
    const cloth = new Plated(8, 0);
    const wool = mostly(0x34303c, [0x292631, 0x3d3440], 0.4, 0.85, 1.1);
    cloth.put(lathe([[1.42, -1.75], [1.24, -0.9], [1, 0.1], [0.92, 0.86], [0.62, 1.28], [0.3, 1.42]], 9, -1.95, 3.9), wool, at(0, 0, 0.02, 0, 0, [1, 1, 0.86]));
    const back = lathe([[1.4, -1.75], [1.22, -0.9], [0.98, 0.1], [0.9, 0.86], [0.6, 1.28]], 9, -1.95, 3.9);
    const flip = back.index!.array;
    for (let i = 0; i < flip.length; i += 3) [flip[i], flip[i + 1]] = [flip[i + 1], flip[i]];
    cloth.put(back, mostly(0x5a3129, [0x482621], 0.3, 0.85, 1.1), at(0, 0, 0.02, 0, 0, [1, 1, 0.86]));
    cloth.into(cloak, solid);
    this.torso.add(cloak);
    this.lots[1].push(cloak);

    // No face: a lantern, six-sided, with the shutters closed.
    const helm = new Masonry(9);
    const [wide, low, high] = [0.31, 0.02, 0.62];
    helm.add(new THREE.CylinderGeometry(wide * 0.86, wide * 0.78, high - low, 6).rotateY(Math.PI / 6), 0x1a181f, at(0, (low + high) / 2, 0));
    for (let n = 0; n < 6; n++) {
      const a = (n / 6) * Math.PI * 2 + Math.PI / 6;
      helm.add(rod([Math.sin(a) * wide * 0.98, low - 0.03, Math.cos(a) * wide * 0.98], [Math.sin(a) * wide * 1.06, high + 0.02, Math.cos(a) * wide * 1.06], 0.034, 0.034, 5), BRONZE);
      const side = at(0, 0, 0, (n / 6) * Math.PI * 2);
      for (let k = 0; k < 5; k++) helm.add(new THREE.BoxGeometry(wide * 0.98, 0.1, 0.022), k % 2 ? CHAR : 0x46404c, side.clone().multiply(at(0, low + 0.075 + k * 0.115, wide * 0.89, 0, 0.5)));
    }
    helm.add(new THREE.CylinderGeometry(wide * 1.12, wide * 1.12, 0.06, 6).rotateY(Math.PI / 6), BRONZE, at(0, low - 0.03, 0));
    helm.add(new THREE.CylinderGeometry(wide * 0.34, wide * 1.32, 0.26, 6).rotateY(Math.PI / 6), CHAR, at(0, high + 0.13, 0));
    helm.add(new THREE.CylinderGeometry(wide * 0.3, wide * 0.36, 0.1, 6), BRONZE, at(0, high + 0.31, 0)).add(new THREE.TorusGeometry(0.1, 0.022, 5, 12), IRON, at(0, high + 0.44, 0));
    this.head.add(shaded(helm.build(), metal));
    const light = new Masonry(11);
    for (const n of [2, 3, 4]) for (let k = 0; k < 4; k++) light.add(new THREE.BoxGeometry(wide * 0.84, 0.024, 0.012), hot(1.1), at(0, 0, 0, (n / 6) * Math.PI * 2).multiply(at(0, low + 0.132 + k * 0.115, wide * 0.885)), 0, 0.2);
    this.eyes = new THREE.Mesh(light.build(), burning);
    this.head.add(this.eyes);
    // She still has a piece of the hoop that held the cage together. It went round her when it fell.
    const hoop = new Masonry(12);
    hoop.add(new THREE.TorusGeometry(1.02, 0.07, 6, 26, 4.3), IRON, at(0, 0.3, 0.42, 0, 0.1, 1, 0.7), 0.012);
    for (let n = 0; n < 8; n++) { const a = 0.7 + (n / 7.6) * 4.3; const long = 1.3 + ((n * 37) % 10) * 0.05; hoop.add(rod([Math.cos(a) * 0.98, 0.3 + Math.sin(a) * 0.98, 0.42], [Math.cos(a) * long, 0.3 + Math.sin(a) * long, 0.46], 0.045, 0.014, 5), n % 3 ? IRON : RUST); }
    const ring = shaded(hoop.build(), metal);
    this.torso.add(ring);
    ring.position.y = 1.02;
    this.lots[2].push(ring);
    this.head.position.y = 1.34;
    this.torso.add(this.head);
    group.add(this.torso);

    for (const s of [1, -1]) {
      const [upper, fore] = [new THREE.Group(), new THREE.Group()];
      new Plated(14 + s, 0.012, HEAT).put(new THREE.CylinderGeometry(0.21, 0.24, SLEEVE, 7, 2, true).translate(0, -SLEEVE / 2, 0), iron).put(new THREE.SphereGeometry(0.3, 7, 5), trim).into(upper, solid, heat);
      new Plated(17 + s, 0.012, HEAT).put(new THREE.CylinderGeometry(0.17, 0.27, WRIST, 7, 2, true).translate(0, -WRIST / 2, 0), (x, y, z, k) => (y < -WRIST * 0.72 ? trim : iron)(x, y, z, k)).put(new THREE.SphereGeometry(0.19, 7, 5), iron).into(fore, solid, heat);
      const hand = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13).scale(0.8, 1.15, 1), gauntlet);
      hand.castShadow = true;
      group.add(upper, fore, hand);
      this.arms.push({ upper, fore, hand });
    }

    // What lamplighters carry: a spike, a hook for the ring on top of the lantern, and a dead lantern hung from it.
    const pole = new Masonry(30);
    pole.add(rod([0, -2.48, 0], [0, 1.7, 0], 0.056, 0.05, 7), 0x4a352a).add(new THREE.ConeGeometry(0.09, 0.3, 6), BRONZE, at(0, -2.42, 0, 0, Math.PI));
    for (const y of [-1.2, 0.5, 1.62]) pole.add(new THREE.CylinderGeometry(0.085, 0.085, 0.13, 7), BRONZE, at(0, y, 0));
    const blade = new THREE.Shape();
    blade.moveTo(-0.07, 0);
    blade.lineTo(-0.11, 0.8); blade.quadraticCurveTo(-0.06, 1.3, 0.02, 1.62); blade.quadraticCurveTo(0.1, 1.25, 0.1, 0.72);
    blade.quadraticCurveTo(0.5, 0.92, 0.72, 0.42); blade.quadraticCurveTo(0.74, 0.12, 0.52, -0.06); blade.quadraticCurveTo(0.58, 0.3, 0.42, 0.44); blade.quadraticCurveTo(0.24, 0.52, 0.08, 0.2);
    blade.closePath();
    pole.add(new THREE.ExtrudeGeometry(blade, { depth: 0.05, bevelEnabled: false, curveSegments: 5 }).translate(0, 1.6, -0.025), 0x55505c);
    pole.add(rod([0.55, 1.6, 0], [0.55, 1.34, 0], 0.012, 0.012, 4), IRON).add(new THREE.ConeGeometry(0.17, 0.14, 6), BRONZE, at(0.55, 1.28, 0)).add(new THREE.CylinderGeometry(0.12, 0.1, 0.3, 6), 0x1a181f, at(0.55, 1.06, 0)).add(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 6), BRONZE, at(0.55, 0.9, 0));
    this.staff.add(shaded(pole.build(), metal));
    group.add(this.staff);
  }

  afar() { /* There's only ever one of her. */ }

  act(p: PlayerState, dt: number, t: number, mood: Mood, m: { speed: number; turn: number }) {
    const { now } = this;
    const { to, quick } = this.poseOf(p, mood);
    follow(now, to, eased(quick, dt));
    this.gait += (Math.min(1, m.speed / 0.9) - this.gait) * eased(5, dt);
    this.step = (this.step + (m.speed / 1.9) * dt) % 1;
    const wave = this.step * Math.PI * 2;
    // She was never meant to walk. She goes from one side of the hem to the other.
    const rock = Math.sin(wave) * 0.055 * this.gait + now.roll;
    const breath = Math.sin(t * 0.9) * 0.012;
    const tall = 1 - now.kneel * 0.56 - now.drop * 0.3;
    this.robe.scale.set(1 + now.kneel * 0.2, tall, 1 + now.kneel * 0.34);
    this.robe.rotation.set(-now.lean * 0.3, Math.sin(wave) * 0.12 * this.gait + now.twist * 0.2, rock);
    const waist = this.torso.position.set(0, WAIST * tall, 0).applyEuler(this.robe.rotation);
    waist.y += Math.abs(Math.cos(wave)) * 0.05 * this.gait + breath;
    waist.z += now.kneel * 0.16;
    this.torso.rotation.set(-now.lean, now.twist, rock * 0.6, 'YXZ');
    this.head.rotation.set(-now.bow, -now.twist * 0.55 + m.turn * 0.1, 0, 'YXZ');
    const turned = turn.setFromEuler(this.torso.rotation);
    const inBody = (v: THREE.Vector3, out: THREE.Vector3) => out.copy(v).applyQuaternion(turned).add(waist);

    const along = way.copy(now.staff).normalize().applyQuaternion(turned);
    this.arms.forEach(({ upper, fore, hand }, i) => {
      const s = i ? -1 : 1;
      const root = inBody(v.set(s * 0.72, 0.94, 0), from);
      const goal = inBody(i ? now.left : now.right, to_);
      const bent = bendLimb(root, goal, SLEEVE, WRIST, pole.set(s * 0.8, -0.7, 0.4).applyQuaternion(turned));
      lay(upper, root, bent.mid);
      lay(fore, bent.mid, bent.end);
      hand.position.copy(bent.end);
      if (!i) {
        this.staff.position.copy(bent.end);
        this.staff.quaternion.setFromUnitVectors(up, along);
        // The foot of it never goes through the floor.
        const foot = bent.end.y - along.y * 2.5;
        if (foot < 0 && along.y > 0.6) this.staff.position.y -= foot;
      }
    });

    this.lots[1].forEach((o) => { o.visible = mood.phase < 1; });
    this.lots[2].forEach((o) => { o.visible = mood.phase < 2; });
    this.eyes.visible = mood.awake;
    const light = mood.awake ? 0.6 + mood.phase * 0.2 + (p.action === Action.Call ? 0.6 : 0) : 0.12 + Math.sin(t * 0.7) * 0.05;
    this.heat.emissiveIntensity += (light - this.heat.emissiveIntensity) * eased(2.4, dt);
  }

  private poseOf(p: PlayerState, mood: Mood): { to: Pose; quick: number } {
    if (!mood.awake) return { to: ASLEEP, quick: 3 };
    if (p.action === Action.Stun) return { to: REELING, quick: 7 };
    const blow = BLOWS[p.action];
    const three = BLOWN[p.action];
    if (!blow || !three) return { to: UPRIGHT, quick: 2.2 };
    if (p.actionT < blow.windup) return { to: three[0], quick: 7 };
    if (p.actionT < blow.windup + Math.max(blow.active, 4)) return { to: three[1], quick: 26 };
    return p.actionT > blow.total - 16 ? { to: UPRIGHT, quick: 5 } : { to: three[2], quick: 7 };
  }

  dispose() {
    this.heat.dispose();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }
}
const UPRIGHT = pose();
const gauntlet = metal.clone();
gauntlet.vertexColors = false;
gauntlet.color.set(0x3a3640);
const shaded = (g: THREE.BufferGeometry, m: THREE.Material) => {
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = true;
  return mesh;
};
const up = V(0, 1, 0);
const turn = new THREE.Quaternion();
const [from, to_, v, pole, way] = Array.from({ length: 5 }, () => V());
