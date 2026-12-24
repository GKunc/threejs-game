import * as THREE from 'three';
import { TICK_RATE } from '../../shared/config';
import { PALETTE } from '../palette';
import type { Vale } from '../../vale/land';
import type { Hazard, Saga } from '../../vale/saga';
import { Masonry, at as placed } from '../masonry';
import { emberMaterial, hot } from './ember';

/** Points round a ring, and along a line. */
const ROUND = 72;
const ALONG = 40;
const VERTS = 20000;

/** Everything the great ones do to the ground, drawn as heat lying on it: one mesh, made again every frame it's needed. */
export class Hazards {
  readonly root = new THREE.Group();
  private readonly pos = new Float32Array(VERTS * 3);
  private readonly col = new Float32Array(VERTS * 3);
  private readonly mesh: THREE.Mesh;
  private readonly coals: THREE.Mesh[] = [];
  private readonly seen = new Map<number, { kind: Hazard['kind']; at: number; tick: number }>();
  /** Lines that have just sounded, still bright. */
  private readonly echoes: Array<{ ax: number; az: number; bx: number; bz: number; half: number; hue: number; age: number }> = [];
  private readonly last = new Map<number, Hazard>();
  private n = 0;

  constructor(private readonly land: Vale) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    this.root.add(this.mesh);
    // Lumps of the Beacon, with a bit of its cage still round them.
    const lump = new Masonry(61);
    lump.add(new THREE.DodecahedronGeometry(0.62), hot(1.1), undefined, 0.08, 0.3);
    for (let i = 0; i < 9; i++) lump.add(new THREE.DodecahedronGeometry(0.34), 0x2a262b, placed(Math.sin(i * 2.4) * 0.44, (i / 8 - 0.5) * 1.15, Math.cos(i * 2.4) * 0.44, i, i * 2), 0.07, 0.25);
    lump.add(new THREE.TorusGeometry(0.72, 0.07, 5, 9, 4.2), 0x3a3640, placed(0, 0, 0, 0.4, 1.2));
    const [shape, stuff] = [lump.build(), emberMaterial(1.6)];
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(shape, stuff);
      m.castShadow = true;
      m.visible = false;
      this.coals.push(m);
      this.root.add(m);
    }
  }

  update(saga: Saga, dt: number, t: number) {
    this.n = 0;
    const now = new Set<number>();
    for (const c of this.coals) c.visible = false;
    let falling = 0;
    for (const h of saga.hazards) {
      now.add(h.mark);
      this.last.set(h.mark, h);
      // The rules move in steps of a thirtieth of a second. This doesn't have to.
      const value = h.kind === 'wave' ? h.r : h.left;
      let s = this.seen.get(h.mark);
      if (!s) this.seen.set(h.mark, s = { kind: h.kind, at: value, tick: value });
      s.at += h.kind === 'wave' ? 10.5 * dt : -TICK_RATE * dt;
      if (s.tick !== value) { s.at += (value - s.at) * 0.4; s.tick = value; }
      if (h.kind === 'wave') this.wave(h, s.at, t);
      else if (h.kind === 'spot') {
        const k = Math.max(0, Math.min(1, s.at / h.of));
        this.spot(h, k);
        if (!h.falls) continue;
        // One lump for each, from as high up as it takes.
        const drop = Math.max(0, s.at) / TICK_RATE;
        if (drop > 0.62) continue;
        const coal = this.coals[falling++ % this.coals.length];
        coal.visible = true;
        coal.position.set(h.x, h.y + 0.6 + drop * 26, h.z);
        coal.rotation.set(h.mark + t * 3, h.mark * 1.7 + t * 2, 0);
        coal.scale.setScalar(0.8 + (h.mark % 3) * 0.16);
      } else this.line(h, 1 - Math.max(0, Math.min(1, s.at / h.of)), h.hue, 1);
    }
    for (const id of this.seen.keys()) {
      if (now.has(id)) continue;
      this.seen.delete(id);
      const h = this.last.get(id);
      this.last.delete(id);
      if (h?.kind === 'line' && saga.fighting) this.echoes.push({ ...h, age: 0 });
    }
    for (const e of [...this.echoes]) {
      e.age += dt;
      if (e.age > 0.32) { this.echoes.splice(this.echoes.indexOf(e), 1); continue; }
      this.sounded(e, 1 - e.age / 0.32);
    }
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    const { position, color } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    for (const a of [position, color]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 3);
      a.needsUpdate = true;
    }
    this.mesh.geometry.setDrawRange(0, this.n);
  }

  private v(x: number, y: number, z: number, k: number) {
    if (this.n >= VERTS) return;
    const i = this.n++ * 3;
    this.pos[i] = x; this.pos[i + 1] = y; this.pos[i + 2] = z;
    this.col[i] = ink.r * k; this.col[i + 1] = ink.g * k; this.col[i + 2] = ink.b * k;
  }
  /** Four corners, each as bright as it says. */
  private quad(a: Corner, b: Corner, c: Corner, d: Corner) {
    for (const p of [a, b, c, a, c, d]) this.v(...p);
  }

  /** A ring going outwards, standing up in front so that you can see from the side how far off it is. */
  private wave(h: Extract<Hazard, { kind: 'wave' }>, r: number, t: number) {
    if (r < 0.4) return;
    const fade = Math.min(1, (h.most - r) / 3, r / 1.2);
    if (fade <= 0) return;
    ink.set(PALETTE[h.hue].glow);
    const ring = (i: number, d: number, up: number): [number, number, number] => {
      const a = (i / ROUND) * Math.PI * 2;
      const [x, z] = [h.x + Math.cos(a) * (r + d), h.z + Math.sin(a) * (r + d)];
      return [x, this.land.heightAt(x, z) + up, z];
    };
    for (let i = 0; i < ROUND; i++) {
      // Not water: whatever was lying about, thrown up as it goes past.
      const tall = (n: number) => 0.34 + 0.34 * Math.abs(Math.sin(n * 2.4 + h.mark)) + 0.05 * Math.sin(t * 20 + n);
      const j = i + 1;
      this.quad([...ring(i, -1.5, 0.07), 0], [...ring(j, -1.5, 0.07), 0], [...ring(j, -0.1, 0.09), 0.62 * fade], [...ring(i, -0.1, 0.09), 0.62 * fade]);
      this.quad([...ring(i, 0, 0.05), 1.3 * fade], [...ring(j, 0, 0.05), 1.3 * fade], [...ring(j, 0.08, tall(j % ROUND)), 0.25 * fade], [...ring(i, 0.08, tall(i)), 0.25 * fade]);
      this.quad([...ring(i, 0, 0.09), 1.1 * fade], [...ring(j, 0, 0.09), 1.1 * fade], [...ring(j, 0.3, 0.09), 0], [...ring(i, 0.3, 0.09), 0]);
    }
  }

  /** A circle that fills from the edge in. When it's full it's too late. */
  private spot(h: Extract<Hazard, { kind: 'spot' }>, k: number) {
    ink.set(PALETTE[h.hue].glow);
    const n = 30;
    const at = (i: number, r: number): [number, number, number] => {
      const a = (i / n) * Math.PI * 2;
      const [x, z] = [h.x + Math.cos(a) * r, h.z + Math.sin(a) * r];
      return [x, Math.max(h.y, this.land.heightAt(x, z)) + 0.08, z];
    };
    const near = h.r * k;
    const hot = 0.4 + (1 - k) * 0.7;
    for (let i = 0; i < n; i++) {
      this.quad([...at(i, h.r - 0.11), 1.1], [...at(i + 1, h.r - 0.11), 1.1], [...at(i + 1, h.r), 1.1], [...at(i, h.r), 1.1]);
      this.quad([...at(i, near), hot * 0.75], [...at(i + 1, near), hot * 0.75], [...at(i + 1, h.r), hot * 0.28], [...at(i, h.r), hot * 0.28]);
      this.quad([...at(i, 0), 0.1], [...at(i + 1, 0), 0.1], [...at(i + 1, near), 0.12], [...at(i, near), 0.12]);
    }
  }

  private strip(h: { ax: number; az: number; bx: number; bz: number }, side: number, i: number, up: number): [number, number, number] {
    const long = Math.hypot(h.bx - h.ax, h.bz - h.az) || 1;
    const [nx, nz] = [-(h.bz - h.az) / long, (h.bx - h.ax) / long];
    const k = i / ALONG;
    const [x, z] = [h.ax + (h.bx - h.ax) * k + nx * side, h.az + (h.bz - h.az) * k + nz * side];
    return [x, this.land.heightAt(x, z) + up, z];
  }
  /** A line between two stones, getting narrower and brighter until it sounds. */
  private line(h: { ax: number; az: number; bx: number; bz: number; half: number }, k: number, hue: number, strength: number) {
    ink.set(PALETTE[hue].glow);
    const inner = h.half * (1 - k * 0.92);
    for (let i = 0; i < ALONG; i++) {
      const q = (a: number, b: number, up: number, ka: number, kb: number) => this.quad(
        [...this.strip(h, a, i, up), ka * strength], [...this.strip(h, a, i + 1, up), ka * strength], [...this.strip(h, b, i + 1, up), kb * strength], [...this.strip(h, b, i, up), kb * strength]);
      q(-h.half, -h.half + 0.07, 0.08, 0.95, 0.95);
      q(h.half - 0.07, h.half, 0.08, 0.95, 0.95);
      q(-h.half, -inner, 0.07, 0.24 + k * 0.4, 0.5 + k * 0.5);
      q(inner, h.half, 0.07, 0.5 + k * 0.5, 0.24 + k * 0.4);
    }
  }
  /** The note itself, standing on the line. */
  private sounded(h: { ax: number; az: number; bx: number; bz: number; half: number; hue: number }, k: number) {
    ink.set(PALETTE[h.hue].glow).lerp(white, 0.35 * k);
    for (let i = 0; i < ALONG; i++) for (const side of [-h.half * 0.4, 0, h.half * 0.4]) this.quad(
      [...this.strip(h, side, i, 0.04), 0.9 * k], [...this.strip(h, side, i + 1, 0.04), 0.9 * k], [...this.strip(h, side * 1.4, i + 1, 1.1 + k * 1.5), 0], [...this.strip(h, side * 1.4, i, 1.1 + k * 1.5), 0]);
  }
}
type Corner = [x: number, y: number, z: number, bright: number];
const ink = new THREE.Color();
const white = new THREE.Color(1, 1, 1);
