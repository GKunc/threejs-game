import { type Circle, type Land, type Solid, distanceTo, inSolid, pillar } from '../shared/land';
import { Hue, seeded } from '../solo/isles';
import { fbm, mix, noise, smooth } from './noise';
import {
  BASKET, BRIDGE, BUILDINGS, type Building, CART, CHESTS, EAST_CART, FIELDS, HEARTHS, KNEELER, MERE, PADS, PLACES, RIDGE, RIVER, ROADS, type Spot, TRAILS, WAYSIDE,
} from './places';

/** The terrain is a grid of heights, this many cells across and this wide each. */
export const CELLS = 384;
export const CELL = 2.5;
export const HALF = (CELLS * CELL) / 2;
/** The map of what grows where is finer, so that roads have clean edges. */
export const COVER = 768;
/** The bottom of deep water. Nowhere in the vale is it over anybody's head. */
const BED = -1.05;
/** How far from the middle the mountains let you go. */
export const EDGE = 424;
/** Steeper than this and feet slide. */
const STEEP = 1.15;
const HASH = 8;

export type TreeKind = 'pine' | 'broad' | 'birch' | 'dead';
export interface Tree { kind: TreeKind; x: number; y: number; z: number; turn: number; size: number }
export interface Rock { x: number; y: number; z: number; r: number; h: number; seed: number }
export type Fixture =
  | { kind: 'house'; b: Building; y: number }
  | { kind: 'lamp' | 'well' | 'board' | 'hearth' | 'basket' | 'stall' | 'bench' | 'wheel' | 'kiln' | 'sign'; x: number; y: number; z: number; turn: number; id?: string }
  | { kind: 'cart'; x: number; y: number; z: number; turn: number; id: string }
  | { kind: 'chest'; x: number; y: number; z: number; turn: number; id: string }
  | { kind: 'fence'; ax: number; ay: number; az: number; bx: number; by: number; bz: number }
  | { kind: 'listener'; x: number; y: number; z: number; turn: number; h: number }
  | { kind: 'ruin'; x: number; y: number; z: number; turn: number; long: number; h: number }
  | { kind: 'arch'; x: number; y: number; z: number; turn: number; w: number; h: number; hue: number }
  | { kind: 'step'; x: number; y: number; z: number; r: number }
  | { kind: 'plate'; x: number; y: number; z: number; h: number; lean: number; turn: number; hue: number }
  | { kind: 'hull'; x: number; y: number; z: number; turn: number }
  | { kind: 'gate'; x: number; y: number; z: number; turn: number }
  | { kind: 'ladder'; x: number; y: number; z: number; turn: number }
  | { kind: 'bale'; x: number; y: number; z: number; turn: number }
  | { kind: 'crate'; x: number; y: number; z: number; turn: number; s: number };
export interface Herb { id: string; x: number; y: number; z: number }

/** Where the way up to the isles stands, and where the bridge keepers' boom is. */
export const LADDER = { x: 134, z: 240, turn: -2.3 };
export const GATE = { x: 118, z: -206, turn: Math.atan2(RIDGE.bx - RIDGE.ax, RIDGE.bz - RIDGE.az) - Math.PI / 2 };
const WRECK = { x: 252, z: -296, turn: 0.95 };

type Line = readonly [ax: number, az: number, bx: number, bz: number, less?: number];
const linesOf = (points: readonly Spot[], less?: (i: number) => number): Line[] =>
  points.slice(1).map((b, i) => [points[i][0], points[i][1], b[0], b[1], less?.(i)] as const);

/** Rounds the corners off a line of points. */
export function curve(points: readonly Spot[], steps = 6): Spot[] {
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))];
  const out: Spot[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const f = (k: 0 | 1) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t ** 3);
      out.push([f(0), f(1)]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

function away(l: Line, x: number, z: number) {
  const dx = l[2] - l[0];
  const dz = l[3] - l[1];
  const t = Math.max(0, Math.min(1, ((x - l[0]) * dx + (z - l[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - l[0] - dx * t, z - l[1] - dz * t);
}

/** For every point of a grid, how far it is from the nearest of these lines, up to `reach`. */
function distances(n: number, cell: number, lines: Line[], reach: number) {
  const out = new Float32Array(n * n).fill(reach);
  const index = (v: number) => Math.max(0, Math.min(n - 1, Math.round((v + HALF) / cell)));
  for (const l of lines) {
    const pad = reach + (l[4] ?? 0);
    const [x0, x1] = [index(Math.min(l[0], l[2]) - pad), index(Math.max(l[0], l[2]) + pad)];
    const [z0, z1] = [index(Math.min(l[1], l[3]) - pad), index(Math.max(l[1], l[3]) + pad)];
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const d = away(l, i * cell - HALF, j * cell - HALF) - (l[4] ?? 0);
      if (d < out[j * n + i]) out[j * n + i] = d;
    }
  }
  return out;
}

const NOTHING: readonly Solid[] = [];
const lengthOf = (x: number, z: number) => Math.sqrt(Math.sqrt(x ** 4 + z ** 4));

/** The Undervale: one piece of country, a kilometre across, with mountains all round it. */
export class Vale implements Land {
  readonly step = 1;
  readonly snap = 0.9;
  readonly heights = new Float32Array((CELLS + 1) ** 2);
  /** Four numbers for each point: road, wood, wheat, wet. */
  readonly cover = new Uint8Array(COVER * COVER * 4);
  readonly trees: Tree[] = [];
  readonly rocks: Rock[] = [];
  readonly fixtures: Fixture[] = [];
  readonly herbs: Herb[] = [];
  /** Lamps in the village, and whatever else shines at night. */
  /** The ones with an id are dark until somebody lights them. */
  readonly lamps: Array<{ x: number; y: number; z: number; village: boolean; id?: string }> = [];
  readonly roads = ROADS.map((r) => curve(r));
  readonly river = curve(RIVER, 8);
  /** The keepers' boom across the road at the Bulkhead. */
  readonly boom: Solid;
  private readonly grid = new Map<number, Solid[]>();
  private readonly stream: Float32Array;

  constructor() {
    this.stream = distances(CELLS + 1, CELL, linesOf(this.river, (i) => 5 + i * 0.055), 60);
    this.raise();
    this.paint();
    this.build();
    const gate = this.gateEnds();
    this.boom = { ax: gate[0][0], az: gate[0][1], bx: gate[1][0], bz: gate[1][1], r: 0.35, bottom: this.heightAt(GATE.x, GATE.z), top: this.heightAt(GATE.x, GATE.z) + 1.5, slim: true };
    this.solid(this.boom);
    this.grow();
  }

  // ---------- What the rules ask

  near(x: number, z: number) { return this.grid.get(key(x, z)) ?? NOTHING; }

  /** The bare ground, water or no water. */
  heightAt(x: number, z: number) {
    const u = Math.max(0, Math.min(CELLS - 0.001, (x + HALF) / CELL));
    const v = Math.max(0, Math.min(CELLS - 0.001, (z + HALF) / CELL));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fz = v - j;
    const at = j * (CELLS + 1) + i;
    const h = this.heights;
    const [a, b, c, d] = [h[at], h[at + 1], h[at + CELLS + 1], h[at + CELLS + 2]];
    // The same two triangles that get drawn, so nobody's feet sink in or float.
    return fx + fz < 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  groundAt(x: number, z: number, fromY: number) {
    let h = Math.max(BED, this.heightAt(x, z));
    const deck = deckAt(x, z);
    if (deck > h && fromY >= deck - 0.6) h = deck;
    for (const s of this.near(x, z)) {
      if (!s.gone && s.top > h && fromY >= s.top - 0.35 && distanceTo(s, x, z) <= s.r) h = s.top;
    }
    return h;
  }

  rockAt(): Circle | undefined { return undefined; }
  liftAt() { return false; }

  blocked(x: number, y: number, z: number, margin: number) {
    if (y < this.heightAt(x, z) + margin) return true;
    const deck = deckAt(x, z);
    if (deck > -Infinity && y < deck + margin && y > deck - 0.6 - margin) return true;
    return this.near(x, z).some((s) => !s.slim && inSolid(s, x, y, z, margin));
  }

  hold(p: { x: number; y: number; z: number; vx: number; vz: number }, x: number, z: number) {
    const out = lengthOf(p.x, p.z);
    if (out > EDGE) {
      p.x *= EDGE / out;
      p.z *= EDGE / out;
    }
    const dx = p.x - x;
    const dz = p.z - z;
    const run = Math.hypot(dx, dz);
    const here = this.heightAt(p.x, p.z);
    if (run < 1e-3 || p.y > here + 0.3 || here < 0 || here - this.heightAt(x, z) < run * STEEP) return;
    // Along the hill is fine. Up it isn't.
    const gx = this.heightAt(p.x + 1, p.z) - this.heightAt(p.x - 1, p.z);
    const gz = this.heightAt(p.x, p.z + 1) - this.heightAt(p.x, p.z - 1);
    const g = Math.hypot(gx, gz) || 1;
    const climb = (dx * gx + dz * gz) / g;
    if (climb <= 0) return;
    p.x -= (gx / g) * climb * 1.15;
    p.z -= (gz / g) * climb * 1.15;
    const into = (p.vx * gx + p.vz * gz) / g;
    p.vx -= (gx / g) * into;
    p.vz -= (gz / g) * into;
  }

  wade(x: number, z: number, y: number) {
    return y > -0.12 || this.heightAt(x, z) > -0.12 ? 1 : 1 - 0.42 * Math.min(1, -y);
  }

  /** The highest floor here, for standing things on. */
  floor(x: number, z: number) { return this.groundAt(x, z, 1e6); }

  /** One layer of the cover map at a point, 0 to 1: 0 road, 1 wood, 2 wheat, 3 wet. */
  coverAt(x: number, z: number, layer: 0 | 1 | 2 | 3) {
    const i = Math.max(0, Math.min(COVER - 1, Math.round(((x + HALF) / (HALF * 2)) * COVER - 0.5)));
    const j = Math.max(0, Math.min(COVER - 1, Math.round(((z + HALF) / (HALF * 2)) * COVER - 0.5)));
    return this.cover[(j * COVER + i) * 4 + layer] / 255;
  }

  placeAt(x: number, z: number) { return PLACES.find((p) => Math.hypot(p.x - x, p.z - z) < p.r); }

  // ---------- Making it

  private raise() {
    const h = this.heights;
    const n = CELLS + 1;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = this.nature(i, j);
    // Places to stand take their height from the country round them, unless they've been given one.
    const pads = PADS.map((p) => {
      let sum = 0;
      for (let k = 0; k < 12; k++) sum += this.heightAt(p.x + Math.cos(k * 0.524) * (p.r + 5), p.z + Math.sin(k * 0.524) * (p.r + 5));
      return { ...p, h: p.h ?? sum / 12 };
    });
    for (const p of pads) this.level(p.x, p.z, p.r, p.ease, () => p.h);
    // Roads are dug in where the ground is steep.
    for (const road of this.roads) this.grade(road);
    for (const p of pads) this.level(p.x, p.z, p.r * 0.8, p.r * 0.35, () => p.h);
  }

  private level(x: number, z: number, r: number, ease: number, to: (x: number, z: number) => number) {
    const n = CELLS + 1;
    const index = (v: number) => Math.max(0, Math.min(CELLS, Math.round((v + HALF) / CELL)));
    for (let j = index(z - r - ease); j <= index(z + r + ease); j++) for (let i = index(x - r - ease); i <= index(x + r + ease); i++) {
      const [px, pz] = [i * CELL - HALF, j * CELL - HALF];
      const d = Math.hypot(px - x, pz - z);
      if (d < r + ease) this.heights[j * n + i] = mix(this.heights[j * n + i], to(px, pz), smooth(r + ease, r, d));
    }
  }

  private grade(road: Spot[]) {
    // Evenly spaced points, with the heights along them ironed out.
    const pts: Array<{ x: number; z: number; h: number }> = [];
    for (let i = 1; i < road.length; i++) {
      const [a, b] = [road[i - 1], road[i]];
      const k = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      for (let s = 0; s < k; s++) {
        const [x, z] = [mix(a[0], b[0], s / k), mix(a[1], b[1], s / k)];
        pts.push({ x, z, h: Math.max(0.9, this.heightAt(x, z)) });
      }
    }
    for (let pass = 0; pass < 60; pass++) for (let i = 1; i < pts.length - 1; i++) pts[i].h = pts[i].h * 0.4 + (pts[i - 1].h + pts[i + 1].h) * 0.3;
    const n = CELLS + 1;
    const near = new Map<number, { d: number; h: number }>();
    for (const p of pts) {
      const [ci, cj] = [Math.round((p.x + HALF) / CELL), Math.round((p.z + HALF) / CELL)];
      for (let j = Math.max(0, cj - 5); j <= Math.min(CELLS, cj + 5); j++) for (let i = Math.max(0, ci - 5); i <= Math.min(CELLS, ci + 5); i++) {
        const d = Math.hypot(i * CELL - HALF - p.x, j * CELL - HALF - p.z);
        const was = near.get(j * n + i);
        if (!was || d < was.d) near.set(j * n + i, { d, h: p.h });
      }
    }
    for (const [at, { d, h }] of near) this.heights[at] = mix(this.heights[at], h, smooth(12, 3.2, d));
  }

  /** What the ground was like before anybody lived here. */
  private nature(i: number, j: number) {
    const n = CELLS + 1;
    const x = i * CELL - HALF;
    const z = j * CELL - HALF;
    let y = 3.5 + 15 * fbm(x / 170, z / 170, 3, 3) ** 1.5 + 2.2 * (fbm(x / 34, z / 34, 2, 9) - 0.5);
    const hill = (hx: number, hz: number, r: number, up: number) => { y += up * smooth(r, r * 0.12, Math.hypot(x - hx, z - hz)); };
    hill(302, -78, 175, 24);
    hill(258, -300, 170, 15);
    hill(-262, -235, 220, 15);
    hill(6, 300, 150, 13);
    hill(318, 238, 170, 8);
    hill(190, -60, 90, 5);
    // The ridge the Bulkhead closes.
    const gap = Math.hypot(x - RIDGE.gap[0], z - RIDGE.gap[1]);
    y += RIDGE.h * (1 - smooth(3, 30, away([RIDGE.ax, RIDGE.az, RIDGE.bx, RIDGE.bz], x, z))) * smooth(7, 20, gap) * (0.75 + 0.5 * noise(x / 13, z / 13, 5));
    // Cinderfall: a bowl with a lip.
    const pit = Math.hypot(x - 320, z - 245);
    y += 5 * smooth(62, 36, pit) - 13 * smooth(36, 6, pit);
    // Marsh, west and south of the mere: hummocks and puddles.
    const m = Math.hypot(x - MERE.x, z - MERE.z);
    const marsh = smooth(178, 128, m) * smooth(-205, -262, x - Math.max(0, z - 215) * 0.6);
    y = mix(y, 0.25 + 1.5 * (fbm(x / 13, z / 13, 2, 21) - 0.42), marsh);
    // Mountains, with their feet well inside the map.
    const out = lengthOf(x, z) + (fbm(x / 95, z / 95, 2, 33) - 0.5) * 64;
    const wall = smooth(372, 470, out);
    const crag = 1 - Math.abs(2 * fbm(x / 110, z / 110, 4, 31) - 1);
    const spur = 1 - Math.abs(2 * fbm(x / 46, z / 46, 3, 37) - 1);
    y += wall * (24 + 118 * crag ** 1.8 + 30 * spur ** 1.6) + smooth(330, 400, out) * 7 * crag;
    // The river cuts through whatever is there. The mere is the bottom of it all.
    const s = this.stream[j * n + i];
    y = mix(-1.9, y, smooth(-4, 27 + wall * 24, s) ** 0.9);
    const shore = m - MERE.r + 13 * (fbm(x / 38, z / 38, 2, 41) - 0.5) * 2;
    return mix(-2.2, y, smooth(-16, 26, shore));
  }

  private paint() {
    const texel = (HALF * 2) / COVER;
    const roads = distances(COVER, texel, this.roads.flatMap((r) => linesOf(r)), 8);
    // Woods are worked out on the coarser grid: nobody can tell where a wood ends to within a metre.
    const n = CELLS + 1;
    const wood = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) wood[j * n + i] = this.woods(i * CELL - HALF, j * CELL - HALF);
    for (let j = 0; j < COVER; j++) for (let i = 0; i < COVER; i++) {
      const x = (i + 0.5) * texel - HALF;
      const z = (j + 0.5) * texel - HALF;
      const at = (j * COVER + i) * 4;
      const edge = noise(x / 3.1, z / 3.1, 51) * 0.9;
      let road = smooth(2.7, 1.2, roads[j * COVER + i] + edge * 0.9);
      const green = Math.hypot(x - 58, z - 38);
      road = Math.max(road, smooth(15, 9, green + edge * 4) * 0.9);
      this.cover[at] = road * 255;
      const [u, v] = [Math.min(CELLS - 0.001, (x + HALF) / CELL), Math.min(CELLS - 0.001, (z + HALF) / CELL)];
      const k = Math.floor(v) * n + Math.floor(u);
      this.cover[at + 1] = mix(mix(wood[k], wood[k + 1], u % 1), mix(wood[k + n], wood[k + n + 1], u % 1), v % 1) * 255;
      let wheat = 0;
      for (const f of FIELDS) {
        const c = Math.cos(f.turn);
        const s = Math.sin(f.turn);
        const u = Math.abs((x - f.x) * c - (z - f.z) * s);
        const v = Math.abs((x - f.x) * s + (z - f.z) * c);
        if (u < f.w / 2 && v < f.d / 2) wheat = Math.max(wheat, Math.min(1, Math.min(f.w / 2 - u, f.d / 2 - v) / 1.5));
      }
      this.cover[at + 2] = wheat * (1 - road) * 255;
      const y = this.heightAt(x, z);
      this.cover[at + 3] = smooth(1.7, 0.15, y) * 255;
    }
  }

  /** How wooded a place is. */
  private woods(x: number, z: number) {
    const wobble = (fbm(x / 60, z / 60, 3, 61) - 0.5) * 110;
    let w = smooth(190, 130, Math.hypot(x + 235, z + 225) + wobble);
    w = Math.max(w, smooth(70, 34, Math.hypot(x + 60, z + 330) + wobble * 0.6) * 0.9);
    w = Math.max(w, smooth(0.63, 0.72, fbm(x / 85, z / 85, 2, 71)) * 0.55);
    // The feet of the mountains, below the bare rock.
    w = Math.max(w, smooth(350, 380, lengthOf(x, z)) * 0.75 * smooth(0.3, 0.5, fbm(x / 50, z / 50, 2, 77)));
    for (const p of [...PADS, { x: 58, z: 38, r: 58 }, { x: 320, z: 245, r: 46 }]) w *= smooth(p.r - 1, p.r + 7, Math.hypot(x - p.x, z - p.z));
    return w;
  }

  solid(s: Solid) {
    const pad = s.r + 1.9;
    for (let i = cellOf(Math.min(s.ax, s.bx) - pad); i <= cellOf(Math.max(s.ax, s.bx) + pad); i++) {
      for (let j = cellOf(Math.min(s.az, s.bz) - pad); j <= cellOf(Math.max(s.az, s.bz) + pad); j++) {
        const k = i * 4096 + j;
        const list = this.grid.get(k);
        if (list) list.push(s); else this.grid.set(k, [s]);
      }
    }
    return s;
  }

  /** Four walls, and something fat in the middle so that the camera doesn't end up indoors. */
  private box(x: number, z: number, w: number, d: number, turn: number, bottom: number, top: number) {
    const at = (u: number, v: number): Spot => [x + u * Math.cos(turn) + v * Math.sin(turn), z - u * Math.sin(turn) + v * Math.cos(turn)];
    const [a, b, c, e] = [at(-w / 2, -d / 2), at(w / 2, -d / 2), at(w / 2, d / 2), at(-w / 2, d / 2)];
    for (const [p, q] of [[a, b], [b, c], [c, e], [e, a]]) this.solid({ ax: p[0], az: p[1], bx: q[0], bz: q[1], r: 0.18, bottom, top });
    const r = Math.min(w, d) / 2 - 0.1;
    const [p, q] = w > d ? [at(-(w / 2 - r), 0), at(w / 2 - r, 0)] : [at(0, -(d / 2 - r)), at(0, d / 2 - r)];
    this.solid({ ax: p[0], az: p[1], bx: q[0], bz: q[1], r, bottom, top });
  }

  private gateEnds(): [Spot, Spot] {
    const [c, s] = [Math.cos(GATE.turn), Math.sin(GATE.turn)];
    return [[GATE.x - c * 3.4, GATE.z + s * 3.4], [GATE.x + c * 3.4, GATE.z - s * 3.4]];
  }

  private build() {
    const add = (f: Fixture) => { this.fixtures.push(f); };
    const y = (x: number, z: number) => this.heightAt(x, z);
    const post = (kind: Extract<Fixture, { id?: string }>['kind'], x: number, z: number, turn: number, r: number, h: number, id?: string) => {
      add({ kind, x, y: y(x, z), z, turn, id } as Fixture);
      if (r) this.solid({ ...pillar(x, z, r, y(x, z) - 1, y(x, z) + h), slim: r < 0.6 });
    };
    for (const b of BUILDINGS) {
      const low = y(b.x, b.z);
      add({ kind: 'house', b, y: low });
      this.box(b.x, b.z, b.w, b.d, b.turn, low - 1, low + b.h + 2);
      if (b.style !== 'hut') continue;
      const [x, z] = [b.x + Math.sin(b.turn) * (b.d / 2 + 0.5) + Math.cos(b.turn) * 1.6, b.z + Math.cos(b.turn) * (b.d / 2 + 0.5) - Math.sin(b.turn) * 1.6];
      this.lamps.push({ x, y: low + 2.1, z, village: false });
    }
    post('well', 58, 38, 0.3, 1.5, 1);
    post('board', 51.5, 31.5, -2.36, 0.5, 2.2);
    post('wheel', 15.8, -96.4, 0.55, 0, 0);
    post('stall', 71.5, 28, -1.9, 1.1, 1.1);
    post('bench', 74.5, 45.5, 0.9, 0, 0);
    post('bench', 45, 46.5, -0.9, 0, 0);
    // The wall of lamps: a ring round the village, and one each side of every road out.
    for (let n = 0; n < 16; n++) {
      const a = (n / 16) * Math.PI * 2 + 0.12;
      const [x, z] = [59 + Math.cos(a) * 45, 38 + Math.sin(a) * 42];
      if (this.coverAt(x, z, 0) > 0.05 || y(x, z) < 0.6) continue;
      this.lamp(x, z, true);
    }
    for (const [x, z] of [[52, 45], [66, 33], [47, 27], [70, 58], [-14, 16], [-60, 10], [28, -80]]) this.lamp(x, z, true);
    for (const l of WAYSIDE) this.lamp(l.x, l.z, false, l.id);
    for (const h of HEARTHS) post('hearth', h.x, h.z, Math.atan2(h.x, h.z), 0.75, 0.5, h.id);
    for (const c of CHESTS) post('chest', c.x, c.z, c.turn, 0.6, 0.8, c.id);
    add({ kind: 'cart', ...CART, y: y(CART.x, CART.z), id: 'mere' });
    add({ kind: 'cart', ...EAST_CART, y: y(EAST_CART.x, EAST_CART.z), id: 'east' });
    for (const c of [CART, EAST_CART]) this.solid(pillar(c.x, c.z, 1.3, y(c.x, c.z) - 1, y(c.x, c.z) + 1.4));
    post('basket', BASKET.x, BASKET.z, 0.4, 0, 0);
    post('kiln', -244, -207, 0.4, 2.6, 2.6);
    post('kiln', -236, -211, 1.9, 2.1, 2.1);
    for (const [x, z, t] of [[62, 57, 0.2], [44, 27, -1.6], [-74, 18, 0.4], [288, 7, 1.2], [150, 25, 2.2], [108, 166, 0.6], [49, -72, 1]] as const) post('sign', x, z, t, 0.12, 2);
    add({ kind: 'ladder', ...LADDER, y: y(LADDER.x, LADDER.z) });
    this.solid(pillar(LADDER.x, LADDER.z, 3.1, y(LADDER.x, LADDER.z) - 1, y(LADDER.x, LADDER.z) + 0.62));
    for (const s of [-1, 1]) this.solid(pillar(LADDER.x + Math.cos(LADDER.turn) * 3.6 * s, LADDER.z - Math.sin(LADDER.turn) * 3.6 * s, 0.5, y(LADDER.x, LADDER.z) - 1, 40));

    // The Bulkhead.
    add({ kind: 'gate', ...GATE, y: y(GATE.x, GATE.z) });
    const [c, s] = [Math.cos(GATE.turn), Math.sin(GATE.turn)];
    for (const k of [-1, 1]) this.solid({ ax: GATE.x + c * 4.4 * k, az: GATE.z - s * 4.4 * k, bx: GATE.x + c * 13 * k, bz: GATE.z - s * 13 * k, r: 0.8, bottom: 0, top: y(GATE.x, GATE.z) + 11 });
    this.lamps.push({ x: GATE.x + c * 5.2 + s * 1.2, y: y(GATE.x, GATE.z) + 3, z: GATE.z - s * 5.2 + c * 1.2, village: false });

    // The Candour: two sides of a hull with sky where the deck was.
    add({ kind: 'hull', ...WRECK, y: y(WRECK.x, WRECK.z) });
    const along = (u: number, v: number): Spot => [WRECK.x + u * Math.cos(WRECK.turn) + v * Math.sin(WRECK.turn), WRECK.z - u * Math.sin(WRECK.turn) + v * Math.cos(WRECK.turn)];
    for (const v of [-1, 1]) {
      const pts = [along(-17, 5.6 * v), along(0, 6.4 * v), along(13, 4.4 * v), along(20, 0.6 * v)];
      for (let i = 0; i < 3; i++) this.solid({ ax: pts[i][0], az: pts[i][1], bx: pts[i + 1][0], bz: pts[i + 1][1], r: 0.7, bottom: 0, top: y(WRECK.x, WRECK.z) + 6 });
    }
    // The Drowned Chapel.
    const chapel = { x: -226, z: 146, turn: 0.75 };
    const in_ = (u: number, v: number): Spot => [chapel.x + u * Math.cos(chapel.turn) + v * Math.sin(chapel.turn), chapel.z - u * Math.sin(chapel.turn) + v * Math.cos(chapel.turn)];
    for (const [u, v, long, h, side] of [[-7, -3.4, 8.5, 4.6, 1], [-7, 5.4, 4.5, 2.4, 1], [7, -4.4, 6, 3.4, 1], [7, 5.2, 5, 5.2, 1]] as const) {
      const [x, z] = in_(u, v);
      const turn = chapel.turn + (side ? Math.PI / 2 : 0);
      add({ kind: 'ruin', x, y: y(x, z), z, turn, long, h });
      this.wall(x, z, turn, long, h);
    }
    {
      const [x, z] = in_(0, 9.4);
      add({ kind: 'arch', x, y: y(x, z), z, turn: chapel.turn, w: 5.2, h: 9.4, hue: Hue.sapphire });
      for (const k of [-1, 1]) { const [px, pz] = in_(3 * k, 9.4); this.solid(pillar(px, pz, 0.6, -2, 8)); }
    }
    // Stepping stones out to it.
    const way = curve(TRAILS.mere.slice(5) as Spot[], 5);
    for (let n = 1; n < way.length; n++) {
      const [x, z] = [way[n][0] + (noise(n, 3) - 0.5), way[n][1] + (noise(n, 8) - 0.5)];
      if (y(x, z) > 0.2) continue;
      add({ kind: 'step', x, y: 0.28, z, r: 1.15 });
      this.solid(pillar(x, z, 1.15, -2, 0.28));
    }
    // Saint Orra, and the Listeners.
    for (const [u, v, turn, long, h] of [[-5, 1, 1.57, 6, 3.4], [5, 0, 1.57, 7, 2.2], [2, -6.6, 0, 4, 4]] as const) {
      const [x, z] = [-128 + u, -268 + v];
      add({ kind: 'ruin', x, y: y(x, z), z, turn, long, h });
      this.wall(x, z, turn, long, h);
    }
    add({ kind: 'arch', x: -128, y: y(-128, -276), z: -276, turn: 0, w: 3.6, h: 7, hue: Hue.emerald });
    for (const k of [-1, 1]) this.solid(pillar(-128 + 2.2 * k, -276, 0.5, 0, 30));
    for (let n = 0; n < 9; n++) {
      const a = (n / 9) * Math.PI * 2;
      const [x, z] = [300 + Math.cos(a) * 12, -70 + Math.sin(a) * 12];
      const h = 4.4 + noise(n, 1, 3) * 2.2;
      add({ kind: 'listener', x, y: y(x, z), z, turn: noise(n, 5) * 0.4, h });
      this.solid(pillar(x, z, 0.85, 0, y(x, z) + h));
    }
    // Cinderfall: iron as tall as houses, standing where they stuck.
    const rnd = seeded(77);
    for (let n = 0; n < 34; n++) {
      const a = rnd() * Math.PI * 2;
      const d = 5 + rnd() * 31;
      const [x, z] = [320 + Math.cos(a) * d, 245 + Math.sin(a) * d];
      if (this.coverAt(x, z, 0) > 0.1 || Math.hypot(x - 326, z - 252) < 4) continue;
      const h = (n < 9 ? 7 + rnd() * 9 : 1.4 + rnd() * 3.4) * (1 - d / 90);
      const [lean, turn, hue] = [(rnd() - 0.5) * 0.7, rnd() * 6.3, Math.floor(rnd() * 5)];
      // All but the tallest keep their distance from where Vorrel kneels: it's hers.
      if (h < 13 && Math.hypot(x - KNEELER.x, z - KNEELER.z) < 10.5) continue;
      add({ kind: 'plate', x, y: y(x, z), z, h, lean, turn, hue });
      this.solid(pillar(x, z, Math.min(0.9, 0.25 + h * 0.07), 0, y(x, z) + h * 0.8));
    }
    // Fences round the wheat, with gaps where the road needs one.
    for (const f of FIELDS) {
      const at = (u: number, v: number): Spot => [f.x + u * Math.cos(f.turn) + v * Math.sin(f.turn), f.z - u * Math.sin(f.turn) + v * Math.cos(f.turn)];
      const [w, d] = [f.w / 2 + 1.4, f.d / 2 + 1.4];
      const corners = [at(-w, -d), at(w, -d), at(w, d), at(-w, d)];
      corners.forEach((a, i) => this.fence(a, corners[(i + 1) % 4]));
      for (let n = 0; n < 4; n++) {
        const [x, z] = at((rnd() - 0.5) * f.w * 0.9, (rnd() - 0.5) * f.d * 0.9);
        add({ kind: 'bale', x, y: y(x, z), z, turn: rnd() * 3 });
        this.solid(pillar(x, z, 0.85, 0, y(x, z) + 1.3));
      }
    }
    for (const [a, b] of [[[-10, 270], [30, 262]], [[30, 262], [40, 296]], [[-10, 270], [-22, 300]], [[-22, 300], [4, 320]]] as Array<[Spot, Spot]>) this.fence(a, b);
    for (const [x, z, s_] of [[78, 60, 1], [79.4, 61, 0.7], [87, 24, 1], [30, -84, 0.9], [31, -85.4, 0.7], [124, 238, 1], [122.6, 237.2, 0.75], [221, -272, 1], [126, -210, 0.9], [66, 26.4, 0.7]] as const) {
      add({ kind: 'crate', x, y: y(x, z), z, turn: x * 1.7, s: s_ });
      this.solid(pillar(x, z, 0.62 * s_, 0, y(x, z) + s_));
    }
  }

  private lamp(x: number, z: number, village: boolean, id?: string) {
    const y = this.heightAt(x, z);
    this.fixtures.push({ kind: 'lamp', x, y, z, turn: Math.atan2(58 - x, 38 - z), id });
    this.solid({ ...pillar(x, z, 0.14, y - 1, y + 3), slim: true });
    this.lamps.push({ x, y: y + 2.95, z, village, id });
  }

  private wall(x: number, z: number, turn: number, long: number, h: number) {
    const [c, s] = [Math.cos(turn) * (long / 2 - 0.3), Math.sin(turn) * (long / 2 - 0.3)];
    this.solid({ ax: x - c, az: z + s, bx: x + c, bz: z - s, r: 0.45, bottom: -3, top: this.heightAt(x, z) + h * 0.8 });
  }

  private fence(a: Spot, b: Spot) {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(long / 3));
    for (let i = 0; i < n; i++) {
      const [ax, az, bx, bz] = [i, i + 1].flatMap((k) => [mix(a[0], b[0], k / n), mix(a[1], b[1], k / n)]);
      if (this.coverAt((ax + bx) / 2, (az + bz) / 2, 0) > 0.05 || i === Math.floor(n / 2)) continue;
      const [ay, by] = [this.heightAt(ax, az), this.heightAt(bx, bz)];
      this.fixtures.push({ kind: 'fence', ax, ay, az, bx, by, bz });
      this.solid({ ax, az, bx, bz, r: 0.08, bottom: Math.min(ay, by) - 1, top: Math.max(ay, by) + 1.05, slim: true });
    }
  }

  /** Trees, boulders and herbs, wherever nothing else is. */
  private grow() {
    const rnd = seeded(4242);
    const free = (x: number, z: number, gap: number) => this.near(x, z).every((s) => distanceTo(s, x, z) > s.r + gap);
    const slope = (x: number, z: number) => Math.hypot(this.heightAt(x + 2, z) - this.heightAt(x - 2, z), this.heightAt(x, z + 2) - this.heightAt(x, z - 2)) / 4;
    const bare = [...PADS, { x: 58, z: 38, r: 50 }, { x: 320, z: 245, r: 42 }];
    const GAP = 5.4;
    for (let gz = -HALF + 14; gz < HALF - 14; gz += GAP) for (let gx = -HALF + 14; gx < HALF - 14; gx += GAP) {
      const x = gx + rnd() * GAP * 0.95;
      const z = gz + rnd() * GAP * 0.95;
      const roll = rnd();
      const size = 0.75 + rnd() * 0.6;
      const turn = rnd() * 6.3;
      const w = this.coverAt(x, z, 1);
      const wet = this.coverAt(x, z, 3);
      const y = this.heightAt(x, z);
      if (y < 0.25 || y > 78 || roll > 0.018 + w * 0.62 + (wet > 0.2 && w < 0.1 ? 0.03 : 0)) continue;
      if (this.coverAt(x, z, 0) > 0.01 || this.coverAt(x, z, 2) > 0 || slope(x, z) > 1.05) continue;
      if (bare.some((p) => Math.hypot(x - p.x, z - p.z) < p.r) || !free(x, z, 1.3)) continue;
      const swamp = x < -240 && z > 60 && wet > 0.15;
      const high = lengthOf(x, z) > 372;
      const kind: TreeKind = swamp ? 'dead' : high || w > 0.55 ? (roll < w * 0.09 ? 'birch' : 'pine') : roll < 0.012 ? 'birch' : 'broad';
      this.trees.push({ kind, x, y, z, turn, size: size * (kind === 'pine' && w > 0.8 ? 1.2 : 1) });
      if (!high) this.solid({ ...pillar(x, z, (kind === 'broad' ? 0.42 : 0.3) * size, y - 1, y + 5), slim: true });
    }
    for (let n = 0; n < 900 && this.rocks.length < 330; n++) {
      const x = (rnd() - 0.5) * 820;
      const z = (rnd() - 0.5) * 820;
      const y = this.heightAt(x, z);
      const steep = slope(x, z);
      const r = 0.35 + rnd() ** 3 * 2.3;
      if (rnd() > 0.22 + steep * 0.9 || y < -0.6 || this.coverAt(x, z, 0) > 0.01 || this.coverAt(x, z, 2) > 0 || !free(x, z, r + 1)) continue;
      if (bare.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + r)) continue;
      const h = r * (0.7 + rnd() * 0.7);
      this.rocks.push({ x, y, z, r, h, seed: Math.floor(rnd() * 1e4) });
      if (r > 0.5) this.solid(pillar(x, z, r * 0.84, y - 2, y + h * 0.86));
    }
    // Emberwort grows by water and under trees.
    for (let n = 0; n < 4000 && this.herbs.length < 60; n++) {
      const x = (rnd() - 0.5) * 760;
      const z = (rnd() - 0.5) * 760;
      const y = this.heightAt(x, z);
      const likes = Math.max(this.coverAt(x, z, 3) * 0.9, this.coverAt(x, z, 1) * 0.6);
      if (y < 0.15 || rnd() > likes || slope(x, z) > 0.6 || this.coverAt(x, z, 0) > 0.05 || !free(x, z, 0.6)) continue;
      if (this.herbs.some((h) => Math.hypot(h.x - x, h.z - z) < 26)) continue;
      this.herbs.push({ id: `h${this.herbs.length}`, x, y, z });
    }
  }
}

const cellOf = (v: number) => Math.floor((v + HALF) / HASH);
const key = (x: number, z: number) => cellOf(x) * 4096 + cellOf(z);

/** The bridge at Sallowford, humped in the middle. */
export function deckAt(x: number, z: number) {
  const { ax, az, bx, bz, half, top, rise } = BRIDGE;
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = ((x - ax) * dx + (z - az) * dz) / l2;
  if (t < -0.02 || t > 1.02) return -Infinity;
  if (Math.abs((x - ax) * dz - (z - az) * dx) / Math.sqrt(l2) > half) return -Infinity;
  return top + rise * Math.sin(Math.max(0, Math.min(1, t)) * Math.PI);
}
