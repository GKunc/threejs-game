import { HALF_WIDTH, LENGTH, STEP, TRACK, WALL, locate, place, sample } from './track';

export const DT = 1 / 60;
export const LAPS = 3;
export const COUNTDOWN = 3;

// How the cars drive. Speeds are metres a second; pushes and grip are metres a second, per second.
export const TOP_SPEED = 54;
const POWER = 15;
const BRAKES = 27;
const REVERSE_SPEED = 9;
const GRIP = 21;
/** Above 1, full steering asks for more than the tyres can give, so the tail slides. */
const OVERSTEER = 1.35;
/** The tightest circle a slow car can turn, in metres. */
const TURNING_CIRCLE = 7;
const GRASS_GRIP = 12;
const GRASS_SPEED = 13;
/** Each car is two circles of this radius, this far ahead of and behind its middle. */
const BODY = 0.95;
const BODY_GAP = 1.05;

/** The first car is yours. `pace` is how close to the limit a rival drives, and `lane` keeps them from queueing up. */
export const ENTRANTS = [
  { name: 'You', color: 0xd8232a, trim: 0xffffff, number: 7, pace: 0.93, lane: 0 },
  { name: 'Hollis', color: 0x0f5c3f, trim: 0xf6c945, number: 12, pace: 0.96, lane: 0 },
  { name: 'Duval', color: 0x2f6fd0, trim: 0xffffff, number: 4, pace: 0.925, lane: 0.9 },
  { name: 'Brandt', color: 0xc9d0d6, trim: 0xd8232a, number: 21, pace: 0.89, lane: -0.9 },
  { name: 'De Wit', color: 0xf07a1c, trim: 0x1d2b4a, number: 9, pace: 0.85, lane: 0.4 },
];
/** Grid order, front to back. You start last, so there is always somebody to chase. */
const GRID = [1, 2, 3, 4, 0];

export interface Controls { steer: number; gas: number; brake: number }

export interface Car {
  id: number;
  x: number; z: number; heading: number;
  vx: number; vz: number;
  /** Where the front wheels point, from -1 (left) to 1 (right). */
  steer: number;
  /** Track sample beside the car. Keeps counting up lap after lap, and down again if you reverse. */
  index: number;
  /** Metres covered since the start line. */
  progress: number;
  /** Metres right of the middle of the road. */
  side: number;
  /** Sideways speed: how much the car is sliding. */
  slide: number;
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
  | { type: 'bump'; car: Car; force: number };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const wrapAngle = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/** How fast each part of the racing line can be taken, allowing room to brake for what comes next. */
const LIMITS = (() => {
  const v = TRACK.map((s) => Math.min(TOP_SPEED, Math.sqrt(GRIP / Math.max(s.lineBend, 1e-5))));
  for (let i = v.length * 2 - 1; i >= 0; i--) {
    const next = v[(i + 1) % v.length];
    v[i % v.length] = Math.min(v[i % v.length], Math.sqrt(next * next + 2 * BRAKES * 0.7 * STEP));
  }
  return v;
})();

export class Race {
  readonly cars: Car[] = ENTRANTS.map((_, id) => {
    const slot = GRID.indexOf(id);
    const along = -6 - slot * 7;
    const side = slot % 2 ? 2.6 : -2.6;
    const { x, z, heading } = place(along, side);
    return {
      id, x, z, heading, vx: 0, vz: 0, steer: 0, index: Math.round(along / STEP), progress: along, side,
      slide: 0, onGrass: false, laps: [], lapStart: 0, finish: 0, dodge: 0, stuck: 0,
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
      this.player.steer = follow(this.player.steer, controls.steer);
      if (this.time < 0) return;
      this.time = 0;
      this.events.push({ type: 'go' });
    }
    for (const car of this.cars) {
      const auto = car !== this.player || car.finish > 0;
      this.drive(car, auto ? this.autopilot(car) : controls, auto ? ENTRANTS[car.id].pace : 1);
    }
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) this.collide(this.cars[i], this.cars[j]);
    }
    for (const car of this.cars) this.keepScore(car);
  }

  /** Puts a car back in the middle of the road, facing the right way. */
  rescue(car: Car) {
    Object.assign(car, place(car.progress, 0), { vx: 0, vz: 0, steer: 0, stuck: 0, dodge: 0 });
    this.keepScore(car);
  }

  private drive(car: Car, input: Controls, pace: number) {
    car.steer = follow(car.steer, input.steer);
    const cos = Math.cos(car.heading);
    const sin = Math.sin(car.heading);
    let ahead = car.vx * cos + car.vz * sin;
    let across = -car.vx * sin + car.vz * cos;

    const top = TOP_SPEED * pace;
    if (input.gas) ahead += input.gas * POWER * pace * Math.max(0, 1 - (ahead / top) ** 2) * DT;
    if (input.brake) {
      ahead = ahead > 0.3
        ? Math.max(0, ahead - input.brake * BRAKES * DT)
        : Math.max(-REVERSE_SPEED, ahead - input.brake * POWER * 0.6 * DT);
    }
    // Rolling to a stop, and the grass dragging a fast car down to a crawl.
    if (!input.gas && !input.brake) ahead -= clamp(ahead, -1, 1) * 3 * DT;
    if (car.onGrass) ahead -= Math.sign(ahead) * Math.max(0, Math.abs(ahead) - GRASS_SPEED) * 2.2 * DT;

    // The tyres push the car's path round to where it points, but only as hard as they can grip.
    const grip = car.onGrass ? GRASS_GRIP : GRIP;
    across -= clamp(across * 9, -grip, grip) * DT;
    car.slide = across;

    car.vx = ahead * cos - across * sin;
    car.vz = ahead * sin + across * cos;
    const speed = Math.max(Math.abs(ahead), 0.01);
    car.heading += car.steer * Math.sign(ahead) * Math.min(speed / TURNING_CIRCLE, (OVERSTEER * grip) / speed) * DT;
    car.x += car.vx * DT;
    car.z += car.vz * DT;
    this.hitWall(car);
  }

  private hitWall(car: Car) {
    const { index, along, side } = locate(car.x, car.z, car.index);
    car.index = index;
    car.progress = along;
    car.side = side;
    car.onGrass = Math.abs(side) > HALF_WIDTH + 0.4;
    const over = Math.abs(side) - (WALL - BODY);
    if (over <= 0) return;
    const s = sample(index);
    const out = Math.sign(side);
    const nx = -s.tz * out;
    const nz = s.tx * out;
    car.x -= nx * over;
    car.z -= nz * over;
    car.side -= over * out;
    const force = car.vx * nx + car.vz * nz;
    if (force <= 0) return;
    // Bounce off, lose some speed, and turn to run along the wall instead of nosing into it.
    car.vx = (car.vx - nx * force * 1.35) * (1 - Math.min(0.4, force * 0.035));
    car.vz = (car.vz - nz * force * 1.35) * (1 - Math.min(0.4, force * 0.035));
    const road = Math.atan2(s.tz, s.tx);
    const forwards = Math.cos(car.heading - road) >= 0 ? road : road + Math.PI;
    car.heading += wrapAngle(forwards - car.heading) * Math.min(0.5, force * 0.05);
    if (force > 2) this.events.push({ type: 'bump', car, force });
  }

  private collide(a: Car, b: Car) {
    if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > 20) return;
    for (const fa of [BODY_GAP, -BODY_GAP]) {
      for (const fb of [BODY_GAP, -BODY_GAP]) {
        const dx = b.x + Math.cos(b.heading) * fb - a.x - Math.cos(a.heading) * fa;
        const dz = b.z + Math.sin(b.heading) * fb - a.z - Math.sin(a.heading) * fa;
        const d = Math.hypot(dx, dz) || 0.01;
        const over = BODY * 2 - d;
        if (over <= 0) continue;
        const nx = dx / d;
        const nz = dz / d;
        a.x -= nx * over * 0.5; a.z -= nz * over * 0.5;
        b.x += nx * over * 0.5; b.z += nz * over * 0.5;
        const force = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (force <= 0) continue;
        a.vx -= nx * force * 0.6; a.vz -= nz * force * 0.6;
        b.vx += nx * force * 0.6; b.vz += nz * force * 0.6;
        if (force > 1.5) this.events.push({ type: 'bump', car: a, force }, { type: 'bump', car: b, force });
      }
    }
  }

  /** Follows the racing line, slows for corners, and moves over to pass. */
  private autopilot(car: Car): Controls {
    const { pace, lane } = ENTRANTS[car.id];
    const speed = Math.hypot(car.vx, car.vz);

    let aside = 0;
    for (const other of this.cars) {
      const gap = other.progress - car.progress - Math.round((other.progress - car.progress) / LENGTH) * LENGTH;
      const beside = other.side - car.side;
      if (other === car || gap < -2 || gap > 5 + speed * 0.3 || Math.abs(beside) > 2.6) continue;
      // Go round whichever side has more road.
      aside = other.side > 0 ? -3.4 : 3.4;
    }
    car.dodge += clamp(aside - car.dodge, -5 * DT, 5 * DT);

    const reach = 7 + speed * 0.36;
    const edge = HALF_WIDTH - 1.2;
    const target = place(car.progress + reach, clamp(sample((car.progress + reach) / STEP).line + lane + car.dodge, -edge, edge));
    const turn = wrapAngle(Math.atan2(target.z - car.z, target.x - car.x) - car.heading);
    const i = Math.round((car.progress + speed * 0.12) / STEP);
    const cooling = car.finish > 0 ? 0.6 : 1;
    const limit = LIMITS[((i % LIMITS.length) + LIMITS.length) % LIMITS.length] * pace * cooling;

    car.stuck = speed < 2 ? car.stuck + DT : 0;
    if (car.stuck > 2.5) this.rescue(car);
    return { steer: clamp(turn * 3.2, -1, 1), gas: speed < limit ? 1 : 0, brake: speed > limit + 1 ? clamp((speed - limit) / 4, 0, 1) : 0 };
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

/** Moves the front wheels towards where the driver wants them. Letting go straightens up faster than turning in. */
function follow(now: number, want: number) {
  const rate = (want === 0 || Math.sign(want) !== Math.sign(now) ? 8 : 4.5) * DT;
  return now + clamp(want - now, -rate, rate);
}
