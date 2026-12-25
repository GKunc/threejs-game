import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { type Crate, pack, unpack } from '../src/client/crate';
import { PACKED } from '../src/client/faces';
import { knowFaces } from '../src/client/heads';
import { makePiece } from '../src/client/human';
import { detail, farOf, roughly } from '../src/client/sdf';
import { wholeShelf } from '../src/client/shelf';
import { bodyOf } from '../src/client/vale/creature';
import { groundShapes } from '../src/client/vale/ground';
import { cragShapes } from '../src/client/vale/undergrowth';
import { woodShapes } from '../src/client/vale/woods';
import { yardOf } from '../src/client/vale/works';
import { land } from './begin';

/** There and back, the way a browser would take it. */
const posted = (things: Array<[string, unknown]>) => {
  const { crate, transfer } = pack(things);
  return new Map(unpack(structuredClone(crate, { transfer }) as Crate));
};
/** Every shape anywhere inside something, in order. */
function shapesIn(thing: unknown, seen = new Set<unknown>()): THREE.BufferGeometry[] {
  if (typeof thing !== 'object' || thing === null || seen.has(thing) || ArrayBuffer.isView(thing)) return [];
  seen.add(thing);
  if (thing instanceof THREE.BufferGeometry) return [thing];
  return (thing instanceof Map ? [...thing.values()] : Object.values(thing)).flatMap((v) => shapesIn(v, seen));
}
const numbers = (g: THREE.BufferGeometry) => Object.fromEntries([...Object.entries(g.attributes), ['index', g.index] as const].map(([k, a]) => [k, a && [a.array.constructor.name, a.itemSize, a.normalized, a.count]]));
/** Comparing a million numbers one by one takes the test runner a good while. */
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (n: number, i) => Object.is(n, b[i]));

describe('what comes back from another thread', () => {
  it('is the same as what was sent', () => {
    detail.coarseness = 1.6;
    knowFaces(PACKED);
    groundShapes(land);
    yardOf(land);
    cragShapes(land);
    woodShapes();
    bodyOf('sheep');
    for (const p of ['robe', 'hand-fist', 'hand-fist+', 'head0']) makePiece(p);
    const all = [...wholeShelf()], got = posted(all);
    // How a quilt is cut is a rule and not a shape, so that stays behind.
    const sent = all.filter(([name]) => !name.startsWith('cut '));
    expect([...got.keys()]).toEqual(sent.map(([name]) => name));
    // The other hand comes along.
    expect(got.has('left-fistfalse') && got.has('left-fisttrue')).toBe(true);
    for (const [name, thing] of sent) {
      const [before, after] = [shapesIn(thing), shapesIn(got.get(name))];
      expect(after.length, name).toBe(before.length);
      before.forEach((g, i) => {
        for (const [a, b] of [[g, after[i]], [farOf(g), farOf(after[i])]]) {
          expect(!b, `${name} from far away`).toBe(!a);
          if (!a || !b) continue;
          expect(numbers(b), name).toEqual(numbers(a));
          for (const k in a.attributes) expect(same(a.attributes[k].array, b.attributes[k].array), `${name} ${k}`).toBe(true);
          if (a.index) expect(same(a.index.array, b.index!.array), `${name} index`).toBe(true);
          a.computeBoundingSphere();
          expect(b.boundingSphere).toEqual(a.boundingSphere);
          expect(b.groups).toEqual(a.groups);
        }
      });
    }
  });

  it('still knows its way round the land', () => {
    const there = posted([['land', land]]).get('land') as typeof land;
    for (let i = 0; i < 400; i++) {
      const [x, z] = [Math.sin(i * 12.9) * 150, Math.cos(i * 78.2) * 150];
      expect(there.floor(x, z)).toBe(land.floor(x, z));
      expect(there.groundAt(x, z, 40)).toBe(land.groundAt(x, z, 40));
      expect(there.blocked(x, land.floor(x, z) + 1, z, 0.4)).toBe(land.blocked(x, land.floor(x, z) + 1, z, 0.4));
    }
  });

  it('shares what was shared', () => {
    const a = new THREE.BoxGeometry(), b = new THREE.SphereGeometry();
    b.setAttribute('color', a.getAttribute('position'));
    roughly(a, b);
    const { one, two } = posted([['both', { one: [a, b], two: new Map([['a', a]]) }]]).get('both') as { one: THREE.BufferGeometry[]; two: Map<string, THREE.BufferGeometry> };
    expect(two.get('a')).toBe(one[0]);
    expect(farOf(one[0])).toBe(one[1]);
    expect(one[1].attributes.color).toBe(one[0].attributes.position);
    // What was sent is still whole on the side that sent it.
    expect(a.attributes.position.array.length).toBe(72);
  });

  it('leaves out what nobody can pack', () => {
    const got = posted([['light', new THREE.PointLight()], ['rule', { how: () => 1 }], ['number', 4], ['place', new THREE.Vector3(1, 2, 3)]]);
    expect([...got]).toEqual([['number', 4], ['place', new THREE.Vector3(1, 2, 3)]]);
  });
});
