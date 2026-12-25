import { Bot, type Brain } from '../shared/bot';
import * as C from '../shared/config';
import type { Blow } from '../shared/config';
import type { Circle } from '../shared/land';
import { Action, BLOWS, type Input, Key, type PlayerState, Special, Trait, isAlive, setAction, strikeOf } from '../shared/player';
import type { Build, World } from '../shared/world';

/** The creatures an ember got into. */
export type BeastKind = 'hound' | 'alpha' | 'fenbull' | 'cinderback' | 'heron' | 'boar' | 'lantern' | 'saint';

interface Move {
  action: number; blow: Blow; from: number; to: number; weight: number; rest: number;
  /** What it goes straight on to, and how often. */
  then?: number; odds: number;
}
/** How something fights once it has been hurt this much. */
export interface Phase { below: number; says: string; moves: Move[]; pace?: number; turn?: number }
interface Nature {
  name: string;
  /** The great ones are introduced. */
  title?: string;
  build: Partial<Build>;
  size: number;
  /** How quickly it can turn, in radians a tick. */
  turn: number;
  /** The distance it likes to keep while it waits. */
  circle: number;
  moves: Move[];
  phases?: Phase[];
  /** Ticks it takes to get up and look at you, before anything else. */
  rising?: number;
  /** Stands where it is until it's woken. */
  rooted?: boolean;
  /** How much it takes before it stops waiting and answers. */
  temper?: number;
  /** Lets you go first. */
  patient?: boolean;
  /** Runs into things, and is sorry. */
  crashes?: boolean;
}
const move = (action: number, from: number, to: number, weight: number, rest: number, then?: number, odds = 0): Move =>
  ({ action, blow: BLOWS[action]!, from, to, weight, rest, then, odds });

export const BEASTS: Record<BeastKind, Nature> = {
  hound: {
    name: 'Cinderhound', size: 1, turn: 0.2, circle: 5,
    build: { maxHp: 52, might: 0.75, pace: 1.22, bulk: 0.1 },
    moves: [move(Action.Bite, 0, 1.9, 3, 26), move(Action.Pounce, 3, 6.5, 2, 44)],
  },
  alpha: {
    name: 'Old Cinder', size: 1.5, turn: 0.15, circle: 5,
    build: { maxHp: 190, might: 1.05, pace: 1.2, bulk: 0.35, poise: 62 },
    moves: [move(Action.Bite, 0, 2.2, 3, 22), move(Action.Pounce, 3, 7.5, 2, 34), move(Action.Swipe, 0, 2.6, 1, 34)],
  },
  fenbull: {
    name: 'The Reedwalker', size: 1, turn: 0.075, circle: 6,
    build: { maxHp: 430, might: 1, pace: 0.62, bulk: 0.95, poise: 105 },
    moves: [move(Action.Swipe, 0, 3, 3, 34), move(Action.Slam, 0, 3.8, 2, 48), move(Action.Charge, 6, 17, 3, 50)],
  },
  cinderback: {
    name: 'Cinderback', size: 0.86, turn: 0.085, circle: 6,
    build: { maxHp: 320, might: 0.95, pace: 0.7, bulk: 0.8, poise: 90 },
    moves: [move(Action.Swipe, 0, 2.9, 2, 32), move(Action.Slam, 0, 3.6, 2, 46), move(Action.Charge, 6, 16, 3, 44)],
  },
  // The story's own, in the order you meet them.
  heron: {
    name: 'Patience', title: 'She has been fishing here since the Beacon fell.', size: 1, turn: 0.15, circle: 5.4, rising: 34, rooted: true, patient: true, temper: 38,
    build: { maxHp: 380, might: 1, pace: 0.8, bulk: 0.35, poise: 130 },
    moves: [move(Action.Stab, 0, 3.4, 4, 40), move(Action.Gust, 0, 4.2, 1, 52), move(Action.Dive, 5, 14, 2, 56)],
    phases: [{
      below: 0.5, says: 'She has stopped waiting.', pace: 1, turn: 0.18,
      moves: [move(Action.Stab, 0, 3.4, 4, 26, Action.Stab, 0.55), move(Action.Gust, 0, 4.2, 2, 36, Action.Dive, 0.6), move(Action.Dive, 5, 14, 3, 34, Action.Gust, 0.35)],
    }],
  },
  boar: {
    name: 'The Snuffer', title: 'It has hated those lamps for thirty years.', size: 1.2, turn: 0.066, circle: 8, rising: 8, rooted: true, crashes: true, temper: 30,
    build: { maxHp: 460, might: 0.95, pace: 0.95, bulk: 0.95, poise: 150, front: 0.25 },
    moves: [move(Action.Swipe, 0, 2.9, 3, 28), move(Action.Charge, 0, 5, 2, 40), move(Action.Charge, 4.5, 26, 5, 40)],
    phases: [{
      below: 0.5, says: 'It has given up on being careful.', pace: 1.1, turn: 0.08,
      moves: [move(Action.Swipe, 0, 2.9, 3, 22, Action.Slam, 0.5), move(Action.Slam, 0, 3.4, 1, 34), move(Action.Charge, 0, 5, 3, 26, Action.Charge, 0.6), move(Action.Charge, 4.5, 26, 6, 26, Action.Charge, 0.6)],
    }],
  },
  lantern: {
    name: 'The Thing in the Mere', title: 'It goes to lights. It is wearing an apron.', size: 1, turn: 0.13, circle: 6, rising: 30, temper: 60,
    build: { maxHp: 760, might: 1, pace: 1.02, bulk: 0.55, poise: 165, least: 1 },
    moves: [move(Action.Swipe, 0, 3, 4, 24), move(Action.Pounce, 4, 9, 3, 34), move(Action.Slam, 0, 3.6, 2, 42), move(Action.Charge, 9, 18, 2, 44)],
    phases: [{
      below: 0.62, says: 'He has put the lanterns out.', pace: 1.14, turn: 0.16,
      moves: [move(Action.Swipe, 0, 3, 4, 18, Action.Swipe, 0.45), move(Action.Pounce, 4, 9, 2, 26, Action.Swipe, 0.5), move(Action.Quake, 0, 6, 3, 40), move(Action.Dive, 6, 15, 3, 36)],
    }],
  },
  saint: {
    name: 'Vorrel, First of the Quenched', title: 'Three hundred years on her knees, and then somebody called.', size: 1, turn: 0.055, circle: 3, rising: 84, rooted: true, temper: 70,
    build: { maxHp: 1080, might: 1.1, pace: 0.42, bulk: 0.95, poise: 230 },
    moves: [move(Action.Reap, 0, 4.4, 4, 34), move(Action.Quake, 0, 7, 3, 48), move(Action.Call, 4.5, 24, 3, 60)],
    phases: [{
      below: 0.66, says: 'Her cloak has burned away.', pace: 0.55, turn: 0.07,
      moves: [move(Action.Reap, 0, 4.4, 4, 26, Action.Reap, 0.45), move(Action.Quake, 0, 8, 3, 38), move(Action.Call, 4.5, 24, 3, 44, Action.Quake, 0.4)],
    }, {
      below: 0.33, says: 'There is not much left of her but the fire.', pace: 0.9, turn: 0.1,
      moves: [move(Action.Reap, 0, 4.4, 4, 18, Action.Reap, 0.6), move(Action.Quake, 0, 9, 3, 30, Action.Reap, 0.4), move(Action.Call, 3, 24, 3, 34, Action.Quake, 0.6)],
    }],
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
  /** How many times it has changed its mind about how to fight. */
  phase = 0;
  /** Ticks in which it only looks at you. */
  pause = 0;
  private rest = 30;
  private side = 1;
  private turnIn = 0;
  private next = 0;
  private waited = 0;
  /** Its health the last time it did something about you. */
  private had = Infinity;
  private yaw: number;
  private goal: { x: number; z: number };

  constructor(readonly id: number, readonly kind: BeastKind, readonly ring: Circle, private readonly prey: number, yaw: number) {
    this.yaw = yaw;
    this.goal = { x: ring.x, z: ring.z };
  }

  /** On to the next way of fighting. */
  change(ticks: number) {
    this.phase++;
    this.pause = ticks;
    this.next = 0;
    this.rest = 6;
  }

  think(world: World): Input {
    const me = world.players.get(this.id)!;
    const nature = BEASTS[this.kind];
    const idle: Input = { keys: 0, yaw: this.yaw, pitch: 0 };
    if (!isAlive(me) || this.still) return idle;
    if (!this.awake) return nature.rooted ? idle : this.graze(world, me);
    const foe = world.players.get(this.prey);
    if (!foe || !isAlive(foe)) return nature.rooted ? idle : this.graze(world, me);
    this.targetId = foe.id;
    const now = nature.phases?.[this.phase - 1];
    const turn = now?.turn ?? nature.turn;
    const dx = foe.x - me.x;
    const dz = foe.z - me.z;
    const reach = Math.hypot(dx, dz);
    const gap = reach - me.bulk - foe.bulk;
    const aim = Math.atan2(-dx, -dz);
    const blow = BLOWS[me.action];
    if (blow) {
      this.had = me.hp;
      // It follows you while it gathers itself, then it's committed.
      if (me.actionT < blow.windup * 0.6) this.face(aim, turn * 0.8);
      return { keys: 0, yaw: this.yaw, pitch: 0 };
    }
    if (me.action === Action.Stun) {
      this.next = 0;
      this.rest = Math.min(this.rest, 5);
      return { keys: 0, yaw: this.yaw, pitch: 0 };
    }
    if (this.fleeing) {
      this.face(aim + Math.PI, turn);
      return { keys: Key.Forward, yaw: this.yaw, pitch: 0 };
    }
    const off = this.face(aim, turn);
    if (this.pause > 0) {
      this.pause--;
      return { keys: 0, yaw: this.yaw, pitch: 0 };
    }
    if (--this.turnIn <= 0) {
      this.turnIn = 40 + world.random() * 60;
      this.side = world.random() < 0.5 ? -1 : 1;
    }
    const fair = !this.hold && foe.shield === 0 && me.grounded === 1 && Math.abs(foe.y - me.y) < 2.4;
    if (this.next && fair) {
      // Straight on to the second half, with only as much aim as it had time for.
      setAction(me, this.next);
      this.next = 0;
      return { keys: 0, yaw: this.yaw, pitch: 0 };
    }
    if (nature.temper && this.had - me.hp >= nature.temper) this.rest = 0;
    if (this.had === Infinity) this.had = me.hp;
    let waiting = false;
    if (this.rest > 0) this.rest--;
    else if (fair && Math.abs(off) < 0.5) {
      const can = (now?.moves ?? nature.moves).filter((m) => gap >= m.from && gap <= m.to);
      let roll = world.random() * can.reduce((n, m) => n + m.weight, 0);
      const pick = can.find((m) => (roll -= m.weight) <= 0);
      waiting = !!nature.patient && this.phase === 0 && !(strikeOf(foe) || foe.blade === 0 || gap < 2.6 || ++this.waited > 95);
      // From far enough off to think about it, it thinks about it.
      if (pick && !waiting && (pick.from === 0 || world.random() < 0.09)) {
        setAction(me, pick.action);
        this.waited = 0;
        this.rest = pick.rest * (0.7 + world.random() * 0.7);
        this.next = pick.then && world.random() < pick.odds ? pick.then : 0;
        return { keys: 0, yaw: this.yaw, pitch: 0 };
      }
    }
    // Something patient stands as still as a post, as long as you're near enough to be worth waiting for.
    if (waiting && gap < 6.5) return { keys: 0, yaw: this.yaw, pitch: 0 };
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

/** Somebody who fights the way you do, only they have been at it longer. */
export interface Style {
  name: string; title?: string; maxHp: number; might: number; skill: number;
  traits: number; slotA: number; slotB: number;
  phases?: Array<{ below: number; says: string; pace?: number }>;
  /** What they have left when they give in. Without it they fight to the end. */
  spent?: number;
}
export const AVERIL = {
  name: 'Averil', title: 'The last monk. She is still listening.', maxHp: 430, might: 0.6, skill: 0.72,
  traits: Trait.FourthCut | Trait.LongReach, slotA: Special.Whirl, slotB: Special.Flash,
  phases: [{ below: 0.66, says: 'The stones are singing. Stay off the lines.' }, { below: 0.36, says: 'All of them, now.' }],
  spent: 0.13,
} satisfies Style;
/** What the stones remember of her doesn't give in. */
const ECHO: Style = { ...AVERIL, title: 'The stones have kept her exactly as she was.', spent: undefined };
/** Three bouts, and each time they've been practising. */
export const PIKE: Style[] = [
  { name: 'Rowan Pike', maxHp: 175, might: 0.42, skill: 0.42, traits: 0, slotA: Special.None, slotB: Special.None, spent: 0.1 },
  { name: 'Rowan Pike', maxHp: 235, might: 0.48, skill: 0.56, traits: Trait.FourthCut, slotA: Special.None, slotB: Special.Flash, spent: 0.1 },
  { name: 'Rowan Pike', maxHp: 300, might: 0.54, skill: 0.7, traits: Trait.FourthCut | Trait.QuickHands, slotA: Special.Whirl, slotB: Special.Flash, spent: 0.1 },
];
const CAPTAIN: Style = {
  name: 'The Captain of the Candour', title: 'Still at the wheel. There has not been a wheel for years.', maxHp: 520, might: 0.58, skill: 0.62,
  traits: Trait.FourthCut | Trait.LongReach, slotA: Special.Whirl, slotB: Special.Flash,
};
export const DUELLISTS = { averil: AVERIL as Style, echo: ECHO, pike: PIKE[0], captain: CAPTAIN };
export type DuelSort = keyof typeof DUELLISTS;
export const styled = (s: Style): Partial<Build> => ({ side: 2, fallCost: 0, maxHp: s.maxHp, might: s.might, least: s.spent ? 1 : 0, traits: s.traits, slotA: s.slotA, slotB: s.slotB });
/** The stand they take before the big ones, so that you can see them coming. */
const POISED = { flash: 17, whirl: 12 };

export class Duellist extends Bot {
  awake = false;
  still = false;
  phase = 0;
  pause = 0;
  /** Standing ready for one of the big ones: what it is, and for how much longer. */
  ready?: { left: number; of: number; key: number; reach?: number };
  private cool = 60;

  constructor(id: number, readonly sort: DuelSort, readonly style: Style, ring: Circle, private readonly prey: number, yaw: number) {
    super(id, style.skill, { push: true, pull: true, throw: true }, ring);
    this.yaw = yaw;
  }

  change(ticks: number) {
    this.phase++;
    this.pause = ticks;
    this.ready = undefined;
  }

  think(world: World, crowd: Map<number, number>): Input {
    const me = world.players.get(this.id)!;
    const foe = world.players.get(this.prey);
    const idle: Input = { keys: 0, yaw: this.yaw, pitch: 0 };
    if (!this.awake || this.still || !foe || !isAlive(foe) || !isAlive(me)) return idle;
    const aim = Math.atan2(me.x - foe.x, me.z - foe.z);
    const look = (turn: number) => { this.yaw += Math.max(-turn, Math.min(turn, Math.atan2(Math.sin(aim - this.yaw), Math.cos(aim - this.yaw)))); };
    if (this.pause > 0) {
      this.pause--;
      look(0.2);
      return { ...idle, yaw: this.yaw };
    }
    const gap = Math.hypot(foe.x - me.x, foe.z - me.z);
    if (this.ready) {
      const r = this.ready;
      if (me.action !== Action.None) this.ready = undefined;
      else if (--r.left > 0) {
        if (r.left > 4) look(0.2);
        return { ...idle, yaw: this.yaw };
      } else {
        this.ready = undefined;
        this.cool = (95 - this.phase * 22) * (0.7 + world.random() * 0.7);
        return { keys: r.key, yaw: this.yaw, pitch: 0 };
      }
    }
    if (--this.cool < 0 && me.action === Action.None && me.blade && me.grounded && foe.shield === 0) {
      if (me.slotB && gap > 4 && gap < 9 && me.focus > C.COST.flash) this.ready = { left: POISED.flash, of: POISED.flash, key: Key.SpecialB };
      else if (me.slotA && gap < 3.2 && me.focus > C.COST.whirl) this.ready = { left: POISED.whirl, of: POISED.whirl, key: Key.SpecialA, reach: C.WHIRL.range + C.PLAYER_RADIUS };
      if (this.ready) return idle;
    }
    return super.think(world, crowd);
  }
  protected pickTarget() { return this.prey; }
}
