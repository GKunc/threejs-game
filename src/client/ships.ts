import * as THREE from 'three';
import { BARGE, SKIFF } from '../solo/isles';
import { Masonry, at, lancetFrame, lancetShape } from './masonry';
import { PALETTE } from './palette';
import { dress } from './surface';

// Everything that was built to leave the ground, and the machines that looked after it. The people who made these
// also built the abbey, so a ship is a chapel lying on its keel: pointed at the front, ribbed, and hung with cloth.

export const HULL = 0xb9ab9c;
export const IRON = 0x34344e;
export const BRASS = 0xc98f4e;
const DECK = 0x94796a;

/** Lights itself a little, in its own colour. */
const selfLit = (m: THREE.MeshStandardMaterial, much: number) => {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * ${much.toFixed(2)};`);
  };
  m.customProgramCacheKey = () => `self-lit ${much}`;
  return m;
};
/** Sails, awnings and painted boards: nothing shines through them and nothing glints off them. */
export const canvas = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }), { moss: 0 });
/** What a sail looks like once it's been out in the weather. */
const faded = (color: THREE.ColorRepresentation, k = 0.4) => new THREE.Color(color).lerp(new THREE.Color(0xd8cbb2), k);
/** For living things with a light of their own. */
export const lush = selfLit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, flatShading: true }), 0.26);
/** Lamps and engines. Bright enough to bloom. */
export const lit = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
lit.color.setScalar(1.7);

/** One thing in three materials: what it's made of, its cloth, and what shines. */
export class Model {
  readonly body: Masonry;
  readonly cloth: Masonry;
  readonly light: Masonry;
  constructor(seed: number) {
    this.body = new Masonry(seed);
    this.cloth = new Masonry(seed + 1);
    this.light = new Masonry(seed + 2);
  }
}

const up = new THREE.Vector3(0, 1, 0);
/** A rod from one point to another. */
export function rod(from: [number, number, number], to: [number, number, number], r: number, r2 = r, sides = 6) {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const dir = b.clone().sub(a);
  const long = dir.length();
  return new THREE.CylinderGeometry(r2, r, long, r > 0.045 && sides > 4 ? Math.max(9, sides) : sides)
    .applyMatrix4(new THREE.Matrix4().compose(a.lerp(b, 0.5), new THREE.Quaternion().setFromUnitVectors(up, dir.normalize()), new THREE.Vector3(1, 1, 1)));
}

/** A slab with the outline of a lancet, lying flat: the stern at the origin, the point towards +z, its top at y = 0. */
const slab = (w: number, long: number, thick: number) =>
  new THREE.ExtrudeGeometry(lancetShape(w, long), { depth: thick, bevelEnabled: false, curveSegments: 8 }).rotateX(Math.PI / 2);
const sheet = (w: number, h: number) => new THREE.ShapeGeometry(lancetShape(w, h), 6);
/** A lamp in a bracket, for the side of a ship. */
const sidelight = (size: number) => new THREE.OctahedronGeometry(size).scale(1, 1.3, 0.7);
const nozzle = (r: number) => new THREE.LatheGeometry([[0.45, 0], [0.5, 0.35], [0.72, 0.8], [1, 1.3], [0.92, 1.3], [0.4, 0.4]].map(([x, y]) => new THREE.Vector2(x * r, y * r)), 14).rotateX(-Math.PI / 2);
const flame = (r: number) => new THREE.CircleGeometry(r * 0.78, 14).rotateY(Math.PI).translate(0, 0, -r * 0.95);
const ENGINE = 0xffb070;

/** Two or three people and a dog. Centred on the origin, keel down, facing +z. */
export function skiff(m: Model, hue: number, place = new THREE.Matrix4(), legs = true) {
  const { body, cloth, light } = m;
  const put = (g: THREE.BufferGeometry, color: THREE.ColorRepresentation, local = at(0, 0, 0)) => body.add(g, color, place.clone().multiply(local), 0, 0.06);
  const tint = PALETTE[hue].tint;
  const { long, deck } = SKIFF;
  put(slab(2.1, long, 0.22), HULL, at(0, deck, -long / 2));
  put(slab(1.96, long - 0.4, 0.34), new THREE.Color(tint).lerp(new THREE.Color(IRON), 0.55), at(0, deck - 0.22, -long / 2 + 0.1));
  put(slab(1.5, long - 1, 0.34), HULL, at(0, deck - 0.55, -long / 2 + 0.3));
  put(slab(0.6, long - 2, 0.3), IRON, at(0, deck - 0.88, -long / 2 + 0.7));
  if (legs) {
    for (const [x, z] of [[-0.55, -1.5], [0.55, -1.5], [0, 1.5]]) {
      put(rod([x * 0.7, 0.6, z], [x * 1.4, 0.05, z * 1.1], 0.07), IRON);
      put(new THREE.CylinderGeometry(0.2, 0.26, 0.1, 8), BRASS, at(x * 1.4, 0.05, z * 1.1));
    }
  }
  // Ribs over the cabin, with an awning stretched across them.
  for (const [z, w, h] of [[-0.75, 1.15, 0.9], [0.05, 1.1, 0.85], [0.85, 0.85, 0.62]]) put(lancetFrame(w, h, 0.07, 0.08), IRON, at(0, deck, z));
  cloth.add(new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), faded(tint, 0.7), place.clone().multiply(at(0, deck, 0.1, 0, 0, [0.58, 0.78, 1.25])), 0, 0.04);
  for (const s of [-1, 1]) {
    // Two tall fins at the stern, of painted board, to steer with.
    const fin = place.clone().multiply(at(s * 0.86, deck - 0.1, -2.05)).multiply(new THREE.Matrix4().makeRotationZ(-s * 0.42)).multiply(new THREE.Matrix4().makeRotationX(-0.28)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
    body.add(lancetFrame(0.86, 2.3, 0.09, 0.1), IRON, fin);
    cloth.add(sheet(0.86, 2.3), faded(tint, 0.18), fin, 0, 0.06);
    body.add(new THREE.BoxGeometry(0.05, 1.7, 0.07).translate(0, 0.85, 0), IRON, fin);
    put(nozzle(0.36), BRASS, at(s * 0.55, deck - 0.42, -long / 2 + 0.1));
    light.add(flame(0.36), ENGINE, place.clone().multiply(at(s * 0.55, deck - 0.42, -long / 2 + 0.1)));
  }
  light.add(new THREE.OctahedronGeometry(0.11), 0xfff0d0, place.clone().multiply(at(0, deck + 0.12, long / 2 - 0.35)));
}

/** A mail ship, twenty metres from the stern at the origin to the point. Her deck is flat, and at BARGE.deck. */
export function barge(m: Model, hue: number, place = new THREE.Matrix4()) {
  const { body, cloth, light } = m;
  const put = (g: THREE.BufferGeometry, color: THREE.ColorRepresentation, local = at(0, 0, 0)) => body.add(g, color, place.clone().multiply(local), 0, 0.06);
  const { long, beam, deck } = BARGE;
  const w = beam * 2;
  const tint = new THREE.Color(PALETTE[hue].tint);
  put(slab(w, long, 0.2), IRON, at(0, deck - 0.03, 0));
  // Planks, each a slightly different brown.
  const half = (z: number) => (z < 14 ? beam - 0.1 : Math.max(0, (beam - 0.1) * Math.sqrt(1 - ((z - 14) / 5.7) ** 2)));
  for (let z = 0.35; z < long - 0.9; z += 0.62) put(new THREE.BoxGeometry(half(z + 0.3) * 2, 0.06, 0.58), DECK, at(0, deck - 0.03, z + 0.3));
  put(slab(w + 0.12, long + 0.1, 0.95), HULL, at(0, deck - 0.23, 0));
  put(slab(w - 0.5, long - 1, 0.9), tint.clone().lerp(new THREE.Color(IRON), 0.6), at(0, deck - 1.18, 0.2));
  put(slab(w - 1.8, long - 3, 0.75), HULL, at(0, deck - 2.08, 0.6));
  put(slab(1.7, long - 6, 0.5), IRON, at(0, deck - 2.8, 1.4));
  for (let z = 0.8; z < 15.5; z += 1.5) {
    for (const s of [-1, 1]) {
      put(new THREE.BoxGeometry(0.2, 1.15, 0.24), IRON, at(s * (beam + 0.08), deck - 0.65, z));
      put(new THREE.BoxGeometry(0.18, 0.95, 0.22), IRON, at(s * (beam - 0.22), deck - 1.65, z));
      if (Math.round(z / 1.5) % 2) light.add(sidelight(0.13), 0xffd08a, place.clone().multiply(at(s * (beam + 0.16), deck - 0.75, z + 0.75, (s * Math.PI) / 2)));
    }
  }
  for (const s of [-1, 1]) put(new THREE.BoxGeometry(0.16, 0.2, 14.6), HULL, at(s * (beam - 0.06), deck + 0.08, 7.3));
  // The house at the stern, where somebody would steer from.
  put(new THREE.CylinderGeometry(1.6, 1.72, 2.6, 8), HULL, at(0, deck + 1.3, 2.6, Math.PI / 8));
  put(new THREE.CylinderGeometry(1.82, 1.82, 0.18, 8), IRON, at(0, deck + 2.65, 2.6, Math.PI / 8));
  put(new THREE.CylinderGeometry(0.1, 1.75, 1.5, 8), tint.clone().lerp(new THREE.Color(IRON), 0.45), at(0, deck + 3.45, 2.6, Math.PI / 8));
  for (let n = 0; n < 8; n++) {
    const a = (n / 8) * Math.PI * 2;
    // Shutters all round, and a lamp over every other one.
    const side = at(Math.sin(a) * 1.6, deck + 0.75, 2.6 + Math.cos(a) * 1.6, a);
    put(new THREE.BoxGeometry(0.7, 1.2, 0.08).translate(0, 0.55, 0), n % 2 ? 0x6b5648 : tint.clone().lerp(new THREE.Color(IRON), 0.35), side);
    for (const y of [0.2, 0.55, 0.9]) put(new THREE.BoxGeometry(0.6, 0.05, 0.14).translate(0, y, 0), IRON, side);
    if (n % 2) light.add(sidelight(0.12), 0xffd08a, place.clone().multiply(side).multiply(at(0, 1.5, 0.14)));
  }
  // Sails: five tall cloths to a side, spread like a hand, with battens to hold them flat.
  const colors = [tint, new THREE.Color(PALETTE[(hue + 1) % 6].tint), tint, new THREE.Color(PALETTE[5].tint), tint];
  for (const s of [-1, 1]) {
    const root = place.clone().multiply(at(s * (beam - 0.25), deck, 5.2)).multiply(new THREE.Matrix4().makeRotationZ(-s * 0.5));
    for (let n = 0; n < 5; n++) {
      const ray = root.clone().multiply(new THREE.Matrix4().makeRotationX(0.3 - n * 0.37)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(at(0, 0.9, 0));
      const tall = [6.4, 8, 8.6, 7.6, 5.8][n];
      body.add(rod([0, 0, 0.05], [0, tall, 0.05], 0.07, 0.03), DECK, ray);
      for (const k of [0.24, 0.42, 0.6]) body.add(rod([-0.86, tall * k - 0.1, 0.05], [0.86, tall * k + 0.1, 0.05], 0.03), DECK, ray);
      cloth.add(sheet(1.9, tall), faded(colors[n], n % 2 ? 0.75 : 0.3), ray, 0, 0.05);
      body.add(rod([0, -0.9, 0], [0, 0.1, 0], 0.14, 0.1), BRASS, ray);
    }
    put(nozzle(0.95), BRASS, at(s * 1.35, deck - 1.25, 0.15));
    light.add(flame(0.95), ENGINE, place.clone().multiply(at(s * 1.35, deck - 1.25, 0.15)));
  }
  put(rod([0, deck, long - 1.6], [0, deck + 1.7, long - 1.1], 0.07), IRON);
  light.add(new THREE.OctahedronGeometry(0.24), 0xffe2b0, place.clone().multiply(at(0, deck + 1.85, long - 1.05)));
}

/**
 * One of the great ships, a cathedral with another hung underneath it. A hundred and thirty metres, and only ever
 * seen from a long way off, so it's all outline.
 */
export function greatShip(m: Model) {
  const { body, light } = m;
  const stone = 0x8d84a6;
  const dark = 0x6a6288;
  const nave = (w: number, h: number, long: number) => new THREE.ExtrudeGeometry(lancetShape(w, h), { depth: long, bevelEnabled: false, curveSegments: 6 });
  body.add(nave(15, 24, 96), stone, at(0, 0, -48), 0, 0.03);
  body.add(nave(11, 17, 84), dark, at(0, 0.5, -42, 0, 0, [1, -1, 1]), 0, 0.03);
  body.add(slab(24, 122, 3), dark, at(0, 1.5, -52));
  // Ribs that stand clear of the walls, the way buttresses do.
  for (let n = 0; n < 9; n++) body.add(lancetFrame(23 - Math.abs(n - 3) * 0.8, 27 - Math.abs(n - 3) * 1.2, 1, 1.3), stone, at(0, 0, -44 + n * 10));
  const spire = (x: number, z: number, w: number, h: number, flip = 1) => {
    body.add(new THREE.CylinderGeometry(w * 0.82, w, h, 6), stone, at(x, flip * h * 0.5, z));
    body.add(new THREE.CylinderGeometry(0.05, w, h * 0.85, 6), dark, at(x, flip * h * 1.42, z, 0, flip < 0 ? Math.PI : 0));
  };
  for (const s of [-1, 1]) {
    spire(s * 9.5, 40, 3.4, 27);
    spire(s * 10.5, -40, 2.8, 20);
    spire(s * 7, 6, 1.8, 19);
    spire(s * 7.5, 20, 2, 13, -1);
    spire(s * 6.5, -28, 2.2, 17, -1);
    for (let n = 0; n < 16; n++) for (const y of [6, 12]) light.add(sidelight(0.8), 0xffcf90, at(s * (y > 8 ? 7.15 : 7.6), y, -42 + n * 5.6, (s * Math.PI) / 2));
    body.add(nozzle(4.2), dark, at(s * 5, 6, -48));
    light.add(flame(4.2), 0xff9a60, at(s * 5, 6, -48));
  }
  spire(0, -8, 3.2, 34);
  spire(0, -4, 3.4, 26, -1);
  // A great lamp at the bow, in a ring of iron.
  light.add(new THREE.OctahedronGeometry(2), 0xffb98a, at(0, 10, 50));
  body.add(new THREE.TorusGeometry(3.6, 0.5, 6, 20), dark, at(0, 10, 49.4));
}

/** One of the Hours: a clock case that learned to walk, with a lamp for an eye and its own lantern to see by. */
export function hour(m: Model, hue: number, place = new THREE.Matrix4(), asleep = false) {
  const { body, light } = m;
  const put = (g: THREE.BufferGeometry, color: THREE.ColorRepresentation, local = at(0, 0, 0)) => body.add(g, color, place.clone().multiply(local), 0, 0.05);
  const enamel = asleep ? 0xb79a78 : 0xe0d3bd;
  const tint = new THREE.Color(PALETTE[hue].tint);
  put(new THREE.ExtrudeGeometry(lancetShape(0.84, 1.3), { depth: 0.46, bevelEnabled: false, curveSegments: 7 }), enamel, at(0, 0.72, -0.23));
  put(lancetFrame(0.82, 1.27, 0.08, 0.58), asleep ? 0x6b5a50 : IRON, at(0, 0.7, 0));
  put(new THREE.BoxGeometry(1.06, 0.1, 0.66), BRASS, at(0, 0.7, 0));
  // The painted band is what tells them apart.
  put(new THREE.BoxGeometry(0.86, 0.12, 0.48), tint.clone().lerp(new THREE.Color(0x202038), asleep ? 0.6 : 0.15), at(0, 0.9, 0));
  put(new THREE.TorusGeometry(0.22, 0.045, 6, 18), BRASS, at(0, 1.42, 0.25));
  const eye = asleep ? tint.clone().multiplyScalar(0.22) : tint.clone().lerp(new THREE.Color(0xffffff), 0.3);
  light.add(new THREE.CircleGeometry(0.19, 18), eye, place.clone().multiply(at(0, 1.42, 0.255)));
  for (const turn of [0.5, 2.1]) put(new THREE.BoxGeometry(0.025, 0.4, 0.03), IRON, at(0, 1.42, 0.27).multiply(new THREE.Matrix4().makeRotationZ(turn)));
  for (const y of [1.02, 1.08, 1.14]) put(new THREE.BoxGeometry(0.34, 0.022, 0.03), IRON, at(0, y, 0.245));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      put(rod([sx * 0.3, 0.72, sz * 0.18], [sx * 0.66, 0.56, sz * 0.42], 0.06, 0.05), IRON);
      put(rod([sx * 0.66, 0.58, sz * 0.42], [sx * 0.58, 0.02, sz * 0.52], 0.055, 0.035), BRASS);
      put(new THREE.IcosahedronGeometry(0.085, 0), IRON, at(sx * 0.66, 0.57, sz * 0.42));
      put(new THREE.CylinderGeometry(0.07, 0.1, 0.05, 7), IRON, at(sx * 0.58, 0.025, sz * 0.52));
    }
    // Hands folded in front, as they were taught.
    put(rod([sx * 0.47, 1.3, 0], [sx * 0.6, 1.02, 0.14], 0.045), IRON);
    put(rod([sx * 0.6, 1.02, 0.14], [sx * 0.1, 0.92, 0.42], 0.035), BRASS);
  }
  const crook: Array<[number, number, number]> = [[0, 1.6, -0.24], [0, 2.25, -0.4], [0, 2.52, -0.2], [0, 2.56, 0.14], [0, 2.42, 0.38]];
  for (let n = 1; n < crook.length; n++) put(rod(crook[n - 1], crook[n], 0.035), IRON);
  put(rod([0, 2.42, 0.38], [0, 2.24, 0.38], 0.01), IRON);
  put(new THREE.CylinderGeometry(0.02, 0.12, 0.1, 6), BRASS, at(0, 2.2, 0.38));
  put(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 6), BRASS, at(0, 1.94, 0.38));
  light.add(new THREE.CylinderGeometry(0.075, 0.075, 0.2, 6), asleep ? 0x2a2018 : 0xffd08a, place.clone().multiply(at(0, 2.05, 0.38)));
}

/** A lantern that got tired of waiting to be carried. */
export function lampling(m: Model) {
  m.body.add(new THREE.CylinderGeometry(0.03, 0.2, 0.16, 6), BRASS, at(0, 0.26, 0));
  m.body.add(new THREE.CylinderGeometry(0.16, 0.12, 0.06, 6), IRON, at(0, -0.17, 0));
  for (let n = 0; n < 3; n++) {
    const a = (n / 3) * Math.PI * 2;
    m.body.add(rod([Math.cos(a) * 0.15, -0.15, Math.sin(a) * 0.15], [Math.cos(a) * 0.17, 0.2, Math.sin(a) * 0.17], 0.015, 0.015, 4), IRON);
    m.body.add(lancetFrame(0.12, 0.36, 0.02, 0.02), IRON, at(Math.cos(a) * 0.27, -0.05, Math.sin(a) * 0.27, -a, 0, 1, -0.5));
  }
  m.body.add(rod([0, -0.2, 0], [0, -0.52, 0], 0.012, 0.012, 4), IRON);
  m.body.add(new THREE.OctahedronGeometry(0.05), BRASS, at(0, -0.56, 0));
  m.light.add(new THREE.CylinderGeometry(0.12, 0.1, 0.32, 6), 0xffd08a, at(0, 0.02, 0));
}
