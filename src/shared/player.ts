import * as C from './config';

export const Key = {
  Forward: 1, Back: 2, Left: 4, Right: 8, Jump: 16, Dash: 32,
  Attack: 64, Guard: 128, Push: 256, Pull: 512, Throw: 1024,
} as const;
export const ALL_KEYS = 2047;
/** Presses of these are sent straight away instead of waiting for the next batch. */
export const URGENT_KEYS = Key.Jump | Key.Dash | Key.Attack | Key.Guard | Key.Push | Key.Pull | Key.Throw;

export const Action = {
  None: 0, Swing1: 1, Swing2: 2, Swing3: 3, Push: 4, Pull: 5, Throw: 6, Stun: 7, Dead: 8,
} as const;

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
] as const;
export type PlayerState = { [K in (typeof FIELDS)[number]]: number };

export function newPlayer(id: number): PlayerState {
  const p = Object.fromEntries(FIELDS.map((f) => [f, 0])) as PlayerState;
  p.id = id;
  p.hp = C.MAX_HP;
  p.focus = C.MAX_FOCUS;
  p.grounded = 1;
  p.blade = 1;
  return p;
}

export const swingOf = (p: PlayerState): C.Swing | undefined =>
  p.action >= Action.Swing1 && p.action <= Action.Swing3 ? C.SWINGS[p.action - 1] : undefined;
export const isAlive = (p: PlayerState) => p.action !== Action.Dead;
export const isGuarding = (p: PlayerState) => p.guardT > 0;
export const isDodging = (p: PlayerState) => p.dashT > 0;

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
export function stepPlayer(p: PlayerState, input: Input) {
  const pressed = input.keys & ~p.prevKeys;
  p.prevKeys = input.keys;

  if (p.action === Action.Dead) {
    p.actionT++;
    p.guardT = 0;
    if (p.y > C.KILL_Y - 4) move(p, 0, 0, 0);
    return;
  }

  p.yaw = input.yaw;
  p.pitch = input.pitch;
  if (p.shield > 0) p.shield--;
  if (p.parryCd > 0) p.parryCd--;
  if (p.dashCd > 0) p.dashCd--;
  if (p.knockT > 0) p.knockT--;
  if (p.guardT === 0) p.focus = Math.min(C.MAX_FOCUS, p.focus + C.FOCUS_REGEN);

  stepAction(p, input.keys, pressed);

  // Movement keys, turned to face the camera.
  const stunned = p.action === Action.Stun;
  let f = 0;
  let r = 0;
  if (!stunned) {
    f = (input.keys & Key.Forward ? 1 : 0) - (input.keys & Key.Back ? 1 : 0);
    r = (input.keys & Key.Right ? 1 : 0) - (input.keys & Key.Left ? 1 : 0);
  }
  const len = Math.hypot(f, r) || 1;
  const sin = Math.sin(p.yaw);
  const cos = Math.cos(p.yaw);
  const dx = (-sin * f + cos * r) / len;
  const dz = (-cos * f - sin * r) / len;

  if (!stunned) {
    if (pressed & Key.Jump) {
      if (p.grounded) {
        p.vy = C.JUMP_SPEED;
        p.grounded = 0;
      } else if (p.leaps === 0 && spend(p, C.COST.leap)) {
        p.vy = C.LEAP_SPEED;
        p.leaps = 1;
      }
    }
    if (pressed & Key.Dash && p.dashCd === 0 && p.dashT === 0 && spend(p, C.COST.dash)) {
      const still = f === 0 && r === 0;
      p.dashT = C.DASH_TICKS;
      p.dashCd = C.DASH_COOLDOWN + C.DASH_TICKS;
      p.vx = (still ? -sin : dx) * C.DASH_SPEED;
      p.vz = (still ? -cos : dz) * C.DASH_SPEED;
      p.vy = Math.max(p.vy, 0);
    }
  }

  const speed = p.guardT > 0 ? C.GUARD_SPEED : swingOf(p) ? C.SWING_SPEED : C.RUN_SPEED;
  move(p, dx * speed, dz * speed, stunned ? 0 : 1);
}

function stepAction(p: PlayerState, keys: number, pressed: number) {
  if (p.action !== Action.None) {
    p.actionT++;
    const swing = swingOf(p);
    if (swing) {
      if (pressed & Key.Attack && p.actionT > 2) p.queued = 1;
      if (p.actionT >= swing.total) {
        p.combo = p.action % C.SWINGS.length;
        p.comboT = C.COMBO_WINDOW;
        const again = p.queued || keys & Key.Attack;
        setAction(p, Action.None);
        if (again) startSwing(p);
      }
    } else if (
      (p.action === Action.Push && p.actionT >= C.PUSH.total) ||
      (p.action === Action.Pull && p.actionT >= C.PULL.total) ||
      (p.action === Action.Throw && p.actionT >= C.THROW.total) ||
      (p.action === Action.Stun && p.actionT >= p.stunT)
    ) {
      setAction(p, Action.None);
    }
  } else if (p.comboT > 0 && --p.comboT === 0) {
    p.combo = 0;
  }

  if (p.action === Action.None) {
    if (pressed & Key.Push && spend(p, C.COST.push)) setAction(p, Action.Push);
    else if (pressed & Key.Pull && spend(p, C.COST.pull)) setAction(p, Action.Pull);
    else if (pressed & Key.Throw && p.blade && spend(p, C.COST.throw)) setAction(p, Action.Throw);
    else if (pressed & Key.Attack && p.blade) startSwing(p);
  }

  const wantsGuard = keys & Key.Guard && p.action === Action.None && p.blade && p.focus > 0;
  if (wantsGuard) {
    if (p.guardT === 0) p.parryOk = p.parryCd === 0 ? 1 : 0;
    p.guardT = Math.min(p.guardT + 1, 999);
  } else if (p.guardT > 0) {
    dropGuard(p);
  }
}

function startSwing(p: PlayerState) {
  setAction(p, Action.Swing1 + p.combo);
  p.comboT = 0;
  // A short lunge, so swings carry you towards whoever you're aiming at.
  if (p.grounded) {
    p.vx -= Math.sin(p.yaw) * 4;
    p.vz -= Math.cos(p.yaw) * 4;
  }
}

function move(p: PlayerState, tx: number, tz: number, control: number) {
  if (p.dashT > 0) {
    if (--p.dashT === 0) {
      p.vx *= C.RUN_SPEED / C.DASH_SPEED;
      p.vz *= C.RUN_SPEED / C.DASH_SPEED;
    }
  } else {
    const accel = p.knockT > 0 ? (p.grounded ? 14 : 5) : p.grounded ? 70 : 22 * control;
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
  const prevY = p.y;
  p.x += p.vx * C.DT;
  p.y += p.vy * C.DT;
  p.z += p.vz * C.DT;

  for (const o of C.OBSTACLES) {
    if (p.y >= o.top - 0.35 || p.y < -2) continue;
    pushOut(p, o.x, o.z, o.r + C.PLAYER_RADIUS, 1);
  }
  // Below the rim you're outside the platform, not inside its stone.
  if (prevY < -0.5) pushOut(p, 0, 0, C.ARENA_RADIUS + C.PLAYER_RADIUS, 1);

  const ground = groundAt(p.x, p.z, prevY);
  if (p.y <= ground && p.vy <= 0 && prevY >= ground - 0.5) {
    p.y = ground;
    p.vy = 0;
    p.grounded = 1;
    p.leaps = 0;
  } else if (p.y > ground + 0.02) {
    p.grounded = 0;
  }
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

/** Height of the floor under a point, or -Infinity over the drop. */
export function groundAt(x: number, z: number, fromY: number): number {
  let h = x * x + z * z <= C.ARENA_RADIUS * C.ARENA_RADIUS ? 0 : -Infinity;
  for (const o of C.OBSTACLES) {
    if (o.top > h && fromY >= o.top - 0.35 && (x - o.x) ** 2 + (z - o.z) ** 2 <= o.r * o.r) h = o.top;
  }
  return h;
}
