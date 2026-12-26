import * as THREE from 'three';
import { seeded } from '../../solo/isles';
import type { TreeKind } from '../../vale/land';
import { Masonry } from '../masonry';
import { once } from '../shelf';
import { Stuff, dress } from '../surface';
import { air } from './air';

export type Parts = Array<[THREE.BufferGeometry, THREE.Material]>;
type Point = [number, number, number];
type Rnd = () => number;

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const some = (rnd: Rnd, k = 1) => V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(2 * k);

// ---------- What the wind does

export const SWAY = /* glsl */ `
  #include <begin_vertex>
  #ifdef USE_INSTANCING
    vec3 rootAt = instanceMatrix[3].xyz;
  #else
    vec3 rootAt = vec3(0.0);
  #endif
  float up = max(position.y, 0.0) * 0.1;
  float gustT = time * 0.9 + rootAt.x * 0.05 + rootAt.z * 0.03;
  transformed.x += (sin(gustT) * 0.5 + 0.5) * up * up * 0.34 * wind;
  transformed.z += sin(gustT * 0.8 + 1.0) * up * up * 0.14 * wind;
  transformed += sin(time * vec3(3.1, 3.7, 2.6) + position.yzx * 3.0 + rootAt.x) * 0.028 * wind * uv.y;`;

/** What the time of year has done to a tree: most are gold, some are amber or red, and here and there one hasn't noticed. */
export const TURNING = /* glsl */ `
  vec3 turning(vec2 at, float much) {
    float h = fract(sin(dot(at, vec2(12.9, 78.2))) * 437.5), g = fract(h * 57.3);
    // Some corners of a wood go red all at once.
    float red = 0.27 + 0.2 * sin(at.x * 0.031 + 1.3) * sin(at.y * 0.037);
    vec3 c = mix(vec3(0.98, 1.16, 0.95), vec3(1.0, 0.62, 0.62), g * g);
    if (h < red) c = mix(vec3(0.80, 0.085, 0.42), vec3(1.05, 0.25, 0.40), g);
    if (h > 0.94) c = vec3(0.40, 0.66, 1.0);
    return mix(vec3(1.0), c, much);
  }`;
/** How much of that each kind does. A fir doesn't, and a birch is only ever gold. */
export const TURNS: Record<TreeKind, number> = { pine: 0, broad: 1, birch: 0.22, dead: 0 };

/** How close something is to the line from the camera to you, less what it may be: below nothing, it's in the way. */
export const IN_THE_WAY = /* glsl */ `
    vec3 line = feet + vec3(0.0, 1.3, 0.0) - cameraPosition;
    vec3 from = seenAs - cameraPosition;
    float along = clamp(dot(from, line) / dot(line, line), 0.0, 1.0);
    float gap = min(length(from - line * along) - 0.25, length(from) * 0.62 - 0.3);`;

/** Leaves thin out with distance unless they're given back what the smaller pictures of them lose. */
const keepLeaves = (much: number) => /* glsl */ `#include <map_fragment>
  {
    vec2 px = vMapUv * vec2(textureSize(map, 0));
    float mip = 0.5 * log2(max(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px))), 1.0));
    diffuseColor.a *= 1.0 + mip * ${much.toFixed(2)};
  }`;

/** Where the shader is to put something, if it isn't told by a matrix. */
export interface Placing { key: string; uniforms: Record<string, THREE.IUniform>; head: string; normal: string; at: string }

/** Sprigs of real leaves: lit by the sun, shaded by each other, and glowing when the light comes from behind. */
export function sprigs(map: THREE.Texture, much = 1, placing?: Placing, turns = 0) {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.62 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, placing?.uniforms, { time: air.time, wind: air.wind, sunAt: air.sun, glow: air.glow, night: air.night, wet: air.wet, feet: air.feet });
    s.vertexShader = `attribute float card; uniform float time, wind; varying vec3 seenAs; varying float shade; flat varying float vCard; flat varying vec3 vTurn;\n${TURNING}\n${s.vertexShader}`;
    if (placing) s.vertexShader = `${placing.head}\n${s.vertexShader}`.replace('#include <beginnormal_vertex>', placing.normal).replace('#include <begin_vertex>', `${placing.at}
      vCard = card; shade = 0.82 + fract(seat.z * 91.7) * 0.36; seenAs = transformed; vTurn = turning(floor(seat.zz * 977.0), ${turns.toFixed(2)});`);
    else s.vertexShader = s.vertexShader
      .replace('#include <begin_vertex>', `${SWAY}
        vCard = card;
        #ifdef USE_INSTANCING
          shade = 0.84 + fract(sin(dot(instanceMatrix[3].xz, vec2(12.9, 78.2))) * 437.5) * 0.32;
          vTurn = turning(instanceMatrix[3].xz, ${turns.toFixed(2)});
          seenAs = (instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          shade = 1.0; seenAs = transformed; vTurn = vec3(1.0);
        #endif`);
    s.fragmentShader = `uniform vec3 sunAt, glow, feet; uniform float night, wet; varying vec3 seenAs; varying float shade; flat varying float vCard; flat varying vec3 vTurn;\n${s.fragmentShader}`
      // Whatever is between the camera and you goes a whole sprig at a time.
      .replace('#include <clipping_planes_fragment>', `{ ${IN_THE_WAY} if (gap < 0.2 + vCard * 1.5) discard; }`)
      .replace('#include <map_fragment>', keepLeaves(placing ? 0.14 : 0.3))
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= vTurn * vec3(shade * 1.05, shade, shade * 0.9) * (1.0 - wet * 0.25);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.34, wet);')
      // What light there is under leaves has come through leaves.
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= vec3(1.2, 1.02, 0.62); reflectedLight.indirectSpecular *= 0.2;')
      .replace('#include <opaque_fragment>', `
        vec3 looking = normalize(seenAs - cameraPosition);
        float through = pow(max(dot(looking, sunAt), 0.0), 3.0) * 0.8 + 0.16;
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
          through *= sunHere;
        #endif
        outgoingLight += diffuseColor.rgb * vec3(1.05, 1.1, 0.55) * glow * through * ${(1.5 * much).toFixed(2)} * (1.0 - night * 0.9) * (1.0 - wet * 0.8);
        #include <opaque_fragment>`);
  };
  m.defines = { ...m.defines, LEAVES: 1 };
  const key = `sprigs ${much} ${turns} ${placing?.key}`;
  m.customProgramCacheKey = () => key;
  return m;
}

/** What the sprigs' shadows are made with: the same leaves, blown the same way. */
export function sprigShade(map: THREE.Texture) {
  const m = new THREE.MeshDepthMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { time: air.time, wind: air.wind });
    s.vertexShader = `uniform float time, wind;\n${s.vertexShader}`.replace('#include <begin_vertex>', SWAY);
  };
  m.customProgramCacheKey = () => 'sprig shade';
  return m;
}

/** Bark that sways with the tree, and lets you see yourself through it. */
export function trunks() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { feet: air.feet, time: air.time, wind: air.wind });
    s.vertexShader = `uniform float time, wind; varying vec3 seenAs; varying float vOff;\n${s.vertexShader}`.replace('#include <begin_vertex>', `${SWAY.replace(/uv\.y/g, '0.0')}
      vOff = length(position.xz);
      #ifdef USE_INSTANCING
        seenAs = (instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        seenAs = transformed;
      #endif`);
    s.fragmentShader = `uniform vec3 feet; varying vec3 seenAs; varying float vOff;\n${s.fragmentShader}`.replace('#include <clipping_planes_fragment>', `{ ${IN_THE_WAY}
      float speck = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      // Branches go with their leaves. A trunk only goes if it's really in the way.
      if (gap < 0.3 + speck * 0.12 + smoothstep(0.45, 0.9, vOff) * 1.3) discard; }`);
  };
  return dress(m, { moss: 0 });
}

// ---------- Leaves, drawn once

export function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** One leaf, from its stalk to its tip: folded along the middle, with veins. `lobes` is how deep its edge is cut. */
function leaf(g: CanvasRenderingContext2D, x: number, y: number, turn: number, long: number, wide: number, light: number, lobes = 0, warm = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  const edge = (u: number) => wide * Math.sin(Math.PI * u ** 0.8) ** 0.85 * (1 - lobes * (0.5 + 0.5 * Math.cos(u * Math.PI * 9)));
  for (const s of [-1, 1]) {
    const l = light * (s > 0 ? 1.05 : 0.86);
    g.fillStyle = `rgb(${l * (1 + warm)},${l},${l * (0.86 - warm)})`;
    g.beginPath();
    g.moveTo(0, 0);
    for (let i = 0; i <= 16; i++) g.lineTo((i / 16) * long, s * edge(i / 16));
    g.lineTo(0, 0);
    g.fill();
  }
  g.strokeStyle = `rgba(${light * 1.25},${light * 1.25},${light},0.8)`;
  g.lineWidth = Math.max(1, long * 0.028);
  g.beginPath();
  g.moveTo(-long * 0.12, 0);
  g.lineTo(long * 0.94, 0);
  g.stroke();
  g.lineWidth = Math.max(0.6, long * 0.012);
  for (let i = 2; i < 7; i++) for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo((i / 9) * long, 0);
    g.lineTo((i / 9 + 0.12) * long, s * edge(i / 9 + 0.1) * 0.8);
    g.stroke();
  }
  g.restore();
}

/** A twig with its leaves on, growing up from the bottom of the picture. */
function twigPicture(seed: number, { n, long, wide, lobes, spread }: { n: number; long: number; wide: number; lobes: number; spread: number }) {
  const rnd = seeded(seed);
  return canvas(512, 512, (g) => {
    // Never fully see-through black, or the edges go dark in the distance.
    g.fillStyle = 'rgba(150,160,110,0.004)';
    g.fillRect(0, 0, 512, 512);
    const stems: Array<[number, number, number, number]> = [[256, 508, -Math.PI / 2, 400]];
    for (let i = 0; i < 8; i++) stems.push([256 + (rnd() - 0.5) * 14, 450 - i * 40, -Math.PI / 2 + (i % 2 ? 1 : -1) * (spread + rnd() * 0.35), 215 - i * 13]);
    const spots: Array<[number, number, number, number]> = [];
    for (const [x, y, a, far] of stems) {
      g.strokeStyle = 'rgb(96,78,58)';
      g.lineWidth = far > 300 ? 6 : 3.4;
      g.beginPath();
      g.moveTo(x, y);
      const bend = (rnd() - 0.5) * 0.5;
      let [px, py, b] = [x, y, a];
      for (let i = 0; i < 12; i++) {
        b += bend / 12;
        px += Math.cos(b) * (far / 12);
        py += Math.sin(b) * (far / 12);
        g.lineTo(px, py);
        if (i > 2) spots.push([px, py, b, i / 12]);
      }
      g.stroke();
      spots.push([px, py, b, 1]);
    }
    for (let i = 0; i < n; i++) {
      const [x, y, b, u] = spots[Math.floor(rnd() * spots.length)];
      const side = u === 1 ? (rnd() - 0.5) * 0.9 : (i % 2 ? 1 : -1) * (0.55 + rnd() * 0.75);
      const l = long * (0.72 + rnd() * 0.5);
      if (x < 20 || x > 492 || y < 20) continue;
      // The ones underneath are drawn first, and are darker.
      leaf(g, x, y, b + side, l, wide * l * (0.8 + rnd() * 0.35), 112 + (i / n) * 92 + rnd() * 34, lobes, (rnd() - 0.5) * 0.12);
    }
  });
}

/** A bough of fir: twigs off both sides of a stem, and needles off both sides of the twigs. */
function needlePicture() {
  const rnd = seeded(27);
  return canvas(512, 512, (g) => {
    g.fillStyle = 'rgba(120,140,110,0.004)';
    g.fillRect(0, 0, 512, 512);
    g.lineCap = 'round';
    const twig = (x: number, y: number, a: number, far: number, thick: number) => {
      const bend = (rnd() - 0.5) * 0.35;
      const step = 4.2;
      const n = Math.floor(far / step);
      g.strokeStyle = 'rgb(92,72,54)';
      g.lineWidth = thick;
      const path: Array<[number, number, number]> = [];
      let [px, py, b] = [x, y, a];
      g.beginPath();
      g.moveTo(px, py);
      for (let i = 0; i < n; i++) {
        b += bend / n;
        px += Math.cos(b) * step;
        py += Math.sin(b) * step;
        g.lineTo(px, py);
        path.push([px, py, b]);
      }
      g.stroke();
      path.forEach(([nx, ny, nb], i) => {
        const u = i / n;
        for (const s of [-1, 1]) for (let k = 0; k < 2; k++) {
          const l = 96 + rnd() * 74 + u * 62;
          g.strokeStyle = `rgb(${l * 0.94},${l},${l * 0.9})`;
          g.lineWidth = 2.1;
          const q = nb + s * (0.42 + rnd() * 0.5);
          const long = (13 + rnd() * 9) * (1 - u * 0.35);
          g.beginPath();
          g.moveTo(nx, ny);
          g.lineTo(nx + Math.cos(q) * long, ny + Math.sin(q) * long);
          g.stroke();
        }
      });
    };
    twig(256, 510, -Math.PI / 2, 480, 6);
    for (let i = 0; i < 26; i++) {
      const u = i / 26;
      const s = i % 2 ? 1 : -1;
      twig(256 + s * 2, 486 - u * 440, -Math.PI / 2 + s * (0.78 + rnd() * 0.22), ((1 - u) ** 0.75 * 205 + 34) * (0.82 + rnd() * 0.3), 2.6);
    }
  });
}

/** Moss that hangs off things. */
function beardPicture() {
  const rnd = seeded(61);
  return canvas(256, 512, (g) => {
    g.fillStyle = 'rgba(130,140,105,0.004)';
    g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 150; i++) {
      let x = 128 + (rnd() - 0.5) * 190;
      const far = (1 - Math.abs(x - 128) / 130) * 420 * (0.4 + rnd() * 0.65) + 40;
      const l = 96 + rnd() * 110;
      g.strokeStyle = `rgba(${l * 0.96},${l},${l * 0.8},0.95)`;
      g.lineWidth = 1.6 + rnd() * 2.6;
      g.beginPath();
      g.moveTo(x, 0);
      for (let y = 0; y < far; y += 22) { x += (rnd() - 0.5) * 9; g.lineTo(x, y); }
      g.stroke();
    }
  });
}

// ---------- Putting them together

/** Cards of leaf, each knowing which way is out of the crown, and which one it is. */
export class Sprigs {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly card: number[] = [];
  constructor(private readonly rnd: Rnd) {}

  /** Grows from `root` along `way`, as wide as `side` either way. */
  add(root: THREE.Vector3, way: THREE.Vector3, side: THREE.Vector3, out: THREE.Vector3, color: THREE.Color, light = 1) {
    const id = this.rnd();
    const middle = root.clone().addScaledVector(way, 0.5);
    for (const [s, t] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
      const p = root.clone().addScaledVector(side, s).addScaledVector(way, t);
      // Round, rather than flat: the corners look away from the middle.
      const n = p.clone().sub(middle).normalize().multiplyScalar(0.55).add(out).normalize();
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push((s + 1) / 2, t);
      this.col.push(color.r * light, color.g * light, color.b * light);
      this.card.push(id);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('card', new THREE.Float32BufferAttribute(this.card, 1));
    return g;
  }
}

function limb(w: Masonry, points: THREE.Vector3[], from: number, to: number, color: number, sides: number, stuff: typeof Stuff.bark | typeof Stuff.plaster = Stuff.bark) {
  w.stuff = stuff;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const long = a.distanceTo(b);
    const r = (k: number) => from + (to - from) * (k / (points.length - 1));
    const g = new THREE.CylinderGeometry(r(i), r(i - 1), long * 1.03, sides, 1, true).translate(0, long / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
    w.add(g, color, new THREE.Matrix4().compose(a, q, V(1, 1, 1)), 0, 0.08);
  }
}
/** A bent line in so many steps. */
const bow = (a: THREE.Vector3, b: THREE.Vector3, bend: THREE.Vector3, n: number) =>
  Array.from({ length: n + 1 }, (_, i) => a.clone().lerp(b, i / n).addScaledVector(bend, Math.sin((i / n) * Math.PI)));

interface Plan {
  seed: number; bark: number; smooth?: boolean;
  trunk: Point[]; thick: [number, number]; roots: number;
  limbs: number; from: [number, number];
  crown: { at: Point; r: Point };
  /** How many sprigs in a clump, how long they are, and how far they hang. */
  sprigs: number; long: number; hang: number;
  colors: number[];
}

/** A tree the way one grows: trunk, limbs, branches, twigs, and leaves only at the ends. */
function grow(p: Plan, plain: boolean): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const rnd = seeded(p.seed);
  const w = new Masonry(p.seed);
  const bark = p.smooth ? Stuff.plaster : Stuff.bark;
  const trunk = p.trunk.map((q) => V(...q));
  limb(w, trunk, p.thick[0], p.thick[1], p.bark, plain ? 6 : 11, bark);
  const heart = V(...p.crown.at);
  const size = V(...p.crown.r);
  const up = (y: number) => {
    for (let i = 1; i < trunk.length; i++) if (trunk[i].y >= y) return trunk[i - 1].clone().lerp(trunk[i], (y - trunk[i - 1].y) / (trunk[i].y - trunk[i - 1].y));
    return trunk[trunk.length - 1].clone();
  };
  const inside = (v: THREE.Vector3) => {
    const d = v.clone().sub(heart).divide(size);
    const l = d.length();
    return l > 1 ? heart.clone().add(d.divideScalar(l).multiply(size)) : v;
  };
  const clumps: THREE.Vector3[] = [];
  for (let i = 0; i < p.roots; i++) {
    const a = (i / p.roots) * 6.28 + rnd() * 0.5;
    limb(w, bow(V(Math.cos(a) * p.thick[0] * 0.5, 0.75, Math.sin(a) * p.thick[0] * 0.5), V(Math.cos(a) * p.thick[0] * 2.6, -0.3, Math.sin(a) * p.thick[0] * 2.6), V(0, -0.1, 0), plain ? 1 : 3), p.thick[0] * 0.42, p.thick[0] * 0.12, p.bark, 6, bark);
  }
  for (let i = 0; i < p.limbs; i++) {
    const u = (i + 0.5) / p.limbs;
    const a = i * 2.4 + rnd() * 0.5;
    const start = up(lerp(p.from[0], p.from[1], u));
    const v = lerp(-0.42, 0.93, u);
    const flat = Math.sqrt(1 - v * v);
    const end = heart.clone().add(V(Math.cos(a) * flat, v, Math.sin(a) * flat).multiply(size).multiplyScalar(0.7 + rnd() * 0.12));
    const line = bow(start, end, V((rnd() - 0.5) * 0.7, lerp(0.35, -0.1, u) * (0.6 + rnd()), (rnd() - 0.5) * 0.7), plain ? 2 : 5);
    const thick = lerp(p.thick[1] * 0.72, p.thick[1] * 0.4, u);
    limb(w, line, thick, thick * 0.34, p.bark, plain ? 4 : 7, bark);
    const on = (t: number) => { const k = Math.min(line.length - 2, Math.floor(t * (line.length - 1))); return line[k].clone().lerp(line[k + 1], t * (line.length - 1) - k); };
    clumps.push(end);
    const out = end.clone().sub(start).normalize();
    for (let k = 0; k < 5; k++) {
      const t = 0.38 + k * 0.13;
      const root = on(t);
      const way = out.clone().multiplyScalar(0.55).add(some(rnd)).add(root.clone().sub(heart).normalize().multiplyScalar(0.7)).add(V(0, 0.15, 0)).normalize();
      const tip = inside(root.clone().addScaledVector(way, (0.24 + rnd() * 0.2) * (size.x + size.z) / 2 * (1.2 - t * 0.3)));
      if (!plain) limb(w, bow(root, tip, some(rnd, 0.1), 2), thick * 0.42, thick * 0.14, p.bark, 5, bark);
      clumps.push(tip, root.clone().lerp(tip, 0.55).add(some(rnd, 0.2)));
      for (let j = 0; j < 2; j++) {
        const s = root.clone().lerp(tip, 0.45 + j * 0.35);
        const e = inside(s.clone().add(some(rnd, 0.62)).addScaledVector(way, 0.2));
        if (!plain) limb(w, [s, e], thick * 0.16, thick * 0.07, p.bark, 3, bark);
        clumps.push(e);
      }
    }
  }
  clumps.push(trunk[trunk.length - 1]);
  const f = new Sprigs(rnd);
  const tones = p.colors.map((c) => new THREE.Color(c));
  const each = plain ? Math.max(2, Math.round(p.sprigs * 0.34)) : p.sprigs;
  const long = p.long * (plain ? 1.62 : 1);
  for (const c of clumps) {
    const off = c.clone().sub(heart).divide(size);
    const deep = off.length();
    const crown = off.clone().normalize();
    const tone = tones[Math.floor(rnd() * tones.length)];
    for (let i = 0; i < each; i++) {
      const way = some(rnd).addScaledVector(crown, 0.85).add(V(0, 0.25 - p.hang, 0)).normalize();
      const root = c.clone().add(some(rnd, 0.24)).addScaledVector(way, -long * 0.18);
      const side = way.clone().cross(some(rnd).add(crown.clone().multiplyScalar(0.3))).normalize();
      const l = long * (0.72 + rnd() * 0.5);
      const color = tone.clone().lerp(tones[Math.floor(rnd() * tones.length)], rnd() * 0.6);
      // Low and inside is dark, high and outside is bright: most of what makes a crown look deep.
      f.add(root, way.multiplyScalar(l), side.multiplyScalar(l * 0.5), crown.clone().multiplyScalar(0.8).addScaledVector(way, 0.35 / l).normalize(), color, clamp(0.5 + deep * 0.42 + crown.y * 0.14, 0.45, 1.08) * (0.9 + rnd() * 0.2));
    }
  }
  return [f.build(), w.build()];
}

function fir(plain: boolean): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const rnd = seeded(5);
  const w = new Masonry(5);
  const bark = 0x54402f;
  limb(w, [V(0, -0.4, 0), V(0.03, 1, 0), V(0.05, 4, 0.02), V(0, 8, 0.05), V(0.03, 12.2, 0)], 0.33, 0.03, bark, plain ? 6 : 10);
  if (!plain) for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + rnd() * 0.4;
    limb(w, bow(V(Math.cos(a) * 0.14, 0.55, Math.sin(a) * 0.14), V(Math.cos(a) * 0.85, -0.25, Math.sin(a) * 0.85), V(0, -0.1, 0), 2), 0.14, 0.05, bark, 5);
    // Dead stubs, where there used to be light enough for boughs.
    const y = 1.3 + i * 0.32;
    limb(w, [V(0, y, 0), V(Math.cos(a * 2.3) * (0.5 + rnd() * 0.5), y - 0.08 - rnd() * 0.2, Math.sin(a * 2.3) * (0.5 + rnd() * 0.5))], 0.035, 0.012, 0x6a5a4c, 4);
  }
  const f = new Sprigs(rnd);
  const [low, high, blue] = [new THREE.Color(0x2c4030), new THREE.Color(0x5c7240), new THREE.Color(0x355446)];
  // The lowest boughs are above your head, or there'd be no walking in a wood.
  const tiers = plain ? 13 : 22;
  for (let i = 0; i < tiers; i++) {
    const u = i / (tiers - 1);
    const y = 3.1 + u * 8.9;
    const long = (1 - u) ** 0.82 * 2.75 + 0.34;
    const n = Math.max(4, Math.round(7.4 - u * 3.4));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.28 + i * 1.1 + rnd() * 0.45;
      const reach = long * (0.74 + rnd() * 0.42);
      // Old boughs sag and lift again at the end. Young ones still point at the sky.
      const droop = 0.34 - u * 0.78 + (rnd() - 0.5) * 0.24;
      const flat = V(Math.cos(a), 0, Math.sin(a));
      const root = V(0, y + (rnd() - 0.5) * 0.3, 0);
      const elbow = root.clone().addScaledVector(flat, reach * 0.5).add(V(0, -Math.sin(droop) * reach * 0.62, 0));
      const tip = elbow.clone().addScaledVector(flat, reach * 0.5).add(V(0, -Math.sin(droop - 0.3) * reach * 0.42, 0));
      if (!plain) limb(w, [root, elbow, tip.clone().lerp(elbow, 0.3)], 0.045 * (1.2 - u), 0.012, 0x5d4a39, 4);
      const across = V(-flat.z, 0, flat.x);
      const out = flat.clone().multiplyScalar(0.7).add(V(0, 0.62, 0)).normalize();
      const tone = low.clone().lerp(high, clamp(u * 0.55 + rnd() * 0.42, 0, 1)).lerp(blue, rnd() * 0.45);
      const bough = (from: THREE.Vector3, to: THREE.Vector3, wide: number, roll: number, light: number) => {
        const way = to.clone().sub(from);
        const side = across.clone().addScaledVector(way.clone().normalize(), -across.dot(way.clone().normalize())).normalize().applyAxisAngle(way.clone().normalize(), roll).multiplyScalar(wide);
        f.add(from, way, side, out, tone, light);
      };
      const inner = root.clone().lerp(elbow, 0.2);
      // Two halves of a roof, so that a bough is something from every side.
      bough(inner, tip, reach * 0.36, 0.42, 1);
      bough(inner, tip, reach * 0.36, -0.42, 0.93);
      if (plain) { bough(inner, elbow.clone().lerp(tip, 0.4).add(V(0, -reach * 0.22, 0)), reach * 0.34, 1.35, 0.68); continue; }
      for (let j = 0; j < 3; j++) for (const s of [-1, 1]) {
        const t = 0.28 + j * 0.24 + rnd() * 0.08;
        const from = t < 0.5 ? root.clone().lerp(elbow, t * 2) : elbow.clone().lerp(tip, t * 2 - 1);
        const l = reach * (0.52 - j * 0.1) * (0.8 + rnd() * 0.4);
        const to = from.clone().addScaledVector(flat, l * 0.62).addScaledVector(across, s * l * 0.72).add(V(0, -l * (0.16 + rnd() * 0.3), 0));
        bough(from, to, l * 0.4, (rnd() - 0.5) * 1.2, 0.72 + rnd() * 0.24);
      }
    }
  }
  return [f.build(), w.build()];
}

function drowned(plain: boolean): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const rnd = seeded(33);
  const w = new Masonry(33);
  const bark = 0x5d565a;
  limb(w, [V(0, -0.5, 0), V(0.1, 0.8, 0.06), V(0.27, 1.9, 0.1), V(0.05, 3.6, -0.15), V(0.4, 5.6, 0)], 0.36, 0.06, bark, plain ? 6 : 10);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + rnd() * 0.5;
    limb(w, bow(V(Math.cos(a) * 0.16, 0.9, Math.sin(a) * 0.16), V(Math.cos(a) * 1.15, -0.35, Math.sin(a) * 1.15), V(0, 0.12, 0), plain ? 1 : 3), 0.17, 0.05, bark, 5);
  }
  const f = new Sprigs(rnd);
  const moss = new THREE.Color(0x8b976b);
  const hang = (p: THREE.Vector3, a: number, much: number) => {
    const side = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.3 * much);
    f.add(p.clone().add(V(0, -1.15 * much, 0)), V(0, 1.2 * much, 0), side, V(-Math.sin(a), 0.5, Math.cos(a)).normalize(), moss, 0.7 + rnd() * 0.35);
  };
  const arm = (from: THREE.Vector3, way: THREE.Vector3, long: number, r: number, left: number) => {
    const to = from.clone().addScaledVector(way, long);
    const line = bow(from, to, some(rnd, long * 0.14).add(V(0, -long * 0.08, 0)), left ? 3 : 2);
    if (!plain || left) limb(w, line, r, r * 0.4, bark, left > 1 ? 6 : 4);
    for (let i = 1; i < line.length; i++) if (rnd() < 0.75) hang(line[i], rnd() * 6.28, 0.5 + rnd() * 0.65);
    if (left) for (let k = 0; k < 3; k++) arm(line[1 + (k % 2)].clone().lerp(to, k * 0.3), way.clone().add(some(rnd, 0.75)).add(V(0, 0.25, 0)).normalize(), long * (0.45 + rnd() * 0.25), r * 0.45, left - 1);
  };
  for (let i = 0; i < 9; i++) {
    const a = i * 2.1 + rnd();
    arm(V(0.12, 1.9 + i * 0.4, 0), V(Math.cos(a), 0.42 + rnd() * 0.3, Math.sin(a)).normalize(), 1.9 - i * 0.12, 0.12 - i * 0.006, plain ? 1 : 2);
  }
  return [f.build(), w.build()];
}

const PLANS: Record<'broad' | 'birch', Plan> = {
  broad: {
    seed: 12, bark: 0x5e4a3a, trunk: [[0, -0.5, 0], [0.05, 0.6, 0.02], [0.13, 1.7, 0.05], [0.02, 3.2, 0.1], [0.12, 5.2, 0], [0, 7.2, 0.1]], thick: [0.5, 0.2], roots: 6,
    limbs: 9, from: [2.5, 6.4], crown: { at: [0, 6.35, 0], r: [4.1, 3.35, 4.1] }, sprigs: 9, long: 0.92, hang: 0.1, colors: [0xf2b02c, 0xffc845, 0xe89a22, 0xf7bb38],
  },
  birch: {
    seed: 21, bark: 0xd8d2c8, smooth: true, trunk: [[0, -0.4, 0], [0.1, 2.4, 0], [-0.05, 5, 0.1], [0.06, 7.6, 0.02], [0.1, 9.7, 0]], thick: [0.19, 0.045], roots: 0,
    limbs: 11, from: [3.3, 9], crown: { at: [0, 6.6, 0], r: [1.95, 3.7, 1.95] }, sprigs: 7, long: 0.7, hang: 0.75, colors: [0xf6bb30, 0xffce4c, 0xe8a428, 0xd9b83e],
  },
};

let pictures: Record<TreeKind, THREE.Texture> | undefined;
/** The four pictures of leaves. The undergrowth borrows them. */
export const leafPictures = () => (pictures ??= {
  pine: needlePicture(),
  broad: twigPicture(18, { n: 96, long: 66, wide: 0.3, lobes: 0.3, spread: 0.62 }),
  birch: twigPicture(44, { n: 120, long: 44, wide: 0.36, lobes: 0.06, spread: 0.5 }),
  dead: beardPicture(),
});

export interface Form { full: Parts; light: Parts; shade: THREE.Material }

type Two = [leaves: THREE.BufferGeometry, wood: THREE.BufferGeometry];
/** The trees as they grow, before anybody has painted a leaf. */
export const richShapes = () => once('rich trees', () => {
  const form = (make: (plain: boolean) => Two) => ({ full: make(false), light: make(true) });
  return { pine: form(fir), broad: form((p) => grow(PLANS.broad, p)), birch: form(birchMarks), dead: form(drowned) } satisfies Record<TreeKind, { full: Two; light: Two }>;
});

/** All four kinds, each for close by and for a little farther off. */
export function richTrees(): Record<TreeKind, Form> {
  const maps = leafPictures();
  const bark = trunks();
  const shapes = richShapes();
  const form = (kind: TreeKind, much = 1): Form => {
    const leaves = sprigs(maps[kind], much, undefined, TURNS[kind]);
    const parts = ([f, w]: Two): Parts => [[f, leaves], [w, bark]];
    return { full: parts(shapes[kind].full), light: parts(shapes[kind].light), shade: sprigShade(maps[kind]) };
  };
  return { pine: form('pine', 0.7), broad: form('broad'), birch: form('birch'), dead: form('dead', 0.5) };
}

/** A birch, with the dark marks that make it one. */
function birchMarks(plain: boolean): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const [f, w] = grow(PLANS.birch, plain);
  const { position: p, color: c } = w.attributes;
  // They're painted on: rings of darker bark, broken up, and more of them near the ground.
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.5) c.setXYZ(i, c.getX(i) * 0.5, c.getY(i) * 0.46, c.getZ(i) * 0.46);
  return [f, w];
}
