import * as C from './config';
import { Action, type Input, Key, type PlayerState, isAlive, isGuarding, swingOf } from './player';
import type { World } from './world';

export const BOT_NAMES = [
  'Brother Oswin', 'Sister Maud', 'Brother Quill', 'Sister Tansy', 'Brother Hobb',
  'Sister Ember', 'Brother Fenn', 'Sister Wren', 'Brother Alder', 'Sister Isolde',
];

/** Movement keys that go in a world direction without turning away from whatever `yaw` faces. */
export function steer(yaw: number, dir: number) {
  const rel = Math.atan2(Math.sin(dir - yaw), Math.cos(dir - yaw));
  let k = 0;
  if (Math.abs(rel) < 1.2) k |= Key.Forward;
  if (Math.abs(rel) > 1.95) k |= Key.Back;
  if (rel > 0.4 && rel < 2.75) k |= Key.Left;
  if (rel < -0.4 && rel > -2.75) k |= Key.Right;
  return k;
}

/** Anything that can steer a fighter in place of a person. */
export interface Brain {
  readonly id: number;
  targetId: number;
  think(world: World, crowd: Map<number, number>): Input;
}

/** A computer-controlled fighter. Plays by the same rules and inputs as a person. */
export class Bot implements Brain {
  targetId = 0;
  /** While set, keeps its distance and waits for a turn, so a crowd doesn't all strike at once. */
  hold = false;
  private rethink = 0;
  private strafe = 1;
  protected yaw = 0;
  private guardFor = 0;
  private wait = 0;
  private judged = -1;

  constructor(readonly id: number, private readonly skill = 0.5, private readonly knows = { push: true, pull: true, throw: true }) {}

  /** `crowd` says how many bots are already after each fighter, so they don't all pile onto one person. */
  think(world: World, crowd: Map<number, number>): Input {
    const me = world.players.get(this.id)!;
    const rnd = world.random;
    if (!isAlive(me)) return { keys: 0, yaw: this.yaw, pitch: 0 };

    if (--this.rethink <= 0) {
      this.rethink = 25 + rnd() * 35;
      // Mostly circle towards the middle; a bit of randomness keeps it from looking mechanical.
      const inward = me.x * Math.cos(this.yaw) - me.z * Math.sin(this.yaw) > 0 ? -1 : 1;
      this.strafe = rnd() < 0.6 ? inward : -inward;
      this.targetId = this.pickTarget(world, me, crowd);
    }
    let foe = world.players.get(this.targetId);
    if (!foe || !isAlive(foe)) {
      this.targetId = this.pickTarget(world, me, crowd);
      foe = world.players.get(this.targetId);
    }

    let keys = 0;
    const home = Math.atan2(me.x, me.z); // yaw that looks back at the centre
    const edge = Math.hypot(me.x, me.z);
    let aim = home;
    if (foe) {
      const dx = foe.x - me.x;
      const dz = foe.z - me.z;
      const dist = Math.hypot(dx, dz);
      aim = Math.atan2(-dx, -dz);
      if (this.wait > 0) this.wait--;

      // Each incoming swing gets one decision: notice it and guard, or miss it.
      const threat = swingOf(foe);
      if (threat && dist < 3.8 && foe.actionT <= 3 && this.judged !== world.tick - foe.actionT) {
        this.judged = world.tick - foe.actionT;
        if (rnd() < 0.2 + this.skill * 0.5) this.guardFor = 8 + rnd() * 14;
      }

      if (this.guardFor > 0) {
        this.guardFor--;
        keys |= Key.Guard;
      } else if (this.hold) {
        // Waiting for a turn: no attacks.
      } else if (this.knows.push && this.canRingOut(me, foe, dist) && me.focus > C.COST.push && rnd() < 0.2) {
        keys |= Key.Push;
      } else if (dist < 3 && this.wait <= 0 && foe.shield === 0) {
        if (this.knows.push && isGuarding(foe) && me.focus > C.COST.push && rnd() < 0.12) keys |= Key.Push;
        else keys |= me.prevKeys & Key.Attack ? 0 : Key.Attack;
        // Pause after a finisher, and now and then mid-combo, so there are openings to punish.
        if (me.action === Action.Swing3 || (swingOf(me) && rnd() < 0.06)) this.wait = 20 + (1 - this.skill) * 50;
      } else if (dist > 6 && dist < 13 && me.focus > 70) {
        const roll = rnd();
        if (roll < 0.012) keys |= this.knows.throw ? Key.Throw : 0;
        else if (roll < 0.02) keys |= this.knows.pull ? Key.Pull : 0;
      }
      if (dist > (this.hold ? 5.4 : 2.4)) keys |= Key.Forward;
      else if (dist < (this.hold ? 4.4 : 1.3)) keys |= Key.Back;
      if (dist < 7) keys |= this.strafe > 0 ? Key.Right : Key.Left;
      if (dist > 8 && rnd() < 0.008) keys |= Key.Dash;
      if (rnd() < 0.006) keys |= Key.Jump;
    }

    // Staying on the platform beats everything else.
    const outward = (me.x * me.vx + me.z * me.vz) / (edge || 1);
    if (me.y < -0.2 || (!me.grounded && edge > C.ARENA_RADIUS)) {
      aim = home;
      keys = Key.Forward | (me.vy < 0 && !(me.prevKeys & Key.Jump) ? Key.Jump : 0);
    } else if (edge > C.ARENA_RADIUS - 2.5 && outward > -1) {
      keys = (keys & ~(Key.Forward | Key.Back | Key.Left | Key.Right | Key.Dash)) | steer(this.yaw, home);
    }

    // Turn at a human speed rather than snapping.
    const diff = Math.atan2(Math.sin(aim - this.yaw), Math.cos(aim - this.yaw));
    const turn = 0.16 + this.skill * 0.12;
    this.yaw += Math.max(-turn, Math.min(turn, diff));
    return { keys, yaw: this.yaw, pitch: 0 };
  }

  /** True when a push from here would carry the opponent over the rim. */
  private canRingOut(me: PlayerState, foe: PlayerState, dist: number) {
    if (dist > C.PUSH.range * 0.6 || dist < 0.5 || foe.shield > 0) return false;
    const flight = 3 + 6 * (1 - foe.hp / C.MAX_HP);
    const x = foe.x + ((foe.x - me.x) / dist) * flight;
    const z = foe.z + ((foe.z - me.z) / dist) * flight;
    return Math.hypot(x, z) > C.ARENA_RADIUS;
  }

  private pickTarget(world: World, me: PlayerState, crowd: Map<number, number>) {
    let best = 0;
    let score = Infinity;
    for (const p of world.players.values()) {
      if (!world.hostile(me.id, p.id) || !isAlive(p)) continue;
      const others = (crowd.get(p.id) ?? 0) - (p.id === this.targetId ? 1 : 0);
      const s = Math.hypot(p.x - me.x, p.z - me.z) + world.random() * 4 + others * 12;
      if (s < score) {
        score = s;
        best = p.id;
      }
    }
    return best;
  }
}
