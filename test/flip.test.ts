import { describe, expect, it } from 'vitest';
import { Flip } from '../src/client/flip';
import { TICK_RATE } from '../src/shared/config';
import { Action, Key, isGliding, newPlayer, stepPlayer } from '../src/shared/player';

/** Jumps, jumps again after so many ticks, and says how it looked in every picture until some time after landing. */
function leap({ keys = 0, again = 12, attackAt = Infinity, frames = 2 } = {}) {
  const [p, flip] = [newPlayer(1), new Flip()];
  p.x = 3;
  p.z = 3;
  const seen: Array<{ t: number; turn: number; tuck: number; grounded: number; hitting: boolean }> = [];
  let left = -1;
  for (let tick = 0; tick < 70; tick++) {
    const jump = tick === 1 || tick === again ? Key.Jump : 0;
    stepPlayer(p, { keys: keys | jump | (tick === attackAt ? Key.Attack : 0), yaw: 0, pitch: 0 });
    if (p.leaps && left < 0) left = tick;
    // Facing the way nought does, right is +x and forward is -z.
    for (let i = 0; i < frames; i++) {
      flip.update(1 / TICK_RATE / frames, p, p.vx, -p.vz, p.action !== Action.None || p.guardT > 0 || isGliding(p));
      seen.push({ t: left < 0 ? -1 : (tick - left + (i + 1) / frames) / TICK_RATE, turn: flip.turn, tuck: flip.tuck, grounded: p.grounded, hitting: p.action === Action.Swing1 && p.actionT >= 4 });
    }
  }
  return { seen, flip };
}

describe('the somersault', () => {
  it('goes round once in a leap, and is over before the landing', () => {
    const { seen } = leap();
    const flips = seen.filter((s) => s.turn > 0);
    expect(flips.length).toBeGreaterThan(20);
    for (let i = 1; i < flips.length; i++) expect(flips[i].turn).toBeGreaterThan(flips[i - 1].turn);
    expect(flips.at(-1)!.turn).toBeGreaterThan(0.95);
    expect(flips.some((s) => s.grounded)).toBe(false);
    expect(Math.max(...flips.map((s) => s.tuck))).toBeGreaterThan(0.95);
    expect(seen.at(-1)).toMatchObject({ turn: 0, tuck: 0, grounded: 1 });
  });

  it('is not for an ordinary jump', () => {
    expect(leap({ again: Infinity }).seen.every((s) => s.turn === 0 && s.tuck === 0)).toBe(true);
  });

  it('goes the way they were going', () => {
    const axis = (keys: number) => leap({ keys }).flip.axis;
    expect(axis(0)).toEqual({ x: -1, z: 0 });
    expect(axis(Key.Forward).x).toBeCloseTo(-1);
    expect(axis(Key.Back).x).toBeCloseTo(1);
    expect(axis(Key.Right).z).toBeCloseTo(-1);
    expect(axis(Key.Left).z).toBeCloseTo(1);
  });

  it('is all but over by the top, where a ledge might be', () => {
    const top = leap().seen.find((s) => s.t >= 0.43)!;
    expect(top.turn).toBeGreaterThan(0.75);
  });

  it('gets out of the way of a cut', () => {
    const { seen } = leap({ attackAt: 18 });
    const hits = seen.filter((s) => s.hitting);
    expect(hits.length).toBeGreaterThan(0);
    // Upright, or as good as.
    for (const s of hits) expect(Math.min(s.turn, 1 - s.turn)).toBeLessThan(0.08);
  });

  it('works on a slow computer, and in somebody who was in the air when first seen', () => {
    expect(leap({ frames: 1 }).seen.some((s) => s.turn > 0.4 && s.turn < 0.6)).toBe(true);
    const late = new Flip();
    late.update(1 / 60, { leaps: 1, grounded: 0 }, 0, 7, false);
    expect(late.turn).toBe(0);
  });
});
