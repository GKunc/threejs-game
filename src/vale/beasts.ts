import type { Brain } from '../shared/bot';
import type { Blow } from '../shared/config';
import type { Circle } from '../shared/land';
import { Action, BLOWS, type Input, Key, type PlayerState, isAlive, setAction } from '../shared/player';
import type { Build, World } from '../shared/world';

/** The creatures the glass got into. */
export type BeastKind = 'hound' | 'alpha' | 'fenbull' | 'glassback' | 'lantern';

interface Move { action: number; blow: Blow; from: number; to: number; weight: number; rest: number }
interface Nature {
  name: string;
  build: Partial<Build>;
  size: number;
  /** How quickly it can turn, in radians a tick. */
  turn: number;
  /** The distance it likes to keep while it waits. */
  circle: number;
  moves: Move[];
}
const move = (action: number, from: number, to: number, weight: number, rest: number): Move => ({ action, blow: BLOWS[action]!, from, to, weight, rest });

export const BEASTS: Record<BeastKind, Nature> = {
  hound: {
    name: 'Splinterhound', size: 1, turn: 0.2, circle: 5,
    build: { maxHp: 52, might: 0.75, pace: 1.22, bulk: 0.1 },
    moves: [move(Action.Bite, 0, 1.9, 3, 26), move(Action.Pounce, 3, 6.5, 2, 44)],
  },
  alpha: {
    name: 'Old Splinter', size: 1.5, turn: 0.15, circle: 5,
    build: { maxHp: 190, might: 1.05, pace: 1.2, bulk: 0.35, poise: 62 },
    moves: [move(Action.Bite, 0, 2.2, 3, 22), move(Action.Pounce, 3, 7.5, 2, 34), move(Action.Swipe, 0, 2.6, 1, 34)],
  },
  fenbull: {
    name: 'The Reedwalker', size: 1, turn: 0.075, circle: 6,
    build: { maxHp: 430, might: 1, pace: 0.62, bulk: 0.95, poise: 105 },
    moves: [move(Action.Swipe, 0, 3, 3, 34), move(Action.Slam, 0, 3.8, 2, 48), move(Action.Charge, 6, 17, 3, 50)],
  },
  glassback: {
    name: 'Glassback', size: 0.86, turn: 0.085, circle: 6,
    build: { maxHp: 320, might: 0.95, pace: 0.7, bulk: 0.8, poise: 90 },
    moves: [move(Action.Swipe, 0, 2.9, 2, 32), move(Action.Slam, 0, 3.6, 2, 46), move(Action.Charge, 6, 16, 3, 44)],
  },
  lantern: {
    name: 'The Thing in the Mere', size: 1, turn: 0.13, circle: 6,
    build: { maxHp: 470, might: 1.05, pace: 1.02, bulk: 0.55, poise: 120 },
    moves: [move(Action.Swipe, 0, 3, 4, 24), move(Action.Pounce, 4, 9, 3, 34), move(Action.Slam, 0, 3.6, 2, 42), move(Action.Charge, 9, 18, 2, 44)],
  },
};

/** Works out what one creature does. It minds its own business until somebody wakes it. */
export class Beast implements Brain {
  targetId = 0;
  awake = false;
  /** Waits for its turn, circling. */
  hold = false;
  /** Has had enough, and wants only to get away from here. */
  fleeing = false;
  /** Down on its knees: it does nothing at all. */
  still = false;
  private rest = 30;
  private side = 1;
  private turnIn = 0;
  private yaw: number;
  private goal: { x: number; z: number };

  constructor(readonly id: number, readonly kind: BeastKind, readonly ring: Circle, private readonly prey: number, yaw: number) {
    this.yaw = yaw;
    this.goal = { x: ring.x, z: ring.z };
  }

  think(world: World): Input {
    const me = world.players.get(this.id)!;
    const idle: Input = { keys: 0, yaw: this.yaw, pitch: 0 };
    if (!isAlive(me) || this.still) return idle;
    if (!this.awake) return this.graze(world, me);
    const foe = world.players.get(this.prey);
    if (!foe || !isAlive(foe)) return this.graze(world, me);
    this.targetId = foe.id;
    const nature = BEASTS[this.kind];
    const dx = foe.x - me.x;
    const dz = foe.z - me.z;
    const reach = Math.hypot(dx, dz);
    const gap = reach - me.bulk - foe.bulk;
    const aim = Math.atan2(-dx, -dz);
    const blow = BLOWS[me.action];
    if (blow) {
      // It follows you while it gathers itself, then it's committed.
      if (me.actionT < blow.windup * 0.6) this.face(aim, nature.turn * 0.8);
      return { keys: 0, yaw: this.yaw, pitch: 0 };
    }
    if (me.action === Action.Stun) return { keys: 0, yaw: this.yaw, pitch: 0 };
    if (this.fleeing) {
      this.face(aim + Math.PI, nature.turn);
      return { keys: Key.Forward, yaw: this.yaw, pitch: 0 };
    }
    const off = this.face(aim, nature.turn);
    if (--this.turnIn <= 0) {
      this.turnIn = 40 + world.random() * 60;
      this.side = world.random() < 0.5 ? -1 : 1;
    }
    if (this.rest > 0) this.rest--;
    else if (!this.hold && Math.abs(off) < 0.5 && foe.shield === 0 && me.grounded && Math.abs(foe.y - me.y) < 2.4) {
      const can = nature.moves.filter((m) => gap >= m.from && gap <= m.to);
      let roll = world.random() * can.reduce((n, m) => n + m.weight, 0);
      // From far enough off to think about it, it thinks about it.
      const pick = can.find((m) => (roll -= m.weight) <= 0);
      if (pick && (pick.from === 0 || world.random() < 0.09)) {
        setAction(me, pick.action);
        this.rest = pick.rest * (0.7 + world.random() * 0.7);
        return { keys: 0, yaw: this.yaw, pitch: 0 };
      }
    }
    const want = this.hold || this.rest > 26 ? nature.circle : 0.7;
    let keys = 0;
    if (gap > want + 0.4) keys |= Key.Forward;
    else if (gap < want - 1.3) keys |= Key.Back;
    if (want > 2 && gap < want + 3) keys |= this.side > 0 ? Key.Right : Key.Left;
    return { keys, yaw: this.yaw, pitch: 0 };
  }

  /** Wanders a little, and stands a lot. */
  private graze(world: World, me: PlayerState): Input {
    if (--this.turnIn <= 0) {
      this.turnIn = 90 + world.random() * 200;
      const a = world.random() * Math.PI * 2;
      const d = Math.sqrt(world.random()) * this.ring.r * 0.4;
      this.goal = { x: this.ring.x + Math.cos(a) * d, z: this.ring.z + Math.sin(a) * d };
    }
    const dx = this.goal.x - me.x;
    const dz = this.goal.z - me.z;
    const far = Math.hypot(dx, dz);
    if (far < 1.5) return { keys: 0, yaw: this.yaw, pitch: 0 };
    const off = this.face(Math.atan2(-dx, -dz), 0.06);
    // One step in three, so it walks.
    return { keys: Math.abs(off) < 0.7 && (far > this.ring.r || world.tick % 3 === 0) ? Key.Forward : 0, yaw: this.yaw, pitch: 0 };
  }

  private face(aim: number, turn: number) {
    const off = Math.atan2(Math.sin(aim - this.yaw), Math.cos(aim - this.yaw));
    this.yaw += Math.max(-turn, Math.min(turn, off));
    return off;
  }
}
