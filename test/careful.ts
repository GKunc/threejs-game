import { Action, BLOWS, type Input, Key, isAlive, strikeOf } from '../src/shared/player';
import type { World } from '../src/shared/world';
import type { Hazard } from '../src/vale/saga';

const turnTo = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** Somebody who has read the tips: gets out of the way of what can't be stopped, stops what can, and hits back afterwards. */
export function careful(world: World, me: number, hazards: readonly Hazard[], blind = false): Input {
  const p = world.players.get(me)!;
  const foe = [...world.players.values()].filter((o) => isAlive(o) && world.hostile(me, o.id)).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
  if (!foe || !isAlive(p)) return { keys: 0, yaw: p.yaw, pitch: 0 };
  const [dx, dz] = [foe.x - p.x, foe.z - p.z];
  const far = Math.hypot(dx, dz);
  const gap = far - foe.bulk - p.bulk;
  const yaw = Math.atan2(-dx, -dz);
  /** Keys that go in a direction while still facing the foe. */
  const go = (x: number, z: number) => {
    const rel = turnTo(Math.atan2(-x, -z), yaw);
    let k = 0;
    if (Math.abs(rel) < 1.2) k |= Key.Forward;
    if (Math.abs(rel) > 1.95) k |= Key.Back;
    if (rel > 0.4 && rel < 2.75) k |= Key.Left;
    if (rel < -0.4 && rel > -2.75) k |= Key.Right;
    return k;
  };
  const again = (key: number) => (p.prevKeys & key ? 0 : key);
  const swing = gap < 2 ? again(Key.Attack) | (gap > 0.9 ? Key.Forward : 0) : Key.Forward;
  if (blind) return { keys: swing, yaw, pitch: 0 };

  for (const h of hazards) {
    if (h.kind === 'wave') {
      const left = Math.hypot(p.x - h.x, p.z - h.z) - h.r;
      if (h.r > 0 && left > 0.4 && left < 2.4 && p.grounded) return { keys: again(Key.Jump), yaw, pitch: 0 };
    } else if (h.kind === 'spot') {
      const [ox, oz] = [p.x - h.x, p.z - h.z];
      if (Math.hypot(ox, oz) < h.r + 0.7) return { keys: go(ox || 0.1, oz) | (h.left < 9 ? again(Key.Dash) : 0), yaw, pitch: 0 };
    } else {
      const [lx, lz] = [h.bx - h.ax, h.bz - h.az];
      const long = Math.hypot(lx, lz);
      const side = ((p.x - h.ax) * lz - (p.z - h.az) * lx) / long;
      if (Math.abs(side) < h.half + 0.8) return { keys: go((side >= 0 ? 1 : -1) * lz, (side >= 0 ? -1 : 1) * lx) | (h.left < 8 ? again(Key.Dash) : 0), yaw, pitch: 0 };
    }
  }
  // Nobody sees a thing the moment it starts.
  const blow = foe.actionT < 5 ? undefined : BLOWS[foe.action];
  const left = blow ? blow.windup - foe.actionT : 0;
  if (blow && foe.actionT < blow.windup + blow.active) {
    if (foe.action === Action.Charge) return { keys: Key.Right | (left < 3 && gap < 5 ? again(Key.Dash) : 0), yaw, pitch: 0 };
    if (foe.action === Action.Gust) return { keys: left <= 1 ? again(Key.Dash) | Key.Right : Key.Right, yaw, pitch: 0 };
    if (blow.heavy) return { keys: left <= 6 && left > 0 && gap < blow.range + 0.6 && p.grounded ? again(Key.Jump) : 0, yaw, pitch: 0 };
    if (foe.action === Action.Dive || foe.action === Action.Call) return { keys: Key.Right, yaw, pitch: 0 };
    if (gap < blow.range + 0.8) return { keys: left <= 4 ? Key.Guard : 0, yaw, pitch: 0 };
  }
  // Against a sword: up with the guard when theirs moves.
  const theirs = blow ? undefined : strikeOf(foe);
  if (theirs && gap < theirs.range + 0.8 && foe.actionT < theirs.windup + theirs.active) return { keys: Key.Guard, yaw, pitch: 0 };
  if (foe.shield > 0) return { keys: Key.Right, yaw, pitch: 0 };
  return { keys: swing, yaw, pitch: 0 };
}
