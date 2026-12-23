import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type Solid, distanceTo } from '../shared/land';
import {
  BELLS, type Bridge, CAMPS, GONGS, Hue, ISLES, type Isle, type Isles, type Prop, RINGS, TEACHERS, deckAt, rim, seeded,
} from '../solo/isles';
import { LESSONS_ID, type Progress, hasDone, hasFound } from '../solo/progress';
import { groundGrain, ringStones, roseGlass, softDot, windowGlass } from './glazing';
import { Masonry, at, lancetFrame, lancetShape } from './masonry';
import { PALETTE } from './palette';

const STONE = 0x9a94a8;
const DARK_STONE = 0x5b5674;
const WOOD = 0x7a5b4a;
const DAWN = 0xf3a987;
const GOLD = 0xe8b84f;

/** Grass in shade and in light, and what the leaves are, isle by isle. */
const LOOKS: Record<string, { low: number; high: number; leaf: number; leaf2: number; earth?: number }> = {
  orchard: { low: 0x3f6a4a, high: 0x9aa84f, leaf: 0xf0a24a, leaf2: 0xd9743c },
  windmoor: { low: 0x2f6b55, high: 0x7fb45a, leaf: 0x2f7a5c, leaf2: 0x4d9a62 },
  cloister: { low: 0x35586f, high: 0x6f9a7c, leaf: 0x2c5a6a, leaf2: 0x3f7f86 },
  choir: { low: 0x4d6a86, high: 0xa9b9a4, leaf: 0x54728c, leaf2: 0x7d98a4 },
  belfry: { low: 0x5a6b92, high: 0xb4bcc4, leaf: 0x5f7596, leaf2: 0x8ea2b8 },
  keep: { low: 0x4b4560, high: 0x8d6a5e, leaf: 0x59405a, leaf2: 0x7c4a55 },
  garden: { low: 0x46508c, high: 0x8d79b8, leaf: 0xb06ad0, leaf2: 0xd98cc4 },
  ember: { low: 0x57333f, high: 0xa65a42, leaf: 0xd2483c, leaf2: 0xef8a3e },
  hermit: { low: 0x4a6a4a, high: 0xa8a550, leaf: 0xe9b04a, leaf2: 0xd98a3c },
  perch: { low: 0x2f7155, high: 0x86bd62, leaf: 0x7fd08a, leaf2: 0xc9e08a },
  shrine: { low: 0x4a4f86, high: 0x8f82b4, leaf: 0x4b4a7c, leaf2: 0x6f669c },
  lastlight: { low: 0x6b3f4d, high: 0xc67a55, leaf: 0xe2604a, leaf2: 0xf4a25a },
};

const c1 = new THREE.Color();
const c2 = new THREE.Color();
const c3 = new THREE.Color();
const noise = (x: number, z: number) => 0.5 + 0.25 * Math.sin(x * 0.37 + Math.sin(z * 0.23) * 2) + 0.25 * Math.sin(z * 0.41 + Math.sin(x * 0.19) * 2.4);

/** What the drawing needs to know about how things stand. */
export interface Standing { progress: Progress; rung: ReadonlySet<string> }

/** Everything you can see of the open world beyond the abbey floor. */
export class IslesView {
  readonly root = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly stone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  private readonly glow = softDot();
  private readonly tufts: Array<{ mesh: THREE.InstancedMesh; isle: Isle }> = [];
  private readonly sails = new THREE.Group();
  private readonly bells = new Map<string, { mesh: THREE.Group; swing: number; lamp: THREE.Sprite }>();
  private readonly gongs = new Map<string, { mesh: THREE.Object3D; swing: number }>();
  private readonly chimes = new Map<string, { mesh: THREE.Mesh; lamp: THREE.Sprite; swing: number; still: THREE.Color }>();
  private readonly pieces = new Map<string, THREE.Group>();
  private readonly beams = new Map<string, { mesh: THREE.Mesh; at: THREE.Vector3 }>();
  private readonly rings: THREE.Object3D[] = [];
  private readonly walls = new Map<string, THREE.Object3D>();
  private readonly spans = new Map<string, { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; shown: number }>();
  private readonly fires: THREE.Mesh[] = [];

  constructor(private readonly land: Isles) {
    const works = new Map<string, Masonry>();
    const workFor = (x: number, z: number) => {
      const id = land.isleAt(x, z, 4)?.id ?? 'air';
      if (!works.has(id)) works.set(id, new Masonry(id.length * 91 + 3));
      return works.get(id)!;
    };
    const grain = groundGrain();
    const grass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, map: grain });
    const rock = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
    for (const i of ISLES) {
      if (i.id === 'abbey') continue;
      const top = new THREE.Mesh(this.topOf(i), grass);
      top.receiveShadow = true;
      this.root.add(top, new THREE.Mesh(underOf(i), rock));
      this.plant(i);
    }
    for (const p of land.props) this.furnish(p, 'ax' in p ? workFor((p.ax + p.bx) / 2, (p.az + p.bz) / 2) : workFor(p.x, p.z));
    for (const b of land.bridges) if (!b.light) buildBridge(works.get('air') ?? workFor(-999, -999), b);
    this.hangBells(workFor);
    this.layRings();
    this.scatterSplinters();
    for (const [, work] of works) {
      if (work.empty) continue;
      const m = new THREE.Mesh(work.build(), this.stone);
      m.castShadow = m.receiveShadow = true;
      this.root.add(m);
    }
    this.lightThings();
    this.warmAir();
  }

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
        c1.lerp(c3.set(look.earth ?? 0x8c7468).lerp(c2, 0.25), Math.max(0, Math.min(1, bare)) * 0.8);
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

  /** Grass and flowers, swaying. Only drawn on isles near enough to see it. */
  private plant(i: Isle) {
    const { land } = this;
    const look = LOOKS[i.id];
    const rnd = seeded(Math.abs(Math.round(i.seed)) + 5);
    const spots: Array<[number, number, number]> = [];
    const want = Math.round(i.r * i.r * (i.id === 'keep' || i.id === 'ember' ? 1.5 : 2.9));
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
    const material = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide, vertexColors: true });
    material.onBeforeCompile = (s) => {
      s.uniforms.time = this.time;
      s.vertexShader = `uniform float time;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 root = instanceMatrix[3].xz;
        float bend = position.y * position.y;
        transformed.x += bend * (sin(time * 1.9 + root.x * 0.35 + root.y * 0.21) * 0.35 + 0.18);
        transformed.z += bend * sin(time * 1.4 + root.y * 0.4) * 0.22;`);
    };
    const mesh = new THREE.InstancedMesh(tuft(look.low, look.high, PALETTE[i.hue].glass), material, spots.length);
    const m = new THREE.Matrix4();
    spots.forEach(([x, y, z], n) => mesh.setMatrixAt(n, m.copy(at(x, y - 0.03, z, rnd() * 6.3, 0, 0.55 + rnd() * 0.7))));
    mesh.receiveShadow = true;
    this.root.add(mesh);
    this.tufts.push({ mesh, isle: i });

    const trees = land.props.filter((p): p is Extract<Prop, { kind: 'tree' }> => p.kind === 'tree' && land.isleAt(p.x, p.z) === i);
    if (trees.length === 0) return;
    // Two different trees, turned and sized at random, are enough for nobody to spot the repeats.
    for (const kind of [0, 1]) {
      const mine = trees.filter((_, n) => n % 2 === kind);
      if (!mine.length) continue;
      const wood = new THREE.InstancedMesh(tree(mine[0].shape, look.leaf, look.leaf2, i.seed + kind * 13), this.stone, mine.length);
      mine.forEach((t, n) => wood.setMatrixAt(n, at(t.x, t.y - 0.1, t.z, t.turn, 0, t.size)));
      wood.castShadow = wood.receiveShadow = true;
      this.root.add(wood);
    }
  }

  // ---------- What stands on it

  private furnish(p: Prop, w: Masonry) {
    switch (p.kind) {
      case 'tree': return;
      case 'rock': {
        const sides = p.r > 2 ? 9 : 7;
        const g = new THREE.CylinderGeometry(p.r * 0.86, p.r * 1.06, p.h + 1.4, sides, p.h > 2 ? 3 : 1);
        w.add(g, 0x7d778f, at(p.x, p.y + (p.h - 1.4) / 2, p.z, p.seed), 0, 0.14);
        // A cap of moss where the ground would be, so it's plain you can stand there.
        w.add(new THREE.CylinderGeometry(p.r * 0.84, p.r * 0.9, 0.14, sides), c1.set(LOOKS[this.land.isleAt(p.x, p.z, 3)?.id ?? 'orchard'].high).lerp(c2.set(LOOKS[this.land.isleAt(p.x, p.z, 3)?.id ?? 'orchard'].low), 0.35).getHex(), at(p.x, p.y + p.h - 0.06, p.z, p.seed));
        return;
      }
      case 'stone': {
        w.add(new THREE.CylinderGeometry(p.r, p.r * 0.94, 0.5, 11), STONE, at(p.x, p.y - 0.25, p.z, p.seed), 0.04);
        w.add(new THREE.CylinderGeometry(p.r * 0.93, p.r * 0.25, p.r * 1.5 + 0.8, 9, 3), DARK_STONE, at(p.x, p.y - 0.5 - (p.r * 1.5 + 0.8) / 2, p.z, p.seed), p.r * 0.13);
        return;
      }
      case 'pillar': {
        const broken = p.h < 4.4;
        w.post(0.72, 0.66, 0.4, 8, p.x, p.y - 0.1, p.z, STONE);
        w.post(0.36, 0.36, p.h - 0.3, 8, p.x, p.y + 0.2, p.z, DARK_STONE);
        for (let n = 0; n < 4; n++) {
          const a = n * (Math.PI / 2) + 0.4;
          const short = broken ? ((n * 37 + p.x * 3) % 5) * 0.09 : 0;
          w.post(0.2, 0.2, Math.max(0.5, p.h - 0.3 - short), 6, p.x + Math.cos(a) * 0.34, p.y + 0.2, p.z + Math.sin(a) * 0.34, STONE);
        }
        if (!broken) w.post(0.5, 0.68, 0.36, 8, p.x, p.y + p.h - 0.36, p.z, STONE);
        return;
      }
      case 'wall': return this.buildWall(p, w);
      case 'window': {
        const m = at(p.x, p.y - 0.4, p.z, p.turn);
        w.add(lancetFrame(p.w - 0.7, p.h + 0.2, 0.5, 0.75), STONE, m, 0, 0.06);
        w.add(new THREE.BoxGeometry(p.w + 0.7, 0.9, 1.15), DARK_STONE, m);
        this.root.add(glassPane(lancetShape(p.w - 0.7, p.h + 0.2), windowGlass(p.hue), m, 0.95));
        return;
      }
      case 'tower': {
        w.post(p.r * 1.06, p.r, p.h + 1, 9, p.x, p.y - 1, p.z, DARK_STONE);
        w.post(p.r * 0.98, p.r * 1.14, 0.5, 9, p.x, p.y + p.h - 0.7, p.z, STONE);
        for (let n = 0; n < 9; n += 2) {
          const a = ((n + 0.5) / 9) * Math.PI * 2;
          w.box(0.9, 0.75, 0.5, p.x + Math.sin(a) * p.r * 0.98, p.y + p.h + 0.1, p.z + Math.cos(a) * p.r * 0.98, STONE, a);
        }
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
          this.root.add(glassPane(lancetShape(1.5, 4.2), windowGlass(Hue.sapphire), m, 1.1));
        }
        return;
      }
      case 'rose': {
        const s = new THREE.Shape();
        s.moveTo(-8, 0); s.lineTo(-8, 9.5); s.quadraticCurveTo(-7.4, 14.6, 0, p.h + 1.6); s.quadraticCurveTo(7.4, 14.6, 8, 9.5); s.lineTo(8, 0); s.closePath();
        const hole = new THREE.Path();
        hole.absarc(0, 7.6, 5.9, 0, Math.PI * 2, true);
        s.holes.push(hole);
        w.add(new THREE.ExtrudeGeometry(s, { depth: 1.2, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, -0.6), 0x6d5360, at(p.x, p.y - 0.8, p.z), 0, 0.07);
        for (const side of [-1, 1]) {
          w.post(1.15, 0.95, 13, 7, p.x + side * 8.2, p.y - 0.8, p.z, 0x5d4757);
          w.post(0.95, 0.05, 3.4, 7, p.x + side * 8.2, p.y + 12.2, p.z, 0x47384c);
        }
        const disc = new THREE.Mesh(new THREE.CircleGeometry(5.95, 48), new THREE.MeshBasicMaterial({ map: roseGlass(), side: THREE.DoubleSide }));
        (disc.material as THREE.MeshBasicMaterial).color.setScalar(1.25);
        disc.position.set(p.x, p.y + 6.8, p.z);
        this.root.add(disc);
        return;
      }
      case 'flower': {
        w.post(0.16, 0.09, p.h, 6, p.x, p.y - 0.1, p.z, 0x3c3a5a);
        for (let n = 0; n < 2; n++) w.add(new THREE.ConeGeometry(0.3, 1.5, 4), 0x45507c, at(p.x + (n ? 0.35 : -0.35), p.y + p.h * 0.3 + n, p.z, p.turn, 0, [1, 1, 0.25], n ? -1 : 1));
        const petals = new THREE.Mesh(petalsOf(PALETTE[p.hue].glass, PALETTE[(p.hue + 3) % 6].glass), glassy);
        petals.position.set(p.x, p.y + p.h - 0.1, p.z);
        petals.rotation.set(0.32, p.turn, 0);
        petals.scale.setScalar(0.75 + p.h * 0.09);
        petals.castShadow = true;
        this.root.add(petals);
        return;
      }
      case 'brazier': {
        w.post(0.12, 0.12, 0.8, 5, p.x, p.y, p.z, 0x35304a);
        w.post(0.2, 0.52, 0.45, 8, p.x, p.y + 0.75, p.z, 0x35304a);
        const fire = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.15, 7, 3).translate(0, 0.55, 0), new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
        fire.position.set(p.x, p.y + 1.1, p.z);
        this.fires.push(fire);
        this.root.add(fire, this.lamp(p.x, p.y + 1.5, p.z, 0xff7a30, 2.6, 0.5));
      }
    }
  }

  private buildWall(p: Extract<Prop, { kind: 'wall' }>, w: Masonry) {
    const dx = p.bx - p.ax;
    const dz = p.bz - p.az;
    const long = Math.hypot(dx, dz) + 0.7;
    const turn = -Math.atan2(dz, dx);
    const rnd = seeded(Math.abs(Math.round(p.seed)) + 2);
    const n = Math.max(1, Math.round(long / 1.7));
    const step = long / n;
    let missing = 0;
    for (let k = 0; k < n; k++) {
      const t = ((k + 0.5) * step - 0.35) / (long - 0.7);
      const x = p.ax + dx * t;
      const z = p.az + dz * t;
      // Ragged along the top, but never so low that it looks like a way over.
      missing = Math.max(0, Math.min(0.32, missing + (rnd() - 0.5) * 0.3));
      const h = p.h * (1 - missing) + 1;
      for (let y = 0; y < h; y += 1.05) {
        const tall = Math.min(1.02, h - y);
        w.box(step * 0.985, tall, 0.8 + (y < 1 ? 0.12 : 0), x, p.y - 1 + y + tall / 2, z, rnd() < 0.3 ? 0x857f98 : STONE, turn);
      }
    }
  }

  private lanternTree(p: { x: number; y: number; z: number; h: number }, w: Masonry) {
    const rnd = seeded(400);
    const look = LOOKS.orchard;
    w.post(1.55, 0.95, 5, 9, p.x, p.y - 0.5, p.z, 0x5b4340, 0.1);
    w.post(0.95, 0.6, 5, 8, p.x, p.y + 4.3, p.z, 0x5b4340, 0.09);
    for (let n = 0; n < 6; n++) {
      const a = (n / 6) * Math.PI * 2;
      w.add(new THREE.ConeGeometry(0.55, 2.4, 5), 0x5b4340, at(p.x + Math.cos(a) * 1.5, p.y + 0.2, p.z + Math.sin(a) * 1.5, -a, 0, 1, 1.05));
    }
    const crown: Array<[number, number, number, number]> = [[0, 12.2, 0, 3.6]];
    for (let n = 0; n < 9; n++) {
      const a = (n / 9) * Math.PI * 2 + rnd() * 0.4;
      const d = 3.6 + rnd() * 2.2;
      const y = 8 + rnd() * 3;
      crown.push([Math.cos(a) * d, y, Math.sin(a) * d, 2.1 + rnd() * 1.1]);
      const from = new THREE.Vector3(p.x, p.y + 5.5 + rnd() * 2, p.z);
      const to = new THREE.Vector3(p.x + Math.cos(a) * d, p.y + y - 0.6, p.z + Math.sin(a) * d);
      const dir = to.clone().sub(from);
      const m = new THREE.Matrix4().compose(from.clone().lerp(to, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()), new THREE.Vector3(1, 1, 1));
      w.add(new THREE.CylinderGeometry(0.16, 0.42, dir.length(), 6), 0x5b4340, m);
    }
    for (const [x, y, z, r] of crown) w.add(new THREE.IcosahedronGeometry(r, 1), rnd() < 0.5 ? look.leaf : look.leaf2, at(p.x + x, p.y + y, p.z + z, rnd() * 6, rnd() * 6, [1, 0.72, 1]), r * 0.12, 0.13);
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

  /** Pale splinters standing in the ground wherever the hollow gather: the warning is the scenery. */
  private scatterSplinters() {
    const parts: THREE.BufferGeometry[] = [];
    const rnd = seeded(808);
    for (const c of CAMPS) {
      for (let n = 0; n < 26; n++) {
        const a = rnd() * Math.PI * 2;
        const d = c.r * (0.72 + rnd() * 0.4);
        const x = c.x + Math.cos(a) * d;
        const z = c.z + Math.sin(a) * d;
        if (!this.land.isleAt(x, z, -1)) continue;
        const h = 0.35 + rnd() ** 2 * 1.5;
        parts.push(new THREE.ConeGeometry(h * 0.16, h, 3).applyMatrix4(at(x, this.land.floor(x, z) + h * 0.38, z, rnd() * 6, (rnd() - 0.5) * 0.9, 1, (rnd() - 0.5) * 0.9)));
      }
    }
    const m = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ color: 0xdfe8ff, emissive: 0x9fb6ff, emissiveIntensity: 0.55, roughness: 0.15, flatShading: true, transparent: true, opacity: 0.85 }));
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
    for (const g of land.glass) {
      const hue = ISLES.find((i) => i.id === g.isle)!.hue;
      const group = new THREE.Group();
      const shard = new THREE.Mesh(shardGeometry(PALETTE[hue].glass), glassy);
      group.add(shard, this.lamp(0, 0, 0, PALETTE[hue].glow, 2.4, 0.75));
      group.position.set(g.x, g.y + 0.95, g.z);
      this.root.add(group);
      this.pieces.set(g.id, group);
    }
    for (const c of land.chimes) {
      const hue = c.set === 'ember' ? Hue.ruby : Hue.amber;
      const still = new THREE.Color(PALETTE[hue].glass);
      const mesh = new THREE.Mesh(chimeGeometry(), new THREE.MeshBasicMaterial({ color: still.clone(), transparent: true, opacity: 0.92, side: THREE.DoubleSide }));
      mesh.position.set(c.x, c.y + 0.5, c.z);
      const lamp = this.lamp(c.x, c.y, c.z, PALETTE[hue].glow, 2.6, 0.6);
      this.root.add(mesh, lamp);
      this.chimes.set(c.id, { mesh, lamp, swing: 0, still });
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
      const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc98f).multiplyScalar(1.1), transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      const mesh = new THREE.Mesh(lightSpan(b), material);
      this.root.add(mesh);
      this.spans.set(b.id, { mesh, material, shown: 0 });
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

  update(t: number, dt: number, camera: THREE.Camera, { progress, rung }: Standing, plain: boolean) {
    this.time.value = t;
    const eye = camera.position;
    for (const { mesh, isle } of this.tufts) mesh.visible = !plain && Math.hypot(eye.x - isle.x, eye.z - isle.z) < isle.r + 60;
    this.sails.rotation.z = t * 0.35;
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
      (c.mesh.material as THREE.MeshBasicMaterial).color.copy(c.still).multiplyScalar(lit ? 1.9 : 0.55 + Math.sin(t * 2.4) * 0.12);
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
      span.material.opacity = span.shown * (0.5 + Math.sin(t * 1.3) * 0.05);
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
const glassy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.1, flatShading: true, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
// Glass lights itself a little, in its own colour.
glassy.onBeforeCompile = (s) => {
  s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * 0.55;');
};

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
    c1.set(0x8d7a80).lerp(c2.set(0x4a4668), Math.min(1, k * 1.5)).multiplyScalar(f);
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

/** Five blades and, on every plant, one small bloom in the isle's own glass colour. */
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

function tree(shape: 'blossom' | 'cypress', leaf: number, leaf2: number, seed: number) {
  const w = new Masonry(seed + 40);
  const rnd = seeded(Math.abs(Math.round(seed)) + 41);
  if (shape === 'cypress') {
    w.post(0.2, 0.14, 1.1, 6, 0, 0, 0, 0x5a4650);
    for (let n = 0; n < 5; n++) {
      const r = 0.82 * (1 - n * 0.17);
      w.add(new THREE.ConeGeometry(r, 1.75, 8), n % 2 ? leaf : leaf2, at((rnd() - 0.5) * 0.1, 1.45 + n * 0.86, (rnd() - 0.5) * 0.1, rnd() * 6), 0.07, 0.12);
    }
    return w.build();
  }
  w.post(0.27, 0.17, 2.3, 7, 0, 0, 0, 0x5b4340, 0.04);
  for (const [a, tilt] of [[0.4, 0.75], [2.6, 0.6], [4.4, 0.85]]) {
    w.add(new THREE.CylinderGeometry(0.07, 0.13, 1.7, 5).translate(0, 0.8, 0), 0x5b4340, at(0, 1.9, 0, a, tilt));
    const d = Math.sin(tilt) * 1.5;
    w.add(new THREE.IcosahedronGeometry(0.95 + rnd() * 0.3, 1), rnd() < 0.5 ? leaf : leaf2, at(Math.sin(a) * d, 1.9 + Math.cos(tilt) * 1.7, Math.cos(a) * d, rnd() * 6, 0, [1, 0.78, 1]), 0.13, 0.12);
  }
  w.add(new THREE.IcosahedronGeometry(1.25, 1), leaf, at(0, 3.7, 0, 1, 0, [1, 0.8, 1]), 0.16, 0.12);
  return w.build();
}

function glassPane(shape: THREE.Shape, map: THREE.Texture, m: THREE.Matrix4, bright: number) {
  const g = new THREE.ShapeGeometry(shape, 8);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - min.x) / (max.x - min.x), (p.getY(i) - min.y) / (max.y - min.y));
  const mesh = new THREE.Mesh(g.applyMatrix4(m), new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
  (mesh.material as THREE.MeshBasicMaterial).color.setScalar(bright);
  return mesh;
}

function buildSails(root: THREE.Group, stone: THREE.Material) {
  const w = new Masonry(6);
  w.add(new THREE.CylinderGeometry(0.42, 0.42, 1.3, 8).rotateX(Math.PI / 2), DARK_STONE, at(0, 0, 0.3));
  for (let n = 0; n < 4; n++) {
    const spin = new THREE.Matrix4().makeRotationZ((n * Math.PI) / 2);
    const put = (g: THREE.BufferGeometry, color: number, x: number, y: number, z = 0.7) => w.add(g, color, spin.clone().multiply(at(x, y, z)));
    put(new THREE.BoxGeometry(0.22, 7.6, 0.2), WOOD, 0, 3.8);
    put(new THREE.BoxGeometry(0.1, 5.8, 0.12), WOOD, 1.75, 4.55);
    for (let k = 0; k < 5; k++) put(new THREE.BoxGeometry(1.8, 0.1, 0.12), WOOD, 0.88, 1.7 + k * 1.43);
    for (let k = 0; k < 4; k++) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.58, 1.3), new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE[[2, 3, 0, 1][(k + n) % 4]].glass), side: THREE.DoubleSide, transparent: true, opacity: 0.85 }));
      pane.applyMatrix4(spin.clone().multiply(at(0.88, 2.42 + k * 1.43, 0.7)));
      root.add(pane);
    }
  }
  const frame = new THREE.Mesh(w.build(), stone);
  frame.castShadow = true;
  root.add(frame);
}

function buildBridge(w: Masonry, b: Bridge) {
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
    }
    // Ribs underneath, thicker towards the ends, as if it grew out of the rock.
    const depth = 0.5 + Math.abs(t - 0.5) ** 2 * (broken ? 2 : 9);
    w.add(new THREE.BoxGeometry(long / n + 0.03, depth, b.w * 1.1), DARK_STONE, m.clone().multiply(at(0, -0.1 - depth / 2, 0)), 0, 0.08);
  }
}

/** Panes of light, end to end. */
function lightSpan(b: Bridge) {
  const parts: THREE.BufferGeometry[] = [];
  const long = Math.hypot(b.bx - b.ax, b.bz - b.az);
  const n = Math.round(long / 1.5);
  const turn = -Math.atan2(b.bz - b.az, b.bx - b.ax);
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    const x = b.ax + (b.bx - b.ax) * t;
    const z = b.az + (b.bz - b.az) * t;
    const y = deckAt(b, x, z);
    for (const s of [-1, 0, 1]) parts.push(new THREE.BoxGeometry(long / n - 0.12, 0.06, (b.w * 2) / 3 - 0.1).applyMatrix4(at(x, y - 0.04, z, turn).multiply(at(0, 0, s * (b.w * 2) / 3))));
  }
  return mergeGeometries(parts);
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
function shardGeometry(color: string) {
  const w = new Masonry(3);
  w.add(new THREE.OctahedronGeometry(0.3), color, at(0, 0, 0, 0.3, 0.15, [0.62, 1.35, 0.35]), 0.03, 0.2);
  w.add(new THREE.OctahedronGeometry(0.2), color, at(0.2, -0.12, 0.08, 1.1, -0.4, [0.6, 1.2, 0.35]), 0.02, 0.2);
  w.add(new THREE.OctahedronGeometry(0.17), color, at(-0.19, 0.06, -0.06, 2.2, 0.5, [0.6, 1.2, 0.35]), 0.02, 0.2);
  return w.build();
}
/** A glass flower: two rows of pointed panes, open to the sky. */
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
