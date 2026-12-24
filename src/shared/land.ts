import * as C from './config';

/**
 * Something solid: a line from a to b, `r` thick all round, standing between two heights.
 * A pillar is a line with no length.
 */
export interface Solid {
  ax: number; az: number; bx: number; bz: number;
  r: number; bottom: number; top: number;
  /** Lets through whoever is in the middle of a dash. */
  veil?: boolean;
  /** Broken down or opened: no longer in the way. */
  gone?: boolean;
  /** Too thin to hide anybody, so the camera looks past it. */
  slim?: boolean;
}
export interface Circle { x: number; z: number; r: number }

/** The ground a fight happens on. The rules ask it where people can stand and what stops them. */
export interface Land {
  /** How far up a step, or down a slope, feet follow the ground without leaving it. */
  readonly step: number;
  readonly snap: number;
  /** Solids that might touch somebody here. */
  near(x: number, z: number): readonly Solid[];
  /** Height of the highest floor under a point that somebody at `fromY` could be standing on, or -Infinity over a drop. */
  groundAt(x: number, z: number, fromY: number): number;
  /** The rock a point is inside of, for someone who has gone over the edge: they belong outside it. */
  rockAt(x: number, z: number, y: number): Circle | undefined;
  /** Whether warm air rises here, for anybody gliding. */
  liftAt(x: number, z: number, y: number): boolean;
  /** Whether a point is inside stone or under the floor, with `margin` to spare. */
  blocked(x: number, y: number, z: number, margin: number): boolean;
  /** Keeps somebody who has just moved from (x, z) inside the world and off slopes nobody could climb. */
  hold?(p: { x: number; y: number; z: number; vx: number; vz: number }, x: number, z: number): void;
  /** What's left of your speed here: less than 1 in water. */
  wade?(x: number, z: number, y: number): number;
}

/** Tall enough to bump into things from here up. */
const BODY = 1.7;

/** Distance from a point to a solid's middle line, leaving the nearest point of that line in `near`. */
export const near = { x: 0, z: 0 };
export function distanceTo(s: Solid, x: number, z: number) {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const long = dx * dx + dz * dz;
  const t = long === 0 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / long));
  near.x = s.ax + dx * t;
  near.z = s.az + dz * t;
  return Math.hypot(x - near.x, z - near.z);
}

/** Whether a solid stops somebody whose feet are at `y`. Low enough things are stepped onto instead. */
export const inTheWay = (s: Solid, y: number) => !s.gone && y < s.top - 0.35 && y >= s.bottom - BODY;
export const inSolid = (s: Solid, x: number, y: number, z: number, margin: number) =>
  !s.gone && !s.veil && y < s.top + margin && y > s.bottom - margin && distanceTo(s, x, z) < s.r + margin;

export const pillar = (x: number, z: number, r: number, bottom: number, top: number): Solid =>
  ({ ax: x, az: z, bx: x, bz: z, r, bottom, top });

const SOLIDS = C.OBSTACLES.map((o) => pillar(o.x, o.z, o.r, -0.3, o.top));
const R = C.ARENA_RADIUS;
const ROCK: Circle = { x: 0, z: 0, r: R };

/** The glass-floored abbey: one round floor over a long drop. */
export const ARENA: Land = {
  step: 0.5,
  snap: 0,
  near: () => SOLIDS,
  groundAt(x, z, fromY) {
    let h = x * x + z * z <= R * R ? 0 : -Infinity;
    for (const s of SOLIDS) {
      if (s.top > h && fromY >= s.top - 0.35 && (x - s.ax) ** 2 + (z - s.az) ** 2 <= s.r * s.r) h = s.top;
    }
    return h;
  },
  rockAt: (_x, _z, y) => (y < -0.5 ? ROCK : undefined),
  liftAt: () => false,
  blocked: (x, y, z, margin) => SOLIDS.some((s) => inSolid(s, x, y, z, margin)) || (y < margin && Math.hypot(x, z) < R),
};
