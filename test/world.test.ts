import { describe, expect, it } from 'vitest';
import * as C from '../src/shared/config';
import { ARENA } from '../src/shared/land';
import { Action, type Input, Key, type PlayerState, isAlive } from '../src/shared/player';
import { World } from '../src/shared/world';

const idle: Input = { keys: 0, yaw: 0, pitch: 0 };

/** Two fighters facing each other, `gap` metres apart, with spawn protection already gone. */
function duel(gap = 2) {
  const w = new World(7);
  const a = w.add(1);
  const b = w.add(2);
  place(a, 0, gap / 2, 0);
  place(b, 0, -gap / 2, Math.PI);
  const events: unknown[][] = [];
  const run = (ticks: number, ia: Partial<Input> = {}, ib: Partial<Input> = {}) => {
    for (let i = 0; i < ticks; i++) {
      w.stepFighter(a, { ...idle, yaw: a.yaw, ...ia });
      w.stepFighter(b, { ...idle, yaw: b.yaw, ...ib });
      w.endTick();
      events.push(...w.events);
      w.events = [];
    }
  };
  return { w, a, b, run, events, names: () => events.map((e) => e[0]) };
}

function place(p: PlayerState, x: number, z: number, yaw: number) {
  Object.assign(p, { x, y: 0, z, yaw, vx: 0, vy: 0, vz: 0, shield: 0 });
}

describe('sword fighting', () => {
  it('a swing hurts someone in front, once', () => {
    const { b, run } = duel();
    run(1, { keys: Key.Attack });
    run(C.SWINGS[0].total);
    expect(b.hp).toBe(C.MAX_HP - C.SWINGS[0].damage);
  });

  it('a swing misses someone behind', () => {
    const { a, b, run } = duel();
    a.yaw = Math.PI;
    run(1, { keys: Key.Attack });
    run(C.SWINGS[0].total);
    expect(b.hp).toBe(C.MAX_HP);
  });

  it('holding attack runs the three-hit combo', () => {
    const { a, run } = duel(12);
    const seen = new Set<number>();
    for (let i = 0; i < 60; i++) {
      run(1, { keys: Key.Attack });
      seen.add(a.action);
    }
    expect([...seen]).toEqual(expect.arrayContaining([Action.Swing1, Action.Swing2, Action.Swing3]));
  });

  it('a held guard blocks for focus instead of health', () => {
    const { b, run, names } = duel();
    run(12, {}, { keys: Key.Guard });
    run(1, { keys: Key.Attack }, { keys: Key.Guard });
    run(10, {}, { keys: Key.Guard });
    expect(b.hp).toBe(C.MAX_HP);
    expect(b.focus).toBeLessThan(C.MAX_FOCUS);
    expect(names()).toContain('block');
  });

  it('a last-moment guard parries and stuns the attacker', () => {
    const { a, b, run, names } = duel();
    run(3, { keys: Key.Attack });
    run(4, {}, { keys: Key.Guard });
    expect(names()).toContain('parry');
    expect(a.action).toBe(Action.Stun);
    expect(b.hp).toBe(C.MAX_HP);
  });

  it('guard does not cover your back', () => {
    const { b, run } = duel();
    b.yaw = 0;
    run(12, {}, { keys: Key.Guard });
    run(1, { keys: Key.Attack }, { keys: Key.Guard });
    run(10, {}, { keys: Key.Guard });
    expect(b.hp).toBeLessThan(C.MAX_HP);
  });

  it('guard breaks when focus runs out', () => {
    const { b, run, names } = duel();
    b.focus = 10;
    run(12, {}, { keys: Key.Guard });
    run(1, { keys: Key.Attack }, { keys: Key.Guard });
    run(6, {}, { keys: Key.Guard });
    expect(names()).toContain('break');
    expect(b.action).toBe(Action.Stun);
  });
});

describe('powers', () => {
  it('push throws people off the platform and credits the pusher', () => {
    const { a, b, run, events } = duel();
    // Along +x, which is a gap between two pillars.
    place(a, C.ARENA_RADIUS - 5, 0, -Math.PI / 2);
    place(b, C.ARENA_RADIUS - 2.5, 0, Math.PI / 2);
    b.hp = 30;
    run(1, { keys: Key.Push });
    run(100);
    expect(events).toContainEqual(['kill', 2, 1, 'fall']);
    expect(a.kills).toBe(1);
  });

  it('push sends hurt people much farther than healthy ones', () => {
    const flight = (hp: number) => {
      const { b, run } = duel(3);
      b.hp = hp;
      const z = b.z;
      run(1, { keys: Key.Push });
      run(30);
      return Math.abs(b.z - z);
    };
    expect(flight(100)).toBeLessThan(5);
    expect(flight(20)).toBeGreaterThan(flight(100) * 1.6);
  });

  it('push goes straight through a guard', () => {
    const { b, run } = duel(3);
    const z = b.z;
    run(10, {}, { keys: Key.Guard });
    run(1, { keys: Key.Push }, { keys: Key.Guard });
    run(15, {}, { keys: Key.Guard });
    expect(Math.abs(b.z - z)).toBeGreaterThan(2);
  });

  it('pull brings a distant opponent close', () => {
    const { a, b, run } = duel(12);
    run(1, { keys: Key.Pull });
    run(30);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(6);
  });

  it('a thrown blade hits and comes back', () => {
    const { a, b, run } = duel(9);
    run(1, { keys: Key.Throw });
    run(8);
    expect(a.blade).toBe(0);
    run(50);
    expect(b.hp).toBeLessThan(C.MAX_HP);
    expect(a.blade).toBe(1);
  });

  it('powers need focus', () => {
    const { a, run } = duel();
    a.focus = 5;
    run(1, { keys: Key.Push });
    expect(a.action).toBe(Action.None);
  });

  it('a dash passes through a swing', () => {
    const { b, run } = duel(2.4);
    run(3, { keys: Key.Attack });
    run(4, {}, { keys: Key.Dash | Key.Right, yaw: Math.PI });
    run(8);
    expect(b.hp).toBe(C.MAX_HP);
  });
});

describe('match', () => {
  it('the fallen come back', () => {
    const { b, run } = duel();
    b.hp = 1;
    run(1, { keys: Key.Attack });
    run(10);
    expect(isAlive(b)).toBe(false);
    run(C.RESPAWN_TICKS + 5);
    expect(isAlive(b)).toBe(true);
    expect(b.hp).toBe(C.MAX_HP);
  });

  it('ends at the kill target, then starts afresh', () => {
    const { w, a, b, run } = duel();
    a.kills = C.KILL_TARGET - 1;
    b.hp = 1;
    run(1, { keys: Key.Attack });
    run(10);
    expect(w.phase).toBe('results');
    run(C.RESULTS_TICKS + 1);
    expect(w.phase).toBe('fight');
    expect(a.kills).toBe(0);
  });

  it('you can stand on a plinth but not walk through it', () => {
    const o = C.PLINTHS[0];
    expect(ARENA.groundAt(o.x, o.z, 3)).toBe(o.top);
    const { a, run } = duel();
    const r = Math.hypot(o.x, o.z);
    place(a, (o.x / r) * (r - 4), (o.z / r) * (r - 4), Math.atan2(-o.x, -o.z));
    run(40, { keys: Key.Forward });
    expect(Math.hypot(a.x - o.x, a.z - o.z)).toBeGreaterThanOrEqual(o.r + C.PLAYER_RADIUS - 0.01);
  });
});
