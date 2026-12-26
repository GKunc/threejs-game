import * as THREE from 'three';
import { seeded } from '../../solo/isles';
import { CELLS, HALF, type Vale } from '../../vale/land';
import { Masonry, at, fill } from '../masonry';
import { once } from '../shelf';
import { type Level, rich } from '../stage';
import { Stuff, dress } from '../surface';
import { air } from './air';
import { type Placing, Sprigs, canvas, leafPictures, sprigs } from './trees';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** What grows where. `much` is how likely it is at a spot, `size` how big it gets there: both shader sums. */
interface Kind { name: string; g: THREE.BufferGeometry; material: (p: Placing) => THREE.Material; count: number; side: number; much: string; size: string; sink?: number; float?: boolean; stiff?: boolean; hugs?: boolean }

/** Ferns, bushes, flowers, reeds and stones. Like the grass, they are always round you, and each has its own place in the world. */
export class Undergrowth {
  readonly root = new THREE.Group();
  private crags?: Crags;
  private readonly beds: Array<{ g: THREE.InstancedBufferGeometry; count: number }> = [];

  /** `land` is the shader that knows how high the ground is, and `maps` are what it reads. */
  constructor(private readonly land: string, private readonly maps: Record<string, THREE.IUniform>, private readonly vale: Vale) {}

  quality(level: Level) {
    this.root.visible = rich(level);
    if (!rich(level)) return;
    if (!this.beds.length) for (const k of kinds()) this.plant(k);
    if (!this.crags) this.root.add((this.crags = new Crags(this.vale, this.maps)).root);
    for (const { g, count } of this.beds) g.instanceCount = Math.round(count * (level === 'ultra' ? 1 : 0.5));
  }

  update(camera: THREE.Camera) { if (this.root.visible) this.crags?.update(camera); }

  private plant(k: Kind) {
    const rnd = seeded(k.name.length * 71 + k.name.charCodeAt(0));
    const g = new THREE.InstancedBufferGeometry();
    for (const [name, a] of Object.entries(k.g.attributes)) g.setAttribute(name, a as THREE.BufferAttribute);
    const seat = new Float32Array(k.count * 4);
    for (let i = 0; i < k.count; i++) seat.set([rnd() * k.side, rnd() * k.side, rnd(), rnd() * 6.283], i * 4);
    g.setAttribute('seat', new THREE.InstancedBufferAttribute(seat, 4));
    g.instanceCount = k.count;
    this.beds.push({ g, count: k.count });
    const side = k.side.toFixed(1);
    const placing: Placing = {
      key: k.name, uniforms: { ...this.maps, eye: air.eye, feet: air.feet, time: air.time, wind: air.wind },
      head: `${this.land}\nattribute vec4 seat; uniform vec3 eye, feet; uniform sampler2D slopes, grain;`,
      normal: `
        vec2 at = mod(seat.xy - eye.xz + ${side} * 0.5, ${side}) - ${side} * 0.5 + eye.xz;
        vec2 uvs = mapped(at);
        vec4 c = textureLod(cover, uvs, 0.0);
        vec3 lie = textureLod(slopes, (uvs * ${CELLS.toFixed(1)} + 0.5) / ${(CELLS + 1).toFixed(1)}, 0.0).xyz * 2.0 - 1.0;
        float broad = textureLod(grain, at * 0.0085, 0.0).r, mottle = textureLod(grain, at * 0.045, 0.0).r, drift = textureLod(grain, at * 0.021 + 0.37, 0.0).g;
        float ground = heightAt(at), level = lie.y, luck = fract(seat.z * 31.17), dist = distance(at, eye.xz);
        float road = smoothstep(0.05, 0.4, c.r), wood = smoothstep(0.35, 0.85, c.g), marsh = smoothstep(0.35, 0.8, c.a);
        float grows = clamp(${k.much}, 0.0, 1.0) * step(ground, 78.0);
        float size = (${k.size}) * step(seat.z, grows) * smoothstep(${side} * 0.5, ${side} * 0.4, dist);
        float cs = cos(seat.w), sn = sin(seat.w);
        mat3 turned = mat3(cs, 0.0, sn, 0.0, 1.0, 0.0, -sn, 0.0, cs);
        vec3 objectNormal = turned * normal;`,
      at: `
        vec3 transformed = turned * position * size;
        ${k.stiff ? '' : `
        float swing = position.y * position.y * size;
        float gust = textureLod(grain, at * 0.012 - time * vec2(0.035, 0.012) * wind, 0.0).r;
        vec2 blow = vec2(0.75, 0.3) * (gust - 0.32) * 0.7 * wind + vec2(sin(time * 2.7 + at.x), cos(time * 2.2 + at.y * 1.3)) * 0.05 * wind;
        vec2 off = at - feet.xz;
        float press = smoothstep(1.2, 0.2, length(off)) * step(abs(ground - feet.y), 1.2);
        transformed.xz += (blow + normalize(off + 0.001) * press * 0.9) * swing;
        transformed.y *= 1.0 - press * 0.4;`}
        ${k.hugs ? 'transformed.y += (heightAt(at + transformed.xz) - ground) * step(0.001, size);' : ''}
        transformed += vec3(at.x, ${k.float ? '0.014 + luck * 0.012' : `ground - ${(k.sink ?? 0.03).toFixed(3)} * size`}, at.y);`,
    };
    const mesh = new THREE.Mesh(g, k.material(placing));
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.root.add(mesh);
  }
}

/** Hard things, set down by the same rules as the soft ones. */
function placed<M extends THREE.MeshStandardMaterial>(m: M, p: Placing) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, p.uniforms);
    s.vertexShader = `uniform float time, wind; ${p.head}\n${s.vertexShader}`.replace('#include <beginnormal_vertex>', p.normal).replace('#include <begin_vertex>', p.at);
  };
  m.customProgramCacheKey = () => `placed ${p.key}`;
  return m;
}

function kinds(): Kind[] {
  const maps = leafPictures();
  const soft = (map: THREE.Texture, much = 1, turns = 0) => (p: Placing) => sprigs(map, much, p, turns);
  const fern = fernPicture();
  const [parsley, cups, reeds] = [flowerPicture('parsley'), flowerPicture('cups'), reedPicture()];
  const meadow = '(1.0 - road) * (1.0 - c.b) * (1.0 - wood) * smoothstep(0.82, 0.93, level) * step(0.35, ground)';
  return [
    { name: 'fern', g: fernPlant(), material: soft(fern, 0.8), count: 3000, side: 84, much: `(1.0 - road) * smoothstep(0.7, 0.85, level) * step(0.2, ground) * (wood * smoothstep(0.34, 0.62, mottle) * 0.95 + marsh * 0.25)`, size: '0.55 + luck * 0.65' },
    { name: 'bush', g: bush(), material: soft(maps.broad, 1, 1), count: 900, side: 116, much: `(1.0 - road) * (1.0 - c.b) * smoothstep(0.72, 0.86, level) * step(0.4, ground) * (smoothstep(0.05, 0.3, c.g) * (1.0 - smoothstep(0.5, 0.8, c.g)) * 0.5 + wood * 0.14 + smoothstep(0.66, 0.8, drift) * 0.2)`, size: '0.55 + luck * 0.75' },
    { name: 'parsley', g: crossed(3, 0.34, 1), material: soft(parsley, 0.22), count: 2000, side: 72, much: `${meadow} * smoothstep(0.55, 0.72, drift) * 0.8`, size: '0.55 + luck * 0.45' },
    { name: 'buttercups', g: crossed(2, 0.42, 1), material: soft(cups, 0.22), count: 3000, side: 56, much: `${meadow} * smoothstep(0.56, 0.4, drift) * smoothstep(0.45, 0.6, mottle) * 0.85`, size: '0.3 + luck * 0.2' },
    { name: 'reeds', g: crossed(3, 0.42, 1), material: soft(reeds, 0.4), count: 3200, side: 96, much: `(1.0 - road) * smoothstep(0.55, 0.32, ground) * smoothstep(-0.75, -0.3, ground) * smoothstep(0.36, 0.58, mottle)`, size: '1.05 + luck * 0.75' },
    {
      name: 'lilies', g: lily(), material: (p) => placed(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, side: THREE.DoubleSide }), p), count: 1500, side: 110, float: true, stiff: true,
      much: 'smoothstep(-0.5, -0.8, ground) * smoothstep(-2.4, -1.5, ground) * smoothstep(0.5, 0.62, drift)', size: '0.2 + luck * 0.24',
    },
    {
      name: 'stones', g: cut(5, 1, 9, 0.04, 0.72), material: (p) => dress(placed(new THREE.MeshStandardMaterial({ color: 0x77736f, roughness: 1 }), p), { all: Stuff.rock, moss: 0.6 }), count: 3000, side: 62, stiff: true, sink: 0.22,
      much: '0.05 + smoothstep(0.05, 0.3, c.r) * (1.0 - smoothstep(0.45, 0.8, c.r)) * 0.4 + smoothstep(0.92, 0.8, level) * 0.5 + smoothstep(0.7, 0.2, abs(ground)) * 0.45 + wood * 0.1', size: '0.035 + pow(luck, 5.0) * 0.4 + luck * 0.06',
    },
    {
      // What has come down already. It lies thickest under the trees it came from.
      name: 'fallen leaves', g: fallen(), material: (p) => placed(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), p), count: 4200, side: 52, stiff: true, hugs: true, sink: -0.015,
      much: 'step(0.1, ground) * smoothstep(0.6, 0.75, level) * (0.1 + smoothstep(0.02, 0.32, c.g) * 0.85) * (1.0 - c.b)', size: '0.8 + luck * 0.5',
    },
    {
      name: 'sticks', g: stick(), material: (p) => dress(placed(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), p), { moss: 0 }), count: 700, side: 70, stiff: true, sink: 0,
      much: '(1.0 - road) * wood * 0.55 * smoothstep(0.85, 0.93, level)', size: '0.5 + luck * 0.9',
    },
  ];
}

// ---------- Shapes

/** Flat cards standing in a star, which is what most small plants need. */
function crossed(n: number, half: number, high: number) {
  const f = new Sprigs(seeded(7));
  const white = new THREE.Color(0.8, 0.8, 0.78);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI + 0.3;
    f.add(V(Math.sin(a) * 0.06, 0, Math.cos(a) * 0.06), V(0, high, 0), V(Math.cos(a) * half, 0, -Math.sin(a) * half), V(0, 1, 0), white, 1);
  }
  return f.build();
}

/** Fronds that go up, over and down again. */
function fernPlant() {
  const rnd = seeded(14);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], card: number[] = [];
  const [young, old] = [new THREE.Color(0xb98a34), new THREE.Color(0x5d6b2c)];
  for (let k = 0; k < 10; k++) {
    const a = k * 2.4 + rnd() * 0.4;
    const [far, high] = [0.62 + rnd() * 0.32, 0.42 + rnd() * 0.36];
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const wide = 0.17 + rnd() * 0.05;
    const tone = old.clone().lerp(young, rnd());
    const id = rnd();
    const point = (t: number, side: number) => {
      const out = far * (t * 0.95 + 0.05);
      const y = high * (Math.sin(t * 2.35) * 1.05) + (side ? -0.03 : 0);
      return [c * out - s * wide * side, y, s * out + c * wide * side];
    };
    const N = 4;
    for (let i = 0; i < N; i++) for (const [t, side] of [[0, -1], [0, 1], [1, 1], [0, -1], [1, 1], [1, -1]]) {
      const u = (i + t) / N;
      pos.push(...point(u, side));
      const n = V(c * (u - 0.35) * 1.1 - s * side * 0.3, 1, s * (u - 0.35) * 1.1 + c * side * 0.3).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push((side + 1) / 2, u);
      const l = 0.55 + u * 0.5;
      col.push(tone.r * l, tone.g * l, tone.b * l);
      card.push(id);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, list, n] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 3], ['card', card, 1]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
  return g;
}

function bush() {
  const rnd = seeded(23);
  const f = new Sprigs(rnd);
  const tones = [0xe8a52c, 0xf5bd3e, 0xcf8a24].map((c) => new THREE.Color(c));
  for (let i = 0; i < 46; i++) {
    const a = i * 2.4;
    const v = Math.sqrt((i + 0.5) / 46);
    const way = V(Math.cos(a) * v, 1.15 - v * 0.85, Math.sin(a) * v).normalize();
    const root = V(Math.cos(a) * v * 0.42, 0.04 + rnd() * 0.3 * (1.2 - v), Math.sin(a) * v * 0.42);
    const long = 0.6 + rnd() * 0.3;
    const side = way.clone().cross(V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5)).normalize().multiplyScalar(long * 0.46);
    f.add(root, way.clone().multiplyScalar(long), side, way.clone().add(V(0, 0.4, 0)).normalize(), tones[i % 3], 0.6 + rnd() * 0.45);
  }
  return f.build();
}

/** A dozen leaves on the ground, each one curled its own way. */
function fallen() {
  const rnd = seeded(52);
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const tones = [0xf2b63a, 0xe08a22, 0xc2481c, 0xf7cd5a, 0x9c2f16, 0xb5701f].map((c) => new THREE.Color(c));
  for (let i = 0; i < 13; i++) {
    const [a, r, turn, size] = [rnd() * 6.28, Math.sqrt(rnd()) * 0.62, rnd() * 6.28, 0.045 + rnd() * 0.035];
    const m = at(Math.cos(a) * r, 0, Math.sin(a) * r, turn, (rnd() - 0.5) * 0.7);
    const [curl, tone] = [0.25 + rnd() * 0.5, tones[Math.floor(rnd() * tones.length)]];
    const [stalk, tip, left, right] = [V(0, 0, -1), V(0, curl * 0.6, 1.1), V(-0.72, curl, 0.05), V(0.72, curl, 0.05)].map((p) => p.multiplyScalar(size).applyMatrix4(m));
    for (const [p, q, s] of [[stalk, left, tip], [stalk, tip, right]]) for (const v of [p, q, s]) {
      pos.push(v.x, v.y, v.z);
      nor.push(0, 1, 0);
      const l = p === stalk && v === left ? 0.86 : 1;
      col.push(tone.r * l, tone.g * l, tone.b * l);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, list] of [['position', pos], ['normal', nor], ['color', col]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list, 3));
  return g;
}

function lily() {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const N = 14;
  const [green, edge] = [new THREE.Color(0x4f7a3a), new THREE.Color(0x7d8f45)];
  for (let i = 0; i < N; i++) {
    const [a, b] = [i, i + 1].map((k) => 0.22 + (k / N) * 5.85);
    for (const [r, t] of [[0, a], [1, b], [1, a]]) {
      pos.push(Math.cos(t) * r, r ? 0.01 : 0, Math.sin(t) * r);
      nor.push(0, 1, 0);
      const c = r ? edge : green;
      col.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, list] of [['position', pos], ['normal', nor], ['color', col]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list, 3));
  return g;
}

function stick() {
  const w = new Masonry(17);
  const rnd = seeded(17);
  w.stuff = Stuff.bark;
  const lay = (a: THREE.Vector3, b: THREE.Vector3, r: number) => w.add(new THREE.CylinderGeometry(r * 0.6, r, a.distanceTo(b), 5, 1).translate(0, a.distanceTo(b) / 2, 0), 0x5e4a3b, new THREE.Matrix4().compose(a, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()), V(1, 1, 1)), 0, 0.1);
  const line = [V(-0.7, 0.02, 0), V(-0.25, 0.06, 0.06), V(0.2, 0.05, 0), V(0.75, 0.03, 0.1)];
  for (let i = 1; i < line.length; i++) lay(line[i - 1], line[i], 0.036 - i * 0.006);
  for (let i = 0; i < 4; i++) { const s = V(-0.3 + i * 0.27, 0.05, 0.03); lay(s, s.clone().add(V(0.2 + rnd() * 0.2, 0.04 + rnd() * 0.12, (i % 2 ? 1 : -1) * (0.16 + rnd() * 0.2))), 0.014); }
  return w.build();
}

/** A lump of rock with flat faces: a ball, cut by a few planes. */
function cut(seed: number, detail: number, planes: number, ledges: number, tall = 1, upright = 0) {
  const rnd = seeded(seed);
  const cuts = Array.from({ length: planes }, () => {
    const n = V(rnd() - 0.5, (rnd() - 0.42) * (0.9 - upright * 0.62), rnd() - 0.5).normalize();
    return { n, d: 0.62 + rnd() * 0.34 };
  });
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const v = V();
  const wobble = Array.from({ length: 5 }, () => [rnd() * 6, rnd() * 6, rnd() * 6]);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = upright ? 1.5 : 1.05;
    for (const c of cuts) { const k = v.dot(c.n); if (k > 0.05) r = Math.min(r, c.d / k); }
    // Beds: some of it has worn back further than the rest.
    const bed = Math.floor((v.y * r * tall + Math.sin(v.x * 3 + wobble[0][0]) * 0.06) * 5.5);
    r *= 1 - ledges * (0.5 + 0.5 * Math.sin(bed * 12.9898 + seed)) + Math.sin(v.x * 9 + wobble[1][0]) * Math.sin(v.z * 8 + wobble[1][1]) * Math.sin(v.y * 7) * 0.02;
    p.setXYZ(i, v.x * r, v.y * r * tall, v.z * r);
  }
  const flat = g.index ? g.toNonIndexed() : g;
  flat.computeVertexNormals();
  flat.deleteAttribute('uv');
  return flat;
}

/** How far off each coarser version of a crag takes over, and how fine each is. */
const CRAG_STEPS = [{ to: 85, detail: 7 }, { to: 230, detail: 3 }, { to: Infinity, detail: 2 }];
/** Four shapes of crag, each as fine as the steps above, and where they stick out. */
export const cragShapes = (land: Vale) => once('crags', () => ({
  spots: cragSpots(land),
  shapes: ([(d) => cut(3, d, 18, 0.05, 1.5, 1), (d) => cut(8, d, 16, 0.07, 1.15, 0.8), (d) => cut(15, d, 20, 0.05, 1.8, 1), (d) => cut(27, d, 17, 0.06, 1.3, 0.6)] as Array<(detail: number) => THREE.BufferGeometry>).map((look) => CRAG_STEPS.map(({ detail }) => look(detail))),
}));

/** What makes a steep place a cliff and not just a steep place. Only where nobody can stand. */
class Crags {
  readonly root = new THREE.Group();
  private readonly spots: Array<{ m: THREE.Matrix4; at: THREE.Vector3; r: number; shape: number }>;
  /** By shape, and then by how fine. */
  private readonly meshes: THREE.InstancedMesh[][];
  private readonly frustum = new THREE.Frustum();
  private readonly ball = new THREE.Sphere();
  private readonly m = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3(1e9);
  private readonly way = new THREE.Vector3();

  constructor(land: Vale, maps: Record<string, THREE.IUniform>) {
    const material = cragMaterial(maps);
    const { spots, shapes } = cragShapes(land);
    this.spots = spots;
    this.meshes = shapes.map((steps, k) => steps.map((g, i) => {
      const mesh = new THREE.InstancedMesh(g, material, this.spots.filter((s) => s.shape === k).length);
      mesh.frustumCulled = false;
      mesh.castShadow = i < 2;
      mesh.receiveShadow = true;
      this.root.add(mesh);
      return mesh;
    }));
  }

  update(camera: THREE.Camera) {
    const dir = camera.getWorldDirection(new THREE.Vector3());
    if (camera.position.distanceToSquared(this.eye) < 1 && dir.dot(this.way) > 0.9998) return;
    this.eye.copy(camera.position);
    this.way.copy(dir);
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const count = this.meshes.map((l) => l.map(() => 0));
    for (const s of this.spots) {
      const d = s.at.distanceTo(this.eye) - s.r;
      this.ball.set(s.at, s.r);
      // Those close by are kept even when you look away, for their shadows.
      if (d > 45 && !this.frustum.intersectsSphere(this.ball)) continue;
      const i = CRAG_STEPS.findIndex((l) => d < l.to);
      this.meshes[s.shape][i].setMatrixAt(count[s.shape][i]++, s.m);
    }
    this.meshes.forEach((l, k) => l.forEach((m, i) => fill(m, count[k][i])));
  }
}

function cragMaterial(maps: Record<string, THREE.IUniform>) {
  const material = new THREE.MeshStandardMaterial({ roughness: 1 });
  material.onBeforeCompile = (s) => {
    s.uniforms.grain = maps.grain;
    s.vertexShader = `varying vec3 spot; varying vec3 leans;\n${s.vertexShader}`
      .replace('#include <project_vertex>', '#include <project_vertex>\n spot = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; leans = mat3(instanceMatrix) * objectNormal;');
    s.fragmentShader = `uniform sampler2D grain; varying vec3 spot; varying vec3 leans;\n${s.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
      // The same paint as the cliff behind it.
      float broad_ = texture2D(grain, spot.xz * 0.0085).r, mottle_ = texture2D(grain, spot.xz * 0.045).r, patchy_ = texture2D(grain, spot.xz * 0.021 + 0.4).g;
      diffuseColor.rgb = mix(vec3(0.115, 0.107, 0.108), vec3(0.235, 0.216, 0.202), patchy_ * 0.6 + broad_ * 0.4);
      float snowy = smoothstep(94.0, 116.0, spot.y + mottle_ * 34.0) * smoothstep(0.62, 0.86, normalize(leans).y);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 1.04, 1.12), snowy);`);
  };
  material.customProgramCacheKey = () => 'crag';
  return dress(material, { all: Stuff.rock, moss: 0.35, size: 3.4 });
}

function cragSpots(land: Vale) {
  const rnd = seeded(90);
  const spots: Array<{ m: THREE.Matrix4; at: THREE.Vector3; r: number; shape: number }> = [];
  const h = (x: number, z: number) => land.heightAt(x, z);
  const lean = (x: number, z: number) => Math.hypot(h(x + 2, z) - h(x - 2, z), h(x, z + 2) - h(x, z - 2)) / 4;
  const STEP = 6;
  for (let z = -HALF + 6; z < HALF - 6; z += STEP) for (let x = -HALF + 6; x < HALF - 6; x += STEP) {
    const [px, pz] = [x + (rnd() - 0.5) * STEP, z + (rnd() - 0.5) * STEP];
    const [turn, big, luck, tip] = [rnd(), rnd(), rnd(), rnd()];
    const steep = lean(px, pz);
    const y = h(px, pz);
    if (steep < 1.3 || y < 1 || luck > 0.35 + (steep - 1.3) * 0.7) continue;
    const size = (1.6 + big ** 2 * 3) * (1 + THREE.MathUtils.smoothstep(y, 18, 90) * 1.9);
    // All of it has to be somewhere nobody can walk.
    if ([0, 1, 2, 3, 4, 5].some((k) => lean(px + Math.cos(k * 1.05) * size * 0.95, pz + Math.sin(k * 1.05) * size * 0.95) < 1.18)) continue;
    const [gx, gz] = [h(px + 2, pz) - h(px - 2, pz), h(px, pz + 2) - h(px, pz - 2)];
    const g = Math.hypot(gx, gz) || 1;
    // Mostly inside the hill, facing out of it, and leaning back the way it does.
    const back = Math.PI / 2 - Math.atan(steep);
    const sunk = size * (0.5 + tip * 0.24);
    spots.push({ m: at(px + (gx / g) * sunk * 0.8, y - sunk * 0.25, pz + (gz / g) * sunk * 0.8, Math.atan2(-gx, -gz) + (turn - 0.5) * 1.1, -back * 0.85 + (tip - 0.5) * 0.12, [size * (0.8 + turn * 0.7), size * (0.9 + big * 0.7), size * 0.95]), at: V(px, y, pz), r: size * 2.4, shape: spots.length % 4 });
  }
  return spots;
}

// ---------- Pictures

function fernPicture() {
  const rnd = seeded(52);
  return canvas(256, 512, (g) => {
    g.fillStyle = 'rgba(130,150,95,0.004)';
    g.fillRect(0, 0, 256, 512);
    g.strokeStyle = 'rgb(120,110,70)';
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(128, 512); g.lineTo(128, 6); g.stroke();
    for (let i = 0; i < 21; i++) {
      const u = i / 21;
      const y = 486 - u * 474;
      const long = Math.sin(Math.min(1, (u + 0.09) * 1.7) * Math.PI * 0.5) * (1 - u) ** 0.72 * 122 + 5;
      for (const s of [-1, 1]) {
        const n = Math.max(3, Math.round(long / 6));
        for (let k = 0; k < n; k++) {
          const t = k / n;
          const [x, py] = [128 + s * t * long, y - t * long * 0.3];
          const w = (1 - t) * 11 * (1 - u * 0.5) + 3;
          for (const q of [-1, 1]) {
            const l = 122 + rnd() * 74 + t * 34;
            g.fillStyle = `rgb(${l * 0.97},${l},${l * 0.8})`;
            g.beginPath();
            g.ellipse(x + s * 2, py + q * w * 0.36, 3.6, w * 0.46, s * q * -0.5, 0, 7);
            g.fill();
          }
        }
      }
    }
  });
}

function flowerPicture(kind: 'parsley' | 'cups') {
  const rnd = seeded(kind === 'cups' ? 70 : 71);
  return canvas(256, 512, (g) => {
    g.fillStyle = 'rgba(140,155,100,0.004)';
    g.fillRect(0, 0, 256, 512);
    g.lineCap = 'round';
    const heads: Array<[number, number, number]> = [];
    const n = kind === 'cups' ? 9 : 5;
    for (let i = 0; i < n; i++) {
      const [x, y] = [30 + rnd() * 196, 46 + rnd() * (kind === 'cups' ? 210 : 150)];
      g.strokeStyle = `rgb(${50 + rnd() * 20},${72 + rnd() * 24},36)`;
      g.lineWidth = 4;
      g.beginPath(); g.moveTo(128 + (rnd() - 0.5) * 40, 512); g.quadraticCurveTo(128 + (x - 128) * 0.35, 300, x, y); g.stroke();
      heads.push([x, y, 0.75 + rnd() * 0.4]);
    }
    // Leaves round the foot.
    for (let i = 0; i < 26; i++) {
      const l = 48 + rnd() * 44;
      g.strokeStyle = `rgb(${l * 0.72},${l * 0.92},${l * 0.4})`;
      g.lineWidth = 5 + rnd() * 5;
      const x = 128 + (rnd() - 0.5) * 60;
      g.beginPath(); g.moveTo(x, 512); g.quadraticCurveTo(x + (rnd() - 0.5) * 60, 420, x + (rnd() - 0.5) * 190, 330 + rnd() * 110); g.stroke();
    }
    for (const [x, y, k] of heads) {
      if (kind === 'parsley') {
        for (let i = 0; i < 13; i++) {
          const a = -Math.PI + (i / 12) * Math.PI;
          const [hx, hy] = [x + Math.cos(a) * 38 * k, y + 8 + Math.sin(a) * 17 * k];
          g.strokeStyle = 'rgb(150,118,66)';
          g.lineWidth = 1.6;
          g.beginPath(); g.moveTo(x, y + 26 * k); g.lineTo(hx, hy); g.stroke();
          for (let j = 0; j < 10; j++) {
            const l = 212 + rnd() * 43;
            g.fillStyle = `rgb(${l},${l * 0.88},${l * 0.66})`;
            g.beginPath(); g.arc(hx + (rnd() - 0.5) * 17 * k, hy + (rnd() - 0.5) * 9 * k, 2.4 + rnd() * 1.8, 0, 7); g.fill();
          }
        }
      } else {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * 6.28 + k;
          g.fillStyle = `rgb(${225 + rnd() * 30},${172 + rnd() * 34},${24 + rnd() * 20})`;
          g.beginPath(); g.ellipse(x + Math.cos(a) * 10 * k, y + Math.sin(a) * 6.5 * k, 11 * k, 7.5 * k, a, 0, 7); g.fill();
        }
        g.fillStyle = 'rgb(188,118,18)';
        g.beginPath(); g.ellipse(x, y, 6 * k, 4.4 * k, 0, 0, 7); g.fill();
      }
    }
  });
}

function reedPicture() {
  const rnd = seeded(81);
  return canvas(256, 512, (g) => {
    g.fillStyle = 'rgba(140,140,80,0.004)';
    g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 34; i++) {
      const x = 128 + (rnd() - 0.5) * 170;
      const [tx, ty] = [x + (rnd() - 0.5) * 130, 10 + rnd() * 240];
      const l = 92 + rnd() * 88;
      const dry = rnd() < 0.3 ? 1.25 : 0.86;
      const w = 3 + rnd() * 4;
      g.fillStyle = `rgb(${l * dry * 0.5},${l * 0.55},${l * 0.36})`;
      g.beginPath(); g.moveTo(x - w, 512); g.quadraticCurveTo(x - w * 0.6, 260, tx, ty); g.quadraticCurveTo(x + w * 0.6, 260, x + w, 512); g.fill();
    }
    for (let i = 0; i < 4; i++) {
      const x = 60 + i * 44 + rnd() * 20;
      const y = 40 + rnd() * 90;
      g.strokeStyle = 'rgb(128,128,66)';
      g.lineWidth = 4;
      g.beginPath(); g.moveTo(x, 512); g.lineTo(x + 6, y); g.stroke();
      g.strokeStyle = 'rgb(92,58,34)';
      g.lineWidth = 13;
      g.lineCap = 'round';
      g.beginPath(); g.moveTo(x + 5, y + 26); g.lineTo(x + 3, y + 88); g.stroke();
    }
  });
}
