import * as THREE from 'three';
import { Action, BLOWS, type PlayerState } from '../../shared/player';
import { at, lancetShape } from '../masonry';
import { bendLimb } from '../rig';
import { rod } from '../ships';
import { LEAD, Leaded, type Mood, burning, eased, follow, glassMaterial, glint, lay, metal, mostly } from './glass';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const [SAPPHIRE, RUBY, EMERALD, AMBER, AMETHYST, PEARL] = [0, 1, 2, 3, 4, 5];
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

/** A saint out of the tallest pane there was: four and a half metres of glass and lead, and a staff with a window in the end of it. */
export class Statue {
  readonly group = new THREE.Group();
  private readonly glass = glassMaterial(0.35);
  private readonly robe = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly staff = new THREE.Group();
  private readonly arms: Array<{ upper: THREE.Group; fore: THREE.Group; hand: THREE.Mesh }> = [];
  /** What comes off at each turn of the fight. */
  private readonly lots: THREE.Object3D[][] = [[], [], []];
  private readonly shut: THREE.Mesh;
  private readonly eyes: THREE.Mesh;
  private readonly now = pose({ kneel: 1, lean: 0.16, bow: 0.62, right: V(0.07, 0.42, -0.86), left: V(-0.07, 0.2, -0.88), staff: V(0, 1, 0.02) });
  private step = 0;
  private gait = 0;

  constructor() {
    const { glass, group } = this;
    // A third of the panes go each time, from all over.
    const chance = (r: number) => (r < 0.34 ? 1 : r < 0.72 ? 2 : 0);
    const keep = (parent: THREE.Object3D, l: Leaded) => l.into(parent, glass).forEach((m, i) => this.lots[i].push(m));

    const robe = new Leaded(5, 0.022);
    robe.put(lathe([[1.2, 0], [1.14, 0.34], [1, 0.95], [0.8, 1.55], [0.6, WAIST + 0.06]], 13), (x, y, z, k) =>
      y < 0.3 ? glint(k() < 0.5 ? AMBER : PEARL, 0.5 + k() * 0.5) : (y < 0.62 && k() < 0.35 ? mostly(AMBER, [PEARL]) : mostly(RUBY, [RUBY, AMETHYST, AMBER], 0.22, 0.2, 0.9))(x, y, z, k), undefined, chance);
    keep(this.robe, robe);
    // Folds, in lead.
    const folds = new Leaded(6);
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2 + 0.3; folds.lead.add(rod([Math.sin(a) * 1.17, 0.02, Math.cos(a) * 1.17], [Math.sin(a) * 0.62, WAIST, Math.cos(a) * 0.62], 0.035, 0.02, 4), LEAD); }
    folds.into(this.robe, glass);
    group.add(this.robe);

    const chest = new Leaded(7, 0.02);
    chest.put(lathe([[0.58, -0.04], [0.66, 0.4], [0.76, 0.92], [0.62, 1.2], [0.24, 1.36]], 11), mostly(RUBY, [AMBER, AMETHYST], 0.25, 0.25, 0.95), at(0, 0, 0, 0, 0, [1, 1, 0.74]), chance);
    chest.put(new THREE.CylinderGeometry(0.62, 0.62, 0.16, 11, 1, true), mostly(AMBER, [PEARL], 0.2, 0.6, 1.1), at(0, 0.02, 0, 0, 0, [1, 1, 0.82]));
    keep(this.torso, chest);
    // The mantle goes altogether, the first time.
    const mantle = new Leaded(8, 0.022);
    mantle.put(lathe([[1.42, -1.75], [1.24, -0.9], [1, 0.1], [0.92, 0.86], [0.62, 1.28], [0.3, 1.42]], 9, -1.95, 3.9), mostly(SAPPHIRE, [AMETHYST, EMERALD, PEARL], 0.26, 0.22, 0.95), at(0, 0, 0.02, 0, 0, [1, 1, 0.86]), 1);
    const back = lathe([[1.4, -1.75], [1.22, -0.9], [0.98, 0.1], [0.9, 0.86], [0.6, 1.28]], 9, -1.95, 3.9);
    const flip = back.index!.array;
    for (let i = 0; i < flip.length; i += 3) [flip[i], flip[i + 1]] = [flip[i + 1], flip[i]];
    mantle.put(back, mostly(AMBER, [RUBY], 0.2, 0.2, 0.5), at(0, 0, 0.02, 0, 0, [1, 1, 0.86]), 1);
    const cloak = new THREE.Group();
    mantle.into(cloak, glass);
    this.torso.add(cloak);
    this.lots[1].push(cloak);

    const face = new Leaded(9, 0.012);
    face.put(new THREE.SphereGeometry(0.3, 9, 8), (x, y, z, k) => (z < 0.02 ? undefined : mostly(SAPPHIRE, [AMETHYST], 0.2, 0.3, 0.8)(x, y, z, k)), at(0, 0.32, 0, 0, 0, [0.84, 1.16, 0.92]));
    // The face itself is one piece, painted, the way they always were.
    const skin = new THREE.Mesh(new THREE.SphereGeometry(0.306, 18, 14, Math.PI, Math.PI).scale(0.84, 1.16, 0.92), painted);
    skin.position.y = 0.32;
    this.head.add(skin);
    face.put(lathe([[0.42, -0.16], [0.4, 0.2], [0.36, 0.5], [0.2, 0.7], [0.02, 0.76]], 8, -2, 4), mostly(SAPPHIRE, [PEARL], 0.2, 0.3, 0.95), at(0, 0.02, 0.03), (r) => (r < 0.4 ? 2 : 0));
    // A face is six lines of lead, if you know which six.
    const on = (x: number, y: number, out = 0.006): [number, number, number] => [x, y, -(0.2815 * Math.sqrt(Math.max(0, 1 - (x / 0.257) ** 2 - ((y - 0.32) / 0.355) ** 2)) + out)];
    const line = (pts: Array<[number, number]>, r = 0.009) => { for (let i = 1; i < pts.length; i++) face.lead.add(rod(on(...pts[i - 1]), on(...pts[i]), r, r, 5), LEAD); };
    for (const s of [-1, 1]) line([[s * 0.035, 0.42], [s * 0.09, 0.452], [s * 0.16, 0.44], [s * 0.2, 0.405]], 0.01);
    line([[0.035, 0.42], [0.026, 0.33], [0.042, 0.262], [-0.012, 0.25]]);
    line([[-0.06, 0.172], [-0.02, 0.182], [0, 0.176], [0.02, 0.182], [0.06, 0.172]], 0.008);
    line([[-0.03, 0.146], [0.03, 0.146]], 0.005);
    keep(this.head, face);
    const lids = new Leaded(10);
    for (const s of [-1, 1]) lids.lead.add(rod(on(s * 0.055, 0.376), on(s * 0.11, 0.362), 0.01, 0.011, 5), LEAD).add(rod(on(s * 0.11, 0.362), on(s * 0.165, 0.376), 0.011, 0.009, 5), LEAD);
    lids.into(this.head, glass);
    this.shut = this.head.children.at(-1) as THREE.Mesh;
    this.eyes = new THREE.Mesh(new THREE.BufferGeometry(), burning);
    const lit = new Leaded(11).lead;
    for (const s of [-1, 1]) lit.add(new THREE.SphereGeometry(0.03, 8, 6).scale(1.5, 0.62, 0.5), glint(AMBER, 1.7), at(...on(s * 0.11, 0.375, 0), -s * 0.42), 0, 0);
    this.eyes.geometry = lit.build();
    this.head.add(this.eyes);
    // The halo: a rose window with the middle taken out for her to stand in.
    const halo = new Leaded(12, 0.016);
    const rays = 15;
    for (const side of [0, Math.PI]) halo.put(new THREE.RingGeometry(0.5, 0.92, rays, 1), (x, y, _z, k) => glint(Math.round((Math.atan2(y, x) / Math.PI) * rays) % 2 ? AMBER : RUBY, 0.6 + k() * 0.5), at(0, 0.38, 0.24, side), chance);
    halo.lead.add(new THREE.TorusGeometry(0.93, 0.026, 5, 30), 0xb98a3c, at(0, 0.38, 0.24)).add(new THREE.TorusGeometry(0.49, 0.02, 5, 24), 0xb98a3c, at(0, 0.38, 0.24));
    keep(this.head, halo);
    this.head.position.y = 1.34;
    this.torso.add(this.head);
    group.add(this.torso);

    for (const s of [1, -1]) {
      const [upper, fore] = [new THREE.Group(), new THREE.Group()];
      new Leaded(14 + s, 0.016).put(new THREE.CylinderGeometry(0.21, 0.24, SLEEVE, 7, 2, true).translate(0, -SLEEVE / 2, 0), mostly(RUBY, [AMETHYST, AMBER], 0.2, 0.25, 0.9)).put(new THREE.SphereGeometry(0.27, 7, 5), mostly(AMBER, [RUBY], 0.3, 0.4, 0.9)).into(upper, glass);
      new Leaded(17 + s, 0.016).put(new THREE.CylinderGeometry(0.17, 0.34, WRIST, 7, 2, true).translate(0, -WRIST / 2, 0), (x, y, z, k) => (y < -WRIST * 0.72 ? glint(AMBER, 0.5 + k() * 0.5) : mostly(RUBY, [AMETHYST], 0.2, 0.25, 0.9)(x, y, z, k))).put(new THREE.CircleGeometry(0.33, 7).rotateX(Math.PI / 2), () => undefined, at(0, -WRIST + 0.02, 0)).into(fore, glass);
      const hand = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13).scale(0.8, 1.15, 1), pale);
      hand.castShadow = true;
      group.add(upper, fore, hand);
      this.arms.push({ upper, fore, hand });
    }

    const top = new Leaded(30, 0.02);
    const blade = lancetShape(0.52, 1.5);
    for (const side of [0, Math.PI]) top.put(new THREE.ShapeGeometry(blade, 3), mostly(AMBER, [RUBY, PEARL], 0.34, 0.6, 1.2), at(0, 1.62, side ? 0.02 : -0.02, side));
    top.lead.add(rod([0, -2.48, 0], [0, 1.7, 0], 0.052, 0.046, 7), LEAD).add(new THREE.SphereGeometry(0.11, 7, 5), 0xb98a3c, at(0, 1.6, 0)).add(new THREE.ConeGeometry(0.09, 0.3, 6), 0xb98a3c, at(0, -2.42, 0, 0, Math.PI));
    for (const s of [-1, 1]) top.lead.add(rod([s * 0.27, 1.64, 0], [s * 0.27, 2.62, 0], 0.024, 0.02, 4), LEAD).add(rod([s * 0.27, 2.62, 0], [0, 3.16, 0], 0.02, 0.008, 4), LEAD);
    top.into(this.staff, glass);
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
    this.shut.visible = !mood.awake;
    this.eyes.visible = mood.awake;
    const light = mood.awake ? 0.85 + mood.phase * 0.18 + (p.action === Action.Call ? 0.5 : 0) : 0.3 + Math.sin(t * 0.7) * 0.06;
    this.glass.emissiveIntensity += (light - this.glass.emissiveIntensity) * eased(2.4, dt);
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
    this.glass.dispose();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }
}
const UPRIGHT = pose();
const pale = metal.clone();
pale.vertexColors = false;
pale.color.set(0xd8cfe0);
pale.metalness = 0.1;
const painted = new THREE.MeshStandardMaterial({ color: 0xd9cbd0, roughness: 0.35, emissive: 0x8a7684, emissiveIntensity: 0.4 });
const up = V(0, 1, 0);
const turn = new THREE.Quaternion();
const [from, to_, v, pole, way] = Array.from({ length: 5 }, () => V());
