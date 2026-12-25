import * as THREE from 'three';
import { ARENA_RADIUS as R } from '../../shared/config';
import { seeded } from '../../solo/isles';
import { Cascades, airy } from '../atmosphere';
import { type Level, type Outdoors, rich } from '../stage';
import { Stuff, dress } from '../surface';
import { SKY, air, shine, skyUniforms } from '../vale/air';
import { rippling } from '../vale/ground';
import { Heavens } from '../vale/heavens';
import { type Fall, SEA, streetsOf } from './build';

/** Early afternoon, for as long as anybody's fighting. */
const HOUR = 13.7;
/** Out over the water, so that it glitters, and low enough for the arches to lie across the floor. */
const SUN = new THREE.Vector3(0.6, 0.74, 0.46).normalize();
const MIDDLE = new THREE.Vector3();
const WATER = 960;
const FINISH = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const NOISE = /* glsl */ `
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;

/** Everything you can see of the old town. */
export class TownView {
  readonly root = new THREE.Group();
  private readonly fog = new THREE.Fog(0xb08aa6, 60, 600);
  /** Nothing moves out there and neither does the sun, so only the shadows on the floor are ever drawn again. */
  private readonly sun = new Cascades(this.root, [
    { half: R + 4, size: 2048, every: 1, deep: 180, layers: [] },
    { half: 78, size: 2048, every: 90, deep: 460, layers: [] },
    { half: 300, size: 2048, every: 240, deep: 1500, layers: [] },
  ]);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x808080, 1);
  private readonly heavens = new Heavens(false);
  private readonly ripples = rippling();
  private readonly pond: THREE.Mesh;
  private readonly boats: THREE.Object3D[] = [];
  private readonly time = { value: 0 };

  constructor(level: Level, slowly = false) {
    const { near, bowl, blocks, land, boats, falls } = streetsOf();
    const stone = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), { moss: 0.12 });
    for (const g of [near, ...bowl, ...blocks]) {
      const m = new THREE.Mesh(g, stone);
      m.castShadow = m.receiveShadow = true;
      this.root.add(m);
    }
    const earth = new THREE.Mesh(land, dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), { all: Stuff.dirt, moss: 0, size: 3 }));
    earth.receiveShadow = true;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 0.2, 96).rotateX(-Math.PI / 2), dress(new THREE.MeshStandardMaterial({ map: paving(), roughness: 0.8 }), { all: Stuff.stone, moss: 0, much: 0.75 }));
    floor.receiveShadow = true;
    // What the water stands on, close in.
    const bed = new THREE.Mesh(new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2), dress(new THREE.MeshStandardMaterial({ color: 0x8f8a70, roughness: 1 }), { all: Stuff.gravel, moss: 0, size: 2 }));
    bed.position.y = SEA - 3.2;
    this.root.add(earth, floor, bed, this.heavens.root, this.hemi);
    for (const b of boats) {
      const m = new THREE.Mesh(b.g, stone);
      m.position.set(b.x, SEA, b.z);
      m.rotation.order = 'YXZ';
      m.rotation.y = b.turn;
      m.castShadow = m.receiveShadow = true;
      this.boats.push(m);
      this.root.add(m);
    }
    for (const f of falls) this.root.add(...this.pour(f));
    this.pond = this.water();
    this.root.add(this.pond, this.gulls());
    this.quality(level, slowly);
  }

  get outdoors(): Outdoors { return { fog: this.fog, sun: this.sun, water: WATER, level: SEA, ripples: this.ripples }; }

  quality(level: Level, slowly = false) {
    this.heavens.quality(level, slowly);
    this.sun.use(rich(level) ? 3 : 1, level !== 'low');
    // With only one lot of shadows, some of them had better reach the walls.
    this.sun.reach(0, rich(level) ? R + 4 : 34);
    // The rich picture draws water through the lens.
    this.pond.visible = !rich(level);
  }

  update(t: number, camera: THREE.Camera) {
    this.time.value = air.time.value = t % 3600;
    air.eye.value.copy(camera.position);
    air.listen.value = air.gloom.value = 0;
    const power = shine(HOUR, 0, { hemi: this.hemi, fog: this.fog });
    air.sun.value.copy(SUN);
    airy.sun.copy(SUN);
    // Nobody wants a cloud over them in the middle of a fight.
    airy.cloud = 0;
    this.sun.update(MIDDLE, SUN, air.glow.value, power);
    this.heavens.update(camera.position);
    this.boats.forEach((b, i) => {
      b.position.y = SEA + Math.sin(t * 0.9 + i * 2) * 0.09;
      b.rotation.z = Math.sin(t * 0.7 + i) * 0.035;
      b.rotation.x = Math.sin(t * 0.55 + i * 1.7) * 0.02;
    });
  }

  /** A sheet of water coming down, and what it does to the water underneath. */
  private pour({ x, y, z, turn, wide }: Fall) {
    const drop = y - SEA;
    // As far out as it gets while it's falling.
    const out = 0.42 * Math.sqrt(drop) + 0.35;
    const sheet = new THREE.PlaneGeometry(wide, 1, 10, 28);
    const p = sheet.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const down = 0.5 - p.getY(i);
      p.setXYZ(i, p.getX(i) * (1 + down * 0.3), -drop * down, out * Math.sqrt(down) + Math.cos((p.getX(i) / wide) * Math.PI) * 0.16);
    }
    sheet.computeVertexNormals();
    const uniforms = { ...skyUniforms(), time: this.time, drop: { value: drop } };
    const veil = new THREE.Mesh(sheet, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms, forceSinglePass: true,
      vertexShader: 'varying vec2 at; void main(){ at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 at; uniform float time, drop; uniform vec3 glow, mid; ${NOISE}
        void main(){
          float down = 1.0 - at.y;
          // It goes faster the farther it has fallen, so what was a streak becomes a long one.
          float fall = sqrt(down) * drop * 0.55 - time * 3.4;
          float a = noise(vec2(at.x * 13.0, fall * 0.9)), b = noise(vec2(at.x * 34.0 + 9.0, fall * 1.7)), c = noise(vec2(at.x * 5.0, fall * 0.5 + 4.0));
          float edge = smoothstep(0.0, 0.16 + down * 0.12, at.x + (a - 0.5) * 0.1) * smoothstep(0.0, 0.16 + down * 0.12, 1.0 - at.x + (b - 0.5) * 0.1);
          float body = a * 0.45 + b * 0.35 + c * 0.35;
          float alpha = edge * (0.34 + smoothstep(0.32, 0.8, body) * 0.62) * mix(1.0, 0.8, down);
          vec3 col = mix(mid * 0.62 + vec3(0.02, 0.06, 0.06), mid * 0.5 + glow * 0.85, smoothstep(0.35, 0.82, body));
          gl_FragColor = vec4(col, alpha);
          ${FINISH}
        }`,
    }));
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms,
      vertexShader: 'varying vec2 at; void main(){ at = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 at; uniform float time; uniform vec3 glow, mid; ${NOISE}
        void main(){
          float r = length(at), a = atan(at.y, at.x);
          float n = noise(vec2(a * 5.0, r * 7.0 - time * 1.5)) * 0.5 + noise(at * 9.0 + vec2(0.0, time * 0.7)) * 0.5;
          float foam = smoothstep(1.0, 0.1, r + (n - 0.5) * 0.9);
          gl_FragColor = vec4(mid * 0.45 + glow * 0.75, foam * foam * (0.35 + n * 0.75));
          ${FINISH}
        }`,
    }));
    const spray = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms,
      // Always face on, but never leaning.
      vertexShader: `varying vec2 at; void main(){ at = uv * 2.0 - 1.0; vec4 o = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 up = mat3(viewMatrix) * vec3(0.0, 1.0, 0.0); o.xyz += vec3(1.0, 0.0, 0.0) * position.x * length(modelMatrix[0].xyz) + up * position.y * length(modelMatrix[1].xyz); gl_Position = projectionMatrix * o; }`,
      fragmentShader: `varying vec2 at; uniform float time; uniform vec3 glow, mid; ${NOISE}
        void main(){
          float n = noise(at * 2.6 + vec2(0.0, -time * 0.8)) * 0.6 + noise(at * 6.0 + vec2(time * 0.3, -time * 1.3)) * 0.4;
          float a = smoothstep(1.0, 0.0, length(at * vec2(1.0, 1.0 + max(-at.y, 0.0))) + (n - 0.5) * 0.7);
          gl_FragColor = vec4(mid * 0.5 + glow * 0.6, a * 0.4);
          ${FINISH}
        }`,
    }));
    veil.position.set(x, y, z);
    veil.rotation.y = turn;
    const [bx, bz] = [x + Math.sin(turn) * (out + 0.1), z + Math.cos(turn) * (out + 0.1)];
    pool.position.set(bx, SEA + 0.05, bz);
    pool.scale.set(wide * 3.4, 1, wide * 3.4);
    spray.position.set(bx, SEA + wide * 0.8, bz);
    spray.scale.set(wide * 3, wide * 2.2, 1);
    pool.renderOrder = 2;
    veil.renderOrder = 3;
    spray.renderOrder = 4;
    return [veil, pool, spray];
  }

  /** The sea, plainly drawn. */
  private water() {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(WATER * 2, WATER * 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { ...skyUniforms(), grain: { value: this.ripples }, fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 2 } }, fog: true,
      vertexShader: 'varying vec3 w; void main(){ w = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }',
      fragmentShader: `varying vec3 w; ${SKY} uniform sampler2D grain; uniform vec3 fogColor; uniform float fogNear, fogFar;
        void main(){
          vec3 to = cameraPosition - w;
          float away = length(to);
          vec3 v = to / away;
          vec2 p = w.xz, flow = vec2(-0.35, 0.8) * time;
          vec3 a = texture2D(grain, p * 0.05 + flow * 0.021).rgb, b = texture2D(grain, p * 0.13 - flow.yx * 0.03).rgb, c = texture2D(grain, p * 0.41 + flow * 0.09).rgb;
          vec2 tilt = (a.gb + b.gb * 0.8 + c.gb * 0.5 - 1.15) * mix(0.17, 0.035, smoothstep(10.0, 160.0, away));
          vec3 n = normalize(vec3(tilt.x, 1.0, tilt.y));
          float face = pow(1.0 - max(dot(n, v), 0.0), 4.0) * 0.9 + 0.05;
          vec3 r = reflect(-v, n);
          r.y = abs(r.y);
          vec3 col = mix(vec3(0.03, 0.12, 0.13) * (mid + 0.35), skyAt(r), face);
          col += glow * pow(max(dot(r, sun), 0.0), 220.0) * 2.2;
          gl_FragColor = vec4(mix(col, fogColor, smoothstep(fogNear, fogFar, away)), 1.0);
          ${FINISH}
        }`,
    }));
    mesh.position.y = SEA;
    return mesh;
  }

  /** Gulls, going round and round over the harbour. */
  private gulls() {
    const wing = (s: number) => [0, 0, -0.16, s * 0.62, 0, -0.06, 0, 0, 0.2, 0, 0, 0.2, s * 0.62, 0, -0.06, s * 0.6, 0, 0.12, s * 0.62, 0, -0.06, s * 1.35, 0, 0.16, s * 0.6, 0, 0.12];
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([...wing(1), ...wing(-1), 0, 0, -0.42, 0.07, 0, -0.1, -0.07, 0, -0.1, 0.07, 0, -0.1, 0.05, 0, 0.42, -0.07, 0, -0.1], 3));
    const mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { ...skyUniforms(), time: this.time },
      vertexShader: `uniform float time; varying float up;
        void main(){
          vec4 r = instanceMatrix[3];
          float a = time * r.w + r.x * 7.0, k = abs(position.x);
          // They flap for a while, and then they don't.
          float beat = sin(time * 9.0 + r.x) * smoothstep(-0.2, 0.5, sin(time * 0.6 + r.x * 3.0));
          vec3 p = position;
          p.y += k * 0.16 + beat * k * k * 0.42;
          p.xy = mat2(0.9, -0.44, 0.44, 0.9) * p.xy;
          up = p.y - position.x * 0.44;
          float c = cos(a), s = sin(a);
          p = vec3(p.x * c - p.z * s, p.y, -p.x * s - p.z * c);
          vec3 at = vec3(c * r.y + sin(r.x) * 16.0, r.z + sin(a * 2.0 + r.x) * 1.5, -s * r.y + cos(r.x) * 16.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(at + p, 1.0);
        }`,
      fragmentShader: `uniform vec3 glow, mid; void main(){ gl_FragColor = vec4(gl_FrontFacing ? glow * 0.9 + 0.1 : mid * 0.75, 1.0); ${FINISH} }`,
    }), 11);
    const rnd = seeded(77);
    for (let i = 0; i < 11; i++) {
      const m = new THREE.Matrix4();
      // Not really a place: which one it is, how wide it goes, how high, and how fast.
      m.elements.splice(12, 4, i * 1.7, 14 + rnd() * 26, 7 + rnd() * 16, 0.16 + rnd() * 0.12);
      mesh.setMatrixAt(i, m);
    }
    mesh.frustumCulled = false;
    return mesh;
  }
}

/** Slabs of pale stone in rings, and in the middle a star cut out of marble in four colours. */
function paving() {
  const size = 2048;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const edge = R + 0.2;
  g.translate(size / 2, size / 2);
  g.scale(size / 2 / edge, size / 2 / edge);
  const rnd = seeded(41);
  g.fillStyle = '#7d6a50';
  g.fillRect(-edge, -edge, edge * 2, edge * 2);
  const [pale, gold, red, green, dark] = ['#c9b797', '#b08f5c', '#7d4a3c', '#58665a', '#554b42'];
  const fill = (hex: string, vary = 0.16) => {
    g.fillStyle = `#${new THREE.Color(hex).multiplyScalar(1 - vary / 2 + rnd() * vary).getHexString()}`;
    g.fill();
  };
  const wedge = (r0: number, r1: number, a0: number, a1: number) => {
    g.beginPath();
    g.arc(0, 0, r1, a0, a1);
    g.arc(0, 0, r0, a1, a0, true);
    g.closePath();
  };
  const ring = (r0: number, r1: number, n: number, color: (i: number) => string, gap = 0.035, turn = 0, vary = 0.16) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + turn) / n) * Math.PI * 2;
      wedge(r0 + gap / 2, r1 - gap / 2, a + gap / 2 / r1, a + (Math.PI * 2) / n - gap / 2 / r1);
      fill(color(i), vary);
    }
  };
  const slabs = ['#bba884', '#c4b290', '#b09c7a', '#c0ac89', '#a89473'];
  const slab = () => slabs[Math.floor(rnd() * slabs.length)];
  for (const [i, r] of [6.6, 7.95, 9.3, 11.35, 12.7].entries()) ring(r, r + 1.35, Math.round((r * Math.PI * 2) / 2.2), slab, 0.045, (i % 2) / 2, 0.14);
  // One band to know the middle by, and one to know the edge by.
  ring(10.65, 11.35, 72, (i) => (i % 2 ? red : pale));
  ring(14.05, 14.4, 120, () => dark);
  ring(14.4, edge, 60, (i) => (i % 5 ? '#c6b593' : red));

  ring(6.05, 6.6, 96, () => dark, 0.03);
  ring(5.35, 6.05, 48, (i) => (i % 2 ? gold : green));
  ring(0, 5.35, 16, () => pale, 0.02, 0.5);
  const at = (r: number, a: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];
  const step = Math.PI / 8;
  for (const long of [false, true]) for (let i = 0; i < 16; i++) {
    if (long !== (i % 2 === 0)) continue;
    const a = i * step;
    const far = i % 4 === 0 ? 5.2 : long ? 4.4 : 3.1;
    // Every ray is two pieces, one a little darker, so that it looks like a blade.
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(...at(long ? 1.75 : 2, a + side * step));
      g.lineTo(...at(far, a));
      g.closePath();
      fill(long ? (side < 0 ? red : '#93604e') : side < 0 ? green : '#717f70', 0.1);
    }
  }
  ring(1.02, 1.32, 24, (i) => (i % 2 ? gold : dark), 0.03);
  ring(0, 1.02, 8, (i) => (i % 2 ? pale : gold), 0.025);

  // Where people walk, and where the rain stands.
  for (let i = 0; i < 150; i++) {
    const [x, y] = at(Math.sqrt(rnd()) * R, rnd() * 7);
    const r = 0.5 + rnd() * 2.4;
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    const tone = rnd() < 0.55 ? '70,52,34' : '240,226,196';
    s.addColorStop(0, `rgba(${tone},${0.06 + rnd() * 0.14})`);
    s.addColorStop(1, `rgba(${tone},0)`);
    g.fillStyle = s;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
