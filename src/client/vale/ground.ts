import * as THREE from 'three';
import { seeded } from '../../solo/isles';
import { CELL, CELLS, COVER, HALF, type Vale } from '../../vale/land';
import { FAR_SHADE, MID_SHADE, airy } from '../atmosphere';
import { fill } from '../masonry';
import { once } from '../shelf';
import { SKINS, Stuff, dress, skinUniforms } from '../surface';
import { SKY, air, skyUniforms } from './air';

/** Cells along the side of one square of ground, and how far off each coarser version takes over. */
const SPAN = 24;
const SQUARES = CELLS / SPAN;
const WIDE = SPAN * CELL;
const STEPS = [{ step: 1, to: 105 }, { step: 2, to: 230 }, { step: 4, to: Infinity }];
/** The squares of grass that travel with the camera: thick close by, thin farther off. */
const NEAR = 38;
const LAWN = 104;
/** As many tufts of it as the best picture has. */
export const MOST_BLADES = 56000;

/** For a vertex shader that wants to stand something on the ground. */
export const GLSL = /* glsl */ `
  uniform highp sampler2D heights;
  uniform sampler2D cover;
  float dot_(ivec2 p) { return texelFetch(heights, clamp(p, ivec2(0), ivec2(${CELLS})), 0).r; }
  float heightAt(vec2 xz) {
    vec2 g = clamp((xz + ${HALF.toFixed(1)}) / ${CELL.toFixed(2)}, 0.0, ${(CELLS - 0.001).toFixed(3)});
    ivec2 i = ivec2(floor(g));
    vec2 f = fract(g);
    float b = dot_(i + ivec2(1, 0)), c = dot_(i + ivec2(0, 1));
    if (f.x + f.y < 1.0) { float a = dot_(i); return a + (b - a) * f.x + (c - a) * f.y; }
    float d = dot_(i + ivec2(1, 1));
    return d + (c - d) * (1.0 - f.x) + (b - d) * (1.0 - f.y);
  }
  vec2 mapped(vec2 xz) { return (xz + ${HALF.toFixed(1)}) / ${(HALF * 2).toFixed(1)}; }`;

/** Everything about the ground that's only numbers, and takes a while to work out. */
export const groundShapes = (land: Vale) => once('ground', () => ({
  slopes: slopes(land.heights), grain: once('grain', grain), squares: STEPS.map(({ step }) => square(step)), beyond: beyond(), caster: caster(land.heights), seats: seats(MOST_BLADES),
  spans: spans(land.heights),
}));

/** The land you see: ground, water and grass. All of it reads the same map of heights the rules walk on. */
export class Ground {
  readonly root = new THREE.Group();
  private readonly tiles: THREE.InstancedMesh[] = [];
  private readonly squares: Array<{ x: number; z: number; low: number; high: number }>;
  private readonly lawn: THREE.Mesh;
  private readonly pond: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly frustum = new THREE.Frustum();
  private readonly sphere = new THREE.Sphere();
  private readonly m = new THREE.Matrix4();

  constructor(land: Vale) {
    const shapes = groundShapes(land);
    const heights = new THREE.DataTexture(land.heights, CELLS + 1, CELLS + 1, THREE.RedFormat, THREE.FloatType);
    heights.needsUpdate = true;
    const cover = new THREE.DataTexture(land.cover, COVER, COVER);
    cover.magFilter = THREE.LinearFilter;
    cover.minFilter = THREE.LinearMipmapLinearFilter;
    cover.generateMipmaps = true;
    cover.anisotropy = 4;
    cover.needsUpdate = true;
    const lie = new THREE.DataTexture(shapes.slopes, CELLS + 1, CELLS + 1);
    lie.magFilter = lie.minFilter = THREE.LinearFilter;
    lie.needsUpdate = true;
    this.uniforms = { heights: { value: heights }, cover: { value: cover }, slopes: { value: lie }, grain: { value: grainy(shapes.grain) } };
    this.squares = shapes.spans;
    const material = this.earth();
    for (const g of shapes.squares) {
      const mesh = new THREE.InstancedMesh(g, material, SQUARES * SQUARES);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      this.tiles.push(mesh);
      this.root.add(mesh);
    }
    this.pond = this.water();
    const far = new THREE.Mesh(shapes.beyond, dress(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { all: Stuff.rock, moss: 0, size: 22 }));
    far.frustumCulled = false;
    // Hills throw shadows too, but not these hills: a rough copy, a little lower, that nobody sees.
    const shade = new THREE.Mesh(shapes.caster, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    shade.castShadow = true;
    shade.layers.set(FAR_SHADE);
    shade.layers.enable(MID_SHADE);
    this.root.add(this.pond, far, shade);
    this.lawn = this.grass(shapes.seats);
    this.root.add(this.lawn);
  }

  /** The maps everything that stands on the ground reads. */
  get maps() { return this.uniforms; }
  /** What water is rippled with. */
  get ripples() { return this.uniforms.grain.value as THREE.Texture; }

  /** The rich picture draws water through the lens, where it can see what's under it. */
  quality(rich: boolean) { this.pond.visible = !rich; }

  /** How much of the grass to draw, 0 to 1. */
  thin(share: number) {
    const g = this.lawn.geometry as THREE.InstancedBufferGeometry;
    g.instanceCount = Math.round(g.getAttribute('seat').count * share);
  }

  update(camera: THREE.Camera) {
    // It has been moved since it was last drawn.
    camera.updateMatrixWorld();
    const eye = camera.position;
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const counts = STEPS.map(() => 0);
    for (const s of this.squares) {
      this.sphere.center.set(s.x, (s.low + s.high) / 2, s.z);
      this.sphere.radius = Math.hypot(WIDE * 0.72, (s.high - s.low) / 2 + 3);
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      const away = Math.max(0, Math.hypot(s.x - eye.x, s.z - eye.z) - WIDE * 0.7);
      const k = STEPS.findIndex((l) => away < l.to);
      this.tiles[k].setMatrixAt(counts[k]++, this.m.makeTranslation(s.x, 0, s.z));
    }
    this.tiles.forEach((t, k) => fill(t, counts[k]));
  }

  private earth() {
    // Both sides, so that a skirt can be seen through a join from wherever you look.
    const material = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms, { wet: air.wet, listen: air.listen }, skinUniforms);
      s.vertexShader = `${GLSL}\nvarying vec3 spot;\n${s.vertexShader}`
        .replace('#include <begin_vertex>', `vec3 transformed = position;
          vec2 xz = (instanceMatrix * vec4(position, 1.0)).xz;
          transformed.y = heightAt(xz) + position.y;
          spot = vec3(xz.x, transformed.y, xz.y);`);
      if (airy.rich) s.fragmentShader = richly(s.fragmentShader);
      else s.fragmentShader = `uniform sampler2D cover, slopes, grain; uniform float wet; varying vec3 spot;\n${s.fragmentShader}`
        .replace('#include <normal_fragment_begin>', `
          vec2 at = (spot.xz + ${HALF.toFixed(1)}) / ${(HALF * 2).toFixed(1)};
          vec4 lie = texture2D(slopes, (at * ${CELLS.toFixed(1)} + 0.5) / ${(CELLS + 1).toFixed(1)});
          vec3 up = normalize(lie.xyz * 2.0 - 1.0039);
          vec3 rough1 = texture2D(grain, spot.xz * 0.11).rgb;
          vec3 rough2 = texture2D(grain, spot.xz * 0.013).rgb;
          vec3 normal = normalize((viewMatrix * vec4(normalize(up + vec3(rough1.g - 0.5, 0.0, rough1.b - 0.5) * 0.45), 0.0)).xyz);
          vec3 nonPerturbedNormal = normal;`)
        .replace('#include <color_fragment>', `
          vec2 here = (spot.xz + ${HALF.toFixed(1)}) / ${(HALF * 2).toFixed(1)};
          vec4 c = texture2D(cover, here);
          vec4 lay = texture2D(slopes, (here * ${CELLS.toFixed(1)} + 0.5) / ${(CELLS + 1).toFixed(1)});
          float flatness = lay.y * 2.0 - 1.0;
          float fine = texture2D(grain, spot.xz * 0.19).r;
          float broad = texture2D(grain, spot.xz * 0.0085).r;
          float mottle = texture2D(grain, spot.xz * 0.045).r;
          vec3 grass = mix(vec3(0.145, 0.145, 0.040), vec3(0.32, 0.265, 0.070), broad * 0.75 + mottle * 0.4);
          grass = mix(grass, vec3(0.44, 0.30, 0.095), smoothstep(0.5, 0.76, broad) * 0.62);
          grass *= 0.78 + fine * 0.44;
          vec3 wood = mix(vec3(0.20, 0.085, 0.024), vec3(0.42, 0.205, 0.045), mottle) * (0.6 + fine * 0.8);
          vec3 path = mix(vec3(0.24, 0.17, 0.11), vec3(0.36, 0.27, 0.18), fine) * (0.85 + mottle * 0.3);
          vec3 mud = mix(vec3(0.10, 0.085, 0.055), vec3(0.17, 0.145, 0.09), fine);
          vec3 corn = mix(vec3(0.42, 0.28, 0.09), vec3(0.62, 0.44, 0.16), fine) * (0.86 + 0.14 * sin((spot.x * 0.32 + spot.z * 0.95) * 4.2));
          float ledge = texture2D(grain, vec2(spot.x + spot.z, spot.y * 3.4) * 0.012).r;
          vec3 stone = mix(vec3(0.085, 0.075, 0.115), vec3(0.27, 0.235, 0.27), clamp(mottle * 0.35 + fine * 0.3 + (ledge - 0.3) * 0.9, 0.0, 1.0));
          vec3 earth = mix(grass, wood, smoothstep(0.06, 0.6, c.g + (fine - 0.5) * 0.3));
          earth = mix(earth, corn, c.b);
          earth = mix(earth, mud, smoothstep(0.45, 0.95, c.a + (mottle - 0.5) * 0.3) * 0.85);
          earth = mix(earth, path, smoothstep(0.2, 0.75, c.r + (fine - 0.5) * 0.35));
          float cliff = smoothstep(0.86, 0.72, flatness + (mottle - 0.5) * 0.12);
          earth = mix(earth, stone, cliff);
          earth = mix(earth, vec3(0.62, 0.65, 0.74), smoothstep(96.0, 118.0, spot.y + mottle * 34.0) * smoothstep(0.36, 0.66, flatness));
          earth *= 1.0 - smoothstep(0.5, 0.95, lay.a) * 0.45;
          earth *= 1.0 - wet * 0.34;
          diffuseColor.rgb = earth;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness - wet * 0.38 * (1.0 - smoothstep(0.86, 0.72, flatness));');
    };
    material.customProgramCacheKey = () => `earth ${airy.rich}`;
    return material;
  }

  private water() {
    const g = new THREE.PlaneGeometry(HALF * 2, HALF * 2, 1, 1).rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { ...skyUniforms(), ...this.uniforms, fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 2 }, eye: air.eye },
      fog: true,
      vertexShader: 'varying vec3 w; void main(){ w = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }',
      fragmentShader: `varying vec3 w; ${SKY} ${GLSL}
        uniform sampler2D grain; uniform vec3 fogColor; uniform float fogNear, fogFar;
        void main(){
          vec2 p = w.xz;
          float depth = -heightAt(p);
          if (depth < -0.02) discard;
          vec3 to = cameraPosition - w;
          float away = length(to);
          vec3 v = to / away;
          vec2 flow = vec2(-0.35, 0.8) * time;
          vec3 a = texture2D(grain, p * 0.05 + flow * 0.021).rgb, b = texture2D(grain, p * 0.13 - flow.yx * 0.03).rgb, c = texture2D(grain, p * 0.41 + flow * 0.09).rgb;
          vec2 tilt = (a.gb + b.gb * 0.8 + c.gb * 0.5 - 1.15) * mix(0.17, 0.035, smoothstep(10.0, 160.0, away)) * (1.0 + wet);
          vec3 n = normalize(vec3(tilt.x, 1.0, tilt.y));
          float face = pow(1.0 - max(dot(n, v), 0.0), 4.0) * 0.9 + 0.05;
          vec3 r = reflect(-v, n);
          r.y = abs(r.y);
          vec3 sky = skyAt(r);
          float day = 1.0 - night * 0.82;
          vec3 deep = mix(vec3(0.10, 0.17, 0.15), vec3(0.018, 0.065, 0.085), smoothstep(0.1, 1.7, depth)) * day * (mid + 0.35);
          vec3 col = mix(deep, sky, face);
          col += glow * pow(max(dot(r, sun), 0.0), 220.0) * 2.2 * (1.0 - wet);
          float edge = smoothstep(0.34, 0.0, depth + (b.r - 0.5) * 0.3);
          col = mix(col, (mid * 0.6 + glow * 0.3) * day, edge * 0.4);
          float drop = wet * smoothstep(0.86, 0.97, texture2D(grain, p * 0.7 + fract(time * vec2(3.7, 5.3)) ).r) * smoothstep(40.0, 8.0, away);
          col += drop * 0.25;
          float mist = smoothstep(fogNear, fogFar, away);
          gl_FragColor = vec4(mix(col, fogColor, mist), smoothstep(0.0, 0.5, depth) * 0.55 + face * 0.4 + edge * 0.1 + 0.18);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    mesh.renderOrder = 1;
    return mesh;
  }

  /** Grass that's always around you. Every tuft has its own place in the world; they just get reused as you go. */
  private grass({ blade, seat, close }: ReturnType<typeof seats>) {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(blade.index);
    for (const name of ['position', 'normal'] as const) g.setAttribute(name, blade.attributes[name]);
    g.setAttribute('close', new THREE.InstancedBufferAttribute(close, 1));
    g.setAttribute('seat', new THREE.InstancedBufferAttribute(seat, 4));
    g.instanceCount = close.length;

    const material = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms, { time: air.time, wind: air.wind, eye: air.eye, feet: air.feet, wet: air.wet });
      s.vertexShader = `${GLSL}
        attribute vec4 seat; attribute float close; uniform float time, wind; uniform vec3 eye, feet; uniform sampler2D slopes, grain; varying vec3 tone;\n${s.vertexShader}`
        .replace('#include <begin_vertex>', `
          float side = mix(${LAWN.toFixed(1)}, ${NEAR.toFixed(1)}, close);
          vec2 at = mod(seat.xy - eye.xz + side * 0.5, side) - side * 0.5 + eye.xz;
          vec2 uvs = mapped(at);
          vec4 c = textureLod(cover, uvs, 0.0);
          float broad = textureLod(grain, at * 0.0085, 0.0).r;
          float mottle = textureLod(grain, at * 0.045, 0.0).r;
          float ground = heightAt(at);
          float level = textureLod(slopes, uvs, 0.0).y * 2.0 - 1.0;
          float corn = step(0.5, c.b);
          float room = 1.0 - smoothstep(0.12, 0.5, c.r);
          float grows = room * smoothstep(0.75, 0.88, level) * smoothstep(-0.12, 0.12, ground) * step(ground, 70.0);
          // Thin under trees, reedy by the water, patchy everywhere else.
          grows *= mix(1.0, step(0.72, seat.z), smoothstep(0.4, 0.9, c.g)) * max(corn, step(seat.z * 0.7, 0.25 + mottle));
          float reeds = smoothstep(0.55, 0.85, c.a) * (1.0 - corn);
          float tall = mix(mix(0.3, 0.66, mottle) * (0.65 + seat.z * 0.6), 1.12 + seat.z * 0.2, corn);
          tall = mix(tall, 0.6 + seat.z * 1.1, reeds);
          float dist = distance(at, eye.xz);
          float cs = cos(seat.w), sn = sin(seat.w);
          // Far off, fewer and fatter blades look the same as many thin ones, and don't shimmer.
          float fat = 1.0 + smoothstep(8.0, 46.0, dist) * 1.7;
          vec3 transformed = vec3(position.x * cs - position.z * sn, position.y, position.x * sn + position.z * cs) * vec3(fat, 1.0, fat);
          // Here and there a spike of lupin, in the colours the Beacon burned.
          float drifts = textureLod(grain, at * 0.021 + 0.37, 0.0).r;
          float lupin = step(0.95 - smoothstep(0.58, 0.88, drifts) * 0.2, fract(seat.z * 17.31)) * smoothstep(0.42, 0.6, drifts) * (1.0 - corn) * (1.0 - reeds) * (1.0 - smoothstep(0.2, 0.5, c.g));
          tall *= 1.0 + lupin * 0.35;
          float bend = position.y * position.y;
          float gust = textureLod(grain, at * 0.012 - time * vec2(0.035, 0.012) * wind, 0.0).r;
          vec2 blow = vec2(0.75, 0.3) * (gust - 0.32) * 1.5 * wind + vec2(sin(time * 2.7 + at.x), cos(time * 2.2 + at.y * 1.3)) * 0.07 * wind;
          vec2 off = at - feet.xz;
          float press = smoothstep(1.3, 0.1, length(off)) * step(abs(ground - feet.y), 1.2);
          blow += normalize(off + 0.001) * press * 1.5;
          transformed.xz += blow * bend;
          transformed.y *= 1.0 - press * 0.45;
          float size = grows * tall * smoothstep(side * 0.5, side * 0.36, dist);
          transformed = transformed * size + vec3(at.x, ground - 0.03, at.y);
          vec3 green = mix(vec3(0.165, 0.185, 0.045), vec3(0.40, 0.345, 0.085), broad * 0.75 + mottle * 0.4);
          green = mix(green, vec3(0.60, 0.415, 0.13), smoothstep(0.48, 0.76, broad) * 0.72);
          green = mix(green, vec3(0.40, 0.31, 0.12), reeds);
          green = mix(green, vec3(0.74, 0.53, 0.2), corn);
          tone = green * mix(0.42, 1.35 + (gust - 0.5) * 0.5, position.y) * (0.85 + seat.z * 0.3);
          float hue = fract(textureLod(grain, at * 0.006 + 0.61, 0.0).g * 3.7);
          vec3 petal = hue < 0.42 ? vec3(0.28, 0.16, 0.55) : hue < 0.66 ? vec3(0.5, 0.1, 0.36) : hue < 0.84 ? vec3(0.12, 0.42, 0.46) : vec3(0.75, 0.16, 0.06);
          tone = mix(tone, petal * (0.75 + seat.z * 0.5), lupin * smoothstep(0.4, 0.62, position.y));
        `);
      s.fragmentShader = `varying vec3 tone; uniform float wet;\n${s.fragmentShader}`.replace('#include <color_fragment>', 'diffuseColor.rgb = tone * (1.0 - wet * 0.3);')
        // Lit from above on both sides, the way a field is.
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nonPerturbedNormal = normal;');
    };
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** The ground as it is close up: turf, leaf litter, dirt, mud, stones, rock and snow, each pushing up through the next. */
const richly = (shader: string) => `uniform sampler2D cover, slopes, grain; uniform float wet; varying vec3 spot;\n${SKINS}\n${shader}`
  .replace('#include <color_fragment>', `
    vec2 here = (spot.xz + ${HALF.toFixed(1)}) / ${(HALF * 2).toFixed(1)};
    vec4 c = texture2D(cover, here);
    vec4 lie = texture2D(slopes, (here * ${CELLS.toFixed(1)} + 0.5) / ${(CELLS + 1).toFixed(1)});
    vec3 up = normalize(lie.xyz * 2.0 - 1.0039);
    float flatness = up.y;
    float fine = texture2D(grain, spot.xz * 0.19).r, broad = texture2D(grain, spot.xz * 0.0085).r, mottle = texture2D(grain, spot.xz * 0.045).r, patchy = texture2D(grain, spot.xz * 0.021 + 0.4).g;
    float cliff = smoothstep(0.83, 0.69, flatness + (mottle - 0.5) * 0.16);
    float snowy = smoothstep(94.0, 116.0, spot.y + mottle * 34.0) * smoothstep(0.36, 0.7, flatness + (fine - 0.5) * 0.2);
    // Whatever is laid on last covers what was there before.
    float left = 1.0, w[7];
    #define LAY(i, much) { float m_ = clamp(much, 0.0, 1.0); w[i] = left * m_; left *= 1.0 - m_; }
    LAY(6, snowy)
    LAY(5, cliff)
    LAY(4, smoothstep(0.16, -0.12, spot.y + (fine - 0.5) * 0.35))
    LAY(3, max(smoothstep(0.2, 0.72, c.r + (fine - 0.5) * 0.4), smoothstep(0.9, 0.8, flatness + (patchy - 0.5) * 0.16) * 0.7))
    LAY(2, smoothstep(0.45, 0.95, c.a + (mottle - 0.5) * 0.3) * 0.9)
    LAY(1, max(smoothstep(0.05, 0.58, c.g + (mottle - 0.5) * 0.34), 0.0))
    w[0] = left;
    const int KIND[7] = int[7](9, 12, 13, 10, 11, 1, 14);
    vec3 paint[7] = vec3[7](
      mix(mix(vec3(0.108, 0.112, 0.030), vec3(0.235, 0.198, 0.052), broad * 0.7 + mottle * 0.4), vec3(0.345, 0.232, 0.076), smoothstep(0.48, 0.76, broad) * 0.68),
      mix(vec3(0.20, 0.080, 0.020), vec3(0.40, 0.185, 0.036), mottle * 0.7 + patchy * 0.4),
      mix(vec3(0.062, 0.048, 0.031), vec3(0.115, 0.092, 0.06), fine),
      mix(vec3(0.165, 0.118, 0.078), vec3(0.27, 0.20, 0.135), mottle),
      mix(vec3(0.15, 0.138, 0.125), vec3(0.25, 0.228, 0.20), mottle),
      mix(vec3(0.10, 0.094, 0.098), vec3(0.205, 0.188, 0.176), patchy * 0.6 + broad * 0.4),
      vec3(0.70, 0.73, 0.80));
    paint[0] = mix(paint[0], mix(vec3(0.30, 0.20, 0.07), vec3(0.44, 0.31, 0.12), fine), c.b);
    vec2 dx = dFdx(spot.xz), dy = dFdy(spot.xz);
    vec3 sum = vec3(0.0), lean = vec3(0.0);
    float all = 0.0, roughSum = 0.0, high = 0.0;
    for (int i = 0; i < 7; i++) {
      if (w[i] < 0.012) continue;
      int k = KIND[i];
      vec4 a; vec3 l;
      if (i == 5) {
        // Cliffs: what you'd see from across the vale, and what you'd see with your nose to them.
        vec3 l2, l3;
        vec4 big = wrapped(spot * vec3(1.0, 1.35, 1.0) / 11.0, up, k, l), mid_ = wrapped(spot / 2.7, up, k, l2), small = wrapped(spot, up, k, l3);
        a = big * 0.5 + mid_ * 0.32 + small * 0.18;
        a.b = clamp((a.b - 0.36) * 1.9 + 0.36, 0.0, 1.0);
        l = l * 1.5 + l2 * 0.95 + l3 * 0.55;
      } else {
        float s = SPAN[k];
        a = textureGrad(skins, vec3(spot.xz / s, float(k)), dx / s, dy / s);
        // The same again, larger and turned, so that nobody sees where it repeats.
        mat2 turn = mat2(0.8, 0.6, -0.6, 0.8) / (s * 4.7);
        vec4 b = textureGrad(skins, vec3(turn * spot.xz, float(k)), turn * dx, turn * dy);
        vec2 q = (a.xy * 2.0 - 1.0) + (b.xy * 2.0 - 1.0) * 0.45;
        l = vec3(q.x, 0.0, q.y);
        a.b = a.b * 0.68 + b.b * 0.32;
      }
      float m = w[i] * pow(0.25 + a.a, 3.0);
      vec4 feel = FEEL[k];
      sum += paint[i] * (0.3 + a.b * 1.4) * (0.62 + 0.38 * smoothstep(0.12, 0.6, a.a)) * m;
      lean += l * feel.x * m;
      roughSum += (feel.z + (0.5 - a.b) * feel.w) * m;
      high += a.a * m;
      all += m;
    }
    all = max(all, 1e-4);
    vec3 earth = sum / all;
    lean /= all; high /= all;
    float roughly = roughSum / all;
    earth *= 1.0 - smoothstep(0.5, 0.95, lie.a) * 0.4;
    // Water stands in the low places when it rains, and the edge of the mere never dries.
    float shore = smoothstep(0.42, 0.04, spot.y);
    float soaked = max(wet, shore);
    float pool = max(wet, 0.0) * smoothstep(0.93, 0.985, flatness) * smoothstep(0.5, 0.36, high * 0.5 + patchy * 0.55) * (1.0 - w[0] * 0.7);
    earth *= 1.0 - soaked * 0.42;
    earth = mix(earth, earth * 0.55, pool);
    diffuseColor.rgb = earth;`)
  .replace('#include <normal_fragment_begin>', `
    vec3 normal = normalize(mat3(viewMatrix) * normalize(up + lean * mix(0.95, 0.06, pool)));
    vec3 nonPerturbedNormal = normal;`)
  .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(clamp(roughly * (1.0 - soaked * 0.45 * (1.0 - w[0] * 0.5) * (1.0 - w[5] * 0.8)), 0.2, 1.0), 0.06, pool);');

/** More mountains behind the mountains, too far off to be anything but a shape and a colour. */
function beyond() {
  const rnd = seeded(77);
  const waves = Array.from({ length: 9 }, (_, i) => ({ f: [3, 5, 8, 13, 21, 34, 47, 71, 97][i], a: 1 / (1 + i * 0.9), p: rnd() * 6.28 }));
  const pos: number[] = [];
  const color: number[] = [];
  const [rock, snow, c] = [new THREE.Color(0x4a4460), new THREE.Color(0xb9c2d8), new THREE.Color()];
  const N = 220;
  for (const [near, far, base, up] of [[585, 700, 40, 95], [690, 860, 70, 150]]) {
    const height = (i: number) => {
      const a = (i / N) * Math.PI * 2;
      const v = waves.reduce((s, w) => s + w.a * (1 - Math.abs(Math.sin(a * w.f * 0.5 + w.p + near))), 0) / 2.9;
      return base + up * v ** 1.7;
    };
    const at = (i: number, k: number) => {
      const a = (i / N) * Math.PI * 2;
      const r = near + ((far - near) * k) / 3 + (k === 1 || k === 2 ? Math.sin(i * 2.7 + k) * 13 : 0);
      return [Math.cos(a) * r, k === 0 ? -20 : height(i + (k < 3 ? Math.sin(i * 1.7 + k * 2) * 0.35 : 0)) * [0, 0.42, 0.76, 1][k], Math.sin(a) * r];
    };
    for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) for (const [di, dk] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) {
      const p = at((i + di) % N, k + dk);
      pos.push(...p);
      c.copy(rock).lerp(snow, Math.max(0, Math.min(1, (p[1] - 95 - Math.sin(i * 3.1) * 14) / 40)));
      color.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}

/** One square of ground, flat until the shader lifts it, with a skirt to hide the joins between coarse and fine. */
function square(step: number) {
  const n = SPAN / step;
  const pos: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push((i / n - 0.5) * WIDE, 0, (j / n - 0.5) * WIDE);
  const at = (i: number, j: number) => j * (n + 1) + i;
  // The same diagonal the rules use.
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) index.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
  const drop = 3 + 5 * step;
  const edge = (a: number, b: number) => {
    const k = pos.length / 3;
    for (const v of [a, b]) pos.push(pos[v * 3], -drop, pos[v * 3 + 2]);
    index.push(a, b, k, b, k + 1, k);
  };
  for (let i = 0; i < n; i++) {
    edge(at(i + 1, 0), at(i, 0));
    edge(at(i, n), at(i + 1, n));
    edge(at(0, i), at(0, i + 1));
    edge(at(n, i + 1), at(n, i));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(index);
  return g;
}

/** Three kinds of noise in one picture that repeats without a seam. */
function grain() {
  const n = 256;
  const data = new Uint8Array(n * n * 4);
  const layer = (seed: number, sizes: Array<[number, number]>) => {
    const out = new Float32Array(n * n);
    let all = 0;
    for (const [cells, amp] of sizes) {
      const rnd = seeded(seed + cells);
      const grid = Array.from({ length: cells * cells }, () => rnd());
      all += amp;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const [u, v] = [(i / n) * cells, (j / n) * cells];
        const [a, b] = [Math.floor(u), Math.floor(v)];
        const [s, t] = [u - a, v - b].map((f) => f * f * (3 - 2 * f));
        const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)];
        out[j * n + i] += amp * (at(a, b) * (1 - s) * (1 - t) + at(a + 1, b) * s * (1 - t) + at(a, b + 1) * (1 - s) * t + at(a + 1, b + 1) * s * t);
      }
    }
    return out.map((v) => v / all);
  };
  const mix: Array<[number, number]> = [[8, 1], [16, 0.7], [32, 0.5], [64, 0.35], [128, 0.25]];
  const [r, g, b] = [layer(1, mix), layer(400, mix), layer(800, mix)];
  const spread = (v: number) => Math.max(0, Math.min(255, ((v - 0.5) * 1.9 + 0.5) * 255));
  for (let i = 0; i < n * n; i++) data.set([spread(r[i]), spread(g[i]), spread(b[i]), 255], i * 4);
  return data;
}

/** The same, for water anywhere else. */
export const rippling = () => grainy(once('grain', grain));
function grainy(data: Uint8Array) {
  const t = new THREE.DataTexture(data, 256, 256);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Which way the ground faces, as a picture, so that far-off hills are shaded as finely as near ones. */
function slopes(heights: Float32Array) {
  const n = CELLS + 1;
  const data = new Uint8Array(n * n * 4);
  const at = (i: number, j: number) => heights[Math.max(0, Math.min(CELLS, j)) * n + Math.max(0, Math.min(CELLS, i))];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const dx = (at(i - 1, j) - at(i + 1, j)) / (2 * CELL);
    const dz = (at(i, j - 1) - at(i, j + 1)) / (2 * CELL);
    const l = Math.hypot(dx, 1, dz);
    // The fourth number is how much the ground dips here: hollows are darker.
    const dip = (at(i - 3, j) + at(i + 3, j) + at(i, j - 3) + at(i, j + 3)) / 4 - at(i, j);
    data.set([(dx / l) * 127 + 128, (1 / l) * 127 + 128, (dz / l) * 127 + 128, 128 + Math.max(-1, Math.min(1, dip / 5)) * 127], (j * n + i) * 4);
  }
  return data;
}

/** A rough copy of the hills, a little lower. */
function caster(heights: Float32Array) {
  const step = 2;
  const n = CELLS / step;
  const pos: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    let low = Infinity;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) low = Math.min(low, heights[Math.max(0, Math.min(CELLS, j * step + b)) * (CELLS + 1) + Math.max(0, Math.min(CELLS, i * step + a))]);
    // The mountains all round would put the whole vale in the shade by five o'clock.
    pos.push(i * step * CELL - HALF, Math.min(low - 0.5, 46), j * step * CELL - HALF);
  }
  const at = (i: number, j: number) => j * (n + 1) + i;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) index.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setIndex(index);
}

/** Every square of ground, with how low and how high it goes. */
function spans(heights: Float32Array) {
  const all: Array<{ x: number; z: number; low: number; high: number }> = [];
  for (let j = 0; j < SQUARES; j++) for (let i = 0; i < SQUARES; i++) {
    let low = Infinity;
    let high = -Infinity;
    for (let b = 0; b <= SPAN; b += 3) for (let a = 0; a <= SPAN; a += 3) {
      const h = heights[(j * SPAN + b) * (CELLS + 1) + i * SPAN + a];
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
    all.push({ x: (i + 0.5) * WIDE - HALF, z: (j + 0.5) * WIDE - HALF, low, high });
  }
  return all;
}

/** One tuft, and where each of them stands. */
function seats(count: number) {
  const pos: number[] = [];
  const rnd = seeded(31);
  const BLADES = 6;
  const index: number[] = [];
  for (let k = 0; k < BLADES; k++) {
    const a = (k / BLADES) * Math.PI * 2 + rnd();
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const out = 0.05 + rnd() * 0.2;
    const h = 0.55 + rnd() * 0.5;
    const [x, z] = [c * out, s * out];
    const [px, pz] = [-s * 0.024, c * 0.024];
    const lean = 0.14 + rnd() * 0.26;
    const root = [[x - px, 0, z - pz], [x + px, 0, z + pz]];
    const half = [[x - px * 0.8 + c * lean * 0.35, h * 0.55, z - pz * 0.8 + s * lean * 0.35], [x + px * 0.8 + c * lean * 0.35, h * 0.55, z + pz * 0.8 + s * lean * 0.35]];
    const tip = [x + c * lean, h, z + s * lean];
    const n = pos.length / 3;
    for (const v of [...root, ...half, tip]) pos.push(...v);
    index.push(n, n + 1, n + 3, n, n + 3, n + 2, n + 2, n + 3, n + 4);
  }
  const blade = new THREE.BufferGeometry().setIndex(index);
  blade.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const seat = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) seat.set([rnd() * LAWN, rnd() * LAWN, rnd(), rnd() * 6.283], i * 4);
  // Every other one belongs to the thick part.
  for (let i = 0; i < count; i += 2) seat.set([rnd() * NEAR, rnd() * NEAR], i * 4);
  return { blade, seat, close: new Float32Array(count).map((_, i) => 1 - (i % 2)) };
}
