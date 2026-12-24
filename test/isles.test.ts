import { describe, expect, it } from 'vitest';
import * as C from '../src/shared/config';
import { distanceTo, inTheWay } from '../src/shared/land';
import { Key, LEAP_LOCK, type PlayerState, Trait, newPlayer, stepPlayer } from '../src/shared/player';
import { BELLS, CAMPS, GONGS, HOSTS, HOURS, ISLES, Isles, RINGS, TEACHERS, type Bridge, besideBell } from '../src/solo/isles';

const land = new Isles();
const LOCKED = LEAP_LOCK | Key.Dash | Key.Push | Key.Pull | Key.Throw;
type Spot = { x: number; y: number; z: number };
type Skills = { leap?: boolean; dash?: boolean; glide?: boolean };

function someone(at: Spot, skills: Skills): PlayerState {
  return Object.assign(newPlayer(1), at, {
    locked: LOCKED & ~((skills.leap ? LEAP_LOCK : 0) | (skills.dash ? Key.Dash : 0)),
    traits: Trait.Stride | (skills.glide ? Trait.Glide : 0),
  });
}
const flat = (a: Spot | PlayerState, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** Runs at a spot, jumping as late as `jump` metres from the start, then using everything there is. */
function tryToCross(from: Spot, to: Spot, r: number, skills: Skills, jump: number, leapAt: number) {
  const p = someone(from, skills);
  const yaw = Math.atan2(from.x - to.x, from.z - to.z);
  let air = 0;
  for (let t = 0; t < 30 * 14 && p.y > C.KILL_Y; t++) {
    const gone = flat(p, from);
    if (!p.grounded) air++; else air = 0;
    let keys = flat(p, to) > r * 0.4 ? Key.Forward : 0;
    if (gone > jump && p.grounded && t > 0 && gone < jump + 4) keys |= Key.Jump;
    if (air === leapAt) keys |= Key.Jump;
    if (air === leapAt + 6) keys |= Key.Dash;
    if (skills.glide && air > leapAt + 12) keys |= Key.Jump;
    stepPlayer(p, { keys, yaw, pitch: 0 }, land);
    if (p.grounded && flat(p, to) < r && Math.abs(p.y - to.y) < 0.6) return true;
  }
  return false;
}
function canCross(from: Spot, to: Spot, r: number, skills: Skills, reach = 14) {
  for (let jump = 0; jump < reach; jump += 0.4) {
    for (let leapAt = 8; leapAt < 24; leapAt += 4) if (tryToCross(from, to, r, skills, jump, leapAt)) return true;
  }
  return false;
}
const on = (x: number, z: number): Spot => ({ x, y: land.groundAt(x, z, 999), z });
const bridge = (id: string) => land.bridges.find((b) => b.id === id)!;
const stones = land.props.filter((p) => p.kind === 'stone');

describe('the lay of the isles', () => {
  it('everybody and everything stands on open ground', () => {
    const stuck = (what: string, x: number, z: number, y: number, room: number) => {
      expect(y, `${what} has no ground`).toBeGreaterThan(-20);
      for (const s of land.near(x, z)) {
        if (inTheWay(s, y)) expect(distanceTo(s, x, z), `${what} is stuck in something`).toBeGreaterThan(s.r + room);
      }
    };
    for (const o of [...BELLS, ...TEACHERS, ...HOSTS, ...GONGS]) stuck(o.id, o.x, o.z, land.floor(o.x, o.z), 0.45);
    for (const c of CAMPS) for (const o of land.chimes) expect(Math.hypot(c.x - o.x, c.z - o.z), `${o.id} hangs over the ${c.id} camp`).toBeGreaterThan(c.r + 6);
    for (const b of BELLS) stuck(`waking at ${b.id}`, besideBell(b).x, besideBell(b).z, land.floor(besideBell(b).x, besideBell(b).z), 0.45);
    for (const a of land.anchors) {
      stuck(a.id, a.to.x, a.to.z, a.to.y, 0.45);
      expect(Math.abs(land.groundAt(a.to.x, a.to.z, a.to.y + 0.5) - a.to.y)).toBeLessThan(0.3);
    }
    for (const g of land.embers) expect(Math.abs(land.groundAt(g.x, g.z, g.y + 0.3) - g.y), g.id).toBeLessThan(0.4);
  });

  it('no slope is too steep to walk, and rings and camps are clear of the edge', () => {
    for (const i of ISLES) {
      for (let x = i.x - i.r; x < i.x + i.r; x += 0.7) {
        for (let z = i.z - i.r; z < i.z + i.r; z += 0.7) {
          if (land.isleAt(x, z) !== i) continue;
          const here = land.heightOf(i, x, z);
          expect(Math.abs(land.heightOf(i, x + 0.3, z) - here)).toBeLessThan(0.27);
          expect(Math.abs(land.heightOf(i, x, z + 0.3) - here)).toBeLessThan(0.27);
        }
      }
    }
    for (const c of [...Object.values(RINGS), ...CAMPS]) {
      for (let a = 0; a < Math.PI * 2; a += 0.2) expect(land.isleAt(c.x + Math.cos(a) * c.r, c.z + Math.sin(a) * c.r)).toBeDefined();
    }
  });

  const walk = (b: Bridge) => {
    for (const back of [false, true]) {
      const from = back ? { x: b.bx, z: b.bz, y: b.by } : { x: b.ax, z: b.az, y: b.ay };
      const to = back ? { x: b.ax, z: b.az } : { x: b.bx, z: b.bz };
      const p = someone(from, {});
      for (let t = 0; t < 30 * 15 && Math.hypot(p.x - to.x, p.z - to.z) > 0.8; t++) {
        stepPlayer(p, { keys: Key.Forward, yaw: Math.atan2(p.x - to.x, p.z - to.z), pitch: 0 }, land);
        if (t > 2) expect(p.grounded, `${b.id} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`).toBe(1);
      }
      expect(Math.hypot(p.x - to.x, p.z - to.z), b.id).toBeLessThan(0.8);
    }
  };
  it('the Hours stand where you can reach them, out of sight of the hollow and out of earshot of everybody else', () => {
    for (const h of HOURS) {
      const y = land.hourAt(h);
      expect(y, h.id).toBeGreaterThan(-20);
      if (h.isle !== 'windmoor') expect(land.isleAt(h.x, h.z)?.id).toBe(h.isle);
      for (const s of land.near(h.x, h.z)) if (inTheWay(s, y) && s.r !== 0.5) expect(distanceTo(s, h.x, h.z), h.id).toBeGreaterThan(s.r + 0.8);
      for (const c of CAMPS) expect(Math.hypot(c.x - h.x, c.z - h.z) - c.r * 0.45, `${h.id} and the ${c.id} camp`).toBeGreaterThan(14);
      for (const p of [...TEACHERS, ...HOSTS]) expect(Math.hypot(p.x - h.x, p.z - h.z), `${h.id} and ${p.id}`).toBeGreaterThan(p.r + 2);
    }
  });
  it('you can walk down the jetty and step aboard the Patient', () => {
    walk(bridge('jetty'));
    const p = someone(on(140, -2), {});
    for (let t = 0; t < 60 && p.x < 148; t++) stepPlayer(p, { keys: Key.Forward, yaw: -Math.PI / 2, pitch: 0 }, land);
    expect(p.x).toBeGreaterThan(148);
    expect(p.grounded).toBe(1);
  });
  it('three bridges from the abbey can simply be walked', () => {
    for (const id of ['east', 'west', 'south']) walk(bridge(id));
  });
  it('the bridge of light can be walked once it is there', () => {
    const light = bridge('ember');
    expect(land.groundAt(-88, -50, 40)).toBe(-Infinity);
    light.gone = false;
    walk(light);
    light.gone = true;
  });
});

describe('what each move opens', () => {
  const north = [on(4.6, -13.5), ...stones.slice(0, 4), on(21.6, -72.5)];

  it('the stones to the choir need a leap, and then every one of them can be reached', () => {
    expect(canCross(north[0], north[1], 2.7, { dash: true })).toBe(false);
    for (let n = 0; n < 5; n++) {
      const from = { ...north[n] };
      expect(canCross(from, north[n + 1], 2.8, { leap: true }), `hop ${n + 1}`).toBe(true);
    }
  });

  it('the broken bridges to the keep cannot be jumped, but can be leapt', () => {
    for (const [a, b] of [['orchard-stub', 'keep-stub-west'], ['windmoor-stub', 'keep-stub-north']]) {
      const [near, far] = [bridge(a), bridge(b)];
      const long = Math.hypot(near.bx - near.ax, near.bz - near.az);
      const back = 9 / long;
      const from = { x: near.bx + (near.ax - near.bx) * back, y: near.by + (near.ay - near.by) * back, z: near.bz + (near.az - near.bz) * back };
      const to = { x: far.ax + (far.bx - far.ax) * 0.2, y: far.ay + (far.by - far.ay) * 0.2, z: far.az + (far.bz - far.az) * 0.2 };
      expect(canCross(from, to, 4, {}), a).toBe(false);
      expect(canCross(from, to, 4, { leap: true }), a).toBe(true);
    }
  });

  it('stones lead from the orchard to the garden and to the hermit', () => {
    const chain = (list: Spot[], skills: Skills) => list.slice(1).every((to, n) => canCross(list[n], to, 3, skills));
    const west = stones.filter((s) => s.x < -10 && s.x > -40 && s.z > 80);
    const south = stones.filter((s) => s.x > 48 && s.x < 66 && s.z > 105);
    expect([west.length, south.length]).toEqual([2, 2]);
    expect(chain([on(-1.5, 89.5), ...west, on(-49, 97.6)], { leap: true })).toBe(true);
    expect(chain([on(41, 104), ...south, on(68, 134)], { leap: true })).toBe(true);
  });

  it('veils stop everyone who does not dash', () => {
    for (const { solid } of land.veils) {
      const x = (solid.ax + solid.bx) / 2;
      const z = (solid.az + solid.bz) / 2;
      const nx = (solid.bz - solid.az) / Math.hypot(solid.bx - solid.ax, solid.bz - solid.az);
      const nz = -(solid.bx - solid.ax) / Math.hypot(solid.bx - solid.ax, solid.bz - solid.az);
      for (const [dash, through] of [[false, false], [true, true]]) {
        const p = someone(on(x + nx * 2.5, z + nz * 2.5), { dash });
        const yaw = Math.atan2(nx, nz);
        for (let t = 0; t < 40; t++) stepPlayer(p, { keys: Key.Forward | (t === 6 ? Key.Dash : 0), yaw, pitch: 0 }, land);
        expect((p.x - x) * nx + (p.z - z) * nz < 0).toBe(through);
      }
    }
  });

  it('warm air carries you high enough to glide to every isle, the secret ones included', () => {
    /** Rides a lift to the top, then glides at an isle. */
    const fly = (lift: { x: number; z: number; bottom: number; top: number }, to: Spot, r: number) => {
      const p = someone({ x: lift.x, y: Math.max(lift.bottom + 1, land.groundAt(lift.x, lift.z, 99) + 2.5), z: lift.z }, { glide: true });
      Object.assign(p, { grounded: 0, airT: 20 });
      for (let t = 0; t < 30 * 12 && p.y < lift.top - 1; t++) stepPlayer(p, { keys: Key.Jump, yaw: 0, pitch: 0 }, land);
      expect(p.y).toBeGreaterThan(lift.top - 2);
      for (let t = 0; t < 30 * 40 && p.y > C.KILL_Y; t++) {
        const there = flat(p, to) < r * 0.5;
        stepPlayer(p, { keys: there ? 0 : Key.Jump | Key.Forward, yaw: Math.atan2(p.x - to.x, p.z - to.z), pitch: 0 }, land);
        if (p.grounded) return land.isleAt(p.x, p.z)?.id;
      }
      return undefined;
    };
    const byX = (x: number) => land.lifts.find((l) => l.x === x)!;
    const at = (id: string) => { const i = ISLES.find((o) => o.id === id)!; return [{ x: i.x, y: i.y, z: i.z }, i.r] as const; };
    for (const [x, id] of [[-98, 'shrine'], [25, 'lastlight'], [126, 'perch'], [146, 'hermit'], [25, 'ember'], [126, 'abbey']] as const) {
      expect(fly(byX(x), ...at(id)), `${id} from the lift at ${x}`).toBe(id);
    }
    // And home again.
    for (const [x, id] of [[27, 'choir'], [-147, 'cloister'], [65, 'keep']] as const) expect(fly(byX(x), ...at(id)), `back to ${id}`).toBe(id);
  });

  it('the bell tower can be climbed with a leap', () => {
    const ledges = stones.filter((s) => Math.hypot(s.x - 124, s.z + 98) < 7);
    expect(ledges.length).toBe(5);
    const start = on(ledges[0].x - 4, ledges[0].z + 3.4);
    const top = { x: 124, y: land.floor(124, -98) + 14, z: -98 };
    const all = [start, ...ledges, top];
    for (let n = 1; n < all.length; n++) {
      const to = all[n];
      expect(canCross(all[n - 1], to, n === all.length - 1 ? 3.4 : 1.7, { leap: true }, 3), `ledge ${n}`).toBe(true);
    }
  });
});
