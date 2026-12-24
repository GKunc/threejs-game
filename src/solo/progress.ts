import { MAX_HP } from '../shared/config';
import { Key, LEAP_LOCK, Special, Trait } from '../shared/player';
import type { Build } from '../shared/world';
import { VALE_WORTH } from '../vale/state';
import { BELLS, CAMPS, HOURS, ISLES } from './isles';

/** Something a point can buy. */
export interface Skill {
  id: string;
  name: string;
  text: string;
  /** How many others you must know first. */
  after: number;
  trait?: number;
  special?: number;
}

export const BLADE: Skill[] = [
  { id: 'reach', name: 'Long Reach', text: 'Your cuts land from half a metre farther away.', after: 0, trait: Trait.LongReach },
  { id: 'wind', name: 'Second Wind', text: 'Beating someone gives back almost twice as much health, and some focus too.', after: 0, trait: Trait.SecondWind },
  { id: 'opening', name: 'Opening', text: 'You do half as much damage again to anyone you have parried, pushed, pulled or whose guard you broke.', after: 1, trait: Trait.Opening },
  { id: 'quick', name: 'Quick Hands', text: 'Every cut is faster, so a full combo leaves less time to answer.', after: 1, trait: Trait.QuickHands },
  { id: 'fourth', name: 'Fourth Cut', text: 'Your combo gains a fourth cut: a wide, heavy sweep that throws people back.', after: 2, trait: Trait.FourthCut },
  { id: 'flash', name: 'Flash', text: 'A special ability. Dash forward and cut everyone you pass through. Nothing can touch you on the way.', after: 3, special: Special.Flash },
];
const SKILLS = new Map(BLADE.map((p) => [p.id, p]));

/** What the teachers out on the isles know. Until you've found them, the keys do nothing. */
export const MOVES = {
  leap: { name: 'Leap', lock: LEAP_LOCK },
  dash: { name: 'Dash', lock: Key.Dash },
  push: { name: 'Push', lock: Key.Push },
  pull: { name: 'Pull', lock: Key.Pull },
  throw: { name: 'Throw', lock: Key.Throw },
  glide: { name: 'Glide', lock: 0 },
} as const;
export type Move = keyof typeof MOVES;
export const isMove = (id: string): id is Move => id in MOVES;

/** Experience needed for each level after the first. Every level is worth one point, and there's a point for each skill. */
export const LEVELS = [100, 220, 350, 490, 640, 900];

export const LESSONS_ID = 'lessons';
export const WHIRL_FROM = 'corvin';
/** The most experience style can add to a trial. */
export const STYLE_XP = 50;
/** Everything that earns experience, and the most it can earn. */
export const WORTH = new Map<string, number>([
  [LESSONS_ID, 100],
  ...ISLES.filter((i) => i.id !== 'abbey').map((i) => [`isle:${i.id}`, i.secret ? 30 : 20] as const),
  ...Object.keys(MOVES).map((m) => [`move:${m}`, 30] as const),
  ...CAMPS.map((c) => [`camp:${c.id}`, c.xp] as const),
  ...HOURS.map((h) => [`hour:${h.id}`, 15] as const),
  ['courtyard', 100 + STYLE_XP], ['crowd', 100 + STYLE_XP], ['hourglass', 100 + STYLE_XP], [WHIRL_FROM, 150 + STYLE_XP],
  ...VALE_WORTH,
]);

/** Embers of the Beacon, each good for a little more health. */
export const EMBERS = ['abbey', 'orchard', 'windmoor', 'cloister', 'choir', 'belfry', 'keep', 'garden', 'hermit', 'perch', 'shrine', 'lastlight'];
export const EMBER_HP = 10;
/** Things found that aren't worth experience. */
const FACTS = new Set([
  ...BELLS.map((b) => `bell:${b.id}`), ...EMBERS.map((g) => `glass:${g}`), 'wall:cloister', 'bridge:ember',
]);

/**
 * All that's stored: the most experience earned from each thing, the skills learned (`panes`, since the first saves), what's been found, and
 * the last bell. Level and points follow from those, so old ground can improve a result but never pile up points.
 */
export interface Progress { best: Record<string, number>; panes: string[]; found: string[]; at: string }
export const fresh = (): Progress => ({ best: {}, panes: [], found: [], at: 'abbey' });

export const xpOf = (p: Progress) => Object.values(p.best).reduce((a, b) => a + b, 0);
export const levelOf = (p: Progress) => 1 + LEVELS.filter((x) => x <= xpOf(p)).length;
export const pointsOf = (p: Progress) => levelOf(p) - 1 - p.panes.length;
export const hasDone = (p: Progress, id: string) => p.best[id] !== undefined;
export const hasFound = (p: Progress, fact: string) => p.found.includes(fact);
export const knowsMove = (p: Progress, move: Move) => hasDone(p, `move:${move}`);
export const embersOf = (p: Progress) => p.found.filter((f) => f.startsWith('glass:')).length;

export function canLearn(p: Progress, skill: Skill) {
  return !p.panes.includes(skill.id) && pointsOf(p) > 0 && p.panes.length >= skill.after;
}

/** Keeps the better of the old and new results. Returns the experience gained. */
export function record(p: Progress, id: string, xp: number) {
  const gained = Math.max(0, xp - (p.best[id] ?? 0));
  p.best[id] = (p.best[id] ?? 0) + gained;
  return gained;
}

/** Special abilities in the order they go into the two slots. */
export function specialsOf(p: Progress): number[] {
  const known = hasDone(p, WHIRL_FROM) ? [Special.Whirl as number] : [];
  for (const id of p.panes) {
    const { special } = SKILLS.get(id)!;
    if (special) known.push(special);
  }
  return known.slice(0, 2);
}

/** What the player is made of. `trying` is a move being taught right now, lent until it's learned. */
export function buildOf(p: Progress, trying?: Move): Partial<Build> {
  const [slotA = Special.None, slotB = Special.None] = specialsOf(p);
  const knows = (m: Move) => m === trying || knowsMove(p, m);
  return {
    traits: p.panes.reduce((bits, id) => bits | (SKILLS.get(id)!.trait ?? 0), knows('glide') ? Trait.Glide : 0),
    locked: (Object.keys(MOVES) as Move[]).reduce((bits, m) => bits | (knows(m) ? 0 : MOVES[m].lock), 0),
    maxHp: MAX_HP + embersOf(p) * EMBER_HP,
    slotA, slotB, side: 1, fallCost: 20,
  };
}

/** Reads a save, dropping anything that doesn't add up: it may be old, damaged or edited by hand. */
export function parse(text: string | null): Progress {
  const p = fresh();
  try {
    const saved = JSON.parse(text ?? '') as Partial<Progress> | null;
    for (const [id, most] of WORTH) {
      const xp = saved?.best?.[id];
      if (typeof xp === 'number' && xp > 0) p.best[id] = Math.min(Math.round(xp), most);
    }
    for (const id of Array.isArray(saved?.panes) ? saved.panes : []) {
      const skill = SKILLS.get(id);
      if (skill && canLearn(p, skill)) p.panes.push(id);
    }
    for (const fact of Array.isArray(saved?.found) ? saved.found : []) {
      if (FACTS.has(fact) && !p.found.includes(fact)) p.found.push(fact);
    }
    if (typeof saved?.at === 'string' && p.found.includes(`bell:${saved.at}`)) p.at = saved.at;
  } catch { /* No save yet, or not one we can read. */ }
  return p;
}
