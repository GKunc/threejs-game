import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Hue, seeded } from '../../solo/isles';
import { type Fixture, HALF, type Vale, deckAt } from '../../vale/land';
import { BRIDGE, type Building } from '../../vale/places';
import { FAR_SHADE } from '../atmosphere';
import { Masonry, at, banner, lancetFrame, lancetShape, louvre } from '../masonry';
import { PALETTE } from '../palette';
import { once } from '../shelf';
import { rod } from '../ships';
import { Stuff as Made, type StuffId, dress } from '../surface';
import { air } from './air';

const STONE = 0x8f8893;
const OLD = 0x6f6a78;
const PLASTER = 0xd3c09c;
const BEAM = 0x4c372c;
const PLANK = 0x7d5f48;
const IRON = 0x34344e;
const BRASS = 0xc98f4e;
const HULL = 0xa89a8c;
const RUST = 0x7f4f3c;
const PARCHMENT = 0xe6d5ab;
const AMBER = 0xffc070;
const SQUARE = 96;

type P3 = [number, number, number];
/** Paint that has been out in the weather. */
const painted = (hue: number) => new THREE.Color(PALETTE[hue].tint).lerp(new THREE.Color(0x5a4a42), 0.45);
const COAL = 0xe0561a;
/** What a thing is made of: stone and wood, an ember, a light in a house, or a lamp in the street. */
type Stuff = 'body' | 'ember' | 'home' | 'lamp';

/** Something with a light in it that shows once it gets dark. `much` is how bright it gets at night. */
function glowing(uniform: THREE.IUniform, day: number, much: number) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.night = uniform;
    s.uniforms.listen = air.listen;
    s.fragmentShader = `uniform float night, listen;\n${s.fragmentShader}`.replace('#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * (${day.toFixed(2)} + night * ${much.toFixed(2)} + listen * 1.1);`);
  };
  m.customProgramCacheKey = () => `glowing ${day} ${much}`;
  return m;
}

/** Things that share a spot and a direction. */
class Site {
  constructor(private readonly to: Record<Stuff, Masonry>, private readonly base: THREE.Matrix4) {}
  put(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4, rough = 0, vary = 0.1, where: Stuff = 'body') {
    this.to[where].add(g, color, m ? this.base.clone().multiply(m) : this.base, rough, vary);
    return this;
  }
  /** What the next few pieces are made of. With nothing, their colours can say it again. */
  made(stuff?: StuffId) { this.to.body.stuff = stuff; }
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, turn = 0, rough = 0, tilt = 0, roll = 0) {
    return this.put(new THREE.BoxGeometry(w, h, d), color, at(x, y, z, turn, tilt, 1, roll), rough);
  }
  rod(a: P3, b: P3, r: number, r2: number, color: THREE.ColorRepresentation, sides = 6, where: 'body' | 'lamp' = 'body') {
    return this.put(rod(a, b, r, r2, sides), color, undefined, 0, 0.1, where);
  }
  /** A pair of shutters in a frame, facing +z, not quite closed: oiled cloth behind them, and a lamp behind that. */
  shutters(w: number, h: number, m: THREE.Matrix4, color: THREE.ColorRepresentation, frame: THREE.ColorRepresentation = STONE, lived = true) {
    const put = (g: THREE.BufferGeometry, c: THREE.ColorRepresentation, k: THREE.Matrix4, where: Stuff = 'body') => this.put(g, c, m.clone().multiply(k), 0, 0.1, where);
    put(new THREE.BoxGeometry(w, h, 0.04), lived ? 0xa8763e : 0x1c1a26, at(0, h / 2, 0), lived ? 'home' : 'body');
    for (const k of [-1, 1]) put(new THREE.BoxGeometry(0.12, h + 0.24, 0.18), frame, at((w / 2 + 0.05) * k, h / 2, 0));
    for (const y of [-0.05, h + 0.05]) put(new THREE.BoxGeometry(w + 0.4, 0.13, 0.22), frame, at(0, y, 0));
    for (const k of [-1, 1]) {
      const leaf = at((w / 2) * k, 0, 0.09, k * 0.3);
      const wide = w * 0.42;
      for (let i = 0; i < 2; i++) put(new THREE.BoxGeometry(wide / 2 - 0.015, h * 0.97, 0.05), color, leaf.clone().multiply(at(-k * wide * (0.25 + i * 0.5), h / 2, 0)));
      for (const y of [0.2, 0.8]) put(new THREE.BoxGeometry(wide * 0.96, 0.08, 0.04), BEAM, leaf.clone().multiply(at(-k * wide * 0.5, h * y, 0.04)));
    }
    return this;
  }
  banner(w: number, h: number, color: THREE.ColorRepresentation, m: THREE.Matrix4, torn = 0) {
    banner(this.to.body, w, h, color, this.base.clone().multiply(m), torn);
    return this;
  }
  louvre(w: number, h: number, color: THREE.ColorRepresentation, m: THREE.Matrix4) {
    louvre(this.to.body, w, h, color, this.base.clone().multiply(m));
    return this;
  }
}

interface Fire { x: number; y: number; z: number; s: number; id?: string }
interface Spot { x: number; y: number; z: number; turn: number }

/** Everything that was built, before it's made of anything. */
export interface Yard {
  /** Stone and wood, in one lump for every square of the map. */
  body: THREE.BufferGeometry[];
  /** Whatever shines. There's little enough of it for one lump each. */
  ember: THREE.BufferGeometry; home: THREE.BufferGeometry; lamp: THREE.BufferGeometry;
  /** Lamps that wait for somebody to come along with a light. */
  wicks: Array<{ x: number; y: number; z: number; id: string }>;
  chests: Array<Spot & { id: string }>; lid: THREE.BufferGeometry;
  coals: Array<Spot & { g: THREE.BufferGeometry }>;
  wheel: Spot & { g: THREE.BufferGeometry };
  boom: { at: THREE.Matrix4; g: THREE.BufferGeometry };
  well: THREE.BufferGeometry;
  /** Where the fires are, and whether each is big. */
  fires: Fire[]; smoke: Fire[];
}
/** The whole of it, worked out from the land alone. */
export const yardOf = (land: Vale) => once('works', () => new Builders(land).yard);

/** Everybody who ever built anything in the vale. */
class Builders {
  readonly yard: Yard;
  private readonly fires: Fire[] = [];
  private readonly smoke: Fire[] = [];
  private readonly wicks: Yard['wicks'] = [];
  private readonly chests: Yard['chests'] = [];
  private readonly coals: Yard['coals'] = [];
  private wheel!: Yard['wheel'];
  private boom!: Yard['boom'];
  private readonly work = new Map<number, Record<Stuff, Masonry>>();
  private readonly rnd = seeded(515);

  constructor(private readonly land: Vale) {
    for (const f of land.fixtures) this.make(f);
    this.bridge();
    this.square();
    this.sheepfold();
    const all = (k: Stuff) => [...this.work.values()].filter((w) => !w[k].empty).map((w) => w[k].build());
    const { fires, smoke, wicks, chests, coals, wheel, boom } = this;
    this.yard = {
      body: all('body'), ember: mergeGeometries(all('ember')), home: mergeGeometries(all('home')), lamp: mergeGeometries(all('lamp')),
      wicks, chests, lid: lid(), coals, wheel, boom, fires, smoke,
      well: new Masonry(3).add(new THREE.IcosahedronGeometry(0.58, 1), 0xff7a2a, undefined, 0.07, 0.3).build(),
    };
  }

  private at(x: number, y: number, z: number, turn = 0) {
    const key = Math.floor((x + HALF) / SQUARE) * 100 + Math.floor((z + HALF) / SQUARE);
    if (!this.work.has(key)) this.work.set(key, { body: new Masonry(key + 1), ember: new Masonry(key + 2), home: new Masonry(key + 3), lamp: new Masonry(key + 4) });
    return new Site(this.work.get(key)!, at(x, y, z, turn));
  }

  private make(f: Fixture) {
    const { rnd } = this;
    if (f.kind === 'house') return this.house(f.b, f.y);
    if (f.kind === 'fence') {
      const s = this.at(f.ax, 0, f.az);
      const [dx, dz] = [f.bx - f.ax, f.bz - f.az];
      s.box(0.13, 1.5, 0.13, 0, f.ay + 0.45, 0, PLANK, rnd(), 0.02);
      for (const h of [0.42, 0.86]) s.rod([0, f.ay + h + rnd() * 0.08, 0], [dx, f.by + h + rnd() * 0.08, dz], 0.05, 0.04, 0x8b7059, 5);
      return;
    }
    const s = this.at(f.x, f.y, f.z, 'turn' in f ? f.turn : 0);
    switch (f.kind) {
      case 'lamp': {
        s.box(0.42, 0.3, 0.42, 0, 0.1, 0, OLD, 0.3, 0.03);
        s.rod([0, 0, 0], [0, 3.25, 0], 0.085, 0.06, BEAM);
        s.rod([0, 3.12, 0], [0, 3.3, 0.46], 0.045, 0.035, IRON, 5);
        this.lantern(s, 0, 2.62, 0.44, 1, f.id ? 'body' : 'lamp', f.id ? 0x2c2a30 : AMBER);
        if (!f.id) return;
        // Dark until somebody comes along with a light.
        this.wicks.push({ x: f.x + Math.sin(f.turn) * 0.44, y: f.y + 2.62, z: f.z + Math.cos(f.turn) * 0.44, id: f.id });
        return;
      }
      case 'well': {
        s.put(new THREE.CylinderGeometry(1.45, 1.55, 1.9, 12, 1, true), STONE, at(0, 0, 0), 0.05);
        s.put(new THREE.TorusGeometry(1.42, 0.17, 5, 14).rotateX(Math.PI / 2), 0xa9a2ad, at(0, 0.95, 0), 0.03);
        s.put(new THREE.CircleGeometry(1.4, 16).rotateX(-Math.PI / 2), 0x10182c, at(0, 0.62, 0));
        for (const k of [-1, 1]) s.box(0.2, 3.1, 0.2, 1.42 * k, 1.5, 0, BEAM, 0, 0.02);
        s.box(3.2, 0.16, 0.16, 0, 2.72, 0, BEAM);
        s.rod([-1.3, 2.5, 0], [1.3, 2.5, 0], 0.14, 0.14, PLANK, 8);
        this.roof(s, 3.7, 2.3, 2.95, 1.1, 0x54506e, 4, 6);
        for (let i = 0; i < 9; i++) s.box(0.9, 0.12, 0.7, Math.cos(i * 0.7) * 2.2, -0.02, Math.sin(i * 0.7) * 2.2, OLD, i, 0.06);
        return;
      }
      case 'board': {
        for (const k of [-0.95, 0.95]) s.box(0.16, 2.8, 0.16, k, 1.1, 0, BEAM, 0, 0.02);
        s.box(2.1, 1.35, 0.09, 0, 1.55, 0, PLANK, 0, 0.02);
        this.roof(s, 2.6, 0.9, 2.45, 0.42, 0x54506e, 2, 5);
        for (const [x, y, w, h, r] of [[-0.62, 1.8, 0.42, 0.56, 0.05], [-0.1, 1.65, 0.46, 0.66, -0.04], [0.5, 1.82, 0.4, 0.5, 0.07], [0.42, 1.2, 0.36, 0.32, -0.12], [-0.55, 1.15, 0.5, 0.34, 0.02]]) {
          s.box(w, h, 0.02, x, y, 0.06, PARCHMENT, 0, 0, 0, r);
          s.box(0.05, 0.05, 0.03, x, y + h * 0.4, 0.08, 0xb0382e);
        }
        return;
      }
      case 'hearth': {
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * 6.28;
          s.put(new THREE.IcosahedronGeometry(0.22), OLD, at(Math.cos(a) * 0.72, 0.06, Math.sin(a) * 0.72, a, 0, [1.2, 0.9, 1]), 0.05);
        }
        for (let i = 0; i < 4; i++) s.rod([Math.cos(i * 1.6) * 0.5, 0.05, Math.sin(i * 1.6) * 0.5], [Math.cos(i * 1.6 + 2.9) * 0.2, 0.42, Math.sin(i * 1.6 + 2.9) * 0.2], 0.08, 0.06, 0x3a2a24, 5);
        // The stone that remembers you, with a crumb of the Beacon set in it.
        s.put(new THREE.ExtrudeGeometry(lancetShape(0.95, 2.5), { depth: 0.42, bevelEnabled: false, curveSegments: 4 }).translate(0, 0, -0.21), STONE, at(0, -0.3, -2, 0, -0.05), 0.05);
        s.put(new THREE.CylinderGeometry(0.27, 0.27, 0.1, 9).rotateX(Math.PI / 2), 0x4a4550, at(0, 1.3, -1.83, 0, -0.05));
        s.put(new THREE.DodecahedronGeometry(0.16), 0xff8a34, at(0, 1.3, -1.78, 0.4), 0.02, 0.2, 'ember');
        for (const [x, z, t] of [[1.9, 0.6, 1.2], [-1.8, 0.9, -1.1]]) s.rod([x - Math.sin(t) * 0.8, 0.24, z - Math.cos(t) * 0.8], [x + Math.sin(t) * 0.8, 0.24, z + Math.cos(t) * 0.8], 0.25, 0.23, PLANK, 7);
        this.fires.push({ x: f.x, y: f.y + 0.12, z: f.z, s: 1, id: f.id });
        this.smoke.push({ x: f.x, y: f.y + 1, z: f.z, s: 0.6 });
        return;
      }
      case 'basket':
        s.put(new THREE.CylinderGeometry(0.3, 0.2, 0.3, 9, 1, true), 0xb08a52, at(0, 0.12, 0, 0, 1.1), 0.02);
        for (let i = 0; i < 6; i++) s.put(new THREE.ConeGeometry(0.03, 0.3, 4), 0x5f7a3a, at(0.3 + rnd() * 0.6, 0.04, rnd() * 0.7 - 0.2, rnd() * 6, 1.4));
        return;
      case 'stall': {
        for (const [x, z] of [[-1.5, -0.8], [1.5, -0.8], [-1.5, 0.9], [1.5, 0.9]]) s.box(0.12, 2.5, 0.12, x, 1.2, z, BEAM);
        s.box(3.2, 0.12, 1.1, 0, 0.98, 0.35, PLANK, 0, 0.02);
        s.box(3, 0.9, 0.08, 0, 0.5, 0.86, 0x6d5140);
        for (let i = 0; i < 8; i++) s.box(0.44, 0.05, 2.5, -1.54 + i * 0.44, 2.55, 0.15, i % 2 ? 0xe4d6b6 : 0xa63c3c, 0, 0.01, 0.26);
        for (let i = 0; i < 15; i++) s.put(new THREE.IcosahedronGeometry(0.11), [0xc0562e, 0xd9a03a, 0x7d8f3c][i % 3], at(-1.3 + rnd() * 2.6, 1.13, 0.1 + rnd() * 0.5));
        for (const x of [-1.9, 1.9]) s.put(new THREE.CylinderGeometry(0.34, 0.3, 0.8, 9), 0x86653f, at(x, 0.36, 0.5), 0.015);
        return;
      }
      case 'bench':
        s.box(2, 0.09, 0.45, 0, 0.46, 0, PLANK, 0, 0.02);
        for (const k of [-0.75, 0.75]) s.box(0.12, 0.46, 0.4, k, 0.2, 0, BEAM);
        return;
      case 'sign':
        s.box(0.13, 2.4, 0.13, 0, 1, 0, BEAM, 0.2, 0.02);
        s.box(1.25, 0.28, 0.06, 0.45, 1.95, 0, PLANK, 0, 0.02).box(1, 0.26, 0.06, -0.3, 1.58, 0.06, PLANK, 0.7, 0.02);
        return;
      case 'kiln': {
        s.put(new THREE.SphereGeometry(2.5, 11, 6, 0, 6.29, 0, 1.6), 0x3d342f, at(0, -0.15, 0, 0, 0, [1, 1.05, 1]), 0.13);
        for (let i = 0; i < 9; i++) s.rod([Math.cos(i * 0.7) * 2.6, 0, Math.sin(i * 0.7) * 2.6], [Math.cos(i * 0.7) * 1.1, 2.3, Math.sin(i * 0.7) * 1.1], 0.09, 0.07, BEAM, 5);
        this.smoke.push({ x: f.x, y: f.y + 2.4, z: f.z, s: 1.5 });
        this.vent(f);
        return;
      }
      case 'wheel': return this.waterWheel(f);
      case 'cart': {
        const bed = at(0, 0.62, 0, 0, 0.1, 1, f.id === 'mere' ? 0.32 : -0.2);
        const put = (g: THREE.BufferGeometry, c: number, m: THREE.Matrix4) => s.put(g, c, bed.clone().multiply(m), 0.02);
        for (let i = 0; i < 5; i++) put(new THREE.BoxGeometry(0.34, 0.08, 2.6), PLANK, at(-0.72 + i * 0.36, 0, 0));
        for (const k of [-1, 1]) for (let i = 0; i < 6; i++) if (rnd() < 0.75) put(new THREE.BoxGeometry(0.07, 0.62 * (0.5 + rnd() * 0.6), 0.3), 0x8b6a50, at(0.9 * k, 0.28, -1.1 + i * 0.44, 0, 0, 1, k * -0.15));
        const wheel = (m: THREE.Matrix4) => {
          s.put(new THREE.TorusGeometry(0.58, 0.07, 5, 14), BEAM, m, 0.01);
          for (let i = 0; i < 4; i++) s.put(new THREE.BoxGeometry(0.07, 1.14, 0.06), BEAM, m.clone().multiply(at(0, 0, 0, 0, 0, 1, i * 0.785)));
        };
        wheel(at(1.08, 0.5, 0.5, Math.PI / 2, 0.15));
        wheel(at(-1.9, 0.08, 1.4, 0.3, 1.45));
        s.rod([0.5, 0.5, -1.3], [0.75, 0.1, -3.2], 0.06, 0.05, BEAM, 5).rod([-0.5, 0.5, -1.3], [-0.2, 0.06, -2.2], 0.06, 0.05, BEAM, 5);
        for (let i = 0; i < 6; i++) s.put(new THREE.IcosahedronGeometry(0.34), 0xcbb68c, at(-1.8 + rnd() * 3.4, 0.18, 1.6 + rnd() * 1.4, rnd() * 6, 0, [1.2, 0.72, 0.9]), 0.05);
        s.put(new THREE.PlaneGeometry(1.7, 1.5, 4, 4), 0xd8c9a4, at(-1.5, 0.2, -0.4, 0.5, -1.3), 0.12);
        return;
      }
      case 'chest': {
        s.box(1.05, 0.5, 0.62, 0, 0.24, 0, 0x5f4431, 0, 0.01);
        for (const k of [-0.4, 0, 0.4]) s.box(0.08, 0.53, 0.66, k, 0.25, 0, BRASS);
        this.chests.push({ x: f.x, y: f.y, z: f.z, turn: f.turn, id: f.id });
        return;
      }
      case 'listener': {
        // Nine hooded figures, or nine stones that the rain has made look like it. Every one of them is looking up.
        const { h } = f;
        s.put(new THREE.CylinderGeometry(0.5, 0.95, h * 0.78, 9, 4), OLD, at(0, h * 0.36, 0, 0, 0, [1.05, 1, 0.82]), 0.09);
        s.put(new THREE.SphereGeometry(0.62, 9, 7), OLD, at(0, h * 0.82, 0, 0, -0.75, [0.92, 1.25, 1]), 0.07);
        s.put(new THREE.SphereGeometry(0.4, 8, 6), 0x2c2a3a, at(0, h * 0.86, 0.36, 0, -0.7, [0.85, 1.1, 0.6]), 0.02);
        for (const k of [-1, 1]) s.put(new THREE.SphereGeometry(0.065, 6, 5), 0xffa04a, at(0.13 * k, h * 0.89, 0.58), 0, 0.05, 'home');
        s.box(1.15, 0.24, 0.35, 0, h * 0.44, 0.5, OLD, 0, 0.06, 0, 0.1);
        for (let i = 0; i < 3; i++) s.box(0.9, 0.3, 0.7, (rnd() - 0.5) * 2, 0.02, (rnd() - 0.5) * 2, 0x55632f, rnd() * 3, 0.1);
        return;
      }
      case 'ruin': return this.ruin(s, f.long, f.h);
      case 'arch': {
        const m = at(0, -0.3, 0);
        s.put(lancetFrame(f.w, f.h, 0.6, 1), STONE, m, 0.07);
        s.put(lancetFrame(f.w - 0.5, f.h - 0.5, 0.25, 0.5), 0xa9a2ad, m, 0.02);
        for (const k of [-1, 1]) {
          s.box(1.3, 1.2, 1.7, (f.w / 2 + 0.35) * k, 0.2, 0, OLD, 0, 0.08);
          s.box(0.8, f.h * 0.5, 1.7, (f.w / 2 + 0.9) * k, f.h * 0.22, 0, OLD, 0, 0.09);
        }
        // Whatever cloth is left.
        const top = f.h - f.w * 0.95;
        s.rod([-f.w / 2, top, 0], [f.w / 2, top, 0], 0.1, 0.1, BEAM);
        s.banner(f.w * 0.62, top * 0.85, PALETTE[f.hue].tint, at(0, top, 0), 0.25);
        return;
      }
      case 'step': s.put(new THREE.CylinderGeometry(f.r, f.r * 0.8, 1.6, 9), STONE, at(0, -0.8, 0, f.x), 0.07); return;
      case 'plate': return this.plate(s, f.h, f.lean);
      case 'hull': return this.wreck(s);
      case 'gate': return this.bulkhead(s, f);
      case 'ladder': return this.ferry(s);
      case 'bale': s.put(new THREE.CylinderGeometry(0.85, 0.85, 1.25, 12).rotateZ(Math.PI / 2), 0xcfa04c, at(0, 0.75, 0), 0.05); return;
      case 'crate': {
        const k = f.s;
        s.box(k, k, k, 0, k / 2, 0, PLANK, 0, 0.01);
        for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) s.box(0.1, k * 1.03, 0.1, x * k * 0.48, k / 2, z * k * 0.48, BEAM);
        for (const y of [0.05, 0.95]) for (const z of [-1, 1]) s.box(k * 1.04, 0.1, 0.08, 0, y * k, z * k * 0.5, BEAM);
      }
    }
  }

  private lantern(s: Site, x: number, y: number, z: number, k: number, where: Stuff = 'lamp', color: THREE.ColorRepresentation = AMBER) {
    s.put(new THREE.CylinderGeometry(0.13 * k, 0.1 * k, 0.3 * k, 6), color, at(x, y, z), 0, 0.05, where);
    s.put(new THREE.ConeGeometry(0.2 * k, 0.22 * k, 6), IRON, at(x, y + 0.26 * k, z));
    s.put(new THREE.CylinderGeometry(0.15 * k, 0.12 * k, 0.06 * k, 6), IRON, at(x, y - 0.17 * k, z));
    s.rod([x, y + 0.34 * k, z], [x, y + 0.62 * k, z], 0.015, 0.015, IRON, 4);
    for (let i = 0; i < 3; i++) s.rod([x + Math.cos(i * 2.1) * 0.14 * k, y - 0.15 * k, z + Math.sin(i * 2.1) * 0.14 * k], [x + Math.cos(i * 2.1) * 0.14 * k, y + 0.16 * k, z + Math.sin(i * 2.1) * 0.14 * k], 0.014, 0.014, IRON, 4);
  }

  /** The holes round the bottom of a charcoal heap, and the cracks above them, with the fire showing through. */
  private vent(f: { x: number; y: number; z: number; turn: number }) {
    const { rnd } = this;
    const pos: number[] = [], col: number[] = [];
    /** A spot on the outside of the heap. */
    const out = (a: number, e: number): [number, number, number] => [Math.cos(a) * Math.cos(e) * 2.58, -0.15 + Math.sin(e) * 2.7, Math.sin(a) * Math.cos(e) * 2.58];
    const tri = (...ps: Array<[a: number, e: number, k: number]>) => { for (const [a, e, k] of ps) { pos.push(...out(a, e)); col.push(k, k ** 1.6 * 0.42, k ** 3 * 0.1); } };
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7 + 0.35;
      const [w, h] = [0.1 + rnd() * 0.05, 0.36 + rnd() * 0.08];
      // An arch, hottest in the middle.
      const rim: Array<[number, number]> = [[-w, 0.09], [-w, h - 0.1], [-w * 0.6, h - 0.02], [0, h], [w * 0.6, h - 0.02], [w, h - 0.1], [w, 0.09]];
      for (let k = 0; k < rim.length; k++) {
        const [p, q] = [rim[k], rim[(k + 1) % rim.length]];
        tri([a, 0.2, 1.7], [a + p[0], p[1], 0.55], [a + q[0], q[1], 0.55]);
      }
      // And up from there, wherever the turf has split.
      let [x, y] = [a, h + 0.06];
      for (let k = 0; k < 6 && y < 1.25; k++) {
        const [nx, ny] = [x + (rnd() - 0.5) * 0.26, y + 0.1 + rnd() * 0.08];
        const [t, u] = [0.022 * (1 - k / 7), 0.022 * (1 - (k + 1) / 7)];
        const [hot, cool] = [1 - k * 0.13, 1 - (k + 1) * 0.13];
        tri([x - t, y, hot], [x + t, y, hot], [nx - u, ny, cool]);
        tri([x + t, y, hot], [nx + u, ny, cool], [nx - u, ny, cool]);
        [x, y] = [nx, ny];
      }
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.coals.push({ x: f.x, y: f.y, z: f.z, turn: f.turn, g });
  }

  /** A pitched roof in rows of shingles, its ridge along x. */
  private roof(s: Site, w: number, d: number, y: number, rise: number, color: number, rows: number, across: number, x0 = 0, z0 = 0) {
    const { rnd } = this;
    const long = Math.hypot(d / 2, rise);
    const tilt = Math.atan2(rise, d / 2);
    const c = new THREE.Color(color);
    s.made(color === 0x8f7d48 ? Made.turf : Made.slate);
    for (const side of [1, -1]) for (let r = 0; r < rows; r++) {
      const t = (r + 0.5) / rows;
      for (let i = 0; i < across; i++) {
        const wide = w / across;
        const tone = c.clone().multiplyScalar(0.78 + rnd() * 0.36).lerp(MOSS, rnd() < 0.12 ? 0.5 : 0);
        s.box(wide * 0.98, 0.09, (long / rows) * 1.32, x0 - w / 2 + (i + 0.5) * wide + (r % 2 ? 0.05 : -0.05), y + rise * (1 - t) + 0.05 + rnd() * 0.03, z0 + side * (d / 2) * t, tone, 0, 0.015, side * (tilt - 0.06), 0);
      }
    }
    s.made();
    s.box(w + 0.12, 0.16, 0.24, x0, y + rise + 0.07, z0, BEAM, 0, 0.02);
  }

  private house(b: Building, y: number) {
    const { rnd } = this;
    const s = this.at(b.x, y, b.z, b.turn);
    const { w, d, h, hue } = b;
    const [hw, hd] = [w / 2, d / 2];
    const stony = b.style === 'smithy' || b.style === 'mill' || b.style === 'hall';
    const raised = b.id === 'sedge' ? 1.35 : 0;
    const wall = b.style === 'hut' ? 0x8a6a50 : stony ? STONE : new THREE.Color(PLASTER).lerp(new THREE.Color(PALETTE[hue].tint), 0.12);
    const tiles = b.style === 'hut' ? 0x8f7d48 : { cottage: [0x8a4b39, 0x6d5470, 0x77643f][b.id.charCodeAt(1) % 3], inn: 0x964a35, smithy: 0x4d4a5c, hall: 0x49567c, mill: 0x5d5570 }[b.style];
    const rise = d * (b.style === 'hall' ? 0.78 : 0.66);
    const eave = 0.62;

    if (raised) {
      for (const x of [-hw + 0.2, 0, hw - 0.2]) for (const z of [-hd + 0.2, hd - 0.2]) s.rod([x * 1.12, -1.2, z * 1.12], [x, raised + 0.1, z], 0.15, 0.13, BEAM, 6);
      for (const z of [-hd + 0.3, hd - 0.3]) s.rod([-hw, 0.2, z], [hw, raised, z], 0.06, 0.06, PLANK, 5).rod([hw, 0.2, z], [-hw, raised, z], 0.06, 0.06, PLANK, 5);
      s.box(w + 0.7, 0.16, d + 0.9, 0, raised, 0.15, PLANK, 0, 0.02);
      for (let i = 0; i < 5; i++) s.box(1.3, 0.08, 0.3, 0, 0.15 + i * 0.27, hd + 1.85 - i * 0.3, PLANK, 0, 0.02);
    } else {
      // Footings, big enough to swallow a slope.
      s.box(w + 0.3, 1.9, d + 0.3, 0, -0.5, 0, OLD, 0, 0.04);
      for (let i = 0; i < w * 2.4; i++) {
        const side = i % 2 ? 1 : -1;
        s.box(0.55 + rnd() * 0.4, 0.3 + rnd() * 0.18, 0.22, (rnd() - 0.5) * w, 0.1 + rnd() * 0.25, side * (hd + 0.12), STONE, 0, 0.05);
      }
    }
    s.made(b.style === 'hut' ? Made.wood : stony ? Made.stone : Made.plaster);
    s.box(w, h - raised, d, 0, raised + (h - raised) / 2, 0, wall, 0, 0.01);
    // The gables, as one long prism.
    const gable = new THREE.Shape();
    gable.moveTo(-hd, 0); gable.lineTo(hd, 0); gable.lineTo(0, rise); gable.closePath();
    s.put(new THREE.ExtrudeGeometry(gable, { depth: w, bevelEnabled: false }).translate(0, 0, -hw).rotateY(Math.PI / 2), wall, at(0, h, 0), 0.01);
    s.made();
    this.roof(s, w + 1, d + eave * 2, h - eave * (rise / hd) * 0.55, rise + eave * (rise / hd) * 0.55, tiles, Math.round(d * 1.25), Math.round(w * 0.95));
    for (const k of [-1, 1]) for (const z of [-1, 1]) {
      // Barge boards.
      s.rod([(hw + 0.48) * k, h - 0.36, z * (hd + eave * 0.96)], [(hw + 0.48) * k, h + rise + 0.05, 0], 0.09, 0.09, BEAM, 4);
    }

    const post = (x: number, z: number, y0 = raised, y1 = h) => s.box(0.24, y1 - y0, 0.24, x, (y0 + y1) / 2, z, BEAM, 0, 0.015);
    for (const x of [-hw, hw]) for (const z of [-hd, hd]) if (stony) s.box(0.5, h, 0.5, x, h / 2, z, 0xa39ca6, 0, 0.04); else post(x, z);
    if (!stony && b.style !== 'hut') {
      const levels = b.style === 'inn' ? [0.62, h / 2 + 0.2, h - 0.1] : [0.62, h - 0.1];
      for (const z of [-hd, hd]) {
        for (const yy of levels) s.box(w + 0.1, 0.2, 0.2, 0, yy, z, BEAM, 0, 0.01);
        const bays = Math.round(w / 2.2);
        for (let i = 1; i < bays; i++) post(-hw + (w * i) / bays, z, 0.6);
        for (const k of [-1, 1]) s.box(0.16, 1.9, 0.12, k * (hw - 0.75), h - 1.05, z * 1.004, BEAM, 0, 0.01, 0, k * 0.72);
      }
      for (const x of [-hw, hw]) {
        for (const yy of [...levels, h + rise * 0.42]) s.box(0.2, 0.2, yy > h ? d * 0.56 : d, x, yy, 0, BEAM, 0, 0.01);
        s.box(0.18, rise * 0.92, 0.18, x, h + rise * 0.46, 0, BEAM);
        for (const k of [-1, 1]) s.box(0.12, 1.9, 0.16, x * 1.002, h - 1.05, k * (hd - 0.75), BEAM, 0, 0.01, k * 0.72);
      }
    } else if (b.style === 'hut') {
      for (const z of [-hd, hd]) for (let i = 0; i < w * 2.6; i++) s.box(0.36, h - raised + 0.05, 0.08, -hw + 0.2 + i * 0.385, raised + (h - raised) / 2, z * 1.01, [PLANK, 0x8b6a50, 0x72563f][i % 3], 0, 0.015);
    } else {
      // Coursed stone: a scatter of proud blocks is enough to say it.
      for (let i = 0; i < w * h * 0.9; i++) {
        const front = i % 2 === 0;
        const u = (rnd() - 0.5) * (front ? w : d) * 0.94;
        const yy = 0.5 + rnd() * (h - 0.7);
        const k = rnd() < 0.5 ? 1 : -1;
        if (front) s.box(0.6, 0.3, 0.12, u, yy, k * hd, 0xa19aa5, 0, 0.03); else s.box(0.12, 0.3, 0.6, k * hw, yy, u, 0x827c8a, 0, 0.03);
      }
    }

    // Way in.
    const door = b.style === 'mill' ? -hw + 1.7 : b.style === 'inn' ? -1.4 : b.style === 'smithy' ? -hw + 1.4 : 0;
    const dw = b.style === 'inn' || b.style === 'hall' ? 1.7 : 1.15;
    const dh = b.style === 'inn' || b.style === 'hall' ? 2.7 : 2.2;
    s.put(lancetFrame(dw, dh, 0.17, 0.42), stony ? 0xa9a2ad : BEAM, at(door, raised + 0.02, hd), 0.015);
    s.put(new THREE.ShapeGeometry(lancetShape(dw, dh), 5), 0x6b4a34, at(door, raised + 0.03, hd + 0.13));
    for (const k of [-0.28, 0, 0.28]) s.box(0.035, dh * 0.8, 0.03, door + k * dw, raised + dh * 0.42, hd + 0.14, 0x3a2820);
    for (const yy of [0.25, 0.62]) s.box(dw * 0.86, 0.07, 0.04, door, raised + dh * yy, hd + 0.15, IRON);
    if (!raised) s.box(dw + 0.8, 0.24, 0.9, door, 0.02, hd + 0.5, STONE, 0, 0.04);
    s.put(new THREE.SphereGeometry(0.06, 6, 4), BRASS, at(door + dw * 0.3, raised + 1.05, hd + 0.18));

    // Shutters on every side that has room for them.
    const place = (u: number, yy: number, side: 'z' | 'x', k: number, ww: number, hh: number, color = hue) => {
      const m = side === 'z' ? at(u, yy, k * (hd + 0.06), k > 0 ? 0 : Math.PI) : at(k * (hw + 0.06), yy, u, (k * Math.PI) / 2);
      s.made(stony ? undefined : Made.wood);
      s.shutters(ww, hh, m, painted(color), stony ? 0xa9a2ad : BEAM);
      s.made();
      if (b.style === 'cottage' && side === 'z' && k > 0) {
        s.box(ww + 0.5, 0.2, 0.3, u, yy - 0.12, hd + 0.24, PLANK);
        for (let i = 0; i < 6; i++) s.put(new THREE.IcosahedronGeometry(0.1), [0xd9534f, 0xe8b84f, 0x6d8f3f, 0xc77fd0][i % 4], at(u - ww * 0.6 + i * ww * 0.24, yy + 0.06, hd + 0.26));
      }
    };
    if (b.style === 'hall') {
      for (const u of [-hw + 1.6, -hw + 3.2, hw - 3.2, hw - 1.6]) for (const k of [1, -1]) place(u, 1.1, 'z', k, 1, 2.2, k > 0 ? hue : (hue + 3) % 6);
      for (const k of [1, -1]) s.banner(1.7, 3.6, PALETTE[hue].tint, at(k * (hw + 0.12), 5.4, 0, (k * Math.PI) / 2));
    } else if (b.style === 'inn') {
      for (const u of [-hw + 1.4, 1.1, 3.1, hw - 1.3]) place(u, 0.95, 'z', 1, 0.85, 1.5);
      for (const u of [-hw + 1.5, -hw + 3.9, 0, 2.4, hw - 1.5]) for (const k of [1, -1]) place(u, h / 2 + 0.65, 'z', k, 0.75, 1.5, (hue + Math.abs(Math.round(u))) % 5);
      for (const k of [1, -1]) { place(-1.8, 1, 'x', k, 0.8, 1.5); place(1.8, 1, 'x', k, 0.8, 1.5); place(0, h + 0.5, 'x', k, 0.9, 1.9); }
    } else {
      const up = raised + (b.style === 'mill' ? 3.6 : 1.05);
      place(hw - 1.4, up, 'z', 1, 0.8, 1.4);
      if (door === 0) place(-hw + 1.4, up, 'z', 1, 0.8, 1.4);
      place(0, up, 'z', -1, 0.8, 1.4);
      for (const k of [1, -1]) place(0, h + 0.15, 'x', k, 0.7, 1.4, (hue + 2) % 6);
    }

    // A chimney with something cooking under it.
    if (b.style !== 'hall' && b.id !== 'lambhut') {
      const big = b.style === 'smithy' ? 1.5 : 1;
      const [cx, cz] = [hw * 0.62, -hd * 0.45];
      const top = h + rise * 0.55 + 1.7;
      s.box(0.95 * big, top - h * 0.6, 0.95 * big, cx, (top + h * 0.6) / 2, cz, stony ? OLD : STONE, 0, 0.05);
      s.box(1.2 * big, 0.22, 1.2 * big, cx, top, cz, 0xa9a2ad, 0, 0.03);
      s.put(new THREE.CylinderGeometry(0.2, 0.26, 0.55, 7), RUST, at(cx, top + 0.35, cz));
      const [c, n] = [Math.cos(b.turn), Math.sin(b.turn)];
      this.smoke.push({ x: b.x + cx * c + cz * n, y: y + top + 0.6, z: b.z - cx * n + cz * c, s: big });
    }

    // What the place is for.
    if (b.style === 'inn') {
      s.box(0.12, 0.12, 1.5, -hw + 0.4, h / 2 + 0.7, hd + 0.75, BEAM);
      s.put(lancetFrame(0.8, 1.15, 0.07, 0.08), IRON, at(-hw + 0.4, h / 2 - 0.62, hd + 0.95, Math.PI / 2));
      s.put(new THREE.ShapeGeometry(lancetShape(0.8, 1.15), 5), 0x8a5f34, at(-hw + 0.37, h / 2 - 0.62, hd + 0.95, Math.PI / 2)).put(new THREE.ShapeGeometry(lancetShape(0.8, 1.15), 5), 0x8a5f34, at(-hw + 0.43, h / 2 - 0.62, hd + 0.95, -Math.PI / 2));
      this.lantern(s, -hw + 0.4, h / 2 - 0.16, hd + 0.95, 0.9, 'home');
      for (const x of [door - 1.3, door + 1.3]) this.lantern(s, x, 2.3, hd + 0.34, 1, 'home');
      for (const [x, z] of [[3, hd + 2.2], [5.4, hd + 1.7]]) {
        s.put(new THREE.CylinderGeometry(0.62, 0.62, 0.09, 10), PLANK, at(x, 0.86, z)).rod([x, 0, z], [x, 0.84, z], 0.09, 0.09, BEAM);
        for (let i = 0; i < 3; i++) s.put(new THREE.CylinderGeometry(0.22, 0.2, 0.48, 8), 0x86653f, at(x + Math.cos(i * 2.1 + x) * 1.05, 0.22, z + Math.sin(i * 2.1 + x) * 1.05));
      }
      for (let i = 0; i < 4; i++) s.put(new THREE.CylinderGeometry(0.4, 0.36, 0.95, 10), 0x86653f, at(hw + 0.7, 0.45, -2 + i * 0.95), 0.015);
    }
    if (b.style === 'smithy') {
      for (const x of [-0.2, hw - 0.15]) s.box(0.2, 2.6, 0.2, x, 1.25, hd + 2.5, BEAM, 0, 0.02);
      for (let i = 0; i < 7; i++) s.box(0.74, 0.08, 3.1, -0.2 + i * 0.72, 2.92, hd + 1.35, [PLANK, 0x8b6a50][i % 2], 0, 0.02, 0.2);
      s.box(1.9, 1, 1.1, hw - 1.5, 0.45, hd + 0.7, OLD, 0, 0.05);
      s.put(new THREE.CircleGeometry(0.55, 9).rotateX(-Math.PI / 2), 0xff7a2a, at(hw - 1.5, 0.97, hd + 0.7), 0, 0, 'home');
      s.put(new THREE.CylinderGeometry(0.26, 0.32, 0.6, 8), BEAM, at(1.1, 0.28, hd + 1.7));
      s.box(0.75, 0.22, 0.26, 1.1, 0.72, hd + 1.7, 0x4a4a58, 0.3).box(0.34, 0.14, 0.22, 1.1, 0.55, hd + 1.7, 0x4a4a58, 0.3);
      for (let i = 0; i < 5; i++) s.rod([-hw + 0.6 + i * 0.3, 0.2, hd + 0.25], [-hw + 0.6 + i * 0.3, 1.6, hd + 0.18], 0.025, 0.02, i % 2 ? 0x8d8d9c : BRASS, 5);
    }
    if (b.style === 'hall') {
      // A little belfry on the ridge. It has never been rung for anything good.
      const top = h + rise;
      for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) s.box(0.2, 1.9, 0.2, x, top + 0.8, z, BEAM);
      s.put(new THREE.ConeGeometry(1.25, 2.6, 4).rotateY(Math.PI / 4), tiles, at(0, top + 3, 0), 0.03);
      s.put(new THREE.LatheGeometry([[0, 0.62], [0.2, 0.6], [0.28, 0.3], [0.42, 0]].map(([x, yy]) => new THREE.Vector2(x, yy)), 10), BRASS, at(0, top + 0.8, 0));
      for (const x of [-1.5, 1.5]) this.lantern(s, x, 2.4, hd + 0.4, 1.1, 'home');
    }
    if (b.style === 'cottage') {
      s.put(new THREE.CylinderGeometry(0.36, 0.33, 0.85, 10), 0x86653f, at(-hw - 0.5, 0.4, hd - 0.7), 0.015);
      for (let i = 0; i < 9; i++) s.rod([hw + 0.2, 0.16 + Math.floor(i / 3) * 0.26, -0.9 + (i % 3) * 0.3], [hw + 1.05, 0.16 + Math.floor(i / 3) * 0.26, -0.9 + (i % 3) * 0.3], 0.12, 0.12, [0x9a7a58, 0x8b6a50][i % 2], 6);
      if (hue === Hue.emerald) for (let i = 0; i < 5; i++) s.put(new THREE.ConeGeometry(0.09, 0.4, 5), 0x6d8f3f, at(-hw + 0.7 + i * 0.4, 1.9, hd + 0.2, 0, Math.PI));
    }
    if (b.style === 'mill') {
      // Its own way up, and sacks waiting by the door.
      for (let i = 0; i < 5; i++) s.put(new THREE.IcosahedronGeometry(0.36), 0xcbb68c, at(door + 1.4 + (i % 3) * 0.62, 0.2 + Math.floor(i / 3) * 0.42, hd + 0.6, i, 0, [1.1, 0.72, 0.85]), 0.04);
      s.box(0.2, 0.2, 2, 0.6, h + rise * 0.5, hd + 0.3, BEAM);
      s.rod([0.6, h + rise * 0.5, hd + 1.2], [0.6, 3.2, hd + 1.2], 0.02, 0.02, 0xcbb68c, 4);
    }
    if (b.style === 'hut') {
      const lx = 1.6;
      this.lantern(s, lx, 2.1, hd + 0.5, 1, 'home', b.id === 'sedge' ? 0x9fe8b0 : AMBER);
      if (b.id === 'sedge') for (let i = 0; i < 7; i++) {
        // Somebody here casts iron, and hangs up the small pieces to hear them.
        const x = -hw + 0.4 + i * 0.8;
        s.rod([x, h - 0.1, hd + 0.5], [x, h - 0.7 - (i % 3) * 0.25, hd + 0.5], 0.008, 0.008, IRON, 3);
        s.box(0.16, 0.24, 0.03, x, h - 0.82 - (i % 3) * 0.25, hd + 0.5, i % 3 ? 0x3a3944 : BRASS, i, 0.01);
      }
    }
  }

  private waterWheel(f: { x: number; y: number; z: number; turn: number }) {
    const w = new Masonry(71);
    for (const z of [-0.75, 0.75]) {
      w.add(new THREE.TorusGeometry(3.1, 0.12, 5, 22), BEAM, at(0, 0, z), 0.01);
      w.add(new THREE.TorusGeometry(2.4, 0.08, 4, 22), PLANK, at(0, 0, z), 0.01);
      for (let i = 0; i < 6; i++) w.add(new THREE.BoxGeometry(0.16, 6.1, 0.1), BEAM, at(0, 0, z, 0, 0, 1, (i / 6) * Math.PI), 0.01);
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      w.add(new THREE.BoxGeometry(0.75, 0.07, 1.5), [PLANK, 0x6a7a58][i % 2], at(Math.cos(a) * 2.78, Math.sin(a) * 2.78, 0, 0, 0, 1, a + 0.35), 0.02);
    }
    w.add(new THREE.CylinderGeometry(0.2, 0.2, 5, 8).rotateX(Math.PI / 2), IRON, at(0, 0, 1.4));
    this.wheel = { x: f.x, y: 1.75, z: f.z, turn: f.turn + Math.PI / 2, g: w.build() };
  }

  private ruin(s: Site, long: number, h: number) {
    const { rnd } = this;
    const n = Math.max(3, Math.round(long / 0.85));
    const phase = rnd() * 9;
    const hole = h > 3.2 ? Math.floor(n / 2) : -9;
    s.box(long + 0.5, 0.9, 1.25, 0, -0.1, 0, OLD, 0, 0.09);
    for (let i = 0; i < n; i++) {
      const x = -long / 2 + (i + 0.5) * (long / n);
      const top = h * (0.62 + 0.38 * Math.sin(i * 1.1 + phase));
      for (let y = 0.3, r = 0; y < top; y += 0.52, r++) {
        if (Math.abs(i - hole) <= 0 && y > 0.9 && y < h * 0.72) continue;
        s.box((long / n) * (0.96 + rnd() * 0.08), 0.54, 0.8 + rnd() * 0.12, x + (r % 2 ? 0.16 : -0.12), y + 0.24, 0, rnd() < 0.18 ? 0x65704a : rnd() < 0.4 ? OLD : STONE, 0, 0.05);
      }
    }
    if (hole > 0) {
      const x = -long / 2 + (hole + 0.5) * (long / n);
      s.put(lancetFrame(long / n * 0.92, h * 0.72, 0.14, 0.95), 0xa9a2ad, at(x, 0.5, 0), 0.03);
    }
    for (let i = 0; i < 6; i++) s.box(0.5 + rnd() * 0.5, 0.4, 0.5, (rnd() - 0.5) * long * 1.2, 0.05, (rnd() < 0.5 ? -1 : 1) * (0.9 + rnd() * 1.4), STONE, rnd() * 3, 0.1);
  }

  /** A piece of the Beacon's cage: iron plates, bent and riveted, with the heat still in the seams. */
  private plate(s: Site, h: number, lean: number) {
    const { rnd } = this;
    const rows = Math.max(2, Math.round(h / 2.1));
    const cols = h > 5 ? 3 : 2;
    const wide = h * (h > 5 ? 0.42 : 0.55);
    const m = at(0, -0.4, 0, 0, lean * 0.8, 1, lean * 0.6);
    const thick = 0.09 + h * 0.012;
    // Curved across, the way the side of a cage is.
    const grid = Array.from({ length: rows + 1 }, (_, r) => Array.from({ length: cols + 1 }, (_, c) => {
      const t = r / rows;
      const w = wide * (1 - t * 0.45) * (r === rows ? 0.6 : 1);
      const u = (c / cols - 0.5) * 2;
      return [u * w * 0.5 + (rnd() - 0.5) * wide * 0.12, t * h * (r === rows ? 0.84 + rnd() * 0.24 : 1) + (r && r < rows ? (rnd() - 0.5) * h * 0.07 : 0), -u * u * wide * 0.13] as P3;
    }));
    const mid = new THREE.Vector3();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (h > 5 && r && rnd() < 0.1) continue;
      const four = [grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]];
      mid.set(0, 0, 0);
      for (const [x, y, z] of four) mid.add(new THREE.Vector3(x / 4, y / 4, z / 4));
      // Each plate stops short of its neighbours, and stands out from the coals behind.
      const at4 = (z: number, k: number) => four.map((q) => new THREE.Vector3(...q).sub(mid).multiplyScalar(k).add(mid).add(new THREE.Vector3(0, 0, z)));
      const [front, back] = [at4(thick / 2, 0.93), at4(-thick / 2, 0.93)];
      const pos: number[] = [];
      const quad = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3) => { for (const v of [a, b, d, a, d, e]) pos.push(v.x, v.y, v.z); };
      quad(front[0], front[1], front[2], front[3]);
      quad(back[1], back[0], back[3], back[2]);
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(front[j], front[i], back[i], back[j]); }
      s.put(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)), [0x2f2d38, 0x3a3640, 0x4a3530, 0x5a3c30][Math.floor(rnd() * 4)], m, 0, 0.12);
      for (const q of front) if (rnd() < 0.8) s.put(new THREE.SphereGeometry(0.05 + h * 0.006, 5, 4), 0x5d5560, m.clone().multiply(at(q.x * 0.9 + mid.x * 0.1, q.y * 0.9 + mid.y * 0.1, q.z)));
      const seam = at4(0, 1.0);
      const hot = (p: THREE.Vector3, q: THREE.Vector3) => { if (rnd() < 0.62) s.put(rod([p.x, p.y, p.z], [q.x, q.y, q.z], 0.03 + h * 0.004, 0.03 + h * 0.004, 4), COAL, m, 0, 0.3, 'ember'); };
      if (r) hot(seam[0], seam[1]);
      if (c) hot(seam[0], seam[3]);
    }
    for (const c of [0, cols]) for (let r = 0; r < rows; r++) s.put(rod(grid[r][c], grid[r + 1][c], 0.09 + h * 0.012, 0.08 + h * 0.01, 6), 0x26242d, m);
    for (let i = 0; i < 7; i++) s.put(new THREE.DodecahedronGeometry(0.16 + rnd() * 0.24), i % 3 ? 0x2a272e : COAL, at((rnd() - 0.5) * 2.6, 0.05, (rnd() - 0.5) * 2.6, rnd() * 6, rnd() * 3), 0.04, 0.2, i % 3 ? 'body' : 'ember');
  }

  /** The Candour, on her keel, with her ribs open to the sky. */
  private wreck(s: Site) {
    const { rnd } = this;
    const half = (u: number) => {
      const pts = [[-17, 5.6], [0, 6.4], [13, 4.4], [20, 0.6]];
      const i = Math.max(1, pts.findIndex(([x]) => x >= u));
      const [a, b] = [pts[i - 1], pts[i]];
      return a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0]);
    };
    const bulge = (y: number) => 1 + 0.16 * Math.sin(Math.min(1, y / 6) * Math.PI);
    for (const side of [-1, 1]) for (let u = -17; u < 19.2; u += 1.9) {
      const [a, b] = [half(u), half(u + 1.9)];
      const turn = Math.atan2(side * (a - b), 1.9);
      for (let r = 0; r < 5; r++) {
        const y = 0.3 + r * 1.25;
        if (rnd() < 0.08 + r * 0.12) continue;
        s.box(1.98, 1.22, 0.28, u + 0.95, y + 0.3, side * ((a + b) / 2) * bulge(y), rnd() < 0.3 ? RUST : rnd() < 0.5 ? HULL : 0x8d8078, turn, 0.04, side * (0.1 - r * 0.07));
      }
    }
    // Ribs: a nave with the roof gone.
    for (let u = -15; u < 17; u += 3.6) {
      const w = half(u);
      const top = 6.8 + w * 0.7;
      const whole = Math.abs(u + 4) < 7;
      for (const side of [-1, 1]) {
        const end = whole ? 1 : 0.45 + rnd() * 0.3;
        let last: P3 = [u, -0.5, side * w * 0.92];
        for (let k = 1; k <= 7; k++) {
          const t = (k / 7) * end;
          const next: P3 = [u, -0.5 + (top + 0.5) * (1 - (1 - t) ** 1.7), side * w * 1.04 * (1 - t ** 2.6)];
          s.rod(last, next, 0.24 - t * 0.09, 0.23 - t * 0.09, 0x5b5464, 6);
          last = next;
        }
      }
    }
    s.rod([-15, 11.3, 0], [2.6, 10.9, 0], 0.2, 0.18, 0x5b5464);
    // Her decks, as far as they go, and what's left of the bow.
    for (let i = 0; i < 26; i++) s.box(2.2 + rnd() * 1.6, 0.1, 0.42, -14 + rnd() * 26, 0.02, (rnd() - 0.5) * 7, PLANK, (rnd() - 0.5) * 0.7, 0.03);
    s.rod([17, 0.3, 0], [25, 5.4, 0], 0.34, 0.12, BRASS, 7);
    for (const [z, h] of [[-2.6, 3.2], [0, 4.4], [2.6, 3.2]]) s.louvre(1.5, h, 0x7d6a5c, at(-17.1, 2.2, z, -Math.PI / 2, -0.06)).put(lancetFrame(1.5, h, 0.14, 0.3), 0x5b5464, at(-17, 2.2, z, -Math.PI / 2, -0.06));
    for (const z of [-3.4, 3.4]) {
      s.put(new THREE.LatheGeometry([[0.5, 0], [0.7, 0.6], [1.3, 1.7], [1.6, 2.9], [1.5, 2.9], [0.6, 0.7]].map(([x, y]) => new THREE.Vector2(x, y)), 14).rotateZ(Math.PI / 2), 0x4c4048, at(-17, 1.6, z, 0, 0, 1, 0.12), 0.05);
    }
    // The mast, lying across her.
    s.rod([5, 7.6, -7.5], [9.5, 0.2, 9], 0.32, 0.2, BEAM, 7);
    for (let i = 0; i < 5; i++) s.put(new THREE.PlaneGeometry(2.6, 2.2, 4, 4), 0xb7aa92, at(6 + i * 0.7, 5.4 - i * 1.1, -4 + i * 2.5, 0.4, 0.3 + rnd() * 0.4), 0.2);
    for (let i = 0; i < 14; i++) {
      const a = rnd() * 6.28;
      s.box(1 + rnd() * 1.6, 0.16, 0.8, Math.cos(a) * 21, 0.05, Math.sin(a) * 10, rnd() < 0.5 ? RUST : HULL, rnd() * 3, 0.07, rnd() * 0.5);
    }
  }

  /** A door from a ship so big that this was one of the small ones. */
  private bulkhead(s: Site, f: { x: number; y: number; z: number; turn: number }) {
    const { rnd } = this;
    const outer = new THREE.Shape();
    const round = (p: THREE.Shape | THREE.Path, w: number, low: number, high: number, r: number) => {
      p.moveTo(-w + r, low); p.lineTo(w - r, low); p.quadraticCurveTo(w, low, w, low + r); p.lineTo(w, high - r); p.quadraticCurveTo(w, high, w - r, high);
      p.lineTo(-w + r, high); p.quadraticCurveTo(-w, high, -w, high - r); p.lineTo(-w, low + r); p.quadraticCurveTo(-w, low, -w + r, low);
    };
    round(outer, 13.4, -4, 12.4, 3);
    const hole = new THREE.Path();
    round(hole, 4.1, -0.35, 8.4, 2);
    outer.holes.push(hole);
    s.put(new THREE.ExtrudeGeometry(outer, { depth: 1.3, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, -0.65), HULL, undefined, 0.02);
    const lip = new THREE.Shape();
    round(lip, 5, -1.2, 9.3, 2.5);
    const inner = new THREE.Path();
    round(inner, 4.1, -0.35, 8.4, 2);
    lip.holes.push(inner);
    s.put(new THREE.ExtrudeGeometry(lip, { depth: 2.1, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -1.05), IRON, undefined, 0.01);
    for (let i = 0; i < 30; i++) {
      const u = i / 30;
      const [x, y] = u < 0.38 ? [-4.55, 0.4 + (u / 0.38) * 7] : u < 0.62 ? [-3.3 + ((u - 0.38) / 0.24) * 6.6, 8.85] : [4.55, 7.4 - ((u - 0.62) / 0.38) * 7];
      for (const z of [1.08, -1.08]) s.put(new THREE.SphereGeometry(0.12, 6, 4), BRASS, at(x, y, z));
    }
    for (const x of [-11.6, -9.2, -6.8, 6.8, 9.2, 11.6]) for (const z of [0.8, -0.8]) s.box(0.5, 15, 0.4, x, 4.4, z, 0x8d8078, 0, 0.03);
    for (let i = 0; i < 22; i++) {
      const x = (rnd() < 0.5 ? -1 : 1) * (5.6 + rnd() * 6.8);
      s.box(1.1 + rnd(), 0.7 + rnd() * 1.2, 0.12, x, 1 + rnd() * 10, (rnd() < 0.5 ? -1 : 1) * 0.68, rnd() < 0.5 ? RUST : 0x94877c, 0, 0.03);
    }
    // Two big lamps, each with a grille over it.
    for (const x of [-8, 8]) for (const z of [0.72, -0.72]) {
      s.put(new THREE.TorusGeometry(1, 0.2, 6, 18), IRON, at(x, 7.4, z));
      s.put(new THREE.CircleGeometry(1, 16), 0xc9803c, at(x, 7.4, z, z > 0 ? 0 : Math.PI), 0, 0.1, 'home');
      for (const u of [-0.5, 0, 0.5]) s.box(0.09, u ? 1.7 : 2, 0.12, x + u, 7.4, z * 1.08, IRON).box(u ? 1.7 : 2, 0.09, 0.12, x, 7.4 + u, z * 1.08, IRON);
    }
    // The door itself, slid aside a long time ago and never moved since.
    const slab = new THREE.Shape();
    round(slab, 4, -3.5, 8.2, 2);
    s.put(new THREE.ExtrudeGeometry(slab, { depth: 0.7, bevelEnabled: false, curveSegments: 5 }), RUST, at(9.2, 0.2, -2.6, 0.06, 0.05), 0.04);
    s.put(new THREE.TorusGeometry(1.5, 0.18, 6, 20), BRASS, at(9.2, 3.6, -3));
    this.lantern(s, 5.2, 3, 1.35, 1.5, 'home', 0xff8a5a);
    this.lantern(s, -5.2, 3, 1.35, 1.5, 'home', 0xff8a5a);
    // Gant's crew live here, more or less.
    s.put(new THREE.ConeGeometry(1.9, 2.3, 7, 1, true), 0x8a7a62, at(11, 0.95, 4.6), 0.12);
    this.fires.push({ x: f.x + Math.cos(f.turn) * 7.8 + Math.sin(f.turn) * 4.8, y: f.y + 0.1, z: f.z - Math.sin(f.turn) * 7.8 + Math.cos(f.turn) * 4.8, s: 0.7 });

    const b = new Masonry(41);
    b.add(rod([0, 0, 0], [7, 0, 0], 0.16, 0.11, 8), PLANK);
    for (let i = 0; i < 6; i++) b.add(rod([0.7 + i * 1.1, 0, 0], [1.15 + i * 1.1, 0, 0], 0.18, 0.18, 8), 0xa63c3c);
    b.add(new THREE.BoxGeometry(1.1, 0.9, 0.8), OLD, at(-0.7, -0.1, 0), 0.04);
    this.boom = { at: at(f.x, f.y, f.z, f.turn), g: b.build() };
    s.box(0.4, 1.5, 0.5, -3.5, 0.6, 0.2, BEAM);
    s.box(0.3, 1.15, 0.3, 3.5, 0.5, 0.2, BEAM);
  }

  /** Two rails going up until you can't see them, and a car the size of a chapel porch. */
  private ferry(s: Site) {
    for (const k of [-1, 1]) {
      s.put(new THREE.CylinderGeometry(0.34, 0.5, 42, 8), IRON, at(3.6 * k, 20, 0));
      s.put(new THREE.CylinderGeometry(0.22, 0.34, 270, 5), 0x4d4c68, at(3.6 * k, 176, 0));
      s.box(2, 1.5, 2, 3.6 * k, 0.1, 0, OLD, 0, 0.06);
      for (const [x, z] of [[1.6, 1.4], [1.6, -1.4]]) s.rod([(3.6 + x) * k, -0.4, z], [3.6 * k, 7, 0], 0.14, 0.1, BRASS, 5);
    }
    for (let y = 7; y < 300; y += y < 60 ? 6 : 13) s.rod([-3.6, y, 0], [3.6, y, 0], 0.12, 0.12, IRON, 5);
    s.put(new THREE.CylinderGeometry(3.1, 2.7, 0.5, 14), 0x8d8078, at(0, 0.36, 0), 0.01);
    s.put(new THREE.TorusGeometry(3.05, 0.1, 5, 26).rotateX(Math.PI / 2), BRASS, at(0, 0.62, 0));
    s.put(new THREE.CylinderGeometry(2.6, 0.7, 1.1, 14), IRON, at(0, -0.4, 0));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 6.28 + 0.52;
      const [x, z] = [Math.sin(a) * 2.75, Math.cos(a) * 2.75];
      s.rod([x, 0.6, z], [x, 3.7, z], 0.09, 0.08, BRASS, 6);
      // A rail between the posts, boarded below, and open on the side you get in.
      if (i === 5) continue;
      const b = a + 0.52;
      const side = at(Math.sin(b) * 2.42, 0.62, Math.cos(b) * 2.42, b);
      for (let k = 0; k < 5; k++) s.put(new THREE.BoxGeometry(0.46, 0.95, 0.07), k % 2 ? 0x8b7059 : PLANK, side.clone().multiply(at(-0.98 + k * 0.49, 0.48, 0)), 0.01);
      s.put(new THREE.BoxGeometry(2.6, 0.1, 0.16), BRASS, side.clone().multiply(at(0, 1, 0)));
      s.put(new THREE.BoxGeometry(2.5, 0.34, 0.05), painted(i), side.clone().multiply(at(0, 2.85, 0)));
    }
    s.put(new THREE.ConeGeometry(3.4, 2.1, 12), 0x49567c, at(0, 4.7, 0), 0.02);
    s.put(new THREE.TorusGeometry(3.15, 0.12, 5, 24).rotateX(Math.PI / 2), BRASS, at(0, 3.72, 0));
    s.put(new THREE.SphereGeometry(0.36, 10, 8), AMBER, at(0, 5.95, 0), 0, 0, 'home');
    this.lantern(s, 0, 3.1, 0, 1.4, 'home');
    s.box(1.6, 0.18, 0.7, 0, 0.3, 3.35, PLANK).box(1.6, 0.18, 0.7, 0, 0.08, 3.95, PLANK);
  }

  private bridge() {
    const { ax, az, bx, bz, half } = BRIDGE;
    const long = Math.hypot(bx - ax, bz - az);
    const turn = Math.atan2(-(bz - az), bx - ax);
    const s = this.at((ax + bx) / 2, 0, (az + bz) / 2, turn);
    const n = 26;
    const top = (t: number) => deckAt(ax + (bx - ax) * t, az + (bz - az) * t);
    // Two sides with three arches each, and paving between them.
    for (const z of [-half + 0.1, half - 0.1]) {
      const shape = new THREE.Shape();
      shape.moveTo(-long / 2 - 2, -2);
      for (let i = 0; i <= n; i++) shape.lineTo((i / n - 0.5) * long, top(Math.max(0.001, Math.min(0.999, i / n))) + 0.42);
      shape.lineTo(long / 2 + 2, -2);
      for (const [c, w, h] of [[-11.5, 3.3, 1.9], [0, 4.4, 2.75], [11.5, 3.3, 1.9]]) {
        const hole = new THREE.Path();
        hole.moveTo(c - w, -1.9);
        hole.quadraticCurveTo(c - w * 0.9, h * 0.8, c, h);
        hole.quadraticCurveTo(c + w * 0.9, h * 0.8, c + w, -1.9);
        hole.closePath();
        shape.holes.push(hole);
      }
      s.put(new THREE.ExtrudeGeometry(shape, { depth: 0.42, bevelEnabled: false, curveSegments: 7 }), STONE, at(0, 0, z - 0.21), 0.02);
    }
    for (let i = 0; i < n * 2; i++) {
      const t = (i + 0.5) / (n * 2);
      const y = top(t);
      for (let k = 0; k < 4; k++) s.box(long / n / 2 * 0.98, 0.5, (half * 2) / 4 - 0.03, (t - 0.5) * long, y - 0.27 + this.rnd() * 0.02, -half + 0.55 + k * 1.16, k % 2 ? 0x9a93a0 : 0x86808e, 0, 0.02);
      for (const z of [-half + 0.1, half - 0.1]) if (i % 2 === 0) s.box(long / n * 0.94, 0.16, 0.56, (t - 0.5) * long + 0.35, y + 0.48, z, 0xa9a2ad, 0, 0.03);
    }
    for (const x of [-11.5 - 5.7, -5.7, 5.7, 11.5 + 5.7]) for (const z of [-half - 0.2, half + 0.2]) s.put(new THREE.CylinderGeometry(0.75, 1, 4.2, 6), OLD, at(x, -0.3, z), 0.05);
  }

  /** Over the square: paper lanterns on strings from house to house, that light up with the lamps. */
  private square() {
    const y = this.land.heightAt(58, 38);
    const s = this.at(58, 0, 38);
    const ends: Array<[P3, P3]> = [[[20, y + 4.6, 10.5], [20, y + 3.4, -17]], [[20, y + 4.6, 10.5], [-16, y + 4.4, 14]], [[-16, y + 4.4, 14], [-22, y + 3.2, -15]], [[20, y + 3.4, -17], [4.5, y + 3.2, -26.5]]];
    for (const [a, b] of ends) {
      const long = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const n = Math.round(long / 1.3);
      let last = a;
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const p: P3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * long * 0.045, a[2] + (b[2] - a[2]) * t];
        s.rod(last, p, 0.018, 0.018, IRON, 3);
        if (i < n && i % 2) {
          s.put(new THREE.SphereGeometry(0.2, 8, 5).scale(1, 0.85, 1), [0xf0dcae, 0xd9694a, 0xf0c070][i % 3], at(p[0], p[1] - 0.24, p[2]), 0, 0.08, 'lamp');
          for (const y of [-0.06, -0.42]) s.put(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 7), BEAM, at(p[0], p[1] + y, p[2]));
        }
        last = p;
      }
    }
    // Paving, laid by people who disagreed about where the middle was.
    for (let ring = 0; ring < 13; ring++) {
      const d = 2.4 + ring * 0.86;
      const n = Math.round((d * 6.283) / 1.02);
      for (let i = 0; i < n; i++) {
        // Solid in the middle, and given up on towards the edge.
        if (this.rnd() < (d - 6.5) * 0.13) continue;
        const a = ((i + (ring % 2) * 0.5 + (this.rnd() - 0.5) * 0.12) / n) * 6.283;
        const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
        s.box(0.76 + this.rnd() * 0.08, 0.16, 0.86 + this.rnd() * 0.12, x, this.land.heightAt(58 + x, 38 + z) - 0.055 + this.rnd() * 0.02, z, [OLD, 0x857d86, 0x8f8790, 0x776f80][Math.floor(this.rnd() * 4)], -a, 0.014);
      }
    }
  }

  private sheepfold() {
    const y = this.land.heightAt(12, 287);
    const s = this.at(12, y, 287, 0.4);
    s.box(2.6, 0.16, 0.55, 0, 0.55, 0, PLANK, 0, 0.02).box(2.6, 0.34, 0.08, 0, 0.42, 0.28, PLANK).box(2.6, 0.34, 0.08, 0, 0.42, -0.28, PLANK);
  }
}

/** The lid of a chest, hung from its own back edge. */
function lid() {
  const w = new Masonry(9);
  w.add(new THREE.CylinderGeometry(0.33, 0.33, 1.07, 9, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2), 0x6b4d37, at(0, 0, 0.31));
  for (const k of [-0.4, 0, 0.4]) w.add(new THREE.CylinderGeometry(0.35, 0.35, 0.08, 9, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2), BRASS, at(k, 0, 0.31));
  w.box(0.16, 0.2, 0.06, 0, -0.02, 0.64, BRASS);
  return w.build();
}

/** Everything in the vale that was made by somebody. */
export class Works {
  readonly root = new THREE.Group();
  readonly wheel = new THREE.Group();
  readonly boom = new THREE.Group();
  readonly wellEmber: THREE.Mesh;
  readonly fires: Yard['fires'];
  readonly smoke: Yard['smoke'];
  readonly lids = new Map<string, THREE.Object3D>();
  /** How hot the charcoal is, from 0 to 1. It gets there in its own time. */
  heat = 0.3;
  private readonly coals = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  private readonly wicks = new Map<string, THREE.Mesh>();

  constructor(land: Vale) {
    const yard = yardOf(land);
    [this.fires, this.smoke] = [yard.fires, yard.smoke];
    const stone = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94 }));
    const lamp = glowing(air.lamps, 0.25, 2.6);
    const solid = (g: THREE.BufferGeometry) => {
      const m = new THREE.Mesh(g, stone);
      m.castShadow = true;
      return m;
    };
    for (const g of yard.body) {
      const m = solid(g);
      m.receiveShadow = true;
      m.layers.enable(FAR_SHADE);
      this.root.add(m);
    }
    this.root.add(new THREE.Mesh(yard.ember, glowing(air.night, 0.9, 0.9)), new THREE.Mesh(yard.home, glowing(air.night, 0.06, 1.7)), new THREE.Mesh(yard.lamp, lamp));

    const [flame, burning] = [new THREE.CylinderGeometry(0.135, 0.105, 0.29, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(AMBER).multiplyScalar(1.7) })];
    for (const { x, y, z, id } of yard.wicks) {
      const wick = new THREE.Mesh(flame, burning);
      wick.position.set(x, y, z);
      wick.visible = false;
      this.wicks.set(id, wick);
      this.root.add(wick);
    }
    for (const { x, y, z, turn, id } of yard.chests) {
      const hinge = new THREE.Group();
      hinge.add(solid(yard.lid));
      hinge.position.set(0, 0.5, -0.31);
      const all = new THREE.Group();
      all.add(hinge);
      all.position.set(x, y, z);
      all.rotation.y = turn;
      this.root.add(all);
      this.lids.set(id, hinge);
    }
    for (const { x, y, z, turn, g } of yard.coals) {
      const m = new THREE.Mesh(g, this.coals);
      m.position.set(x, y, z);
      m.rotation.y = turn;
      this.root.add(m);
    }
    this.wheel.add(solid(yard.wheel.g));
    this.wheel.position.set(yard.wheel.x, yard.wheel.y, yard.wheel.z);
    this.wheel.rotation.order = 'YXZ';
    this.wheel.rotation.y = yard.wheel.turn;
    const arm = new THREE.Group();
    arm.add(solid(yard.boom.g));
    arm.position.set(-3.5, 1.15, 0.2);
    this.boom.add(arm);
    this.boom.applyMatrix4(yard.boom.at);
    this.root.add(this.wheel, this.boom);
    this.wellEmber = new THREE.Mesh(yard.well, lamp);
    this.wellEmber.position.set(58, land.heightAt(58, 38) + 1.15, 38);
    this.wellEmber.rotation.set(0.3, 0.8, 0.2);
    this.root.add(this.wellEmber);
  }

  /** What changes as things happen: the mill, the boom, the well, and what's been opened. */
  kindle(lit: (id: string) => boolean) { for (const [id, m] of this.wicks) m.visible = lit(id); }

  update(dt: number, now: { turning: boolean; open: boolean; well: boolean; heat: number; chests: (id: string) => boolean }) {
    const ease = 1 - Math.exp(-3 * dt);
    this.heat += (now.heat - this.heat) * ease;
    const breath = 1 + Math.sin(air.time.value * 2.3) * 0.08 + Math.sin(air.time.value * 7.1) * 0.04;
    // Dull red when it's nearly out, and close to white when it's just been fed.
    this.coals.color.setRGB(0.12 + this.heat * 1.5, 0.05 + this.heat ** 1.5 * 1.9, 0.02 + this.heat ** 2 * 1.4).multiplyScalar(breath);
    this.spin += ((now.turning ? 0.55 : 0) - this.spin) * (1 - Math.exp(-0.5 * dt));
    this.wheel.rotation.z -= this.spin * dt;
    const arm = this.boom.children[0];
    arm.rotation.z += ((now.open ? 1.25 : 0) - arm.rotation.z) * ease;
    this.wellEmber.visible = now.well;
    for (const [id, lid] of this.lids) lid.rotation.x += ((now.chests(id) ? -1.9 : 0) - lid.rotation.x) * ease;
  }
  private spin = 0.55;
}

const MOSS = new THREE.Color(0x66703a);
