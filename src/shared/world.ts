import * as C from './config';
import { ARENA, type Land, inSolid } from './land';
import {
  Action, type Input, type PlayerState, Trait, has, isAlive, isDodging, isGuarding, newPlayer, setAction,
  stepPlayer, strikeOf, stun,
} from './player';

/** Things that happened, for sound, sparks and the kill feed. Compact because they go over the wire. */
export type GameEvent =
  | ['hit', victim: number, attacker: number, damage: number]
  /** A hit on armour: most of it came to nothing. */
  | ['glance', victim: number, attacker: number, damage: number]
  | ['block', victim: number, attacker: number]
  | ['parry', victim: number, attacker: number]
  | ['break', victim: number]
  | ['push', by: number]
  | ['pull', by: number, target: number]
  | ['kill', victim: number, killer: number, how: KillKind]
  | ['spawn', id: number]
  | ['fall', id: number, by: number]
  | ['match', kind: 'start' | 'end'];
export type KillKind = 'blade' | 'throw' | 'fall';

export interface Blade {
  owner: number; x: number; y: number; z: number;
  dx: number; dy: number; dz: number;
  travelled: number; returning: boolean; hit: Set<number>;
}

/** What makes one fighter different from another. Online, everybody is `PLAIN`. */
export interface Build {
  traits: number;
  slotA: number;
  slotB: number;
  slotC: number;
  /** Which blade they carry, from `HILTS`. */
  hilt: number;
  maxHp: number;
  /** Multiplies the damage they do. */
  might: number;
  /** Fighters on the same side can't hurt each other. Side 0 is everyone for themselves, and `NEUTRAL` is out of it. */
  side: number;
  /** Health lost by falling off. Without that much left, a fall is fatal. */
  fallCost: number;
  /** Keys that do nothing yet, and `LEAP_LOCK`. */
  locked: number;
  /** Multiplies the damage done to them. */
  armour: number;
  /** Multiplies how fast they run. */
  pace: number;
  /** How much farther out than a person's their sides are. */
  bulk: number;
  /** For something too big to flinch: the damage it takes to make it stagger. */
  poise: number;
  /** Multiplies the damage of anything that lands on their front, until they're stunned. */
  front: number;
  /** Health they never go below, for somebody who has something left to say. */
  least: number;
}
/** The side of people nobody fights with. */
export const NEUTRAL = -1;
export const PLAIN: Build = { traits: 0, slotA: 0, slotB: 0, slotC: 0, hilt: 0, maxHp: C.MAX_HP, might: 1, side: 0, fallCost: Infinity, locked: 0, armour: 1, pace: 1, bulk: 0, poise: 0, front: 1, least: 0 };

interface Extra {
  build: Build;
  swingHits: Set<number>;
  lastHurtBy: number;
  lastHurtTick: number;
  /** Damage since they last staggered. */
  shaken: number;
  history: Array<{ tick: number; x: number; y: number; z: number }>;
  /** The last firm ground they stood on, to come back to after a fall. */
  safe?: { x: number; y: number; z: number };
}

export type Phase = 'fight' | 'results';

const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);

/** The rules of a match. Knows nothing about networking or graphics. */
export class World {
  tick = 0;
  phase: Phase = 'fight';
  phaseLeft = C.MATCH_TICKS;
  readonly players = new Map<number, PlayerState>();
  readonly blades: Blade[] = [];
  events: GameEvent[] = [];
  private readonly extra = new Map<number, Extra>();
  private seed: number;

  /** In a scripted fight nobody respawns by themselves and there's no match clock: the script decides. */
  constructor(seed = 1, private readonly scripted = false, readonly land: Land = ARENA) {
    this.seed = seed >>> 0 || 1;
  }

  random = () => {
    // xorshift32: small, fast, and repeatable in tests.
    let s = this.seed;
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    this.seed = s >>> 0;
    return this.seed / 0x1_0000_0000;
  };

  add(id: number, build: Partial<Build> = {}): PlayerState {
    const p = newPlayer(id);
    this.players.set(id, p);
    this.extra.set(id, { build: { ...PLAIN, ...build }, swingHits: new Set(), lastHurtBy: 0, lastHurtTick: -1e9, shaken: 0, history: [] });
    this.spawn(p);
    return p;
  }

  remove(id: number) {
    this.players.delete(id);
    this.extra.delete(id);
    this.dropBlade(id);
  }

  /** Runs one tick of one fighter, plus whatever their action does to everyone else. */
  stepFighter(p: PlayerState, input: Input, viewTick = this.tick) {
    if (this.phase === 'results') input = { keys: 0, yaw: input.yaw, pitch: input.pitch };
    stepPlayer(p, input, this.land);
    if (!isAlive(p)) {
      if (!this.scripted && p.actionT >= C.RESPAWN_TICKS && this.phase === 'fight') this.spawn(p);
      return;
    }
    const extra = this.extra.get(p.id)!;
    const swing = strikeOf(p);
    if (swing) {
      if (p.actionT <= 1) extra.swingHits.clear();
      if (p.actionT >= swing.windup && p.actionT < swing.windup + swing.active) {
        this.resolveSwing(p, swing, extra.swingHits, viewTick);
      }
    } else if (p.action === Action.Push && p.actionT === C.PUSH.fire) {
      this.resolvePush(p, viewTick);
    } else if (p.action === Action.Pull && p.actionT === C.PULL.fire) {
      this.resolvePull(p, viewTick);
    } else if (p.action === Action.Heave && p.actionT === C.HEAVE.windup) {
      this.resolveHeave(p, viewTick);
    } else if (p.action === Action.Throw && p.actionT === C.THROW.fire && p.blade) {
      p.blade = 0;
      const cp = Math.cos(p.pitch);
      this.blades.push({
        owner: p.id, x: p.x, y: p.y + 1.3, z: p.z,
        dx: -Math.sin(p.yaw) * cp, dy: Math.sin(p.pitch), dz: -Math.cos(p.yaw) * cp,
        travelled: 0, returning: false, hit: new Set(),
      });
    }
    if (this.land !== ARENA && this.tick % 8 === 0 && p.grounded && this.firm(p)) extra.safe = { x: p.x, y: p.y, z: p.z };
    if (p.y < C.KILL_Y) {
      const recent = this.tick - extra.lastHurtTick < 6 * C.TICK_RATE;
      const by = recent ? extra.lastHurtBy : 0;
      if (p.hp > extra.build.fallCost) this.climbBack(p, extra.build.fallCost, by);
      else this.kill(p, by, 'fall');
    } else if (this.tick - extra.lastHurtTick > C.HP_REGEN_DELAY) {
      p.hp = Math.min(p.maxHp, p.hp + C.HP_REGEN);
    }
  }

  /** Call once per tick, after every fighter has been stepped. */
  endTick() {
    this.stepBlades();
    this.separate();
    this.tick++;
    for (const [id, e] of this.extra) {
      const p = this.players.get(id)!;
      e.history.push({ tick: this.tick, x: p.x, y: p.y, z: p.z });
      if (e.history.length > C.MAX_REWIND + 2) e.history.shift();
    }
    if (!this.scripted && --this.phaseLeft <= 0) {
      if (this.phase === 'fight') this.endMatch();
      else this.startMatch();
    }
  }

  private startMatch() {
    this.phase = 'fight';
    this.phaseLeft = C.MATCH_TICKS;
    this.blades.length = 0;
    for (const p of this.players.values()) {
      p.kills = 0;
      p.deaths = 0;
      this.spawn(p);
    }
    this.events.push(['match', 'start']);
  }

  private endMatch() {
    this.phase = 'results';
    this.phaseLeft = C.RESULTS_TICKS;
    this.events.push(['match', 'end']);
  }

  /** Whether one fighter's attacks can touch another. */
  hostile(a: number, b: number) {
    const side = this.extra.get(a)?.build.side;
    const other = this.extra.get(b)?.build.side;
    return a !== b && side !== NEUTRAL && other !== NEUTRAL && (!side || side !== other);
  }

  /** Puts a fighter back on their feet at a chosen spot, dropping in from `y`. */
  enter(id: number, x: number, z: number, y = 0) {
    const p = this.players.get(id)!;
    this.spawn(p);
    const floor = this.land.groundAt(x, z, y);
    Object.assign(p, { x, y, z, grounded: y > floor + 0.01 ? 0 : 1, yaw: x || z ? yawTo(-x, -z) : 0 });
    this.extra.get(id)!.safe = undefined;
  }

  /** Solid ground all round, not a ledge or a narrow bridge edge. */
  private firm(p: PlayerState) {
    for (const [dx, dz] of [[1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]]) {
      if (Math.abs(this.land.groundAt(p.x + dx, p.z + dz, p.y + 0.6) - p.y) > 0.9) return false;
    }
    return true;
  }

  /** Changes what a fighter can do in the middle of a fight. */
  rebuild(id: number, change: Partial<Build>) {
    const { build } = this.extra.get(id)!;
    Object.assign(build, change);
    const { traits, slotA, slotB, slotC, hilt, maxHp, locked, pace, bulk } = build;
    Object.assign(this.players.get(id)!, { traits, slotA, slotB, slotC, hilt, maxHp, locked, pace, bulk });
  }

  private climbBack(p: PlayerState, cost: number, by: number) {
    const d = Math.hypot(p.x, p.z) || 1;
    p.hp -= cost;
    setAction(p, Action.None);
    const e = this.extra.get(p.id)!;
    Object.assign(p, e.safe ?? { x: (p.x / d) * C.SPAWN_RING * 0.7, y: 0, z: (p.z / d) * C.SPAWN_RING * 0.7 }, {
      vx: 0, vy: 0, vz: 0, grounded: 1, leaps: 0, knockT: 0, dashT: 0, airT: 0, flungT: 0, shield: C.SPAWN_SHIELD_TICKS,
    });
    e.history.length = 0;
    // Nobody gets the credit twice, and health takes its time to come back.
    e.lastHurtBy = 0;
    e.lastHurtTick = this.tick;
    this.events.push(['fall', p.id, by]);
  }

  private spawn(p: PlayerState) {
    // Of a few candidate spots, take the one farthest from anyone still fighting.
    let best = { x: 0, z: 0, d: -1 };
    for (let i = 0; i < 8; i++) {
      const a = this.random() * Math.PI * 2;
      const x = Math.cos(a) * C.SPAWN_RING;
      const z = Math.sin(a) * C.SPAWN_RING;
      let d = 99;
      for (const o of this.players.values()) {
        if (o !== p && isAlive(o)) d = Math.min(d, Math.hypot(o.x - x, o.z - z));
      }
      if (d > best.d) best = { x, z, d };
    }
    const { id, kills, deaths, ack, prevKeys } = p;
    const e = this.extra.get(id)!;
    const { traits, slotA, slotB, slotC, hilt, maxHp, locked, pace, bulk } = e.build;
    Object.assign(p, newPlayer(id), { kills, deaths, ack, prevKeys, traits, slotA, slotB, slotC, hilt, maxHp, locked, pace, bulk, hp: maxHp });
    e.shaken = 0;
    p.x = best.x;
    p.z = best.z;
    p.yaw = yawTo(-best.x, -best.z);
    p.shield = C.SPAWN_SHIELD_TICKS;
    this.dropBlade(id);
    e.lastHurtBy = 0;
    e.lastHurtTick = -1e9;
    e.history.length = 0;
    this.events.push(['spawn', id]);
  }

  /** Where a target was on the attacker's screen when they acted. */
  private seenAt(target: PlayerState, viewTick: number) {
    const h = this.extra.get(target.id)!.history;
    const tick = Math.max(viewTick, this.tick - C.MAX_REWIND);
    if (h.length === 0 || tick >= h[h.length - 1].tick) return target;
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1];
      if (a.tick > tick) continue;
      const b = h[i];
      const t = (tick - a.tick) / (b.tick - a.tick);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
    }
    return h[0];
  }

  private *targets(p: PlayerState, viewTick: number, range: number, arc: number, height: number) {
    for (const t of this.players.values()) {
      if (!this.hostile(p.id, t.id) || !isAlive(t) || t.shield > 0 || isDodging(t)) continue;
      const seen = this.seenAt(t, viewTick);
      const dx = seen.x - p.x;
      const dz = seen.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range + p.bulk + t.bulk || Math.abs(seen.y - p.y) > height) continue;
      // At touching distance the direction is meaningless, so always count it.
      const off = dist < 0.6 ? 0 : Math.abs(angleDiff(yawTo(dx, dz), p.yaw));
      if (off <= arc) yield { t, dist, off };
    }
  }

  private guards(victim: PlayerState, fromX: number, fromZ: number) {
    if (!isGuarding(victim)) return false;
    return Math.abs(angleDiff(yawTo(fromX - victim.x, fromZ - victim.z), victim.yaw)) <= C.GUARD_ARC;
  }

  private resolveSwing(p: PlayerState, swing: C.Blow, done: Set<number>, viewTick: number) {
    const power = swing.damage * this.extra.get(p.id)!.build.might;
    for (const { t } of this.targets(p, viewTick, swing.range, swing.arc, swing.height ?? 2)) {
      if (done.has(t.id)) continue;
      done.add(t.id);
      if (this.guards(t, p.x, p.z) && !swing.heavy) {
        if (t.parryOk && t.guardT <= C.PARRY_TICKS) {
          t.focus = Math.min(C.MAX_FOCUS, t.focus + C.PARRY_FOCUS);
          this.events.push(['parry', t.id, p.id]);
          stun(p, C.PARRY_STUN);
          return;
        }
        this.block(t, p, power);
        continue;
      }
      this.damage(t, p, power, 'blade');
      if (this.sturdy(t)) continue;
      const shove = swing.shove ?? 5;
      this.shove(t, t.x - p.x, t.z - p.z, shove, shove > 5 ? 3 : 1.5, shove > 5 ? 8 : 4);
    }
  }

  private block(t: PlayerState, by: PlayerState, damage: number) {
    t.focus -= damage;
    this.events.push(['block', t.id, by.id]);
    if (t.focus <= 0) {
      t.focus = 0;
      stun(t, C.GUARD_BREAK_STUN);
      this.events.push(['break', t.id]);
    }
  }

  private resolvePush(p: PlayerState, viewTick: number) {
    this.events.push(['push', p.id]);
    const wide = has(p, Trait.WidePush);
    const range = C.PUSH.range + (wide ? C.WIDE.range : 0);
    for (const { t, dist } of [...this.targets(p, viewTick, range, C.PUSH.arc + (wide ? C.WIDE.arc : 0), 3)]) {
      this.markHurt(t, p);
      if (this.lean(p, t, C.DEAD_WEIGHT.push)) continue;
      stun(t, C.PUSH.stun);
      const launch = C.PUSH.speed + C.PUSH.hurtBonus * (1 - t.hp / t.maxHp);
      const power = launch * (1 - 0.3 * (dist / range));
      this.shove(t, -Math.sin(p.yaw), -Math.cos(p.yaw), power, C.PUSH.lift, 14);
    }
  }

  private resolvePull(p: PlayerState, viewTick: number) {
    const gathers = has(p, Trait.Gather);
    // Whoever they're looking at most directly comes first.
    const found = [...this.targets(p, viewTick, C.PULL.range, gathers ? C.GATHER.arc : C.PULL.arc, 5)]
      .filter((c) => gathers || !this.sturdy(c.t)).sort((a, b) => a.off - b.off).slice(0, gathers ? C.GATHER.most : 1);
    if (!found.length) this.events.push(['pull', p.id, 0]);
    for (const { t, dist } of found) {
      this.events.push(['pull', p.id, t.id]);
      this.markHurt(t, p);
      if (this.lean(p, t, C.DEAD_WEIGHT.pull)) continue;
      stun(t, C.PULL.stun);
      // Close targets need less speed, or they'd sail straight past.
      this.shove(t, p.x - t.x, p.z - t.z, Math.min(C.PULL.speed, 3 + dist * 1.6), C.PULL.lift, 10);
    }
  }

  /** What a push or a pull does before it moves anybody. True if there's nobody left to move: too big, or too late. */
  private lean(p: PlayerState, t: PlayerState, harm: number) {
    const weight = has(p, Trait.DeadWeight);
    if (weight) this.damage(t, p, harm, 'blade');
    if (!isAlive(t)) return true;
    if (!this.sturdy(t)) return false;
    this.shake(t, C.PUSH_POISE * (weight ? C.DEAD_WEIGHT.poise : 1));
    return true;
  }

  private resolveHeave(p: PlayerState, viewTick: number) {
    const power = C.HEAVE.damage * this.extra.get(p.id)!.build.might;
    for (const { t } of [...this.targets(p, viewTick, C.HEAVE.range, Math.PI, C.HEAVE.height)]) {
      this.damage(t, p, power, 'blade');
      if (!isAlive(t)) continue;
      if (this.sturdy(t)) {
        this.shake(t, C.HEAVE.poise);
        continue;
      }
      stun(t, C.HEAVE.stun);
      this.shove(t, t.x - p.x, t.z - p.z, C.HEAVE.speed, C.HEAVE.lift, 24);
    }
  }

  private shove(t: PlayerState, dx: number, dz: number, speed: number, lift: number, ticks: number) {
    const d = Math.hypot(dx, dz) || 1;
    t.vx = (dx / d) * speed;
    t.vz = (dz / d) * speed;
    t.vy = Math.max(t.vy, lift);
    t.grounded = 0;
    t.knockT = ticks;
  }

  /** Ends somebody without a fight. */
  slay(id: number, by: number) {
    const p = this.players.get(id);
    if (p && isAlive(p)) this.kill(p, by, 'blade');
  }

  /** Something that isn't a blade: a lump of iron falling, a ring going through the ground. True if it landed. */
  strike(id: number, by: number, amount: number, from: { x: number; z: number }, shove = 0) {
    const t = this.players.get(id);
    const who = this.players.get(by);
    if (!t || !who || !isAlive(t) || t.shield > 0 || isDodging(t)) return false;
    if (amount > 0) this.damage(t, who, amount, 'blade');
    if (shove && isAlive(t) && !this.sturdy(t)) this.shove(t, t.x - from.x, t.z - from.z, shove, 3, 8);
    return true;
  }

  /** Knocks the sense out of something, however big. */
  stagger(id: number, ticks: number) {
    const t = this.players.get(id);
    if (!t || !isAlive(t)) return;
    this.extra.get(id)!.shaken = 0;
    stun(t, ticks);
    this.events.push(['break', id]);
  }

  /** Throws somebody through the air so that they come down at a chosen spot. */
  fling(id: number, to: { x: number; y: number; z: number }) {
    const p = this.players.get(id)!;
    const dy = to.y + 0.3 - p.y;
    const ticks = Math.round(Math.max(0.55, Math.min(1.5, Math.hypot(to.x - p.x, dy, to.z - p.z) / 19)) * C.TICK_RATE);
    const time = ticks * C.DT;
    p.vx = (to.x - p.x) / time;
    p.vz = (to.z - p.z) / time;
    p.vy = (dy + (C.GRAVITY * C.DT * C.DT * ticks * (ticks + 1)) / 2) / time;
    Object.assign(p, { grounded: 0, leaps: 0, dashT: 0, knockT: 0, flungT: ticks });
  }

  private markHurt(t: PlayerState, by: PlayerState) {
    const e = this.extra.get(t.id)!;
    e.lastHurtBy = by.id;
    e.lastHurtTick = this.tick;
  }

  private damage(t: PlayerState, by: PlayerState, amount: number, how: KillKind) {
    this.markHurt(t, by);
    // Being hit is itself a brief stun, so only the longer kind counts as an opening.
    if (has(by, Trait.Opening) && t.action === Action.Stun && t.stunT > C.HIT_STUN) amount *= C.OPENING;
    const { armour, front, least } = this.extra.get(t.id)!.build;
    const glances = front < 1 && t.action !== Action.Stun && Math.abs(angleDiff(yawTo(by.x - t.x, by.z - t.z), t.yaw)) < C.FRONT_ARC;
    amount = Math.round(amount * armour * (glances ? front : 1));
    t.hp = Math.max(least, t.hp - amount);
    this.events.push([glances ? 'glance' : 'hit', t.id, by.id, amount]);
    if (t.hp <= 0) this.kill(t, by.id, how);
    else if (this.sturdy(t)) this.shake(t, amount);
    // Heave is for when there are too many of them, so none of them gets to stop it.
    else if (t.action !== Action.Heave) stun(t, C.HIT_STUN);
  }

  private sturdy(t: PlayerState) { return this.extra.get(t.id)!.build.poise > 0; }

  /** Wears down the footing of something too big to flinch. When it goes, it goes for a while. */
  private shake(t: PlayerState, amount: number) {
    const e = this.extra.get(t.id)!;
    // Already reeling: it has to find its feet before it can lose them again.
    if (t.action === Action.Stun) return;
    e.shaken += amount;
    if (e.shaken < e.build.poise) return;
    e.shaken = 0;
    stun(t, C.STAGGER);
    this.events.push(['break', t.id]);
  }

  private kill(t: PlayerState, killerId: number, how: KillKind) {
    t.hp = 0;
    t.deaths++;
    setAction(t, Action.Dead);
    this.dropBlade(t.id);
    const killer = this.players.get(killerId);
    if (killer) {
      killer.kills++;
      if (isAlive(killer)) {
        const second = has(killer, Trait.SecondWind);
        killer.hp = Math.min(killer.maxHp, killer.hp + (second ? C.SECOND_WIND.heal : C.KILL_HEAL));
        if (second) killer.focus = Math.min(C.MAX_FOCUS, killer.focus + C.SECOND_WIND.focus);
      }
    }
    this.events.push(['kill', t.id, killer ? killerId : 0, how]);
    if (!this.scripted && killer && killer.kills >= C.KILL_TARGET && this.phase === 'fight') this.endMatch();
  }

  private dropBlade(owner: number) {
    const i = this.blades.findIndex((b) => b.owner === owner);
    if (i >= 0) this.blades.splice(i, 1);
  }

  private stepBlades() {
    const step = C.THROW.speed * C.DT;
    for (const b of [...this.blades]) {
      const owner = this.players.get(b.owner);
      if (!owner) continue;
      const long = has(owner, Trait.LongThrow);
      const power = (C.THROW.damage + (long ? C.LONG_THROW.damage : 0)) * this.extra.get(owner.id)!.build.might;
      if (b.returning) {
        const dx = owner.x - b.x;
        const dy = owner.y + 1.3 - b.y;
        const dz = owner.z - b.z;
        const d = Math.hypot(dx, dy, dz);
        if (d <= step * 1.5) {
          owner.blade = 1;
          this.dropBlade(owner.id);
          continue;
        }
        b.dx = dx / d; b.dy = dy / d; b.dz = dz / d;
      }
      b.x += b.dx * step;
      b.y += b.dy * step;
      b.z += b.dz * step;
      b.travelled += step;
      if (!b.returning) {
        const stone = this.land.near(b.x, b.z).some((s) => inSolid(s, b.x, b.y, b.z, 0));
        if (stone || b.y < this.land.groundAt(b.x, b.z, b.y + 1) + 0.2 || b.travelled >= C.THROW.range + (long ? C.LONG_THROW.range : 0)) this.turnBack(b);
      }
      for (const t of this.players.values()) {
        if (!this.hostile(owner.id, t.id) || !isAlive(t) || t.shield > 0 || isDodging(t) || b.hit.has(t.id)) continue;
        if (Math.hypot(t.x - b.x, t.z - b.z) > C.THROW.radius + t.bulk || Math.abs(t.y + 1 - b.y) > 1.3 + t.bulk) continue;
        b.hit.add(t.id);
        if (this.guards(t, b.x - b.dx, b.z - b.dz)) {
          this.block(t, owner, power);
          if (!b.returning) this.turnBack(b);
        } else {
          this.damage(t, owner, power, 'throw');
        }
      }
    }
  }

  private turnBack(b: Blade) {
    b.returning = true;
    b.hit.clear();
  }

  /** Keeps fighters from standing inside each other. */
  private separate() {
    const all = [...this.players.values()].filter(isAlive);
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i];
        const b = all[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        const min = C.PLAYER_RADIUS * 2 + a.bulk + b.bulk;
        if (d >= min || Math.abs(a.y - b.y) > 1.6) continue;
        const push = (min - d) * 0.25;
        const nx = d > 0.01 ? dx / d : 1;
        const nz = d > 0.01 ? dz / d : 0;
        a.x -= nx * push; a.z -= nz * push;
        b.x += nx * push; b.z += nz * push;
      }
    }
  }
}
