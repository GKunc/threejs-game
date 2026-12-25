import * as THREE from 'three';
import { Masonry, at } from './masonry';

/** Where a blade's light begins and ends above the fist, and where the other hand goes. */
export interface Edge { from: number; to: number; off: number }
interface Pattern extends Edge {
  /** The solid parts: metal, and whatever the hand goes round. */
  metal: THREE.BufferGeometry; grip: THREE.BufferGeometry;
  /** Three layers of light, from the inside out. */
  light: [core: THREE.BufferGeometry, halo: THREE.BufferGeometry, aura: THREE.BufferGeometry];
}

const straight = (from: number, long: number, radii: [number, number, number], flat: [number, number] = [1, 1]): Pattern['light'] => {
  const layer = (i: number) => new THREE.CapsuleGeometry(radii[i], long + (i ? 0.02 : 0), 4, 8 + i * 2).scale(flat[0], 1, flat[1]).translate(0, from + long / 2, 0);
  return [layer(0), layer(1), layer(2)];
};
const brass = 0xcdb170;
const work = (seed: number, make: (w: Masonry) => void) => {
  const w = new Masonry(seed);
  make(w);
  return w.build();
};

/** The blade at the end of a haft: it leans into the cut and comes to a point. */
function crescent(r: number, from: number, to: number) {
  const line = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0.03, from, 0), new THREE.Vector3(0.1, (from + to) / 2 + 0.05, 0), new THREE.Vector3(-0.13, to, 0));
  const g = new THREE.TubeGeometry(line, 18, r, 8);
  const p = g.attributes.position;
  const mid = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / 9) / 18;
    line.getPoint(t, mid);
    // Widest a third of the way along, and nearly nothing at either end.
    const k = 0.3 + 1.05 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.14)) ** 0.7;
    p.setXYZ(i, mid.x + (p.getX(i) - mid.x) * k * 1.9, mid.y + (p.getY(i) - mid.y) * k, (p.getZ(i) - mid.z) * k * 0.8);
  }
  g.computeVertexNormals();
  return g;
}

/** In the order of `HILTS` in the shared numbers. */
const PATTERNS: Array<() => Pattern> = [
  () => ({
    from: 0.15, to: 1.42, off: 0.085, light: straight(0.15, 1.25, [0.017, 0.042, 0.1]),
    grip: work(3, (w) => w.add(new THREE.CylinderGeometry(0.0165, 0.019, 0.27, 10), 0x2b2024, at(0, -0.01, 0), 0, 0)),
    metal: work(4, (w) => w.add(new THREE.CylinderGeometry(0.026, 0.021, 0.035, 10), brass, at(0, 0.118, 0), 0, 0).add(new THREE.SphereGeometry(0.024, 10, 8), brass, at(0, -0.15, 0), 0, 0)),
  }),
  // Reed: a thin stem, bound with green cord, with leaves for a guard.
  () => ({
    from: 0.14, to: 1.14, off: 0.075, light: straight(0.14, 0.98, [0.0105, 0.026, 0.07]),
    grip: work(5, (w) => { for (let i = 0; i < 9; i++) w.add(new THREE.CylinderGeometry(0.0145, 0.0145, 0.022, 9), i % 2 ? 0x56704a : 0x3d5238, at(0, -0.095 + i * 0.0245, 0, 0, 0.12), 0, 0); }),
    metal: work(6, (w) => {
      for (const s of [-1, 1]) w.add(new THREE.ConeGeometry(0.013, 0.11, 5).translate(0, 0.055, 0), 0xb9c2b2, at(s * 0.01, 0.115, 0, 0, 0, 1, -s * 0.95), 0, 0);
      w.add(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 9), 0xb9c2b2, at(0, 0.122, 0), 0, 0).add(new THREE.ConeGeometry(0.015, 0.05, 8), 0xb9c2b2, at(0, -0.13, 0, 0, Math.PI), 0, 0);
    }),
  }),
  // Bellmetal: the blade as broad as a hand, coming out of a bell.
  () => ({
    from: 0.2, to: 1.52, off: 0.15, light: straight(0.2, 1.2, [0.021, 0.041, 0.095], [2.05, 0.85]),
    grip: work(7, (w) => { for (let i = 0; i < 6; i++) w.add(new THREE.CylinderGeometry(0.0205, 0.0205, 0.05, 9), i % 2 ? 0x3a2620 : 0x4c3227, at(0, -0.17 + i * 0.05, 0), 0, 0); }),
    metal: work(8, (w) => {
      const bell = new THREE.LatheGeometry([[0.02, 0], [0.034, 0.012], [0.04, 0.04], [0.052, 0.066], [0.078, 0.082], [0.082, 0.092], [0.07, 0.09], [0.03, 0.06]].map(([x, y]) => new THREE.Vector2(x, y)), 16);
      w.add(bell, 0xb0793a, at(0, 0.112, 0), 0, 0.04).add(new THREE.TorusGeometry(0.041, 0.006, 6, 16).rotateX(Math.PI / 2), 0xe0b05e, at(0, 0.152, 0), 0, 0);
      w.add(new THREE.TorusGeometry(0.03, 0.009, 6, 14), 0xb0793a, at(0, -0.235, 0), 0, 0).add(new THREE.CylinderGeometry(0.024, 0.026, 0.02, 9), 0xe0b05e, at(0, -0.2, 0), 0, 0);
    }),
  }),
  // Orra's crook: a shepherd's haft in ash wood, ringed with brass, and the blade where the hook used to be.
  () => ({
    from: 0.86, to: 1.68, off: 0.24, light: [crescent(0.017, 0.86, 1.68), crescent(0.036, 0.84, 1.7), crescent(0.084, 0.82, 1.72)],
    grip: work(9, (w) => { for (let i = 0; i < 5; i++) w.add(new THREE.CylinderGeometry(0.0165 - i * 0.0006, 0.0175 - i * 0.0006, 0.232, 8), i % 2 ? 0xa9845a : 0xb38f63, at(Math.sin(i * 1.7) * 0.003, -0.22 + i * 0.228, 0, i), 0, 0.05); }),
    metal: work(10, (w) => {
      for (const y of [-0.33, 0.1, 0.62]) w.add(new THREE.CylinderGeometry(0.021, 0.021, 0.024, 10), brass, at(0, y, 0), 0, 0);
      w.add(new THREE.ConeGeometry(0.02, 0.07, 9), brass, at(0, -0.37, 0, 0, Math.PI), 0, 0);
      w.add(new THREE.CylinderGeometry(0.031, 0.019, 0.09, 9), brass, at(0.008, 0.81, 0, 0, 0, 1, -0.16), 0, 0);
      // What's left of the hook, curling back on the other side.
      w.add(new THREE.TorusGeometry(0.075, 0.012, 6, 14, Math.PI * 1.25), brass, at(0.085, 0.82, 0, 0, 0, 1, Math.PI * 0.86), 0, 0);
    }),
  }),
];
const made: Array<Pattern | undefined> = [];
const pattern = (hilt: number) => (made[hilt] ??= PATTERNS[hilt]());
export const edgeOf = (hilt: number): Edge => pattern(hilt);

const metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.35 });
const leather = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });

export function makeSword(color: number, hilt = 0) {
  const { light, metal: hard, grip } = pattern(hilt);
  const sword = new THREE.Group();
  // Three nested layers: a pale core, a solid coloured sheath, and a faint aura for the bloom to catch.
  const tint = new THREE.Color(color);
  const glows = [
    new THREE.MeshBasicMaterial({ color: tint.clone().lerp(new THREE.Color(1, 1, 1), 0.72) }),
    new THREE.MeshBasicMaterial({ color: tint.clone().multiplyScalar(1.5), transparent: true, opacity: 0.8, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }),
  ];
  sword.add(new THREE.Mesh(grip, leather), new THREE.Mesh(hard, metal), ...light.map((g, i) => new THREE.Mesh(g, glows[i])));
  return sword;
}
/** Frees what belongs to this one alone. Its shape is shared with all the others like it. */
export function dropSword(sword: THREE.Group) {
  sword.removeFromParent();
  for (const o of sword.children) {
    const m = (o as THREE.Mesh).material as THREE.Material;
    if (m !== metal && m !== leather) m.dispose();
  }
}
