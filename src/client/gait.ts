/*
 * How somebody gets about on two feet. A foot that's down stays where it is in the world until it's lifted, and one
 * that's lifted goes to where its owner is about to need it. Walking and running, starting and stopping, going sideways
 * and turning on the spot all come out of that. What the hips, the back and the arms do follows from the feet.
 *
 * Places are in the world, except for a foot's `at` and `yaw` and what the body does, which are as their owner sees it:
 * +x to their right, and -z in front of them.
 */

const TURN = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const nearest = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Off a table, straight from one line to the next. */
function table(v: number, at: readonly number[], is: readonly number[]) {
  let i = 1;
  while (i < at.length - 1 && v > at[i]) i++;
  return lerp(is[i - 1], is[i], clamp((v - at[i - 1]) / (at[i] - at[i - 1]), 0, 1));
}
/** A smooth line through a few places. */
function through(t: number, at: readonly number[], is: readonly number[]) {
  let i = 1;
  while (i < at.length - 1 && t > at[i]) i++;
  const [a, b] = [at[i - 1], at[i]], w = clamp((t - a) / (b - a), 0, 1);
  const lean = (k: number) => k <= 0 || k >= at.length - 1 ? 0 : (is[k + 1] - is[k - 1]) / (at[k + 1] - at[k - 1]);
  const [p, q] = [lean(i - 1) * (b - a), lean(i) * (b - a)];
  return is[i - 1] * (1 + 2 * w) * (1 - w) ** 2 + p * w * (1 - w) ** 2 + is[i] * w * w * (3 - 2 * w) + q * w * w * (w - 1);
}

const SPEEDS = [0, 0.5, 1, 1.4, 2, 3, 5, 7, 9.2, 12] as const;
/** How many times a second the same foot comes down. */
export const cadence = (speed: number) => table(speed, SPEEDS, [0.5, 0.62, 0.8, 0.95, 1.15, 1.42, 1.66, 1.84, 2.04, 2.25]);
/** How much of that time it stays down. Above a half there's always one of them down, and below it there are times when neither is. */
export const stays = (speed: number) => table(speed, SPEEDS, [0.68, 0.66, 0.64, 0.61, 0.52, 0.34, 0.25, 0.2, 0.17, 0.14]);
/** 0 for a walk and 1 for a run. */
export const runs = (speed: number) => step(1.9, 3.2, speed);
/** Faster than this, feet can't keep up. */
export const TOO_FAST = 10.8;

/** How high an ankle is over a foot that's flat, and which parts of the foot it turns about, from the ankle: the joint of the toes, or the heel. */
export const ANKLE = 0.09;
const [TOES, HEEL] = [[-0.1, -0.07], [0.045, -ANKLE]] as const;
/** How far back and up the ankle goes when a foot turns about whichever end of it is on the ground. */
export function rolled(pitch: number): [number, number] {
  const [z, y] = pitch < 0 ? TOES : HEEL, [c, s] = [Math.cos(pitch), Math.sin(pitch)];
  return [z - y * s - z * c, y - y * c + z * s];
}

export interface Foot {
  /** 1 for the right one, and -1 for the left. */
  readonly s: 1 | -1;
  down: boolean;
  /** Where the ankle is over the ground in the world, or would be if the foot were flat, and which way the foot points. */
  x: number; y: number; z: number; facing: number;
  /** How the ground slopes under it. */
  tilt: number;
  /** How far its toes are up. */
  pitch: number;
  /** 0 with the toes in line with the foot, and 1 with them flat on the ground. */
  bent: number;
  /** How much of somebody's weight could be on it. */
  hold: number;
  /** For whoever draws it: the ankle, and which way it points, as its owner sees it. */
  at: [number, number, number]; yaw: number;
  /** Where it was when it was lifted, and how far it is from there to where it's going. */
  from: { x: number; z: number; facing: number; pitch: number; phase: number };
  way: number;
}

/** Right, up and back from between the feet, and how far the toes are up. */
export type Placed = readonly [number, number, number, number];
export interface Going {
  x: number; y: number; z: number; yaw: number; vx: number; vz: number;
  /** How far the hips are turned towards where they're going. */
  hips: number;
  /** How much bigger or smaller they are than most, across and upwards. */
  size: number; tall: number;
  /** Where the feet belong when there's nowhere to go: to the right, back, and round, for one and then the other. */
  stand: readonly [readonly [number, number, number], readonly [number, number, number]];
  /** Feet that go where the body takes them: in the air, in a dash, or going round. */
  loose?: readonly [Placed, Placed];
  /** How high the ground is. Without it, it's as flat as a floor. */
  ground?: (x: number, z: number) => number;
}

const foot = (s: 1 | -1): Foot => ({
  s, down: true, x: 0, y: 0, z: 0, facing: 0, tilt: 0, pitch: 0, bent: 0, hold: 1, at: [0.1 * s, ANKLE, 0], yaw: 0,
  from: { x: 0, z: 0, facing: 0, pitch: 0, phase: 0 }, way: 0,
});

export class Gait {
  readonly feet = [foot(1), foot(-1)] as const;
  /** Where the right foot is in its round: 0 as it comes down. The left is half a round away. */
  phase = 0;
  /** How much they're going anywhere, how fast they've been going lately, and how much of a run it is. */
  going = 0;
  pace = 0;
  run = 0;
  /** 1 with the right leg out in front, and -1 with the left. */
  lead = 0;
  /** What the hips do: how far up, how far to the right, how far over onto the leg that's down, and round after the feet. */
  bob = 0;
  sway = 0;
  over = 0;
  twist = 0;
  /** How much faster they're going than a moment ago, to the right and forwards. The weight comes after. */
  readonly push = { side: 0, forward: 0 };
  private slowX = 0;
  private slowZ = 0;
  /** 1 going the way the hips point, and -1 going backwards. */
  private ahead = 1;
  private moving = false;
  private was: { x: number; y: number; z: number; yaw: number } | null = null;
  private held = false;

  /** `brisk` is how quick their steps are next to everybody else's. */
  constructor(private readonly brisk = 1) {}

  /** Moves both feet on by `dt` seconds. */
  update(dt: number, g: Going) {
    // Put somewhere else, they start again from there.
    if (!this.was || Math.hypot(g.x - this.was.x, g.z - this.was.z) > Math.max(1.2, Math.hypot(g.vx, g.vz) * dt * 3)) {
      this.settle(g);
      this.was = { x: g.x, y: g.y, z: g.z, yaw: g.yaw };
    }
    // On a slow computer a whole step can go by between two pictures, so it's taken in parts.
    const from = this.was, n = clamp(Math.ceil(dt / 0.034), 1, 10);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      this.move(dt / n, { ...g, x: lerp(from.x, g.x, t), y: lerp(from.y, g.y, t), z: lerp(from.z, g.z, t), yaw: from.yaw + nearest(g.yaw - from.yaw) * t });
    }
    this.move(dt / n, g);
    this.was = { x: g.x, y: g.y, z: g.z, yaw: g.yaw };
  }

  private move(dt: number, g: Going) {
    const speed = Math.hypot(g.vx, g.vz);
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);

    this.pace += (speed - this.pace) * ease(speed > this.pace ? 14 : 9);
    this.run = runs(this.pace);
    this.slowX += (g.vx - this.slowX) * ease(5);
    this.slowZ += (g.vz - this.slowZ) * ease(5);
    const [px, pz] = [g.vx - this.slowX, g.vz - this.slowZ];
    const [sin, cos] = [Math.sin(g.yaw), Math.cos(g.yaw)];
    this.push.side = px * cos - pz * sin;
    this.push.forward = -(px * sin + pz * cos);
    const hips = g.yaw + g.hips;
    if (speed > 0.3) this.ahead += (-(g.vx * Math.sin(hips) + g.vz * Math.cos(hips)) / speed - this.ahead) * ease(12);

    const stay = stays(this.pace);
    // Going backwards takes smaller steps, and so does getting up to speed, or changing direction.
    const often = cadence(this.pace) * this.brisk * (1.2 - this.ahead * 0.2) * (1 + Math.min(6, Math.hypot(px, pz)) * 0.1);
    if (g.loose) this.carry(dt, g);
    else {
      const before = this.moving;
      this.moving = speed > (before ? 0.25 : 0.4);
      if (this.held) this.land(g, stay, often);
      else if (this.moving && !before) this.start(g, stay);
      this.held = false;
      if (this.moving) this.stepOut(dt, g, often, stay);
      else this.stand(dt, g);
      for (const f of this.feet) this.pose(f, g, stay, speed, dt);
    }
    this.going += ((this.moving && !g.loose ? clamp(speed / 1.1, 0, 1) : 0) - this.going) * ease(9);
    for (const f of this.feet) this.draw(f, g);

    // The body, by where the feet are in their round. It's highest over a straight leg in a walk, and lowest over a bent one in a run.
    const mid = this.phase - stay / 2, brisk = clamp(this.pace / 1.4, 0, 1.2);
    this.lead = Math.cos((this.phase + 0.045) * TURN) * this.going * this.ahead;
    this.bob = Math.cos(mid * 2 * TURN) * lerp(0.012 * brisk, -0.036, this.run) * this.going;
    this.sway = Math.cos(mid * TURN) * lerp(0.024, 0.009, this.run) * this.going;
    this.over = Math.cos(mid * TURN) * lerp(0.05 * brisk, 0.07, this.run) * this.going;
    const round = this.feet.map((f, i) => nearest(f.facing - g.yaw - g.stand[i][2]));
    this.twist += (clamp((round[0] + round[1]) / 2, -0.9, 0.9) * (1 - this.going) * (g.loose ? 0 : 1) - this.twist) * ease(14);
  }

  /** The next time, they'll be standing wherever they are, as if they'd never been anywhere else. */
  forget() { this.was = null; }

  private settle(g: Going) {
    const [sin, cos] = [Math.sin(g.yaw), Math.cos(g.yaw)];
    this.feet.forEach((f, i) => {
      const [x, z, round] = g.stand[i];
      Object.assign(f, { down: true, x: g.x + (x * cos + z * sin) * g.size, y: g.y, z: g.z + (z * cos - x * sin) * g.size, facing: g.yaw + round, tilt: 0, pitch: 0, bent: 0, hold: 1 });
      f.y = this.height(f.x, f.z, g);
    });
    this.moving = this.held = false;
    this.slowX = g.vx;
    this.slowZ = g.vz;
    this.twist = 0;
  }

  private height(x: number, z: number, g: Going) {
    const y = g.ground ? g.ground(x, z) : g.y;
    // Over an edge there's nothing to stand on.
    return Math.abs(y - g.y) < 0.45 ? y : g.y;
  }

  private lift(f: Foot, phase: number) {
    f.down = false;
    f.way = 0;
    Object.assign(f.from, { x: f.x, z: f.z, facing: f.facing, pitch: f.pitch, phase });
  }

  /** The foot that's further behind goes first. */
  private start(g: Going, stay: number) {
    const behind = (f: Foot) => (g.x - f.x) * g.vx + (g.z - f.z) * g.vz;
    const up = this.feet.findIndex((f) => !f.down);
    const first = up >= 0 ? up : behind(this.feet[0]) >= behind(this.feet[1]) ? 0 : 1;
    // Nobody's first step is a whole one.
    const at = lerp(stay, 1, 0.3);
    this.lift(this.feet[first], at);
    this.phase = (at + (first ? 0.5 : 0)) % 1;
  }

  /** Coming down out of the air, or out of a dash: one foot in front to take it, and the other on its way. */
  private land(g: Going, stay: number, often: number) {
    for (const f of this.feet) f.down = true;
    if (!this.moving) return;
    const ahead = (f: Foot) => (f.x - g.x) * g.vx + (f.z - g.z) * g.vz;
    const first = ahead(this.feet[0]) >= ahead(this.feet[1]) ? 0 : 1;
    this.phase = first ? 0.5 : 0;
    const f = this.feet[first], turn = g.yaw + g.hips, wide = f.s * 0.07 * g.size, on = (stay / often) * 0.4;
    f.x = g.x + g.vx * on + wide * Math.cos(turn);
    f.z = g.z + g.vz * on - wide * Math.sin(turn);
    this.lift(this.feet[1 - first], 0.5);
  }

  private stepOut(dt: number, g: Going, often: number, stay: number) {
    this.phase = (this.phase + often * dt) % 1;
    // The feet point some of the way from where the hips do to where they're going.
    const hips = g.yaw + g.hips, back = this.ahead < 0 ? Math.PI : 0;
    const turn = hips + clamp(nearest(Math.atan2(-g.vx, -g.vz) + back - hips), -0.8, 0.8) * 0.6;
    for (const f of this.feet) {
      const phase = (this.phase + (f.s > 0 ? 0 : 0.5)) % 1;
      if (f.down) {
        const [x, z] = [f.x - g.x, f.z - g.z];
        // Time to go, or left behind.
        const late = Math.hypot(x, z) > 0.72 * g.size && x * g.vx + z * g.vz < 0;
        if ((phase >= stay && phase < 0.9) || late) this.lift(f, Math.max(phase, stay));
        else continue;
      }
      const round = phase < stay && f.from.phase > phase ? 1 : 0;
      const left = round ? 0 : (1 - phase) / often;
      // Where they'll be by then, and as far in front of that as it takes for the foot to pass right under them.
      const on = left + (stay / often) * 0.42, wide = f.s * lerp(0.085, 0.05, this.run) * g.size;
      f.way = round ? 1 : clamp((phase - f.from.phase) / (1 - f.from.phase), 0, 1);
      this.swing(f, g.x + g.vx * on + wide * Math.cos(hips), g.z + g.vz * on - wide * Math.sin(hips), turn - f.s * lerp(0.1, 0.03, this.run), dt, g);
      if (round) f.down = true;
    }
  }

  /** Nowhere to go, so each foot goes back to where it's comfortable, one at a time. */
  private stand(dt: number, g: Going) {
    const [sin, cos] = [Math.sin(g.yaw), Math.cos(g.yaw)];
    const spots = this.feet.map((f, i) => {
      const [x, z, round] = g.stand[i];
      const to = { x: g.x + (x * cos + z * sin) * g.size + g.vx * 0.12, z: g.z + (z * cos - x * sin) * g.size + g.vz * 0.12, facing: g.yaw + round };
      return { ...to, off: Math.hypot(to.x - f.x, to.z - f.z) / g.size / 0.12 + Math.abs(nearest(to.facing - f.facing)) / 0.5 };
    });
    if (this.feet[0].down && this.feet[1].down) {
      const worst = spots[0].off >= spots[1].off ? 0 : 1;
      if (spots[worst].off > 1) this.lift(this.feet[worst], 0);
    }
    this.feet.forEach((f, i) => {
      if (f.down) return;
      // The further it has to go, the more of a hurry it's in.
      f.way = Math.min(1, f.way + dt / lerp(0.34, 0.2, clamp((spots[i].off - 1) / 4, 0, 1)));
      this.swing(f, spots[i].x, spots[i].z, spots[i].facing, dt, g);
      if (f.way >= 1) f.down = true;
    });
  }

  /** On its way from where it was to where it's wanted. It leaves the ground, and meets it again, nearly standing still. */
  private swing(f: Foot, x: number, z: number, facing: number, dt: number, g: Going) {
    const w = f.way, on = lerp(w * w * (3 - 2 * w), w, 0.22 * this.run * this.going);
    f.x = lerp(f.from.x, x, on);
    f.z = lerp(f.from.z, z, on);
    f.facing = f.from.facing + nearest(facing - f.from.facing) * step(0.1, 0.8, w);
    const k = 1 - Math.exp(-18 * dt), y = this.height(x, z, g);
    f.y += (y - f.y) * k;
    const slope = g.ground ? this.height(x - Math.sin(f.facing) * 0.13, z - Math.cos(f.facing) * 0.13, g) - y : 0;
    f.tilt += ((Math.abs(slope) < 0.16 ? Math.atan2(slope, 0.13) : 0) - f.tilt) * k;
  }

  /** Feet with nothing under them. */
  private carry(dt: number, g: Going) {
    const k = 1 - Math.exp(-18 * dt), [sin, cos] = [Math.sin(g.yaw), Math.cos(g.yaw)];
    this.feet.forEach((f, i) => {
      const [x, y, z, pitch] = g.loose![i], round = g.hips * 0.9 - f.s * 0.06;
      f.pitch += (pitch - f.pitch) * k;
      const [back, up] = rolled(f.pitch), a = f.at;
      a[0] += (x - a[0]) * k; a[1] += (Math.max(y, ANKLE + up) - a[1]) * k; a[2] += (z - a[2]) * k;
      f.yaw += nearest(round - f.yaw) * k;
      f.bent -= f.bent * k;
      f.hold = f.tilt = 0;
      f.down = false;
      // Where it would come down flat.
      const [ax, az] = [a[0] - Math.sin(f.yaw) * back, a[2] - Math.cos(f.yaw) * back];
      f.x = g.x + (ax * cos + az * sin) * g.size;
      f.y = g.y;
      f.z = g.z + (az * cos - ax * sin) * g.size;
      f.facing = g.yaw + f.yaw;
      f.from.pitch = f.pitch;
    });
    this.held = true;
    this.moving = false;
  }

  /** How a foot is held: heel first, then flat, then off the toes, and up behind. Backwards, it's the other way about. */
  private pose(f: Foot, g: Going, stay: number, speed: number, dt: number) {
    // 1 going the way the foot points, and -1 going backwards.
    const ahead = speed > 0.3 ? -(g.vx * Math.sin(f.facing) + g.vz * Math.cos(f.facing)) / speed : 0;
    const go = this.moving ? clamp(speed / 1.2, 0, 1) : 0, run = this.run * go;
    const first = ahead > 0 ? lerp(0.3, 0.09, run) * ahead * go : 0.42 * ahead * go;
    if (f.down) {
      f.hold = Math.min(1, f.hold + dt / 0.05);
      // Down on whatever turned out to be there.
      f.y += (this.height(f.x, f.z, g) - f.y) * (1 - Math.exp(-65 * dt));
      const u = clamp(((this.phase + (f.s > 0 ? 0 : 0.5)) % 1) / stay, 0, 1);
      const last = ahead > 0 ? -lerp(0.75, 0.95, run) * ahead * go : -0.2 * ahead * go;
      const want = this.moving ? first * step(0.25, 0, u) + last * step(lerp(0.5, 0.35, run), 1.02, u) : 0;
      // Whatever it was doing before that, it's soon flat.
      f.pitch += (want - f.pitch) * (this.moving && u > 0.3 ? 1 - Math.exp(-90 * dt) : 1 - Math.exp(-45 * dt));
      f.bent += (1 - f.bent) * (1 - Math.exp(-60 * dt));
      return;
    }
    const w = f.way, hard = clamp((this.pace - 1.8) / 5.2, 0, 1.25) * go;
    // The heel goes up behind, the knee comes through, and the foot reaches out.
    const kick = lerp(-0.35, -1.45, hard) * clamp(ahead, 0.12, 1), ready = lerp(0.1, -0.45, run) * Math.max(0, ahead);
    f.pitch = through(w, [0, 0.33, 0.72, 1], [f.from.pitch, lerp(-0.2, kick, go), ready * go, first]);
    f.bent = 1 - step(0, 0.3, w) * 0.85;
    f.hold = Math.max(1 - step(0, 0.3, w), step(0.75, 1, w));
  }

  /** The same for whoever draws them, as their owner sees them. */
  private draw(f: Foot, g: Going) {
    if (g.loose) return;
    const [sin, cos] = [Math.sin(g.yaw), Math.cos(g.yaw)], [dx, dz] = [(f.x - g.x) / g.size, (f.z - g.z) / g.size];
    const [back, up] = rolled(f.pitch), w = f.way, hard = clamp((this.pace - 1.8) / 5.2, 0, 1.25) * this.going * Math.max(0.35, this.ahead);
    f.yaw = clamp(nearest(f.facing - g.yaw), -1.6, 1.6);
    f.at[0] = dx * cos - dz * sin + Math.sin(f.yaw) * back;
    f.at[2] = dx * sin + dz * cos + Math.cos(f.yaw) * back;
    f.at[1] = ANKLE + up + (f.y - g.y) / g.tall;
    // It's highest a little after it leaves, passing the other knee.
    if (!f.down) f.at[1] += Math.sin(Math.PI * w ** lerp(0.8, 0.66, this.run)) ** 1.2 * lerp(0.05, 0.1 + 0.2 * hard, this.run * this.going);
  }
}
