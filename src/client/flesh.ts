import * as THREE from 'three';
import { airy } from './atmosphere';
import { type Head, type Lid, onFace } from './heads';
import { type V3, seeded } from './locks';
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

// ---------- Faces that move ----------

/** The size eyes are painted at. Each pair is then made as big as its owner's. */
export const EYE_R = 0.0138;

/** What a face is doing: x shuts the eyes, y draws the corners of the mouth back, z rounds the lips, and w lifts the brows. */
export type Doing = THREE.IUniform<THREE.Vector4>;

/** Lets a face move, at every setting. `orb` is where the right eye is and its size, so a lid goes round it and not through. */
export function living<M extends Material>(m: M, doing: Doing, orb: THREE.Vector4): M {
  const before = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (s, r) => {
    before(s, r);
    Object.assign(s.uniforms, { doing, orb: { value: orb } });
    s.vertexShader = `attribute vec3 shutBy, wideBy, roundBy, liftBy; uniform vec4 doing, orb;\n${s.vertexShader}`
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float lid_ = min(1.0, dot(shutBy, shutBy) * 4e5);
        vec3 orb_ = vec3(position.x < 0.0 ? -orb.x : orb.x, orb.yz);
        objectNormal = normalize(mix(objectNormal, normalize(position - orb_), lid_ * doing.x * 0.7));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed += shutBy * doing.x + wideBy * doing.y + roundBy * doing.z + liftBy * doing.w;
        if (lid_ > 0.0) { vec3 e_ = transformed - orb_; float l_ = length(e_); transformed = orb_ + e_ * (max(l_, orb.w * 1.035) / l_); }`);
  };
  m.customProgramCacheKey = () => `${key()} living`;
  return m;
}

// ---------- Skin ----------

/** Where hair starts on the usual head: how high, going round from the middle of the forehead to the back. */
export const ROUND_BY = [0, 14, 27, 38, 48, 57, 64, 70, 78, 86, 97, 110, 122, 140, 180];
export function hairline(woman: boolean, age: number) {
  const back = woman ? 0 : 0.35 + age * 0.65;
  const y = woman
    ? [1.7435, 1.7435, 1.742, 1.737, 1.7255, 1.707, 1.69, 1.672, 1.658, 1.685, 1.69, 1.679, 1.642, 1.612, 1.6]
    : [1.7495, 1.7505, 1.7515, 1.7465, 1.7315, 1.7045, 1.684, 1.66, 1.645, 1.685, 1.69, 1.679, 1.642, 1.612, 1.6];
  return y.map((v, i) => v + back * 0.011 * [0.35, 0.6, 1, 0.8, 0.35, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0][i]);
}

/** What makes one face different from another, besides its shape. */
export interface Complexion { woman: boolean; hair: number; age: number; freckles: number; stubble: number; shaven: boolean }

const FACE = /* glsl */ `
  varying vec3 vUsual; varying vec4 vMarks;
  uniform vec4 who; uniform vec4 marks_; uniform vec3 hairs; uniform float line[${ROUND_BY.length}];
  float kept = 0.0, thin = 0.0, wetLip = 0.0, oil = 0.0, bristle = 0.0;
  const float ROUND_BY[${ROUND_BY.length}] = float[${ROUND_BY.length}](${ROUND_BY.map((v) => ((v * Math.PI) / 180).toFixed(4)).join(', ')});
  const int LAST = ${ROUND_BY.length - 1};
  float steep(int i) { return (line[i + 1] - line[i]) / ((ROUND_BY[i + 1] - ROUND_BY[i]) * 0.08); }
  /** How far above where the hair starts. */
  float overLine(vec3 q) {
    float a = atan(q.x, -q.z);
    int i = 0;
    for (int k = 1; k < ${ROUND_BY.length - 1}; k++) if (a > ROUND_BY[k]) i = k;
    float t = clamp((a - ROUND_BY[i]) / (ROUND_BY[i + 1] - ROUND_BY[i]), 0.0, 1.0);
    float g = mix(steep(max(i - 1, 0)) + steep(i), steep(i) + steep(min(i + 1, LAST - 1)), t) * 0.5;
    return (q.y - mix(line[i], line[i + 1], smoothstep(0.0, 1.0, t) * 0.4 + t * 0.6)) / sqrt(1.0 + g * g);
  }
  /** How high the brow is there. */
  float browAt(float x) { return 1.6905 + 0.0072 * smoothstep(0.01, 0.036, x) - 0.0075 * smoothstep(0.036, 0.054, x); }`;

/** Under the skin the light spreads: red furthest. */
const SINKS = /* glsl */ `
  ${USUAL}
  vec3 far = vec3(0.3, 0.12, 0.07);
  vec3 soft = clamp((d + far) / (1.0 + far), 0.0, 1.0);
  reflectedLight.directDiffuse += (soft * soft * (3.0 - 2.0 * soft) * 0.55 + soft * 0.45 - saturate(d)) * C * D;
  reflectedLight.directDiffuse += C * D * vec3(1.6, 0.34, 0.16) * thin * pow(saturate(dot(-L, V) * 0.6 + 0.4), 3.0) * saturate(0.35 - d);`;

const SKIN_COLOR = /* glsl */ `
  // Hands and arms aren't part of a head, and know nothing about one.
  bool head = vUsual.y > 0.5;
  vec3 q = vec3(abs(vUsual.x), vUsual.yz);
  float lip = head ? vMarks.x : 20.0, lid = head ? vMarks.y : 20.0;
  kept = head ? clamp(vMarks.z * 1.12, 0.0, 1.0) : clamp(vColor.r, 0.0, 1.0);
  vec3 skLean, skWide;
  vec4 sk = wrapped(vRest * 2.1, normalize(vFacing), ${Stuff.skin}, skLean);
  vec4 broad = wrapped(vRest * 0.45, normalize(vFacing), ${Stuff.skin}, skWide);
  vec3 c = diffuse * mix(vec3(0.97, 0.99, 1.01), vec3(1.03, 0.97, 0.94), broad.b) * (0.94 + sk.b * 0.12);
  if (head) {
    // Blood: in the cheeks, the end of the nose and the ears.
    float red = 0.5 * smoothstep(0.036, 0.004, distance(q, vec3(0.044, 1.644, -0.079))) + 0.45 * smoothstep(0.024, 0.004, distance(q, vec3(0.0, 1.638, -0.112))) + 0.45 * vMarks.w;
    c *= mix(vec3(1.0), vec3(1.03, 0.83, 0.79), red);
    // Thin round the eyes, and a line where the lashes grow.
    float socket = smoothstep(13.0, 1.0, lid) * step(-0.5, lid);
    c *= mix(vec3(1.0), vec3(0.96, 0.9, 0.89), socket * (0.55 + who.y * 0.6));
    float rim = smoothstep(0.75, 0.1, abs(lid + 0.1));
    float over_ = smoothstep(-0.0015, 0.0015, q.y - 1.6722 - (q.x - 0.0305) * 0.03);
    c = mix(c, vec3(0.45, 0.2, 0.16) * (0.35 + diffuse), smoothstep(0.1, -0.5, lid) * 0.6);
    c = mix(c, hairs * 0.3, rim * over_ * (0.4 + who.x * 0.42));
    // Lips: soft at the edge, darker where they meet.
    wetLip = smoothstep(0.9, -0.35, lip) * step(-9.0, lip);
    float line_ = dapple(vec2(vRest.x * 1300.0, vRest.y * 140.0));
    vec3 lipped = c * mix(vec3(0.92, 0.72, 0.7), vec3(0.93, 0.56, 0.56), who.x) * (0.93 + line_ * 0.1);
    c = mix(c, lipped, wetLip * mix(0.75, 0.95, who.x));
    float gap = smoothstep(-3.9, -5.4, lip);
    c = mix(c, c * vec3(0.5, 0.3, 0.28), gap * 0.75);
    c = mix(c, vec3(0.16, 0.03, 0.028), smoothstep(-5.6, -7.5, lip));
    kept = mix(kept, kept * 0.35, smoothstep(-6.0, -11.0, lip));
    wetLip *= 1.0 - gap * 0.6;
    // Freckles, each where it is and none like another.
    if (marks_.y > 0.0) {
      float f = 0.0;
      for (int i = 0; i < 2; i++) {
        vec2 p = vUsual.xy * (i == 0 ? 230.0 : 390.0), g = floor(p);
        float r = pebble(g + float(i) * 31.0);
        f = max(f, step(0.6, r) * smoothstep(0.4 * r, 0.1 * r, length(p - g - 0.5 + (vec2(pebble(g + 5.0), pebble(g + 9.0)) - 0.5) * 0.5)));
      }
      f *= smoothstep(0.062, 0.02, distance(q * vec3(1.0, 1.35, 1.0), vec3(0.026, 1.652 * 1.35, -0.095))) * step(wetLip, 0.1) * smoothstep(1.0, 4.0, lid);
      c = mix(c, c * vec3(0.8, 0.63, 0.5), f * marks_.y * 0.7);
    }
    // What was shaved off this morning, on the chin or all over.
    float side = smoothstep(-0.07, 0.0, q.z);
    float high = mix(1.622 + smoothstep(0.02, 0.05, q.x) * 0.006, 1.66, side);
    float chin = marks_.z * smoothstep(0.006, -0.007, q.y - high) * smoothstep(1.535, 1.56, q.y) * smoothstep(0.012, -0.012, q.z) * smoothstep(0.0, 2.5, lip) * mix(1.0, 0.45, smoothstep(0.006, 0.0, abs(q.y - 1.6225)) * smoothstep(0.006, 0.001, q.x));
    float crown = marks_.x * smoothstep(-0.003, 0.009, overLine(q) + (dapple(vUsual.xz * 160.0 + vUsual.y * 90.0) - 0.5) * 0.005) * (1.0 - vMarks.w);
    vec3 w = pow(abs(normalize(vFacing)), vec3(4.0)); w /= w.x + w.y + w.z;
    float dots = 0.0;
    vec2 at[3] = vec2[3](vRest.zy, vRest.xz, vRest.xy);
    for (int i = 0; i < 3; i++) { vec2 p = at[i] * 1150.0, g = floor(p); dots += w[i] * smoothstep(0.42, 0.18, length(p - g - 0.5 + (vec2(pebble(g), pebble(g + 3.0)) - 0.5) * 0.55)); }
    float seen_ = smoothstep(0.0011, 0.0004, length(fwidth(vRest)));
    bristle = max(chin * 0.5, crown);
    c = mix(c, mix(c * vec3(0.68, 0.7, 0.74), hairs, max(crown * 0.72, 0.12)), bristle * mix(0.68, 0.5 + dots * 0.42, seen_));
    // The skin a brow grows out of.
    float brow = smoothstep(0.0048, 0.0008, abs(q.y - browAt(q.x)) * mix(1.0, 1.7, smoothstep(0.03, 0.054, q.x))) * smoothstep(0.0095, 0.0175, q.x) * smoothstep(0.056, 0.047, q.x) * step(q.z, -0.04);
    c = mix(c, mix(c, hairs, 0.8), brow * (who.x > 0.5 ? 0.42 : 0.55));
    oil = smoothstep(0.045, 0.01, q.x) * smoothstep(1.695, 1.72, q.y) * step(q.z, -0.03) * 0.6 + smoothstep(0.02, 0.006, distance(q, vec3(0.0, 1.645, -0.11)));
    thin = vMarks.w * smoothstep(0.074, 0.08, q.x);
  } else {
    // Fingertips and knuckles.
    c *= mix(vec3(1.0), vec3(1.02, 0.86, 0.83), smoothstep(0.8, 0.86, abs(vRest.x)) * 0.7);
    thin = 0.12;
  }
  totalEmissiveRadiance = vec3(0.0);
  // Where less light gets in, what does has been through skin already.
  diffuseColor.rgb = c * vec3(pow(kept, 0.62), kept, pow(kept, 1.12));`;

const SKIN_NORMAL = /* glsl */ `
  vec3 q = vec3(abs(vUsual.x), vUsual.yz);
  vec3 skLean;
  wrapped(vRest * 2.1, normalize(vFacing), ${Stuff.skin}, skLean);
  normal = normalize(normal + vTurn * skLean * (0.085 + who.y * 0.08) * (1.0 - wetLip * 0.6));
  if (q.y > 1.5) {
    float old = who.y, h = 0.0;
    if (q.z < -0.03) {
      float wave = (dapple(vec2(vUsual.x * 46.0, 2.0)) - 0.5) * 0.005, across = smoothstep(0.05, 0.022, q.x);
      for (int i = 0; i < 4; i++) { float d = (q.y - 1.7085 - float(i) * 0.0092 - wave * (1.0 + float(i) * 0.3)) / 0.0011; h -= exp(-d * d) * across * (0.0005 - float(i) * 0.00008); }
      // Between the brows, beside the eyes, under them, and from the nose to the mouth.
      h -= 0.0004 * groove(q.xy, vec2(0.0052, 1.684), vec2(0.0062, 1.7), 0.0012);
      for (int i = 0; i < 4; i++) { float a = -0.75 + float(i) * 0.48; h -= 0.0004 * groove(q.xy, vec2(0.0495, 1.673 + a * 0.004), vec2(0.0495 + cos(a) * 0.014, 1.673 + sin(a) * 0.016 + a * 0.004), 0.0009); }
      h -= 0.0004 * groove(q.xy, vec2(0.0175, 1.6635), vec2(0.0365, 1.6575), 0.0016);
      h *= old;
      h -= wetLip * 0.0001 * dapple(vec2(vRest.x * 1300.0, vRest.y * 140.0));
    }
    press(normal, h);
  }`;
const SKIN_ROUGH = /* glsl */ `
  roughnessFactor = clamp(0.55 - oil * 0.1 + bristle * 0.18 - wetLip * 0.19 + who.y * 0.04, 0.24, 0.9);
  roughnessFactor = mix(roughnessFactor, 0.2, airy.wet * 0.55);`;

export function skinned(m: Material, c: Complexion): Material {
  return paint(m, 'skin', {
    uniforms: {
      who: { value: new THREE.Vector4(c.woman ? 1 : 0, c.age, 0, 0) }, marks_: { value: new THREE.Vector4(c.shaven ? 1 : 0, c.freckles, c.stubble, 0) },
      hairs: { value: new THREE.Color(c.hair) }, line: { value: hairline(c.woman, c.age) },
    },
    vertexHead: 'attribute vec3 usual; attribute vec4 marks; varying vec3 vUsual; varying vec4 vMarks;', vertex: 'vUsual = usual; vMarks = marks;',
    head: FACE, color: SKIN_COLOR, normal: SKIN_NORMAL, rough: SKIN_ROUGH, light: SINKS,
  });
}

// ---------- Eyes ----------

/** The edges of the lids across an eye: heights at even steps from the nose outwards, and where the first and the last of them are. */
export interface Opening { from: number; to: number; edges: THREE.Vector2[] }
const STEPS = 9;
/** Works that out from the lids themselves, for an eye painted at the usual size. */
export function openingOf(h: Head): Opening {
  const k = EYE_R / h.size;
  const flat = (l: Lid) => l.map(({ p }) => [(p[0] - h.eye[0]) * k, (p[1] - h.eye[1]) * k]);
  const [up, low] = [flat(h.upper), flat(h.lower)];
  const from = Math.min(up[0][0], low[0][0]), to = Math.max(up[up.length - 1][0], low[low.length - 1][0]);
  const at = (l: number[][], x: number) => {
    let i = 1;
    while (i < l.length - 1 && l[i][0] < x) i++;
    const [a, b] = [l[i - 1], l[i]];
    return a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, (x - a[0]) / (b[0] - a[0] || 1)));
  };
  return { from, to, edges: Array.from({ length: STEPS }, (_, i) => { const x = from + ((to - from) * i) / (STEPS - 1); return new THREE.Vector2(at(up, x), at(low, x)); }) };
}

export function eyeball(color: THREE.ColorRepresentation, doing: Doing, side: 1 | -1, open: Opening): Material {
  return paint(new THREE.MeshStandardMaterial({ color, roughness: 0.1 }), `eye${side}`, {
    uniforms: { doing, edges: { value: open.edges }, ends: { value: new THREE.Vector2(open.from, open.to) } },
    head: `uniform vec4 doing; uniform vec2 edges[${STEPS}], ends; float cornea = 0.0; varying vec3 vFrom;
      vec2 edgesAt(float x) { float t = clamp((x - ends.x) / (ends.y - ends.x), 0.0, 1.0) * ${(STEPS - 1).toFixed(1)}; int i = int(min(floor(t), ${(STEPS - 2).toFixed(1)})); return mix(edges[i], edges[i + 1], t - float(i)); }`,
    vertexHead: 'varying vec3 vFrom;',
    vertex: 'vFrom = (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;',
    color: /* glsl */ `
      const float IRIS = 0.0052;
      vec3 n = normalize(vRest);
      float out_ = vRest.x * ${side.toFixed(1)}, off = length(vRest.xy);
      // The clear part bulges, and bends the light on its way to what's behind it.
      cornea = smoothstep(IRIS * 1.16, IRIS * 0.9, off) * step(vRest.z, 0.0);
      vec3 skin_ = vRest + vec3(0.0, 0.0, -0.0012) * cornea, look = normalize(skin_ - vFrom);
      vec3 bent = refract(look, normalize(n + vec3(vRest.xy * 34.0, 0.0) * cornea), 0.75);
      vec2 p = mix(vRest.xy, skin_.xy + bent.xy / min(bent.z, 1e3) * (-0.0112 - skin_.z) * step(0.05, bent.z), cornea);
      float r = length(p) / IRIS, a = atan(p.y, p.x);
      // White, but not very: pinker in the corners, with threads in it.
      float vein = ridged(vec2(a * 5.0 + dapple(vRest.xy * 900.0) * 1.2, off * 420.0)) * smoothstep(0.0062, 0.012, off);
      vec3 white_ = mix(vec3(0.8, 0.77, 0.74), vec3(0.64, 0.4, 0.35), smoothstep(0.0085, 0.0138, off) * 0.5 + smoothstep(0.8, 1.0, vein) * 0.18);
      float fibre = dapple(vec2(a * 13.0, r * 1.7)) * 0.6 + dapple(vec2(a * 31.0 + 4.0, r * 3.1)) * 0.4;
      vec3 iris = diffuse * (0.55 + fibre * 1.3) * mix(0.7, 1.3, smoothstep(0.35, 0.8, r));
      iris = mix(iris, diffuse * vec3(1.5, 1.2, 0.75) * (0.5 + fibre), smoothstep(0.14, 0.0, abs(r - 0.5 - fibre * 0.1)) * 0.55);
      iris *= 1.0 - 0.8 * smoothstep(0.78, 1.02, r);
      float hole = 0.37 - airy.sun.y * 0.06 + airy.night * 0.12;
      iris = mix(vec3(0.004), iris, smoothstep(hole - 0.05, hole + 0.05, r + fibre * 0.03));
      vec3 c = mix(iris, white_, smoothstep(0.94, 1.1, r));
      // The lids and the lashes keep the light off the top of it.
      vec2 edge = edgesAt(out_);
      edge.x = mix(edge.x, edge.y, doing.x);
      float gap = edge.x - vRest.y, low = vRest.y - edge.y;
      float shade = mix(0.4, 1.0, smoothstep(-0.0006, 0.0036, gap)) * mix(0.62, 1.0, smoothstep(-0.0003, 0.0016, low)) * mix(1.0, 0.62, smoothstep(0.0095, 0.0135, abs(vRest.x)));
      diffuseColor.rgb = c * shade;`,
    normal: 'normal = normalize(normal + vTurn * vec3(vRest.xy * 30.0, 0.0) * cornea);',
    rough: 'roughnessFactor = mix(0.24, 0.045, cornea);',
    light: /* glsl */ `
      RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
      float soft = saturate((d + 0.35) / 1.35);
      reflectedLight.directDiffuse += (soft - saturate(d)) * C * D * vec3(1.0, 0.8, 0.75);`,
  });
}

/** One tooth from the next. */
export function toothed(m: Material): Material {
  return paint(m, 'teeth', { color: 'diffuseColor.rgb *= vColor.rgb * (vColor.g > vColor.r * 0.6 ? 1.0 - 0.45 * smoothstep(0.4, 0.5, abs(fract(abs(vRest.x) / 0.0076) - 0.5)) : 1.0);' });
}

/** Lashes and brows: single hairs, too thin to shine, that go where the skin under them goes. */
export function hairlets(color: THREE.ColorRepresentation, doing: Doing, orb: THREE.Vector4): Material {
  const m = living(new THREE.MeshStandardMaterial({ color, roughness: 0.75, side: THREE.DoubleSide }), doing, orb);
  const before = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (s, r) => {
    before(s, r);
    // Lit like the skin they lie on, whichever way they're turned.
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal *= faceDirection;').replace('#include <opaque_fragment>', 'outgoingLight = totalDiffuse;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => `${key()} hairlet`;
  return paint(m, 'hairlet', { color: 'diffuseColor.rgb = diffuse;' });
}

interface Hairlet { path: Array<{ p: V3; shut: V3; lift: V3 }>; wide: number; across: V3; n: V3 }
/** Slivers, from what each of them passes through. */
function slivers(all: Hairlet[], bone: number) {
  const pos: number[] = [], nor: number[] = [], shut: number[] = [], lift: number[] = [], tris: number[] = [];
  for (const h of all) {
    const start = pos.length / 3, rows = h.path.length;
    h.path.forEach((at, j) => {
      const half = h.wide * 0.5 * (1 - (j / (rows - 1)) * 0.88);
      for (const k of [-1, 1]) {
        pos.push(at.p[0] + h.across[0] * half * k, at.p[1] + h.across[1] * half * k, at.p[2] + h.across[2] * half * k);
        nor.push(...h.n); shut.push(...at.shut); lift.push(...at.lift);
      }
      if (j) { const q = start + j * 2 - 2; tris.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
    });
  }
  const g = new THREE.BufferGeometry(), n = pos.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('shutBy', new THREE.Float32BufferAttribute(shut, 3));
  g.setAttribute('liftBy', new THREE.Float32BufferAttribute(lift, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : bone)), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
  g.setIndex(tris);
  return g;
}
const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const NOWHERE: V3 = [0, 0, 0];

/** Both eyes' lashes: along the edge of the upper lid, and shorter ones along the lower. */
export function lashGeometry(h: Head, woman: boolean, bone: number) {
  const rnd = seeded(5);
  const all: Hairlet[] = [];
  for (const [lid, many, long, upper] of [[h.upper, woman ? 58 : 46, woman ? 0.0074 : 0.0052, true], [h.lower, 26, 0.0027, false]] as const) for (let i = 0; i < many; i++) {
    const t = 0.1 + ((i + rnd() * 0.7) / many) * 0.89, f = t * (lid.length - 1), k = Math.min(lid.length - 2, Math.floor(f)), u = f - k;
    const mix = (a: readonly number[], b: readonly number[]) => [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * u) as V3;
    const p = mix(lid[k].p, lid[k + 1].p), shut = mix(lid[k].shut, lid[k + 1].shut);
    const out = unit([p[0] - h.eye[0], p[1] - h.eye[1], p[2] - h.eye[2]]);
    const lean = (t - 0.42) * 1.15 + (rnd() - 0.5) * 0.24;
    const way = unit([out[0] + lean, out[1] * 0.4 + (upper ? 0.22 : -0.5), out[2]]);
    const len = long * (0.72 + 0.28 * rnd()) * (0.62 + 0.38 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.8)) + (upper ? t * 0.18 : 0));
    const path = [0, 0.35, 0.7, 1].map((v) => {
      const up = (upper ? 0.62 : -0.18) * v * v;
      return {
        p: [p[0] + way[0] * len * v - out[0] * 0.0003, p[1] + (way[1] * v + up) * len, p[2] + way[2] * len * v - out[2] * 0.0003] as V3,
        // Shut, they point down.
        shut: (upper ? [shut[0], shut[1] - (way[1] * v + up + 0.42 * v) * len * 0.9, shut[2]] : shut) as V3, lift: NOWHERE,
      };
    });
    all.push({ path, wide: 0.0003, across: unit(cross(way, [0, 1, 0])), n: out });
    all.push({ path: path.map((q) => ({ p: [-q.p[0], q.p[1], q.p[2]], shut: [-q.shut[0], q.shut[1], q.shut[2]], lift: NOWHERE })), wide: 0.0003, across: [1, 0, 0], n: [-out[0], out[1], out[2]] });
  }
  return slivers(all, bone);
}

/** Brows, a hair at a time: up at the start, along in the middle, and down at the end. */
export function browGeometry(i: number, woman: boolean, age: number, bone: number) {
  const rnd = seeded(90 + i);
  const thick = woman ? 0.0032 : 0.0046 + age * 0.0008;
  const all: Hairlet[] = [];
  const step = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const line = (x: number) => 1.6905 + 0.0072 * step(0.01, 0.036, x) - 0.0075 * step(0.036, 0.054, x);
  for (const side of [1, -1]) for (let k = 0; k < (woman ? 260 : 360); k++) {
    const t = rnd() ** 0.9, off = (rnd() + rnd() - 1) * thick * (1 - t * 0.66) * (0.65 + 0.35 * step(0, 0.15, t));
    let x = 0.0115 + t * 0.0405 + off * 0.35 * (1 - t), y = line(x) + off;
    // Those at the top lie down, and those at the bottom stand up, so they meet along the middle.
    let a = 1.15 * (1 - step(0, 0.35, t)) + 0.32 - 0.72 * step(0.45, 0.95, t) - (off / thick) * 0.45 + (rnd() - 0.5) * 0.3;
    const long = (0.0045 + rnd() * 0.0032 + (woman ? 0 : age * 0.0022)) * (1 - t * 0.25);
    const path: Hairlet['path'] = [];
    let n: V3 = [0, 0, -1];
    for (let j = 0; j <= 3; j++) {
      const at = onFace(i, x * side, y);
      if (!at) break;
      if (!j) n = at.n;
      const lie = 0.0002 + Math.sin((j / 3) * 2.4) * 0.00085;
      path.push({ p: [at.p[0] + at.n[0] * lie, at.p[1] + at.n[1] * lie, at.p[2] + at.n[2] * lie], shut: NOWHERE, lift: at.lift });
      x += Math.cos(a) * (long / 3); y += Math.sin(a) * (long / 3); a -= 0.1;
    }
    if (path.length < 4) continue;
    const [p, q] = [path[0].p, path[3].p];
    all.push({ path, wide: 0.00024 + rnd() * 0.00014, across: unit(cross([q[0] - p[0], q[1] - p[1], q[2] - p[2]], n)), n });
  }
  return slivers(all, bone);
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

/**
 * One hair is thinner than a dot from more than an arm's length away. Drawn as it is it would break up and flicker, so
 * with distance there are fewer of them, and each is as wide as a dot. `faint` lets them be see-through as well.
 */
const finer = (faint: boolean) => /* glsl */ `
      if (lock.w > 0.99) {
        float half_ = ${faint ? '0.00014' : '0.00024'} * (1.0 - lock.y * lock.y * 0.82), dot_ = max(-(modelViewMatrix * vec4(0.0, 1.62, 0.0, 1.0)).z, 0.05) / (projectionMatrix[1][1] * 900.0);
        // The same for the whole head. Told apart point by point, one could lose only its end, and be drawn out to nowhere.
        float part_ = min(1.0, ${faint ? '0.00012' : '0.0002'} / dot_), kept_ = min(1.0, ${faint ? 'sqrt(part_) * 1.15' : 'part_ * 1.7'});
        transformed += normalize(cross(normal, flow)) * (lock.x * 2.0 - 1.0) * max(dot_ * ${faint ? '0.95' : '0.8'} - half_, 0.0);
        ${faint ? 'vThin = clamp(part_ / kept_ * 1.4, 0.0, 1.0) * mix(0.5, 1.0, smoothstep(0.0, 0.3, lock.y));' : ''}
        if (lock.z > kept_) transformed = vec3(0.0);
      }`;

/** For what grows: `cards` for locks with strands drawn on them, and without for what they lie on. */
export function hairy(m: Material, cards: boolean): Material {
  // Each dot is covered as far as there's hair over it. A cut at some point between would leave steps.
  m.alphaToCoverage = true;
  if (cards) m.side = THREE.DoubleSide;
  m.onBeforeCompile = (s) => {
    if (cards) {
      // Lit the same from both sides.
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal *= faceDirection;');
      if (!airy.rich) s.vertexShader = `attribute vec3 flow; attribute vec4 lock;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>\n${finer(false)}`);
      return;
    }
    if (airy.rich) return;
    // The plain look has no strands drawn on it, but each still ends in its own place.
    s.vertexShader = `attribute vec4 lock; varying vec2 vEnd;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEnd = lock.xz;');
    s.fragmentShader = `varying vec2 vEnd;\n${s.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
      float one_ = vEnd.x * 2200.0, own_ = fract(sin(floor(one_) * 12.9898) * 43758.5453);
      if (vEnd.y < 0.06 + 0.5 * mix(own_, 0.4, smoothstep(0.35, 0.9, fwidth(one_)))) discard;`);
  };
  return paint(m, `hair${cards}`, {
    vertexHead: 'attribute vec3 flow; attribute vec4 lock; varying vec3 vFlow; varying vec4 vLock; varying float vThin;',
    vertex: cards ? /* glsl */ `
      vFlow = vTurn * flow; vLock = lock; vThin = 1.0;
      ${finer(true)}
      ` : 'vFlow = vTurn * flow; vLock = lock; vThin = 1.0;',
    head: 'varying float vThin; varying vec3 vFlow; varying vec4 vLock; float grain(float of) { return fract(52.9829189 * fract(dot(gl_FragCoord.xy + floor(of * 97.0) * vec2(5.588238, 3.17), vec2(0.06711056, 0.00583715)))) - 0.5; } vec3 strand = vec3(0.0, 1.0, 0.0); float jit = 0.5, inside = 1.0;',
    color: cards ? /* glsl */ `
      float soft_ = step(0.5, vLock.w), deep_ = fract(vLock.w * 2.0), single_ = step(0.99, vLock.w);
      vec4 st = texture(skins, vec3(vLock.z * 7.31 + vLock.x * 0.86, vLock.y * 0.5 + vLock.z * 3.7, ${Stuff.strands}.0));
      float side_ = 1.0 - abs(vLock.x * 2.0 - 1.0), v = vLock.y;
      float full_ = smoothstep(0.08, 0.4, st.a) * smoothstep(0.0, 0.22, side_ + st.a * 0.1);
      // Every hair starts and ends where it likes.
      full_ *= smoothstep(1.0, 0.55, v + (1.0 - st.b) * 0.45) * smoothstep(0.0, 0.16, v - fract(st.b * 7.0) * (0.14 + soft_ * 0.12));
      full_ = mix(clamp((full_ - 0.12) * 1.5, 0.0, 1.0), vThin, single_);
      // Each lets through different dots, so that where many lie over one another nothing shows between them.
      diffuseColor.a = clamp(full_ + grain(vLock.z) * mix(0.3, 0.8, single_) * step(full_, 0.98), 0.0, 1.0);
      if (diffuseColor.a < 0.05) discard;
      jit = mix(st.b, fract(vLock.z * 17.3), single_);
      inside = mix(0.35 + soft_ * 0.4, 1.0, smoothstep(0.0, 0.3, v));
      diffuseColor.rgb = diffuse * (0.55 + jit * 0.65) * (0.82 + fract(vLock.z * 91.7) * 0.36) * mix(0.6 + soft_ * 0.35 + single_ * 0.15, 1.12, smoothstep(0.0, 0.45, v)) * mix(0.75, 1.0, deep_);` : /* glsl */ `
      vec4 st = texture(skins, vec3(vLock.x * 40.0, vLock.y * 5.0, ${Stuff.strands}.0));
      vec4 fine = texture(skins, vec3(vLock.x * 97.0 + 0.3, vLock.y * 9.0, ${Stuff.strands}.0));
      // At the edge it goes thin, a hair at a time.
      float ends_ = 0.12 + 0.78 * (1.0 - fine.a) * (0.35 + 0.65 * fine.b), here_ = smoothstep(ends_ - 0.05, ends_ + 0.07, vLock.w);
      if (here_ < 0.04) discard;
      diffuseColor.a = clamp(here_ + grain(0.0) * 0.24 * step(here_, 0.98), 0.0, 1.0);
      jit = mix(st.b, fine.b, 0.5);
      inside = 0.38 * clamp(vColor.r, 0.3, 1.0);
      diffuseColor.rgb = diffuse * mix(vColor.r, 0.86, 0.6) * (0.36 + st.a * 0.4 + jit * 0.34);`,
    normal: `strand = normalize(vFlow - normal * dot(vFlow, normal) * 0.5 + 1e-5); normal = normalize(normal + cross(strand, normal) * (jit - 0.5) * ${cards ? '0.5' : '0.9'});`,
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

/** One material can be several things at once, for `joined` shapes. Then each point says which by its `vPart`, and has to have been told before (see `outfit`). */
export function clothed<M extends Material>(m: M, cloth: Cloth | Cloth[]): M {
  const all = [cloth].flat();
  /** A number that isn't the same for all of them, and something that only goes for some. */
  const per = (of: (c: Cloth) => number) => { const v = all.map((c) => of(c).toFixed(5)); return new Set(v).size === 1 ? v[0] : `float[${v.length}](${v.join()})[vPart]`; };
  const only = (which: (c: Cloth) => boolean, what: string) => { const v = all.map(which); return !v.includes(true) ? '' : v.includes(false) ? `if (bool[${v.length}](${v.join()})[vPart]) { ${what} }` : what; };
  const [woven, tanned, beaten] = (['cloth', 'leather', 'metal'] as const).map((k) => (c: Cloth) => c.kind === k);
  const creased = (c: Cloth) => !!c.folds, trimmed = (c: Cloth) => !!c.trim, trim = all.some(trimmed);
  return paint(m, JSON.stringify(all), {
    vertexHead: trim ? 'attribute vec3 trim; varying vec3 vTrim;' : '', vertex: trim ? 'vTrim = trim;' : '',
    head: `${FOLDS} ${trim ? `varying vec3 vTrim; ${TRIM}` : ''} float crease = 0.5, gold = 0.0, skin_ = 0.5; vec3 lean_ = vec3(0.0);`,
    color: /* glsl */ `
      vec4 sk = wrapped(vRest * ${per((c) => (woven(c) ? 7.5 / (c.coarse ?? 1) : tanned(c) ? 3 : 1.6))}, normalize(vFacing), int(${per((c) => (tanned(c) ? Stuff.leather : beaten(c) ? Stuff.metal : Stuff.cloth))}), lean_);
      vec3 no;
      vec4 broad = wrapped(vRest * 0.35, normalize(vFacing), ${Stuff.cloth}, no) * 0.5 + 0.5 * vec4(dapple(vRest.xy * 5.0 + vRest.z * 3.0));
      skin_ = sk.b;
      diffuseColor.rgb *= vColor.rgb;
      // Dyes made in a pot, from plants.
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), diffuseColor.rgb, 0.86) * (0.8 + broad.b * 0.4);
      ${only(creased, 'crease = folded(vRest); diffuseColor.rgb *= mix(1.0, 0.72 + 0.36 * smoothstep(0.05, 0.8, crease), 0.85);')}
      ${only(woven, 'diffuseColor.rgb *= mix(1.0, 0.72 + sk.b * 0.56, smoothstep(0.0024, 0.0006, length(fwidth(vRest))));')}
      ${only(tanned, 'diffuseColor.rgb *= 0.45 + sk.b * 1.1;')}
      ${only(beaten, 'diffuseColor.rgb *= 0.7 + sk.b * 0.6;')}
      ${only((c) => !beaten(c), `
      // Roads are muddy, and a hem is the first to know.
      float mud = smoothstep(0.62, 0.32, vRest.y + (broad.b - 0.5) * 0.35) * step(abs(vRest.x), 0.45) * 0.7;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.06, 0.038) * (0.6 + sk.b), mud * 0.62);
      diffuseColor.rgb *= 1.0 - airy.wet * ${per((c) => (woven(c) ? 0.42 : 0.2))};`)}
      ${only(trimmed, `
      if (vTrim.z > 0.5) {
        vec2 s = sewn(vTrim);
        float near_ = smoothstep(0.004, 0.0012, fwidth(vTrim.y));
        gold = s.x * mix(0.55, 1.0, near_);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.45, 0.17) * mix(0.8, s.y, near_), gold * 0.85);
      }`)}`,
    normal: /* glsl */ `
      // Threads too small to see are only a nuisance.
      float clear_ = smoothstep(0.0021, 0.0006, length(fwidth(vRest)));
      normal = normalize(normal + vTurn * lean_ * faceDirection * clear_ * ${per((c) => (woven(c) ? 0.55 : tanned(c) ? 0.5 : 0.3))});
      ${only(creased, `press(normal, crease * ${per((c) => c.folds ?? 0)} * (0.75 + vBend * 0.9));`)}
      ${only(trimmed, 'press(normal, gold * 0.0007);')}`,
    rough: `
      ${only(woven, 'roughnessFactor = mix(0.96, 0.55, gold); roughnessFactor = mix(roughnessFactor, 0.5, airy.wet * 0.7);')}
      ${only(tanned, 'roughnessFactor = mix(clamp(0.72 - (skin_ - 0.4) * 0.5, 0.35, 0.95), 0.3, airy.wet * 0.7);')}
      ${only(beaten, 'roughnessFactor = clamp(0.5 - (skin_ - 0.5) * 0.5, 0.2, 0.8);')}`,
    // Loose fibres catch the light at the edges.
    light: all.some(woven) ? /* glsl */ `
      ${USUAL}
      ${only(woven, `float soft = saturate((d + 0.18) / 1.18), rim = 1.0 - saturate(dot(N, V));
      reflectedLight.directDiffuse += C * D * (soft - saturate(d) + soft * rim * rim * rim * 0.7);`)}` : undefined,
  });
}

/** What one of several things in one material looks like, before anything is painted on. */
export interface Worn extends Cloth { color: THREE.Color; rough: number; metal?: number; /** How much it shines by itself. */ lit?: number }
/** Lets one material have as many colours as a `joined` shape has parts. */
export function outfit<M extends Material>(m: M, worn: Worn[]): M {
  clothed(m, worn.map(({ kind, coarse, folds, trim }) => ({ kind, coarse, folds, trim })));
  const looks = { value: worn.map(({ color: c, rough }) => new THREE.Vector4(c.r, c.g, c.b, rough)) };
  const shines = { value: worn.map(({ color: c, lit = 0, metal = 0 }) => new THREE.Vector4(c.r * lit, c.g * lit, c.b * lit, metal)) };
  const before = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (s, r) => {
    before(s, r);
    Object.assign(s.uniforms, { looks, shines });
    s.vertexShader = `attribute float part; flat varying int vPart;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = int(part);');
    s.fragmentShader = `uniform vec4 looks[${worn.length}], shines[${worn.length}]; flat varying int vPart;\n${s.fragmentShader}`
      .replace('vec4( diffuse, opacity )', 'vec4( looks[vPart].rgb, opacity )')
      .replace('totalEmissiveRadiance = emissive', 'totalEmissiveRadiance = shines[vPart].rgb')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = looks[vPart].a;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = shines[vPart].a;');
  };
  m.customProgramCacheKey = () => `${key()} outfit`;
  return m;
}
