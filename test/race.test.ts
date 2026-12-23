import { describe, expect, it } from 'vitest';
import { type Car, type Controls, DT, LAPS, Race, type RaceEvent } from '../src/race/race';
import { LENGTH, STEP, TRACK, WALL, locate, place } from '../src/race/track';

const idle: Controls = { steer: 0, gas: 0, brake: 0 };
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
    run(race, 2.9, { steer: 0, gas: 1, brake: 0 });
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

  it('is slower on the grass', () => {
    const race = alone();
    run(race, 3, { ...idle, gas: 1 });
    const fast = speed(race.player);
    Object.assign(race.player, place(race.player.progress, 9.5));
    run(race, 0.6, { ...idle, gas: 1 });
    expect(speed(race.player)).toBeLessThan(fast * 0.8);
  });

  it('keeps a badly driven car inside the walls', () => {
    const race = new Race();
    let t = 0;
    for (let i = 0; i < 60; i++) {
      run(race, 1, () => ({ gas: 1, brake: 0, steer: Math.sin((t += DT) * 0.9) > 0 ? 1 : -1 }));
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

describe('the race', () => {
  it('starts you last', () => {
    const race = new Race();
    expect(race.order.at(-1)).toBe(race.player);
  });

  it('is finished by every rival, even with your car parked on the grid', () => {
    const race = new Race();
    const events = run(race, 130);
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
