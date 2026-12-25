import * as THREE from 'three';
import { airy } from './atmosphere';
import { SKINS, Stuff, skinUniforms } from './surface';

/*
 * What people are made of, close up: skin that light sinks into, eyes with something behind them, hair that
 * shines across its strands, and cloth with a weave, folds and stitches. Only for the better pictures. At the
 * other settings these are the plain colours they always were.
 *
 * Everything is painted on by where it is on somebody standing with their arms out, so lips stay on the mouth
 * and a crease stays in the elbow, whatever they're doing.
 */

/** Heads are modelled at a convenient height, then lowered by this much onto the shoulders. */
export const DROP = 0.026;

type Material = THREE.MeshStandardMaterial;
interface Paint {
  uniforms?: Record<string, THREE.IUniform>;
  defines?: string;
  /** Extra attributes and varyings, and what to do with them. */
  vertexHead?: string; vertex?: string;
  /** Things the fragment shader needs first. */
  head?: string;
  /** Works out \`diffuseColor\`. */
  color: string;
  /** Leans \`normal\`. */
  normal?: string;
  rough?: string;
  /** What one light does besides the usual. */
  light?: string;
  last?: string;
}

const HELP = /* glsl */ `
  varying vec3 vRest, vFacing; varying mat3 vTurn; varying float vBend;
  /** Leans a surface by the slope of a height, in metres. */
  void press(inout vec3 n, float h) {
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), a = cross(sy, n), b = cross(n, sx);
    float det = dot(sx, a);
    // Seen edge on, the slope between one dot and the next means nothing.
    float flat_ = smoothstep(0.06, 0.4, abs(dot(n, normalize(vViewPosition))));
    n = normalize(abs(det) * n - sign(det) * flat_ * (dFdx(h) * a + dFdy(h) * b));
  }
  float ridged(vec2 p) { float n = dapple(p) * 2.0 - 1.0; n = 1.0 - n * n; return n * n * n; }
  /** A line from one place to another, so deep in the middle and gone at so far away. */
  float groove(vec2 p, vec2 a, vec2 b, float wide) {
    vec2 ab = b - a;
    float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0), d = length(p - a - ab * t) / wide;
    return exp(-d * d) * smoothstep(0.0, 0.25, t) * smoothstep(1.0, 0.7, t);
  }`;

/** Gives a material the better look, for as long as the picture is good enough to show it. */
function paint<M extends Material>(m: M, name: string, p: Paint): M {
  const before = m.onBeforeCompile.bind(m);
  const key = m.customProgramCacheKey.bind(m);
  const own = m.onBeforeCompile.toString().length;
  m.onBeforeCompile = (s, r) => {
    before(s, r);
    if (!airy.rich) return;
    Object.assign(s.uniforms, skinUniforms, p.uniforms);
    s.vertexShader = `varying vec3 vRest, vFacing; varying mat3 vTurn; varying float vBend;\n${p.vertexHead ?? ''}\n${s.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRest = position; vFacing = normal;
        #ifdef USE_SKINNING
          vTurn = normalMatrix * mat3(skinMatrix);
          vBend = 1.0 - max(max(skinWeight.x, skinWeight.y), max(skinWeight.z, skinWeight.w));
        #else
          vTurn = normalMatrix; vBend = 0.0;
        #endif
        ${p.vertex ?? ''}`)
      // Light goes round a cheek, so its shadow on itself has to start further round than it would on a stone.
      .replace('#include <shadowmap_vertex>', THREE.ShaderChunk.shadowmap_vertex.replace(/directionalLightShadows\[ i \]\.shadowNormalBias/g, '(directionalLightShadows[ i ].shadowNormalBias + 0.007)'));
    const [top, rest] = s.fragmentShader.split('void main() {');
    s.fragmentShader = `#define FLESH\n${p.defines ?? ''}\n${top}\n${SKINS}\n${HELP}\n${p.head ?? ''}\n${p.light ? `
      void lightFlesh(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
        vec3 N = geometryNormal, V = geometryViewDir, L = directLight.direction, C = directLight.color, D = BRDF_Lambert(material.diffuseContribution);
        float d = dot(N, L);
        ${p.light}
      }
      #undef RE_Direct
      #define RE_Direct lightFlesh` : ''}
      void main() {${rest}`
      .replace('#include <color_fragment>', p.color)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n{ ${p.normal ?? ''} }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n{ ${p.rough ?? ''} }`)
      .replace('#include <opaque_fragment>', `{ ${p.last ?? ''} ${FILL} }\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `${key()} ${own} ${name} ${airy.rich}`;
  return m;
}
const FILL = /* glsl */ `
  if (airy.fill > 0.0) outgoingLight += diffuseColor.rgb * (airy.low * 0.4 + airy.mid * 0.25 + airy.glow * 0.1) * airy.fill * (0.3 + 0.7 * saturate(dot(normal, normalize(vViewPosition)))) * smoothstep(3.4, 1.3, length(vViewPosition));`;
const USUAL = 'RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);';

// ---------- Eyelids ----------

/** Where the right eye is, its size, and how much bigger the lids are that go over it. */
export const EYE: readonly [number, number, number] = [0.0322, 1.676, -0.0718];
export const EYE_R = 0.0138;
export const LID_R = EYE_R * 1.075;

/** The edges of the lids at a distance from the middle of the eye, going outwards. */
const LIDS = /* glsl */ `
  const float LW = 0.0131;
  float tilted(float x) { return x * 0.085 + 0.0003; }
  float under(float x) { float u = clamp(x / LW, -1.0, 1.0); return -0.0035 * (1.0 - pow(abs(u - 0.1 * (1.0 - u * u)), 2.6)) + tilted(x); }
  float wide_(float x) { float u = clamp(x / LW, -1.0, 1.0); return 0.0049 * (1.0 - pow(abs(u + 0.14 * (1.0 - u * u)), 2.4)) + tilted(x); }
  float over(float x) { float u = clamp(x / LW, -1.0, 1.0); return mix(0.0049 * (1.0 - pow(abs(u + 0.14 * (1.0 - u * u)), 2.4)) + tilted(x), under(x) + 0.0002, shut); }`;

// ---------- Skin ----------

/** What makes one face different from another, besides its shape. */
export interface Complexion { woman: boolean; hair: number; age: number; freckles: number; stubble: number; shaven: boolean; lips: number }

const FACE = /* glsl */ `
  uniform vec4 who; uniform vec4 marks; uniform vec3 hairs; uniform float parted;
  float kept = 0.0, thin = 0.0, wetLip = 0.0, oil = 0.0, bristle = 0.0;
  /** Where the lips meet. */
  float seam(float x) { return 1.6125 + 3.2 * x * x - 0.0006 * exp(-(x * x) / 0.000025); }`;

/** Under the skin the light spreads: red furthest. */
const SINKS = /* glsl */ `
  ${USUAL}
  vec3 far = vec3(0.3, 0.12, 0.07);
  vec3 soft = clamp((d + far) / (1.0 + far), 0.0, 1.0);
  reflectedLight.directDiffuse += (soft * soft * (3.0 - 2.0 * soft) * 0.55 + soft * 0.45 - saturate(d)) * C * D;
  reflectedLight.directDiffuse += C * D * vec3(1.6, 0.34, 0.16) * thin * pow(saturate(dot(-L, V) * 0.6 + 0.4), 3.0) * saturate(0.35 - d);`;

const SKIN_COLOR = /* glsl */ `
  kept = clamp(vColor.r, 0.0, 1.0);
  vec3 q = vec3(abs(vRest.x), vRest.y + ${DROP}, vRest.z);
  bool head = q.x < 0.12 && q.y > 1.4;
  // The skin stops at the edge of the lids, which have their own.
  vec3 toEye = q - vec3(${EYE.join(', ')});
  if (head && dot(toEye, toEye) < ${((LID_R + 0.0012) ** 2).toFixed(9)} && toEye.z < 0.0 && abs(toEye.x) < LW && min(wide_(toEye.x) - toEye.y, toEye.y - under(toEye.x)) + 0.0013 * smoothstep(LW, 0.0112, abs(toEye.x)) > 0.0) discard;
  vec3 skLean, skWide;
  vec4 sk = wrapped(vRest * 2.1, normalize(vFacing), ${Stuff.skin}, skLean);
  vec4 broad = wrapped(vRest * 0.45, normalize(vFacing), ${Stuff.skin}, skWide);
  vec3 c = diffuse * mix(vec3(0.95, 0.99, 1.02), vec3(1.05, 0.95, 0.9), broad.b) * (0.93 + sk.b * 0.14);
  if (head) {
    // Blood: in the cheeks, the end of the nose and the ears.
    float red = 0.55 * smoothstep(0.034, 0.006, distance(q, vec3(0.047, 1.648, -0.07))) + 0.6 * smoothstep(0.024, 0.004, distance(q, vec3(0.0, 1.648, -0.112))) + 0.5 * smoothstep(0.074, 0.082, q.x) * step(1.6, q.y);
    c *= mix(vec3(1.0), vec3(1.03, 0.82, 0.78), red);
    // Thin and a little blue round the eyes.
    float socket = smoothstep(0.03, 0.01, distance(q.xy, vec2(0.0325, 1.6755)) + max(q.z + 0.055, 0.0));
    c *= mix(vec3(1.0), vec3(0.95, 0.89, 0.9), socket);
    kept = mix(kept, 1.0, smoothstep(0.042, 0.014, distance(q.xy, vec2(0.0325, 1.671)) + max(q.z + 0.055, 0.0)) * (0.86 - who.y * 0.3));
    if (q.z < -0.055) {
      // Lips have an edge, and the upper one a bow.
      float x = q.x, m = seam(x), k = clamp(1.0 - x * x / 0.00063, 0.0, 1.0);
      float up = (0.0078 * pow(k, 0.7) - 0.0013 * exp(-x * x / 0.000012) + 0.0007 * exp(-pow((x - 0.006) / 0.004, 2.0))) * marks.w, down = 0.0092 * pow(k, 0.75) * marks.w;
      float in_ = q.y > m ? up - (q.y - m) : down - (m - q.y);
      wetLip = smoothstep(-0.0009, 0.0009, in_) * step(0.001, k);
      float line = dapple(vec2(vRest.x * 1500.0, vRest.y * 160.0));
      c = mix(c, c * mix(vec3(0.94, 0.68, 0.66), vec3(0.9, 0.5, 0.5), who.x) * (0.9 + line * 0.13) * (q.y > m ? 0.88 : 1.02), wetLip * 0.9);
      // Between them it's dark, and darker the further they part.
      float gap = smoothstep(0.0011 + parted * 0.012, 0.0003 + parted * 0.009, abs(q.y - m)) * smoothstep(0.0262, 0.0225, x);
      float tooth = smoothstep(m + parted * 0.0035, m + parted * 0.0065, q.y) * smoothstep(0.019, 0.013, x) * min(1.0, parted * 14.0) * (0.75 + 0.25 * smoothstep(0.0, 0.16, abs(fract(x * 125.0 + 0.5) - 0.5)));
      c = mix(c, mix(vec3(0.022, 0.006, 0.006), vec3(0.34, 0.29, 0.22), tooth), gap);
      kept = mix(kept, min(kept, 0.5), gap);
      wetLip *= 1.0 - gap;
      c *= 1.0 - 0.75 * smoothstep(0.0036, 0.0016, length((q - vec3(0.0066, 1.6374, -0.1015)) * vec3(1.0, 1.0, 0.45)));
    }
    // Freckles, each where it is and none like another.
    if (marks.y > 0.0) {
      float f = 0.0;
      for (int i = 0; i < 2; i++) {
        vec2 p = vec2(vRest.x, q.y) * (i == 0 ? 210.0 : 360.0), g = floor(p);
        float r = pebble(g + float(i) * 31.0);
        f = max(f, step(0.55, r) * smoothstep(0.42 * r, 0.12 * r, length(p - g - 0.5 + (vec2(pebble(g + 5.0), pebble(g + 9.0)) - 0.5) * 0.5)));
      }
      f *= smoothstep(0.075, 0.03, distance(q, vec3(0.024, 1.655, -0.092))) * step(wetLip, 0.2);
      c = mix(c, c * vec3(0.74, 0.55, 0.42), f * marks.y * 0.75);
    }
    // What was shaved off this morning, on the chin or all over.
    float chin = marks.z * smoothstep(1.638, 1.618, q.y + max(q.z + 0.05, 0.0) * -0.55) * smoothstep(1.53, 1.56, q.y) * smoothstep(0.03, 0.0, q.z) * (1.0 - wetLip) * smoothstep(0.002, 0.012, distance(q, vec3(0.0, 1.6, -0.086)) - 0.006 + who.x);
    vec3 e = (q - vec3(0.0, 1.643, -0.112)) / vec3(0.071, who.x > 0.5 ? 0.101 : 0.106, 0.083);
    float crown = marks.x * smoothstep(1.0, 1.14, length(e)) * smoothstep(0.0, 0.022, q.y - (q.z > 0.02 ? 1.615 : 1.652)) * smoothstep(0.024, 0.036, length((q - vec3(0.09, 1.662, 0.006)) * vec3(1.0, 0.8, 1.0)));
    vec3 w = pow(abs(normalize(vFacing)), vec3(4.0)); w /= w.x + w.y + w.z;
    float dots = 0.0;
    vec2 at[3] = vec2[3](vRest.zy, vRest.xz, vRest.xy);
    for (int i = 0; i < 3; i++) { vec2 p = at[i] * 1150.0, g = floor(p); dots += w[i] * smoothstep(0.42, 0.18, length(p - g - 0.5 + (vec2(pebble(g), pebble(g + 3.0)) - 0.5) * 0.55)); }
    float seen_ = smoothstep(0.0011, 0.0004, length(fwidth(vRest)));
    bristle = max(chin * 0.62, crown);
    c = mix(c, mix(c * vec3(0.66, 0.68, 0.72), hairs, max(crown * 0.72, 0.12)), bristle * mix(0.68, 0.5 + dots * 0.42, seen_));
    // The skin a brow grows out of.
    float brow = smoothstep(0.0055, 0.0015, abs(q.y - (1.699 + 0.0045 * smoothstep(0.012, 0.032, q.x) - 0.0055 * smoothstep(0.034, 0.05, q.x)))) * smoothstep(0.009, 0.016, q.x) * smoothstep(0.053, 0.044, q.x) * step(q.z, -0.05);
    c = mix(c, hairs, brow * (who.x > 0.5 ? 0.42 : 0.55));
    oil = smoothstep(0.045, 0.01, abs(vRest.x)) * smoothstep(1.69, 1.72, q.y) * step(q.z, -0.03) * 0.7 + smoothstep(0.02, 0.006, distance(q, vec3(0.0, 1.655, -0.108)));
    thin = smoothstep(0.077, 0.083, q.x) * smoothstep(1.63, 1.645, q.y) * smoothstep(1.705, 1.69, q.y);
  } else {
    // Fingertips and knuckles.
    c *= mix(vec3(1.0), vec3(1.02, 0.86, 0.83), smoothstep(0.8, 0.86, q.x) * 0.7);
    thin = 0.12;
  }
  totalEmissiveRadiance = vec3(0.0);
  // Where less light gets in, what does has been through skin already.
  diffuseColor.rgb = c * vec3(pow(kept, 0.62), kept, pow(kept, 1.12));`;

const SKIN_NORMAL = /* glsl */ `
  vec3 q = vec3(abs(vRest.x), vRest.y + ${DROP}, vRest.z);
  vec3 skLean;
  wrapped(vRest * 2.1, normalize(vFacing), ${Stuff.skin}, skLean);
  normal = normalize(normal + vTurn * skLean * (0.1 + who.y * 0.09) * (1.0 - wetLip * 0.6));
  if (q.x < 0.12 && q.y > 1.5) {
    float old = who.y, h = 0.0;
    if (q.z < -0.03) {
      float wave = (dapple(vec2(vRest.x * 46.0, 2.0)) - 0.5) * 0.005, across = smoothstep(0.052, 0.024, q.x);
      for (int i = 0; i < 4; i++) { float d = (q.y - 1.7165 - float(i) * 0.0092 - wave * (1.0 + float(i) * 0.3)) / 0.0011; h -= exp(-d * d) * across * (0.00052 - float(i) * 0.00007); }
      // Between the brows, beside the eyes, under them, and from the nose to the mouth.
      h -= 0.0005 * groove(q.xy, vec2(0.0052, 1.6905), vec2(0.0062, 1.7085), 0.0012);
      for (int i = 0; i < 4; i++) { float a = -0.75 + float(i) * 0.48; h -= 0.00045 * groove(vec2(q.x, q.y), vec2(0.0485, 1.677 + a * 0.004), vec2(0.0485 + cos(a) * 0.015, 1.677 + sin(a) * 0.017 + a * 0.004), 0.0009); }
      h -= 0.00055 * groove(q.xy, vec2(0.0155, 1.6665), vec2(0.0345, 1.6605), 0.0018);
      h *= old;
      h -= 0.0007 * (0.35 + old) * groove(q.xy, vec2(0.0185, 1.644), vec2(0.0325, 1.6095), 0.0024);
      h -= wetLip * 0.00012 * dapple(vec2(vRest.x * 1500.0, vRest.y * 160.0));
      h += wetLip * 0.0009;
    }
    press(normal, h);
  }`;
const SKIN_ROUGH = /* glsl */ `
  roughnessFactor = clamp(0.56 - oil * 0.12 + bristle * 0.18 - wetLip * 0.2 + who.y * 0.04, 0.24, 0.9);
  roughnessFactor = mix(roughnessFactor, 0.2, airy.wet * 0.55);`;

/** `parted` is how far the jaw has dropped, in radians. */
export function skinned(m: Material, c: Complexion, parted: THREE.IUniform<number>): Material {
  return paint(m, 'skin', {
    uniforms: { parted, who: { value: new THREE.Vector4(c.woman ? 1 : 0, c.age, 0, 0) }, marks: { value: new THREE.Vector4(c.shaven ? 1 : 0, c.freckles, c.stubble, c.lips) }, hairs: { value: new THREE.Color(c.hair) } },
    head: `const float shut = 0.0; ${LIDS} ${FACE}`, color: SKIN_COLOR, normal: SKIN_NORMAL, rough: SKIN_ROUGH, light: SINKS,
  });
}

// ---------- Eyes ----------

export function eyeball(color: THREE.ColorRepresentation, shut: THREE.IUniform<number>, side: 1 | -1): Material {
  return paint(new THREE.MeshStandardMaterial({ color, roughness: 0.1 }), `eye${side}`, {
    uniforms: { shut },
    head: `uniform float shut; ${LIDS} float cornea = 0.0; varying vec3 vFrom;`,
    vertexHead: 'varying vec3 vFrom;',
    vertex: 'vFrom = (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;',
    color: /* glsl */ `
      vec3 n = normalize(vRest);
      float out_ = vRest.x * ${side.toFixed(1)}, off = length(vRest.xy);
      // The clear part bulges, and bends the light on its way to what's behind it.
      cornea = smoothstep(0.0072, 0.0056, off) * step(vRest.z, 0.0);
      vec3 skin_ = vRest + vec3(0.0, 0.0, -0.0012) * cornea, look = normalize(skin_ - vFrom);
      vec3 bent = refract(look, normalize(n + vec3(vRest.xy * 34.0, 0.0) * cornea), 0.75);
      vec2 p = mix(vRest.xy, skin_.xy + bent.xy / min(bent.z, 1e3) * (-0.0108 - skin_.z) * step(0.05, bent.z), cornea);
      float r = length(p) / 0.0062, a = atan(p.y, p.x);
      // White, but not very: pinker in the corners, with threads in it.
      float vein = ridged(vec2(a * 5.0 + dapple(vRest.xy * 900.0) * 1.2, off * 420.0)) * smoothstep(0.0062, 0.012, off);
      vec3 white_ = mix(vec3(0.8, 0.77, 0.73), vec3(0.62, 0.36, 0.31), smoothstep(0.0085, 0.0135, off) * 0.55 + smoothstep(0.75, 1.0, vein) * 0.28);
      float fibre = dapple(vec2(a * 13.0, r * 1.7)) * 0.6 + dapple(vec2(a * 31.0 + 4.0, r * 3.1)) * 0.4;
      vec3 iris = diffuse * (0.42 + fibre * 1.25) * mix(0.62, 1.25, smoothstep(0.35, 0.8, r));
      iris = mix(iris, diffuse * vec3(1.5, 1.2, 0.75) * (0.5 + fibre), smoothstep(0.14, 0.0, abs(r - 0.5 - fibre * 0.1)) * 0.55);
      iris *= 1.0 - 0.82 * smoothstep(0.8, 1.02, r);
      float hole = 0.36 - airy.sun.y * 0.06 + airy.night * 0.12;
      iris = mix(vec3(0.004), iris, smoothstep(hole - 0.05, hole + 0.05, r + fibre * 0.03));
      vec3 c = mix(iris, white_, smoothstep(0.96, 1.1, r));
      // The lids and the lashes keep the light off the top of it.
      float gap = over(out_) - vRest.y, low = vRest.y - under(out_);
      float shade = mix(0.42, 1.0, smoothstep(-0.0004, 0.0034, gap)) * mix(0.6, 1.0, smoothstep(-0.0002, 0.0016, low)) * mix(1.0, 0.55, smoothstep(0.0095, 0.0135, abs(vRest.x)));
      diffuseColor.rgb = c * shade;`,
    normal: 'normal = normalize(normal + normalMatrix_ * vec3(vRest.xy * 30.0, 0.0) * cornea);'.replace('normalMatrix_', 'vTurn'),
    rough: 'roughnessFactor = mix(0.22, 0.045, cornea);',
    light: /* glsl */ `
      RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
      float soft = saturate((d + 0.35) / 1.35);
      reflectedLight.directDiffuse += (soft - saturate(d)) * C * D * vec3(1.0, 0.8, 0.75);`,
  });
}

/** Skin that covers an eye, except for the opening. */
export function lidSkin(m: Material, c: Complexion, shut: THREE.IUniform<number>): Material {
  return paint(m, 'lid', {
    uniforms: { shut, who: { value: new THREE.Vector4(c.woman ? 1 : 0, c.age, 0, 0) }, hairs: { value: new THREE.Color(c.hair) } },
    vertexHead: 'attribute float outward; varying float vOut;', vertex: 'vOut = outward;',
    head: `uniform float shut; ${LIDS} uniform vec4 who; uniform vec3 hairs; varying float vOut; float thin = 0.0, rim = 0.0;`,
    color: /* glsl */ `
      float hi = over(vOut) - vRest.y, lo = vRest.y - under(vOut), open_ = min(hi, lo) * step(abs(vOut), LW);
      if (vRest.z > 0.0 || (open_ > 0.0 && shut < 0.97)) discard;
      vec3 skLean;
      vec4 sk = wrapped(vRest * 2.1, normalize(vRest), ${Stuff.skin}, skLean);
      vec3 c = diffuse * (0.93 + sk.b * 0.14) * vec3(0.9, 0.82, 0.82);
      float edge = -open_;
      // The wet edge, and the line of the lashes along the top one.
      rim = smoothstep(0.0011, 0.0003, edge);
      c = mix(c, vec3(0.42, 0.17, 0.13) * (0.4 + diffuse), rim * 0.55 * step(lo, 0.0));
      c = mix(c, hairs * 0.35, smoothstep(0.0014, 0.0002, edge) * step(hi, 0.0) * (0.55 + who.x * 0.35));
      c *= mix(1.0, 0.8, smoothstep(0.0022, 0.0, abs(vRest.y - over(vOut) - 0.0043)) * (1.0 - shut));
      diffuseColor.rgb = c;`,
    normal: /* glsl */ `
      vec3 skLean;
      wrapped(vRest * 2.1, normalize(vRest), ${Stuff.skin}, skLean);
      normal = normalize(normal + vTurn * skLean * 0.12);
      float fold = (vRest.y - over(vOut) - 0.0043) / 0.0009;
      press(normal, -0.0007 * exp(-fold * fold) * (1.0 - shut * 0.7) - 0.0006 * rim);`,
    rough: 'roughnessFactor = mix(0.5, 0.26, rim);',
    light: SINKS,
  });
}

/** Lashes stay on the edge of the lid, so it's the graphics card that puts them there. */
export function lashes(c: Complexion, shut: THREE.IUniform<number>): Material {
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(c.hair).multiplyScalar(0.35), roughness: 0.6, side: THREE.DoubleSide });
  return paint(m, `lash${c.woman ? 1 : 0}`, {
    uniforms: { shut },
    vertexHead: `attribute vec4 lash; uniform float shut; ${LIDS}`,
    vertex: /* glsl */ `
      {
        // lash: along the lid, root to tip, which side of the hair, and which eye. The lower ones are negative along the root.
        float x = lash.x * LW * 0.95, low = step(lash.y, -0.001), t = abs(lash.y), s = lash.w;
        float y = low > 0.5 ? under(x) : over(x), R = ${(LID_R * 1.002).toFixed(6)};
        vec3 p = vec3(x, y, -sqrt(max(R * R - x * x - y * y, 0.0)));
        float len = (low > 0.5 ? 0.0028 : ${c.woman ? '0.0062' : '0.0043'}) * (0.75 + 0.25 * sin(lash.x * 71.0)) * (0.8 + 0.35 * lash.x);
        vec3 way = normalize(normalize(p) + vec3(lash.x * 0.55, low > 0.5 ? -0.5 : 0.1 - shut * 0.75, 0.0));
        p += way * len * t + vec3(0.0, (low > 0.5 ? -0.2 : 0.75 - shut * 0.5) * len * t * t, 0.0);
        p.x += lash.z * 0.00022 * (1.0 - t * 0.85);
        transformed = vec3(p.x * s, p.yz);
      }`,
    color: 'diffuseColor.rgb = diffuse;',
    // Too thin to shine.
    last: 'outgoingLight = totalDiffuse;',
  });
}

/** One eye's worth: hairs, each a sliver bent twice. */
export function lashGeometry(side: 1 | -1) {
  const pos: number[] = [], at: number[] = [], tris: number[] = [];
  for (const [n, sign] of [[34, 1], [18, -1]]) for (let i = 0; i < n; i++) {
    const x = -0.82 + (i / (n - 1)) * 1.76 + Math.sin(i * 12.9) * 0.012;
    const start = pos.length / 3;
    for (const t of [0.002, 0.4, 0.75, 1]) for (const k of [-1, 1]) { pos.push(0, 0, 0); at.push(Math.min(0.99, x), t * sign, k, side); }
    for (let j = 0; j < 3; j++) { const q = start + j * 2; tris.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? -1 : 0)), 3));
  g.setAttribute('lash', new THREE.Float32BufferAttribute(at, 4));
  g.setIndex(tris);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.04);
  return g;
}

/** A ball to go over the eye. Knows which way is out. */
export function lidGeometry(side: 1 | -1) {
  const g = new THREE.SphereGeometry(LID_R, 36, 26);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  g.setAttribute('outward', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => p.getX(i) * side), 1));
  return g;
}

/** The same for the plain look, where nothing is left out of anything: skin from the edge of an opening to the back of the eye. The upper one comes down to blink. */
export function plainLid(side: 1 | -1, upper: boolean, skin: THREE.Color, dark: THREE.Color) {
  const LW = 0.0131;
  const edge = (x: number) => {
    const u = Math.max(-1, Math.min(1, x / LW)), tilt = x * 0.085 + 0.0003;
    return upper ? 0.0046 * (1 - Math.abs(u + 0.14 * (1 - u * u)) ** 2.4) + tilt : -0.0033 * (1 - Math.abs(u - 0.1 * (1 - u * u)) ** 2.6) + tilt;
  };
  const wide = 18, high = 6;
  const pos: number[] = [], col: number[] = [], tris: number[] = [];
  for (let i = 0; i <= wide; i++) {
    const x = -Math.cos((i / wide) * Math.PI) * LID_R * 0.998;
    const r = Math.sqrt(Math.max(0, LID_R * LID_R - x * x));
    const from = Math.asin(Math.max(-1, Math.min(1, edge(x) / Math.max(r, 1e-5))));
    for (let j = 0; j <= high; j++) {
      // From the edge over the top, or under the bottom, to behind.
      const t = j < 2 ? j * 0.09 : 0.09 + (j - 1) / (high - 1) * 0.91;
      const a = from + ((upper ? 1 : -1) * Math.PI * 0.62 - from) * t;
      pos.push(x * side, Math.sin(a) * r, -Math.cos(a) * r);
      const c = j ? skin : dark;
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < wide; i++) for (let j = 0; j < high; j++) {
    const [a, b] = [i * (high + 1) + j, (i + 1) * (high + 1) + j];
    if (upper === (side > 0)) tris.push(a, a + 1, b, b, a + 1, b + 1); else tris.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // A ball's own normals: smoother than any that could be worked out.
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((v) => v / LID_R), 3));
  g.setIndex(tris);
  return g;
}

// ---------- Hair ----------

/** Light runs along a hair and shines across it: once off the outside, and once, coloured, from within. */
const SHINES = /* glsl */ `
  vec3 H = normalize(L + V), T1 = normalize(strand + N * (0.12 + jit * 0.22)), T2 = normalize(strand - N * (0.16 - jit * 0.24));
  float a = dot(T1, H), b = dot(T2, H), sa = sqrt(max(1.0 - a * a, 0.0)), sb = sqrt(max(1.0 - b * b, 0.0));
  float soft = saturate((d + 0.4) / 1.4);
  vec3 tone = sqrt(max(material.diffuseContribution, vec3(0.0004)));
  reflectedLight.directDiffuse += C * D * soft * 0.92;
  reflectedLight.directSpecular += C * soft * inside * (pow(sa, 130.0) * 0.026 * smoothstep(-1.0, 0.0, a) + tone * pow(sb, 22.0) * 0.06 * (0.5 + jit));
  reflectedLight.directDiffuse += C * tone * 0.055 * pow(saturate(dot(-L, V)), 5.0) * saturate(1.0 - abs(d));`;

/** For what grows: `cards` for locks with strands drawn on them, and without for what they lie on. */
export function hairy(m: Material, cards: boolean): Material {
  if (cards) { m.side = THREE.DoubleSide; m.alphaTest = 0.4; m.alphaToCoverage = true; }
  return paint(m, `hair${cards}`, {
    vertexHead: 'attribute vec3 flow; attribute vec4 lock; varying vec3 vFlow; varying vec4 vLock;',
    vertex: 'vFlow = vTurn * flow; vLock = lock;',
    head: 'varying vec3 vFlow; varying vec4 vLock; vec3 strand = vec3(0.0, 1.0, 0.0); float jit = 0.5, inside = 1.0;',
    color: cards ? /* glsl */ `
      vec4 st = texture(skins, vec3((floor(vLock.z * 4.0) + 0.04 + vLock.x * 0.92) * 0.25, vLock.y * 0.45 + vLock.z * 7.0, ${Stuff.strands}.0));
      float side_ = 1.0 - abs(vLock.x * 2.0 - 1.0), v = vLock.y;
      float full_ = smoothstep(0.1, 0.42, st.a) * smoothstep(0.0, 0.16, side_ + st.a * 0.12);
      full_ *= smoothstep(1.0, 0.62, v + (1.0 - st.b) * 0.4) * smoothstep(0.0, 0.05, v);
      diffuseColor.a = clamp(full_ * 1.25, 0.0, 1.0);
      if (diffuseColor.a < 0.05) discard;
      jit = st.b;
      inside = mix(0.35, 1.0, smoothstep(0.0, 0.3, v));
      diffuseColor.rgb = diffuse * (0.5 + st.b * 0.75) * (0.78 + fract(vLock.z * 91.7) * 0.44) * mix(0.42, 1.12, smoothstep(0.0, 0.45, v)) * mix(0.75, 1.0, vLock.w);` : /* glsl */ `
      vec4 st = texture(skins, vec3(vLock.x * 26.0, vLock.y * 5.0, ${Stuff.strands}.0));
      vec4 fine = texture(skins, vec3(vLock.x * 71.0 + 0.3, vLock.y * 9.0, ${Stuff.strands}.0));
      // At the edge it goes thin, a hair at a time.
      if (vLock.w < 0.1 + 0.85 * (1.0 - fine.a) * (0.35 + 0.65 * fine.b)) discard;
      jit = mix(st.b, fine.b, 0.5);
      inside = 0.55 * clamp(vColor.r, 0.3, 1.0);
      diffuseColor.rgb = diffuse * vColor.r * (0.36 + st.a * 0.4 + jit * 0.34);`,
    normal: `${cards ? 'normal *= faceDirection;' : ''} strand = normalize(vFlow - normal * dot(vFlow, normal) * 0.5 + 1e-5); normal = normalize(normal + cross(strand, normal) * (jit - 0.5) * ${cards ? '0.5' : '0.9'});`,
    rough: 'roughnessFactor = mix(0.72, 0.45, airy.wet);',
    light: SHINES,
  });
}

// ---------- Clothes ----------

interface Cloth {
  /** Woven, or tanned, or beaten. */
  kind: 'cloth' | 'leather' | 'metal';
  /** How coarse it is: 1 for wool, less for something finer. */
  coarse?: number;
  /** How deep it creases, in metres. */
  folds?: number;
  /** Bands with a pattern sewn on, along and across the \`trim\` attribute. */
  trim?: boolean;
}

/** Where cloth hangs from, it creases: round a sleeve, down from a sash, up and down a skirt. */
const FOLDS = /* glsl */ `
  float folded(vec3 p) {
    float arm = smoothstep(0.17, 0.26, abs(p.x)) * step(1.28, p.y);
    float round_ = atan(p.z - 0.01, p.y - 1.45);
    float sleeve = arm * (ridged(vec2(abs(p.x) * 17.0 + dapple(vec2(round_ * 1.3, p.x * 5.0)) * 2.2 + round_ * 0.5, round_ * 0.9)) * (0.35 + 0.9 * smoothstep(0.16, 0.02, abs(abs(p.x) - 0.44)) + 0.5 * smoothstep(0.48, 0.56, abs(p.x))));
    // The same number on both sides, so there's no seam, and then a little to tell them apart.
    float a = atan(abs(p.x), -p.z) + p.x * 1.1;
    float body_ = (1.0 - arm) * smoothstep(0.98, 1.06, p.y) * (ridged(vec2(a * 2.3 + (p.y - 1.05) * 3.5, p.y * 4.2 + 3.0)) * 0.7 + ridged(vec2(a * 7.0, p.y * 3.0)) * smoothstep(1.24, 1.09, p.y) * 0.7);
    float skirt = smoothstep(1.02, 0.94, p.y) * (ridged(vec2(a * 6.0 + p.y * 1.4, p.y * 1.3)) * 0.8 + ridged(vec2(a * 13.0, p.y * 2.1 + 9.0)) * 0.35);
    return sleeve + body_ + skirt;
  }`;

/** A pattern along a band: diamonds with a flame in each, between two lines. */
const TRIM = /* glsl */ `
  vec2 sewn(vec3 t) {
    float u = abs(t.x), v = t.y / 0.062;
    float line = smoothstep(0.05, 0.02, abs(u - 0.8)) + smoothstep(0.035, 0.012, abs(u - 0.66)) * 0.7;
    float y = fract(v) - 0.5, d = u * 0.95 + abs(y) * 1.15;
    float diamond = smoothstep(0.05, 0.02, abs(d - 0.5));
    // A flame: round below, drawn out above, leaning a little.
    float f = length(vec2((t.x + sin(y * 9.0) * 0.05) * 1.25, y * 1.1 + 0.05)) - 0.15 + max(y, 0.0) * 0.5;
    float flame = smoothstep(0.03, 0.0, abs(f) - 0.018);
    float dot_ = smoothstep(0.075, 0.05, length(vec2(u - 0.42, (abs(y) - 0.42) * 1.6)));
    float thread = 0.62 + 0.38 * sin((t.y + t.x * 0.012) * 2600.0);
    return vec2(clamp(line + diamond + flame + dot_, 0.0, 1.0), thread);
  }`;

export function clothed<M extends Material>(m: M, { kind, coarse = 1, folds = 0, trim = false }: Cloth): M {
  const layer = kind === 'leather' ? Stuff.leather : kind === 'metal' ? Stuff.metal : Stuff.cloth;
  const scale = kind === 'cloth' ? 7.5 / coarse : kind === 'leather' ? 3 : 1.6;
  return paint(m, `${kind} ${coarse} ${folds} ${trim}`, {
    vertexHead: trim ? 'attribute vec3 trim; varying vec3 vTrim;' : '', vertex: trim ? 'vTrim = trim;' : '',
    head: `${FOLDS} ${trim ? `varying vec3 vTrim; ${TRIM}` : ''} float crease = 0.5, gold = 0.0, skin_ = 0.5; vec3 lean_ = vec3(0.0);`,
    color: /* glsl */ `
      vec4 sk = wrapped(vRest * ${scale.toFixed(3)}, normalize(vFacing), ${layer}, lean_);
      vec3 no;
      vec4 broad = wrapped(vRest * 0.35, normalize(vFacing), ${Stuff.cloth}, no) * 0.5 + 0.5 * vec4(dapple(vRest.xy * 5.0 + vRest.z * 3.0));
      skin_ = sk.b;
      diffuseColor.rgb *= vColor.rgb;
      // Dyes made in a pot, from plants.
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), diffuseColor.rgb, 0.86) * (0.8 + broad.b * 0.4);
      ${folds ? 'crease = folded(vRest); diffuseColor.rgb *= mix(1.0, 0.72 + 0.36 * smoothstep(0.05, 0.8, crease), 0.85);' : ''}
      ${kind === 'cloth' ? `diffuseColor.rgb *= mix(1.0, 0.72 + sk.b * 0.56, smoothstep(0.0024, 0.0006, length(fwidth(vRest))));` : kind === 'leather' ? 'diffuseColor.rgb *= 0.45 + sk.b * 1.1;' : 'diffuseColor.rgb *= 0.7 + sk.b * 0.6;'}
      ${kind === 'metal' ? '' : `
      // Roads are muddy, and a hem is the first to know.
      float mud = smoothstep(0.62, 0.32, vRest.y + (broad.b - 0.5) * 0.35) * step(abs(vRest.x), 0.45) * 0.7;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.06, 0.038) * (0.6 + sk.b), mud * 0.62);
      diffuseColor.rgb *= 1.0 - airy.wet * ${kind === 'cloth' ? '0.42' : '0.2'};`}
      ${trim ? `
      if (vTrim.z > 0.5) {
        vec2 s = sewn(vTrim);
        float near_ = smoothstep(0.004, 0.0012, fwidth(vTrim.y));
        gold = s.x * mix(0.55, 1.0, near_);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.45, 0.17) * mix(0.8, s.y, near_), gold * 0.85);
      }` : ''}`,
    normal: /* glsl */ `
      // Threads too small to see are only a nuisance.
      float clear_ = smoothstep(0.0021, 0.0006, length(fwidth(vRest)));
      normal = normalize(normal + vTurn * lean_ * faceDirection * clear_ * ${kind === 'cloth' ? '0.55' : kind === 'leather' ? '0.5' : '0.3'});
      ${folds ? `press(normal, crease * ${folds.toFixed(4)} * (0.75 + vBend * 0.9));` : ''}
      ${trim ? 'press(normal, gold * 0.0007);' : ''}`,
    rough: kind === 'cloth' ? 'roughnessFactor = mix(0.96, 0.55, gold); roughnessFactor = mix(roughnessFactor, 0.5, airy.wet * 0.7);'
      : kind === 'leather' ? 'roughnessFactor = mix(clamp(0.72 - (skin_ - 0.4) * 0.5, 0.35, 0.95), 0.3, airy.wet * 0.7);' : 'roughnessFactor = clamp(0.5 - (skin_ - 0.5) * 0.5, 0.2, 0.8);',
    // Loose fibres catch the light at the edges.
    light: kind === 'cloth' ? /* glsl */ `
      ${USUAL}
      float soft = saturate((d + 0.18) / 1.18), rim = 1.0 - saturate(dot(N, V));
      reflectedLight.directDiffuse += C * D * (soft - saturate(d) + soft * rim * rim * rim * 0.7);` : undefined,
  });
}
