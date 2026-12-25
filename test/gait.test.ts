import { describe, expect, it } from 'vitest';
import { ANKLE, Gait, type Going, cadence, rolled, stays } from '../src/client/gait';
import { Animal, type Beastly, IDLE } from '../src/client/vale/creature';

const DT = 1 / 60;
const STAND = [[0.12, -0.15, 0], [-0.12, 0.2, 0.3]] as const;
const still = (): Going => ({ x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, hips: 0, size: 1, tall: 1, stand: STAND });

/** Moves somebody about for a while, and says what every foot did. */
function watch(seconds: number, drive: (g: Going, t: number) => void, each: (gait: Gait, g: Going, t: number) => void, g = still(), dt = DT) {
  const gait = new Gait();
  for (let t = 0; t < seconds; t += dt) {
    drive(g, t);
    g.x += g.vx * dt;
    g.z += g.vz * dt;
    gait.update(dt, g);
    each(gait, g, t);
  }
  return gait;
}
/** Where the part of a planted foot that touches the ground is in the world. */
function touching(f: Gait['feet'][number], g: Going) {
  const [back] = rolled(f.pitch), [sin, cos] = [Math.sin(g.yaw), Math.cos(g.yaw)];
  const [x, z] = [f.at[0] - Math.sin(f.yaw) * back, f.at[2] - Math.cos(f.yaw) * back];
  return [g.x + (x * cos + z * sin) * g.size, g.z + (z * cos - x * sin) * g.size];
}

describe('gait', () => {
  for (const [name, vx, vz, hips] of [['a walk', 0, -1.4, 0], ['a run', 0, -7, 0], ['the fastest run', 0, -9.2, 0], ['a step to the side', 3.4, 0, -0.42], ['going backwards', 0, 7, 0]] as const) {
    it(`keeps a planted foot where it is in ${name}`, () => {
      const was: Array<number[] | null> = [null, null];
      let [worst, steps, furthest] = [0, 0, 0];
      watch(4, (g) => Object.assign(g, { vx, vz, hips, size: 0.93, tall: 0.97 }), (gait, g, t) => gait.feet.forEach((f, i) => {
        const now = f.down ? touching(f, g) : null;
        if (now && was[i]) worst = Math.max(worst, Math.hypot(now[0] - was[i]![0], now[1] - was[i]![1]));
        if (now && !was[i] && t > 1) steps++;
        if (now && t > 1) furthest = Math.max(furthest, Math.hypot(f.at[0], f.at[2]));
        was[i] = now;
      }));
      expect(worst).toBeLessThan(0.002);
      expect(steps / 3 / 2).toBeGreaterThan(cadence(Math.hypot(vx, vz)) * 0.8);
      // Any further than that, and no leg would reach.
      expect(furthest).toBeLessThan(0.62);
    });
  }

  it('leaves no foot behind on a slow computer', () => {
    let furthest = 0;
    watch(5, (g) => { g.vz = -7; }, (gait, _g, t) => { if (t > 1) for (const f of gait.feet) if (f.down) furthest = Math.max(furthest, Math.hypot(f.at[0], f.at[2])); }, still(), 0.13);
    expect(furthest).toBeGreaterThan(0.2);
    expect(furthest).toBeLessThan(0.62);
  });

  it('always has a foot down in a walk, and leaves the ground in a run', () => {
    const inTheAir = (speed: number) => {
      let n = 0;
      watch(3, (g) => { g.vz = -speed; }, (gait, _g, t) => { if (t > 1 && !gait.feet[0].down && !gait.feet[1].down) n++; });
      return n / (2 / DT);
    };
    expect(inTheAir(1.4)).toBe(0);
    expect(inTheAir(7)).toBeCloseTo(1 - 2 * stays(7), 1);
  });

  it('stands still when there is nowhere to go, and steps round to face another way', () => {
    let lifted = 0;
    const turned = watch(3, (g, t) => { g.yaw = t < 1 ? 0 : Math.min(2, (t - 1) * 4); }, (gait, _g, t) => {
      if (t < 1 && gait.feet.some((f) => !f.down)) lifted++;
      expect(gait.feet.some((f) => f.down)).toBe(true);
    });
    expect(lifted).toBe(0);
    turned.feet.forEach((f, i) => expect(Math.abs(f.facing - 2 - STAND[i][2])).toBeLessThan(0.51));
  });

  it('brings both feet back under somebody who stops', () => {
    const gait = watch(3, (g, t) => { g.vz = t < 1.5 ? -7 : Math.min(0, g.vz + 70 * DT); }, () => {});
    gait.feet.forEach((f, i) => {
      expect(f.down).toBe(true);
      expect(Math.hypot(f.at[0] - STAND[i][0], f.at[2] - STAND[i][1])).toBeLessThan(0.16);
      expect(f.at[1]).toBeCloseTo(ANKLE, 2);
    });
  });

  it('puts each foot on the step that is under it', () => {
    const stairs = (_x: number, z: number) => Math.floor(-z / 0.5) * 0.15;
    let worst = 0;
    watch(3, (g) => { g.vz = -3; g.y = stairs(g.x, g.z); }, (gait, g, t) => {
      if (t > 0.5) for (const f of gait.feet) if (f.down && f.hold === 1 && Math.abs(stairs(f.x, f.z) - g.y) < 0.45) worst = Math.max(worst, Math.abs(f.y - stairs(f.x, f.z)));
    }, { ...still(), ground: stairs });
    expect(worst).toBeLessThan(0.05);
  });

  it('never throws a foot from one place to another', () => {
    const was: number[][] = [];
    let worst = 0;
    const loose = [[0.1, 0.4, -0.1, -0.3], [-0.1, 0.3, 0.3, -1]] as const;
    watch(6, (g, t) => {
      // Running, stopping, coming back, jumping and going round, one after the other.
      const k = Math.floor(t) % 6, want = [[0, -7], [0, 0], [0, 7], [0, -7], [7, 0], [-7, 0]][k];
      for (const [a, b] of [['vx', want[0]], ['vz', want[1]]] as const) g[a] += Math.max(-70 * DT, Math.min(70 * DT, b - g[a]));
      g.loose = k === 3 && t % 1 < 0.5 ? loose : undefined;
    }, (gait, g) => gait.feet.forEach((f, i) => {
      if (was[i]) worst = Math.max(worst, Math.hypot(f.at[0] - was[i][0], f.at[1] - was[i][1], f.at[2] - was[i][2]) / DT);
      was[i] = [...f.at];
      for (const v of [...f.at, f.pitch, f.yaw, gait.bob]) expect(Number.isFinite(v)).toBe(true);
      expect(g.size).toBe(1);
    }));
    // A fast runner's foot does about 20 metres a second.
    expect(worst).toBeLessThan(32);
  });
});

describe('animals', () => {
  // As fast as they ever go: the hart at a trot and flat out, and the rest when they're after somebody.
  for (const [kind, speed] of [['hart', 12], ['hart', 18.5], ['hound', 8.6]] as Array<[Beastly, number]>) it(`don't drag their feet: ${kind} at ${speed}`, () => {
    const a = new Animal(kind);
    const fine = DT / 4;
    const step = () => a.move(fine, 0, { speed, turn: 0, slope: 0, air: 0, stance: IDLE, quick: 6, breath: 2 });
    for (let i = 0; i < 960; i++) step();
    // A foot that's down goes back as fast as the ground does. The rest of the time it's off it, coming forwards.
    const seen = Array.from({ length: 480 }, () => { step(); return a.feet.map((f) => f.toArray()); });
    const low = [0, 1, 2, 3].map((k) => Math.min(...seen.map((f) => f[k][1])) + 0.004);
    let [down, slid] = [0, 0];
    // Not the moment it comes down, or the one it leaves.
    seen.slice(2, -1).forEach((now, i) => now.forEach((f, k) => {
      const was = seen[i + 1][k];
      if ([seen[i][k], was, f, seen[i + 3][k]].some((q) => q[1] > low[k])) return;
      down++;
      slid = Math.max(slid, Math.abs((f[2] - was[2]) / fine - speed));
    }));
    expect(down).toBeGreaterThan(60);
    expect(slid).toBeLessThan(speed * 0.03);
  });
});
