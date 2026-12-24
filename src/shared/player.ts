import * as C from './config';
import { ARENA, type Land, distanceTo, inTheWay, near } from './land';

export const Key = {
  Forward: 1, Back: 2, Left: 4, Right: 8, Jump: 16, Dash: 32,
  Attack: 64, Guard: 128, Push: 256, Pull: 512, Throw: 1024, SpecialA: 2048, SpecialB: 4096, SpecialC: 8192,
} as const;
export const ALL_KEYS = 16383;
/** The jump in mid-air has no key of its own, so it gets a bit of its own among the locks. */
export const LEAP_LOCK = 16384;
/** Presses of these are sent straight away instead of waiting for the next batch. */
export const URGENT_KEYS = Key.Jump | Key.Dash | Key.Attack | Key.Guard | Key.Push | Key.Pull | Key.Throw
  | Key.SpecialA | Key.SpecialB | Key.SpecialC;

export const Action = {
  None: 0, Swing1: 1, Swing2: 2, Swing3: 3, Push: 4, Pull: 5, Throw: 6, Stun: 7, Dead: 8,
  Swing4: 9, Whirl: 10, Flash: 11,
  Bite: 12, Pounce: 13, Swipe: 14, Slam: 15, Charge: 16,
  Stab: 17, Gust: 18, Dive: 19, Reap: 20, Quake: 21, Call: 22,
  Heave: 23,
} as const;

/** Improvements a fighter can have, as bits of `traits`. */
export const Trait = {
  LongReach: 1, SecondWind: 2, Opening: 4, QuickHands: 8, FourthCut: 16, Glide: 32, Stride: 64, Ride: 128,
  WidePush: 256, LightTouch: 512, Gather: 1024, DeadWeight: 2048, LongThrow: 4096, Calm: 8192,
} as const;
/** What can go in the three special slots. */
export const Special = { None: 0, Whirl: 1, Flash: 2, Heave: 3 } as const;

export interface Input { keys: number; yaw: number; pitch: number }

/**
 * Everything the simulation knows about a fighter. All fields are plain numbers, so the
 * whole thing can be sent over the wire and rebuilt exactly for client-side prediction.
 */
export const FIELDS = [
  'id', 'x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'hp', 'focus',
  'action', 'actionT', 'grounded', 'leaps', 'combo', 'comboT', 'queued',
  'guardT', 'parryOk', 'parryCd', 'dashT', 'dashCd', 'knockT', 'stunT',
  'blade', 'shield', 'prevKeys', 'ack', 'kills', 'deaths',
  'maxHp', 'traits', 'slotA', 'slotB', 'slotC', 'hilt', 'locked', 'airT', 'flungT', 'pace', 'bulk',
] as const;
export type PlayerState = { [K in (typeof FIELDS)[number]]: number };

export function newPlayer(id: number): PlayerState {
  const p = Object.fromEntries(FIELDS.map((f) => [f, 0])) as PlayerState;
  p.id = id;
  p.hp = p.maxHp = C.MAX_HP;
  p.focus = C.MAX_FOCUS;
  p.grounded = 1;
  p.blade = 1;
  p.pace = 1;
  return p;
}

export const has = (p: PlayerState, trait: number) => (p.traits & trait) !== 0;

/** The combo in order. The last one needs Fourth Cut. */
const COMBO: number[] = [Action.Swing1, Action.Swing2, Action.Swing3, Action.Swing4];
/** Every swing, worked out once for each blade, and for each mix of Long Reach (1) and Quick Hands (2). */
const SWINGS = C.HILTS.map((h) => [0, 1, 2, 3].map((mix) => [...C.SWINGS, C.FOURTH].map((s): C.Swing => ({
  ...s,
  damage: s.damage * h.damage,
  arc: s.arc + h.arc,
  range: s.range + h.reach + (mix & 1 ? C.LONG_REACH : 0),
  windup: s.windup + h.windup - (mix & 2 ? C.QUICK.windup : 0),
  total: s.total + h.total - (mix & 2 ? C.QUICK.total : 0),
}))));
const WHIRLS = C.HILTS.map((h): C.Swing => ({ ...C.WHIRL, range: C.WHIRL.range + h.reach }));

/** The combo swing in progress, if any. */
export const swingOf = (p: PlayerState): C.Swing | undefined =>
  SWINGS[p.hilt][(has(p, Trait.LongReach) ? 1 : 0) + (has(p, Trait.QuickHands) ? 2 : 0)][COMBO.indexOf(p.action)];
/** What a move costs this fighter in focus. */
export const costOf = (p: PlayerState, move: keyof typeof C.COST) =>
  has(p, Trait.LightTouch) && (move === 'push' || move === 'pull' || move === 'throw') ? Math.round(C.COST[move] * C.LIGHT_TOUCH) : C.COST[move];
/** What creatures do, by action. */
export const BLOWS: Partial<Record<number, C.Blow>> = {
  [Action.Bite]: C.BITE, [Action.Pounce]: C.POUNCE, [Action.Swipe]: C.SWIPE, [Action.Slam]: C.SLAM, [Action.Charge]: C.CHARGE,
  [Action.Stab]: C.STAB, [Action.Gust]: C.GUST, [Action.Dive]: C.DIVE, [Action.Reap]: C.REAP, [Action.Quake]: C.QUAKE, [Action.Call]: C.CALL,
};
/** Any cut or blow in progress, specials included. */
export const strikeOf = (p: PlayerState): C.Blow | undefined =>
  p.action === Action.Whirl ? WHIRLS[p.hilt] : p.action === Action.Flash ? C.FLASH : swingOf(p) ?? BLOWS[p.action];
export const isAlive = (p: PlayerState) => p.action !== Action.Dead;
export const isGuarding = (p: PlayerState) => p.guardT > 0;
export const isDodging = (p: PlayerState) => p.dashT > 0;
export const isRiding = (p: PlayerState) => has(p, Trait.Ride);
/** Flat out, for as long as the hart has the breath for it. */
export const isGalloping = (p: PlayerState) => isRiding(p) && (p.prevKeys & Key.Dash) !== 0 && p.dashCd === 0 && p.focus > 1;
/** Hanging from the wind: the robe is spread and the fall has turned into flight. */
export const isGliding = (p: PlayerState) =>
  has(p, Trait.Glide) && !p.grounded && p.vy < 0.5 + C.GLIDE.lift && (p.prevKeys & Key.Jump) !== 0
  && !isRiding(p) && p.action === Action.None && p.dashT === 0 && p.flungT === 0 && p.airT > 10;

export function setAction(p: PlayerState, action: number) {
  p.action = action;
  p.actionT = 0;
  p.queued = 0;
  if (action !== Action.None && p.guardT > 0) dropGuard(p);
}

export function stun(p: PlayerState, ticks: number) {
  setAction(p, Action.Stun);
  p.stunT = ticks;
  p.combo = 0;
  p.comboT = 0;
  p.dashT = 0;
}

function dropGuard(p: PlayerState) {
  p.guardT = 0;
  p.parryOk = 0;
  p.parryCd = C.PARRY_COOLDOWN;
}

const spend = (p: PlayerState, cost: number) => {
  if (p.focus < cost) return false;
  p.focus -= cost;
  return true;
};

/**
 * Advances one fighter by one tick. This is a pure function of (state, input): the browser runs
 * it to react instantly, the room runs the same code to decide what really happened.
 */
export function stepPlayer(p: PlayerState, input: Input, land: Land = ARENA) {
  // Moves not learned yet may as well not have keys.
  // In the saddle that key means something else, and the hart needs no teaching.
  const keys = input.keys & ~(isRiding(p) ? p.locked & ~Key.Dash : p.locked);
  const pressed = keys & ~p.prevKeys;
  p.prevKeys = keys;

  if (p.action === Action.Dead) {
    p.actionT++;
    p.guardT = 0;
    if (p.y > C.KILL_Y - 4) move(p, 0, 0, 0, land);
    return;
  }

  p.yaw = input.yaw;
  p.pitch = input.pitch;
  if (p.shield > 0) p.shield--;
  if (p.parryCd > 0) p.parryCd--;
  if (p.dashCd > 0) p.dashCd--;
  if (p.knockT > 0) p.knockT--;
  if (p.guardT === 0) p.focus = Math.min(C.MAX_FOCUS, p.focus + C.FOCUS_REGEN * (has(p, Trait.Calm) ? C.CALM : 1));

  // Hands are for the reins up there. Drawing a sword means getting down first.
  const riding = isRiding(p);
  stepAction(p, riding ? 0 : keys, riding ? 0 : pressed);

  // Movement keys, turned to face the camera.
  const stunned = p.action === Action.Stun;
  let f = 0;
  let r = 0;
  if (!stunned) {
    f = (keys & Key.Forward ? 1 : 0) - (keys & Key.Back ? 1 : 0);
    r = (keys & Key.Right ? 1 : 0) - (keys & Key.Left ? 1 : 0);
  }
  const len = Math.hypot(f, r) || 1;
  const sin = Math.sin(p.yaw);
  const cos = Math.cos(p.yaw);
  const dx = (-sin * f + cos * r) / len;
  const dz = (-cos * f - sin * r) / len;

  if (!stunned) {
    if (pressed & Key.Jump) {
      if (p.grounded) {
        p.vy = riding ? C.RIDE.jump : C.JUMP_SPEED;
        p.grounded = 0;
      } else if (!riding && p.leaps === 0 && !(p.locked & LEAP_LOCK) && spend(p, C.COST.leap)) {
        p.vy = C.LEAP_SPEED;
        p.leaps = 1;
      }
    }
    if (riding) {
      if (isGalloping(p) && (f || r)) p.focus -= C.RIDE.effort;
      if (p.focus <= 1 && p.dashCd === 0) p.dashCd = C.RIDE.blown;
    } else if (pressed & Key.Dash && p.dashCd === 0 && p.dashT === 0 && spend(p, C.COST.dash)) {
      const still = f === 0 && r === 0;
      p.dashT = C.DASH_TICKS;
      p.dashCd = C.DASH_COOLDOWN + C.DASH_TICKS;
      p.vx = (still ? -sin : dx) * C.DASH_SPEED;
      p.vz = (still ? -cos : dz) * C.DASH_SPEED;
      p.vy = Math.max(p.vy, 0);
    }
  }

  const blow = BLOWS[p.action];
  const speed = isGliding(p) ? C.GLIDE.speed : riding ? (isGalloping(p) ? C.RIDE.gallop : C.RIDE.trot) : p.guardT > 0 ? C.GUARD_SPEED
    : blow || p.action === Action.Heave ? 0 : strikeOf(p) ? C.SWING_SPEED : has(p, Trait.Stride) ? C.STRIDE_SPEED : C.RUN_SPEED * p.pace;
  if (blow?.rush && p.actionT >= blow.windup && p.actionT < blow.windup + blow.active) {
    p.vx = -sin * blow.rush;
    p.vz = -cos * blow.rush;
  }
  const slow = land.wade && p.grounded ? land.wade(p.x, p.z, p.y) : 1;
  move(p, dx * speed * slow, dz * speed * slow, stunned ? 0 : 1, land);
}

function stepAction(p: PlayerState, keys: number, pressed: number) {
  if (p.action !== Action.None) {
    p.actionT++;
    const swing = swingOf(p);
    if (swing) {
      if (pressed & Key.Attack && p.actionT > 2) p.queued = 1;
      if (p.actionT >= swing.total) {
        p.combo = (COMBO.indexOf(p.action) + 1) % (has(p, Trait.FourthCut) ? 4 : 3);
        p.comboT = C.COMBO_WINDOW;
        const again = p.queued || keys & Key.Attack;
        setAction(p, Action.None);
        if (again) startSwing(p);
      }
    } else if (
      (p.action === Action.Push && p.actionT >= C.PUSH.total) ||
      (p.action === Action.Pull && p.actionT >= C.PULL.total) ||
      (p.action === Action.Throw && p.actionT >= C.THROW.total) ||
      (p.action === Action.Heave && p.actionT >= C.HEAVE.total) ||
      p.actionT >= (strikeOf(p)?.total ?? Infinity) ||
      (p.action === Action.Stun && p.actionT >= p.stunT)
    ) {
      setAction(p, Action.None);
    }
  } else if (p.comboT > 0 && --p.comboT === 0) {
    p.combo = 0;
  }

  if (p.action === Action.None) {
    const special = pressed & Key.SpecialA ? p.slotA : pressed & Key.SpecialB ? p.slotB : pressed & Key.SpecialC ? p.slotC : Special.None;
    if (special && (p.blade || special === Special.Heave)) startSpecial(p, special);
    else if (pressed & Key.Push && spend(p, costOf(p, 'push'))) setAction(p, Action.Push);
    else if (pressed & Key.Pull && spend(p, costOf(p, 'pull'))) setAction(p, Action.Pull);
    else if (pressed & Key.Throw && p.blade && spend(p, costOf(p, 'throw'))) setAction(p, Action.Throw);
    // Holding the button keeps cutting, also after something else got in the way, but never stops a guard going up.
    else if ((pressed & Key.Attack || (keys & Key.Attack && !(keys & Key.Guard))) && p.blade) startSwing(p);
  }

  const wantsGuard = keys & Key.Guard && p.action === Action.None && p.blade && p.focus > 0;
  if (wantsGuard) {
    if (p.guardT === 0) p.parryOk = p.parryCd === 0 ? 1 : 0;
    p.guardT = Math.min(p.guardT + 1, 999);
  } else if (p.guardT > 0) {
    dropGuard(p);
  }
}

function startSpecial(p: PlayerState, special: number) {
  if (special === Special.Whirl && spend(p, C.COST.whirl)) setAction(p, Action.Whirl);
  else if (special === Special.Heave && spend(p, C.COST.heave)) setAction(p, Action.Heave);
  else if (special === Special.Flash && spend(p, C.COST.flash)) {
    setAction(p, Action.Flash);
    // It rides on the dash, so nothing can touch you until you come out the other side.
    p.dashT = C.FLASH.active + 1;
    p.vx = -Math.sin(p.yaw) * C.FLASH.speed;
    p.vz = -Math.cos(p.yaw) * C.FLASH.speed;
    p.vy = Math.max(p.vy, 0);
  }
}

function startSwing(p: PlayerState) {
  setAction(p, COMBO[p.combo]);
  p.comboT = 0;
  // A short lunge, so swings carry you towards whoever you're aiming at.
  if (p.grounded) {
    p.vx -= Math.sin(p.yaw) * 4;
    p.vz -= Math.cos(p.yaw) * 4;
  }
}

function move(p: PlayerState, tx: number, tz: number, control: number, land: Land) {
  const wasDown = p.grounded === 1;
  if (p.flungT > 0) {
    // Flying along a pull: nothing steers or slows it until it's over.
    if (--p.flungT === 0) settle(p);
  } else if (p.dashT > 0) {
    if (--p.dashT === 0) {
      p.vx *= C.RUN_SPEED / C.DASH_SPEED;
      p.vz *= C.RUN_SPEED / C.DASH_SPEED;
    }
  } else {
    const accel = p.knockT > 0 ? (p.grounded ? 14 : 5) : isRiding(p) ? C.RIDE.accel : p.grounded ? 70 : 22 * control;
    const dx = tx - p.vx;
    const dz = tz - p.vz;
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, accel * C.DT);
    if (d > 0) {
      p.vx += (dx / d) * step;
      p.vz += (dz / d) * step;
    }
  }

  p.vy -= C.GRAVITY * C.DT;
  if (isGliding(p)) {
    if (land.liftAt(p.x, p.z, p.y)) p.vy = Math.min(C.GLIDE.lift, p.vy + (C.GRAVITY + 26) * C.DT);
    else p.vy = Math.max(p.vy, -C.GLIDE.sink);
  }
  const prevY = p.y;
  const prevX = p.x;
  const prevZ = p.z;
  p.x += p.vx * C.DT;
  p.y += p.vy * C.DT;
  p.z += p.vz * C.DT;

  for (const s of land.near(p.x, p.z)) {
    if (!inTheWay(s, p.y) || (s.veil && p.dashT > 0)) continue;
    const min = s.r + C.PLAYER_RADIUS + p.bulk;
    if (distanceTo(s, p.x, p.z) < min) pushOut(p, near.x, near.z, min, 1);
  }
  // Below the rim you're outside the platform, not inside its stone.
  const rock = land.rockAt(p.x, p.z, prevY);
  if (rock) pushOut(p, rock.x, rock.z, rock.r + C.PLAYER_RADIUS, 1);

  land.hold?.(p, prevX, prevZ);

  const ground = land.groundAt(p.x, p.z, prevY);
  // Running downhill keeps your feet on the slope instead of taking off at every dip.
  const close = p.y <= ground || (wasDown && p.y - ground < land.snap);
  if (close && p.vy <= 0 && prevY >= ground - land.step) {
    p.y = ground;
    p.vy = 0;
    p.grounded = 1;
    p.leaps = 0;
    p.airT = 0;
    if (p.flungT > 0) {
      p.flungT = 0;
      settle(p);
    }
  } else if (p.y > ground + 0.02) {
    p.grounded = 0;
  }
  if (!p.grounded) p.airT = Math.min(999, p.airT + 1);
}

/** Takes most of the speed out of a long flight, so nobody skids off where it was meant to end. */
function settle(p: PlayerState) {
  p.vx *= 0.25;
  p.vz *= 0.25;
}

function pushOut(p: PlayerState, cx: number, cz: number, min: number, bounce: number) {
  const dx = p.x - cx;
  const dz = p.z - cz;
  const d = Math.hypot(dx, dz);
  if (d >= min || d === 0) return;
  const nx = dx / d;
  const nz = dz / d;
  p.x = cx + nx * min;
  p.z = cz + nz * min;
  const into = p.vx * nx + p.vz * nz;
  if (into < 0) {
    p.vx -= into * nx * bounce;
    p.vz -= into * nz * bounce;
  }
}
