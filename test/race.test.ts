import { describe, expect, it } from 'vitest';
import { type Car, type Controls, DT, LAPS, Race, type RaceEvent, wrapAngle } from '../src/race/race';
import { LENGTH, STEP, TRACK, WALL, locate, place } from '../src/race/track';

const idle: Controls = { steer: 0, gas: 0, brake: 0, handbrake: 0, nitro: 0 };
const speed = (c: Car) => Math.hypot(c.vx, c.vz);

/** Runs the race for some seconds and returns everything that happened. */
function run(race: Race, seconds: number, controls: Controls | (() => Controls) = idle) {
  const events: RaceEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    race.step(typeof controls === 'function' ? controls() : controls);
    events.push(...race.events);
    race.events = [];
  }
  return events;
}

/** A race that has just started, with no rivals to bump into. */
function alone() {
  const race = new Race();
  race.cars.splice(1);
  run(race, 3.1);
  return race;
}

/** One car already moving at some speed, with no road edges, walls or laps to get in the way. */
function openTarmac(v: number) {
  const race = alone();
  Object.assign(race, { hitWall: () => {}, keepScore: () => {} });
  Object.assign(race.player, { heading: 0, vx: v, vz: 0, gear: 3 });
  return race;
}

/** How far the nose points to the right of the way the car is actually going, in radians. */
const angle = (c: Car) => wrapAngle(c.heading - Math.atan2(c.vz, c.vx));

describe('the circuit', () => {
  it('never comes close enough to itself for the walls to overlap', () => {
    const n = TRACK.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 25; j < n && n - (j - i) >= 25; j++) {
        expect(Math.hypot(TRACK[i].x - TRACK[j].x, TRACK[i].z - TRACK[j].z)).toBeGreaterThan(WALL * 2 + 2);
      }
    }
  });

  it('has no corner so tight that the inside wall folds over', () => {
    for (const s of TRACK) expect(1 / Math.abs(s.bend)).toBeGreaterThan(WALL * 1.5);
  });

  it('finds a car again from its position', () => {
    for (const [along, side] of [[3, 2], [400, -5], [LENGTH - 1, 8]]) {
      const p = place(along, side);
      const found = locate(p.x, p.z, Math.round(along / STEP) + 4);
      expect(found.along).toBeCloseTo(along, 0);
      expect(found.side).toBeCloseTo(side, 0);
    }
  });
});

describe('driving', () => {
  it('holds everyone still until the countdown ends', () => {
    const race = new Race();
    run(race, 2.9, { ...idle, gas: 1 });
    expect(race.cars.every((c) => speed(c) === 0)).toBe(true);
    expect(run(race, 0.2).filter((e) => e.type === 'go')).toHaveLength(1);
  });

  it('accelerates, brakes and reverses', () => {
    const race = alone();
    run(race, 3, { ...idle, gas: 1 });
    expect(speed(race.player)).toBeGreaterThan(30);
    run(race, 1.6, { ...idle, brake: 1 });
    const was = race.player.progress;
    // Already stopped, so holding the brake backs the car up.
    expect(race.player.vx).toBeLessThan(0.5);
    run(race, 1, { ...idle, brake: 1 });
    expect(race.player.progress).toBeLessThan(was - 1);
  });

  it('steers right for right and left for left', () => {
    for (const steer of [1, -1]) {
      const race = alone();
      run(race, 1, { ...idle, gas: 1 });
      const was = race.player.heading;
      run(race, 0.3, { ...idle, gas: 1, steer });
      expect(Math.sign(race.player.heading - was)).toBe(steer);
    }
  });

  it('is dragged down by the grass', () => {
    const race = alone();
    run(race, 4, { ...idle, gas: 1 });
    const fast = speed(race.player);
    // Two wheels' width from the wall, with your foot still down.
    Object.assign(race.player, place(race.player.progress, 11.5));
    run(race, 1.2, () => ({ ...idle, gas: 1, steer: race.player.side < 11 ? 0.3 : 0 }));
    expect(speed(race.player)).toBeLessThan(fast * 0.75);
  });

  it('changes up through the gears', () => {
    const race = alone();
    const events = run(race, 5, { ...idle, gas: 1 });
    expect(race.player.gear).toBeGreaterThanOrEqual(3);
    expect(events.filter((e) => e.type === 'shift').length).toBe(race.player.gear);
  });

  it('turns hard without spinning out, and straightens when you let go', () => {
    const race = openTarmac(45);
    let worst = 0;
    run(race, 1.5, () => { worst = Math.max(worst, Math.abs(angle(race.player))); return { ...idle, gas: 1, steer: 1 }; });
    expect(race.player.spin).toBeGreaterThan(0.3);
    expect(worst).toBeLessThan(0.2);
    run(race, 0.6, { ...idle, gas: 1 });
    expect(Math.abs(race.player.spin)).toBeLessThan(0.05);
  });

  it('glances off a wall and carries on along the road', () => {
    const race = alone();
    Object.assign(race.player, place(60, 8));
    race.player.heading += 0.25;
    Object.assign(race.player, { vx: Math.cos(race.player.heading) * 45, vz: Math.sin(race.player.heading) * 45 });
    const events = run(race, 0.8, { ...idle, gas: 1 });
    expect(events.some((e) => e.type === 'bump')).toBe(true);
    expect(speed(race.player)).toBeGreaterThan(45 * 0.6);
    expect(Math.abs(angle(race.player))).toBeLessThan(0.3);
  });

  it('keeps a badly driven car inside the walls', () => {
    const race = new Race();
    let t = 0;
    for (let i = 0; i < 60; i++) {
      run(race, 1, () => ({ ...idle, gas: 1, steer: Math.sin((t += DT) * 0.9) > 0 ? 1 : -1, handbrake: Math.sin(t * 2.3) > 0.6 ? 1 : 0, nitro: 1 }));
      for (const c of race.cars) {
        expect(Number.isFinite(c.x + c.z + c.heading)).toBe(true);
        expect(Math.abs(c.side)).toBeLessThan(WALL + 0.5);
      }
    }
  });

  it('puts a rescued car back in the middle, facing forwards', () => {
    const race = alone();
    run(race, 4, { ...idle, gas: 1, steer: 0.4 });
    race.player.heading += 2;
    race.rescue(race.player);
    const road = place(race.player.progress, 0);
    expect(race.player.side).toBeCloseTo(0, 1);
    expect(Math.cos(race.player.heading - road.heading)).toBeCloseTo(1, 3);
    expect(speed(race.player)).toBe(0);
  });
});

describe('drifting and nitro', () => {
  const kick = (race: Race, steer: number) => {
    run(race, 0.2, { ...idle, gas: 1, steer });
    run(race, 0.35, { ...idle, gas: 1, steer, handbrake: 1 });
  };

  it('slides the way you steer, and the angle follows the steering', () => {
    const angles = [1, 0.5, -1].map((steer) => {
      const race = openTarmac(38);
      kick(race, steer);
      run(race, 1.5, { ...idle, gas: 1, steer });
      return angle(race.player);
    });
    expect(angles[0]).toBeGreaterThan(0.45);
    expect(angles[0]).toBeLessThan(0.85);
    expect(angles[1]).toBeGreaterThan(0.2);
    expect(angles[1]).toBeLessThan(angles[0] - 0.15);
    expect(angles[2]).toBeCloseTo(-angles[0], 1);
  });

  it('keeps most of its speed, and ends when you straighten up', () => {
    const race = openTarmac(38);
    kick(race, 1);
    run(race, 2, { ...idle, gas: 1, steer: 1 });
    expect(speed(race.player)).toBeGreaterThan(32);
    run(race, 1.6, { ...idle, gas: 1 });
    expect(race.player.drift).toBe(0);
    expect(Math.abs(angle(race.player))).toBeLessThan(0.08);
  });

  it('fills the nitro tank much faster than gripping does', () => {
    const [drift, gripping] = [true, false].map((slide) => {
      const race = openTarmac(38);
      race.player.nitro = 0;
      if (slide) kick(race, 1);
      run(race, 2, { ...idle, gas: 1, steer: 1 });
      return race.player.nitro;
    });
    expect(drift).toBeGreaterThan(gripping * 5);
  });

  it('nitro makes the car faster until the tank is empty', () => {
    const [plain, boosted] = [0, 1].map((nitro) => {
      const race = openTarmac(45);
      race.player.nitro = 1;
      run(race, 3, { ...idle, gas: 1, nitro });
      return speed(race.player);
    });
    expect(boosted).toBeGreaterThan(plain + 8);
    const race = openTarmac(45);
    race.player.nitro = 0.3;
    run(race, 2, { ...idle, gas: 1, nitro: 1 });
    expect(race.player.boosting).toBe(false);
  });
});

describe('the race', () => {
  it('starts you last', () => {
    const race = new Race();
    expect(race.order.at(-1)).toBe(race.player);
  });

  it('is finished by every rival, even with your car parked on the grid', () => {
    const race = new Race();
    const events = run(race, 190);
    for (const c of race.cars.slice(1)) {
      expect(c.laps).toHaveLength(LAPS);
      expect(c.finish).toBeCloseTo(c.laps.reduce((a, b) => a + b, 0), 5);
    }
    expect(events.filter((e) => e.type === 'finish')).toHaveLength(4);
    expect(race.order.at(-1)).toBe(race.player);
  });

  it("doesn't count a lap for crossing the line backwards and forwards", () => {
    const race = alone();
    for (let i = 0; i < 4; i++) {
      Object.assign(race.player, place(5, 0), { vx: 0, vz: 0 });
      run(race, 1.5, { ...idle, brake: 1 });
      Object.assign(race.player, place(-5, 0), { vx: 0, vz: 0 });
      run(race, 1.5, { ...idle, gas: 1 });
    }
    expect(race.player.laps).toHaveLength(0);
  });
});
