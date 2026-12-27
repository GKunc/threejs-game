import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { AIRY, type Cascades, airy } from './atmosphere';

/*
 * What happens between the world and the screen: light that bounces off what you can see, dark corners,
 * sunbeams, water, glow, and the way film turns brightness into colour.
 */

export interface Craft {
  /** How many directions, and how many steps in each, to look for things that block or bounce light. */
  slices: number; steps: number;
  /** Whether light picks up the colour of what it bounces off. */
  bounce: boolean;
  /** Steps along each sunbeam. 0 for none. */
  beams: number;
  /** Steps along each reflection in water. */
  glints: number;
  /** How far the picture is out of focus where nobody is looking. */
  soft: number;
}
export const CRAFT: Record<'high' | 'ultra', Craft> = {
  high: { slices: 1, steps: 4, bounce: false, beams: 10, glints: 14, soft: 0 },
  ultra: { slices: 2, steps: 6, bounce: true, beams: 22, glints: 30, soft: 1 },
};

const HALF = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
const NEAREST = { ...HALF, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } as const;
const FLAT = 'varying vec2 at; void main(){ at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Turning a place on the screen back into a place in the world. */
const PLACE = /* glsl */ `
  uniform vec4 lens;
  /** Where something is, seen from the camera, if it's this far in front of it. */
  vec3 placed(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0 + lens.zw) / lens.xy * z, -z); }
  vec2 seen(vec3 p) { return (p.xy * lens.xy / -p.z - lens.zw) * 0.5 + 0.5; }
  float speck(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

const SUNLIT = /* glsl */ `
  uniform highp sampler2DShadow shade0, shade1, shade2;
  uniform mat4 cast0, cast1, cast2;
  uniform float casts;
  float lookUp(sampler2DShadow map, mat4 to, vec3 p, inout float left) {
    vec3 c = (to * vec4(p, 1.0)).xyz;
    vec2 off = abs(c.xy - 0.5);
    if (left < 0.5 || max(off.x, off.y) > 0.48 || c.z > 1.0) return 0.0;
    left = 0.0;
    return 1.0 - texture(map, vec3(c.xy, c.z - 0.0012));
  }
  /** Whether the sun gets to a place in the air. */
  float sunTo(vec3 p) {
    float left = 1.0;
    float s = lookUp(shade0, cast0, p, left);
    if (casts > 1.5) s += lookUp(shade1, cast1, p, left);
    if (casts > 2.5) s += lookUp(shade2, cast2, p, left);
    return (1.0 - s) * underCloud(p);
  }`;

const full = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({
  vertexShader: FLAT, fragmentShader: `varying vec2 at;\n${fragmentShader}`, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra,
});
const U = <T>(value: T): THREE.IUniform<T> => ({ value });

export class Lens {
  private craft: Craft = CRAFT.high;
  private readonly quad = new FullScreenQuad();
  /** The world without anything see-through in it, and then with. */
  private solid: THREE.WebGLRenderTarget;
  private whole: THREE.WebGLRenderTarget;
  /** Which way things face and how far off they are, at half the size. */
  private readonly forms = new THREE.WebGLRenderTarget(1, 1, NEAREST);
  private readonly raw = new THREE.WebGLRenderTarget(1, 1, HALF);
  private readonly rays = new THREE.WebGLRenderTarget(1, 1, HALF);
  private light: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] = [new THREE.WebGLRenderTarget(1, 1, HALF), new THREE.WebGLRenderTarget(1, 1, HALF)];
  private beam: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] = [new THREE.WebGLRenderTarget(1, 1, HALF), new THREE.WebGLRenderTarget(1, 1, HALF)];
  private readonly smooth = new THREE.WebGLRenderTarget(1, 1, HALF);
  private readonly mips: THREE.WebGLRenderTarget[] = [];
  private readonly ups: THREE.WebGLRenderTarget[] = [];
  private pupil: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] = [new THREE.WebGLRenderTarget(1, 1, NEAREST), new THREE.WebGLRenderTarget(1, 1, NEAREST)];
  private readonly flat = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly before = new THREE.Matrix4();
  private frame = 0;
  private fresh = true;
  private lastEye = new THREE.Vector3();

  private readonly u = {
    airy: U(airy), lens: U(new THREE.Vector4()), frame: U(0), depth: U<THREE.Texture | null>(null), scene: U<THREE.Texture | null>(null), forms: U<THREE.Texture>(this.forms.texture),
    unproject: U(new THREE.Matrix4()), unview: U(new THREE.Matrix4()), view: U(new THREE.Matrix4()), project: U(new THREE.Matrix4()), last: U(new THREE.Matrix4()), eye: U(new THREE.Vector3()), near: U(0.1), far: U(1000), texel: U(new THREE.Vector2()),
    shade0: U<THREE.Texture | null>(null), shade1: U<THREE.Texture | null>(null), shade2: U<THREE.Texture | null>(null),
    cast0: U(new THREE.Matrix4()), cast1: U(new THREE.Matrix4()), cast2: U(new THREE.Matrix4()), casts: U(1),
    gone: U(1),
  };
  private readonly formsPass: THREE.ShaderMaterial;
  private lightPass!: THREE.ShaderMaterial;
  private beamPass!: THREE.ShaderMaterial;
  private readonly keepPass: THREE.ShaderMaterial;
  private readonly smoothPass: THREE.ShaderMaterial;
  private joinPass!: THREE.ShaderMaterial;
  private readonly downPass: THREE.ShaderMaterial;
  private readonly upPass: THREE.ShaderMaterial;
  private readonly pupilPass: THREE.ShaderMaterial;
  private readonly filmPass: THREE.ShaderMaterial;
  private readonly edgePass: THREE.ShaderMaterial;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.solid = this.canvas(true);
    this.whole = this.canvas(false);
    const { u } = this;

    // From the depth of every other pixel: how far off it is, and which way it faces.
    this.formsPass = full(`${PLACE}
      uniform highp sampler2D depth; uniform vec2 texel; uniform float near, far;
      ivec2 most;
      float z(ivec2 p) { float d = texelFetch(depth, clamp(p, ivec2(0), most), 0).r * 2.0 - 1.0; return 2.0 * near * far / (far + near - d * (far - near)); }
      void main(){
        most = textureSize(depth, 0) - 1;
        ivec2 i = min(ivec2(gl_FragCoord.xy) * 2, most);
        vec2 at_ = (vec2(i) + 0.5) * texel, dx = vec2(texel.x, 0.0), dy = vec2(0.0, texel.y);
        float c = z(i);
        vec3 p = placed(at_, c);
        float l = z(i - ivec2(1, 0)), r = z(i + ivec2(1, 0)), b = z(i - ivec2(0, 1)), t = z(i + ivec2(0, 1));
        vec3 h = abs(l - c) < abs(r - c) ? p - placed(at_ - dx, l) : placed(at_ + dx, r) - p;
        vec3 v = abs(b - c) < abs(t - c) ? p - placed(at_ - dy, b) : placed(at_ + dy, t) - p;
        gl_FragColor = vec4(normalize(cross(h, v)), c);
      }`, { lens: u.lens, depth: u.depth, texel: u.texel, near: u.near, far: u.far });

    // This frame's light is mixed into the last few, wherever the same spot can be found in them.
    this.keepPass = full(`${PLACE}
      uniform sampler2D now, old, forms; uniform mat4 unview, last; uniform vec2 texel; uniform float gone;
      void main(){
        vec4 n = texture2D(now, at);
        vec4 low = n, high = n, mean = n;
        for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
          if (i == 0 && j == 0) continue;
          vec4 s = texture2D(now, at + vec2(i, j) * texel);
          low = min(low, s); high = max(high, s); mean += s;
        }
        mean /= 9.0;
        float z = texture2D(forms, at).a;
        vec4 was = last * unview * vec4(placed(at, z), 1.0);
        vec2 there = was.xy / was.w * 0.5 + 0.5;
        float keep = (1.0 - gone) * step(0.0, there.x) * step(there.x, 1.0) * step(0.0, there.y) * step(there.y, 1.0) * step(0.0, was.w);
        vec4 o = clamp(texture2D(old, there), mix(low, mean, -0.25), mix(high, mean, -0.25));
        gl_FragColor = mix(n, o, keep * 0.92);
      }`, { lens: u.lens, forms: u.forms, unview: u.unview, last: u.last, texel: U(new THREE.Vector2()), gone: u.gone, now: U(null), old: U(null) });

    this.smoothPass = full(`
      uniform sampler2D now, forms; uniform vec2 texel;
      void main(){
        vec4 me = texture2D(forms, at);
        vec4 sum = vec4(0.0); float all = 0.0;
        for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) {
          vec2 p = at + vec2(i, j) * texel * 1.5;
          vec4 it = texture2D(forms, p);
          float w = exp(-float(i * i + j * j) * 0.22) * exp(-abs(it.a - me.a) / (0.02 * me.a + 0.02)) * pow(max(dot(it.xyz, me.xyz), 0.0), 6.0) + 1e-5;
          sum += texture2D(now, p) * w; all += w;
        }
        gl_FragColor = sum / all;
      }`, { now: U(null), forms: u.forms, texel: U(new THREE.Vector2()) });

    this.downPass = full(`
      uniform sampler2D from; uniform vec2 texel; uniform float first;
      vec3 get(float x, float y) { return min(texture2D(from, at + vec2(x, y) * texel).rgb, vec3(24.0)); }
      vec3 calm(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b)) * first); }
      void main(){
        vec3 a = get(-2., 2.), b = get(0., 2.), c = get(2., 2.), d = get(-2., 0.), e = get(0., 0.), f = get(2., 0.), g = get(-2., -2.), h = get(0., -2.), i = get(2., -2.);
        vec3 j = get(-1., 1.), k = get(1., 1.), l = get(-1., -1.), m = get(1., -1.);
        // Each group of four is calmed down by itself, so that one bright speck doesn't flicker.
        vec3 s = calm((j + k + l + m) * 0.25) * 0.5 + calm((a + b + d + e) * 0.25) * 0.125 + calm((b + c + e + f) * 0.25) * 0.125 + calm((d + e + g + h) * 0.25) * 0.125 + calm((e + f + h + i) * 0.25) * 0.125;
        gl_FragColor = vec4(s / max(1.0 - max(s.r, max(s.g, s.b)) * first, 0.04), 1.0);
      }`, { from: U(null), texel: U(new THREE.Vector2()), first: U(0) });

    this.upPass = full(`
      uniform sampler2D from, over; uniform vec2 texel; uniform float much;
      void main(){
        vec3 s = texture2D(from, at).rgb * 4.0;
        s += (texture2D(from, at + vec2(texel.x, 0)).rgb + texture2D(from, at - vec2(texel.x, 0)).rgb + texture2D(from, at + vec2(0, texel.y)).rgb + texture2D(from, at - vec2(0, texel.y)).rgb) * 2.0;
        s += texture2D(from, at + texel).rgb + texture2D(from, at - texel).rgb + texture2D(from, at + vec2(texel.x, -texel.y)).rgb + texture2D(from, at + vec2(-texel.x, texel.y)).rgb;
        gl_FragColor = vec4(mix(texture2D(over, at).rgb, s / 16.0, much), 1.0);
      }`, { from: U(null), over: U(null), texel: U(new THREE.Vector2()), much: U(0.6) });

    // Eyes get used to the light, a little and not at once.
    this.pupilPass = full(`
      uniform sampler2D from, old; uniform float rate, gone;
      void main(){
        float sum = 0.0;
        for (int i = 0; i < 6; i++) for (int j = 0; j < 6; j++) {
          vec2 p = (vec2(i, j) + 0.5) / 6.0;
          sum += log(max(dot(texture2D(from, p).rgb, vec3(0.2126, 0.7152, 0.0722)), 0.004));
        }
        float now = exp(sum / 36.0);
        float was = texture2D(old, vec2(0.5)).r;
        gl_FragColor = vec4(mix(was, now, max(rate, gone)), 0.0, 0.0, 1.0);
      }`, { from: U(null), old: U(null), rate: U(0.02), gone: u.gone });

    this.filmPass = full(`
      uniform sampler2D scene, glow, pupil, forms; uniform float bright, bloom, time, soft, focus, wide; uniform vec2 texel;
      // The film the cinema settled on, as Stephen Hill fitted it.
      vec3 film(vec3 c) {
        const mat3 A = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
        const mat3 B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
        c = A * (c / 0.6);
        c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
        return clamp(B * c, 0.0, 1.0);
      }
      vec3 look(vec2 p) { return texture2D(scene, p).rgb; }
      void main(){
        vec3 c = look(at);
        if (soft > 0.01) {
          float z = texture2D(forms, at).a;
          float blur = soft * clamp((z - focus * 1.5) / (focus * 2.5 + 3.0), 0.0, 1.0);
          if (blur > 0.02) {
            vec3 s = c; float all = 1.0;
            for (int i = 0; i < 22; i++) {
              float a = float(i) * 2.399963, r = sqrt((float(i) + 0.5) / 22.0) * blur * 9.0;
              vec2 p = at + vec2(cos(a), sin(a)) * r * texel * wide;
              float w = clamp((texture2D(forms, p).a - focus * 1.5) / (focus + 1.5), 0.02, 1.0);
              vec3 g = look(p);
              w *= 1.0 + min(dot(g, vec3(0.33)), 4.0) * 0.6;
              s += g * w; all += w;
            }
            c = s / all;
          }
        } else {
          // Crisper, but never past what's next to it.
          vec3 n = look(at + vec2(0.0, texel.y)), e = look(at + vec2(texel.x, 0.0)), s = look(at - vec2(0.0, texel.y)), w = look(at - vec2(texel.x, 0.0));
          vec3 low = min(c, min(min(n, e), min(s, w))), high = max(c, max(max(n, e), max(s, w)));
          c = clamp(c + (c * 4.0 - n - e - s - w) * 0.13, low, high);
        }
        c = mix(c, texture2D(glow, at).rgb, bloom);
        float seen = texture2D(pupil, vec2(0.5)).r;
        c *= bright * clamp(pow(0.3 / max(seen, 0.01), 0.34), 0.72, 1.45);
        vec2 q = at - 0.5;
        c *= 1.0 - dot(q, q) * 0.68;
        c = film(c);
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.36);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        // Shadows lean towards the sea and lights towards honey, the way old paintings do.
        c = mix(vec3(l), c, 1.14);
        c += vec3(-0.008, 0.002, 0.010) * (1.0 - smoothstep(0.0, 0.4, l)) * smoothstep(0.0, 0.05, l);
        c *= mix(vec3(1.0), vec3(1.045, 1.0, 0.92), smoothstep(0.18, 0.9, l));
        c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        float n = fract(sin(dot(gl_FragCoord.xy + fract(time) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        gl_FragColor = vec4(c + n * (0.022 * (1.0 - l) + 0.004), 1.0);
      }`, {
      scene: U(null), glow: U(null), pupil: U(null), forms: u.forms, bright: U(1), bloom: U(0.06), time: U(0), soft: U(0), focus: U(4), wide: U(1), texel: U(new THREE.Vector2()),
    });

    // Whatever stairs are left along bright edges.
    this.edgePass = full(`
      uniform sampler2D from; uniform vec2 texel;
      float l(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
      void main(){
        vec3 m = texture2D(from, at).rgb;
        float a = l(texture2D(from, at + vec2(-1, -1) * texel).rgb), b = l(texture2D(from, at + vec2(1, -1) * texel).rgb), c = l(texture2D(from, at + vec2(-1, 1) * texel).rgb), d = l(texture2D(from, at + texel).rgb), k = l(m);
        float low = min(k, min(min(a, b), min(c, d))), high = max(k, max(max(a, b), max(c, d)));
        vec3 o = m;
        if (high - low > max(0.05, high * 0.13)) {
          vec2 dir = vec2(-((a + b) - (c + d)), (a + c) - (b + d));
          float down = 1.0 / (min(abs(dir.x), abs(dir.y)) + max((a + b + c + d) * 0.03125, 0.0078));
          dir = clamp(dir * down, -8.0, 8.0) * texel;
          vec3 p = 0.5 * (texture2D(from, at + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(from, at + dir * (2.0 / 3.0 - 0.5)).rgb);
          vec3 q = p * 0.5 + 0.25 * (texture2D(from, at - dir * 0.5).rgb + texture2D(from, at + dir * 0.5).rgb);
          float lq = l(q);
          o = lq < low || lq > high ? p : q;
        }
        gl_FragColor = vec4(o, 1.0);
      }`, { from: U(null), texel: U(new THREE.Vector2()) });
    this.fit(CRAFT.high);
  }

  private canvas(depth: boolean) {
    const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    if (depth) t.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);
    return t;
  }

  /** Works as finely as it's told to. */
  fit(craft: Craft) {
    this.craft = craft;
    for (const m of [this.lightPass, this.beamPass, this.joinPass]) m?.dispose();
    const { u } = this;
    // Looks round every spot for what's in the way, a thirty-second of the sky at a time.
    this.lightPass = full(`${PLACE}
      uniform sampler2D forms, scene; uniform float frame; uniform vec2 texel;
      uint span(float a, float b) {
        a = clamp(a, 0.0, 1.0); b = clamp(b, 0.0, 1.0);
        uint from = uint(a * 32.0), many = uint(round(max(b - a, 0.0) * 32.0));
        if (many == 0u || from > 31u) return 0u;
        return (many > 31u ? 0xFFFFFFFFu : ((1u << many) - 1u)) << from;
      }
      float bits(uint v) { v = v - ((v >> 1u) & 0x55555555u); v = (v & 0x33333333u) + ((v >> 2u) & 0x33333333u); return float((((v + (v >> 4u)) & 0x0F0F0F0Fu) * 0x01010101u) >> 24u); }
      void main(){
        vec4 f = texture2D(forms, at);
        vec3 n = f.xyz, p = placed(at, f.a);
        if (f.a > 260.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
        p += n * f.a * 0.0015;
        vec3 v = normalize(-p);
        float spin = speck(gl_FragCoord.xy + frame * 5.588238), jump = speck(gl_FragCoord.yx + frame * 3.71 + 17.0);
        // Near things are searched a step away, far ones a stone's throw.
        float reach = clamp(1.6 + f.a * 0.045, 1.6, 7.0);
        vec2 wide = min(reach * lens.xy * 0.5 / f.a, vec2(0.32));
        float open = 0.0;
        vec3 light = vec3(0.0);
        for (int s = 0; s < ${craft.slices}; s++) {
          float a = (float(s) + spin) * 3.14159265 / float(${craft.slices});
          vec3 dir = vec3(cos(a), sin(a), 0.0);
          vec3 flat_ = dir - dot(dir, v) * v;
          vec3 axis = normalize(cross(dir, v));
          vec3 on = n - axis * dot(n, axis);
          float lean = sign(dot(flat_, on)) * acos(clamp(dot(on, v) / max(length(on), 1e-4), -1.0, 1.0));
          uint shut = 0u;
          for (int k = 0; k < ${craft.steps * 2}; k++) {
            float side = (k & 1) == 0 ? 1.0 : -1.0;
            float t = (float(k / 2) + jump) / float(${craft.steps});
            vec2 q = at + dir.xy * side * (t * t * wide + texel * 1.5);
            if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) continue;
            vec4 g = texture2D(forms, q);
            vec3 d = placed(q, g.a) - p;
            float l = length(d);
            if (l > reach * 1.6) continue;
            vec3 h = d / max(l, 1e-4);
            vec2 e = vec2(acos(clamp(dot(h, v), -1.0, 1.0)), acos(clamp(dot(normalize(d - v * (0.25 + l * 0.35)), v), -1.0, 1.0)));
            if (side < 0.0) e = -e.yx;
            e = (e - lean) / 3.14159265 + 0.5;
            uint m = span(e.x, e.y);
            ${craft.bounce ? `float new_ = bits(m & ~shut) / 32.0;
            if (new_ > 0.0) light += min(texture2D(scene, q).rgb, vec3(6.0)) * new_ * max(dot(n, h), 0.0) * clamp(dot(g.xyz, -h) + 0.25, 0.0, 1.0) * (1.0 - smoothstep(reach * 0.8, reach * 1.6, l));` : ''}
            shut |= m;
          }
          open += 1.0 - bits(shut) / 32.0;
        }
        float k = 1.0 / float(${craft.slices});
        gl_FragColor = vec4(light * k, open * k);
      }`, { lens: u.lens, forms: u.forms, scene: u.scene, frame: u.frame, texel: U(new THREE.Vector2()) });

    this.beamPass = full(`${PLACE} ${AIRY} ${SUNLIT}
      uniform sampler2D forms; uniform mat4 unview; uniform vec3 eye; uniform float frame;
      void main(){
        float z = texture2D(forms, at).a;
        vec3 way = mat3(unview) * placed(at, 1.0);
        float slant = length(way);
        vec3 d = way / slant;
        float end = min(z * slant, 230.0);
        float s = dot(d, airy.sun);
        float phase = 0.045 + 0.17 * pow(max(0.0, 1.0 + 0.7 * 0.7 - 2.0 * 0.7 * s), -1.5) * (1.0 - 0.7 * 0.7);
        float jump = speck(gl_FragCoord.xy + frame * 5.588238), sum = 0.0, last = 0.0;
        for (int i = 0; i < ${Math.max(1, craft.beams)}; i++) {
          float t = (float(i) + jump) / float(${Math.max(1, craft.beams)});
          t = t * t * end;
          vec3 p = eye + d * t;
          float air = airy.haze * exp(-airy.fall * max(p.y, -20.0)) + airy.mist * exp(-0.09 * max(p.y, 0.0)) * (0.35 + 1.3 * dapple(p.xz * 0.045 + airy.time * 0.05));
          sum += air * sunTo(p) * (t - last) * exp(-air * t);
          last = t;
        }
        gl_FragColor = vec4(vec3(sum * phase), 1.0);
      }`, {
      lens: u.lens, airy: u.airy, forms: u.forms, unview: u.unview, eye: u.eye, frame: u.frame,
      shade0: u.shade0, shade1: u.shade1, shade2: u.shade2, cast0: u.cast0, cast1: u.cast1, cast2: u.cast2, casts: u.casts,
    });

    this.joinPass = full(`${PLACE} ${AIRY} ${SUNLIT}
      uniform highp sampler2D depth; uniform sampler2D scene, light, beam, forms, ripples; uniform mat4 unview, view; uniform vec3 eye; uniform float near, far, water, level, beaming; uniform vec2 texel, half_;
      float z(vec2 p) { float d = texture2D(depth, p).r * 2.0 - 1.0; return 2.0 * near * far / (far + near - d * (far - near)); }
      /** Something drawn at half the size, taken from whichever corner is on the same thing as this pixel. */
      vec4 fine(sampler2D from, float here) {
        vec2 g = at / half_ - 0.5, f = fract(g), c = (floor(g) + 0.5) * half_;
        vec4 sum = vec4(0.0); float all = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 o = vec2(i & 1, i >> 1), p = c + o * half_;
          vec2 b = mix(1.0 - f, f, o);
          float w = (b.x * b.y + 0.002) / (0.001 + abs(texture2D(forms, p).a - here) / here);
          sum += texture2D(from, p) * w; all += w;
        }
        return sum / all;
      }
      vec3 rippled(vec2 p, float away) {
        vec2 flow = vec2(-0.35, 0.8) * airy.time;
        vec3 a = texture2D(ripples, p * 0.05 + flow * 0.021).rgb, b = texture2D(ripples, p * 0.13 - flow.yx * 0.03).rgb, c = texture2D(ripples, p * 0.41 + flow * 0.09).rgb, e = texture2D(ripples, p * 1.3 - flow * 0.2).rgb;
        // Ripples too small to see at that distance are left out, or they'd sparkle.
        vec2 tilt = ((a.gb - 0.5) * smoothstep(420.0, 160.0, away) + (b.gb - 0.5) * 0.8 * smoothstep(170.0, 60.0, away) + (c.gb - 0.5) * 0.5 * smoothstep(60.0, 20.0, away) + (e.gb - 0.5) * 0.25 * smoothstep(20.0, 5.0, away))
          * mix(0.15, 0.06, smoothstep(6.0, 150.0, away)) * (1.0 + airy.wet * 1.4);
        return normalize(vec3(tilt.x, 1.0, tilt.y));
      }
      /** What's already on the screen in the direction the water throws your eye, if anything. */
      vec4 thrown(vec3 from, vec3 way) {
        vec3 p = (view * vec4(from, 1.0)).xyz, d = mat3(view) * way;
        float jump = speck(gl_FragCoord.xy), t = 0.12, step_ = 0.28;
        for (int i = 0; i < ${craft.glints}; i++) {
          float back = t;
          t += step_ * (0.6 + 0.8 * jump);
          step_ *= ${craft.glints > 20 ? '1.2' : '1.42'};
          vec3 q = p + d * t;
          if (q.z > -near) return vec4(0.0);
          vec2 s = seen(q);
          if (s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0) return vec4(0.0);
          float over = -q.z - texture2D(forms, s).a;
          if (over > 0.0 && over < (t - back) * 1.6 + 0.4) {
            // It went behind something on this step. Narrow down where.
            float a = back, b = t;
            for (int k = 0; k < 5; k++) { float m = (a + b) * 0.5; vec3 r = p + d * m; if (-r.z > texture2D(forms, seen(r)).a) b = m; else a = m; }
            s = seen(p + d * b);
            // Not things in the water, only over it.
            vec2 e = smoothstep(vec2(0.0), vec2(0.09), s) * smoothstep(vec2(0.0), vec2(0.09), 1.0 - s);
            return vec4(texture2D(scene, s).rgb, e.x * e.y);
          }
        }
        return vec4(0.0);
      }
      void main(){
        float d = texture2D(depth, at).r;
        gl_FragDepth = d;
        float here = 2.0 * near * far / (far + near - (d * 2.0 - 1.0) * (far - near));
        vec3 way = mat3(unview) * placed(at, 1.0);
        vec3 col = texture2D(scene, at).rgb;
        vec4 lit = fine(light, here);
        vec3 end = way * here;
        float lost = d >= 1.0 ? 1.0 : hazeOver(eye, end);
        float open = mix(clamp(lit.a * 1.12, 0.0, 1.0), 1.0, lost);
        // What the sun is on keeps its brightness. Corners don't.
        float bright = max(col.r, max(col.g, col.b));
        open = mix(open, 1.0, smoothstep(0.6, 3.0, bright) * 0.6);
        vec3 paint = clamp(col / max(bright, 0.02), 0.0, 1.0);
        col = col * open + lit.rgb * mix(vec3(dot(paint, vec3(0.33))), paint, 0.8) * 0.75 * (1.0 - lost);

        if (water > 0.5 && way.y < -0.0001 && eye.y > level + 0.02) {
          float t = (level - eye.y) / way.y;
          vec3 w = eye + way * t;
          if (t < here && max(abs(w.x), abs(w.z)) < water) {
            float away = t * length(way);
            vec3 v = -normalize(way), n = rippled(w.xz, away);
            // The bed, bent.
            vec2 bent = at + n.xz * vec2(1.0, -1.0) * 0.55 * min(here - t, 1.0) / max(away * 0.35, 1.0);
            float bed = z(bent);
            if (bed < t + 0.02) { bent = at; bed = here; }
            vec3 under = mat3(unview) * placed(bent, bed) + eye;
            float deep = max(level - under.y, 0.0), path = max(bed - t, 0.0) * length(way);
            float sunny = sunTo(w + vec3(0.0, 0.1, 0.0)) * (1.0 - airy.wet * 0.7);
            vec3 all = airy.mid * 0.75 + airy.glow * sunny * max(airy.sun.y, 0.1) * 0.5;
            // Light in shallow water runs in nets over the bottom.
            vec2 q = under.xz * 0.9 + n.xz * 0.6;
            float net = 1.0 - abs(texture2D(ripples, q * 0.19 + airy.time * 0.012).r + texture2D(ripples, q * 0.23 - airy.time * 0.015).g - 1.0) * 2.0;
            vec3 floor_ = texture2D(scene, bent).rgb * (1.0 + pow(clamp(net, 0.0, 1.0), 7.0) * 1.3 * sunny * smoothstep(0.05, 0.3, deep) * smoothstep(1.6, 0.4, deep) * (1.0 - airy.night));
            vec3 gone_ = exp(-path * vec3(1.15, 0.42, 0.40));
            vec3 body = floor_ * gone_ + vec3(0.030, 0.082, 0.070) * all * (1.0 - gone_);
            vec3 r = reflect(-v, n);
            r.y = abs(r.y) + 0.01;
            r = normalize(r);
            vec4 seen_ = thrown(w, r);
            vec3 sky = airAt(r);
            float cloud = dapple(r.xz / (r.y + 0.25) * 2.1 + 3.0) * 0.6 + dapple(r.xz / (r.y + 0.25) * 4.7) * 0.4;
            sky = mix(sky, (airy.glow * 0.42 + airy.mid * 0.4) * (1.0 - airy.night * 0.8), smoothstep(0.5, 0.75, cloud) * 0.4 * smoothstep(0.02, 0.3, r.y));
            vec3 up = mix(sky, seen_.rgb, seen_.a);
            float face = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
            float m = max(dot(r, airy.sun), 0.0);
            up += airy.glow * sunny * (pow(m, 900.0) * 26.0 + pow(m, 90.0) * 0.8) * (1.0 - airy.night * 0.6);
            vec3 top = mix(body, up, face);
            // Froth where it meets anything.
            float froth = smoothstep(0.26, 0.02, deep + (texture2D(ripples, w.xz * 0.6 + n.xz).r - 0.5) * 0.28) * smoothstep(0.35, 0.62, texture2D(ripples, w.xz * 0.9 - airy.time * 0.02).g);
            top = mix(top, all * 0.62, froth * 0.55);
            float drop = airy.wet * smoothstep(0.86, 0.97, texture2D(ripples, w.xz * 0.7 + fract(airy.time * vec2(3.7, 5.3))).r) * smoothstep(40.0, 8.0, away);
            top += drop * all * 0.3;
            top = mix(top, hazeAt(-v), hazeOver(eye, way * t));
            col = mix(texture2D(scene, at).rgb, top, smoothstep(0.0, 0.07, deep));
          }
        }
        if (beaming > 0.5) col += airy.glow * fine(beam, here).r * (1.0 - airy.wet * 0.6);
        gl_FragColor = vec4(col, 1.0);
      }`, {
      lens: u.lens, airy: u.airy, depth: u.depth, scene: u.scene, forms: u.forms, light: U(null), beam: U(null), ripples: U(null), unview: u.unview, view: u.view, eye: u.eye, near: u.near, far: u.far,
      water: U(0), level: U(0), beaming: U(1), texel: u.texel, half_: U(new THREE.Vector2()),
      shade0: u.shade0, shade1: u.shade1, shade2: u.shade2, cast0: u.cast0, cast1: u.cast1, cast2: u.cast2, casts: u.casts,
    }, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
    this.fresh = true;
  }

  /** Every pass there is. The last one goes to the screen. */
  get passes() {
    const { formsPass, lightPass, beamPass, keepPass, smoothPass, joinPass, downPass, upPass, pupilPass, filmPass, edgePass } = this;
    return [formsPass, lightPass, beamPass, keepPass, smoothPass, joinPass, downPass, upPass, pupilPass, filmPass, edgePass];
  }

  size(w: number, h: number) {
    [w, h] = [Math.max(2, Math.floor(w)), Math.max(2, Math.floor(h))];
    this.solid.setSize(w, h);
    this.whole.setSize(w, h);
    this.flat.setSize(w, h);
    const [hw, hh] = [Math.ceil(w / 2), Math.ceil(h / 2)];
    for (const t of [this.forms, this.raw, this.rays, this.smooth, ...this.light, ...this.beam]) t.setSize(hw, hh);
    this.u.texel.value.set(1 / w, 1 / h);
    for (const m of [...this.mips, ...this.ups]) m.dispose();
    this.mips.length = this.ups.length = 0;
    for (let [x, y] = [hw, hh]; this.mips.length < 7 && Math.min(x, y) > 6; x = Math.ceil(x / 2), y = Math.ceil(y / 2)) {
      this.mips.push(new THREE.WebGLRenderTarget(x, y, HALF));
      this.ups.push(new THREE.WebGLRenderTarget(x, y, HALF));
    }
    this.fresh = true;
  }

  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null, set: Record<string, unknown> = {}) {
    for (const k in set) {
      const v = set[k];
      if (Array.isArray(v)) (m.uniforms[k].value as THREE.Vector2).set(v[0], v[1]); else m.uniforms[k].value = v;
    }
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.quad.render(this.renderer);
  }

  /** `water` is half the width of the land that has water, if any has, and `level` how high it stands. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, sun: Cascades, o: { dt: number; time: number; bright: number; water: number; level: number; ripples: THREE.Texture | null; soft: number; focus: number; bloom: number }) {
    const { renderer, u, craft } = this;
    const { autoClear } = renderer;
    renderer.autoClear = true;
    airy.beams = craft.beams ? 1 : 0;
    camera.layers.set(0);
    renderer.setRenderTarget(this.solid);
    renderer.render(scene, camera);

    // Everything the later steps need to know about where the camera is.
    const p = camera.projectionMatrix.elements;
    u.lens.value.set(p[0], p[5], p[8], p[9]);
    u.unview.value.copy(camera.matrixWorld);
    u.view.value.copy(camera.matrixWorldInverse);
    u.eye.value.setFromMatrixPosition(camera.matrixWorld);
    u.near.value = camera.near;
    u.far.value = camera.far;
    u.depth.value = this.solid.depthTexture;
    u.scene.value = this.solid.texture;
    // A cut to somewhere else has nothing to do with what was there before.
    if (this.lastEye.distanceTo(u.eye.value) > 12) this.fresh = true;
    this.lastEye.copy(u.eye.value);
    u.gone.value = this.fresh ? 1 : 0;
    u.last.value.copy(this.before);
    this.frame = (this.frame + 1) % 64;
    u.frame.value = this.frame;
    const maps = sun.maps;
    u.casts.value = maps.length;
    maps.forEach(({ map, matrix }, i) => {
      (u as unknown as Record<string, THREE.IUniform>)[`shade${i}`].value = map;
      (u as unknown as Record<string, THREE.IUniform<THREE.Matrix4>>)[`cast${i}`].value.copy(matrix);
    });
    for (let i = maps.length; i < 3; i++) (u as unknown as Record<string, THREE.IUniform>)[`shade${i}`].value = maps[0].map;
    const half: [number, number] = [1 / this.forms.width, 1 / this.forms.height];

    this.pass(this.formsPass, this.forms);
    this.pass(this.lightPass, this.raw, { texel: half });
    this.light.reverse();
    this.pass(this.keepPass, this.light[0], { now: this.raw.texture, old: this.light[1].texture, texel: half });
    this.pass(this.smoothPass, this.smooth, { now: this.light[0].texture, texel: half });
    if (craft.beams) {
      this.pass(this.beamPass, this.rays);
      this.beam.reverse();
      this.pass(this.keepPass, this.beam[0], { now: this.rays.texture, old: this.beam[1].texture, texel: half });
    }
    this.pass(this.joinPass, this.whole, { light: this.smooth.texture, beam: this.beam[0].texture, beaming: craft.beams ? 1 : 0, water: o.ripples ? o.water : 0, level: o.level, ripples: o.ripples, half_: half });

    // Then whatever you can see through, over the top. The shadows are drawn already.
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    camera.layers.set(1);
    renderer.setRenderTarget(this.whole);
    renderer.render(scene, camera);
    camera.layers.set(0);
    renderer.shadowMap.autoUpdate = true;
    renderer.autoClear = true;

    let from: THREE.WebGLRenderTarget = this.whole;
    this.mips.forEach((m, i) => {
      this.pass(this.downPass, m, { from: from.texture, texel: [1 / from.width, 1 / from.height], first: i ? 0 : 1 });
      from = m;
    });
    const deepest = this.mips.length - 1;
    this.pupil.reverse();
    this.pass(this.pupilPass, this.pupil[0], { from: this.mips[Math.max(0, deepest - 1)].texture, old: this.pupil[1].texture, rate: 1 - Math.exp(-o.dt * 0.9) });
    for (let i = deepest - 1; i >= 0; i--) {
      const lower = i === deepest - 1 ? this.mips[deepest] : this.ups[i + 1];
      this.pass(this.upPass, this.ups[i], { from: lower.texture, over: this.mips[i].texture, texel: [1 / lower.width, 1 / lower.height], much: 0.68 });
    }
    this.pass(this.filmPass, this.flat, {
      scene: this.whole.texture, glow: this.ups[0].texture, pupil: this.pupil[0].texture, bright: o.bright, bloom: o.bloom, time: o.time, soft: o.soft * craft.soft, focus: o.focus,
      wide: this.whole.height / 900, texel: [1 / this.whole.width, 1 / this.whole.height],
    });
    this.pass(this.edgePass, null, { from: this.flat.texture, texel: [1 / this.flat.width, 1 / this.flat.height] });
    renderer.autoClear = autoClear;
    camera.layers.enable(1);
    this.before.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.fresh = false;
  }
}

/** Sorts what's solid from what isn't: solid things on layer 0, the rest on 1, and lights on both. Everything has to have been through here. */
export function part(o: THREE.Object3D) {
  if ((o as THREE.Light).isLight) { o.layers.mask = -1; return; }
  const m = (o as THREE.Mesh).material as THREE.Material | undefined;
  if (!m) return;
  const { mask } = o.layers;
  if (!(mask & 3)) return;
  o.layers.mask = (mask & ~3) | (m.transparent ? 2 : 1);
}
