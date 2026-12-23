import * as THREE from 'three';
import { type Car, wrapAngle } from './race';
import { box, join, part, picture, tube } from './shapes';

const TYRE = 0x2b2730;
const METAL = 0xd9d5cc;
const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05 });
const glass = new THREE.MeshStandardMaterial({ color: 0xcfeef0, transparent: true, opacity: 0.45, roughness: 0.1, side: THREE.DoubleSide });

/** Body outline from tail to nose: [distance along, radius]. Spun round to make the cigar. */
const PROFILE: Array<[number, number]> = [
  [-1.72, 0], [-1.7, 0.16], [-1.5, 0.27], [-1.1, 0.38], [-0.5, 0.45], [0.2, 0.46], [0.8, 0.42], [1.3, 0.35], [1.7, 0.26], [1.86, 0.2], [1.88, 0.15], [1.7, 0.13],
];
const AXLES = { front: 1.22, rear: -1.12, half: 0.8 };
const HUB = 0.36;

/** Nitro and backfire flames share one shape: a pale core inside a coloured cone, pointing backwards. */
const flame = join([
  part(new THREE.ConeGeometry(0.13, 1, 10), 0x2fb9f5, { at: [-0.5, 0, 0], turn: [0, 0, Math.PI / 2] }),
  part(new THREE.ConeGeometry(0.075, 0.62, 8), 0xf4fdff, { at: [-0.3, 0, 0], turn: [0, 0, Math.PI / 2] }),
]);
const fire = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
const backfire = new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.9, depthWrite: false });

/** Moves towards a target like something hung on a spring: it lags, overshoots a little and settles. */
class Spring {
  value = 0;
  private speed = 0;
  constructor(private readonly stiffness: number, private readonly damping: number) {}
  update(target: number, dt: number) {
    // Small slices, so a slow frame can't make the spring explode.
    for (let left = Math.min(dt, 0.1); left > 0; left -= 0.008) {
      const h = Math.min(left, 0.008);
      this.speed += ((target - this.value) * this.stiffness - this.speed * this.damping) * h;
      this.value += this.speed * h;
    }
    return this.value;
  }
  kick(speed: number) { this.speed += speed; }
}

const wheels = {
  front: wheel(0.34, 0.24),
  rear: wheel(0.4, 0.34),
};

/** A 1960s Grand Prix car: a painted cigar, four bare wheels and somebody brave. Faces +x. */
export class CarModel {
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly spinning: THREE.Mesh[] = [];
  private readonly steering: THREE.Group[] = [];
  private readonly flames: THREE.Mesh[] = [];
  private readonly lean = new Spring(150, 11);
  private readonly pitch = new Spring(170, 12);
  private readonly bounce = new Spring(420, 16);
  private pop = 0;

  constructor(color: number, trim: number, number: number) {
    this.group.add(this.body);
    const shell = new THREE.Mesh(bodywork(color, trim), paint);
    const screen = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.26, 14, 1, true, Math.PI * 0.08, Math.PI * 0.84), glass);
    screen.position.set(0.18, 0.98, 0);
    this.body.add(shell, screen, roundel(number));
    shell.castShadow = true;

    for (const side of [-1, 1]) {
      const front = new THREE.Group();
      front.position.set(AXLES.front, HUB - 0.02, side * AXLES.half);
      const f = new THREE.Mesh(wheels.front, paint);
      front.add(f);
      const r = new THREE.Mesh(wheels.rear, paint);
      r.position.set(AXLES.rear, 0.4, side * AXLES.half);
      f.castShadow = r.castShadow = true;
      this.group.add(front, r);
      this.steering.push(front);
      this.spinning.push(f, r);

      const jet = new THREE.Mesh(flame, fire);
      jet.position.set(-2.28, 0.75, side * 0.2);
      jet.visible = false;
      this.body.add(jet);
      this.flames.push(jet);
    }
  }

  update(car: Car, dt: number) {
    const speed = car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading);
    for (const w of this.spinning) w.rotation.z -= (speed * dt) / 0.38;
    // The front wheels point along the car's path in a slide, which is what steering into it looks like.
    const { clamp } = THREE.MathUtils;
    const path = speed > 6 ? clamp(wrapAngle(Math.atan2(car.vz, car.vx) - car.heading), -0.7, 0.7) * car.drift : 0;
    const lock = 0.42 / (1 + Math.abs(speed) / 40);
    for (const s of this.steering) s.rotation.y = -clamp(path + car.steer * lock, -0.62, 0.62);
    if (dt <= 0) return;

    // The body leans out of corners, sits back under power, dips under braking and rattles over grass.
    if (car.onGrass && Math.abs(speed) > 3) this.bounce.kick((Math.random() - 0.5) * Math.min(Math.abs(speed), 25) * 0.09);
    this.body.rotation.x = this.lean.update(clamp(car.pull, -30, 30) * -0.0042, dt);
    this.body.rotation.z = this.pitch.update(clamp(car.push, -24, 20) * 0.0026, dt);
    this.body.position.y = this.bounce.update(Math.min(0, -Math.abs(speed) * 0.0005), dt);

    this.pop = car.shifting > 0.1 && speed > 12 ? 0.07 : Math.max(0, this.pop - dt);
    for (const jet of this.flames) {
      jet.visible = car.boosting || this.pop > 0;
      jet.material = car.boosting ? fire : backfire;
      const length = car.boosting ? 1.1 + Math.random() * 0.8 : 0.5;
      jet.scale.set(length, 0.9 + Math.random() * 0.35, 0.9 + Math.random() * 0.35);
    }
  }
}

function bodywork(color: number, trim: number) {
  const cigar = new THREE.LatheGeometry(PROFILE.map(([y, r]) => new THREE.Vector2(r, y)), 28);
  const lying = [0, 0, -Math.PI / 2];
  const parts = [
    part(cigar, color, { at: [0, 0.56, 0], turn: lying, size: [0.95, 1, 1.08] }),
    // The nose band, and the dark mouth inside it.
    part(tube(0.265, 0.345, 0.36, 28), trim, { at: [1.52, 0.56, 0], turn: lying, size: [0.965, 1, 1.095] }),
    part(tube(0.15, 0.15, 0.02, 20), 0x1c1a20, { at: [1.86, 0.56, 0], turn: lying }),
    // Cockpit rim, headrest and driver.
    part(new THREE.TorusGeometry(0.3, 0.045, 8, 24), 0x3a2620, { at: [-0.12, 0.97, 0], turn: [Math.PI / 2, 0, 0], size: [1.35, 1, 1] }),
    part(new THREE.CircleGeometry(0.3, 24), 0x1c1a20, { at: [-0.12, 0.975, 0], turn: [-Math.PI / 2, 0, 0], size: [1.35, 1, 1] }),
    part(new THREE.SphereGeometry(0.27, 16, 12), color, { at: [-0.72, 0.92, 0], size: [1.7, 1, 0.85] }),
    part(new THREE.SphereGeometry(0.25, 14, 10), 0xf2eee4, { at: [-0.2, 0.98, 0], size: [0.8, 0.9, 1.05] }),
    part(new THREE.SphereGeometry(0.185, 18, 14), trim, { at: [-0.16, 1.3, 0], size: [1.1, 1, 1] }),
    part(new THREE.SphereGeometry(0.15, 14, 10), 0xe0a883, { at: [-0.1, 1.25, 0] }),
    part(new THREE.SphereGeometry(0.13, 14, 8), 0x1f2a30, { at: [-0.04, 1.285, 0], size: [1, 0.5, 1.08] }),
    part(box(0.34, 0.06, 0.4), 0x4a4652, { at: [-1.1, 0.95, 0] }),
  ];
  for (const side of [-1, 1]) {
    const pipe = [0, 0, Math.PI / 2 + 0.03];
    parts.push(
      part(tube(0.05, 0.05, 1.25), METAL, { at: [-1.42, 0.78, side * 0.2], turn: pipe }),
      part(tube(0.075, 0.05, 0.3), METAL, { at: [-2.12, 0.755, side * 0.2], turn: pipe }),
      part(tube(0.04, 0.04, 0.01), 0x1c1a20, { at: [-2.28, 0.75, side * 0.2], turn: pipe }),
      part(new THREE.SphereGeometry(0.06, 8, 6), METAL, { at: [0.42, 0.98, side * 0.48], size: [0.6, 1, 1.2] }),
      part(tube(0.014, 0.014, 0.2, 5), METAL, { at: [0.42, 0.9, side * 0.42], turn: [side * 0.6, 0, 0] }),
    );
    for (const [x, spread] of [[AXLES.front, 0.22], [AXLES.rear, 0.26]]) {
      for (const [dx, y] of [[spread, 0.62], [-spread, 0.62], [spread, 0.4], [-spread, 0.4]]) {
        parts.push(rod([x + dx, y, side * 0.26], [x, 0.36 + (y - 0.4) * 0.5, side * AXLES.half]));
      }
    }
  }
  return join(parts);
}

function rod(from: number[], to: number[]) {
  const a = new THREE.Vector3(...from as [number, number, number]);
  const b = new THREE.Vector3(...to as [number, number, number]);
  const g = tube(0.02, 0.02, a.distanceTo(b), 5);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  const mid = a.add(b).multiplyScalar(0.5);
  return part(g, METAL, { at: mid.toArray() });
}

function wheel(radius: number, width: number) {
  const across = [Math.PI / 2, 0, 0];
  const parts = [part(tube(radius, radius, width, 26), TYRE, { turn: across })];
  for (const side of [-1, 1]) {
    parts.push(
      part(tube(radius * 0.62, radius * 0.62, 0.012, 22), METAL, { at: [0, 0, side * (width / 2)], turn: across }),
      part(tube(radius * 0.5, radius * 0.5, 0.014, 22), 0x6f6a72, { at: [0, 0, side * (width / 2 + 0.002)], turn: across }),
      part(tube(0.05, 0.05, 0.06, 8), METAL, { at: [0, 0, side * (width / 2)], turn: across }),
    );
    for (let i = 0; i < 4; i++) {
      parts.push(part(box(radius * 1.05, 0.03, 0.012), METAL, { at: [0, 0, side * (width / 2 + 0.01)], turn: [0, 0, (i * Math.PI) / 4] }));
    }
  }
  return join(parts);
}

/** The race number in its white circle, wrapped over the bonnet. */
function roundel(number: number) {
  const map = picture(256, 256, (g) => {
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(128, 128, 124, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#1f1b22';
    g.font = "700 168px 'Jost Variable', Futura, sans-serif";
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    // Read from the front of the car.
    g.translate(128, 128);
    g.rotate(Math.PI / 2);
    g.fillText(String(number), 0, 60);
  });
  const arc = 1.45;
  const patch = new THREE.CylinderGeometry(0.405, 0.455, 0.56, 20, 1, true, Math.PI * 1.5 - arc / 2, arc);
  const mesh = new THREE.Mesh(patch, new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }));
  // Lay the cylinder along the car with the patch on top.
  mesh.rotation.set(0, 0, -Math.PI / 2);
  mesh.position.set(0.86, 0.56, 0);
  return mesh;
}
