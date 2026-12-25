import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { AIRY, airy } from '../atmosphere';
import { type Level, rich } from '../stage';

const PASS = 'varying vec2 at; void main(){ at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** How many goes it takes to draw the whole sky once. */
const STRIPES = 24;

/**
 * Clouds with an inside. The sky is a dome seen from below, drawn into a round picture a stripe at a time by walking
 * through the cloud and seeing how much sun gets that far. They move slowly enough that nobody can tell it's never all
 * from the same moment.
 */
export class Clouds {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly pictures: THREE.WebGLRenderTarget[] = [];
  private noise?: THREE.WebGL3DRenderTarget;
  private readonly quad = new FullScreenQuad();
  private readonly walk: THREE.ShaderMaterial;
  private readonly swirl = swirls();
  private stripe = 0;
  private whole = 0;
  private size = 0;

  /** `cover` is how much of a dry sky they take up. */
  constructor(cover = 0.44) {
    this.walk = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: { airy: { value: airy }, noise: { value: null }, now: { value: 0 }, steps: { value: 40 }, cover: { value: cover } }, vertexShader: PASS,
      fragmentShader: `varying vec2 at; uniform highp sampler3D noise; uniform float now, steps, cover; ${AIRY}
        const float LOW = 900.0, HIGH = 2300.0, ROUND = 42000.0;
        float shell(vec3 d, float h) { float b = d.y * ROUND; return -b + sqrt(b * b + 2.0 * ROUND * h + h * h); }
        float remap(float v, float a, float b) { return clamp((v - a) / (b - a), 0.0, 1.0); }
        /** How thick the cloud is there. */
        float thick(vec3 p, float up, float cover, bool rough) {
          vec3 q = p + vec3(now * 9.0, 0.0, now * 4.0);
          float where = texture(noise, vec3(q.xz * 0.000042, 0.37)).g * 0.62 + texture(noise, vec3(q.xz * 0.000115 + 0.3, 0.71)).g * 0.38;
          float here = smoothstep(0.62 - cover * 0.42, 0.86 - cover * 0.34, where);
          if (here <= 0.0) return 0.0;
          // Flat underneath, heaped on top, and only the thick ones get tall.
          float shape = smoothstep(0.0, 0.09, up) * smoothstep(0.32 + here * 0.68, 0.12 + here * 0.22, up);
          vec4 n = texture(noise, q * 0.00037);
          float body = remap(n.r * 0.62 + n.g * 0.38, 1.0 - here * shape * 0.94, 1.0);
          if (rough || body <= 0.0) return body;
          vec4 f = texture(noise, q * 0.0019 + n.b * 0.06);
          return remap(body, (f.g * 0.6 + f.a * 0.4) * mix(0.42, 0.24, up), 1.0);
        }
        void main() {
          vec2 p = at * 2.0 - 1.0;
          float r = dot(p, p);
          if (r > 1.0) { gl_FragColor = vec4(0.0); return; }
          vec3 d = normalize(vec3(2.0 * p.x, 1.0 - r, 2.0 * p.y));
          float near = shell(d, LOW), far = min(shell(d, HIGH), near + 9000.0);
          float much_ = mix(cover, 1.5, airy.wet);
          float step_ = (far - near) / steps;
          float t = near + step_ * pebble(gl_FragCoord.xy + 0.5);
          float through = 1.0, sunny = 0.0, open = 0.0, away = 0.0;
          float toSun = dot(d, airy.sun);
          // Brightest at the edge nearest the sun, but never dark from the other side.
          float phase = mix(0.62 / pow(1.0 + 0.42 - 1.3 * toSun, 1.5), 0.5, 0.55) ;
          for (int i = 0; i < 64; i++) {
            if (float(i) >= steps || through < 0.02) break;
            vec3 q = d * t;
            float up = (length(q + vec3(0.0, ROUND, 0.0)) - ROUND - LOW) / (HIGH - LOW);
            float much = thick(q, up, much_, false);
            if (much > 0.003) {
              float shade = 0.0, l = 70.0;
              for (int k = 0; k < 5; k++) {
                vec3 s = q + airy.sun * l;
                shade += thick(s, (length(s + vec3(0.0, ROUND, 0.0)) - ROUND - LOW) / (HIGH - LOW), much_, k > 1) * l * 0.62;
                l *= 1.75;
              }
              float lost = 1.0 - exp(-much * step_ * 0.011);
              float light = max(exp(-shade * 0.0105), exp(-shade * 0.0026) * 0.32) * (1.0 - exp(-much * 9.0) * 0.55);
              sunny += through * lost * light * phase;
              open += through * lost * (0.34 + 0.66 * clamp(up * 1.4, 0.0, 1.0));
              away += through * lost * t;
              through *= 1.0 - lost;
            }
            t += step_;
          }
          float all = 1.0 - through;
          // The far ones fade into the air in front of them.
          float seen = all * exp(-away / max(all, 0.001) * mix(0.000052, 0.00003, airy.wet)) * smoothstep(0.0, 0.05, d.y);
          float k = all > 0.001 ? seen / all : 0.0;
          gl_FragColor = vec4(sunny * k, open * k, 0.0, seen);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(760, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.51), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthTest: false, depthWrite: false,
      // Not marked transparent, or it would be drawn after the land.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { airy: { value: airy }, was: { value: null }, is: { value: null }, turn: { value: 0 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 d; uniform sampler2D was, is; uniform float turn; ${AIRY}
        void main() {
          vec3 n = normalize(d);
          vec2 at = n.xz / (1.0 + max(n.y, 0.0)) * 0.5 + 0.5;
          vec4 c = mix(texture2D(was, at), texture2D(is, at), turn);
          float day = 1.0 - airy.night;
          vec3 sun = mix(airy.glow, vec3(dot(airy.glow, vec3(0.3, 0.6, 0.1))), 0.12) * mix(0.2, 2.1, day) * (1.0 - airy.wet * 0.72);
          vec3 sky = mix(airy.mid, airy.top, 0.3) * mix(0.8, 0.5, airy.wet) + airy.low * 0.12;
          gl_FragColor = vec4(sun * c.r + sky * c.g, c.a);
        }`,
    }));
    this.mesh.renderOrder = -6;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // Nobody sees them before these can be drawn.
    this.mesh.userData.passes = [this.walk, this.swirl];
    this.mesh.onBeforeRender = (renderer) => this.draw(renderer as THREE.WebGLRenderer);
  }

  quality(level: Level, slowly = false) {
    this.mesh.visible = rich(level);
    const size = !rich(level) ? 0 : slowly ? 384 : level === 'ultra' ? 1536 : 1024;
    this.walk.uniforms.steps.value = level === 'ultra' && !slowly ? 56 : 36;
    if (!size || size === this.size) return;
    this.size = size;
    for (const p of this.pictures.splice(0)) p.dispose();
    for (let i = 0; i < 3; i++) this.pictures.push(new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.stripe = this.whole = 0;
  }

  private busy = false;
  private frame = -1;
  /** The next stripe. The first time, all of it. */
  private draw(renderer: THREE.WebGLRenderer) {
    if (this.busy || !this.pictures.length || this.frame === renderer.info.render.frame) return;
    this.frame = renderer.info.render.frame;
    this.busy = true;
    const before = renderer.getRenderTarget();
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    this.noise ??= swirl(renderer, this.swirl);
    const { uniforms } = this.walk;
    uniforms.noise.value = this.noise.texture;
    this.quad.material = this.walk;
    const stripes = (picture: THREE.WebGLRenderTarget, from: number, to: number) => {
      const [a, b] = [Math.floor((from / STRIPES) * this.size), Math.floor((to / STRIPES) * this.size)];
      picture.scissorTest = true;
      picture.scissor.set(0, a, this.size, b - a);
      renderer.setRenderTarget(picture);
      this.quad.render(renderer);
    };
    if (!this.whole) {
      uniforms.now.value = airy.time;
      stripes(this.pictures[0], 0, STRIPES);
      stripes(this.pictures[1], 0, STRIPES);
      this.whole = 1;
    }
    if (!this.stripe) uniforms.now.value = airy.time;
    stripes(this.pictures[2], this.stripe, this.stripe + 1);
    const { uniforms: shown } = this.mesh.material;
    if (++this.stripe === STRIPES) {
      this.stripe = 0;
      this.pictures.push(this.pictures.shift()!);
    }
    shown.was.value = this.pictures[0].texture;
    shown.is.value = this.pictures[1].texture;
    shown.turn.value = this.stripe / STRIPES;
    this.mesh.material.uniformsNeedUpdate = true;
    renderer.setRenderTarget(before);
    renderer.shadowMap.autoUpdate = auto;
    this.busy = false;
  }
}

/** Curls and lumps that repeat in every direction: r is billows, g is lumps, b and a are finer still. */
function swirl(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial) {
  const N = 64;
  const target = new THREE.WebGL3DRenderTarget(N, N, N, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  target.texture.wrapR = THREE.RepeatWrapping;
  const quad = new FullScreenQuad(material);
  for (let i = 0; i < N; i++) {
    material.uniforms.slice.value = (i + 0.5) / N;
    renderer.setRenderTarget(target, i);
    quad.render(renderer);
  }
  material.dispose();
  quad.dispose();
  return target;
}
function swirls() {
  return new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { slice: { value: 0 } }, vertexShader: PASS,
    fragmentShader: `varying vec2 at; uniform float slice;
      vec3 h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
      float lumps(vec3 p, float n) {
        p *= n; vec3 i = floor(p), f = fract(p); float d = 9.0;
        for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec3 g = vec3(x, y, z), o = g + h3(mod(i + g, n) + n) - f; d = min(d, dot(o, o));
        }
        return 1.0 - sqrt(d);
      }
      float curl(vec3 p, float n) {
        p *= n; vec3 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float v = 0.0;
        for (int z = 0; z <= 1; z++) for (int y = 0; y <= 1; y++) for (int x = 0; x <= 1; x++) {
          vec3 g = vec3(x, y, z), w = mix(1.0 - u, u, g);
          v += dot(h3(mod(i + g, n) + n * 7.0) * 2.0 - 1.0, f - g) * w.x * w.y * w.z;
        }
        return v;
      }
      void main() {
        vec3 p = vec3(at, slice);
        float c = 0.0, a = 0.5;
        float n = 4.0;
        for (int i = 0; i < 4; i++) { c += curl(p, n) * a; a *= 0.55; n *= 2.0; }
        float l = lumps(p, 4.0) * 0.62 + lumps(p, 8.0) * 0.26 + lumps(p, 16.0) * 0.12;
        float fine = lumps(p, 8.0) * 0.6 + lumps(p, 16.0) * 0.4;
        float puff = clamp(c * 1.1 + 0.55, 0.0, 1.0);
        gl_FragColor = vec4(clamp((puff - (1.0 - l) * 0.5) / 0.62, 0.0, 1.0), clamp(l * 1.15, 0.0, 1.0), clamp(c + 0.5, 0.0, 1.0), clamp(fine * 1.1, 0.0, 1.0));
      }`,
  });
}
