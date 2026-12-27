import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Solid, distanceTo } from '../shared/land';
import {
  BELLS, type Bridge, CAMPS, GONGS, HOURS, Hue, ISLES, type Isle, type Isles, type Prop, RINGS, TEACHERS, type TreeShape, deckAt, rim, seeded,
} from '../solo/isles';
import { LESSONS_ID, type Progress, hasDone, hasFound } from '../solo/progress';
import { groundGrain, ringStones, softDot } from './paint';
import { Masonry, at, banner, lancetFrame, louvre } from './masonry';
import { PALETTE } from './palette';
import { once } from './shelf';
import { BRASS, HULL, IRON, Model, barge, canvas, hour, lit, lush, rod, skiff } from './ships';
import { Stuff, dress } from './surface';
import { SkyLife } from './sky-life';
import { air } from './vale/air';
import { sapling } from './vale/woods';

const STONE = 0xaaa08e;
const DARK_STONE = 0x565153;
const WOOD = 0x7a5b4a;
const DAWN = 0xf3a987;
const GOLD = 0xe8b84f;

/**
 * The ground in shade and in light, what grows on it, what it's worn down to, and what was built there out of what.
 * `grass` is how thickly it grows.
 */
interface Look { low: number; high: number; leaf: number; leaf2: number; earth: number; wall: number; rock: number; grass: number }
const LOOKS: Record<string, Look> = {
  orchard: { low: 0x6a6434, high: 0xc8a44c, leaf: 0xf2ac3c, leaf2: 0xd4562c, earth: 0x8c7468, wall: STONE, rock: 0x8d7a80, grass: 2.7 },
  windmoor: { low: 0x5c5f3a, high: 0xc2ac5c, leaf: 0x2c5e4a, leaf2: 0x41764f, earth: 0x8c8172, wall: STONE, rock: 0x86808e, grass: 2.1 },
  cloister: { low: 0xb67c50, high: 0xe3b67c, leaf: 0x8a9c6c, leaf2: 0x6b8a72, earth: 0xd2a070, wall: 0xc39c78, rock: 0xb0805c, grass: 0.4 },
  choir: { low: 0x8fa8cc, high: 0xd3dfec, leaf: 0x3f5f6b, leaf2: 0xeaf1f8, earth: 0xa9bad2, wall: 0x9fa9c4, rock: 0x7f8db0, grass: 0.22 },
  belfry: { low: 0x57698a, high: 0xb8bfc2, leaf: 0x5a7592, leaf2: 0x8ea6b8, earth: 0x8a8790, wall: 0xb0aaa8, rock: 0x807f90, grass: 1.5 },
  keep: { low: 0x3a3340, high: 0x77604e, leaf: 0x2d2730, leaf2: 0x4a3a3c, earth: 0x54434a, wall: 0xa59a92, rock: 0x6a5a5e, grass: 0.7 },
  garden: { low: 0x1d4a60, high: 0x4a8f88, leaf: 0xc65ae0, leaf2: 0x45c8d8, earth: 0x4a5a78, wall: 0x7f86a8, rock: 0x4f6480, grass: 3 },
  ember: { low: 0x2c232f, high: 0x623b36, leaf: 0x33262e, leaf2: 0x55332f, earth: 0x74463c, wall: 0x6d5360, rock: 0x5c4248, grass: 0.35 },
  hermit: { low: 0x6d6636, high: 0xcaa64a, leaf: 0xe9b04a, leaf2: 0xd98a3c, earth: 0x8c7468, wall: STONE, rock: 0x8d7a80, grass: 2.9 },
  perch: { low: 0x5f6a3a, high: 0xb9ad56, leaf: 0xd8452e, leaf2: 0xf09a3a, earth: 0x8c7468, wall: STONE, rock: 0x8d7a80, grass: 2.9 },
  shrine: { low: 0x4a4f86, high: 0x8f82b4, leaf: 0x4b4a7c, leaf2: 0x6f669c, earth: 0x8c7468, wall: STONE, rock: 0x7a7094, grass: 2.9 },
  lastlight: { low: 0x6b3f4d, high: 0xc67a55, leaf: 0xe2604a, leaf2: 0xf4a25a, earth: 0x8c7468, wall: STONE, rock: 0x8d6a68, grass: 2.9 },
};

/** Which way the light comes from up there, and what colour it is. */
const SUNWARD = new THREE.Vector3(-26, 17, -20).normalize();
const GLOW = new THREE.Color(0xffbe7a);
/** A maple from the vale is this much too tall for an isle, and this much too small to hang thirty lanterns in. */
const [ORCHARD, OLD] = [0.56, 1.5];

const pose = new THREE.Object3D();
const c1 = new THREE.Color();
const c2 = new THREE.Color();
const c3 = new THREE.Color();
const noise = (x: number, z: number) => 0.5 + 0.25 * Math.sin(x * 0.37 + Math.sin(z * 0.23) * 2) + 0.25 * Math.sin(z * 0.41 + Math.sin(x * 0.19) * 2.4);

/** What's nothing but masonry, and needn't be looked at again once that's standing. */
const PLAIN = new Set<Prop['kind']>(['rock', 'stone', 'pillar', 'wall', 'archway', 'tower', 'landing', 'skiff', 'barge', 'crate', 'sleeper', 'ribs']);

/** What the drawing needs to know about how things stand. */
export interface Standing { progress: Progress; rung: ReadonlySet<string> }

/** Everything you can see of the open world beyond the abbey floor. */
export class IslesView {
  readonly root = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly stone = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), { moss: 0.25 });
  private readonly glow = softDot();
  private readonly tufts: Array<{ mesh: THREE.InstancedMesh; isle: Isle }> = [];
  private readonly sails = new THREE.Group();
  private readonly bells = new Map<string, { mesh: THREE.Group; swing: number; lamp: THREE.Sprite }>();
  private readonly gongs = new Map<string, { mesh: THREE.Object3D; swing: number }>();
  private readonly chimes = new Map<string, { mesh: THREE.Mesh; lamp: THREE.Sprite; swing: number }>();
  private readonly pieces = new Map<string, THREE.Group>();
  private readonly beams = new Map<string, { mesh: THREE.Mesh; at: THREE.Vector3 }>();
  private readonly rings: THREE.Object3D[] = [];
  private readonly walls = new Map<string, THREE.Object3D>();
  private readonly spans = new Map<string, { mesh: THREE.Mesh; shown: number }>();
  private readonly fires: THREE.Mesh[] = [];
  /** Everything small that shines, and the cloth on everything parked, in one mesh each. */
  private readonly lights = new Masonry(12, 'isle lights');
  private readonly sheets = new Masonry(13, 'isle sheets');
  private readonly petals: THREE.BufferGeometry[] = [];
  private readonly hours = new Map<string, { mesh: THREE.Group; face: number; talk: number }>();
  private readonly blinkers: THREE.Sprite[] = [];
  private readonly dish = new THREE.Group();
  private readonly sky: SkyLife;
  /** The maples, drawn plainly and drawn well. */
  private readonly groves: Array<THREE.Group | undefined> = [];

  constructor(private readonly land: Isles) {
    const works = new Map<string, Masonry>();
    const workFor = (x: number, z: number) => {
      const id = land.isleAt(x, z, 4)?.id ?? 'air';
      if (!works.has(id)) works.set(id, new Masonry(id.length * 91 + 3, `isle works ${id}`));
      return works.get(id)!;
    };
    const grain = groundGrain();
    const grass = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, map: grain }), { all: Stuff.turf, much: 0.8 });
    const rock = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }), { all: Stuff.rock, moss: 0 });
    for (const i of ISLES) {
      if (i.id === 'abbey') continue;
      const top = new THREE.Mesh(once(`isle top ${i.id}`, () => this.topOf(i)), grass);
      top.receiveShadow = true;
      this.root.add(top, new THREE.Mesh(once(`isle under ${i.id}`, () => underOf(i)), rock));
      this.plant(i);
    }
    for (const p of land.props) this.furnish(p, 'ax' in p ? workFor((p.ax + p.bx) / 2, (p.az + p.bz) / 2) : workFor(p.x, p.z));
    for (const b of land.bridges) if (!b.light) buildBridge(works.get('air') ?? workFor(-999, -999), b, this.lights);
    const garden = new THREE.Mesh(once('isle garden', () => mergeGeometries(this.petals)), lush);
    garden.castShadow = true;
    this.root.add(garden);
    this.hangBells(workFor);
    this.layRings();
    this.driveStakes();
    for (const [, work] of works) {
      if (work.empty) continue;
      const m = new THREE.Mesh(work.build(), this.stone);
      m.castShadow = m.receiveShadow = true;
      this.root.add(m);
    }
    for (const [work, material] of [[this.lights, lit], [this.sheets, canvas]] as const) if (!work.empty) this.root.add(new THREE.Mesh(work.build(), material));
    this.lightThings();
    this.warmAir();
    this.wakeHours();
    this.sky = new SkyLife(land, this.stone, this.glow);
    this.root.add(this.sky.root);
  }

  /** The maples need painting, so they're planted here and not in the workshop. */
  quality(lush: boolean) {
    const k = +lush;
    this.root.add((this.groves[k] ??= this.grove(lush)));
    this.groves.forEach((g, i) => { if (g) g.visible = i === k; });
  }

  private grove(lush: boolean) {
    const group = new THREE.Group();
    const { parts, shade } = sapling('broad', lush);
    for (const i of ISLES) {
      const spots = this.land.props.flatMap((p) => ((p.kind !== 'tree' && p.kind !== 'oldtree') || this.land.isleAt(p.x, p.z) !== i ? []
        : p.kind === 'tree' && p.shape === 'blossom' ? [at(p.x, p.y - 0.15, p.z, p.turn, 0, p.size * ORCHARD)]
          : p.kind === 'oldtree' ? [at(p.x, p.y - 0.4, p.z, 0.7, 0, OLD)] : []));
      if (!spots.length) continue;
      parts.forEach(([g, material], n) => {
        const mesh = new THREE.InstancedMesh(g, material, spots.length);
        spots.forEach((m, k) => mesh.setMatrixAt(k, m));
        if (shade && n === 0) mesh.customDepthMaterial = shade;
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
      });
    }
    return group;
  }

  private lookAt(x: number, z: number) { return LOOKS[this.land.isleAt(x, z, 4)?.id ?? 'orchard'] ?? LOOKS.orchard; }

  // ---------- Ground

  private topOf(i: Isle) {
    const { land } = this;
    const look = LOOKS[i.id];
    const segs = Math.max(40, Math.round(i.r * 3.1));
    const rings = Math.max(8, Math.round(i.r * 1.05));
    const pos: number[] = [];
    const col: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const worn = land.paths.filter(([ax, az, bx, bz]) => Math.hypot((ax + bx) / 2 - i.x, (az + bz) / 2 - i.z) < i.r * 1.4);
    const circles = Object.values(RINGS).filter((r) => Math.hypot(r.x - i.x, r.z - i.z) < i.r);
    for (let n = 0; n <= rings + 1; n++) {
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const edge = rim(i, a);
        const lip = n > rings;
        const d = lip ? edge - 0.12 : edge * (n / rings);
        const x = i.x + Math.cos(a) * d;
        const z = i.z + Math.sin(a) * d;
        const h = land.heightOf(i, x, z) - (lip ? 0.75 : 0);
        pos.push(x, h, z);
        uv.push(x * 0.31, z * 0.31);
        // Light on the rises, dark in the dips, worn along the paths and bare at the edge.
        const rise = Math.max(0, Math.min(1, (h - i.y) / 4));
        c1.set(look.low).lerp(c2.set(look.high), Math.min(1, noise(x, z) * 0.75 + rise * 0.45));
        let bare = 0;
        for (const [ax, az, bx, bz] of worn) {
          bare = Math.max(bare, 1 - Math.max(0, distanceTo({ ax, az, bx, bz } as Solid, x, z) - 0.7) / 1.5);
        }
        for (const r of circles) bare = Math.max(bare, 1 - Math.max(0, Math.hypot(x - r.x, z - r.z) - r.r) / 1.8);
        bare = Math.max(bare, (1 - Math.max(0, edge - d) / 1.6) * 0.65);
        c1.lerp(c3.set(look.earth).lerp(c2, 0.25), Math.max(0, Math.min(1, bare)) * 0.8);
        if (lip) c1.multiplyScalar(0.55);
        col.push(c1.r, c1.g, c1.b);
        if (n <= rings && s < segs) {
          const q = n * (segs + 1) + s;
          index.push(q, q + 1, q + segs + 1, q + 1, q + segs + 2, q + segs + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }

  /** Where every tuft of grass on an isle stands, and which way it's turned. */
  private meadow(i: Isle) {
    const { land } = this;
    const rnd = seeded(Math.abs(Math.round(i.seed)) + 5);
    const spots: Array<[number, number, number]> = [];
    const want = Math.round(i.r * i.r * LOOKS[i.id].grass);
    for (let n = 0; n < want; n++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * (rim(i, a) - 0.4);
      const x = i.x + Math.cos(a) * d;
      const z = i.z + Math.sin(a) * d;
      // Growing in drifts looks more like a meadow than an even sprinkling.
      if (noise(x * 2.1, z * 2.1) < 0.18 + rnd() * 0.42) continue;
      if (Object.values(RINGS).some((r) => Math.hypot(x - r.x, z - r.z) < r.r + 0.3)) continue;
      if (land.paths.some(([ax, az, bx, bz]) => distanceTo({ ax, az, bx, bz } as Solid, x, z) < 1.2)) continue;
      spots.push([x, land.heightOf(i, x, z), z]);
    }
    const m = new THREE.Matrix4();
    const all = new Float32Array(spots.length * 16);
    spots.forEach(([x, y, z], n) => m.copy(at(x, y - 0.03, z, rnd() * 6.3, 0, 0.55 + rnd() * 0.7)).toArray(all, n * 16));
    return all;
  }

  /** Grass and flowers, swaying. Only drawn on isles near enough to see it. */
  private plant(i: Isle) {
    const { land } = this;
    const look = LOOKS[i.id];
    const material = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide, vertexColors: true });
    material.onBeforeCompile = (s) => {
      s.uniforms.time = this.time;
      s.vertexShader = `uniform float time;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 root = instanceMatrix[3].xz;
        float bend = position.y * position.y;
        transformed.x += bend * (sin(time * 1.9 + root.x * 0.35 + root.y * 0.21) * 0.35 + 0.18);
        transformed.z += bend * sin(time * 1.4 + root.y * 0.4) * 0.22;`);
    };
    const places = once(`isle meadow ${i.id}`, () => this.meadow(i));
    const mesh = new THREE.InstancedMesh(tuft(look.low, look.high, PALETTE[i.hue].tint), material, places.length / 16);
    mesh.instanceMatrix.array.set(places);
    mesh.receiveShadow = true;
    this.root.add(mesh);
    this.tufts.push({ mesh, isle: i });

    const trees = land.props.filter((p): p is Extract<Prop, { kind: 'tree' }> => p.kind === 'tree' && land.isleAt(p.x, p.z) === i);
    if (trees.length === 0 || trees[0].shape === 'blossom') return;
    // Two different trees, turned and sized at random, are enough for nobody to spot the repeats.
    for (const kind of [0, 1]) {
      const mine = trees.filter((_, n) => n % 2 === kind);
      if (!mine.length) continue;
      const glows = mine[0].shape === 'cap';
      const wood = new THREE.InstancedMesh(once(`isle tree ${i.id} ${kind}`, () => tree(mine[0].shape, look.leaf, look.leaf2, i.seed + kind * 13)), glows ? lush : this.stone, mine.length);
      mine.forEach((t, n) => wood.setMatrixAt(n, at(t.x, t.y - 0.1, t.z, t.turn, 0, t.size)));
      wood.castShadow = wood.receiveShadow = true;
      this.root.add(wood);
    }
  }

  // ---------- What stands on it

  private furnish(p: Prop, w: Masonry) {
    if (w.done && PLAIN.has(p.kind)) return;
    switch (p.kind) {
      case 'tree': return;
      case 'rock': {
        const sides = p.r > 2 ? 9 : 7;
        const g = new THREE.CylinderGeometry(p.r * 0.86, p.r * 1.06, p.h + 1.4, sides, p.h > 2 ? 3 : 1);
        const look = this.lookAt(p.x, p.z);
        w.add(g, c1.set(look.rock).lerp(c2.set(STONE), 0.25).getHex(), at(p.x, p.y + (p.h - 1.4) / 2, p.z, p.seed), 0, 0.14);
        // A cap of moss where the ground would be, so it's plain you can stand there.
        w.add(new THREE.CylinderGeometry(p.r * 0.84, p.r * 0.9, 0.14, sides), c1.set(look.high).lerp(c2.set(look.low), 0.35).getHex(), at(p.x, p.y + p.h - 0.06, p.z, p.seed));
        return;
      }
      case 'stone': {
        w.add(new THREE.CylinderGeometry(p.r, p.r * 0.94, 0.5, 11), STONE, at(p.x, p.y - 0.25, p.z, p.seed), 0.04);
        w.add(new THREE.CylinderGeometry(p.r * 0.93, p.r * 0.25, p.r * 1.5 + 0.8, 9, 3), DARK_STONE, at(p.x, p.y - 0.5 - (p.r * 1.5 + 0.8) / 2, p.z, p.seed), p.r * 0.13);
        return;
      }
      case 'pillar': {
        const broken = p.h < 4.4;
        const stone = this.lookAt(p.x, p.z).wall;
        const core = c1.set(stone).lerp(c2.set(DARK_STONE), 0.6).getHex();
        w.post(0.72, 0.66, 0.4, 8, p.x, p.y - 0.1, p.z, stone);
        w.post(0.36, 0.36, p.h - 0.3, 8, p.x, p.y + 0.2, p.z, core);
        for (let n = 0; n < 4; n++) {
          const a = n * (Math.PI / 2) + 0.4;
          const short = broken ? ((n * 37 + p.x * 3) % 5) * 0.09 : 0;
          w.post(0.2, 0.2, Math.max(0.5, p.h - 0.3 - short), 6, p.x + Math.cos(a) * 0.34, p.y + 0.2, p.z + Math.sin(a) * 0.34, stone);
        }
        if (!broken) w.post(0.5, 0.68, 0.36, 8, p.x, p.y + p.h - 0.36, p.z, stone);
        return;
      }
      case 'wall': return this.buildWall(p, w);
      case 'archway': {
        const m = at(p.x, p.y - 0.4, p.z, p.turn);
        w.add(lancetFrame(p.w - 0.7, p.h + 0.2, 0.5, 0.75), this.lookAt(p.x, p.z).wall, m, 0, 0.06);
        w.add(new THREE.BoxGeometry(p.w + 0.7, 0.9, 1.15), DARK_STONE, m);
        const wide = p.w - 0.7;
        w.add(new THREE.BoxGeometry(wide, 0.16, 0.2), WOOD, m.clone().multiply(at(0, p.h + 0.2 - wide * 0.95, 0)));
        banner(w, wide * 0.62, (p.h - wide * 0.95) * 0.82, PALETTE[p.hue].tint, m.clone().multiply(at(0, p.h + 0.1 - wide * 0.95, 0)));
        return;
      }
      case 'tower': {
        // An engine as tall as a house, standing on its bell where it landed.
        const bell = [[1.12, -0.6], [1.06, 0.4], [0.86, 1.5], [0.66, 2.3], [0.74, 2.5]].map(([r, y]) => new THREE.Vector2(r * p.r, y));
        w.add(new THREE.LatheGeometry(bell, 12), 0x4c4048, at(p.x, p.y, p.z, p.x), 0.05);
        w.post(p.r * 0.78, p.r * 0.92, 1.6, 12, p.x, p.y + 2.4, p.z, IRON);
        w.post(p.r * 0.94, p.r * 0.98, p.h - 4.5, 12, p.x, p.y + 4, p.z, 0xa0938c);
        w.post(p.r * 1.04, p.r, 0.5, 12, p.x, p.y + p.h - 0.5, p.z, IRON);
        for (let n = 0; n < 6; n++) {
          const a = (n / 6) * Math.PI * 2 + 0.2;
          const [x, z] = [Math.cos(a), Math.sin(a)];
          w.add(rod([p.x + x * p.r * 0.96, p.y + 2.6, p.z + z * p.r * 0.96], [p.x + x * p.r * 1.03, p.y + p.h - 0.6, p.z + z * p.r * 1.03], 0.13), n % 3 ? BRASS : 0x7c3a3c);
        }
        for (const y of [4.6, 6.2]) w.post(p.r * 1.02, p.r * 1.02, 0.18, 12, p.x, p.y + y, p.z, 0x7c3a3c);
        return;
      }
      case 'mill': {
        w.post(p.r * 1.02, p.r * 0.72, p.h, 10, p.x, p.y - 0.2, p.z, 0xc9bda8);
        w.post(p.r * 1.12, p.r * 1.06, 1, 10, p.x, p.y - 0.4, p.z, DARK_STONE);
        w.post(p.r * 0.95, 0.15, 3.2, 10, p.x, p.y + p.h - 0.3, p.z, 0x6b4757);
        w.box(1.9, 2.8, 0.4, p.x - p.r * 0.98, p.y + 1.2, p.z, WOOD, Math.PI / 2);
        this.sails.position.set(p.x - p.r * 0.86, p.y + p.h - 0.9, p.z);
        this.sails.rotation.y = -Math.PI / 2;
        buildSails(this.sails, this.stone);
        this.root.add(this.sails);
        return;
      }
      case 'oldtree': return this.lanternTree(p, w);
      case 'bellhouse': {
        w.post(p.r * 1.1, p.r * 0.96, 9.2, 8, p.x, p.y - 0.6, p.z, 0xa9a4ba, 0, 0.39);
        w.post(p.r * 1.12, p.r * 1.12, 0.4, 8, p.x, p.y + 8.5, p.z, STONE, 0, 0.39);
        for (let n = 0; n < 8; n++) {
          const a = (n / 8) * Math.PI * 2;
          w.post(0.34, 0.34, 4.2, 6, p.x + Math.cos(a) * p.r * 0.86, p.y + 8.8, p.z + Math.sin(a) * p.r * 0.86, STONE);
        }
        w.post(p.r, p.r, 1.1, 8, p.x, p.y + p.h - 1.1, p.z, 0xa9a4ba, 0, 0.39);
        const bell = new THREE.Mesh(bellGeometry(), bronze);
        bell.position.set(p.x, p.y + 12.9, p.z);
        bell.scale.setScalar(3.1);
        this.root.add(bell);
        for (let n = 0; n < 4; n++) {
          const a = (n / 4) * Math.PI * 2;
          const m = at(p.x + Math.sin(a) * (p.r * 0.96 + 0.06), p.y + 3, p.z + Math.cos(a) * (p.r * 0.96 + 0.06), a);
          w.add(lancetFrame(1.5, 4.2, 0.16, 0.24), STONE, m);
          louvre(w, 1.5, 4.2, 0x6d6a86, m);
        }
        return;
      }
      case 'cage': {
        // A stone hearth as wide as a house, and on it a barrel of iron with a fire inside: the Beacon again, a good deal smaller.
        const [cx, cy, cz] = [p.x, p.y + 4.4, p.z];
        w.add(new THREE.BoxGeometry(14, 2.2, 3.4, 5, 1, 2), 0x6d5360, at(cx, p.y + 0.3, cz), 0.05);
        w.add(new THREE.BoxGeometry(11, 1.5, 2.8, 4, 1, 2), 0x7a5d66, at(cx, p.y + 2.15, cz), 0.04);
        w.post(3.1, 2.5, 1.4, 10, cx, p.y + 2.9, cz, 0x5d4757);
        for (const side of [-1, 1]) {
          w.post(1.1, 0.85, 7.4, 7, cx + side * 6.3, p.y - 0.8, cz, 0x5d4757);
          w.post(1.05, 1.05, 0.4, 7, cx + side * 6.3, p.y + 6.6, cz, 0x7a5d66);
          w.post(0.75, 0.05, 2.2, 7, cx + side * 6.3, p.y + 7, cz, 0x47384c);
          w.add(rod([cx + side * 5.7, p.y + 5.9, cz], [cx + side * 3.5, cy + 3.6, cz], 0.16, 0.12), IRON);
        }
        const belly: [r: number, y: number][] = [[1.7, 0], [2.9, 1.5], [3.6, 3.6], [3.4, 5.8], [2.4, 7.7], [1, 9]];
        for (let n = 0; n < 12; n++) {
          const a = (n / 12) * Math.PI * 2;
          for (let k = 1; k < belly.length; k++) {
            const [[r0, y0], [r1, y1]] = [belly[k - 1], belly[k]];
            w.add(rod([cx + Math.cos(a) * r0, cy + y0, cz + Math.sin(a) * r0], [cx + Math.cos(a) * r1, cy + y1, cz + Math.sin(a) * r1], 0.13, 0.13), n % 4 ? IRON : BRASS);
          }
        }
        for (const [r, y] of [belly[1], belly[2], belly[4]]) w.add(new THREE.TorusGeometry(r, 0.15, 5, 24).rotateX(Math.PI / 2), IRON, at(cx, cy + y, cz));
        w.add(new THREE.ConeGeometry(1.5, 1.5, 8), IRON, at(cx, cy + 9.5, cz));
        w.add(new THREE.TorusGeometry(0.5, 0.12, 5, 14), BRASS, at(cx, cy + 10.6, cz));
        for (let n = 0; n < 14; n++) this.lights.add(new THREE.IcosahedronGeometry(0.62, 0), n % 3 ? 0xd8480f : 0xff7a2a, at(cx + Math.cos(n * 2.4) * 0.38 * Math.sqrt(n), cy + 0.55 + (n % 3) * 0.3, cz + Math.sin(n * 2.4) * 0.38 * Math.sqrt(n), n));
        for (const [x, z, k] of [[0, 0, 4.4], [0.9, 0.5, 2.9], [-0.9, -0.4, 3.2], [0.1, -0.9, 2.5], [-0.3, 0.9, 2.6]]) {
          const fire = new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.3, 7, 3).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
          const flame = new THREE.Group();
          flame.position.set(cx + x, cy + 0.9, cz + z);
          flame.scale.setScalar(k);
          flame.add(fire);
          this.fires.push(fire);
          this.root.add(flame);
        }
        this.root.add(this.lamp(cx, cy + 3, cz, 0xff7a30, 15, 0.5));
        return;
      }
      case 'flower': {
        w.post(0.16, 0.09, p.h, 6, p.x, p.y - 0.1, p.z, 0x3c3a5a);
        for (let n = 0; n < 2; n++) w.add(new THREE.ConeGeometry(0.3, 1.5, 4), 0x45507c, at(p.x + (n ? 0.35 : -0.35), p.y + p.h * 0.3 + n, p.z, p.turn, 0, [1, 1, 0.25], n ? -1 : 1));
        pose.position.set(p.x, p.y + p.h - 0.1, p.z);
        pose.rotation.set(0.32, p.turn, 0);
        pose.scale.setScalar(0.75 + p.h * 0.09);
        pose.updateMatrix();
        this.petals.push(petalsOf(PALETTE[p.hue].tint, PALETTE[(p.hue + 3) % 6].tint).applyMatrix4(pose.matrix));
        return;
      }
      case 'brazier': {
        w.post(0.12, 0.12, 0.8, 5, p.x, p.y, p.z, 0x35304a);
        w.post(0.2, 0.52, 0.45, 8, p.x, p.y + 0.75, p.z, 0x35304a);
        const fire = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.15, 7, 3).translate(0, 0.55, 0), new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
        fire.position.set(p.x, p.y + 1.1, p.z);
        this.fires.push(fire);
        this.root.add(fire, this.lamp(p.x, p.y + 1.5, p.z, 0xff7a30, 2.6, 0.5));
        return;
      }
      case 'landing': return this.landing(p, w);
      case 'skiff':
      case 'barge': {
        const m = new Model(p.x * 3 + p.z);
        const place = at(p.x, p.y, p.z, p.turn, 0, p.size);
        if (p.kind === 'skiff') skiff(m, p.hue, place); else barge(m, p.hue, place);
        w.take(m.body);
        this.sheets.take(m.cloth);
        this.lights.take(m.light);
        return;
      }
      case 'crate': {
        const color = [0x8a6f5c, 0x6d7c80, 0x9a6a4c][Math.abs(Math.round(p.x * 7)) % 3];
        w.box(p.size, p.size, p.size, p.x, p.y + p.size / 2, p.z, color, p.turn);
        for (const y of [0.04, 0.96]) w.box(p.size * 1.05, p.size * 0.09, p.size * 1.05, p.x, p.y + p.size * y, p.z, IRON, p.turn);
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) w.add(new THREE.BoxGeometry(p.size * 0.1, p.size, p.size * 0.1), IRON, at(p.x, p.y + p.size / 2, p.z, p.turn).multiply(at(sx * p.size * 0.48, 0, sz * p.size * 0.48)));
        return;
      }
      case 'lamp': {
        w.post(0.2, 0.14, 0.3, 6, p.x, p.y, p.z, IRON);
        w.post(0.07, 0.05, p.h - 0.4, 6, p.x, p.y, p.z, IRON);
        w.post(0.24, 0.04, 0.26, 6, p.x, p.y + p.h - 0.02, p.z, BRASS);
        this.lights.post(0.13, 0.17, 0.42, 6, p.x, p.y + p.h - 0.44, p.z, 0xffd08a);
        this.root.add(this.lamp(p.x, p.y + p.h - 0.2, p.z, 0xffb45a, 3, 0.4));
        return;
      }
      case 'mast': {
        for (let n = 0; n < 3; n++) {
          const a = (n / 3) * Math.PI * 2;
          w.add(rod([p.x + Math.cos(a) * 0.75, p.y - 0.2, p.z + Math.sin(a) * 0.75], [p.x + Math.cos(a) * 0.12, p.y + p.h, p.z + Math.sin(a) * 0.12], 0.08, 0.05), IRON);
        }
        for (let y = 1.2; y < p.h - 1; y += 1.5) w.add(new THREE.TorusGeometry(0.72 * (1 - y / p.h) + 0.14, 0.045, 5, 9).rotateX(Math.PI / 2), BRASS, at(p.x, p.y + y, p.z));
        for (const [y, long, turn] of [[p.h * 0.62, 3.4, 0.4], [p.h * 0.8, 2.6, 1.7], [p.h * 0.93, 1.7, 2.8]]) {
          w.box(long, 0.1, 0.1, p.x, p.y + y, p.z, IRON, turn);
          for (const s of [-1, 1]) this.lights.add(new THREE.OctahedronGeometry(0.13), s < 0 ? 0xff5a5a : 0x7affb0, at(p.x + Math.cos(turn) * s * long * 0.5, p.y + y - 0.16, p.z - Math.sin(turn) * s * long * 0.5));
        }
        const top = this.lamp(p.x, p.y + p.h + 0.3, p.z, 0xff4a3c, 5, 0.8);
        this.blinkers.push(top);
        this.root.add(top);
        return;
      }
      case 'dish': return this.buildDish(p, w);
      case 'sleeper': {
        const m = new Model(77);
        // Sunk to the knees, and leaning a little on his lantern.
        hour(m, Hue.sapphire, at(p.x, p.y - 6.2, p.z, p.turn, -0.06, 7, 0.09), true);
        w.take(m.body);
        this.lights.take(m.light);
        return;
      }
      case 'crucible': return this.buildCrucible(p, w);
      case 'ribs': return this.buildRibs(p, w);
    }
  }

  private landing(p: { x: number; y: number; z: number; r: number }, w: Masonry) {
    w.post(p.r + 0.12, p.r, 1.2, 24, p.x, p.y - 1.2, p.z, 0x5d5a70);
    const flat = (r0: number, r1: number, color: number, from = 0, much = Math.PI * 2, up = 0.02) =>
      w.add(new THREE.RingGeometry(r0, r1, Math.max(3, Math.round(much * 6)), 1, from, much).rotateX(-Math.PI / 2), color, at(p.x, p.y + up, p.z), 0, 0.05);
    flat(p.r * 0.8, p.r * 0.86, 0xe8d9bd);
    for (let n = 0; n < 8; n++) flat(p.r * 0.88, p.r * 0.98, n % 2 ? 0xd8902e : 0x3a3850, (n / 8) * Math.PI * 2, Math.PI / 4 - 0.03);
    flat(p.r * 0.3, p.r * 0.35, 0xe8d9bd);
    for (let n = 0; n < 4; n++) flat(p.r * 0.35, p.r * 0.8, 0x7a768c, (n / 4) * Math.PI * 2 + 0.06, Math.PI / 2 - 0.12, 0.01);
    for (let n = 0; n < 8; n++) {
      const a = ((n + 0.5) / 8) * Math.PI * 2;
      this.lights.box(0.24, 0.1, 0.24, p.x + Math.cos(a) * p.r * 0.93, p.y + 0.06, p.z + Math.sin(a) * p.r * 0.93, n % 2 ? 0x8ad0ff : 0xffc070, -a);
    }
  }

  /** The belfry's ear: a great bowl of beaten bronze. */
  private buildDish(p: { x: number; y: number; z: number }, w: Masonry) {
    w.post(1.1, 0.8, 0.8, 8, p.x, p.y - 0.2, p.z, STONE);
    w.post(0.5, 0.36, 2.9, 8, p.x, p.y + 0.5, p.z, IRON);
    w.post(0.62, 0.62, 0.3, 8, p.x, p.y + 3.1, p.z, BRASS);
    const R = 5;
    const bowl = new THREE.RingGeometry(0.02, R, 40, 7);
    const v = bowl.attributes.position;
    for (let n = 0; n < v.count; n++) v.setZ(n, (v.getX(n) ** 2 + v.getY(n) ** 2) * 0.062);
    const face = new THREE.MeshStandardMaterial({ color: 0xb98652, metalness: 0.5, roughness: 0.55, side: THREE.DoubleSide, flatShading: true, emissive: 0x3a2412, emissiveIntensity: 0.6 });
    const frame = new Masonry(21);
    for (let n = 0; n < 12; n++) {
      const a = (n / 12) * Math.PI * 2;
      const on = (r: number): [number, number, number] => [Math.cos(a) * r, Math.sin(a) * r, r * r * 0.062 - 0.06];
      for (const [r0, r1] of [[0, 1.7], [1.7, 3.4], [3.4, R]]) frame.add(rod(on(r0), on(r1), 0.07), IRON);
    }
    frame.add(new THREE.TorusGeometry(R, 0.13, 6, 40), BRASS, at(0, 0, R * R * 0.062));
    for (let n = 0; n < 3; n++) {
      const a = (n / 3) * Math.PI * 2 + 0.5;
      frame.add(rod([Math.cos(a) * 3.4, Math.sin(a) * 3.4, 0.72], [0, 0, 4.2], 0.05), IRON);
    }
    frame.add(new THREE.OctahedronGeometry(0.34), BRASS, at(0, 0, 4.2));
    const bones = new THREE.Mesh(frame.build(), this.stone);
    bones.castShadow = true;
    const ear = new THREE.Group();
    ear.add(new THREE.Mesh(bowl, face), bones);
    ear.rotation.x = -0.72;
    ear.position.z = 0.4;
    this.dish.add(ear);
    this.dish.position.set(p.x, p.y + 3.5, p.z);
    this.root.add(this.dish, this.lamp(p.x, p.y + 6.5, p.z, 0x9fc4ff, 7, 0.22));
  }

  /** Corvin's furnace, and the river that runs out of it and off the side of the isle. */
  private buildCrucible(p: Extract<Prop, { kind: 'crucible' }>, w: Masonry) {
    const iron = 0x3b3442;
    const pot = [[0.2, 0.7], [1.2, 0.85], [1.75, 1.7], [1.8, 2.9], [2.05, 3.1], [2.05, 3.5], [1.6, 3.5], [1.5, 2.8]].map(([r, y]) => new THREE.Vector2(r, y));
    w.add(new THREE.LatheGeometry(pot, 14), iron, at(p.x, p.y, p.z));
    for (let n = 0; n < 4; n++) {
      const a = (n / 4) * Math.PI * 2 + 0.7;
      w.add(rod([p.x + Math.cos(a) * 2.3, p.y - 0.2, p.z + Math.sin(a) * 2.3], [p.x + Math.cos(a) * 1.7, p.y + 2.6, p.z + Math.sin(a) * 1.7], 0.2, 0.15), IRON);
    }
    for (const y of [1.75, 2.9]) w.add(new THREE.TorusGeometry(1.84, 0.09, 6, 20).rotateX(Math.PI / 2), BRASS, at(p.x, p.y + y, p.z));
    const melt = new THREE.ShaderMaterial({
      uniforms: { time: this.time }, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float time; varying vec2 u;
        void main(){
          float run = u.y - time * 0.55;
          float skin = sin(run * 5.0 + sin(u.x * 5.0 + run * 2.0) * 1.4) * 0.5 + 0.5;
          float fine = sin(run * 13.0 + u.x * 9.0) * 0.5 + 0.5;
          float side = smoothstep(0.0, 0.3, u.x) * smoothstep(1.0, 0.7, u.x);
          vec3 c = mix(vec3(0.55, 0.05, 0.02), mix(vec3(1.5, 0.36, 0.06), vec3(1.9, 1.15, 0.45), skin * 0.7 + fine * 0.2), 0.25 + side * 0.75);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const top = new THREE.Mesh(new THREE.CircleGeometry(1.56, 24).rotateX(-Math.PI / 2), melt);
    top.position.set(p.x, p.y + 3.15, p.z);
    // From the lip to the ground, along it, and over the edge.
    const [dx, dz] = [p.toX - p.x, p.toZ - p.z];
    const long = Math.hypot(dx, dz);
    const [ux, uz] = [dx / long, dz / long];
    const line: Array<[number, number, number]> = [];
    const go = (d: number, y: number) => line.push([p.x + ux * d, y, p.z + uz * d]);
    go(1.9, p.y + 3.42);
    go(2.35, p.y + 3.2);
    go(2.6, p.y + 1.6);
    let d = 2.75;
    for (; d < 40 && this.land.isleAt(p.x + ux * d, p.z + uz * d); d += 0.5) go(d, this.land.floor(p.x + ux * d, p.z + uz * d) + 0.06);
    const edge = line.at(-1)![1];
    for (const [out, down] of [[0.2, 0.2], [0.7, 1.4], [1, 4], [1.2, 9], [1.3, 17], [1.35, 30]]) go(d + out, edge - down);
    const pos: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    let run = 0;
    line.forEach(([x, y, z], n) => {
      if (n) run += Math.hypot(x - line[n - 1][0], y - line[n - 1][1], z - line[n - 1][2]);
      const half = n < 3 ? 0.42 : 0.62;
      pos.push(x - uz * half, y, z + ux * half, x + uz * half, y, z - ux * half);
      uv.push(0, run * 0.4, 1, run * 0.4);
      if (n) index.push(n * 2 - 2, n * 2 - 1, n * 2, n * 2 - 1, n * 2 + 1, n * 2);
    });
    const river = new THREE.BufferGeometry();
    river.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    river.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    river.setIndex(index);
    this.root.add(top, new THREE.Mesh(river, melt), this.lamp(p.x, p.y + 4, p.z, 0xff7a30, 9, 0.5), this.lamp(p.x + ux * d, edge, p.z + uz * d, 0xff6a28, 6, 0.4));
    const rnd = seeded(31);
    for (let n = 3.2; n < d - 0.4; n += 0.62) {
      for (const s of [-1, 1]) {
        const [x, z] = [p.x + ux * n - uz * s * 0.85, p.z + uz * n + ux * s * 0.85];
        w.add(new THREE.IcosahedronGeometry(0.26 + rnd() * 0.16, 0), 0x463842, at(x, this.land.floor(x, z) + 0.05, z, rnd() * 6), 0.06);
      }
    }
  }

  /** The bones of the fallen ship, standing over what's left of her hull. */
  private buildRibs(p: Extract<Prop, { kind: 'ribs' }>, w: Masonry) {
    const along = (t: number, inset: number): [number, number] => {
      const left = t <= 0.5;
      const k = left ? t * 2 : (1 - t) * 2;
      const x = ((1 - Math.cos(k * 1.2)) / (1 - Math.cos(1.2))) * (p.w / 2 - inset) + inset;
      return [(left ? x : p.w - x) - p.w / 2, (Math.sin(k * 1.2) / Math.sin(1.2)) * (p.h - inset * 1.3)];
    };
    const rib = (from: number, to: number) => {
      const s = new THREE.Shape();
      const n = 14;
      for (let k = 0; k <= n; k++) { const q = along(from + ((to - from) * k) / n, 0); if (k) s.lineTo(...q); else s.moveTo(...q); }
      for (let k = n; k >= 0; k--) s.lineTo(...along(from + ((to - from) * k) / n, 0.95));
      s.closePath();
      return new THREE.ExtrudeGeometry(s, { depth: 0.6, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -0.3);
    };
    // Nothing between the third and fourth: that's where she broke, and it's the way in from the west.
    const rows: Array<[number, Array<[number, number]>]> = [[0.02, [[0, 1]]], [0.13, [[0, 1]]], [0.25, [[0, 0.46], [0.74, 1]]], [0.7, [[0, 0.3], [0.62, 1]]], [0.83, [[0, 1]]], [0.985, [[0, 1]]]];
    for (const [t, parts] of rows) for (const [from, to] of parts) w.add(rib(from, to), t < 0.5 ? 0x4b4250 : 0x54434a, at(p.x, p.y - 0.4, p.z + p.long * t), 0.05);
    // Long timbers and a few plates still hanging on between them.
    const rnd = seeded(52);
    for (const [a, b] of [[0.02, 0.25], [0.7, 0.985]]) {
      for (const t of [0.16, 0.28, 0.4, 0.5, 0.6, 0.72, 0.84]) {
        if ((a < 0.5 && t > 0.45 && t < 0.75) && b > 0.2 && t !== 0.5) continue;
        const [x, y] = along(t, 0.3);
        w.add(rod([p.x + x, p.y - 0.4 + y, p.z + p.long * a], [p.x + x, p.y - 0.4 + y, p.z + p.long * (t === 0.5 && a < 0.5 ? 0.15 : b)], 0.16), IRON);
      }
      for (let t = 0.1; t < 0.94; t += 0.055) {
        for (let k = 0; k < 4; k++) {
          if (rnd() < 0.56) continue;
          const [x0, y0] = along(t, 0.1);
          const [x1, y1] = along(t + 0.05, 0.1);
          const z = p.z + p.long * (a + ((b - a) * (k + 0.5)) / 4);
          const m = at(p.x + (x0 + x1) / 2, p.y - 0.4 + (y0 + y1) / 2, z, 0, 0, 1, Math.atan2(y1 - y0, x1 - x0));
          w.add(new THREE.BoxGeometry(Math.hypot(x1 - x0, y1 - y0) * 0.97, 0.13, ((b - a) * p.long) / 4 - 0.12), rnd() < 0.18 ? 0x7c3a3c : rnd() < 0.5 ? HULL : 0x94877f, m, 0.05);
        }
      }
    }
  }

  /** Plates riveted between posts: a wall that used to be the side of a ship. */
  private buildHull(p: Extract<Prop, { kind: 'wall' }>, w: Masonry) {
    const [dx, dz] = [p.bx - p.ax, p.bz - p.az];
    const long = Math.hypot(dx, dz);
    const turn = -Math.atan2(dz, dx);
    const rnd = seeded(Math.abs(Math.round(p.seed)) + 4);
    const n = Math.max(1, Math.round(long / 2.6));
    for (let k = 0; k <= n; k++) {
      const [x, z] = [p.ax + (dx * k) / n, p.az + (dz * k) / n];
      const tall = p.h + 0.4 + rnd() * 1.4;
      w.box(0.34, tall + 1, 1, x, p.y - 1 + (tall + 1) / 2, z, IRON, turn);
      if (k === n) continue;
      const [mx, mz] = [x + dx / n / 2, z + dz / n / 2];
      const wide = long / n - 0.3;
      let y = -1;
      for (const h of [2.1, 1.5, 1.4, 1.3]) {
        const torn = y + h > p.h - 0.9;
        const tilt = torn ? (rnd() - 0.5) * 0.34 : (rnd() - 0.5) * 0.03;
        const color = Math.abs(y - 1.1) < 0.2 ? 0x7c3a3c : rnd() < 0.4 ? 0x94877f : LOOKS.keep.wall;
        w.add(new THREE.BoxGeometry(wide, h - 0.06, 0.62), color, at(mx, p.y + y + h / 2, mz, turn, tilt), 0, 0.09);
        y += h;
      }
      // Portholes, dark.
      if (k % 2) w.add(new THREE.TorusGeometry(0.34, 0.07, 5, 14), BRASS, at(mx, p.y + 1.95, mz, turn).multiply(at(0, 0, 0.32)));
      if (k % 2) w.add(new THREE.CylinderGeometry(0.3, 0.3, 0.7, 12).rotateX(Math.PI / 2), 0x1f1b2c, at(mx, p.y + 1.95, mz, turn));
    }
  }

  /** The eight of them, wherever they've ended up. */
  private wakeHours() {
    for (const h of HOURS) {
      const m = new Model(h.name.length * 5);
      hour(m, h.hue);
      const mesh = new THREE.Group();
      const body = new THREE.Mesh(m.body.build(), this.stone);
      body.castShadow = body.receiveShadow = true;
      const lamp = this.lamp(0, 2.05, 0.38, 0xffb45a, 2.2, 0.5);
      mesh.add(body, new THREE.Mesh(m.light.build(), lit), lamp);
      mesh.position.set(h.x, this.land.hourAt(h), h.z);
      const home = ISLES.find((i) => i.id === h.isle)!;
      const face = Math.atan2(home.x - h.x, home.z - h.z);
      mesh.rotation.y = face;
      this.root.add(mesh);
      this.hours.set(h.id, { mesh, face, talk: 0 });
    }
  }
  /** One of them says something: it nods along to its own words. */
  speak(id: string) { const h = this.hours.get(id); if (h) h.talk = 1; }

  private buildWall(p: Extract<Prop, { kind: 'wall' }>, w: Masonry) {
    if (this.land.isleAt(p.ax, p.az, 3)?.id === 'keep') return this.buildHull(p, w);
    const stone = this.lookAt(p.ax, p.az).wall;
    const dx = p.bx - p.ax;
    const dz = p.bz - p.az;
    const long = Math.hypot(dx, dz) + 0.7;
    const turn = -Math.atan2(dz, dx);
    const rnd = seeded(Math.abs(Math.round(p.seed)) + 2);
    const n = Math.max(1, Math.round(long / 1.7));
    const step = long / n;
    let missing = 0;
    // Rubble in the middle, so that no sky shows between the courses.
    w.box(long - 0.3, p.h * 0.66 + 0.9, 0.5, (p.ax + p.bx) / 2, p.y - 1 + (p.h * 0.66 + 0.9) / 2, (p.az + p.bz) / 2, c1.set(stone).multiplyScalar(0.6).getHex(), turn);
    for (let k = 0; k < n; k++) {
      const t = ((k + 0.5) * step - 0.35) / (long - 0.7);
      const x = p.ax + dx * t;
      const z = p.az + dz * t;
      // Ragged along the top, but never so low that it looks like a way over.
      missing = Math.max(0, Math.min(0.32, missing + (rnd() - 0.5) * 0.3));
      const h = p.h * (1 - missing) + 1;
      for (let y = 0; y < h; y += 1.05) {
        const tall = Math.min(1.02, h - y);
        w.box(step * 0.985, tall, 0.8 + (y < 1 ? 0.12 : 0), x, p.y - 1 + y + tall / 2, z, rnd() < 0.3 ? c1.set(stone).multiplyScalar(0.88).getHex() : stone, turn);
      }
    }
  }

  private lanternTree(p: { x: number; y: number; z: number; h: number }, w: Masonry) {
    const rnd = seeded(400);
    w.post(1.55, 0.95, 5, 9, p.x, p.y - 0.5, p.z, 0x5b4340, 0.1);
    w.post(0.95, 0.6, 5, 8, p.x, p.y + 4.3, p.z, 0x5b4340, 0.09);
    for (let n = 0; n < 6; n++) {
      const a = (n / 6) * Math.PI * 2;
      w.add(new THREE.ConeGeometry(0.55, 2.4, 5), 0x5b4340, at(p.x + Math.cos(a) * 1.5, p.y + 0.2, p.z + Math.sin(a) * 1.5, -a, 0, 1, 1.05));
    }
    for (let n = 0; n < 9; n++) {
      const a = (n / 9) * Math.PI * 2 + rnd() * 0.4;
      const d = 3.6 + rnd() * 2.2;
      const y = 8 + rnd() * 3;
      const from = new THREE.Vector3(p.x, p.y + 5.5 + rnd() * 2, p.z);
      const to = new THREE.Vector3(p.x + Math.cos(a) * d, p.y + y - 0.6, p.z + Math.sin(a) * d);
      const dir = to.clone().sub(from);
      const m = new THREE.Matrix4().compose(from.clone().lerp(to, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()), new THREE.Vector3(1, 1, 1));
      w.add(new THREE.CylinderGeometry(0.16, 0.42, dir.length(), 6), 0x5b4340, m);
    }
    // The lanterns, which is what you see from the abbey.
    const lanterns = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.2, 0.46, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc56b).multiplyScalar(1.6) }), 30);
    for (let n = 0; n < 30; n++) {
      const a = rnd() * Math.PI * 2;
      const d = 2 + rnd() * 5;
      const y = 3.6 + rnd() * 4;
      const x = p.x + Math.cos(a) * d;
      const z = p.z + Math.sin(a) * d;
      lanterns.setMatrixAt(n, at(x, p.y + y, z, a, 0, 0.8 + rnd() * 0.7));
      w.box(0.025, 8.5 - y, 0.025, x, p.y + y + (8.5 - y) / 2, z, 0x3a2f3a);
      if (n % 3 === 0) this.root.add(this.lamp(x, p.y + y, z, 0xffa94a, 2.8, 0.45));
    }
    this.root.add(lanterns);
  }

  private hangBells(workFor: (x: number, z: number) => Masonry) {
    for (const b of BELLS) {
      const y = this.land.floor(b.x, b.z);
      const w = workFor(b.x, b.z);
      const across = (d: number, up: number, forward = 0) => at(b.x + Math.cos(b.turn) * d + Math.sin(b.turn) * forward, y + up, b.z - Math.sin(b.turn) * d + Math.cos(b.turn) * forward, b.turn);
      for (const s of [-1, 1]) {
        w.add(new THREE.BoxGeometry(0.24, 2.9, 0.26), WOOD, across(s * 0.95, 1.35));
        w.add(new THREE.BoxGeometry(0.5, 0.35, 0.9), STONE, across(s * 0.95, 0.1));
      }
      w.add(new THREE.BoxGeometry(2.6, 0.24, 0.32), WOOD, across(0, 2.85));
      for (const s of [-1, 1]) w.add(new THREE.BoxGeometry(1.75, 0.1, 1.05), 0x5e4a6e, across(s * 0.68, 3.22).multiply(new THREE.Matrix4().makeRotationZ(-s * 0.5)));
      const hang = new THREE.Group();
      hang.position.set(b.x, y + 2.72, b.z);
      hang.rotation.y = b.turn;
      const bell = new THREE.Mesh(bellGeometry(), bronze);
      bell.castShadow = true;
      hang.add(bell);
      const lamp = this.lamp(b.x, y + 1.9, b.z, DAWN, 3.4, 0.5);
      this.root.add(hang, lamp);
      this.bells.set(b.id, { mesh: hang, swing: 0, lamp });
    }
    for (const g of GONGS) {
      const y = this.land.floor(g.x, g.z);
      const w = workFor(g.x, g.z);
      for (const s of [-1, 1]) w.post(0.15, 0.12, 2.9, 6, g.x + Math.cos(g.turn) * s * 1.05, y - 0.1, g.z - Math.sin(g.turn) * s * 1.05, 0x6b2f3c);
      w.box(2.7, 0.2, 0.24, g.x, y + 2.8, g.z, 0x6b2f3c, g.turn);
      const hang = new THREE.Group();
      hang.position.set(g.x, y + 2.7, g.z);
      hang.rotation.y = g.turn;
      const disc = new THREE.Mesh(gongGeometry(), new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.75, roughness: 0.32, emissive: 0x6a3a10, emissiveIntensity: 0.5 }));
      disc.position.y = -1.25;
      disc.castShadow = true;
      hang.add(disc);
      this.root.add(hang);
      this.gongs.set(g.id, { mesh: hang, swing: 0 });
    }
  }

  private layRings() {
    const map = ringStones();
    const m = new THREE.MeshStandardMaterial({ map, roughness: 0.92, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    for (const r of Object.values(RINGS)) {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(r.r, 56).rotateX(-Math.PI / 2), m);
      disc.position.set(r.x, this.land.floor(r.x, r.z) + 0.015, r.z);
      disc.receiveShadow = true;
      this.root.add(disc);
    }
  }

  /** Iron stakes driven into the ground wherever the Quenched gather, with dead lanterns on some: the warning is the scenery. */
  private driveStakes() {
    const w = new Masonry(808, 'isle stakes');
    const rnd = seeded(808);
    for (const c of CAMPS) {
      for (let n = 0; n < 20; n++) {
        const a = (n / 20) * Math.PI * 2 + rnd() * 0.25;
        const d = c.r * (0.76 + rnd() * 0.3);
        const [x, z] = [c.x + Math.cos(a) * d, c.z + Math.sin(a) * d];
        if (!this.land.isleAt(x, z, -1)) continue;
        const h = 0.9 + rnd() ** 2 * 1.7;
        const lean = at(x, this.land.floor(x, z) - 0.2, z, rnd() * 6, (rnd() - 0.5) * 0.5, 1, (rnd() - 0.5) * 0.5);
        w.add(new THREE.CylinderGeometry(0.035, 0.06, h, 5).translate(0, h / 2, 0), 0x23212b, lean, 0, 0.2);
        w.add(new THREE.ConeGeometry(0.075, 0.3, 4).translate(0, h + 0.12, 0), 0x2d2a34, lean, 0, 0.2);
        if (n % 4) continue;
        // A lantern with its shutters closed.
        const hook = lean.clone().multiply(at(0.16, h - 0.32, 0));
        w.add(new THREE.CylinderGeometry(0.13, 0.11, 0.3, 6), 0x1a1820, hook);
        w.add(new THREE.ConeGeometry(0.17, 0.16, 6).translate(0, 0.22, 0), 0x2d2a34, hook);
        w.add(new THREE.BoxGeometry(0.2, 0.03, 0.03).translate(-0.09, 0.32, 0), 0x2d2a34, hook);
      }
    }
    const m = new THREE.Mesh(w.build(), this.stone);
    m.castShadow = true;
    this.root.add(m);
  }

  // ---------- Things to use

  private lamp(x: number, y: number, z: number, color: number, size: number, opacity: number) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    return s;
  }

  private lightThings() {
    const { land } = this;
    for (const g of land.embers) {
      const group = new THREE.Group();
      const ember = new THREE.Group();
      ember.add(new THREE.Mesh(crustGeometry(), this.stone), new THREE.Mesh(coalGeometry(), lit));
      group.add(ember, this.lamp(0, 0, 0, 0xff7a30, 2.4, 0.75));
      group.position.set(g.x, g.y + 0.95, g.z);
      this.root.add(group);
      this.pieces.set(g.id, group);
    }
    for (const c of land.chimes) {
      const hue = c.set === 'ember' ? Hue.ruby : Hue.amber;
      const still = new THREE.Color(PALETTE[hue].tint);
      const mesh = new THREE.Mesh(chimeGeometry(), new THREE.MeshStandardMaterial({ color: 0xb07a45, metalness: 0.55, roughness: 0.5, side: THREE.DoubleSide, emissive: still, emissiveIntensity: 0.3 }));
      mesh.position.set(c.x, c.y + 0.5, c.z);
      const lamp = this.lamp(c.x, c.y, c.z, PALETTE[hue].glow, 2.6, 0.6);
      this.root.add(mesh, lamp);
      this.chimes.set(c.id, { mesh, lamp, swing: 0 });
    }
    const gold = new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.6, roughness: 0.28, emissive: 0xc07a18, emissiveIntensity: 0.75 });
    for (const a of land.anchors) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.1, 10, 36), gold);
      ring.position.set(a.x, a.y, a.z);
      this.rings.push(ring);
      this.root.add(ring, this.lamp(a.x, a.y, a.z, 0xffb84a, 3.4, 0.4));
    }
    for (const v of land.veils) {
      const { ax, az, bx, bz } = v.solid;
      const long = Math.hypot(bx - ax, bz - az);
      const veil = new THREE.Mesh(new THREE.PlaneGeometry(long, v.h, 1, 1), this.veilMaterial(long / v.h));
      veil.position.set((ax + bx) / 2, v.y + v.h / 2, (az + bz) / 2);
      veil.rotation.y = -Math.atan2(bz - az, bx - ax);
      this.root.add(veil);
    }
    for (const l of land.loose) {
      const w = new Masonry(77);
      const { ax, az, bx, bz } = l.solid;
      const long = Math.hypot(bx - ax, bz - az);
      const turn = -Math.atan2(bz - az, bx - ax);
      const rnd = seeded(9);
      for (let y = 0; y < l.h - 0.1; y += 0.52) {
        for (let k = 0; k < 7; k++) {
          const t = (k + 0.5) / 7;
          w.box(long / 7 - 0.05, 0.47, 0.62 + rnd() * 0.24, ax + (bx - ax) * t, l.y + y + 0.24, az + (bz - az) * t, rnd() < 0.5 ? 0xb8a48c : 0xa08f80, turn + (rnd() - 0.5) * 0.22, 0.03);
        }
      }
      const m = new THREE.Mesh(w.build(), this.stone);
      m.castShadow = m.receiveShadow = true;
      this.root.add(m);
      this.walls.set(l.id, m);
    }
    for (const b of land.bridges) {
      if (!b.light) continue;
      const mesh = new THREE.Mesh(risingSpan(b), this.stone);
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
      this.spans.set(b.id, { mesh, shown: 0 });
    }
    // Tall lights over the teachers you haven't learned from yet. No fog on them: they're there to be seen from anywhere.
    for (const t of TEACHERS) {
      if (t.id === 'wren') continue;
      const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { color: { value: new THREE.Color(PALETTE[t.color].glow) }, strength: { value: 1 } },
        vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform vec3 color; uniform float strength; varying vec2 u;
          void main(){ float a = pow(1.0 - u.y, 1.7) * smoothstep(0.0, 0.02, u.y); gl_FragColor = vec4(mix(color, vec3(1.0), 0.12) * 1.15, a * 0.6 * strength);
          #include <colorspace_fragment>
          }`,
      });
      const y = land.floor(t.x, t.z);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.7, 70, 18, 1, true).translate(0, 35, 0), material);
      mesh.position.set(t.x, y + 2.6, t.z);
      mesh.renderOrder = 2;
      this.root.add(mesh);
      this.beams.set(t.id, { mesh, at: mesh.position });
    }
  }

  private veilMaterial(aspect: number) {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { time: this.time, aspect: { value: aspect } },
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float time, aspect; varying vec2 u;
        void main(){
          float x = u.x * aspect * 5.0;
          float folds = 0.5 + 0.5 * sin(x * 3.1 + sin(u.y * 3.0 + time * 0.9) * 1.3 + time * 0.6);
          float fine = 0.5 + 0.5 * sin(x * 11.0 - time * 1.3 + u.y * 4.0);
          vec3 c = mix(vec3(0.42, 0.20, 0.95), vec3(0.95, 0.62, 0.86), folds * 0.7 + fine * 0.2);
          float edge = smoothstep(0.0, 0.03, u.x) * smoothstep(1.0, 0.97, u.x);
          gl_FragColor = vec4(c, (0.28 + folds * 0.3 + fine * 0.08) * edge * (0.65 + 0.35 * u.y));
        }`,
    });
  }

  /** Sparks drifting upwards wherever warm air will carry a glider. */
  private warmAir() {
    const each = 90;
    const pos: number[] = [];
    const life: number[] = [];
    const rnd = seeded(3);
    for (const l of this.land.lifts) {
      for (let n = 0; n < each; n++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * l.r;
        pos.push(l.x + Math.cos(a) * d, l.bottom, l.z + Math.sin(a) * d);
        life.push(rnd(), (l.top - l.bottom), 3 + rnd() * 4);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('life', new THREE.Float32BufferAttribute(life, 3));
    const points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { time: this.time, map: { value: this.glow } },
      vertexShader: `uniform float time; attribute vec3 life; varying float a;
        void main(){
          float k = fract(life.x + time * life.z / life.y);
          vec3 p = position + vec3(sin(k * 9.0 + life.x * 40.0) * 0.5, k * life.y, cos(k * 7.0 + life.x * 40.0) * 0.5);
          a = smoothstep(0.0, 0.12, k) * smoothstep(1.0, 0.7, k);
          vec4 v = viewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(300.0 / -v.z, 2.0, 26.0);
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: `uniform sampler2D map; varying float a;
        void main(){ gl_FragColor = vec4(1.0, 0.74, 0.5, texture2D(map, gl_PointCoord).a * a * 0.75); }`,
    }));
    points.frustumCulled = false;
    this.root.add(points);
  }

  // ---------- Every frame

  /** Sets a bell, gong or chime swinging. */
  ring(id: string) {
    const it = this.bells.get(id) ?? this.chimes.get(id);
    if (it) it.swing = 1;
  }
  strike(id: string) { const g = this.gongs.get(id); if (g) g.swing = 1; }

  update(t: number, dt: number, camera: THREE.Camera, focus: THREE.Vector3, { progress, rung }: Standing, plain: boolean) {
    this.time.value = t;
    air.time.value = t % 3600;
    air.sun.value.copy(SUNWARD);
    air.glow.value.copy(GLOW);
    air.feet.value.copy(focus);
    air.wind.value = 1;
    air.night.value = air.wet.value = 0;
    const eye = camera.position;
    for (const { mesh, isle } of this.tufts) mesh.visible = !plain && Math.hypot(eye.x - isle.x, eye.z - isle.z) < isle.r + 60;
    this.sails.rotation.z = t * 0.35;
    this.sky.update(t, eye, plain);
    this.dish.rotation.y = 2.6 + Math.sin(t * 0.07) * 0.7;
    this.blinkers.forEach((b, n) => { b.material.opacity = (t * 0.7 + n * 0.4) % 1 < 0.18 ? 0.95 : 0.06; });
    for (const h of this.hours.values()) {
      const { position: o } = h.mesh;
      const near = Math.hypot(eye.x - o.x, eye.z - o.z);
      if (near > 90) continue;
      // Turns to whoever comes close, in its own time.
      const goal = near < 13 ? Math.atan2(eye.x - o.x, eye.z - o.z) : h.face;
      const turn = Math.atan2(Math.sin(goal - h.mesh.rotation.y), Math.cos(goal - h.mesh.rotation.y));
      h.mesh.rotation.y += turn * (1 - Math.exp(-2.2 * dt));
      h.talk *= Math.exp(-0.5 * dt);
      h.mesh.rotation.x = Math.sin(t * 9) * 0.05 * h.talk;
      h.mesh.rotation.z = Math.sin(t * 0.9 + o.x) * 0.02 + Math.sin(t * 6.3) * 0.03 * h.talk;
    }
    const calm = Math.exp(-1.1 * dt);
    for (const [id, b] of this.bells) {
      b.swing *= calm;
      b.mesh.rotation.x = Math.sin(t * 5.5) * b.swing * 0.6;
      const lit = hasFound(progress, `bell:${id}`);
      b.lamp.material.opacity = (lit ? 0.42 : 0.14) + b.swing * 0.6;
    }
    for (const g of this.gongs.values()) {
      g.swing *= calm;
      g.mesh.rotation.x = Math.sin(t * 9) * g.swing * 0.35;
    }
    for (const [id, c] of this.chimes) {
      c.swing *= calm;
      const lit = rung.has(id);
      c.mesh.rotation.set(Math.sin(t * 8) * (0.06 + c.swing * 0.5), 0, Math.sin(t * 1.7 + c.mesh.position.x) * 0.1);
      (c.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = lit ? 1.5 : 0.25 + Math.sin(t * 2.4) * 0.08;
      c.lamp.material.opacity = lit ? 0.85 : 0.3 + Math.sin(t * 2.4) * 0.1;
    }
    for (const [id, p] of this.pieces) {
      p.visible = !hasFound(progress, `glass:${id}`);
      p.children[0].rotation.y = t * 1.1;
      p.children[0].position.y = Math.sin(t * 1.8 + p.position.x) * 0.09;
    }
    for (const r of this.rings) r.rotation.set(0, t * 0.7 + r.position.x, 0);
    for (const l of this.land.loose) this.walls.get(l.id)!.visible = !l.solid.gone;
    for (const b of this.land.bridges) {
      const span = this.spans.get(b.id);
      if (!span) continue;
      span.shown += ((b.gone ? 0 : 1) - span.shown) * (1 - Math.exp(-1.6 * dt));
      span.mesh.visible = span.shown > 0.02;
      // Up out of the cloud, and then very nearly still.
      span.mesh.position.y = (span.shown - 1) * 14 + Math.sin(t * 1.3) * 0.02;
    }
    for (const [id, b] of this.beams) {
      const learned = hasDone(progress, `move:${id}`) || !hasDone(progress, LESSONS_ID) && id === 'none';
      b.mesh.visible = !learned;
      const near = Math.hypot(b.at.x - eye.x, b.at.z - eye.z);
      (b.mesh.material as THREE.ShaderMaterial).uniforms.strength.value = Math.max(0.12, Math.min(1, (near - 8) / 30));
    }
    for (const f of this.fires) f.scale.set(1 + Math.sin(t * 13 + f.position.x) * 0.1, 1 + Math.sin(t * 11 + f.position.z * 3) * 0.2, 1);
  }
}

// ---------- Shapes

const bronze = new THREE.MeshStandardMaterial({ color: 0xc98f4e, metalness: 0.75, roughness: 0.36, side: THREE.DoubleSide });
function underOf(i: Isle) {
  const segs = Math.max(20, Math.round(i.r * 1.5));
  const levels = 8;
  const deep = i.r * 0.75 + 4;
  const rnd = seeded(Math.abs(Math.round(i.seed)) + 77);
  const pos: number[] = [];
  const point: THREE.Vector3[][] = [];
  for (let n = 0; n <= levels; n++) {
    const k = n / levels;
    const row: THREE.Vector3[] = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const wild = n === 0 ? 1 : 0.82 + rnd() * 0.3;
      const r = rim(i, a) * (1 - k ** 1.25 * 0.97) * wild - (n === 0 ? 0.1 : 0);
      row.push(new THREE.Vector3(i.x + Math.cos(a) * r, i.y - 0.35 - k * deep + (n === 0 ? 0.9 : (rnd() - 0.5) * 1.8), i.z + Math.sin(a) * r));
    }
    point.push(row);
  }
  const col: number[] = [];
  const face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, k: number) => {
    for (const v of [a, b, c]) pos.push(v.x, v.y, v.z);
    const f = 0.86 + rnd() * 0.28;
    c1.set(LOOKS[i.id]?.rock ?? 0x8d7a80).lerp(c2.set(0x474250), Math.min(1, k * 1.5)).multiplyScalar(f);
    for (let v = 0; v < 3; v++) col.push(c1.r, c1.g, c1.b);
  };
  for (let n = 0; n < levels; n++) {
    for (let s = 0; s < segs; s++) {
      const q = (s + 1) % segs;
      face(point[n][s], point[n][q], point[n + 1][s], n / levels);
      face(point[n][q], point[n + 1][q], point[n + 1][s], n / levels);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Five blades and, on every plant, one small bloom in the isle's own colour. */
function tuft(low: number, high: number, bloom: string) {
  const pos: number[] = [];
  const col: number[] = [];
  const nrm: number[] = [];
  const blade = (a: number, d: number, h: number, w: number, lean: number, color: THREE.Color) => {
    const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
    const [sx, sz] = [-Math.sin(a) * w, Math.cos(a) * w];
    pos.push(x - sx, 0, z - sz, x + sx, 0, z + sz, x + Math.cos(a) * lean, h, z + Math.sin(a) * lean);
    // Lit as if it were the ground, so it belongs to it.
    for (let v = 0; v < 3; v++) nrm.push(0, 1, 0);
    c1.set(low).lerp(c2.set(high), 0.25);
    col.push(c1.r, c1.g, c1.b, c1.r, c1.g, c1.b, color.r, color.g, color.b);
  };
  for (let n = 0; n < 5; n++) blade(n * 1.257 + 0.3, 0.06, 0.34 + (n % 3) * 0.09, 0.035, 0.14 + (n % 2) * 0.08, new THREE.Color(high).multiplyScalar(1.15));
  blade(0.9, 0.12, 0.5, 0.012, 0.05, new THREE.Color(high));
  const c = new THREE.Color(bloom).lerp(new THREE.Color(0xfff2dc), 0.45);
  for (let n = 0; n < 3; n++) {
    const a = 0.9 + n * 2.1;
    const [x, z] = [Math.cos(0.9) * 0.17, Math.sin(0.9) * 0.17];
    pos.push(x, 0.49, z, x + Math.cos(a) * 0.075, 0.53, z + Math.sin(a) * 0.075, x + Math.cos(a + 1) * 0.075, 0.53, z + Math.sin(a + 1) * 0.075);
    for (let v = 0; v < 3; v++) { nrm.push(0, 1, 0); col.push(c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function tree(shape: TreeShape, leaf: number, leaf2: number, seed: number) {
  const w = new Masonry(seed + 40);
  const rnd = seeded(Math.abs(Math.round(seed)) + 41);
  if (shape === 'pipes') {
    // Desert growth: a rank of fat ribbed stems, tallest in the middle, like the front of an organ.
    for (const [n, h] of [2.1, 3.3, 4.3, 3.6, 1.7].entries()) {
      const x = (n - 2) * 0.34;
      const z = Math.abs(n - 2) * 0.12 - 0.1 + (rnd() - 0.5) * 0.2;
      w.add(new THREE.CylinderGeometry(0.17, 0.2, h, 7, 3), n % 2 ? leaf : leaf2, at(x, h / 2 - 0.1, z, rnd(), 0, 1, (2 - n) * 0.035), 0.025);
      w.add(new THREE.SphereGeometry(0.18, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), n % 2 ? leaf : leaf2, at(x - (2 - n) * 0.035 * h * 0.5, h - 0.12, z));
      if (h > 3) for (let k = 0; k < 3; k++) w.add(new THREE.ConeGeometry(0.07, 0.24, 4), 0xf0685a, at(x - (2 - n) * 0.035 * h * 0.5 + (k - 1) * 0.1, h + 0.1, z, 0, 0, 1, (1 - k) * 0.5));
    }
    return w.build();
  }
  if (shape === 'frost') {
    // A stout fir with last night's snow on every tier, and a smaller one under its arm.
    const fir = (x: number, z: number, h: number) => {
      w.add(rod([x, -0.3, z], [x, h * 0.4, z], h * 0.045, h * 0.035, 6), 0x4b4250);
      for (let n = 0; n < 4; n++) {
        const r = h * (0.27 - n * 0.055);
        const y = h * (0.3 + n * 0.17);
        const m = at(x + (rnd() - 0.5) * 0.08, y, z + (rnd() - 0.5) * 0.08, rnd() * 6, 0.05);
        w.add(new THREE.ConeGeometry(r, h * 0.27, 8), leaf, m, h * 0.012, 0.12);
        w.add(new THREE.ConeGeometry(r * 0.8, h * 0.2, 8).translate(0, h * 0.05, 0), leaf2, m, h * 0.01, 0.05);
      }
    };
    fir(0, 0, 4.6);
    fir(0.85, 0.5, 2.1 + rnd() * 0.7);
    return w.build();
  }
  if (shape === 'cap') {
    // Tall, soft and lit from inside, with two smaller ones keeping it company.
    const cap = (x: number, z: number, h: number, r: number, color: number, lean: number) => {
      const top: [number, number, number] = [x + lean, h, z + lean * 0.4];
      w.add(rod([x, -0.2, z], [x + lean * 0.35, h * 0.55, z], 0.2 * r, 0.13 * r, 7), 0xcfd6e4);
      w.add(rod([x + lean * 0.35, h * 0.55, z], top, 0.13 * r, 0.12 * r, 7), 0xcfd6e4);
      const hat = [[0.08, 0.62], [0.42, 0.55], [0.8, 0.3], [1, 0], [0.9, -0.08], [0.12, 0.06]].map(([a, b]) => new THREE.Vector2(a * r, b * r));
      w.add(new THREE.LatheGeometry(hat, 11), color, at(...top, rnd() * 6, 0.1), 0.03, 0.12);
      for (let n = 0; n < 6; n++) {
        const a = (n / 6) * Math.PI * 2 + rnd();
        w.add(new THREE.OctahedronGeometry(0.09 * r), 0xfff0c8, at(top[0] + Math.cos(a) * r * 0.62, top[1] + r * 0.45, top[2] + Math.sin(a) * r * 0.62));
      }
    };
    cap(0, 0, 3.7, 1.55, leaf, 0.3);
    cap(0.55, 0.3, 1.7, 0.75, leaf2, 0.2);
    cap(-0.45, 0.4, 1.1, 0.55, leaf, -0.15);
    return w.build();
  }
  if (shape === 'cinder') {
    // Burned, and still standing.
    const limb = (from: [number, number, number], a: number, tilt: number, long: number, r: number, deep: number) => {
      const to: [number, number, number] = [from[0] + Math.sin(tilt) * Math.cos(a) * long, from[1] + Math.cos(tilt) * long, from[2] + Math.sin(tilt) * Math.sin(a) * long];
      w.add(rod(from, to, r, r * 0.6, 5), deep % 2 ? leaf2 : leaf);
      if (deep > 0) for (const s of [-1, 1]) limb(to, a + s * (0.7 + rnd()), tilt + 0.25 + rnd() * 0.3, long * 0.66, r * 0.58, deep - 1);
    };
    limb([0, -0.2, 0], rnd() * 6, 0.08, 1.7, 0.24, 3);
    return w.build();
  }
  if (shape === 'cypress') {
    w.post(0.2, 0.14, 1.1, 6, 0, 0, 0, 0x5a4650);
    for (let n = 0; n < 5; n++) {
      const r = 0.82 * (1 - n * 0.17);
      w.add(new THREE.ConeGeometry(r, 1.75, 8), n % 2 ? leaf : leaf2, at((rnd() - 0.5) * 0.1, 1.45 + n * 0.86, (rnd() - 0.5) * 0.1, rnd() * 6), 0.07, 0.12);
    }
    return w.build();
  }
  throw new Error(`Nobody has drawn a ${shape} tree`);
}

function buildSails(root: THREE.Group, stone: THREE.Material) {
  const w = new Masonry(6);
  const cloth = new Masonry(7);
  w.add(new THREE.CylinderGeometry(0.42, 0.42, 1.3, 8).rotateX(Math.PI / 2), DARK_STONE, at(0, 0, 0.3));
  for (let n = 0; n < 4; n++) {
    const spin = new THREE.Matrix4().makeRotationZ((n * Math.PI) / 2);
    const put = (g: THREE.BufferGeometry, color: number, x: number, y: number, z = 0.7) => w.add(g, color, spin.clone().multiply(at(x, y, z)));
    put(new THREE.BoxGeometry(0.22, 7.6, 0.2), WOOD, 0, 3.8);
    put(new THREE.BoxGeometry(0.1, 5.8, 0.12), WOOD, 1.75, 4.55);
    for (let k = 0; k < 5; k++) put(new THREE.BoxGeometry(1.8, 0.1, 0.12), WOOD, 0.88, 1.7 + k * 1.43);
    for (let k = 0; k < 4; k++) {
      cloth.add(new THREE.PlaneGeometry(1.7, 1.36, 3, 1), k % 2 ? 0xa8483c : 0xe2d5b8, spin.clone().multiply(at(0.88, 2.42 + k * 1.43, 0.66)), 0.03);
    }
  }
  const frame = new THREE.Mesh(w.build(), stone);
  const sheets = new THREE.Mesh(cloth.build(), canvas);
  frame.castShadow = sheets.castShadow = true;
  root.add(frame, sheets);
}

function buildBridge(w: Masonry, b: Bridge, lights: Masonry) {
  const long = Math.hypot(b.bx - b.ax, b.bz - b.az);
  const turn = -Math.atan2(b.bz - b.az, b.bx - b.ax);
  const rnd = seeded(Math.abs(Math.round(b.ax * 3 + b.bz)) + 9);
  const n = Math.round(long / 0.82);
  const broken = b.id.includes('stub');
  // The end that hangs in the air is the one that broke.
  const fromEnd = (k: number) => (b.id.startsWith('keep') ? k : n - 1 - k);
  const [ux, uz] = [(b.bx - b.ax) / long, (b.bz - b.az) / long];
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    const x = b.ax + (b.bx - b.ax) * t;
    const z = b.az + (b.bz - b.az) * t;
    const y = deckAt(b, x, z);
    const slope = Math.atan2(deckAt(b, x + ux * 0.3, z + uz * 0.3) - y, 0.3);
    const tilt = Number.isFinite(slope) ? slope : 0;
    const m = at(x, y - 0.11, z, turn, 0, 1, tilt);
    const short = broken && fromEnd(k) < 3 ? 0.55 + rnd() * 0.4 : 1;
    w.add(new THREE.BoxGeometry(long / n - 0.05, 0.22, b.w * 2 * short), rnd() < 0.3 ? 0x8f7668 : 0xa08a7a, m, 0, 0.12);
    for (const s of [-1, 1]) {
      if (broken && fromEnd(k) < 2 && rnd() < 0.7) continue;
      w.add(new THREE.BoxGeometry(long / n + 0.03, 0.3, 0.24), DARK_STONE, m.clone().multiply(at(0, 0.12, s * (b.w - 0.06))), 0, 0.08);
      if (k % 5 === 2) w.add(new THREE.BoxGeometry(0.3, 0.85, 0.3), STONE, m.clone().multiply(at(0, 0.36, s * (b.w - 0.06))));
      // Every other post has a lamp on it, on alternate sides.
      if (k % 10 === (s < 0 ? 2 : 7)) {
        lights.add(new THREE.CylinderGeometry(0.1, 0.13, 0.28, 6), 0xffd08a, m.clone().multiply(at(0, 0.95, s * (b.w - 0.06))));
        w.add(new THREE.CylinderGeometry(0.02, 0.19, 0.16, 6), BRASS, m.clone().multiply(at(0, 1.17, s * (b.w - 0.06))));
      }
    }
    // Ribs underneath, thicker towards the ends, as if it grew out of the rock.
    const depth = 0.5 + Math.abs(t - 0.5) ** 2 * (broken ? 2 : 9);
    w.add(new THREE.BoxGeometry(long / n + 0.03, depth, b.w * 1.1), DARK_STONE, m.clone().multiply(at(0, -0.1 - depth / 2, 0)), 0, 0.08);
  }
}

/** Loose stones that come up out of the cloud and hold still in a line, each with a lamp's worth of gold on its edge. */
function risingSpan(b: Bridge) {
  const w = new Masonry(41);
  const rnd = seeded(41);
  const long = Math.hypot(b.bx - b.ax, b.bz - b.az);
  const n = Math.round(long / 1.5);
  const turn = -Math.atan2(b.bz - b.az, b.bx - b.ax);
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    const x = b.ax + (b.bx - b.ax) * t;
    const z = b.az + (b.bz - b.az) * t;
    const m = at(x, deckAt(b, x, z), z, turn + (rnd() - 0.5) * 0.06);
    w.add(new THREE.BoxGeometry(long / n - 0.1, 0.3, b.w * 2 - rnd() * 0.3), k % 2 ? 0xc9b79c : 0xb8a48c, m.clone().multiply(at(0, -0.17, 0)), 0.03);
    w.add(new THREE.CylinderGeometry(b.w * 0.8, b.w * 0.16, 0.9 + rnd(), 6), 0x8d7a72, m.clone().multiply(at(0, -0.8, 0)), 0.12);
    for (const s of [-1, 1]) w.add(new THREE.BoxGeometry(long / n - 0.3, 0.04, 0.1), BRASS, m.clone().multiply(at(0, 0, s * (b.w - 0.28))));
  }
  return w.build();
}

function bellGeometry() {
  const profile = [[0, 0], [0.1, -0.02], [0.2, -0.1], [0.25, -0.3], [0.29, -0.62], [0.36, -0.86], [0.47, -1], [0.45, -1.03], [0.32, -0.88]];
  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 22);
}
function gongGeometry() {
  const profile = [[0, 0.17], [0.22, 0.15], [0.3, 0.05], [0.72, 0.02], [0.82, -0.05], [0.84, -0.16], [0.79, -0.16], [0.76, -0.06], [0, 0.0]];
  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 30).rotateX(Math.PI / 2);
}
function chimeGeometry() {
  const profile = [[0.02, 0.42], [0.05, 0], [0.16, -0.05], [0.25, -0.25], [0.3, -0.6], [0.4, -0.85]];
  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 12);
}
/** An ember of the Beacon: a crust that never closed over, and what's inside it. */
function coalGeometry() {
  return new Masonry(4).add(new THREE.IcosahedronGeometry(0.27, 1), 0xe85a14, at(0, 0, 0, 0.4), 0.02, 0.25).build();
}
function crustGeometry() {
  const w = new Masonry(3);
  const rnd = seeded(3);
  for (let n = 0; n < 13; n++) {
    const y = 1 - ((n + 0.5) / 13) * 2;
    const a = n * 2.4;
    const out = Math.sqrt(1 - y * y);
    w.add(new THREE.DodecahedronGeometry(0.12 + rnd() * 0.05, 0), 0x2a2529, at(Math.cos(a) * out * 0.27, y * 0.27, Math.sin(a) * out * 0.27, rnd() * 6, rnd() * 6, [1, 0.8, 1]), 0.03, 0.2);
  }
  return w.build();
}
/** A flower as big as a person: two rows of pointed petals, open to the sky. */
function petalsOf(outer: string, inner: string) {
  const w = new Masonry(outer.length + inner.charCodeAt(2));
  const petal = (long: number, wide: number) => {
    const g = new THREE.BufferGeometry();
    // A ridge down the middle, so the two halves catch different light.
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0, -wide, long * 0.55, 0.1, 0, long * 0.6, -0.08, 0, 0, 0, 0, long * 0.6, -0.08, wide, long * 0.55, 0.1,
      -wide, long * 0.55, 0.1, 0, long, 0.16, 0, long * 0.6, -0.08, wide, long * 0.55, 0.1, 0, long * 0.6, -0.08, 0, long, 0.16,
    ], 3));
    return g;
  };
  for (let n = 0; n < 7; n++) w.add(petal(1.7, 0.46), outer, at(0, 0, 0, (n / 7) * Math.PI * 2, 1.08), 0, 0.2);
  for (let n = 0; n < 6; n++) w.add(petal(1.05, 0.3), inner, at(0, 0.05, 0, (n / 6) * Math.PI * 2 + 0.3, 0.55), 0, 0.2);
  w.add(new THREE.IcosahedronGeometry(0.2, 0), 0xf5b32e, at(0, 0.2, 0));
  return w.build();
}
