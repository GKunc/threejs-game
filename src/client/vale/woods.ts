import * as THREE from 'three';
import { seeded } from '../../solo/isles';
import { HALF, type Tree, type TreeKind, type Vale } from '../../vale/land';
import { FAR_SHADE, MID_SHADE } from '../atmosphere';
import { Masonry, at, fill } from '../masonry';
import { once } from '../shelf';
import { type Level, rich } from '../stage';
import { Stuff, dress } from '../surface';
import { air } from './air';
import { type Form, type Parts, SWAY, TURNING, TURNS, canvas, richTrees } from './trees';

const KINDS: TreeKind[] = ['pine', 'broad', 'birch', 'dead'];
/** How far away a tree turns into a picture of itself. */
const NEAR: Record<Level, number> = { low: 30, medium: 44, high: 62, ultra: 88 };
/** And how far away the rich ones lose most of their leaves and all of their twigs. */
const FULL: Record<Level, number> = { low: 0, medium: 0, high: 20, ultra: 32 };
/** The most whole trees of one kind there can be at once. */
const MOST = 640;
const CHUNK = 60;
const ACROSS = Math.ceil((HALF * 2) / CHUNK);
/** The box a picture of a tree is taken in: half its width, and its height. */
const BOX: Record<TreeKind, [half: number, high: number]> = { pine: [3.2, 13], broad: [5.2, 10.4], birch: [3.2, 10.6], dead: [3.4, 7.4] };
const RICH_BOX: typeof BOX = { pine: [3.7, 13], broad: [5.3, 10.8], birch: [3, 11], dead: [3.7, 8] };

export type Bake = (object: THREE.Object3D, camera: THREE.Camera, width: number, height: number) => THREE.Texture;

type Stand = Record<TreeKind, THREE.InstancedMesh[]>;
const each = <T>(make: (kind: TreeKind) => T) => Object.fromEntries(KINDS.map((k) => [k, make(k)])) as Record<TreeKind, T>;

/** The plain trees, the boulders and the emberwort: everything here that takes a while and doesn't need painting. */
export const woodShapes = () => once('trees', () => ({ trees: { pine: pine(), broad: broad(), birch: birch(), dead: dead() } satisfies Record<TreeKind, [leaves: THREE.BufferGeometry, wood: THREE.BufferGeometry]>, boulders: [3, 11, 29].map(boulder), emberwort: emberwort() }));

interface Chunk { x: number; z: number; low: number; high: number; trees: Tree[] }

/** One kind of tree to plant somewhere else, plainly or well, with what its shadow is made with. */
export function sapling(kind: TreeKind, lush: boolean): { parts: Parts; shade?: THREE.Material } {
  if (lush) { const { light, shade } = richTrees()[kind]; return { parts: light, shade }; }
  const [leaves, bark] = woodShapes().trees[kind];
  return { parts: [[leaves, kind === 'pine' ? leafMaterial(needlePicture(), 0.4) : leafMaterial(leafPicture(), 0.42, TURNS[kind])], [bark, barkMaterial()]] };
}

/** Everything that grows, apart from the grass. */
export class Woods {
  readonly root = new THREE.Group();
  /** Whole trees, by how much of them there is. */
  private readonly plain: Stand;
  private full?: Stand;
  private light?: Stand;
  private readonly far: Record<TreeKind, THREE.InstancedMesh>;
  private readonly pictures: Array<Record<TreeKind, THREE.Material>> = [];
  private readonly chunks: Chunk[] = [];
  private readonly places = new Map<Tree, THREE.Matrix4>();
  private readonly frustum = new THREE.Frustum();
  private readonly sphere = new THREE.Sphere();
  private readonly m = new THREE.Matrix4();
  private readonly herbs: THREE.InstancedMesh;
  private readonly lastEye = new THREE.Vector3(1e9);
  private readonly lastDir = new THREE.Vector3();

  constructor(private readonly land: Vale, private readonly bake: Bake) {
    const needles = leafMaterial(needlePicture(), 0.4);
    const leaves = leafPicture();
    const foliage = each((kind) => (kind === 'pine' ? needles : leafMaterial(leaves, 0.42, TURNS[kind])));
    const bark = barkMaterial();
    const { trees } = woodShapes();
    const forms = each((kind): Parts => [[trees[kind][0], foliage[kind]], [trees[kind][1], bark]]);
    const many = (kind: TreeKind) => land.trees.reduce((n, t) => n + (t.kind === kind ? 1 : 0), 0);
    this.plain = this.stand((kind) => forms[kind], (_, m) => m === bark);
    this.far = {} as typeof this.far;
    this.pictures.push(each((kind) => picture(TURNS[kind], portrait(BOX[kind], forms[kind], bake))));
    for (const kind of KINDS) {
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), this.pictures[0][kind], many(kind));
      mesh.frustumCulled = false;
      this.far[kind] = mesh;
      this.root.add(mesh);
    }
    const by = new Map<number, Chunk>();
    for (const t of land.trees) {
      const [i, j] = [Math.floor((t.x + HALF) / CHUNK), Math.floor((t.z + HALF) / CHUNK)];
      const key = j * ACROSS + i;
      if (!by.has(key)) by.set(key, { x: (i + 0.5) * CHUNK - HALF, z: (j + 0.5) * CHUNK - HALF, low: Infinity, high: -Infinity, trees: [] });
      const c = by.get(key)!;
      c.trees.push(t);
      c.low = Math.min(c.low, t.y);
      c.high = Math.max(c.high, t.y + 12);
      this.places.set(t, at(t.x, t.y - 0.12, t.z, t.turn, 0, [t.size, t.size * (0.94 + (t.turn % 1) * 0.16), t.size]));
    }
    this.chunks.push(...by.values());
    this.root.add(this.boulders(), this.shades());
    this.herbs = this.emberwort();
    this.root.add(this.herbs);
  }

  /** Room for as many whole trees as there can be round you, of every kind. */
  private stand(parts: (kind: TreeKind) => Parts, shaded: (kind: TreeKind, m: THREE.Material) => boolean, shade?: (kind: TreeKind) => THREE.Material): Stand {
    return each((kind) => parts(kind).map(([g, material], i) => {
      const mesh = new THREE.InstancedMesh(g, material, MOST);
      mesh.castShadow = true;
      mesh.receiveShadow = shaded(kind, material);
      if (shade && i === 0) mesh.customDepthMaterial = shade(kind);
      mesh.frustumCulled = false;
      this.root.add(mesh);
      return mesh;
    }));
  }

  /** The good trees take a moment to grow, so they only do it for somebody who'll see them. */
  quality(level: Level) {
    const lush = rich(level);
    if (lush && !this.full) {
      const forms: Record<TreeKind, Form> = richTrees();
      this.full = this.stand((k) => forms[k].full, () => true, (k) => forms[k].shade);
      this.light = this.stand((k) => forms[k].light, () => true, (k) => forms[k].shade);
      this.pictures.push(each((k) => picture(TURNS[k], portrait(RICH_BOX[k], forms[k].full, this.bake, 2), portrait(RICH_BOX[k], forms[k].full, this.bake, 1, true))));
    }
    for (const [set, on] of [[this.plain, !lush], [this.full, lush], [this.light, lush]] as const) if (set && !on) for (const kind of KINDS) for (const m of set[kind]) m.visible = false;
    for (const kind of KINDS) {
      this.far[kind].material = this.pictures[lush ? 1 : 0][kind];
      this.far[kind].receiveShadow = lush;
    }
    this.lastEye.set(1e9, 0, 0);
  }

  update(camera: THREE.Camera, level: Level, picked: (id: string) => boolean, t: number) {
    const eye = camera.position;
    const dir = camera.getWorldDirection(v1);
    // Trees don't move. Only look again once you have.
    if (eye.distanceToSquared(this.lastEye) > 0.25 || dir.dot(this.lastDir) < 0.9998) {
      this.lastEye.copy(eye);
      this.lastDir.copy(dir);
      this.sort(camera, NEAR[level], FULL[level]);
    }
    if (Math.floor(t * 2) !== this.herbTick) {
      this.herbTick = Math.floor(t * 2);
      let n = 0;
      for (const h of this.land.herbs) {
        if (Math.hypot(h.x - eye.x, h.z - eye.z) > 120 || picked(h.id)) continue;
        this.herbs.setMatrixAt(n++, at(h.x, h.y, h.z, h.x));
      }
      fill(this.herbs, n);
    }
  }
  private herbTick = -1;

  private sort(camera: THREE.Camera, near: number, close: number) {
    const eye = camera.position;
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const first = close > 0 ? this.full! : undefined;
    const second = close > 0 ? this.light! : this.plain;
    const count = each(() => 0);
    const fewer = each(() => 0);
    const afar = each(() => 0);
    for (const c of this.chunks) {
      const away = Math.hypot(c.x - eye.x, c.z - eye.z);
      this.sphere.center.set(c.x, (c.low + c.high) / 2, c.z);
      this.sphere.radius = Math.hypot(CHUNK * 0.75, (c.high - c.low) / 2 + 4);
      const seen = this.frustum.intersectsSphere(this.sphere);
      // Those close by are kept even when you look away, for their shadows.
      if (!seen && away > near + CHUNK * 0.72) continue;
      for (const t of c.trees) {
        const d = Math.hypot(t.x - eye.x, t.z - eye.z);
        const place = this.places.get(t)!;
        if (first && d < close && count[t.kind] < MOST) {
          for (const m of first[t.kind]) m.setMatrixAt(count[t.kind], place);
          count[t.kind]++;
        } else if (d < near) {
          if (fewer[t.kind] >= MOST || (!seen && d > 45)) continue;
          for (const m of second[t.kind]) m.setMatrixAt(fewer[t.kind], place);
          fewer[t.kind]++;
        } else if (seen) this.far[t.kind].setMatrixAt(afar[t.kind]++, place);
      }
    }
    for (const kind of KINDS) {
      if (first) for (const m of first[kind]) fill(m, count[kind]);
      for (const m of second[kind]) fill(m, fewer[kind]);
      fill(this.far[kind], afar[kind]);
    }
  }

  /** Every tree's shadow for as far as you can see, thrown by something much simpler than a tree. */
  private shades() {
    const group = new THREE.Group();
    const holes = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    holes.onBeforeCompile = (s) => {
      s.vertexShader = `varying vec3 leafAt;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nleafAt = (instanceMatrix * vec4(position, 1.0)).xyz;');
      s.fragmentShader = `varying vec3 leafAt;\n${s.fragmentShader}`.replace('#include <clipping_planes_fragment>', `
        vec3 cell = leafAt * 1.7;
        if (sin(cell.x + sin(cell.y * 1.3) * 1.4) * sin(cell.z * 1.1 + sin(cell.x * 0.9)) * sin(cell.y * 1.2 + cell.z * 0.4) > 0.16) discard;`);
    };
    const crown: Record<TreeKind, THREE.BufferGeometry> = {
      // A good deal smaller than the crowns they stand for, or whole trees would be in their own shade.
      pine: new THREE.ConeGeometry(1.8, 9.6, 7, 1, true).translate(0, 6.8, 0),
      broad: new THREE.IcosahedronGeometry(1, 1).scale(3.1, 2.4, 3.1).translate(0, 6.3, 0),
      birch: new THREE.IcosahedronGeometry(1, 1).scale(1.5, 2.7, 1.5).translate(0, 6.5, 0),
      dead: new THREE.CylinderGeometry(0.16, 0.24, 5, 4, 1, true).translate(0, 2.5, 0),
    };
    for (const kind of KINDS) {
      const mine = this.land.trees.filter((t) => t.kind === kind);
      const mesh = new THREE.InstancedMesh(crown[kind], new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), mine.length);
      mine.forEach((t, i) => mesh.setMatrixAt(i, this.places.get(t)!));
      mesh.customDepthMaterial = holes;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.layers.set(FAR_SHADE);
      mesh.layers.enable(MID_SHADE);
      group.add(mesh);
    }
    return group;
  }

  private boulders() {
    const group = new THREE.Group();
    const material = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), { all: Stuff.rock, moss: 0.8 });
    // One mesh for each quarter of the vale, so that most of them can be skipped.
    const shapes = woodShapes().boulders;
    for (let q = 0; q < 4; q++) shapes.forEach((g, k) => {
      const mine = this.land.rocks.filter((r) => (r.x > 0 ? 1 : 0) + (r.z > 0 ? 2 : 0) === q && r.seed % 3 === k);
      if (!mine.length) return;
      const mesh = new THREE.InstancedMesh(g, material, mine.length);
      mine.forEach((r, i) => mesh.setMatrixAt(i, at(r.x, r.y - r.h * 0.1, r.z, r.seed, 0, [r.r, r.h, r.r * 0.92])));
      mesh.computeBoundingSphere();
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.layers.enable(FAR_SHADE);
      group.add(mesh);
    });
    return group;
  }

  private emberwort() {
    const mesh = new THREE.InstancedMesh(woodShapes().emberwort, new THREE.MeshBasicMaterial({ vertexColors: true }), this.land.herbs.length);
    mesh.frustumCulled = false;
    return mesh;
  }
}

function boulder(seed: number) {
  const g = new Masonry(seed).add(new THREE.IcosahedronGeometry(1, 2), 0x77727f, undefined, 0.13, 0).build();
  const [pos, col] = [g.attributes.position, g.attributes.color];
  g.computeVertexNormals();
  const nor = g.attributes.normal;
  // Moss where the rain sits.
  for (let i = 0; i < pos.count; i++) {
    const moss = THREE.MathUtils.smoothstep(nor.getY(i) + Math.sin(pos.getX(i) * 5 + seed) * 0.25, 0.45, 0.95) * 0.75;
    c1.setRGB(col.getX(i), col.getY(i), col.getZ(i)).lerp(c2.setHex(0x55632f), moss);
    c1.multiplyScalar(0.72 + Math.max(0, pos.getY(i)) * 0.3);
    col.setXYZ(i, c1.r, c1.g, c1.b);
  }
  return g;
}

function emberwort() {
  const rnd = seeded(6);
  const w = new Masonry(4);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 6.28 + rnd();
    const h = 0.22 + rnd() * 0.3;
    const lean = 0.35 + rnd() * 0.4;
    const m = at(0, 0, 0, a, lean);
    w.add(new THREE.ConeGeometry(0.035, h, 4).translate(0, h / 2, 0), 0x5f7a3a, m);
    if (i % 2 === 0) w.add(new THREE.OctahedronGeometry(0.055).scale(1, 1.5, 1).translate(0, h + 0.04, 0), 0xffa04a, m, 0, 0.2);
  }
  return w.build();
}

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const c1 = new THREE.Color();
const c2 = new THREE.Color();
const hsl = { h: 0, s: 0, l: 0 };

// ---------- What the wind does, and the light through the leaves

/** Whatever comes between the camera and you thins out, in a pattern too fine to notice. */
const THIN = /* glsl */ `
  {
    vec3 line = feet + vec3(0.0, 1.3, 0.0) - cameraPosition;
    vec3 from = seenAs - cameraPosition;
    float along = clamp(dot(from, line) / dot(line, line), 0.0, 1.0);
    float gap = min(length(from - line * along) - 0.25, length(from) * 0.62 - 0.3);
    float speck = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (gap < 0.35 + speck * 1.0) discard;
  }`;

function barkMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { feet: air.feet });
    s.vertexShader = `varying vec3 seenAs;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        seenAs = (instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        seenAs = transformed;
      #endif`);
    s.fragmentShader = `uniform vec3 feet; varying vec3 seenAs;\n${s.fragmentShader}`.replace('#include <clipping_planes_fragment>', THIN);
  };
  return dress(m, { moss: 0 });
}

function leafMaterial(map: THREE.Texture, cut: number, turns = 0) {
  const m = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: cut, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { time: air.time, wind: air.wind, sunAt: air.sun, glow: air.glow, night: air.night, wet: air.wet, feet: air.feet });
    s.vertexShader = `uniform float time, wind; varying vec3 seenAs; varying float shade; flat varying vec3 vTurn;\n${TURNING}\n${s.vertexShader}`
      .replace('#include <begin_vertex>', `${SWAY}
        #ifdef USE_INSTANCING
          shade = 0.86 + fract(sin(dot(instanceMatrix[3].xz, vec2(12.9, 78.2))) * 437.5) * 0.28;
          vTurn = turning(instanceMatrix[3].xz, ${turns.toFixed(2)});
          seenAs = (instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          shade = 1.0; seenAs = transformed; vTurn = vec3(1.0);
        #endif`);
    s.fragmentShader = `uniform vec3 sunAt, glow, feet; uniform float night, wet; varying vec3 seenAs; varying float shade; flat varying vec3 vTurn;\n${s.fragmentShader}`
      .replace('#include <clipping_planes_fragment>', THIN)
      // Both sides of a leaf are lit as if they were the outside of the crown.
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= vTurn * vec3(shade * 1.04, shade, shade * 0.92) * (1.0 - wet * 0.25);`)
      .replace('#include <opaque_fragment>', `
        float through = pow(max(dot(normalize(seenAs - cameraPosition), sunAt), 0.0), 5.0);
        outgoingLight += diffuseColor.rgb * glow * through * 0.75 * (1.0 - night * 0.9) * (1.0 - wet);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `leaves ${turns}`;
  return m;
}

/** A flat picture of a tree that turns to face you, shaded as if it were round, or if there's a picture of its `shape`, as it really is. */
function picture(turns: number, map: THREE.Texture, shape?: THREE.Texture) {
  const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.32 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { sunAt: air.sun, glow: air.glow, night: air.night, wet: air.wet, shape: { value: shape } });
    s.vertexShader = `uniform vec3 sunAt; varying vec3 seenAs; varying float shade; varying vec2 on; flat varying vec3 vTurn;\n${TURNING}\n${s.vertexShader}`
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', `
        vec3 rootAt = instanceMatrix[3].xyz;
        float wide = length(instanceMatrix[0].xyz), tall = length(instanceMatrix[1].xyz);
        vec2 to = normalize(cameraPosition.xz - rootAt.xz);
        vec3 across = vec3(to.y, 0.0, -to.x);
        vec3 stands = rootAt + across * position.x * wide * SIZE.x * 2.0 + vec3(0.0, position.y * tall * SIZE.y, 0.0);
        // Undone again by the instance's own placing, a line or two further on.
        vec3 transformed = (inverse(instanceMatrix) * vec4(stands, 1.0)).xyz;
        seenAs = stands; on = uv;
        shade = 0.86 + fract(sin(dot(rootAt.xz, vec2(12.9, 78.2))) * 437.5) * 0.28;
        vTurn = turning(rootAt.xz, ${turns.toFixed(2)});`)
      // Shaded by hills and by other trees, but not by itself.
      .replace('#include <shadowmap_vertex>', '#ifdef USE_SHADOWMAP\n worldPosition.xyz += sunAt * 7.0;\n#endif\n#include <shadowmap_vertex>')
      .replace('void main() {', `const vec2 SIZE = vec2(${(map.userData.half as number).toFixed(2)}, ${(map.userData.high as number).toFixed(2)});\nvoid main() {`);
    s.fragmentShader = `uniform vec3 sunAt, glow; uniform float night, wet; uniform sampler2D shape; varying vec3 seenAs; varying float shade; varying vec2 on; flat varying vec3 vTurn;\n${s.fragmentShader}`
      .replace('#include <normal_fragment_begin>', `
        vec2 off = on * 2.0 - 1.0;
        vec3 normal = normalize(${shape ? 'texture2D(shape, on).xyz / max(texture2D(shape, on).a, 0.05) * 2.0 - 1.0' : 'vec3(off.x * 1.1, off.y * 0.8 + 0.35, 0.75)'});
        // From the way the picture faces, which is towards you, to the way the camera sees it.
        vec3 nonPerturbedNormal = normal;`)
      // Where there's no tree the picture is black, and that mustn't creep into the edges of what is.
      .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb /= max(diffuseColor.a, 0.05);')
      // The leaves are the only strong colour in it, which is how they're told from the bark.
      .replace('#include <color_fragment>', `
        float strong = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float leafy = smoothstep(0.62, 0.86, (strong - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b))) / max(strong, 0.001));
        diffuseColor.rgb *= mix(vec3(1.0), vTurn, leafy) * vec3(shade * 1.04, shade, shade * 0.92) * (1.0 - wet * 0.25);`)
      .replace('#include <opaque_fragment>', `
        float through = pow(max(dot(normalize(seenAs - cameraPosition), sunAt), 0.0), 5.0);
        outgoingLight += diffuseColor.rgb * glow * ${shape ? '(through + 0.12)' : 'through'} * 0.75 * (1.0 - night * 0.9) * (1.0 - wet);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `picture ${turns} ${!!shape} ${map.userData.half} ${map.userData.high}`;
  return m;
}

/** Takes the picture: the tree's own colours, without any light on it. */
function portrait([half, high]: [number, number], parts: Parts, bake: Bake, fine = 1, shape = false) {
  const g = new THREE.Group();
  for (const [geometry, m] of parts) {
    const { map } = m as THREE.MeshLambertMaterial;
    g.add(new THREE.Mesh(geometry, shape ? new THREE.ShaderMaterial({
      uniforms: { map: { value: map } }, side: THREE.DoubleSide,
      vertexShader: 'varying vec3 n; varying vec2 at; void main(){ n = normal; at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; varying vec3 n; varying vec2 at; void main(){ ${map ? 'if (texture2D(map, at).a < 0.4) discard;' : ''} gl_FragColor = vec4(normalize(n) * 0.5 + 0.5, 1.0); }`,
    }) : new THREE.MeshBasicMaterial({ vertexColors: true, map, alphaTest: map ? 0.4 : 0, side: THREE.DoubleSide })));
  }
  const t = bake(g, new THREE.OrthographicCamera(-half, half, high, 0, -20, 20), 256 * fine, 512 * fine);
  t.userData = { half, high };
  return t;
}

// ---------- Leaves, drawn once

function leafPicture() {
  const rnd = seeded(18);
  return canvas(128, 128, (g) => {
    // Never fully see-through black, or the edges go dark in the distance.
    g.fillStyle = 'rgba(190,200,150,0.004)';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 46; i++) {
      const a = rnd() * 6.28;
      const d = Math.sqrt(rnd()) * 47;
      const l = 168 + rnd() * 87;
      g.save();
      g.translate(64 + Math.cos(a) * d, 64 + Math.sin(a) * d);
      g.rotate(a + (rnd() - 0.5) * 1.6);
      g.fillStyle = `rgb(${l},${l},${l * 0.94})`;
      g.beginPath();
      g.moveTo(-9, 0);
      g.quadraticCurveTo(0, -8, 11, 0);
      g.quadraticCurveTo(0, 8, -9, 0);
      g.fill();
      g.restore();
    }
  });
}

function needlePicture() {
  const rnd = seeded(27);
  return canvas(128, 128, (g) => {
    g.fillStyle = 'rgba(180,195,170,0.004)';
    g.fillRect(0, 0, 128, 128);
    g.lineCap = 'round';
    // A bough: a stem along the picture with twigs hanging off both sides, shorter towards the tip.
    for (let i = 0; i < 26; i++) {
      const u = i / 26;
      const y = 126 - u * 118;
      for (const s of [-1, 1]) {
        const long = (1 - u) ** 0.8 * 50 + 9;
        const n = Math.ceil(long / 5);
        for (let k = 0; k < n; k++) {
          const x = 64 + s * (k / n) * long;
          const l = 135 + rnd() * 100 + (k / n) * 20;
          g.strokeStyle = `rgb(${l},${l},${l * 0.96})`;
          g.lineWidth = 2.6;
          g.beginPath();
          g.moveTo(x, y - (k / n) * long * 0.28);
          g.lineTo(x + s * (3 + rnd() * 5), y - (k / n) * long * 0.28 - 6 - rnd() * 6);
          g.stroke();
        }
      }
    }
  });
}

// ---------- The trees

/** Cards of leaf, each knowing which way is out of the crown. */
class Foliage {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];

  /** A square of leaf: middle, two half-edges, and the direction it's lit from. */
  card(c: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, out: THREE.Vector3, color: THREE.Color, dark = 1) {
    const corner = (s: number, t: number) => v2.copy(c).addScaledVector(right, s).addScaledVector(up, t).toArray();
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      this.pos.push(...corner(s, t));
      this.nor.push(out.x, out.y, out.z);
      this.uv.push((s + 1) / 2, (t + 1) / 2);
      const k = dark * (0.88 + (t + 1) * 0.08);
      this.col.push(color.r * k, color.g * k, color.b * k);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

/** A branch: a bent, tapering tube. */
function branch(w: Masonry, points: Array<[number, number, number]>, from: number, to: number, color: number, sides = 5) {
  // Birch and dead wood are smooth. The rest is not.
  w.stuff = new THREE.Color(color).getHSL(hsl).l > 0.3 ? Stuff.plaster : Stuff.bark;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [new THREE.Vector3(...points[i - 1]), new THREE.Vector3(...points[i])];
    const long = a.distanceTo(b);
    const r = (k: number) => from + (to - from) * (k / (points.length - 1));
    const g = new THREE.CylinderGeometry(r(i), r(i - 1), long * 1.04, sides, 1, true).translate(0, long / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    w.add(g, color, new THREE.Matrix4().compose(a, q, new THREE.Vector3(1, 1, 1)), 0.012, 0.12);
  }
}
const wood = (w: Masonry) => {
  const g = w.build();
  // The bark sways too, and the sway is worked out from these.
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
};

function pine(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const rnd = seeded(5);
  const w = new Masonry(5);
  branch(w, [[0, -0.4, 0], [0.05, 3.5, 0], [0, 8, 0.05], [0.04, 11.8, 0]], 0.3, 0.04, 0x55402f, 6);
  const f = new Foliage();
  const [low, high] = [new THREE.Color(0x2a4c3e), new THREE.Color(0x5a7d4c)];
  // The lowest boughs are above your head, or there'd be no walking in a wood.
  const tiers = 12;
  for (let i = 0; i < tiers; i++) {
    const u = i / (tiers - 1);
    const y = 3.7 + u * 8.2;
    const long = (1 - u) ** 0.85 * 2.75 + 0.32;
    const n = Math.max(4, Math.round(8 - u * 4));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.28 + i * 1.1 + rnd() * 0.5;
      const reach = long * (0.82 + rnd() * 0.36);
      const droop = 0.42 - u * 0.62 + rnd() * 0.2;
      const along = new THREE.Vector3(Math.cos(a) * Math.cos(droop), -Math.sin(droop), Math.sin(a) * Math.cos(droop));
      const side = new THREE.Vector3(-Math.sin(a), 0.12 * (rnd() - 0.5), Math.cos(a));
      const c = along.clone().multiplyScalar(reach / 2).add(new THREE.Vector3(0, y, 0));
      const out = new THREE.Vector3(Math.cos(a) * 0.8, 0.55, Math.sin(a) * 0.8).normalize();
      const color = low.clone().lerp(high, u * 0.7 + rnd() * 0.3);
      f.card(c, side.multiplyScalar(reach * 0.46), along.clone().multiplyScalar(reach * 0.54), out, color);
      // A second one hanging under it, or from the side a bough is only a line.
      if (i % 2 === 0 || u < 0.5) {
        const hang = new THREE.Vector3(0, -0.4, 0).addScaledVector(along, 0.1);
        f.card(c.clone().addScaledVector(hang, 0.6), hang.multiplyScalar(reach * 0.62), along.clone().multiplyScalar(reach * 0.52), out, color, 0.72);
      }
    }
  }
  return [f.build(), wood(w)];
}

function crown(f: Foliage, rnd: () => number, balls: Array<[number, number, number, number]>, n: number, card: number, colors: number[], middle: THREE.Vector3) {
  const tone = colors.map((c) => new THREE.Color(c));
  for (const [x, y, z, r] of balls) for (let i = 0; i < n * r * r; i++) {
    const out = new THREE.Vector3(rnd() - 0.5, rnd() * 0.95 - 0.36, rnd() - 0.5).normalize();
    const c = out.clone().multiplyScalar(r * (0.72 + rnd() * 0.36)).add(new THREE.Vector3(x, y, z));
    const face = out.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.1)).normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(face);
    if (right.lengthSq() < 0.01) right.set(1, 0, 0);
    right.normalize();
    const up = face.clone().cross(right);
    const size = card * (0.75 + rnd() * 0.5);
    const lit = c.clone().sub(middle).normalize().lerp(out, 0.5).normalize();
    const color = tone[Math.floor(rnd() * tone.length)];
    // Low and inside is dark, high and outside is bright: most of what makes a crown look deep.
    const deep = THREE.MathUtils.clamp(0.66 + lit.y * 0.34 + (c.distanceTo(middle) - r) * 0.06, 0.42, 1.12);
    f.card(c, right.multiplyScalar(size), up.multiplyScalar(size), lit, color, deep);
  }
}

function broad(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const rnd = seeded(12);
  const w = new Masonry(12);
  branch(w, [[0, -0.5, 0], [0.12, 1.5, 0.05], [0.02, 3.2, 0.1]], 0.52, 0.32, 0x5c4635, 7);
  for (const [x, y, z] of [[2.3, 5.4, 0.6], [-2, 5.6, 1], [0.4, 6.8, -1.6], [-0.7, 5, -2.2], [0.9, 5.6, 2.4]] as Array<[number, number, number]>) {
    branch(w, [[0.02, 3, 0.1], [x * 0.45, 3 + (y - 3) * 0.55, z * 0.45], [x, y, z]], 0.24, 0.06, 0x5c4635);
  }
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26;
    branch(w, [[Math.cos(a) * 0.3, 0.5, Math.sin(a) * 0.3], [Math.cos(a) * 0.95, -0.2, Math.sin(a) * 0.95]], 0.17, 0.05, 0x5c4635, 4);
  }
  const f = new Foliage();
  crown(f, rnd, [[0, 7, 0, 2.5], [2.3, 5.8, 0.7, 1.8], [-2.3, 6, 0.8, 1.9], [0.3, 6, -2.2, 1.8], [0.6, 5.7, 2.3, 1.7], [-0.6, 8.5, -0.3, 1.5]], 13, 0.66, [0xf0ac2a, 0xfcc443, 0xe59722, 0xf4b836], new THREE.Vector3(0, 6.2, 0));
  return [f.build(), wood(w)];
}

function birch(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const rnd = seeded(21);
  const w = new Masonry(21);
  branch(w, [[0, -0.4, 0], [0.12, 2.4, 0], [-0.05, 5, 0.1], [0.1, 9.4, 0]], 0.19, 0.04, 0xd8d2c8, 7);
  for (let i = 0; i < 15; i++) {
    const [y, a] = [0.4 + rnd() * 6, rnd() * 6.28];
    const r = 0.17 * (1 - y / 13);
    w.add(new THREE.BoxGeometry(0.14, 0.05 + rnd() * 0.05, 0.03), 0x3a3238, at(Math.sin(a) * r + 0.05, y, Math.cos(a) * r, a));
  }
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const y = 3.4 + i * 0.6;
    branch(w, [[0.03, y, 0.05], [Math.cos(a) * 1.3, y + 0.9, Math.sin(a) * 1.3]], 0.06, 0.02, 0xb9b0a8, 4);
  }
  const f = new Foliage();
  crown(f, rnd, [[0, 8.6, 0, 1.4], [0.8, 7.2, 0.4, 1.4], [-0.9, 6.9, -0.3, 1.4], [0.2, 6, -0.9, 1.3], [-0.2, 5.4, 1, 1.25], [0.9, 5, -0.4, 1]], 12, 0.5, [0xf6bb30, 0xffce4c, 0xe8a428, 0xd9b83e], new THREE.Vector3(0, 6.6, 0));
  return [f.build(), wood(w)];
}

function dead(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const rnd = seeded(33);
  const w = new Masonry(33);
  branch(w, [[0, -0.5, 0], [0.25, 1.8, 0.1], [0.05, 3.6, -0.15], [0.4, 5.6, 0]], 0.34, 0.07, 0x575058, 6);
  const f = new Foliage();
  for (let i = 0; i < 8; i++) {
    const a = i * 2.1 + rnd();
    const y = 2 + i * 0.42;
    const long = 2.1 - i * 0.12;
    const tip: [number, number, number] = [Math.cos(a) * long, y + 0.9 + rnd() * 0.5, Math.sin(a) * long];
    const bend: [number, number, number] = [Math.cos(a + 0.3) * long * 0.5, y + 0.25, Math.sin(a + 0.3) * long * 0.5];
    branch(w, [[0.12, y - 0.1, 0], bend, tip], 0.12, 0.02, 0x575058, 4);
    // Beards of moss.
    for (const p of [bend, tip]) {
      const c = new THREE.Vector3(p[0], p[1] - 0.55, p[2]);
      f.card(c, new THREE.Vector3(Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34), new THREE.Vector3(0, 0.6, 0), new THREE.Vector3(Math.cos(a), 0.4, Math.sin(a)).normalize(), new THREE.Color(0x7c8a62), 0.9);
    }
  }
  return [f.build(), wood(w)];
}
