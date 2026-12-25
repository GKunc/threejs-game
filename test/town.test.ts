import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { pack, unpack } from '../src/client/crate';
import { SEA, heightAt, streetsOf } from '../src/client/town/build';
import { ARENA_RADIUS as R, OBSTACLES, PLINTHS } from '../src/shared/config';
import { ARENA } from '../src/shared/land';

const town = streetsOf();
/** Every corner of every triangle, and the middle of it. */
function* points(g: THREE.BufferGeometry) {
  const p = g.attributes.position;
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const n = g.index?.count ?? p.count;
  for (let i = 0; i < n; i += 3) {
    v.forEach((w, k) => w.fromBufferAttribute(p, g.index?.getX(i + k) ?? i + k));
    yield* v;
    yield v[0].clone().add(v[1]).add(v[2]).divideScalar(3);
  }
}

describe('the old town', () => {
  it('has nothing standing where the rules say you can walk', () => {
    const wrong: string[] = [];
    for (const g of [town.near, ...town.bowl, ...town.blocks]) for (const p of points(g)) {
      if (Math.hypot(p.x, p.z) > R - 0.1 || p.y < 0.05 || p.y > 4) continue;
      if (OBSTACLES.some((o) => p.y <= o.top + 0.02 && Math.hypot(p.x - o.x, p.z - o.z) < o.r + 0.25)) continue;
      wrong.push([p.x, p.y, p.z].map((n) => n.toFixed(2)).join());
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it('has something to see wherever the rules say you would bump into it', () => {
    const near = [...points(town.near)];
    for (const o of OBSTACLES) {
      const own = near.filter((p) => p.y > 0.05 && Math.hypot(p.x - o.x, p.z - o.z) < o.r + 0.25);
      const wide = Math.max(...own.filter((p) => p.y < 1.4).map((p) => Math.hypot(p.x - o.x, p.z - o.z)));
      expect(wide).toBeGreaterThan(o.r - 0.12);
    }
    // You stand on the drums, and not in them or over them.
    for (const o of PLINTHS) {
      expect(ARENA.groundAt(o.x, o.z, 2)).toBe(o.top);
      expect(Math.max(...near.filter((p) => Math.hypot(p.x - o.x, p.z - o.z) < o.r).map((p) => p.y))).toBeCloseTo(o.top, 2);
    }
  });

  it('leaves water all round for people to fall into', () => {
    for (const g of [...town.bowl, ...town.blocks]) for (const p of points(g)) {
      if (Math.hypot(p.x, p.z) < R + 10) throw new Error(`something stands at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
    }
    // Whoever goes over goes straight down, so nothing may stick out of the bastion.
    for (const p of points(town.near)) if (p.y < -1) expect(Math.hypot(p.x, p.z)).toBeLessThan(R + 0.6);
  });

  it('pours its water into the harbour', () => {
    expect(town.falls).toHaveLength(4);
    for (const f of town.falls) {
      const out = 0.42 * Math.sqrt(f.y - SEA) + 0.35;
      const [x, z] = [f.x + Math.sin(f.turn) * out, f.z + Math.cos(f.turn) * out];
      expect(Math.hypot(x, z)).toBeGreaterThan(R + 8);
      expect(Math.hypot(x, z)).toBeLessThan(Math.hypot(f.x, f.z));
    }
    for (const b of town.boats) expect(heightAt(b.x, b.z)).toBeLessThan(SEA - 1);
  });

  it('gets here in one piece from another thread', () => {
    const { crate } = pack([['town', town]]);
    const [[name, there]] = unpack(structuredClone(crate));
    expect(name).toBe('town');
    const twin = there as typeof town;
    expect(twin.falls).toEqual(town.falls);
    expect(twin.blocks.map((g) => g.attributes.position.count)).toEqual(town.blocks.map((g) => g.attributes.position.count));
    expect(twin.near.attributes.stuff.array).toEqual(town.near.attributes.stuff.array);
  });
});
