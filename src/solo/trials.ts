import { Bot, type Brain, WHOLE_ARENA } from '../shared/bot';
import * as C from '../shared/config';
import type { Circle } from '../shared/land';
import { Action, type Input, Key, type PlayerState, Special, Trait, isAlive } from '../shared/player';
import type { Room, Script } from '../shared/room';
import type { GameEvent, World } from '../shared/world';
import type { Boss, Cue, Tally } from './scenario';

interface Foe {
  name: string;
  hp: number;
  /** Share of normal damage they do. */
  might: number;
  /** 0 to 1: how often they guard, how fast they turn, how little they pause. */
  skill: number;
  color: number;
  knows?: { push: boolean; pull: boolean; throw: boolean };
  look?: number;
  robe?: number;
  master?: boolean;
}

export interface Trial {
  id: string;
  title: string;
  /** What the person beside the gong says about it. */
  about: string;
  goal: string;
  /** Advice after losing. */
  tip: string;
  foes: Foe[];
  /** How many arrive together, wave by wave. With `relay`, that many are always on the floor instead. */
  waves: number[];
  relay?: boolean;
  /** How many may attack at the same time. */
  attackers: number;
  seconds?: number;
  xp: number;
}

export const JUST_SWORDS = { push: false, pull: false, throw: false };
const novice = (name: string, color: number, might: number, hp: number, skill = 0.1): Foe => ({ name, color, hp, might, skill, knows: JUST_SWORDS });

export const BLADE_TRIALS: Trial[] = [
  {
    id: 'courtyard', title: 'The Courtyard', about: 'Four of us spar here, first alone and then in a pair. Strike the gong if you want to join in.',
    goal: 'Beat the novices', tip: 'Their cuts come in threes. Guard through the first two, then answer.',
    foes: [novice('Brother Tam', 2, 0.5, 70), novice('Sister Ilse', 3, 0.5, 70), novice('Brother Odo', 4, 0.5, 70), novice('Sister Fern', 5, 0.5, 70)],
    waves: [1, 1, 2], attackers: 1, xp: 100,
  },
  {
    id: 'crowd', title: 'The Crowd', about: 'There are seven of us, and we do not wait our turn. Strike the gong when you have had enough of peace and quiet.',
    goal: 'Beat everyone', tip: 'Keep moving so they line up, and finish the wounded first: every win heals you.',
    foes: [
      novice('Brother Kit', 2, 0.3, 50), novice('Sister Bryn', 3, 0.3, 50), novice('Brother Rook', 4, 0.3, 50),
      novice('Sister Agnes', 5, 0.3, 50, 0.2), novice('Brother Tam', 2, 0.3, 50, 0.2), novice('Sister Fern', 3, 0.3, 50, 0.2), novice('Brother Odo', 4, 0.3, 60, 0.3),
    ],
    waves: [3, 4], attackers: 2, xp: 100,
  },
  {
    id: 'hourglass', title: 'The Hourglass', about: 'Six opponents, one glass of sand. Strike the gong and it starts to run.',
    goal: 'Beat six before time runs out', tip: 'Go to them. Pull the next one in while the last is still breaking.',
    foes: ['Sister Ilse', 'Brother Rook', 'Sister Agnes', 'Brother Kit', 'Sister Bryn', 'Brother Tam'].map((n, i) => novice(n, 2 + (i % 4), 0.36, 75, 0.3)),
    waves: [2], relay: true, attackers: 2, seconds: 75, xp: 100,
  },
  {
    id: 'corvin', title: 'Master Corvin', about: 'You came for the Whirl. Everybody does. Strike the gong, and take it from me if you can.',
    goal: 'Defeat Master Corvin', tip: 'When a ring closes on him he is about to whirl. Leave the circle or push him out of it, then strike while he recovers.',
    foes: [{ name: 'Master Corvin', color: 1, hp: 480, might: 0.28, skill: 0.6, look: 6, robe: 0x6b2230, master: true }],
    waves: [1], attackers: 1, xp: 150,
  },
];

const SIDE = 2;
const NEXT_WAVE_TICKS = 40;
const CLEAR_TICKS = 40;
/** What falling off counts for when working out how badly it went. */
const FALL_HURT = 35;
/** How long an attacker keeps the initiative before somebody else may take over. */
const TURN_TICKS = 80;

/** Ticks for the outcome to sink in before anything else happens. */
const SETTLE_TICKS = 50;

/** One trial being fought, from the gong until it's won or lost. */
export class TrialRun implements Script {
  done = 0;
  left?: number;
  boss?: Boss;
  cue?: Cue;
  outcome?: 'won' | 'lost';
  /** The outcome has had time to sink in. */
  over = false;
  /** Who or what ended it, when lost. */
  why = '';
  tally: Tally[] = [];

  private room!: Room;
  private me = 0;
  private tick = 0;
  private endedAt = 0;
  private next = 0;
  private wave = 0;
  private waveAt = 25;
  private readonly alive = new Map<number, Brain>();
  private readonly names = new Map<number, string>();
  private readonly fallen = new Map<number, number>();
  private parries = 0;
  private edges = 0;
  private hurt = 0;

  /** Without a ring it's fought on the abbey floor, with the player put in place first. */
  constructor(readonly trial: Trial, private readonly ring?: Circle) {
    if (trial.seconds) this.left = trial.seconds * C.TICK_RATE;
  }

  private get world() { return this.room.world; }
  private get at(): Circle { return this.ring ?? WHOLE_ARENA; }

  begin(room: Room, me: number) {
    this.room = room;
    this.me = me;
    if (!this.ring) this.world.enter(me, 0, 7);
  }

  /** Sends everybody still standing away. */
  dismiss() {
    for (const id of [...this.alive.keys(), ...this.fallen.keys()]) this.room.removeCharacter(id);
    this.alive.clear();
    this.fallen.clear();
  }

  end(outcome: 'won' | 'lost', why = '') {
    if (this.outcome) return;
    Object.assign(this, { outcome, why, cue: undefined });
    this.endedAt = this.tick;
  }

  step(events: GameEvent[]) {
    this.tick++;
    if (this.outcome) this.over = this.tick - this.endedAt > SETTLE_TICKS;
    for (const e of events) this.count(e);
    for (const [id, at] of this.fallen) {
      if (this.tick - at < CLEAR_TICKS) continue;
      this.fallen.delete(id);
      this.room.removeCharacter(id);
    }
    if (this.outcome) return;

    this.bringFoes();
    this.takeTurns();
    if (this.left !== undefined && --this.left <= 0) {
      this.left = 0;
      this.end('lost', 'The sand ran out');
    }
    const [master] = this.alive.values();
    this.cue = undefined;
    if (master instanceof Master) {
      const p = this.world.players.get(master.id)!;
      this.cue = master.cue;
      this.boss = { name: this.trial.foes[0].name, hp: Math.max(0, p.hp), maxHp: p.maxHp };
    }
    if (this.done === this.trial.foes.length) {
      if (this.boss) this.boss.hp = 0;
      this.score();
      this.end('won');
    }
  }

  private count(e: GameEvent) {
    if (e[0] === 'hit' && e[1] === this.me) this.hurt += e[3];
    else if (e[0] === 'parry' && e[1] === this.me) this.parries++;
    else if (e[0] === 'fall') {
      if (e[1] === this.me) this.hurt += FALL_HURT;
      else if (e[2] === this.me) this.edges++;
    } else if (e[0] === 'kill') {
      if (e[1] === this.me) this.end('lost', e[3] === 'fall' ? 'You fell' : `${this.names.get(e[2]) ?? 'Somebody'} beat you`);
      else if (this.alive.delete(e[1])) {
        this.fallen.set(e[1], this.tick);
        this.done++;
        this.waveAt = this.tick + NEXT_WAVE_TICKS;
        if (e[3] === 'fall' && e[2] === this.me) this.edges++;
      }
    }
  }

  private bringFoes() {
    const { foes, waves, relay } = this.trial;
    if (this.tick < this.waveAt || this.next >= foes.length) return;
    let count = 0;
    if (relay) count = waves[0] - this.alive.size;
    else if (this.alive.size === 0) count = waves[this.wave++];
    // They land across the floor from the player, spread out so none lands on another.
    const p = this.world.players.get(this.me)!;
    const { x, z } = this.at;
    const across = Math.hypot(p.x - x, p.z - z) > 1 ? Math.atan2(z - p.z, x - p.x) : this.world.random() * Math.PI * 2;
    const floor = this.world.land.groundAt(x, z, 999);
    for (let i = 0; i < count && this.next < foes.length; i++) {
      const foe = foes[this.next++];
      const a = across + (i - (count - 1) / 2) * 0.75 + (relay ? (this.world.random() - 0.5) * 1.2 : 0);
      const id = this.room.addCharacter(
        { name: foe.name, color: foe.color, look: foe.look, robe: foe.robe },
        { side: SIDE, maxHp: foe.hp, might: foe.might, ...(foe.master ? { slotA: Special.Whirl, fallCost: 60 } : {}) },
        (n) => {
          const brain = foe.master ? new Master(n, foe.skill, foe.knows, this.at) : new Bot(n, foe.skill, foe.knows, this.at);
          this.alive.set(n, brain);
          this.names.set(n, foe.name);
          return brain;
        },
      );
      // Between the plinths and the middle, so nobody lands on stone.
      this.world.enter(id, x + Math.cos(a) * 6, z + Math.sin(a) * 6, floor + 6);
    }
  }

  /** Lets a few attack while the rest circle, and passes the turn round. */
  private takeTurns() {
    const bots = [...this.alive.values()].filter((b): b is Bot => b instanceof Bot);
    const turn = Math.floor(this.tick / TURN_TICKS);
    bots.forEach((b, i) => { b.hold = (i + turn) % bots.length >= this.trial.attackers; });
  }

  private score() {
    const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
    this.tally = [{ label: 'For winning', xp: this.trial.xp }];
    if (this.parries) this.tally.push({ label: plural(this.parries, 'One parry', 'parries'), xp: Math.min(20, this.parries * 5) });
    if (this.edges) this.tally.push({ label: plural(this.edges, 'One sent over the edge', 'sent over the edge'), xp: Math.min(10, this.edges * 5) });
    if (this.hurt < 50) this.tally.push({ label: this.hurt === 0 ? 'Never hit' : 'Barely hit', xp: this.hurt === 0 ? 20 : 10 });
  }
}

/** How long the ring takes to close before a master's special. */
const CHARGE_TICKS = 24;

/** Fights like the other bots, but announces and uses special abilities, and gets faster when it's going badly. */
class Master extends Bot {
  cue?: Cue;
  private special = 0;
  private charge = 0;
  private ready = 100;
  private spent = 0;
  private roused = false;

  think(world: World, crowd: Map<number, number>): Input {
    const input = super.think(world, crowd);
    const me = world.players.get(this.id)!;
    const foe = world.players.get(this.targetId);
    if (!isAlive(me)) this.charge = 0;
    this.cue = undefined;
    if (!isAlive(me) || !foe || !isAlive(foe)) return input;

    if (!this.roused && me.hp < me.maxHp / 2) {
      this.roused = true;
      this.ready = Math.min(this.ready, 30);
      world.rebuild(this.id, { traits: Trait.QuickHands, slotB: Special.Flash });
    }
    const dx = foe.x - me.x;
    const dz = foe.z - me.z;
    const dist = Math.hypot(dx, dz);
    if (this.charge > 0) return this.wind(me, Math.atan2(-dx, -dz));

    if (this.ready > 0) this.ready--;
    // Winded after a special: the moment to hit back.
    if (this.spent > 0) {
      this.spent--;
      input.keys &= Key.Forward | Key.Back | Key.Left | Key.Right | Key.Jump;
      return input;
    }
    if (this.ready > 0 || me.action !== Action.None || !me.grounded || !me.blade || foe.shield > 0 || Math.abs(foe.y - me.y) > 1) return input;
    if (dist < 3 && me.focus >= C.COST.whirl) this.special = Key.SpecialA;
    else if (this.roused && dist > 4 && dist < 7 && me.focus >= C.COST.flash && Math.hypot(me.x + (dx / dist) * 8 - this.ring.x, me.z + (dz / dist) * 8 - this.ring.z) < this.ring.r) this.special = Key.SpecialB;
    else return input;
    this.charge = CHARGE_TICKS;
    return this.wind(me, Math.atan2(-dx, -dz));
  }

  /** Stands and gathers himself. Cuts don't stop it, but a parry, a push or a pull does. */
  private wind(me: PlayerState, towards: number): Input {
    const whirl = this.special === Key.SpecialA;
    if (me.action === Action.Stun && me.stunT > C.HIT_STUN) {
      this.charge = 0;
      this.ready = 60;
      return { keys: 0, yaw: this.yaw, pitch: 0 };
    }
    // A Flash goes where he was looking just before, so there's time to step aside.
    if (whirl || this.charge > 8) this.yaw = towards;
    let keys = 0;
    if (this.charge > 1) this.charge--;
    else if (me.action === Action.None && me.blade) {
      keys = this.special;
      this.charge = 0;
      this.ready = this.roused ? 100 : 160;
      this.spent = 50;
    }
    this.cue = { by: this.id, left: this.charge / CHARGE_TICKS, reach: whirl ? C.WHIRL.range : undefined };
    return { keys, yaw: this.yaw, pitch: 0 };
  }
}
