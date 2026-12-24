import * as THREE from 'three';
import { Action, BLOWS, type PlayerState } from '../../shared/player';
import { Masonry, at } from '../masonry';
import { bendLimb } from '../rig';
import { rod } from '../ships';
import { type Mood, Plated, burning, crust, eased, follow, hot, lay, metal, mostly, solid } from './ember';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const [SLATE, DARK, WHITE, HORN] = [0x9ea6a8, 0x3c4048, 0xefe9de, 0xd09440];
const RINGS = 9;
const FEATHERS = 9;

interface Pose {
  /** Where the head is, and how steeply the beak points down. */
  head: THREE.Vector3; beak: number; open: number;
  pitch: number; drop: number;
  /** 0 folded, 1 spread; how high; and how far swept forward. */
  wing: number; up: number; sweep: number;
  /** One foot drawn up. */
  leg: number;
}
const pose = (p: Partial<Pose> = {}): Pose => ({ head: V(0, 3.3, -0.72), beak: 0.22, open: 0, pitch: 0, drop: 0, wing: 0, up: 0, sweep: 0, leg: 0, ...p });
const WAITING = pose({ head: V(0, 3.02, -0.42), beak: 0.3, leg: 1 });
const READY = pose({ head: V(0, 3.12, -0.62), beak: 0.34, pitch: -0.05 });
const STUCK = pose({ head: V(0, 1.02, -2.32), beak: 1.05, pitch: 0.42, drop: 0.25, wing: 0.25, up: 0.1 });
const BLOWN: Record<number, [Pose, Pose, Pose]> = {
  [Action.Stab]: [pose({ head: V(0, 3.0, 0.02), beak: 0.42, pitch: -0.24, drop: 0.12, wing: 0.16 }), pose({ head: V(0, 1.12, -2.42), beak: 0.86, pitch: 0.42, drop: 0.2, wing: 0.3, up: 0.3 }), STUCK],
  [Action.Gust]: [pose({ head: V(0, 3.62, -0.3), beak: -0.35, open: 0.5, pitch: -0.42, wing: 1, up: 1.05, sweep: -0.35 }), pose({ head: V(0, 2.7, -1.3), beak: 0.3, open: 0.7, pitch: 0.2, wing: 1, up: -0.42, sweep: 0.85 }), pose({ wing: 0.7, up: -0.1, sweep: 0.3 })],
  [Action.Dive]: [pose({ head: V(0, 2.6, -0.5), beak: -0.2, pitch: -0.3, drop: 0.55, wing: 1, up: 0.9 }), pose({ head: V(0, 2.3, -1.75), beak: 0.75, pitch: 0.36, wing: 1, up: 0.42 }), STUCK],
};
const REELING = pose({ head: V(0.35, 1.45, -1.25), beak: 0.95, open: 0.35, pitch: 0.24, drop: 0.42, wing: 0.55, up: -0.42 });

/** A heron three times the size of any other, with a coal in her crop and a neck like a drawn bow. */
export class Bird {
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly rings: THREE.Object3D[] = [];
  private readonly head = new THREE.Group();
  private readonly lower = new THREE.Group();
  private readonly wings: Array<{ root: THREE.Group; feathers: THREE.Object3D[] }> = [];
  private readonly legs: Array<{ upper: THREE.Object3D; shin: THREE.Object3D; foot: THREE.Object3D }> = [];
  private readonly now = pose({ head: V(0, 3.02, -0.42), leg: 1 });
  private step = 0;
  private gait = 0;

  constructor() {
    const { group } = this;
    const grey = mostly(SLATE, [0xb4b9b6, 0x868f93], 0.4, 0.84, 1.1);
    const pale = mostly(WHITE, [0xcfd3d6], 0.3, 0.88, 1.05);

    const body = new Plated(3, 0);
    body.put(new THREE.SphereGeometry(0.5, 9, 7), (x, y, z, r) => (y < -0.12 ? pale : grey)(x, y, z, r), at(0, 0, 0, 0, -0.2, [0.8, 0.86, 1.62]));
    for (let i = -2; i <= 2; i++) body.put(new THREE.ConeGeometry(0.11, 0.85, 4).rotateX(Math.PI / 2), grey, at(i * 0.08, -0.12 - Math.abs(i) * 0.03, 1.02, i * 0.13, 0.28));
    body.into(this.body, solid);
    group.add(this.body);

    // The neck is rings on a curve, each a little narrower than the last.
    for (let i = 0; i < RINGS; i++) {
      const r = 0.2 - (i / RINGS) * 0.105;
      const ring = new THREE.Group();
      new Plated(20 + i, 0).put(new THREE.CylinderGeometry(r, r * 0.92, 1, 7, 1, true).translate(0, -0.5, 0), (x, y, z, k) => (z < 0 && i > 1 ? (i % 3 === 0 ? new THREE.Color(DARK) : pale(x, y, z, k)) : grey(x, y, z, k))).into(ring, solid);
      this.rings.push(ring);
      group.add(ring);
    }

    const skull = new Plated(41, 0);
    skull.put(new THREE.SphereGeometry(0.17, 8, 6), pale, at(0, 0, 0, 0, 0, [0.84, 0.9, 1.3]));
    skull.put(new THREE.ConeGeometry(0.095, 1.18, 5).rotateX(-Math.PI / 2), mostly(HORN, [0xb06f2c], 0.3), at(0, 0.012, -0.72, 0, 0, [0.9, 0.62, 1]));
    for (const [x, up, long] of [[0, 0.32, 1.02], [0.06, 0.24, 0.84], [-0.06, 0.2, 0.7]]) skull.put(new THREE.ConeGeometry(0.035, long, 3).rotateX(Math.PI / 2), mostly(DARK, [0x1f2631], 0.3), at(x, 0.1, 0.12 + long / 2, x * 2, up));
    skull.into(this.head, solid);
    const eyes = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 5), burning.clone());
    (eyes.material as THREE.MeshBasicMaterial).vertexColors = false;
    (eyes.material as THREE.MeshBasicMaterial).color.set(0xffb030).multiplyScalar(1.6);
    for (const s of [-1, 1]) { const e = eyes.clone(); e.position.set(s * 0.12, 0.045, -0.12); this.head.add(e); }
    new Plated(43, 0).put(new THREE.ConeGeometry(0.07, 1.02, 4).rotateX(-Math.PI / 2).translate(0, 0, -0.56), mostly(HORN, [0x9a5f28], 0.4), at(0, -0.05, -0.04, 0, 0, [0.9, 0.5, 1])).into(this.lower, solid);
    this.head.add(this.lower);
    group.add(this.head);
    // What she swallowed, still alight under the feathers.
    const crop = new THREE.Mesh(new Masonry(9).add(new THREE.DodecahedronGeometry(0.1), hot(0.75), undefined, 0.03, 0.3).build(), crust);
    crop.position.set(0, -0.06, -0.76);
    this.body.add(crop);

    for (const side of [1, -1]) {
      const root = new THREE.Group();
      const feathers: THREE.Object3D[] = [];
      for (let i = 0; i < FEATHERS; i++) {
        const long = 1.45 + Math.sin((i / (FEATHERS - 1)) * Math.PI * 0.8) * 0.75;
        const f = new THREE.Group();
        const s = new THREE.Shape();
        s.moveTo(-0.05, 0).lineTo(-0.15, long * 0.55).lineTo(-0.1, long * 0.86).lineTo(0, long).lineTo(0.1, long * 0.86).lineTo(0.15, long * 0.55).lineTo(0.05, 0).closePath();
        const vane = new Plated(60 + i, 0);
        const flat = new THREE.ShapeGeometry(s).rotateX(Math.PI / 2);
        const paint = (x: number, y: number, z: number, k: () => number) => (z > long * 0.8 ? new THREE.Color(DARK).multiplyScalar(0.8 + k() * 0.4) : grey(x, y, z, k));
        // Both sides, or it's only a wing from below.
        vane.put(flat, paint, at(0, -0.008, 0));
        vane.put(flat.clone().rotateZ(Math.PI), paint, at(0, 0.008, 0));
        vane.into(f, solid);
        f.position.set(0, i * 0.006, 0);
        root.add(f);
        feathers.push(f);
      }
      const shoulder = new Plated(80, 0);
      shoulder.put(new THREE.SphereGeometry(0.2, 7, 5), grey, at(0, 0, 0.12, 0, 0, [0.7, 0.8, 1.7]));
      shoulder.into(root, solid);
      root.position.set(side * 0.3, 0.16, -0.32);
      this.body.add(root);
      this.wings.push({ root, feathers });

      const bone = (r1: number, r2: number, long: number) => {
        const m = new THREE.Mesh(rod([0, 0, 0], [0, -long, 0], r1, r2, 6), dark);
        m.castShadow = true;
        return m;
      };
      const upper = bone(0.075, 0.042, UPPER);
      const shin = bone(0.042, 0.03, SHIN);
      const foot = new THREE.Group();
      for (const turn of [-0.55, 0, 0.55, Math.PI]) {
        const toe = bone(0.028, 0.01, turn === Math.PI ? 0.18 : 0.36);
        toe.rotation.set(Math.PI / 2 - 0.08, 0, turn);
        toe.rotation.order = 'ZXY';
        toe.quaternion.setFromEuler(new THREE.Euler(0, turn, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2 - 0.06));
        foot.add(toe);
      }
      group.add(upper, shin, foot);
      this.legs.push({ upper, shin, foot });
    }
  }

  afar() { /* It's only a few hundred faces. */ }

  act(p: PlayerState, dt: number, t: number, mood: Mood, m: { speed: number; turn: number; air: number }) {
    const { now, group } = this;
    const { to, quick } = this.poseOf(p, mood);
    follow(now, to, eased(quick, dt));
    this.gait += (Math.min(1, m.speed / 1.4) - this.gait) * eased(7, dt);
    this.step = (this.step + (m.speed / 2.6) * dt) % 1;
    const wave = this.step * Math.PI * 2;
    const calm = 1 - this.gait;
    const breath = Math.sin(t * 1.3) * 0.02;

    const hip = 1.86 - now.drop * 1.1 + Math.cos(wave * 2) * 0.05 * this.gait + breath * 0.5;
    this.body.position.set(0, hip + 0.16, 0.1);
    this.body.rotation.set(-now.pitch + 0.12 * (1 - now.wing), 0, Math.sin(wave) * 0.05 * this.gait);
    group.updateMatrixWorld();

    // A heron's head stays where it is until the body has caught up with it.
    const nod = Math.sin(wave * 2) * 0.16 * this.gait;
    const peer = Math.sin(t * 0.7) * 0.07 * calm;
    const headAt = head.copy(now.head);
    headAt.y += -now.drop * 0.6 + breath;
    headAt.x += peer;
    headAt.z += nod;
    const base = neck.set(0, 0.12, -0.66).applyEuler(this.body.rotation).add(this.body.position);
    const out = Math.max(0, Math.min(1, (base.z - headAt.z - 0.5) / 1.4));
    const c1 = bend1.copy(base).add(v.set(0, 0.62 - out * 0.35, -0.72 + out * 0.2));
    const c2 = bend2.copy(headAt).add(v.set(0, -0.62 + out * 0.9, 0.74 - out * 0.2));
    const point = (k: number, to_: THREE.Vector3) => {
      const u = 1 - k;
      return to_.set(0, 0, 0).addScaledVector(base, u * u * u).addScaledVector(c1, 3 * u * u * k).addScaledVector(c2, 3 * u * k * k).addScaledVector(headAt, k * k * k);
    };
    point(0, from);
    for (let i = 0; i < RINGS; i++) {
      point((i + 1) / RINGS, next);
      lay(this.rings[i], from, next);
      this.rings[i].scale.set(1, from.distanceTo(next) * 1.12, 1);
      from.copy(next);
    }
    this.head.position.copy(headAt);
    this.head.rotation.set(-now.beak, m.turn * 0.12 + peer * 2.4, 0, 'YXZ');
    this.lower.rotation.x = -now.open * 0.55;

    this.wings.forEach(({ root, feathers }, i) => {
      const s = i ? -1 : 1;
      const w = now.wing;
      const beat = m.air * Math.sin(t * 17) * 0.34;
      root.rotation.set(0.1 * (1 - w), s * now.sweep * w, s * ((1 - w) * -1.32 + w * (now.up + beat)), 'ZYX');
      feathers.forEach((f, n) => { f.rotation.y = s * ((1 - w) * (0.02 + n * 0.012) + w * (0.2 + (n / (FEATHERS - 1)) * 1.62)); });
    });

    this.legs.forEach(({ upper, shin, foot }, i) => {
      const s = i ? -1 : 1;
      const phase = (this.step + (i ? 0.5 : 0)) % 1;
      const swing = phase < 0.6 ? 1 - (phase / 0.6) * 2 : -1 + ((phase - 0.6) / 0.4) * 2;
      const lift = phase < 0.6 ? 0 : Math.sin(((phase - 0.6) / 0.4) * Math.PI);
      const root = from.set(s * 0.17, hip - 0.06, 0.12);
      goal.set(s * 0.19, 0.03 + lift * 0.42 * this.gait, 0.02 - swing * 0.52 * this.gait);
      if (i) goal.lerp(v.set(s * 0.14, hip - 0.62, 0.02), now.leg);
      goal.lerp(v.set(s * 0.2, hip - 1.3, 1.1), m.air);
      const bent = bendLimb(root, goal, UPPER, SHIN, v.set(s * 0.06, 0, 1));
      lay(upper, root, bent.mid);
      lay(shin, bent.mid, bent.end);
      foot.position.copy(bent.end);
      foot.rotation.x = (i ? now.leg * 1.1 : 0) + lift * this.gait * 0.9 + m.air * 1.2;
    });
  }

  private poseOf(p: PlayerState, mood: Mood): { to: Pose; quick: number } {
    if (p.action === Action.Stun) return { to: REELING, quick: 8 };
    const blow = BLOWS[p.action];
    const three = BLOWN[p.action];
    if (blow && three) {
      if (p.actionT < blow.windup) return { to: three[0], quick: 10 };
      if (p.action === Action.Dive && !p.grounded) return { to: three[1], quick: 12 };
      if (p.actionT < blow.windup + blow.active) return { to: three[1], quick: 36 };
      return { to: p.actionT > blow.total - 9 ? READY : three[2], quick: 13 };
    }
    return mood.awake ? { to: READY, quick: 5 } : { to: WAITING, quick: 2.4 };
  }

  dispose() {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }
}

const UPPER = 0.98;
const SHIN = 1.02;
const dark = metal.clone();
dark.vertexColors = false;
dark.metalness = 0;
dark.color.set(0x5a5040);
const [head, neck, bend1, bend2, from, next, goal, v] = Array.from({ length: 8 }, () => V());
