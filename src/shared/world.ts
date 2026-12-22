import * as C from './config';
import {
  Action, type Input, type PlayerState, isAlive, isDodging, isGuarding, newPlayer, setAction,
  stepPlayer, stun, swingOf,
} from './player';

/** Things that happened, for sound, sparks and the kill feed. Compact because they go over the wire. */
export type GameEvent =
  | ['hit', victim: number, attacker: number, damage: number]
  | ['block', victim: number, attacker: number]
  | ['parry', victim: number, attacker: number]
  | ['break', victim: number]
  | ['push', by: number]
  | ['pull', by: number, target: number]
  | ['kill', victim: number, killer: number, how: KillKind]
  | ['spawn', id: number]
  | ['match', kind: 'start' | 'end'];
export type KillKind = 'blade' | 'throw' | 'fall';

export interface Blade {
  owner: number; x: number; y: number; z: number;
  dx: number; dy: number; dz: number;
  travelled: number; returning: boolean; hit: Set<number>;
}

interface Extra {
  swingHits: Set<number>;
  lastHurtBy: number;
  lastHurtTick: number;
  history: Array<{ tick: number; x: number; y: number; z: number }>;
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

  constructor(seed = 1) {
    this.seed = seed >>> 0 || 1;
  }

  random = () => {
    // xorshift32: small, fast, and repeatable in tests.
    let s = this.seed;
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    this.seed = s >>> 0;
    return this.seed / 0x1_0000_0000;
  };

  add(id: number): PlayerState {
    const p = newPlayer(id);
    this.players.set(id, p);
    this.extra.set(id, { swingHits: new Set(), lastHurtBy: 0, lastHurtTick: -1e9, history: [] });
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
    stepPlayer(p, input);
    if (!isAlive(p)) {
      if (p.actionT >= C.RESPAWN_TICKS && this.phase === 'fight') this.spawn(p);
      return;
    }
    const extra = this.extra.get(p.id)!;
    const swing = swingOf(p);
    if (swing) {
      if (p.actionT <= 1) extra.swingHits.clear();
      if (p.actionT >= swing.windup && p.actionT < swing.windup + swing.active) {
        this.resolveSwing(p, swing, extra.swingHits, viewTick);
      }
    } else if (p.action === Action.Push && p.actionT === C.PUSH.fire) {
      this.resolvePush(p, viewTick);
    } else if (p.action === Action.Pull && p.actionT === C.PULL.fire) {
      this.resolvePull(p, viewTick);
    } else if (p.action === Action.Throw && p.actionT === C.THROW.fire && p.blade) {
      p.blade = 0;
      const cp = Math.cos(p.pitch);
      this.blades.push({
        owner: p.id, x: p.x, y: p.y + 1.3, z: p.z,
        dx: -Math.sin(p.yaw) * cp, dy: Math.sin(p.pitch), dz: -Math.cos(p.yaw) * cp,
        travelled: 0, returning: false, hit: new Set(),
      });
    }
    if (p.y < C.KILL_Y) {
      const recent = this.tick - extra.lastHurtTick < 6 * C.TICK_RATE;
      this.kill(p, recent ? extra.lastHurtBy : 0, 'fall');
    } else if (this.tick - extra.lastHurtTick > C.HP_REGEN_DELAY) {
      p.hp = Math.min(C.MAX_HP, p.hp + C.HP_REGEN);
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
    if (--this.phaseLeft <= 0) {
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
    Object.assign(p, newPlayer(id), { kills, deaths, ack, prevKeys });
    p.x = best.x;
    p.z = best.z;
    p.yaw = yawTo(-best.x, -best.z);
    p.shield = C.SPAWN_SHIELD_TICKS;
    this.dropBlade(id);
    const e = this.extra.get(id);
    if (e) {
      e.lastHurtBy = 0;
      e.lastHurtTick = -1e9;
      e.history.length = 0;
    }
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
      if (t === p || !isAlive(t) || t.shield > 0 || isDodging(t)) continue;
      const seen = this.seenAt(t, viewTick);
      const dx = seen.x - p.x;
      const dz = seen.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range || Math.abs(seen.y - p.y) > height) continue;
      // At touching distance the direction is meaningless, so always count it.
      const off = dist < 0.6 ? 0 : Math.abs(angleDiff(yawTo(dx, dz), p.yaw));
      if (off <= arc) yield { t, dist, off };
    }
  }

  private guards(victim: PlayerState, fromX: number, fromZ: number) {
    if (!isGuarding(victim)) return false;
    return Math.abs(angleDiff(yawTo(fromX - victim.x, fromZ - victim.z), victim.yaw)) <= C.GUARD_ARC;
  }

  private resolveSwing(p: PlayerState, swing: C.Swing, done: Set<number>, viewTick: number) {
    for (const { t } of this.targets(p, viewTick, swing.range, swing.arc, 2)) {
      if (done.has(t.id)) continue;
      done.add(t.id);
      if (this.guards(t, p.x, p.z)) {
        if (t.parryOk && t.guardT <= C.PARRY_TICKS) {
          t.focus = Math.min(C.MAX_FOCUS, t.focus + C.PARRY_FOCUS);
          this.events.push(['parry', t.id, p.id]);
          stun(p, C.PARRY_STUN);
          return;
        }
        this.block(t, p, swing.damage);
        continue;
      }
      this.damage(t, p, swing.damage, 'blade');
      this.shove(t, t.x - p.x, t.z - p.z, 5, 1.5, 4);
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
    for (const { t, dist } of this.targets(p, viewTick, C.PUSH.range, C.PUSH.arc, 3)) {
      this.markHurt(t, p);
      stun(t, C.PUSH.stun);
      const launch = C.PUSH.speed + C.PUSH.hurtBonus * (1 - t.hp / C.MAX_HP);
      const power = launch * (1 - 0.3 * (dist / C.PUSH.range));
      this.shove(t, -Math.sin(p.yaw), -Math.cos(p.yaw), power, C.PUSH.lift, 14);
    }
  }

  private resolvePull(p: PlayerState, viewTick: number) {
    let best: { t: PlayerState; dist: number; off: number } | undefined;
    for (const c of this.targets(p, viewTick, C.PULL.range, C.PULL.arc, 5)) {
      if (!best || c.off < best.off) best = c;
    }
    this.events.push(['pull', p.id, best?.t.id ?? 0]);
    if (!best) return;
    const { t, dist } = best;
    this.markHurt(t, p);
    stun(t, C.PULL.stun);
    // Close targets need less speed, or they'd sail straight past.
    this.shove(t, p.x - t.x, p.z - t.z, Math.min(C.PULL.speed, 3 + dist * 1.6), C.PULL.lift, 10);
  }

  private shove(t: PlayerState, dx: number, dz: number, speed: number, lift: number, ticks: number) {
    const d = Math.hypot(dx, dz) || 1;
    t.vx = (dx / d) * speed;
    t.vz = (dz / d) * speed;
    t.vy = Math.max(t.vy, lift);
    t.grounded = 0;
    t.knockT = ticks;
  }

  private markHurt(t: PlayerState, by: PlayerState) {
    const e = this.extra.get(t.id)!;
    e.lastHurtBy = by.id;
    e.lastHurtTick = this.tick;
  }

  private damage(t: PlayerState, by: PlayerState, amount: number, how: KillKind) {
    this.markHurt(t, by);
    t.hp -= amount;
    this.events.push(['hit', t.id, by.id, amount]);
    if (t.hp <= 0) this.kill(t, by.id, how);
    else stun(t, C.HIT_STUN);
  }

  private kill(t: PlayerState, killerId: number, how: KillKind) {
    t.hp = 0;
    t.deaths++;
    setAction(t, Action.Dead);
    this.dropBlade(t.id);
    const killer = this.players.get(killerId);
    if (killer) {
      killer.kills++;
      if (isAlive(killer)) killer.hp = Math.min(C.MAX_HP, killer.hp + C.KILL_HEAL);
    }
    this.events.push(['kill', t.id, killer ? killerId : 0, how]);
    if (killer && killer.kills >= C.KILL_TARGET && this.phase === 'fight') this.endMatch();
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
        const stone = C.OBSTACLES.some((o) => b.y < o.top && Math.hypot(b.x - o.x, b.z - o.z) < o.r);
        const floor = b.y < 0.2 && Math.hypot(b.x, b.z) < C.ARENA_RADIUS;
        if (stone || floor || b.travelled >= C.THROW.range) this.turnBack(b);
      }
      for (const t of this.players.values()) {
        if (t === owner || !isAlive(t) || t.shield > 0 || isDodging(t) || b.hit.has(t.id)) continue;
        if (Math.hypot(t.x - b.x, t.z - b.z) > C.THROW.radius || Math.abs(t.y + 1 - b.y) > 1.3) continue;
        b.hit.add(t.id);
        if (this.guards(t, b.x - b.dx, b.z - b.dz)) {
          this.block(t, owner, C.THROW.damage);
          if (!b.returning) this.turnBack(b);
        } else {
          this.damage(t, owner, C.THROW.damage, 'throw');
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
        const min = C.PLAYER_RADIUS * 2;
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
