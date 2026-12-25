import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { makePiece } from '../src/client/human';
import { detail, farOf, joined, skinned } from '../src/client/sdf';
import { fromShelf } from '../src/client/shelf';

/** A row of triangles, one after the other from `x` on, with a point at the end that none of them uses. */
const row = (x: number, n: number) => {
  const pos = Array.from({ length: n }, (_, i) => [x + i, 0, 0, x + i + 1, 0, 0, x + i, 1, 0]).flat();
  const points = n * 3 + 1;
  const all = (v: number[]) => Array.from({ length: points }, () => v).flat();
  return skinned([...pos, 99, 99, 99], null, all([x, 0, 0]), all([1, 0, 0, 0]), all([1, 0, 0, 0]), Array.from({ length: n * 3 }, (_, i) => i));
};
/** The corners of every triangle, and what it's a part of. */
const corners = (g: THREE.BufferGeometry) => Array.from(g.index!.array, (v) => [g.attributes.position.getX(v), g.attributes.position.getY(v), g.attributes.color.getX(v), g.attributes.part.getX(v)]);

describe('several shapes in one', () => {
  it('have the same triangles in the same order, and know whose they are', () => {
    const g = joined([row(0, 2), row(10, 1), row(20, 3)], 2);
    expect(corners(g)).toEqual([[0, 2], [10, 1], [20, 3]].flatMap(([x, n], part) => Array.from({ length: n }, (_, i) => [[x + i, 0, x, part], [x + i + 1, 0, x, part], [x + i, 1, x, part]]).flat()));
    expect(g.attributes.position.count).toBe(18);
  });

  it('throw the shadow of the first few', () => {
    const g = joined([row(0, 2), row(10, 1), row(20, 3)], 2);
    expect(g.groups).toEqual([{ start: 0, count: 9, materialIndex: 0 }]);
  });

  it('are what everybody wears, but for the buckle from far off', () => {
    detail.coarseness = 1.6;
    makePiece('robe');
    const near = fromShelf<THREE.BufferGeometry>('robe')!, far = farOf(near)!;
    const parts = (g: THREE.BufferGeometry) => [...new Set(Array.from(g.index!.array, (v) => g.attributes.part.getX(v)))];
    expect([parts(near), parts(far)]).toEqual([[0, 1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4, 5]]);
    expect(far.index!.count).toBeLessThan(near.index!.count / 2);
    // Tunic, trousers and boots, and nothing that comes after them.
    for (const g of [near, far]) {
      const [{ count }] = g.groups;
      expect([g.attributes.part.getX(g.index!.getX(count - 1)), g.attributes.part.getX(g.index!.getX(count))]).toEqual([2, 3]);
    }
  });
});
