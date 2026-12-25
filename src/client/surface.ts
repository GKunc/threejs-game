import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { airy } from './atmosphere';

/*
 * What things are made of, close up. Nineteen square pictures of stone, wood, cloth and so on, worked out
 * by the graphics card when the game starts, so there's nothing to download. Each holds which way the
 * surface leans (red and green), how light it is (blue) and how high it stands (alpha).
 */

export const Stuff = {
  stone: 0, rock: 1, wood: 2, plaster: 3, metal: 4, cloth: 5, leather: 6, slate: 7,
  bark: 8, turf: 9, dirt: 10, gravel: 11, litter: 12, mud: 13, snow: 14, skin: 15, strands: 16, ashlar: 17, tiles: 18,
  /** Nothing in particular: smooth, and left alone. */
  plain: -1,
} as const;
export type StuffId = (typeof Stuff)[keyof typeof Stuff];

/** For each: metres across one picture, how much it leans, how much its lightness varies, how rough it is, and how much that varies. */
const FEEL: Array<[size: number, lean: number, tone: number, rough: number, spread: number]> = [
  [1.7, 0.9, 0.75, 0.88, 0.2], [3.4, 1.2, 0.9, 0.92, 0.16], [1.3, 0.75, 0.9, 0.74, 0.3], [2.4, 0.6, 0.45, 0.93, 0.1],
  [1.1, 0.5, 0.6, 0.42, 0.55], [0.5, 0.7, 0.4, 0.95, 0.06], [0.4, 0.6, 0.5, 0.55, 0.3], [1.0, 0.85, 0.7, 0.7, 0.3],
  [1.2, 1.3, 1.0, 0.95, 0.1], [1.9, 1.0, 1.0, 0.95, 0.08], [2.2, 1.0, 0.85, 0.95, 0.1], [1.8, 1.1, 0.95, 0.82, 0.25],
  [1.6, 0.9, 1.0, 0.86, 0.2], [2.6, 0.7, 0.6, 0.6, 0.5], [3.2, 0.45, 0.2, 0.62, 0.3], [0.09, 0.4, 0.25, 0.5, 0.2],
  [0.03, 0.5, 0.5, 0.6, 0.1], [3.6, 0.95, 0.85, 0.9, 0.15], [2.0, 1.25, 0.9, 0.82, 0.2],
];
/** These have an up and a down: courses lie flat, and tiles run down the roof. */
export const upright = (stuff: StuffId) => stuff === Stuff.ashlar || stuff === Stuff.tiles;

const NOISE = /* glsl */ `
  float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec2 h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
  float seed;
  /** Noise that comes round again after so many cells. */
  float vn(vec2 p, vec2 per) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 a = mod(i, per) + seed, b = mod(i + 1.0, per) + seed;
    return mix(mix(h1(a), h1(vec2(b.x, a.y)), f.x), mix(h1(vec2(a.x, b.y)), h1(b), f.x), f.y);
  }
  float fb(vec2 uv, vec2 per, int n) {
    float v = 0.0, a = 0.5, all = 0.0;
    for (int i = 0; i < n; i++) { v += a * vn(uv * per, per); all += a; per *= 2.0; a *= 0.5; seed += 19.0; }
    seed -= 19.0 * float(n);
    return v / all;
  }
  float ridge(vec2 uv, vec2 per, int n) {
    float v = 0.0, a = 0.5, all = 0.0;
    for (int i = 0; i < n; i++) { v += a * (1.0 - abs(vn(uv * per, per) * 2.0 - 1.0)); all += a; per *= 2.0; a *= 0.5; seed += 13.0; }
    seed -= 13.0 * float(n);
    return v / all;
  }
  /** Distance to the nearest of a scatter of points, how much nearer it is than the next, and which one it was. */
  vec4 cells(vec2 uv, vec2 per, float loose) {
    vec2 p = uv * per, i = floor(p), f = fract(p);
    float a = 9.0, b = 9.0; vec2 who = vec2(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y), id = mod(i + g, per) + seed;
      vec2 d = g + 0.5 + (h2(id) - 0.5) * loose - f;
      float l = dot(d, d);
      if (l < a) { b = a; a = l; who = id; } else if (l < b) b = l;
    }
    return vec4(sqrt(a), sqrt(b) - sqrt(a), h2(who + 7.0));
  }
  /** A surface broken into flat faces that lean every way. */
  float facets(vec2 uv, vec2 per) {
    vec2 p = uv * per, i = floor(p), f = fract(p), d = vec2(0.0), who = vec2(0.0); float a = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y), id = mod(i + g, per) + seed, o = g + 0.5 + (h2(id) - 0.5) - f; float l = dot(o, o);
      if (l < a) { a = l; d = o; who = id; }
    }
    vec2 r = h2(who + 3.0) - 0.5;
    return clamp(0.5 + dot(d, r) * 2.3 + (h1(who + 9.0) - 0.5) * 0.3, 0.0, 1.0);
  }
  float dome(float from, float r) { float k = from / r; return sqrt(max(0.0, 1.0 - k * k)); }
  /** One leaf, blade or twig in each cell, turned at random: how high it stands here, and which one it is. */
  vec2 strewn(vec2 uv, vec2 per, float along, float across, float bend) {
    vec2 p = uv * per, i = floor(p), f = fract(p), best = vec2(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y), id = mod(i + g, per) + seed, r = h2(id), o = h2(id + 31.0);
      vec2 d = f - g - r;
      float a = o.x * 6.2832, c = cos(a), s = sin(a);
      d = vec2(d.x * c + d.y * s, d.y * c - d.x * s);
      d.y += bend * d.x * d.x;
      float k = d.x / along, w = across * (1.0 - k * k);
      float up = (1.0 - abs(d.y) / max(w, 0.001)) * step(abs(k), 1.0);
      if (up > 0.0 && 0.2 + o.y + up * 0.12 > best.x) best = vec2(0.2 + o.y + up * 0.12, r.x);
    }
    return best;
  }`;

/** Height in x, lightness in y, both about 0 to 1. \`uv\` runs from 0 to 1 and has to meet itself at the edges. */
const PICTURES: string[] = [
  // stone: dressed with a chisel, then left out in the rain
  `float g = fb(uv, vec2(5.0), 7), c = vn(uv * vec2(9.0, 40.0) + fb(uv, vec2(3.0), 2) * 9.0, vec2(9.0, 40.0)), fine = fb(uv + 0.2, vec2(44.0), 3);
   vec4 p = cells(uv, vec2(21.0), 1.0); float pit = smoothstep(0.34 * p.w, 0.0, p.x + (fine - 0.5) * 0.2) * step(0.7, p.z);
   vec4 k = cells(uv + (vec2(fb(uv, vec2(7.0), 4), fb(uv + 0.5, vec2(7.0), 4)) - 0.5) * 0.16, vec2(2.0, 3.0), 1.0); float crack = smoothstep(0.02, 0.0, k.y) * smoothstep(0.5, 0.62, fb(uv + 0.7, vec2(4.0), 3));
   return vec2(g * 0.62 + c * 0.1 + fine * 0.16 - pit * 0.22 - crack * 0.4 + 0.1, 0.24 + g * 0.62 - pit * 0.2 - crack * 0.3 + (fine - 0.5) * 0.34);`,
  // rock: broken off in lumps, along its beds
  `vec2 q = uv + (vec2(fb(uv, vec2(4.0), 4), fb(uv + 0.5, vec2(4.0), 4)) - 0.5) * 0.11;
   float beds = fb(vec2(uv.x, q.y), vec2(1.0, 7.0), 5), ledge = (floor(beds * 9.0) + smoothstep(0.55, 0.95, fract(beds * 9.0))) / 9.0;
   float a = facets(q, vec2(3.0, 4.0)), b = facets(q + 0.21, vec2(7.0, 10.0)), c = facets(q + 0.47, vec2(17.0, 23.0)), fine = fb(uv, vec2(36.0), 4), g = fb(uv + 0.3, vec2(3.0), 5);
   float h = a * 0.6 + b * 0.32 + c * 0.13 + ledge * 0.34 + fine * 0.1;
   return vec2(h * 0.68, 0.12 + ledge * 0.24 + a * 0.14 + b * 0.16 + c * 0.1 + (fine - 0.5) * 0.3 + (g - 0.5) * 0.45);`,
  // wood: the grain runs along u
  `vec4 k = cells(uv, vec2(1.0, 4.0), 0.9); float knot = smoothstep(0.26, 0.0, length((uv * vec2(1.0, 4.0) - floor(uv * vec2(1.0, 4.0)) - 0.5) * vec2(3.0, 1.0))) * step(0.68, k.z);
   vec2 q = vec2(uv.x, uv.y + (fb(uv, vec2(1.0, 3.0), 3) - 0.5) * 0.1);
   float rings = fb(q, vec2(1.0, 9.0), 4), fibre = vn(q * vec2(9.0, 190.0), vec2(9.0, 190.0)), long_ = vn(q * vec2(2.0, 74.0), vec2(2.0, 74.0));
   float split = smoothstep(0.93, 1.0, vn(q * vec2(2.0, 30.0) + 5.0, vec2(2.0, 30.0))), band = abs(fract(rings * 7.0 + knot * 1.6) * 2.0 - 1.0);
   return vec2(0.62 + band * 0.07 + fibre * 0.07 + long_ * 0.09 - split * 0.4 - knot * 0.08, 0.26 + band * 0.24 + fibre * 0.16 + long_ * 0.2 - split * 0.36 - knot * 0.2);`,
  // plaster: laid on with a trowel, and cracked since
  `float g = fb(uv, vec2(3.0), 5), t = vn(uv * vec2(9.0, 5.0) + g * 7.0, vec2(9.0, 5.0)), fine = fb(uv, vec2(48.0), 3);
   vec4 k = cells(uv + (fb(uv, vec2(9.0), 4) - 0.5) * 0.14, vec2(3.0), 1.0); float crack = smoothstep(0.016, 0.0, k.y) * step(0.5, k.w);
   float flake = smoothstep(0.7, 0.74, fb(uv + 0.37, vec2(4.0), 5));
   return vec2(0.55 + (g - 0.5) * 0.5 + t * 0.14 + fine * 0.12 - crack * 0.35 - flake * 0.3, 0.52 + (g - 0.5) * 0.5 + (fine - 0.5) * 0.2 - crack * 0.4 - flake * 0.25);`,
  // metal: hammered, scratched and pitted
  `float g = fb(uv, vec2(4.0), 5), dent = cells(uv, vec2(7.0), 0.8).x, a = vn(uv * vec2(5.0, 180.0) + g * 2.0, vec2(5.0, 180.0)), b = vn(uv.yx * vec2(4.0, 140.0) + 3.0, vec2(4.0, 140.0));
   vec4 p = cells(uv, vec2(38.0), 1.0); float pit = smoothstep(0.3, 0.05, p.x) * step(0.8, p.z), rust = smoothstep(0.52, 0.72, fb(uv + 0.2, vec2(5.0), 5));
   return vec2(0.5 + dent * 0.22 + (g - 0.5) * 0.3 - smoothstep(0.86, 1.0, a) * 0.12 - smoothstep(0.88, 1.0, b) * 0.1 - pit * 0.25 + rust * 0.08, 0.6 + (g - 0.5) * 0.3 - pit * 0.3 - rust * 0.42 + smoothstep(0.86, 1.0, a) * 0.16);`,
  // cloth: over one, under one
  `vec2 p = uv * 56.0; vec2 i = floor(p), f = fract(p) - 0.5; float over = mod(i.x + i.y, 2.0);
   float warp = cos(f.x * 3.1416) * (0.6 + 0.4 * cos(f.y * 3.1416) * (over * 2.0 - 1.0)), weft = cos(f.y * 3.1416) * (0.6 - 0.4 * cos(f.x * 3.1416) * (over * 2.0 - 1.0));
   float up = max(warp, weft), slub = vn(uv * vec2(4.0, 56.0), vec2(4.0, 56.0)) * 0.5 + vn(uv * vec2(56.0, 4.0), vec2(56.0, 4.0)) * 0.5, g = fb(uv, vec2(4.0), 4);
   return vec2(up * 0.6 + slub * 0.2 + g * 0.2, 0.34 + up * 0.26 + (slub - 0.5) * 0.4 + (g - 0.5) * 0.3);`,
  // leather
  `vec4 a = cells(uv, vec2(34.0), 1.0), b = cells(uv + 0.5, vec2(70.0), 1.0); float g = fb(uv, vec2(4.0), 5), fold = ridge(uv + (g - 0.5) * 0.1, vec2(5.0), 3);
   return vec2(smoothstep(0.0, 0.3, a.y) * 0.45 + smoothstep(0.0, 0.3, b.y) * 0.15 + g * 0.3 - smoothstep(0.86, 1.0, fold) * 0.3, 0.32 + smoothstep(0.0, 0.25, a.y) * 0.16 + (g - 0.5) * 0.6 + 0.12 - smoothstep(0.86, 1.0, fold) * 0.2);`,
  // slate, and anything else that splits into sheets
  `float g = fb(uv, vec2(5.0), 5), sheet = fb(uv + (g - 0.5) * 0.1, vec2(3.0, 7.0), 4), step_ = floor(sheet * 7.0) / 7.0, edge = smoothstep(0.14, 0.0, abs(fract(sheet * 7.0) - 0.5) - 0.36);
   vec4 p = cells(uv, vec2(18.0), 1.0); float lichen = smoothstep(0.42, 0.2, p.x + (fb(uv, vec2(30.0), 3) - 0.5) * 0.4) * step(0.84, p.z);
   return vec2(step_ * 0.7 + g * 0.2 + fb(uv, vec2(36.0), 3) * 0.12 + lichen * 0.08, 0.36 + step_ * 0.22 + (g - 0.5) * 0.4 + lichen * 0.3 - (1.0 - edge) * 0.06);`,
  // bark: up the tree along u
  `vec2 q = vec2(uv.x, uv.y + (fb(uv, vec2(5.0, 6.0), 4) - 0.5) * 0.16); float a = ridge(q, vec2(2.0, 9.0), 4); vec4 k = cells(q, vec2(5.0, 14.0), 1.0);
   float plate = smoothstep(0.0, 0.3, k.y), fine = fb(uv, vec2(10.0, 50.0), 4);
   return vec2(a * 0.4 + plate * 0.45 + fine * 0.2, 0.06 + plate * 0.32 + a * 0.22 + fine * 0.34);`,
  // turf: grass and clover seen from above
  `vec2 top = vec2(0.0); for (int i = 0; i < 4; i++) { vec2 a = strewn(uv, vec2(15.0 + float(i) * 3.0), 0.95, 0.085, 0.16 * float(i - 1)); if (a.x > top.x) top = a; seed += 3.0; }
   vec2 d = strewn(uv, vec2(10.0), 0.2, 0.15, 0.0); float g = fb(uv, vec2(4.0), 4), fine = fb(uv, vec2(40.0), 3); if (d.x > 0.0 && d.y < 0.1) top = max(top, vec2(0.7, 0.62));
   return vec2(top.x * 0.62 + g * 0.2 + fine * 0.12, 0.2 + top.x * 0.3 + (top.y - 0.5) * 0.2 + (g - 0.5) * 0.24 + (fine - 0.5) * 0.12);`,
  // dirt: crumbs, and a stone here and there
  `float g = fb(uv, vec2(5.0), 6), c = fb(uv, vec2(26.0), 4); vec4 p = cells(uv, vec2(16.0), 1.0), s = cells(uv + 0.4, vec2(34.0), 1.0);
   float big = smoothstep(0.34, 0.16, p.x) * step(0.8, p.z), small = smoothstep(0.36, 0.16, s.x) * step(0.66, s.z);
   return vec2(g * 0.45 + c * 0.25 + big * 0.35 + small * 0.2, 0.2 + g * 0.34 + c * 0.2 + big * (p.w * 0.24 - 0.02) + small * (s.w - 0.3) * 0.4);`,
  // gravel: river stones, large among small
  `vec2 q = uv + (vec2(fb(uv, vec2(14.0), 2), fb(uv + 0.5, vec2(14.0), 2)) - 0.5) * 0.02;
   vec4 a = cells(q, vec2(8.0), 1.0), b = cells(q + 0.13, vec2(17.0), 1.0), c = cells(q + 0.29, vec2(38.0), 1.0); float g = fb(uv, vec2(10.0), 5), fine = fb(uv, vec2(60.0), 2);
   float A = dome(a.x, 0.3 + a.z * 0.25) * step(0.35, a.w), B = dome(b.x, 0.34 + b.z * 0.22) * 0.62, C = dome(c.x, 0.5) * 0.3;
   float h = max(A, max(B, C)), t = h == A ? a.z : h == B ? b.w : c.z;
   return vec2(h * 0.85 + g * 0.1, 0.12 + smoothstep(0.0, 0.3, h) * (0.16 + t * 0.44) + (g - 0.5) * 0.2 + (fine - 0.5) * 0.14);`,
  // litter: leaves, needles and twigs
  `vec2 a = strewn(uv, vec2(7.0), 0.42, 0.2, 0.2); seed += 5.0; vec2 b = strewn(uv, vec2(9.0), 0.4, 0.19, -0.3); seed += 5.0; vec2 n = strewn(uv, vec2(26.0), 1.0, 0.045, 0.1); seed += 5.0; vec2 t = strewn(uv, vec2(4.0), 0.95, 0.028, 0.25);
   float g = fb(uv, vec2(5.0), 5); vec2 top = vec2(n.x * 0.5, 0.3 + n.y * 0.3); if (a.x * 0.8 > top.x) top = vec2(a.x * 0.8, a.y); if (b.x * 0.85 > top.x) top = vec2(b.x * 0.85, b.y); if (t.x > 0.9) top = vec2(1.0, 0.1);
   return vec2(top.x * 0.75 + g * 0.25, 0.08 + top.x * 0.24 + top.y * 0.42 + (g - 0.5) * 0.25);`,
  // mud: smooth, with a skin on it
  `float g = fb(uv, vec2(3.0), 5), r = ridge(uv + (g - 0.5) * 0.15, vec2(4.0, 6.0), 4); vec4 p = cells(uv, vec2(20.0), 1.0); float s = smoothstep(0.3, 0.1, p.x) * step(0.88, p.z);
   return vec2(smoothstep(0.3, 0.8, g) * 0.6 + r * 0.2 + s * 0.2, 0.3 + g * 0.45 + s * 0.2);`,
  // snow
  `float g = fb(uv, vec2(3.0, 5.0), 5), f = fb(uv, vec2(50.0), 3); return vec2(g * 0.8 + f * 0.2, 0.5 + (g - 0.5) * 0.4 + (f - 0.5) * 0.3);`,
  // skin: pores, and the lines between them
  `vec4 a = cells(uv, vec2(22.0), 1.0), b = cells(uv + 0.31, vec2(41.0), 1.0); float g = fb(uv, vec2(5.0), 4), line = smoothstep(0.0, 0.5, a.y), pore = smoothstep(0.2, 0.05, b.x) * step(0.5, b.z);
   return vec2(line * 0.4 + g * 0.35 - pore * 0.35 + 0.2, 0.5 + (g - 0.5) * 0.5 - pore * 0.2 + (line - 0.7) * 0.12);`,
  // strands of hair, from the root to the tip along v. How high they stand is also where there are any.
  `float top = 0.0, tone = 0.4;
   for (int i = 0; i < 30; i++) {
     float k = float(i); vec2 r = h2(vec2(k, 3.0) + seed);
     float x = (k + r.x) / 30.0 + sin(6.2831853 * (uv.y * floor(1.0 + r.y * 2.0) + r.x)) * 0.007, d = abs(fract(uv.x - x + 0.5) - 0.5), w = mix(0.008, 0.019, r.y);
     float h = smoothstep(w, w * 0.25, d) * (0.45 + 0.55 * h1(vec2(k, 9.0) + seed));
     if (h > top) { top = h; tone = 0.22 + 0.62 * h1(vec2(k, 5.0) + seed) + (vn(uv * vec2(4.0, 6.0), vec2(4.0, 6.0)) - 0.5) * 0.2; }
   }
   return vec2(top, tone);`,
  // ashlar: squared blocks in courses, some of them long, with the mortar gone from between them
  `vec2 q = uv + (vec2(fb(uv, vec2(9.0), 4), fb(uv + 0.5, vec2(9.0), 4)) - 0.5) * 0.006; float row = floor(q.y * 7.0), x = q.x * 3.0 + mod(row, 2.0) * 0.5 + (h1(vec2(mod(row, 7.0), 3.0) + seed) - 0.5) * 0.4;
   vec2 id = vec2(mod(floor(x), 3.0), mod(row, 7.0)) + seed, f = vec2(fract(x), fract(q.y * 7.0)); float split_ = 0.36 + h1(id + 5.0) * 0.28, halved = step(0.62, h1(id + 9.0));
   float side = min(f.x, 1.0 - f.x); if (halved > 0.5) { side = min(side, abs(f.x - split_)); id += step(split_, f.x) * 31.0; }
   float in_ = min(side * 1.2, min(f.y, 1.0 - f.y) * 0.514), joint = smoothstep(0.006, 0.034, in_), g = fb(uv, vec2(5.0), 6), fine = fb(uv + 0.2, vec2(52.0), 3);
   vec4 p = cells(uv, vec2(26.0), 1.0); float pit = smoothstep(0.36 * p.w, 0.0, p.x) * step(0.66, p.z), own = h1(id + 17.0), chip = smoothstep(0.62, 0.72, fb(uv + 0.6, vec2(11.0), 4)) * smoothstep(0.12, 0.0, in_);
   return vec2(joint * (0.42 + own * 0.12) + g * 0.3 + fine * 0.12 - pit * 0.14 - chip * 0.24 + 0.04, 0.08 + joint * 0.2 + own * 0.26 + g * 0.4 - pit * 0.16 + (fine - 0.5) * 0.26 - chip * 0.08);`,
  // tiles: fired clay, one row lying over the next, each hollow roofed by the one beside it. They run down along v
  `float down = uv.y * 5.0, row = floor(down), y = fract(down), x = uv.x * 9.0 + (h1(vec2(mod(row, 5.0), 7.0) + seed) - 0.5) * 0.12, c = fract(x) * 2.0 - 1.0; vec2 id = vec2(mod(floor(x), 9.0), mod(row, 5.0)) + seed;
   float cover = sqrt(max(0.0, 1.0 - c * c / 0.42)), pan = smoothstep(0.6, 1.0, abs(c)), over = step(0.001, cover), own = h1(id + over * 40.0), g = fb(uv, vec2(4.0), 5), fine = fb(uv, vec2(40.0), 3);
   float lip = smoothstep(1.0, 0.95, y), high = over > 0.5 ? 0.3 + cover * 0.46 : 0.12 * (1.0 - pan), lichen = smoothstep(0.6, 0.72, fb(uv + 0.3, vec2(9.0), 4));
   return vec2((high + y * 0.16 + (own - 0.5) * 0.06) * (0.55 + lip * 0.45) + fine * 0.06, 0.12 + over * (0.2 + cover * 0.12) + own * 0.3 + (g - 0.5) * 0.3 + (fine - 0.5) * 0.16 - (1.0 - lip) * 0.16 + lichen * 0.12);`,
];

const skins: THREE.IUniform<THREE.Texture | null> = { value: null };
let across = 0;

interface Easel { size: number; rough: THREE.WebGLRenderTarget; all: THREE.WebGLArrayRenderTarget; pictures: THREE.ShaderMaterial[]; lean: THREE.ShaderMaterial }
let easel: Easel | undefined;

/** Gets ready to draw them all, if they aren't there yet or somebody wants them finer. Gives back what the card has to learn for that. */
export function planSkins(size: number): THREE.Material[] {
  if (Math.max(across, easel?.size ?? 0) >= size) return [];
  const rough = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const all = new THREE.WebGLArrayRenderTarget(size, size, PICTURES.length, {
    depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8,
  });
  all.texture.mipmapsAutoUpdate = false;
  const vertexShader = 'varying vec2 at; void main(){ at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const lean = new THREE.ShaderMaterial({
    vertexShader, depthTest: false, depthWrite: false, uniforms: { from: { value: rough.texture } },
    fragmentShader: `uniform sampler2D from;
      void main(){
        ivec2 i = ivec2(gl_FragCoord.xy), n = textureSize(from, 0);
        #define H(x, y) texelFetch(from, (i + ivec2(x, y) + n) % n, 0).r
        vec4 c = texelFetch(from, i, 0);
        vec2 d = vec2(H(-1, 0) - H(1, 0) + (H(-1, 1) - H(1, 1) + H(-1, -1) - H(1, -1)) * 0.5, H(0, -1) - H(0, 1) + (H(1, -1) - H(1, 1) + H(-1, -1) - H(-1, 1)) * 0.5) * 0.25 * float(n.x) * 0.035;
        gl_FragColor = vec4(normalize(vec3(d, 1.0)).xy * 0.5 + 0.5, clamp(c.g, 0.0, 1.0), clamp(c.r, 0.0, 1.0));
      }`,
  });
  const pictures = PICTURES.map((body, i) => new THREE.ShaderMaterial({ vertexShader, depthTest: false, depthWrite: false, fragmentShader: `varying vec2 at; ${NOISE} vec2 draw(vec2 uv) { ${body} } void main(){ seed = ${(i * 57 + 11).toFixed(1)}; gl_FragColor = vec4(draw(at), 0.0, 1.0); }` }));
  easel = { size, rough, all, pictures, lean };
  return [...pictures, lean];
}
/** Draws whatever was planned. */
export function drawSkins(renderer: THREE.WebGLRenderer) {
  if (!easel) return;
  const { size, rough, all, pictures, lean } = easel;
  easel = undefined;
  across = size;
  skins.value?.dispose();
  const quad = new FullScreenQuad();
  const before = renderer.getRenderTarget();
  pictures.forEach((picture, i) => {
    quad.material = picture;
    renderer.setRenderTarget(rough);
    quad.render(renderer);
    picture.dispose();
    all.texture.mipmapsAutoUpdate = i === pictures.length - 1;
    quad.material = lean;
    renderer.setRenderTarget(all, i);
    quad.render(renderer);
  });
  renderer.setRenderTarget(before);
  lean.dispose();
  quad.dispose();
  rough.dispose();
  skins.value = all.texture;
}

/** For any fragment shader that wants to look one up. */
export const SKINS = /* glsl */ `
  uniform highp sampler2DArray skins;
  const float SPAN[${FEEL.length}] = float[${FEEL.length}](${FEEL.map((f) => f[0].toFixed(3)).join()});
  const vec4 FEEL[${FEEL.length}] = vec4[${FEEL.length}](${FEEL.map((f) => `vec4(${f.slice(1).map((n) => n.toFixed(3)).join()})`).join()});
  /** Seen from straight on, at so many metres along and up. */
  vec4 skin(vec2 metres, int kind) { return texture(skins, vec3(metres / SPAN[kind], float(kind))); }
  /** The same from whichever side it's facing. Gives back how it leans, in the world, and its lightness and height. */
  vec4 wrapped(vec3 p, vec3 n, int kind, out vec3 lean) {
    vec3 w = pow(abs(n), vec3(5.0));
    w /= w.x + w.y + w.z;
    vec4 a = skin(p.zy, kind), b = skin(p.xz, kind), c = skin(p.xy, kind);
    vec2 x = a.xy * 2.0 - 1.0, y = b.xy * 2.0 - 1.0, z = c.xy * 2.0 - 1.0;
    lean = vec3(0.0, x.y, x.x) * w.x + vec3(y.x, 0.0, y.y) * w.y + vec3(z.x, z.y, 0.0) * w.z;
    return a * w.x + b * w.y + c * w.z;
  }`;
export const skinUniforms = { skins };

interface Dress {
  /** One stuff for the whole thing, seen from all sides. Without it, every piece says for itself, the way Masonry has them do. */
  all?: StuffId;
  /** How strongly it shows. */
  much?: number;
  /** Whether moss grows on it. */
  moss?: number;
  /** How many times bigger than life, for things a long way off. */
  size?: number;
}

/** Gives a material a surface. In the plain picture it stays as it was. */
export function dress<M extends THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>(m: M, { all, much = 1, moss = 0.55, size = 1 }: Dress = {}): M {
  const before = m.onBeforeCompile.bind(m);
  const key = m.customProgramCacheKey.bind(m);
  // Unless it says otherwise, a material is told apart by what it does to its shader, and from here on they all do this.
  const own = m.onBeforeCompile.toString();
  const shiny = (m as THREE.MeshStandardMaterial).isMeshStandardMaterial;
  m.onBeforeCompile = (s, r) => {
    before(s, r);
    if (!airy.rich) return;
    s.uniforms.skins = skins;
    const pieces = all === undefined;
    s.vertexShader = `${pieces ? 'attribute vec2 lay; attribute float stuff; attribute vec4 edge; varying vec2 vLay; flat varying float vStuff; varying vec4 vEdge;' : ''} varying vec3 vSpot;\n${s.vertexShader}`
      .replace('#include <project_vertex>', `#include <project_vertex>\n vSpot = mvPosition.xyz * mat3(viewMatrix) + cameraPosition; ${pieces ? 'vLay = lay; vStuff = stuff; vEdge = edge;' : ''}`);
    s.fragmentShader = `${pieces ? 'varying vec2 vLay; flat varying float vStuff; varying vec4 vEdge;' : ''} varying vec3 vSpot;\n${SKINS}\n${s.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 sk = vec4(0.5); vec3 skLean = vec3(0.0); vec4 feel = vec4(0.0, 0.0, -1.0, 0.0); vec2 bevel = vec2(0.0); float skWorn = 0.0;
        vec3 skFace = normalize(cross(dFdx(vSpot), dFdy(vSpot)));
        ${pieces ? `
        int kind = int(vStuff + (vStuff < 0.0 ? -0.5 : 0.5));
        if (kind >= 0) {
          sk = textureGrad(skins, vec3(vLay / SPAN[kind], float(kind)), dFdx(vLay) / SPAN[kind], dFdy(vLay) / SPAN[kind]);
          feel = FEEL[kind];
        }
        if (vEdge.z > 0.0) {
          // Nothing anybody made has a perfectly sharp corner.
          float round_ = min(kind == 2 ? 0.014 : kind == 0 || kind == 1 ? 0.034 : 0.02, min(vEdge.z, vEdge.w) * 0.4);
          vec2 d = max(vEdge.zw - abs(vEdge.xy), 0.0) + (sk.a - 0.5) * round_ * 0.7;
          vec2 b = clamp(1.0 - d / round_, 0.0, 1.0);
          float clear = clamp(round_ / (fwidth(vEdge.x) + fwidth(vEdge.y)) * 0.7, 0.0, 1.0);
          bevel = sign(vEdge.xy) * b * b * clear;
          skWorn = max(b.x, b.y) * clear;
        }` : `
        const int kind = ${all};
        sk = wrapped(vSpot / ${size.toFixed(1)}, skFace, kind, skLean);
        feel = FEEL[kind];`}
        float skBroad = texture(skins, vec3((vSpot.xz + vSpot.y * 0.6) * 0.047, 1.0)).b * 0.6 + texture(skins, vec3((vSpot.zx + vSpot.y * 0.8) * 0.17, 3.0)).b * 0.4;
        diffuseColor.rgb *= mix(1.0, 0.3 + sk.b * 1.4, feel.y * ${much.toFixed(2)}) * (kind >= 0 ? 0.72 + skBroad * 0.6 : 1.0);
        // Hollows stay dark, whatever the light.
        diffuseColor.rgb *= mix(1.0, 0.55 + 0.45 * smoothstep(0.1, 0.55, sk.a), feel.x * 0.8 * ${much.toFixed(2)});
        if (kind == 0 || kind == 1 || kind == 2 || kind == 7 || kind == 17) diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.45 + 0.02, skWorn * 0.55 * smoothstep(0.35, 0.7, skBroad + sk.b * 0.3));
        if (kind == 3 || kind == 0 || kind == 17) {
          // Where the rain has run down.
          float run = texture(skins, vec3((vSpot.x + vSpot.z) * 0.31, vSpot.y * 0.028, 10.0)).b;
          diffuseColor.rgb *= 1.0 - smoothstep(0.42, 0.7, run) * 0.3 * (1.0 - abs(skFace.y));
        }
        float skMoss = ${moss.toFixed(2)} * float(kind == 0 || kind == 1 || kind == 7 || kind == 17) * smoothstep(0.3, 0.85, skFace.y) * smoothstep(0.42, 0.62, skBroad * 0.8 + sk.a * 0.25);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.105, 0.028) * (0.5 + sk.b), skMoss);
        float skWet = airy.wet * (0.35 + 0.65 * max(skFace.y, 0.0)) * float(kind >= 0)${size > 2 ? ' * 0.3' : ''};
        diffuseColor.rgb *= 1.0 - skWet * 0.4;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          ${pieces ? `
          vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
          vec2 s0 = dFdx(vLay), s1 = dFdy(vLay);
          vec3 p1 = cross(q1, normal), p0 = cross(normal, q0);
          vec3 T = p1 * s0.x + p0 * s1.x, B = p1 * s0.y + p0 * s1.y;
          float det = max(dot(T, T), dot(B, B));
          float k = det == 0.0 ? 0.0 : faceDirection * inversesqrt(det);
          vec2 l = (sk.xy * 2.0 - 1.0) * feel.x * ${(much * 0.95).toFixed(2)};
          normal = normalize(normal + (T * (l.x + bevel.x * 0.9) + B * (l.y + bevel.y * 0.9)) * k);` : `
          normal = normalize(normal + mat3(viewMatrix) * skLean * feel.x * ${(much * 0.95).toFixed(2)});`}
        }`);
    if (shiny) s.fragmentShader = s.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (feel.z > 0.0) roughnessFactor = clamp(feel.z + (0.5 - sk.b) * feel.w + skMoss * 0.3, 0.16, 1.0);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.42, skWet);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n if (kind == 4) metalnessFactor = max(metalnessFactor, 0.82 * smoothstep(0.2, 0.5, sk.b));');
  };
  m.customProgramCacheKey = () => `${key()} ${own} dressed ${airy.rich} ${all} ${much} ${moss} ${size}`;
  return m;
}

/** Colours that would be guessed wrong. */
const KNOWN = new Map<number, StuffId>([
  ...[0x34344e, 0xc98f4e, 0x7f4f3c, 0xa89a8c, 0x8d8078, 0x94877c, 0x5b5464, 0xb9ab9c, 0x2f2d38, 0x3a3640, 0x4a3530, 0x5a3c30, 0x5d5560, 0x26242d, 0x4a4a58, 0x8d8d9c, 0xe8b84f, 0x4c4048].map((c) => [c, Stuff.metal] as const),
  ...[0xcbb68c, 0xd8c9a4, 0xb7aa92, 0xe4d6b6, 0xa63c3c, 0x8a7a62, 0xe6d5ab].map((c) => [c, Stuff.cloth] as const),
  ...[0x86653f, 0xb08a52, 0x8a5f34, 0xa8763e].map((c) => [c, Stuff.wood] as const),
  ...[0x55632f, 0x65704a, 0x2a272e, 0x77727f].map((c) => [c, Stuff.rock] as const),
  ...[0x10182c, 0x1c1a26, 0x2c2a3a, 0xc0562e, 0xd9a03a, 0x7d8f3c, 0xd9534f, 0x6d8f3f, 0xc77fd0].map((c) => [c, Stuff.plain] as const),
  [0xd3c09c, Stuff.plaster], [0xcfa04c, Stuff.turf], [0x3d342f, Stuff.dirt],
]);
const hsl = { h: 0, s: 0, l: 0 };
const shade = new THREE.Color();
/** What something of this colour is likely to be made of. */
export function likely(color: THREE.ColorRepresentation): StuffId {
  const known = typeof color === 'number' ? KNOWN.get(color) : undefined;
  if (known !== undefined) return known;
  const c = shade.set(color);
  c.getHSL(hsl, THREE.SRGBColorSpace);
  const { h, s, l } = hsl;
  if (l < 0.27 && s < 0.26 && (h > 0.6 || s < 0.08)) return Stuff.metal;
  if (s < 0.17) return Stuff.stone;
  if (h > 0.02 && h < 0.13 && l < 0.54 && s < 0.5) return Stuff.wood;
  if (h > 0.18 && h < 0.4) return Stuff.turf;
  if (l > 0.6 && s < 0.62) return Stuff.plaster;
  if (h > 0.6 && h < 0.85 && s < 0.32) return Stuff.stone;
  return Stuff.cloth;
}
