// Every gameplay number lives here, so balancing the game means editing this file only.

export const TICK_RATE = 30;
export const DT = 1 / TICK_RATE;
/** The room broadcasts its state every N ticks (15 times a second). */
export const SNAPSHOT_EVERY = 2;
/** Clients bundle N ticks of input per message. Incoming messages are what the free plan meters. */
export const INPUT_BATCH = 3;

export const MAX_PLAYERS = 8;
/** Bots top a room up to this many fighters. */
export const BOT_FILL = 4;

export const MATCH_TICKS = 5 * 60 * TICK_RATE;
export const RESULTS_TICKS = 8 * TICK_RATE;
export const KILL_TARGET = 15;
export const RESPAWN_TICKS = 2.5 * TICK_RATE;
export const SPAWN_SHIELD_TICKS = 1.5 * TICK_RATE;
/** Someone who gives no input for this long is dropped, so an open tab can't use up the quota. */
export const IDLE_KICK_TICKS = 90 * TICK_RATE;

export const ARENA_RADIUS = 15;
export const SPAWN_RING = ARENA_RADIUS * 0.72;
export const KILL_Y = -16;
export const PLAYER_RADIUS = 0.45;

export interface Obstacle { x: number; z: number; r: number; top: number }

export const PILLAR_COUNT = 10;
export const PILLAR_RING = ARENA_RADIUS - 1.6;
export const PILLARS: Obstacle[] = Array.from({ length: PILLAR_COUNT }, (_, i) => {
  const a = ((i + 0.5) / PILLAR_COUNT) * Math.PI * 2;
  return { x: Math.cos(a) * PILLAR_RING, z: Math.sin(a) * PILLAR_RING, r: 0.75, top: 9 };
});
export const PLINTHS: Obstacle[] = Array.from({ length: 4 }, (_, i) => {
  const a = ((i + 0.5) / 4) * Math.PI * 2;
  return { x: Math.cos(a) * ARENA_RADIUS * 0.56, z: Math.sin(a) * ARENA_RADIUS * 0.56, r: 1.2, top: 1.3 };
});
export const OBSTACLES: Obstacle[] = [...PILLARS, ...PLINTHS];

export const RUN_SPEED = 7;
export const GUARD_SPEED = 3.4;
export const SWING_SPEED = 4.2;
export const GRAVITY = 22;
export const JUMP_SPEED = 8.4;
export const LEAP_SPEED = 9.6;
export const DASH_SPEED = 19;
export const DASH_TICKS = 6;
export const DASH_COOLDOWN = 18;

export const MAX_HP = 100;
export const MAX_FOCUS = 100;
export const FOCUS_REGEN = 15 * DT;
export const HP_REGEN = 8 * DT;
export const HP_REGEN_DELAY = 6 * TICK_RATE;
export const KILL_HEAL = 40;

export const COST = { leap: 12, dash: 18, push: 40, pull: 30, throw: 25, whirl: 45, flash: 40, heave: 50 } as const;

export interface Swing { windup: number; active: number; total: number; damage: number; arc: number; range: number; shove?: number }
export const SWINGS: Swing[] = [
  { windup: 4, active: 4, total: 14, damage: 18, arc: 1.15, range: 2.9 },
  { windup: 4, active: 4, total: 14, damage: 18, arc: 1.15, range: 2.9 },
  { windup: 7, active: 4, total: 21, damage: 32, arc: 0.8, range: 3.2 },
];
export const COMBO_WINDOW = 12;

// ---------- Earned in single player only. Online, everyone fights without these.

/** The extra cut Fourth Cut adds to the end of the combo: a sweep from shoulder to shoulder. */
export const FOURTH: Swing = { windup: 6, active: 5, total: 22, damage: 40, arc: 2, range: 3.3, shove: 8 };
export const WHIRL: Swing = { windup: 6, active: 8, total: 22, damage: 30, arc: Math.PI, range: 3.4, shove: 10 };
/** A dash that cuts whoever you pass through. */
export const FLASH: Swing & { speed: number } = { windup: 1, active: 8, total: 14, damage: 30, arc: Math.PI, range: 1.7, speed: 24 };
export const LONG_REACH = 0.6;
/** Quick Hands: ticks saved before the cut lands, and over the whole swing. */
export const QUICK = { windup: 1, total: 3 };
/** Opening: extra damage against someone who is stunned. */
export const OPENING = 1.5;
export const SECOND_WIND = { heal: 70, focus: 40 };
/** The open hand. Wide Push: how much farther and wider it goes. */
export const WIDE = { range: 1.5, arc: 0.55 };
/** Light Touch: what's left of the cost of a push, a pull or a throw. */
export const LIGHT_TOUCH = 2 / 3;
/** Gather: how many a pull brings at once, and how far to the sides it looks for them. */
export const GATHER = { most: 3, arc: 0.6 };
/** Dead Weight: what a push and a pull do by themselves, and how much harder they are on the footing of anything big. */
export const DEAD_WEIGHT = { push: 14, pull: 10, poise: 2 };
/** Long Throw: added to how far the blade flies, and how hard it hits. */
export const LONG_THROW = { range: 7, damage: 9 };
/** Everybody round you goes up in the air and stays there a moment. */
export const HEAVE = { windup: 9, total: 26, damage: 18, range: 6, height: 3, lift: 10.5, speed: 3, stun: 32, poise: 90 };
/** How much faster focus comes back to somebody dressed for it. */
export const CALM = 1.35;

/** What a blade changes about a cut. The first is what everybody carries online. */
export interface Hilt { reach: number; arc: number; windup: number; total: number; damage: number }
export const HILTS: Hilt[] = [
  { reach: 0, arc: 0, windup: 0, total: 0, damage: 1 },
  // Thin and short.
  { reach: -0.3, arc: 0, windup: -1, total: -3, damage: 0.84 },
  // Broad and heavy.
  { reach: 0.15, arc: 0.1, windup: 2, total: 5, damage: 1.45 },
  // A short blade on a long haft.
  { reach: 0.75, arc: 0.4, windup: 1, total: 2, damage: 0.92 },
];
/** Gliding: how fast you sink, how fast you travel, and how fast rising air carries you up. */
export const GLIDE = { sink: 1.7, speed: 10.5, lift: 8 };
/** Running with nobody to fight nearby. */
export const STRIDE_SPEED = 9.2;
/** On the hart: how fast it trots and gallops, how quickly it changes its mind, and what a gallop costs in focus. */
export const RIDE = { trot: 12, gallop: 18.5, accel: 25, jump: 9.6, effort: FOCUS_REGEN + 9 * DT, blown: 1.6 * TICK_RATE };

/** What a creature does instead of swinging a sword. */
export interface Blow extends Swing {
  /** Goes over or under anybody whose feet are this much higher or lower. */
  height?: number;
  /** Too heavy to guard against: get out of the way. */
  heavy?: boolean;
  /** Carries them forward this fast while it lasts. */
  rush?: number;
}
export const BITE: Blow = { windup: 11, active: 3, total: 28, damage: 11, arc: 0.8, range: 1.7 };
export const POUNCE: Blow = { windup: 15, active: 9, total: 42, damage: 16, arc: 0.9, range: 1.3, rush: 13, shove: 7, height: 1.6 };
export const SWIPE: Blow = { windup: 15, active: 4, total: 38, damage: 22, arc: 1.4, range: 2.5, shove: 7 };
export const SLAM: Blow = { windup: 24, active: 3, total: 60, damage: 32, arc: Math.PI, range: 4.4, shove: 11, heavy: true, height: 0.9 };
export const CHARGE: Blow = { windup: 26, active: 30, total: 80, damage: 28, arc: 0.9, range: 1.5, rush: 15, shove: 13, heavy: true };
// What only the great ones do.
/** A beak, straight down the middle: quick, narrow, and a long way. */
export const STAB: Blow = { windup: 13, active: 3, total: 46, damage: 19, arc: 0.3, range: 3.6, shove: 6 };
/** Wings. No great harm in it, but you won't be standing where you were. */
export const GUST: Blow = { windup: 20, active: 4, total: 48, damage: 9, arc: 1.15, range: 6, shove: 16, heavy: true };
/** Up in the air, and down where you were standing. It's the landing that hurts, wherever that turns out to be. */
export const DIVE: Blow = { windup: 16, active: 0, total: 74, damage: 26, arc: Math.PI, range: 2.7, heavy: true };
export const REAP: Blow = { windup: 21, active: 5, total: 58, damage: 26, arc: 1.5, range: 3.9, shove: 10 };
/** A blow to the ground that goes on through it, in a ring. Jump the ring. */
export const QUAKE: Blow = { windup: 27, active: 3, total: 82, damage: 30, arc: Math.PI, range: 2.8, shove: 11, heavy: true, height: 0.9 };
/** Brings burning iron down out of the sky. */
export const CALL: Blow = { windup: 26, active: 0, total: 70, damage: 22, arc: 0, range: 2.1, heavy: true };
/** How fast the ring goes, how high you have to be to miss it, and what's left of the blow in it. */
export const WAVE = { speed: 10.5, clear: 0.5, share: 0.65 };
/** What counts as in front of something with an armoured face. */
export const FRONT_ARC = 1.15;
/** How long something big is helpless once you've worn its footing down. */
export const STAGGER = 42;
/** And once it has run into a wall. */
export const CRASH = 96;
/** How much of that footing a push takes away. */
export const PUSH_POISE = 45;

export const GUARD_ARC = 1.3;
export const PARRY_TICKS = 6;
export const PARRY_COOLDOWN = 16;
export const PARRY_FOCUS = 20;
export const PARRY_STUN = 24;
export const GUARD_BREAK_STUN = 28;
export const HIT_STUN = 8;

/** Push grows from `speed` to `speed + hurtBonus` as the target loses health: wear them down, then send them flying. */
export const PUSH = { fire: 4, total: 14, range: 8, arc: 0.7, speed: 9.5, hurtBonus: 11, lift: 5, stun: 10 };
export const PULL = { fire: 4, total: 14, range: 15, arc: 0.35, speed: 18, lift: 3.5, stun: 12 };
export const THROW = { fire: 5, total: 12, range: 14, speed: 24, damage: 26, radius: 1.1 };

/** How far back (in ticks) the room will rewind targets to match what the attacker saw. */
export const MAX_REWIND = 10;
/** Remote fighters are drawn this many ticks in the past, to smooth over network jitter. */
export const INTERP_TICKS = 4;

export const BLADE_COLORS = ['sapphire', 'ruby', 'emerald', 'amber', 'amethyst', 'pearl'] as const;
/** What the Quenched carry. It comes after the colours that players can choose from. */
export const CINDER = BLADE_COLORS.length;
/** Their robes. */
export const SOOT = 0x26232c;
