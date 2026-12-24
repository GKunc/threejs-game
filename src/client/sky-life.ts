import * as THREE from 'three';
import { type Isle, type Isles, ISLES, rim, seeded } from '../solo/isles';
import { PALETTE } from './palette';
import { Model, barge, glassy, greatShip, lampling, lit, skiff } from './ships';

/** Rounds that ships fly for ever. Each keeps clear of everything that stands up from an isle. */
const ROUNDS: Array<{ points: Array<[number, number, number]>; ships: number; speed: number; big?: boolean }> = [
  // Wide, round the outside of all the isles.
  { points: [[172, 38, -20], [152, 62, -132], [36, 46, -158], [-60, 54, -152], [-136, 42, -50], [-132, 32, 72], [-20, 28, 142], [90, 36, 152], [166, 32, 70]], ships: 4, speed: 13 },
  // Close in, where you look up from the abbey.
  { points: [[46, 25, -42], [70, 31, 22], [58, 32, 68], [8, 27, 48], [-34, 23, 40], [-46, 21, -10], [-32, 25, -50], [6, 28, -48]], ships: 3, speed: 9 },
  { points: [[190, 74, 10], [90, 82, -190], [-120, 78, -170], [-190, 70, 30], [-60, 76, 190], [120, 72, 180]], ships: 2, speed: 6, big: true },
];

interface Flight { path: THREE.Vector3[]; at: number; speed: number; index: number; big: boolean }
const here = new THREE.Vector3();
const there = new THREE.Vector3();
const pose = new THREE.Object3D();
const tint = new THREE.Color();

/** Ships going about their business, small lamps that wander the paths, and what the weather is doing on each isle. */
export class SkyLife {
  readonly root = new THREE.Group();
  private readonly flights: Flight[] = [];
  private readonly small: THREE.InstancedMesh[] = [];
  private readonly large: THREE.InstancedMesh[] = [];
  private readonly great = new THREE.Group();
  private readonly lamps: THREE.InstancedMesh[] = [];
  private readonly rounds: Array<{ a: THREE.Vector3; b: THREE.Vector3; long: number; from: number }> = [];
  private readonly time = { value: 0 };

  constructor(private readonly land: Isles, body: THREE.Material, dot: THREE.Texture) {
    const fleet = (build: (m: Model) => void, count: number) => {
      const m = new Model(count * 7);
      build(m);
      return [[m.body, body], [m.glass, glassy], [m.light, lit]].flatMap(([part, material]) => {
        const p = part as Model['body'];
        if (p.empty) return [];
        const mesh = new THREE.InstancedMesh(p.build(), material as THREE.Material, count);
        // They're all over the sky, so there's no one place to test.
        mesh.frustumCulled = false;
        this.root.add(mesh);
        return [mesh];
      });
    };
    for (const r of ROUNDS) {
      const curve = new THREE.CatmullRomCurve3(r.points.map((p) => new THREE.Vector3(...p)), true);
      const path = curve.getSpacedPoints(360);
      const long = curve.getLength();
      for (let n = 0; n < r.ships; n++) {
        this.flights.push({ path, at: n / r.ships + 0.07, speed: r.speed / long, index: this.flights.filter((f) => f.big === !!r.big).length, big: !!r.big });
      }
    }
    this.small = fleet((m) => skiff(m, 5, undefined, false), this.flights.filter((f) => !f.big).length);
    this.large = fleet((m) => barge(m, 0), this.flights.filter((f) => f.big).length);
    // Pale glass takes the colour it's given, so one model does for the lot.
    for (const f of this.flights) if (!f.big) this.small[1].setColorAt(f.index, tint.set(PALETTE[[0, 1, 3, 2, 4, 3, 1][f.index]].glass));

    const g = new Model(5);
    greatShip(g);
    // Too far off for the fog to be right about it, so its colours already have the distance in them.
    const far = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, fog: false, emissive: 0x6a5078, emissiveIntensity: 0.32 });
    const windows = lit.clone();
    windows.fog = false;
    windows.color.setScalar(1.1);
    this.great.add(new THREE.Mesh(g.body.build(), far), new THREE.Mesh(g.light.build(), windows));
    this.great.rotation.set(0.05, 1.05, 0.03);
    this.root.add(this.great);

    this.setOutLamps(fleet);
    this.root.add(this.weather(dot));
  }

  private setOutLamps(fleet: (build: (m: Model) => void, count: number) => THREE.InstancedMesh[]) {
    const { land } = this;
    for (const [n, [ax, az, bx, bz]] of land.paths.entries()) {
      const long = Math.hypot(bx - ax, bz - az);
      if (long < 9 || !land.isleAt(ax, az) || !land.isleAt(bx, bz)) continue;
      // To one side of the path, so they light it without being walked into.
      const [sx, sz] = [(-(bz - az) / long) * 1.7, ((bx - ax) / long) * 1.7];
      this.rounds.push({ a: new THREE.Vector3(ax + sx, 0, az + sz), b: new THREE.Vector3(bx + sx, 0, bz + sz), long, from: n * 0.37 });
    }
    this.lamps.push(...fleet(lampling, this.rounds.length));
  }

  /** Snow, sand, embers and spores: one lot of points, each kept to its own isle. */
  private weather(dot: THREE.Texture) {
    const kinds: Record<string, { many: number; color: number; fall: number; drift: number; size: number; high: number }> = {
      choir: { many: 420, color: 0xeaf4ff, fall: -1.5, drift: 1.1, size: 0.62, high: 20 },
      belfry: { many: 90, color: 0xeaf4ff, fall: -1.1, drift: 1.4, size: 0.5, high: 14 },
      cloister: { many: 260, color: 0xf2c58c, fall: -0.12, drift: 3.6, size: 0.5, high: 5 },
      ember: { many: 230, color: 0xff8a3c, fall: 1.5, drift: 0.7, size: 0.5, high: 16 },
      keep: { many: 170, color: 0xff9a5c, fall: 1, drift: 0.9, size: 0.42, high: 13 },
      garden: { many: 280, color: 0xa8f0d8, fall: 0.32, drift: 0.5, size: 0.6, high: 7 },
      orchard: { many: 120, color: 0xffd08a, fall: -0.5, drift: 0.9, size: 0.42, high: 9 },
    };
    const pos: number[] = [];
    const move: number[] = [];
    const col: number[] = [];
    const rnd = seeded(616);
    for (const i of ISLES as Isle[]) {
      const k = kinds[i.id];
      if (!k) continue;
      tint.set(k.color);
      for (let n = 0; n < k.many; n++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * rim(i, a) * 0.98;
        pos.push(i.x + Math.cos(a) * d, i.y - 0.5, i.z + Math.sin(a) * d);
        move.push(rnd() * k.high, k.fall * (0.7 + rnd() * 0.6), k.drift, k.high);
        col.push(tint.r, tint.g, tint.b, k.size * (0.6 + rnd() * 0.8));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('move', new THREE.Float32BufferAttribute(move, 4));
    g.setAttribute('tone', new THREE.Float32BufferAttribute(col, 4));
    const points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { time: this.time, map: { value: dot } },
      vertexShader: `uniform float time; attribute vec4 move; attribute vec4 tone; varying vec4 v;
        void main(){
          float h = mod(move.x + time * move.y, move.w);
          vec3 p = position + vec3(0.0, h, 0.0);
          p.x += sin(time * 0.5 + move.x * 7.0) * move.z + sin(h * 0.8 + position.z) * move.z * 0.4;
          p.z += cos(time * 0.37 + move.x * 5.0) * move.z * 0.7;
          vec4 e = viewMatrix * vec4(p, 1.0);
          float k = h / move.w;
          v = vec4(tone.rgb, smoothstep(0.0, 0.1, k) * smoothstep(1.0, 0.8, k) * smoothstep(75.0, 30.0, -e.z));
          gl_PointSize = clamp(tone.w * 120.0 / -e.z, 1.5, 15.0);
          gl_Position = projectionMatrix * e;
        }`,
      fragmentShader: `uniform sampler2D map; varying vec4 v;
        void main(){ float a = texture2D(map, gl_PointCoord).a * v.a; if (a < 0.01) discard; gl_FragColor = vec4(v.rgb, a * 0.85); }`,
    }));
    points.frustumCulled = false;
    return points;
  }

  update(t: number, eye: THREE.Vector3, plain: boolean) {
    this.time.value = t;
    for (const f of this.flights) {
      const steps = f.path.length - 1;
      const k = ((((f.at + t * f.speed) % 1) + 1) % 1) * steps;
      const n = Math.floor(k);
      here.lerpVectors(f.path[n], f.path[(n + 1) % steps], k - n);
      const ahead = (n + 3) % steps;
      there.lerpVectors(f.path[ahead], f.path[(ahead + 1) % steps], k - n);
      pose.position.copy(here);
      pose.position.y += Math.sin(t * 0.8 + f.index * 2.1) * 0.5;
      pose.lookAt(there);
      // Leans into the turn, by however far the path swings away ahead.
      const later = f.path[(n + 9) % steps];
      const turn = Math.atan2(later.x - here.x, later.z - here.z) - Math.atan2(there.x - here.x, there.z - here.z);
      pose.rotateZ(-Math.atan2(Math.sin(turn), Math.cos(turn)) * (f.big ? 0.5 : 1.5));
      pose.scale.setScalar(f.big ? 1.25 : 1.3);
      pose.updateMatrix();
      for (const m of f.big ? this.large : this.small) m.setMatrixAt(f.index, pose.matrix);
    }
    for (const m of [...this.small, ...this.large]) m.instanceMatrix.needsUpdate = true;
    // It keeps some of its distance however far you walk, so it always looks as big as it is.
    this.great.position.set(-120 + eye.x * 0.75, 88 + Math.sin(t * 0.05) * 2, -245 + eye.z * 0.75);
    for (const m of this.lamps) m.visible = !plain;
    if (plain) return;
    pose.scale.setScalar(1);
    for (const [n, r] of this.rounds.entries()) {
      const k = 0.5 - 0.5 * Math.cos((t * 0.9) / r.long * Math.PI + r.from * 9);
      here.lerpVectors(r.a, r.b, k);
      if (Math.hypot(here.x - eye.x, here.z - eye.z) < 90) {
        // They know to get out of the way.
        const room = Math.min(1, Math.max(0, (Math.hypot(here.x - eye.x, here.z - eye.z) - 2.5) / 5));
        here.y = this.land.floor(here.x, here.z) + 2.7 + (1 - room * room) * 2.4 + Math.sin(t * 1.3 + n) * 0.18;
      }
      pose.position.copy(here);
      pose.rotation.set(Math.sin(t * 1.1 + n) * 0.12, t * 0.5 + n, 0);
      pose.updateMatrix();
      for (const m of this.lamps) m.setMatrixAt(n, pose.matrix);
    }
    for (const m of this.lamps) m.instanceMatrix.needsUpdate = true;
  }
}
