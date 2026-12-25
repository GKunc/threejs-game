import * as THREE from 'three';
import { Vale } from '../vale/land';
import { farOf, roughly } from './sdf';

/*
 * Shapes don't survive the way from one thread to another: only plain numbers do. So they're taken apart on one side and put
 * together on the other. What was shared before is shared again afterwards.
 */

interface PackedAttribute { array: THREE.TypedArray; size: number; normalized: boolean }
interface PackedShape { attributes: Array<[name: string, attribute: number]>; index: number; shades?: number; sphere?: [x: number, y: number, z: number, r: number]; far: number }
export interface Crate { attributes: PackedAttribute[]; shapes: PackedShape[]; things: Array<[name: string, thing: unknown]> }

/** Marks what was something better than a plain object. */
const KIND = '$';
const isPlain = (v: object) => Object.getPrototypeOf(v) === Object.prototype;

/** Packs whatever can be packed. Anything else is left out, and gets made where it's needed. */
export function pack(things: Iterable<[string, unknown]>): { crate: Crate; transfer: ArrayBuffer[] } {
  const crate: Crate = { attributes: [], shapes: [], things: [] };
  const transfer: ArrayBuffer[] = [];
  const known = new Map<object, number>();
  /** A copy, because sending the real one would take it away from this side. */
  const copy = (array: THREE.TypedArray) => {
    const c = array.slice() as THREE.TypedArray;
    transfer.push(c.buffer as ArrayBuffer);
    return c;
  };
  const attribute = (a: THREE.BufferAttribute) => {
    if (!known.has(a)) known.set(a, crate.attributes.push({ array: copy(a.array), size: a.itemSize, normalized: a.normalized }) - 1);
    return known.get(a)!;
  };
  const shape = (g: THREE.BufferGeometry): number => {
    if (known.has(g)) return known.get(g)!;
    const packed: PackedShape = { attributes: Object.entries(g.attributes).map(([name, a]) => [name, attribute(a as THREE.BufferAttribute)]), index: g.index ? attribute(g.index) : -1, shades: g.attributes.part && g.groups[0].count, far: -1 };
    known.set(g, crate.shapes.push(packed) - 1);
    // The first time something's drawn somebody has to know how big it is. That may as well be worked out here.
    if (!g.boundingSphere) g.computeBoundingSphere();
    const { center: c, radius } = g.boundingSphere!;
    packed.sphere = [c.x, c.y, c.z, radius];
    const far = farOf(g);
    if (far) packed.far = shape(far);
    return known.get(g)!;
  };
  const wrap = (v: unknown): unknown => {
    if (typeof v === 'function') throw new Error('Nobody can pack that');
    if (typeof v !== 'object' || v === null) return v;
    if (v instanceof THREE.BufferGeometry) return { [KIND]: 'shape', at: shape(v) };
    if (v instanceof THREE.Matrix4) return { [KIND]: 'matrix', of: v.elements };
    if (v instanceof THREE.Vector3) return { [KIND]: 'vector', of: [v.x, v.y, v.z] };
    // The browser copies the whole land by itself, and it keeps hold of which of its solids are the same one.
    if (v instanceof Vale) return { [KIND]: 'vale', of: { ...v } };
    if (ArrayBuffer.isView(v)) return copy(v as THREE.TypedArray);
    if (Array.isArray(v)) return v.map(wrap);
    if (v instanceof Map) return { [KIND]: 'map', of: [...v].map(([k, w]) => [k, wrap(w)]) };
    if (!isPlain(v)) throw new Error('Nobody can pack that');
    return Object.fromEntries(Object.entries(v).map(([k, w]) => [k, wrap(w)]));
  };
  for (const [name, thing] of things) {
    try { crate.things.push([name, wrap(thing)]); } catch { /* It'll be made on the other side. */ }
  }
  return { crate, transfer };
}

export function unpack({ attributes, shapes, things }: Crate): Array<[name: string, thing: unknown]> {
  const numbers = attributes.map((a) => new THREE.BufferAttribute(a.array, a.size, a.normalized));
  const made = shapes.map((s) => {
    const g = new THREE.BufferGeometry();
    for (const [name, at] of s.attributes) g.setAttribute(name, numbers[at]);
    if (s.index >= 0) g.setIndex(numbers[s.index]);
    if (s.shades) g.addGroup(0, s.shades);
    if (s.sphere) g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...s.sphere.slice(0, 3)), s.sphere[3]);
    return g;
  });
  shapes.forEach((s, i) => { if (s.far >= 0) roughly(made[i], made[s.far]); });
  const open = (v: unknown): unknown => {
    if (typeof v !== 'object' || v === null || ArrayBuffer.isView(v)) return v;
    if (Array.isArray(v)) return v.map(open);
    const o = v as Record<string, unknown>;
    switch (o[KIND]) {
      case 'shape': return made[o.at as number];
      case 'matrix': return new THREE.Matrix4().fromArray(o.of as number[]);
      case 'vector': return new THREE.Vector3(...(o.of as [number, number, number]));
      case 'vale': return Object.assign(Object.create(Vale.prototype) as Vale, o.of);
      case 'map': return new Map((o.of as Array<[unknown, unknown]>).map(([k, w]) => [k, open(w)]));
      default: return Object.fromEntries(Object.entries(o).map(([k, w]) => [k, open(w)]));
    }
  };
  return things.map(([name, thing]) => [name, open(thing)]);
}
