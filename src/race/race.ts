import { HALF_WIDTH, LENGTH, STEP, TRACK, WALL, locate, place, sample } from './track';

export const DT = 1 / 60;
export const LAPS = 3;
export const COUNTDOWN = 3;
/** The driving forces are worked out this many times per step, which keeps fast slides smooth. */
const SUBSTEPS = 2;

// ---- How the cars drive. Speeds are metres a second; forces are metres a second, per second. ----

/** Engine push is POWER divided by speed: strong off the line, fading as air resistance builds up. */
const POWER = 330;
/** The most push the back tyres can put down when pulling away. */
const TRACTION = 11.5;
const DRAG = 0.00085;
/** Flat out in still air, without nitro. */
export const TOP_SPEED = Math.cbrt(POWER / DRAG);
const BRAKES = 19;
const REVERSE_SPEED = 9;
/** Speed at which each gear runs out of revs. */
const GEARS = [17, 28, 40, 53, 68, 96];
const SHIFT_TIME = 0.13;

/** Sideways grip when crawling, and how much the air pressing down adds at 70 metres a second. */
const GRIP = 18;
const DOWNFORCE = 8;
const GRASS_GRIP = 0.5;
const GRASS_SPEED = 16;
/** From the middle of the car to each axle. */
const AXLE = 1.25;
/** How reluctant the car is to start or stop turning. Higher feels heavier. */
const INERTIA = 1.7;
/** How firmly the car is steadied towards the turn you asked for. Lower is livelier. */
const STEADY = 4;
/** Share of grip that moves between front and back tyres for each unit of braking or acceleration. */
const WEIGHT_SHIFT = 0.004;
/** Steering lock when crawling, in radians. */
const LOCK = 0.55;

/** How far sideways the car hangs in a full-lock drift, in radians. */
const DRIFT_ANGLE = 0.72;
/** Share of the speed a drift would scrub off that keeping your foot down saves. */
const DRIFT_CARRY = 0.5;
/** How tightly a drift follows the corner, compared with gripping. */
const DRIFT_LINE = 1.02;
const DRIFT_MIN_SPEED = 12;

const NITRO_PUSH = 7;
/** Seconds a full tank lasts, and the share refilled per second by drifting, slipstreaming and just driving. */
const NITRO_LASTS = 3.2;
const NITRO_GAIN = { drift: 0.2, draft: 0.1, drive: 0.018 };

/** Half the car's length and width. */
const HALF = { long: 1.9, wide: 0.95 };
/** Against other cars, each car is two circles of this radius, this far ahead of and behind its middle. */
const BODY = 0.95;
const BODY_GAP = 1.05;

/** The first car is yours. `pace` is how close to the limit a rival drives, and `lane` keeps them from queueing up. */
export const ENTRANTS = [
  { name: 'You', color: 0xd8232a, trim: 0xffffff, number: 7, pace: 0.9, lane: 0 },
  { name: 'Hollis', color: 0x0f5c3f, trim: 0xf6c945, number: 12, pace: 0.96, lane: 0 },
  { name: 'Duval', color: 0x2f6fd0, trim: 0xffffff, number: 4, pace: 0.93, lane: 1.1 },
  { name: 'Brandt', color: 0xc9d0d6, trim: 0xd8232a, number: 21, pace: 0.9, lane: -1.1 },
  { name: 'De Wit', color: 0xf07a1c, trim: 0x1d2b4a, number: 9, pace: 0.86, lane: 0.5 },
];
/** Grid order, front to back. You start last, so there is always somebody to chase. */
const GRID = [1, 2, 3, 4, 0];
/** Rivals ease off when they are well ahead of you and push harder when behind, by up to this share. */
const CATCH_UP = 0.045;

/** Steering runs from -1 (left) to 1 (right); the rest from 0 to 1. */
export interface Controls { steer: number; gas: number; brake: number; handbrake: number; nitro: number }

export interface Car {
  id: number;
  x: number; z: number; heading: number;
  vx: number; vz: number;
  /** How fast the car is turning, in radians a second. Positive is to the right. */
  spin: number;
  steer: number;
  /** 0 when the back tyres grip, 1 when the car is drifting. */
  drift: number;
  /** Angle between where the back wheels point and where they are going, in radians. */
  slip: number;
  gear: number;
  /** Engine speed, from 0 to 1. */
  revs: number;
  /** Seconds left of the current gear change. */
  shifting: number;
  /** How full the nitro tank is, from 0 to 1. */
  nitro: number;
  boosting: boolean;
  /** 1 when tucked in right behind another car, out of the wind. */
  draft: number;
  /** Forwards and sideways push on the car, for leaning the bodywork. */
  push: number; pull: number;
  /** 1 while rubbing along a wall, fading after. `scrapeSide` is which side of the road it is on. */
  scrape: number; scrapeSide: number;
  /** Track sample beside the car. Keeps counting up lap after lap, and down again if you reverse. */
  index: number;
  /** Metres covered since the start line. */
  progress: number;
  /** Metres right of the middle of the road. */
  side: number;
  onGrass: boolean;
  /** Finished laps, in seconds. */
  laps: number[];
  lapStart: number;
  /** Total race time once across the line, otherwise 0. */
  finish: number;
  /** How far a rival has moved off its line to pass somebody. */
  dodge: number;
  /** Seconds spent barely moving, for rivals. */
  stuck: number;
}

export type RaceEvent =
  | { type: 'go' }
  | { type: 'lap'; car: Car; time: number }
  | { type: 'finish'; car: Car }
  | { type: 'shift'; car: Car }
  | { type: 'bump'; car: Car; force: number };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ramp = (v: number, from: number, to: number) => clamp((v - from) / (to - from), 0, 1);
const approach = (v: number, to: number, step: number) => v + clamp(to - v, -step, step);
export const wrapAngle = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

const gripAt = (speed: number) => GRIP + DOWNFORCE * (speed / 70) ** 2;

/** How fast each part of the racing line can be taken, allowing room to brake for what comes next. */
const LIMITS = (() => {
  const v = TRACK.map((s) => {
    // Solve speed² × bend = grip, where grip itself grows with speed.
    const left = s.lineBend - DOWNFORCE / 70 ** 2;
    return left > 0 ? Math.min(TOP_SPEED * 1.3, Math.sqrt(GRIP / left)) : TOP_SPEED * 1.3;
  });
  for (let i = v.length * 2 - 1; i >= 0; i--) {
    const next = v[(i + 1) % v.length];
    v[i % v.length] = Math.min(v[i % v.length], Math.sqrt(next * next + 2 * BRAKES * 0.8 * STEP));
  }
  return v;
})();

export class Race {
  readonly cars: Car[] = ENTRANTS.map((_, id) => {
    const slot = GRID.indexOf(id);
    const along = -6 - slot * 7;
    const side = slot % 2 ? 3 : -3;
    const { x, z, heading } = place(along, side);
    return {
      id, x, z, heading, vx: 0, vz: 0, spin: 0, steer: 0, drift: 0, slip: 0, gear: 0, revs: 0, shifting: 0, nitro: 0.4, boosting: false,
      draft: 0, push: 0, pull: 0, scrape: 0, scrapeSide: 1, index: Math.round(along / STEP), progress: along, side, onGrass: false,
      laps: [], lapStart: 0, finish: 0, dodge: 0, stuck: 0,
    };
  });
  /** Seconds since the green light. Negative during the countdown. */
  time = -COUNTDOWN;
  /** What happened since the caller last emptied this. */
  events: RaceEvent[] = [];

  get player() { return this.cars[0]; }

  /** Everyone in race order: finishers by time, then the rest by distance. */
  get order(): Car[] {
    return [...this.cars].sort((a, b) => (a.finish || Infinity) - (b.finish || Infinity) || b.progress - a.progress);
  }

  /** Advances the race by one DT. Once you finish, your car drives itself round the slowing-down lap. */
  step(controls: Controls) {
    const waiting = this.time < 0;
    this.time += DT;
    if (waiting) {
      // Let people rev the engine on the grid.
      this.player.revs = approach(this.player.revs, controls.gas * 0.8, 2.5 * DT);
      if (this.time < 0) return;
      this.time = 0;
      this.events.push({ type: 'go' });
    }
    for (const car of this.cars) {
      const auto = car !== this.player || car.finish > 0;
      car.draft = approach(car.draft, this.shelter(car), 2 * DT);
      if (auto) {
        const pace = this.paceOf(car);
        this.drive(car, this.autopilot(car, pace), pace);
      } else {
        this.drive(car, controls, 1);
      }
    }
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) this.collide(this.cars[i], this.cars[j]);
    }
    for (const car of this.cars) this.keepScore(car);
  }

  /** Puts a car back in the middle of the road, facing the right way. */
  rescue(car: Car) {
    Object.assign(car, place(car.progress, 0), { vx: 0, vz: 0, spin: 0, steer: 0, drift: 0, slip: 0, gear: 0, shifting: 0, stuck: 0, dodge: 0 });
    this.keepScore(car);
  }

  private drive(car: Car, input: Controls, pace: number) {
    const speed = Math.hypot(car.vx, car.vz);
    car.steer = turnWheel(car.steer, input.steer, speed);
    this.changeGear(car, input);
    this.burnNitro(car, input, speed);
    this.startOrEndDrift(car, input, speed);
    const [vx, vz] = [car.vx, car.vz];
    for (let i = 0; i < SUBSTEPS; i++) this.applyForces(car, input, pace, DT / SUBSTEPS);
    const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
    const [ax, az] = [(car.vx - vx) / DT, (car.vz - vz) / DT];
    car.push = ax * cos + az * sin;
    car.pull = -ax * sin + az * cos;
    car.x += car.vx * DT;
    car.z += car.vz * DT;
    this.hitWall(car);
  }

  private changeGear(car: Car, input: Controls) {
    const forwards = Math.max(0, car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading));
    car.shifting = Math.max(0, car.shifting - DT);
    if (!car.shifting) {
      const up = forwards > GEARS[car.gear] * 0.98 && car.gear < GEARS.length - 1;
      const down = car.gear > 0 && forwards < GEARS[car.gear - 1] * 0.8;
      if (up || down) {
        car.gear += up ? 1 : -1;
        car.shifting = SHIFT_TIME;
        if (up) this.events.push({ type: 'shift', car });
      }
    }
    // A drifting car spins its back wheels, so the engine screams.
    const want = clamp(forwards / GEARS[car.gear] + car.drift * input.gas * 0.18, 0.16, 1);
    car.revs = approach(car.revs, want, 5 * DT);
  }

  private burnNitro(car: Car, input: Controls, speed: number) {
    // Starting needs a little in the tank, so an empty one doesn't stutter.
    car.boosting = input.nitro > 0 && speed > 5 && car.nitro > (car.boosting ? 0 : 0.06);
    const gain = NITRO_GAIN.drive * ramp(speed, 10, 30)
      + NITRO_GAIN.draft * car.draft
      + NITRO_GAIN.drift * car.drift * ramp(Math.abs(car.slip), 0.15, 0.5) * ramp(speed, 12, 30);
    car.nitro = clamp(car.nitro + (car.boosting ? -1 / NITRO_LASTS : gain) * DT, 0, 1);
  }

  /** The handbrake breaks the back tyres loose. They stay loose while the car is sideways and you're on the gas. */
  private startOrEndDrift(car: Car, input: Controls, speed: number) {
    const sideways = Math.abs(car.slip) > 0.15;
    if (input.handbrake && speed > DRIFT_MIN_SPEED && (Math.abs(car.steer) > 0.15 || sideways)) {
      car.drift = approach(car.drift, 1, 8 * DT);
    } else if (car.drift > 0.2 && sideways && speed > DRIFT_MIN_SPEED * 0.7) {
      car.drift = approach(car.drift, input.gas ? 1 : 0, (input.gas ? 3 : 0.9) * DT);
    } else {
      car.drift = approach(car.drift, 0, 3.5 * DT);
    }
  }

  private applyForces(car: Car, input: Controls, pace: number, dt: number) {
    const cos = Math.cos(car.heading);
    const sin = Math.sin(car.heading);
    const ahead = car.vx * cos + car.vz * sin;
    const across = -car.vx * sin + car.vz * cos;
    const speed = Math.hypot(ahead, across);
    const grip = gripAt(speed) * (car.onGrass ? GRASS_GRIP : 1);

    // Along the car: engine, nitro, brakes and drag.
    let push = 0;
    if (input.gas && !input.brake) {
      const pull = 0.82 + 0.18 * Math.sin(Math.min(1, car.revs) * 2.2);
      push += input.gas * Math.min(TRACTION * (car.onGrass ? 0.6 : 1), (POWER * pace ** 3) / Math.max(ahead, 5)) * pull * (car.shifting ? 0.25 : 1);
    }
    if (car.boosting) push += NITRO_PUSH;
    const slow = input.brake * BRAKES * (car.onGrass ? 0.6 : 1) + input.handbrake * 7 + (input.gas ? 0 : 1.8);
    if (input.brake && ahead < 0.5) push -= ahead > -REVERSE_SPEED ? input.brake * 7 : 0;
    // Brakes can stop the car but never throw it backwards.
    else push -= clamp(ahead / dt, -slow, slow);
    let drag = DRAG * speed * (1 - 0.4 * car.draft);
    if (car.onGrass) drag += Math.max(0, 1 - GRASS_SPEED / Math.max(speed, 1)) * 0.9;

    // Across the car. The front tyres push the nose round; the back tyres pull the tail into line.
    const shift = clamp(push * WEIGHT_SHIFT, -0.06, 0.04);
    car.slip = Math.atan2(across - AXLE * car.spin, Math.max(ahead, 4));
    // Pushing the nose further into a big slide gets harder and harder, so you can hold a drift without spinning.
    const deeper = -Math.sign(car.slip) === Math.sign(car.steer);
    const front = grip * (0.5 - shift) * car.steer * (deeper ? 1 - ramp(Math.abs(car.slip), 0.62, 1.05) : 1);
    const gripping = 1.1 * Math.sin(1.4 * Math.atan(13 * car.slip));
    const drifting = clamp(car.slip / DRIFT_ANGLE, -1, 1);
    const rear = -grip * (0.5 + shift) * mix(gripping, drifting, car.drift) * (input.handbrake ? 0.55 : 1);

    // Tyres only behave like that when rolling along. Crawling or going backwards, the car just follows its wheels.
    const rolling = ramp(ahead, 3, 7);
    const wantSpin = clamp((grip * car.steer) / Math.max(speed, 4), -ahead / 5, ahead / 5);
    const crawlSpin = (ahead * Math.tan(car.steer * LOCK)) / (AXLE * 2);
    const sideways = mix(-clamp(across * 9, -grip, grip), front + rear, rolling);
    car.spin += mix((crawlSpin - car.spin) * 12, ((front - rear) * AXLE) / INERTIA + (wantSpin - car.spin) * STEADY, rolling) * dt;

    // Sliding sideways scrubs off speed. Keeping your foot down in a drift wins most of it back.
    const scrub = speed > 1 ? Math.max(0, (-sideways * across) / speed) : 0;
    const carry = (scrub * DRIFT_CARRY * car.drift * input.gas * (1 - input.handbrake)) / Math.max(speed, 1);

    // While the tail is on its way out the tyres push less, and the car would run wide. Make up the difference,
    // so a drift follows the same line that gripping would.
    let hold = 0;
    if (car.drift && deeper) {
      const turning = (sideways * ahead - push * across) / Math.max(speed, 1);
      hold = car.drift * Math.max(0, grip * Math.abs(car.steer) * DRIFT_LINE - turning * Math.sign(car.steer)) * Math.sign(car.steer) / Math.max(speed, 1);
    }

    const [vx, vz] = [car.vx, car.vz];
    car.vx += (push * cos - sideways * sin + vx * (carry - drag) - vz * hold) * dt;
    car.vz += (push * sin + sideways * cos + vz * (carry - drag) + vx * hold) * dt;
    car.heading += car.spin * dt;
  }

  /** How well another car ahead is blocking the wind, from 0 to 1. */
  private shelter(car: Car) {
    const speed = Math.hypot(car.vx, car.vz);
    if (speed < 28) return 0;
    let best = 0;
    for (const other of this.cars) {
      const gap = other === car ? 0 : ahead(other, car);
      if (gap < 3 || gap > 28 || Math.abs(other.side - car.side) > 2.2) continue;
      best = Math.max(best, 1 - ramp(gap, 10, 28));
    }
    return best;
  }

  private hitWall(car: Car) {
    const { index, along, side } = locate(car.x, car.z, car.index);
    car.index = index;
    car.progress = along;
    car.side = side;
    car.onGrass = Math.abs(side) > HALF_WIDTH + 0.7;
    car.scrape = Math.max(0, car.scrape - 4 * DT);

    const s = sample(index);
    const out = Math.sign(side) || 1;
    const nx = -s.tz * out;
    const nz = s.tx * out;
    // How far the car's corners stick out towards the wall.
    const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
    const reach = Math.abs(cos * nx + sin * nz) * HALF.long + Math.abs(-sin * nx + cos * nz) * HALF.wide;
    const over = Math.abs(side) + reach - WALL;
    if (over <= 0) return;
    car.x -= nx * over;
    car.z -= nz * over;
    car.side -= over * out;
    if (Math.hypot(car.vx, car.vz) > 6) {
      car.scrape = 1;
      car.scrapeSide = out;
    }
    const force = car.vx * nx + car.vz * nz;
    if (force <= 0) return;
    // Glance off: lose what went into the wall, a little of the rest, and swing round to run alongside it.
    const keep = 1 - Math.min(0.45, 0.002 + force * 0.017);
    car.vx = (car.vx - nx * force * 1.12) * keep;
    car.vz = (car.vz - nz * force * 1.12) * keep;
    const road = Math.atan2(s.tz, s.tx);
    const facing = wrapAngle(road - car.heading);
    const straighten = Math.abs(facing) < Math.PI / 2 ? facing : wrapAngle(facing + Math.PI);
    car.spin = mix(car.spin, clamp(straighten * 7, -3.5, 3.5), Math.min(0.8, 0.15 + force * 0.08));
    car.drift *= 0.5;
    if (force > 2.5) this.events.push({ type: 'bump', car, force });
  }

  private collide(a: Car, b: Car) {
    if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > 20) return;
    for (const fa of [BODY_GAP, -BODY_GAP]) {
      for (const fb of [BODY_GAP, -BODY_GAP]) {
        const [ax, az] = [Math.cos(a.heading) * fa, Math.sin(a.heading) * fa];
        const [bx, bz] = [Math.cos(b.heading) * fb, Math.sin(b.heading) * fb];
        const dx = b.x + bx - a.x - ax;
        const dz = b.z + bz - a.z - az;
        const d = Math.hypot(dx, dz) || 0.01;
        const over = BODY * 2 - d;
        if (over <= 0) continue;
        const nx = dx / d;
        const nz = dz / d;
        a.x -= nx * over * 0.5; a.z -= nz * over * 0.5;
        b.x += nx * over * 0.5; b.z += nz * over * 0.5;
        const force = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (force <= 0) continue;
        const kick = force * 0.55;
        a.vx -= nx * kick; a.vz -= nz * kick;
        b.vx += nx * kick; b.vz += nz * kick;
        // A shove on the nose or tail turns the car as well, though less than it really would.
        a.spin -= clamp((ax * nz - az * nx) * kick * 0.12, -0.8, 0.8);
        b.spin += clamp((bx * nz - bz * nx) * kick * 0.12, -0.8, 0.8);
        if (force > 1.5) this.events.push({ type: 'bump', car: a, force }, { type: 'bump', car: b, force });
      }
    }
  }

  private paceOf(car: Car) {
    const { pace } = ENTRANTS[car.id];
    if (car.finish || this.player.finish) return pace * (car.finish ? 0.7 : 1);
    return pace * (1 + clamp((this.player.progress - car.progress) / 2500, -CATCH_UP, CATCH_UP));
  }

  /** Follows the racing line, slows for corners, and moves over to pass. */
  private autopilot(car: Car, pace: number): Controls {
    const { lane } = ENTRANTS[car.id];
    const speed = Math.hypot(car.vx, car.vz);

    let aside = 0;
    for (const other of this.cars) {
      if (other === car) continue;
      const gap = ahead(other, car);
      const closing = speed - Math.hypot(other.vx, other.vz);
      if (gap < -3 || gap > 6 + Math.max(0, closing) * 1.6 || Math.abs(other.side - car.side) > 2.8) continue;
      // Go round whichever side has more road.
      aside = other.side > 0 ? -3.6 : 3.6;
    }
    car.dodge = approach(car.dodge, aside, 4 * DT);

    const reach = 8 + speed * 0.42;
    const edge = HALF_WIDTH - 1.4;
    const target = place(car.progress + reach, clamp(sample((car.progress + reach) / STEP).line + lane + car.dodge, -edge, edge));
    const turn = wrapAngle(Math.atan2(target.z - car.z, target.x - car.x) - Math.atan2(car.vz, car.vx || 1e-6));
    // The sideways push that would carry the car round an arc to the target.
    const need = (speed * speed * 2 * Math.sin(speed > 4 ? turn : 0)) / reach;
    const slow = (at: number) => { const i = Math.round(at / STEP); return LIMITS[((i % LIMITS.length) + LIMITS.length) % LIMITS.length] * pace * (car.finish ? 0.7 : 1); };
    const limit = slow(car.progress + speed * 0.1);
    const clear = Math.min(slow(car.progress + speed), slow(car.progress + speed * 2)) > speed + 9;

    car.stuck = speed < 2 ? car.stuck + DT : 0;
    if (car.stuck > 2.5) this.rescue(car);
    return {
      steer: clamp(need / gripAt(speed), -1, 1), gas: speed < limit ? 1 : 0, brake: speed > limit + 0.5 ? clamp((speed - limit) / 3, 0, 1) : 0,
      handbrake: 0, nitro: clear && !car.finish && car.nitro > (car.boosting ? 0 : 0.5) ? 1 : 0,
    };
  }

  private keepScore(car: Car) {
    const { index, along, side } = locate(car.x, car.z, car.index);
    car.index = index;
    car.progress = along;
    car.side = side;
    if (car.finish || car.progress < (car.laps.length + 1) * LENGTH) return;
    const time = this.time - car.lapStart;
    car.laps.push(time);
    car.lapStart = this.time;
    this.events.push({ type: 'lap', car, time });
    if (car.laps.length === LAPS) {
      car.finish = this.time;
      this.events.push({ type: 'finish', car });
    }
  }
}

/** Metres that one car is ahead of another on the road, whatever lap they are on. */
function ahead(other: Car, car: Car) {
  const gap = other.progress - car.progress;
  return gap - Math.round(gap / LENGTH) * LENGTH;
}

/** Moves the steering towards where the driver wants it: slower at speed, so a tap on a key is a small correction. */
function turnWheel(now: number, want: number, speed: number) {
  const easing = Math.abs(want) < Math.abs(now) || Math.sign(want) !== Math.sign(now);
  return approach(now, want, ((easing ? 8 : 5.5) / (1 + speed / 50)) * DT);
}
