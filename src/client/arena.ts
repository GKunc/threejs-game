import * as THREE from 'three';
import { ARENA_RADIUS as R, PILLARS, PILLAR_COUNT, PLINTHS } from '../shared/config';
import { seeded } from '../solo/isles';
import { Cascades, airy } from './atmosphere';
import { fuse } from './masonry';
import { Stuff, dress } from './surface';

const STONE = 0x8d8aa3;
const DARK_STONE = 0x4f4e6b;
const HEARTH = R * 0.46;

export function buildArena(outside: THREE.Scene) {
  // Somewhere else entirely, none of this is there: not even its light.
  const scene = new THREE.Group();
  outside.add(scene);
  const stone = dress(new THREE.MeshStandardMaterial({ color: STONE, roughness: 0.95, flatShading: true }), { all: Stuff.stone, moss: 0.2 });
  const dark = dress(new THREE.MeshStandardMaterial({ color: DARK_STONE, roughness: 1, flatShading: true }), { all: Stuff.rock, moss: 0.2 });

  const floor = new THREE.Mesh(new THREE.CircleGeometry(R, 80), floorMaterial());
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // A moulded rim, then ragged rock tapering away underneath.
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(R, R + 0.35, 0.9, 80, 1, true), stone);
  rim.position.y = -0.45;
  const under = new THREE.Mesh(rockGeometry(), dark);
  under.position.y = -0.9;
  scene.add(rim, under);

  const abbey = new THREE.Group();
  scene.add(abbey);
  addColonnade(abbey, stone, dark);
  for (const p of PLINTHS) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r + 0.12, p.top, 8), stone);
    base.position.set(p.x, p.top / 2, p.z);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(p.r + 0.08, p.r + 0.08, 0.14, 8), dark);
    lip.position.set(p.x, p.top - 0.07, p.z);
    base.castShadow = base.receiveShadow = lip.receiveShadow = true;
    abbey.add(base, lip);
  }
  fuse(abbey);

  const sky = addSky(scene);
  const clouds = addClouds(scene);
  const distant = addDistantAbbeys(scene);

  const fog = new THREE.Fog(0xb08aa6, 60, 330);
  outside.fog = fog;
  scene.add(new THREE.HemisphereLight(0x8095f0, 0xb87468, 1.25));
  const sun = new Cascades(scene, [{ half: R + 3, size: 2048, every: 1, deep: 160, layers: [] }, { half: 96, size: 2048, every: 4, deep: 420, layers: [] }]);
  // What's left of the heat in the middle of the floor.
  const well = new THREE.PointLight(0xff9a52, 9, 10, 1.6);
  well.position.y = 0.7;
  scene.add(well);

  let wide = false;
  /** Out on the isles the shadows, the sky and the sea of cloud travel with you, and the horizon is farther off. */
  const roam = (on: boolean) => {
    wide = on;
    sun.reach(0, on ? 26 : R + 3);
    fog.near = on ? 70 : 60;
    fog.far = on ? 420 : 330;
    distant.scale.setScalar(on ? 2.5 : 1);
  };
  roam(false);

  const show = (on: boolean) => {
    scene.visible = on;
    if (on) outside.fog = fog;
  };

  const update = (t: number, eye: THREE.Vector3, focus: THREE.Vector3) => {
    clouds.material.uniforms.time.value = t;
    clouds.sea.position.set(eye.x, clouds.sea.position.y, eye.z);
    sky.position.set(eye.x, 0, eye.z);
    sun.update(wide ? focus : MIDDLE, SUN, WARM, 2.2);
    Object.assign(airy, { haze: 1.15 / fog.far, fall: 0.006, mist: 0, night: 0, wet: 0, time: t, cloud: 0 });
    airy.sun.copy(SUN);
    airy.glow.copy(WARM);
    airy.low.copy(LOW);
    airy.mid.copy(MID);
    airy.top.copy(TOP);
    airy.soil.copy(CLOUD);
  };
  const quality = (shadows: boolean, rich: boolean) => sun.use(rich ? 2 : 1, shadows);
  quality(true, false);
  return { sun, update, roam, show, quality };
}
const SUN = new THREE.Vector3(-26, 17, -20).normalize();
const MIDDLE = new THREE.Vector3();
const WARM = new THREE.Color(0xffb48a);
/** The same three colours the sky is painted with below. */
const ink = (r: number, g: number, b: number) => new THREE.Color(r ** 2.2, g ** 2.2, b ** 2.2);
const [LOW, MID, TOP, CLOUD] = [ink(0.98, 0.66, 0.5), ink(0.55, 0.45, 0.68), ink(0.075, 0.115, 0.3), ink(0.52, 0.42, 0.56)];

/** Paints the flagstones, and the sun of pale stone and bronze that the Beacon stood on. One canvas is the colour, the other is what glows. */
function floorMaterial() {
  const size = 2048;
  const make = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    g.translate(size / 2, size / 2);
    g.scale(size / 2 / R, size / 2 / R);
    return { c, g };
  };
  const color = make();
  const glow = make();
  const rnd = seeded(41);

  color.g.fillStyle = '#56546f';
  color.g.fillRect(-R, -R, R * 2, R * 2);
  glow.g.fillStyle = '#000';
  glow.g.fillRect(-R, -R, R * 2, R * 2);

  const wedge = (g: CanvasRenderingContext2D, r0: number, r1: number, a0: number, a1: number) => {
    g.beginPath();
    g.arc(0, 0, r1, a0, a1);
    g.arc(0, 0, r0, a1, a0, true);
    g.closePath();
  };

  // Flagstones laid in rings.
  for (let r = HEARTH + 0.35, ring = 0; r < R; r += 1.3, ring++) {
    const n = Math.round((r * Math.PI * 2) / 2.1);
    for (let i = 0; i < n; i++) {
      const a = ((i + (ring % 2) / 2) / n) * Math.PI * 2;
      const gap = 0.05 / r;
      wedge(color.g, r + 0.05, Math.min(R, r + 1.25), a + gap, a + (Math.PI * 2) / n - gap);
      const l = 58 + rnd() * 11;
      color.g.fillStyle = `hsl(${238 + rnd() * 22} ${9 + rnd() * 6}% ${l}%)`;
      color.g.fill();
    }
  }

  /** A piece of stone or bronze let into the floor. */
  const inlay = (hex: string, path: (g: CanvasRenderingContext2D) => void) => {
    path(color.g);
    color.g.fillStyle = `#${new THREE.Color(hex).multiplyScalar(0.86 + rnd() * 0.26).getHexString()}`;
    color.g.fill();
  };
  const at = (r: number, t: number): [number, number] => [Math.cos(t) * r, Math.sin(t) * r];
  const [basalt, pale, bronze, clay] = ['#44425a', '#c3b7a6', '#a87a45', '#7d4538'];

  const rays = 16;
  const step = (Math.PI * 2) / rays;
  for (let i = 0; i < rays; i++) {
    const a = i * step;
    for (let j = 0; j < 2; j++) inlay(j ? clay : pale, (g) => wedge(g, HEARTH * 0.92, HEARTH + 0.22, a + (j * step) / 2 + 0.008, a + ((j + 1) * step) / 2 - 0.008));
    inlay(basalt, (g) => wedge(g, HEARTH * 0.27, HEARTH * 0.9, a + 0.012, a + step - 0.012));
    // Rays, long and short, each with a ridge down the middle.
    const far = HEARTH * (i % 2 ? 0.66 : 0.87);
    for (const side of [-1, 1]) {
      inlay(i % 2 ? (side < 0 ? '#8e6538' : bronze) : side < 0 ? '#a79c8e' : pale, (g) => {
        g.beginPath();
        g.moveTo(...at(HEARTH * 0.27, a));
        g.lineTo(...at(HEARTH * 0.3, a + side * step * 0.42));
        g.lineTo(...at(far, a));
        g.closePath();
      });
    }
  }
  inlay(bronze, (g) => wedge(g, HEARTH * 0.215, HEARTH * 0.26, 0, Math.PI * 2));

  // Soot, thickest where the fire was and blown to one side.
  const soot = color.g.createRadialGradient(0.5, 0.3, 0, 0, 0, HEARTH * 1.05);
  soot.addColorStop(0, 'rgba(14,12,18,0.92)');
  soot.addColorStop(0.24, 'rgba(18,15,22,0.72)');
  soot.addColorStop(1, 'rgba(24,20,30,0)');
  color.g.fillStyle = soot;
  color.g.fillRect(-R, -R, R * 2, R * 2);

  // Three hundred years later there's still some heat in the cracks.
  for (const [g, hex] of [[color.g, '#0d0b10'], [glow.g, '#ff6a1c']] as const) {
    const crack = seeded(19);
    g.lineJoin = 'round';
    for (let i = 0; i < 9; i++) {
      let a = (i / 9) * Math.PI * 2 + crack() * 0.4;
      const reach = HEARTH * (0.3 + crack() * 0.3);
      for (let r = 0.1; r < reach; r += 0.34) {
        const next = a + (crack() - 0.5) * 0.4;
        g.beginPath();
        g.moveTo(...at(r, a));
        g.lineTo(...at(r + 0.34, next));
        g.lineWidth = 0.13 * (1 - r / reach) + 0.025;
        g.strokeStyle = g === glow.g ? `#${new THREE.Color(hex).multiplyScalar(1 - r / reach).getHexString()}` : hex;
        g.stroke();
        a = next;
      }
    }
  }

  const texture = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return dress(new THREE.MeshStandardMaterial({
    map: texture(color.c),
    emissiveMap: texture(glow.c),
    emissive: 0xffffff,
    emissiveIntensity: 1.2,
    roughness: 0.72,
  }), { all: Stuff.stone, moss: 0 });
}

function rockGeometry() {
  const rnd = seeded(7);
  const g = new THREE.CylinderGeometry(R + 0.35, 1.5, 22, 26, 7, true);
  const p = g.attributes.position;
  // The seam vertices are duplicated, so jitter by angle and height rather than per vertex.
  const jitter = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    if (y > 10.9) continue;
    const key = `${Math.round(Math.atan2(z, x) * 100 + 700) % 628}:${Math.round(y)}`;
    if (!jitter.has(key)) jitter.set(key, 0.72 + rnd() * 0.42);
    const k = jitter.get(key)!;
    p.setXYZ(i, x * k, y + (k - 0.9) * 3, z * k);
  }
  g.translate(0, -11, 0);
  g.computeVertexNormals();
  return g;
}

function addColonnade(scene: THREE.Group, stone: THREE.Material, dark: THREE.Material) {
  const height = 6.2;
  // Each pillar is a bundle of shafts, the way gothic piers are built.
  const shaft = new THREE.CylinderGeometry(0.27, 0.27, height, 7);
  const core = new THREE.CylinderGeometry(0.46, 0.46, height, 8);
  const block = new THREE.CylinderGeometry(0.8, 0.95, 0.5, 8);
  const cap = new THREE.CylinderGeometry(0.92, 0.62, 0.45, 8);
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    scene.add(o);
    return o;
  };
  PILLARS.forEach((p) => {
    mesh(core, dark, p.x, height / 2, p.z);
    for (let i = 0; i < 4; i++) {
      const a = Math.atan2(p.z, p.x) + (i * Math.PI) / 2 + Math.PI / 4;
      mesh(shaft, stone, p.x + Math.cos(a) * 0.42, height / 2, p.z + Math.sin(a) * 0.42);
    }
    mesh(block, stone, p.x, 0.25, p.z);
    mesh(cap, stone, p.x, height + 0.1, p.z);
  });

  // Pointed arches between neighbours. A few have fallen, leaving stubs.
  for (let i = 0; i < PILLAR_COUNT; i++) {
    const a = PILLARS[i];
    const b = PILLARS[(i + 1) % PILLAR_COUNT];
    const span = Math.hypot(b.x - a.x, b.z - a.z);
    const broken = i === 2 || i === 6 || i === 7;
    const arch = new THREE.Mesh(archGeometry(span, broken ? 0.45 : 1), stone);
    arch.position.set(a.x, height + 0.3, a.z);
    arch.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
    arch.castShadow = true;
    scene.add(arch);
    if (!broken) {
      const finial = mesh(new THREE.ConeGeometry(0.22, 1.5, 6), dark, (a.x + b.x) / 2, height + 0.3 + span * 0.62 + 0.78, (a.z + b.z) / 2);
      finial.receiveShadow = false;
    }
  }
}

/** Half or all of a pointed arch, starting at the origin and spanning along +x. */
function archGeometry(span: number, amount: number) {
  const rise = span * 0.62;
  const curve = (t: number, inset: number): [number, number] => {
    // Left limb for t < 0.5, mirrored for the rest; each limb is a circular arc.
    const left = t <= 0.5;
    const k = left ? t * 2 : (1 - t) * 2;
    const x = (1 - Math.cos(k * 1.15)) / (1 - Math.cos(1.15)) * (span / 2 - inset) + inset;
    const y = (Math.sin(k * 1.15) / Math.sin(1.15)) * (rise - inset * 1.4);
    return [left ? x : span - x, y];
  };
  const limb = (from: number, to: number) => {
    const s = new THREE.Shape();
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const p = curve(from + ((to - from) * i) / n, -0.12);
      if (i === 0) s.moveTo(...p); else s.lineTo(...p);
    }
    for (let i = n; i >= 0; i--) s.lineTo(...curve(from + ((to - from) * i) / n, 0.5));
    s.closePath();
    return s;
  };
  const shapes = amount === 1 ? [limb(0, 0.5), limb(0.5, 1)] : [limb(0, amount * 0.5), limb(1 - amount * 0.32, 1)];
  const g = new THREE.ExtrudeGeometry(shapes, { depth: 0.7, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -0.35);
  return g;
}

/** Shader colours below are written the way a colour picker shows them; `ink` converts them for lighting maths. */
const INK_GLSL = 'vec3 ink(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }';
const FINISH_GLSL = '#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

const SKY_GLSL = /* glsl */ `
  ${INK_GLSL}
  vec3 skyColor(float h) {
    vec3 low = ink(0.98, 0.66, 0.50);
    vec3 mid = ink(0.55, 0.45, 0.68);
    vec3 top = ink(0.075, 0.115, 0.30);
    vec3 c = mix(low, mid, smoothstep(-0.02, 0.20, h));
    return mix(c, top, smoothstep(0.12, 0.62, h));
  }`;

function addSky(scene: THREE.Group) {
  const all = new THREE.Group();
  scene.add(all);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(420, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 d; ${SKY_GLSL}
        void main(){
          vec3 n = normalize(d);
          vec3 c = skyColor(n.y);
          float sun = max(dot(n, normalize(vec3(-26.0, 5.0, -20.0))), 0.0);
          c += vec3(1.0, 0.55, 0.32) * (pow(sun, 7.0) * 0.32 + pow(sun, 90.0) * 0.5);
          gl_FragColor = vec4(c, 1.0);
          ${FINISH_GLSL}
        }`,
    }),
  );
  all.add(sky);

  const rnd = seeded(99);
  const pts: number[] = [];
  while (pts.length < 900 * 3) {
    const y = rnd();
    if (y < 0.22) continue;
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    pts.push(Math.cos(a) * r * 400, y * 400, Math.sin(a) * r * 400);
  }
  const stars = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)),
    new THREE.PointsMaterial({ color: 0xfff2dc, size: 1.7, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }),
  );
  all.add(stars);

  // A ringed planet hanging over the far side.
  const planet = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(46, 40, 28),
    new THREE.ShaderMaterial({
      vertexShader: 'varying vec3 n; varying vec3 p; void main(){ n = normalize(mat3(modelMatrix) * normal); p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 n; varying vec3 p; ${INK_GLSL}
        void main(){
          float light = smoothstep(-0.25, 0.9, dot(normalize(n), normalize(vec3(-0.75, 0.25, 0.35))));
          float band = sin(p.y * 0.34 + sin(p.y * 0.11) * 2.0) * 0.5 + 0.5;
          vec3 c = mix(ink(0.80, 0.52, 0.55), ink(0.96, 0.78, 0.66), band);
          gl_FragColor = vec4(mix(ink(0.24, 0.23, 0.46), c, light), 1.0);
          ${FINISH_GLSL}
        }`,
    }),
  );
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(60, 92, 96, 1),
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 p;
        void main(){
          float r = (length(p) - 60.0) / 32.0;
          float a = (0.45 + 0.4 * sin(r * 34.0) * sin(r * 11.0)) * smoothstep(0.0, 0.06, r) * smoothstep(1.0, 0.9, r);
          gl_FragColor = vec4(0.9, 0.62, 0.45, a * 0.75);
          ${FINISH_GLSL}
        }`,
    }),
  );
  ring.rotation.x = Math.PI / 2 - 0.32;
  planet.add(body, ring);
  planet.rotation.z = 0.35;
  planet.position.set(150, 120, -290);
  all.add(planet);
  return all;
}

function addClouds(scene: THREE.Group) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { time: { value: 0 } },
    vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.0); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: `uniform float time; varying vec3 w; ${SKY_GLSL}
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }
      void main(){
        vec2 p = w.xz * 0.026 + time * vec2(0.012, 0.007);
        float n = fbm(p + fbm(p * 1.7) * 1.3);
        float lit = fbm(p + vec2(-0.28, -0.2) + fbm(p * 1.7) * 1.3);
        vec3 shade = ink(0.26, 0.27, 0.52);
        vec3 bright = ink(0.93, 0.68, 0.64);
        vec3 c = mix(shade, bright, smoothstep(-0.10, 0.16, n - lit) * 0.6 + smoothstep(0.35, 0.8, n) * 0.4);
        float far = smoothstep(70.0, 330.0, length(w.xz - cameraPosition.xz));
        gl_FragColor = vec4(mix(c, skyColor(0.0), far), 1.0);
        ${FINISH_GLSL}
      }`,
  });
  const sea = new THREE.Mesh(new THREE.CircleGeometry(400, 64), material);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -17;
  scene.add(sea);
  return { sea, material };
}

/** Silhouettes of other abbeys poking out of the cloud, for a sense of scale. */
function addDistantAbbeys(scene: THREE.Group) {
  const all = new THREE.Group();
  scene.add(all);
  const rnd = seeded(23);
  const m = new THREE.MeshStandardMaterial({ color: 0x5b5683, roughness: 1, flatShading: true });
  const lit = new THREE.MeshBasicMaterial({ color: 0xffd9a0, fog: false });
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + rnd() * 0.3;
    const d = 95 + rnd() * 120;
    const g = new THREE.Group();
    g.position.set(Math.cos(a) * d, -22, Math.sin(a) * d);
    g.rotation.y = rnd() * 3;
    const crag = new THREE.Mesh(new THREE.ConeGeometry(12 + rnd() * 8, 26 + rnd() * 10, 7), m);
    crag.position.y = 5;
    g.add(crag);
    const towers = 1 + Math.floor(rnd() * 3);
    for (let t = 0; t < towers; t++) {
      const h = 14 + rnd() * 20;
      const w = 1.6 + rnd() * 1.4;
      const x = (t - (towers - 1) / 2) * 5;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(w * 1.6, h, w * 1.6), m);
      tower.position.set(x, 12 + h / 2, 0);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(w * 1.25, h * 0.7, 4), m);
      spire.position.set(x, 12 + h + h * 0.35, 0);
      spire.rotation.y = Math.PI / 4;
      const window_ = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.7), lit);
      window_.position.set(x, 12 + h * 0.8, w * 0.8 + 0.05);
      const back = window_.clone();
      back.position.z *= -1;
      back.rotation.y = Math.PI;
      g.add(tower, spire, window_, back);
    }
    all.add(g);
  }
  fuse(all);
  return all;
}
