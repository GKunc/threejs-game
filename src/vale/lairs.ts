import { Bot, type Brain } from '../shared/bot';
import { distanceTo } from '../shared/land';
import { type Input, Key } from '../shared/player';
import type { World } from '../shared/world';
import type { Beast, BeastKind, DuelSort, Duellist } from './beasts';
import type { Strong } from './hunts';
import type { Vale } from './land';
import { KNEELER, SHALLOWS, SOUTH_GATE, type Spot, WAYSIDE } from './places';
import type { Saga } from './saga';
import type { Keepsake } from './state';
import type { Villager } from './tale';

/*
 * Who is out there, where, and what they do until you come along.
 */

export const isNight = (h: number) => h >= 21 || h < 5;
export const turnTo = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export type Sort = BeastKind | DuelSort | 'keeper' | 'robber' | 'quenched' | 'warden';
export interface LairSpec {
  id: string; x: number; z: number; r: number; who: Array<[Sort, number]>;
  /** How many go for you at once. */
  attackers: number;
  when?: (s: Saga) => boolean;
  /** Comes back every night. */
  nightly?: boolean;
  /** One of the story's great ones: it starts again from the beginning if you leave. */
  great?: boolean;
  /** Where it waits, when that isn't the middle. */
  home?: Spot;
  /** Only here for now: gone for good once it's over. */
  passing?: boolean;
  /** More of the same than usual. */
  strong?: Strong;
  names?: string[];
  /** It has moved in on somebody else, who won't be back. */
  instead?: string;
  /** What beating it means, when that's nobody's business but whoever put it there. */
  over?: () => void;
}
const hunting = (s: Saga) => s.at('list') === 'hunt';
export const LAIRS: LairSpec[] = [
  { id: 'eastden', x: 290, z: 86, r: 17, who: [['hound', 4], ['alpha', 1]], attackers: 2 },
  { id: 'olddens', x: -318, z: -268, r: 16, who: [['hound', 3], ['alpha', 1]], attackers: 2 },
  { id: 'glassfall', x: 318, z: 243, r: 24, who: [['cinderback', 1]], attackers: 1, when: (s) => !['trail', 'saint'].includes(s.at('monk')) },
  { id: 'reeds', x: -348, z: 112, r: 18, who: [['fenbull', 1]], attackers: 1 },
  { id: 'wreck', x: 250, z: -293, r: 19, who: [['quenched', 3], ['warden', 1]], attackers: 2 },
  { id: 'listeners', x: 300, z: -70, r: 18, who: [['quenched', 4]], attackers: 2, when: (s) => isNight(s.save.hour) && s.at('monk') !== 'night' && !s.quiet, nightly: true },
  { id: 'toll', x: 120, z: -199, r: 18, who: [['keeper', 4]], attackers: 2, when: (s) => s.has('toll-fight') },
  { id: 'patience', ...SHALLOWS, r: 16, who: [['heron', 1]], attackers: 1, great: true, when: (s) => ['trail', 'heron'].includes(s.at('miller')) },
  { id: 'snuffer', x: 60, z: 46, r: 26, who: [['boar', 1]], attackers: 1, great: true, home: SOUTH_GATE, when: (s) => s.at('miller') === 'snuffer' },
  { id: 'saint', ...KNEELER, r: 22, who: [['saint', 1]], attackers: 1, great: true, when: (s) => s.at('monk') === 'saint' },
  // The reeve's list.
  { id: 'hunt-twins', instead: 'eastden', x: 290, z: 86, r: 18, who: [['alpha', 2]], attackers: 1, great: true, when: hunting, names: ['Ash', 'Clinker'], strong: { hp: 1.9, might: 1.25, size: 1.08, name: 'Ash and Clinker', title: 'There are two of them. They take turns.' } },
  { id: 'hunt-slough', instead: 'reeds', x: -348, z: 112, r: 20, who: [['fenbull', 1]], attackers: 1, great: true, when: hunting, strong: { hp: 2.2, might: 1.35, size: 1.2, name: 'Old Slough', title: 'What the Reedwalker was hiding from.' } },
  { id: 'hunt-kindling', instead: 'glassfall', x: 318, z: 243, r: 24, who: [['cinderback', 1], ['hound', 3]], attackers: 2, great: true, when: hunting, strong: { hp: 1.9, might: 1.3, size: 1.14, name: 'Kindling', title: 'They follow it round for the warmth.' } },
  { id: 'hunt-captain', instead: 'wreck', x: 257, z: -269, r: 15, who: [['captain', 1], ['quenched', 2]], attackers: 1, great: true, when: hunting },
  { id: 'hunt-penance', x: SHALLOWS.x, z: SHALLOWS.z, r: 17, who: [['heron', 1]], attackers: 1, great: true, when: hunting, strong: { hp: 1.8, might: 1.25, phase: 1, name: 'Penance', title: 'Patience had a sister, and she got all of it.' } },
  // Whoever comes to put the lamps out.
  ...WAYSIDE.map((l, i): LairSpec => ({
    id: `lamp-${l.id}`, x: l.x, z: l.z, r: 15, who: i > 2 ? [['quenched', 2], ['warden', 1]] : [['quenched', 2 + (i % 2)]], attackers: 1,
    when: (s) => s.at('lamps') === 'light' && s.night && !s.has(`lit:${l.id}`),
  })),
];
/** What's left behind by each of them. */
export const LEFT: Partial<Record<string, Keepsake>> = { patience: 'patience-feather', snuffer: 'snuffer-tusk', saint: 'saint-lead' };
export interface Lair { spec: LairSpec; foes: Map<number, Beast | Guard | Duellist>; fallen: Map<number, number>; awake: boolean; done: boolean }
export const lairOf = (spec: LairSpec): Lair => ({ spec, foes: new Map(), fallen: new Map(), awake: false, done: false });

/** A person with a blade who stands about until you come near. */
/** How fast somebody goes who has all night, as a part of running. */
const STROLL = 0.3;
export class Guard extends Bot {
  awake = false;
  /** Where they walk while there's nobody about: along these and back again, each a step to one side of the next. */
  beat?: { way: Spot[]; at: number; step: number; off: Spot };
  constructor(id: number, skill: number, ring: { x: number; z: number; r: number }, private readonly prey: number, yaw: number) {
    super(id, skill, { push: false, pull: false, throw: false }, ring);
    this.yaw = yaw;
  }
  think(world: World, crowd: Map<number, number>): Input {
    const b = this.beat;
    const me = world.players.get(this.id)!;
    if (b) me.pace = this.awake ? 1 : STROLL;
    if (this.awake) return super.think(world, crowd);
    if (!b) return { keys: 0, yaw: this.yaw, pitch: 0 };
    const [dx, dz] = [b.way[b.at][0] + b.off[0] - me.x, b.way[b.at][1] + b.off[1] - me.z];
    if (Math.hypot(dx, dz) < 1.4) {
      if (!b.way[b.at + b.step]) b.step *= -1;
      b.at += b.way[b.at + b.step] ? b.step : 0;
    }
    this.yaw += Math.max(-0.09, Math.min(0.09, turnTo(Math.atan2(-dx, -dz), this.yaw)));
    return { keys: Key.Forward, yaw: this.yaw, pitch: 0 };
  }
  protected pickTarget() { return this.prey; }
}

/** Somebody going about their day. */
export class Folk implements Brain {
  targetId = 0;
  yaw: number;
  post: readonly [number, number, number];
  /** Talking to you, so they look at you. */
  busy = false;
  private via?: Spot;

  constructor(readonly id: number, readonly who: Villager, private readonly me: number, private readonly land: Vale, post: Folk['post']) {
    this.post = post;
    this.yaw = post[2] + Math.PI;
  }

  think(world: World): Input {
    const p = world.players.get(this.id)!;
    const you = world.players.get(this.me)!;
    const dx = you.x - p.x;
    const dz = you.z - p.z;
    const gap = Math.hypot(dx, dz);
    const [x, z, turn] = this.post;
    const goal = this.via ?? [x, z];
    const [gx, gz] = [goal[0] - p.x, goal[1] - p.z];
    const left = Math.hypot(gx, gz);
    const walking = left > (this.via ? 2 : 0.5) && !this.busy;
    if (!walking && this.via && left <= 2) this.via = undefined;
    if (walking && !this.via && world.tick % 30 === 0 && !this.clear(p.x, p.z, x, z)) this.via = [60.5, 41.5];
    const want = walking ? Math.atan2(-gx, -gz) : this.busy || gap < 4.2 ? Math.atan2(-dx, -dz) : turn + Math.PI;
    this.yaw += Math.max(-0.14, Math.min(0.14, turnTo(want, this.yaw)));
    // One step in two makes a walk of a run.
    return { keys: walking && Math.abs(turnTo(want, this.yaw)) < 0.6 && world.tick % 2 === 0 ? Key.Forward : 0, yaw: this.yaw, pitch: 0 };
  }

  private clear(ax: number, az: number, bx: number, bz: number) {
    for (let t = 0.1; t < 1; t += 0.1) {
      const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
      if (this.land.near(x, z).some((s) => !s.gone && s.top - s.bottom > 2 && !s.slim && distanceTo(s, x, z) < s.r + 0.6)) return false;
    }
    return true;
  }
}
