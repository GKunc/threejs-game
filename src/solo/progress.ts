import { Special, Trait } from '../shared/player';
import type { Build } from '../shared/world';

/** One pane of a school's window: something a point can buy. */
export interface Pane {
  id: string;
  name: string;
  text: string;
  /** Panes of this school that must be lit first. */
  after: number;
  trait?: number;
  special?: number;
}

export const BLADE: Pane[] = [
  { id: 'reach', name: 'Long Reach', text: 'Your cuts land from half a metre farther away.', after: 0, trait: Trait.LongReach },
  { id: 'wind', name: 'Second Wind', text: 'Beating someone gives back almost twice as much health, and some focus too.', after: 0, trait: Trait.SecondWind },
  { id: 'opening', name: 'Opening', text: 'You do half as much damage again to anyone you have parried, pushed, pulled or whose guard you broke.', after: 1, trait: Trait.Opening },
  { id: 'quick', name: 'Quick Hands', text: 'Every cut is faster, so a full combo leaves less time to answer.', after: 1, trait: Trait.QuickHands },
  { id: 'fourth', name: 'Fourth Cut', text: 'Your combo gains a fourth cut: a wide, heavy sweep that throws people back.', after: 2, trait: Trait.FourthCut },
  { id: 'flash', name: 'Flash', text: 'A special ability. Dash forward and cut everyone you pass through. Nothing can touch you on the way.', after: 3, special: Special.Flash },
];
const PANES = new Map(BLADE.map((p) => [p.id, p]));

/** Experience needed for each level after the first. Every level is worth one point. */
export const LEVELS = [100, 220, 350, 490, 640, 800, 970, 1150, 1340, 1540, 1750, 1970];

/**
 * All that's stored: the most experience earned in each trial, and the panes lit. Level and points
 * follow from those, so going over old ground can improve a result but never pile up points.
 */
export interface Progress { best: Record<string, number>; panes: string[] }
export const fresh = (): Progress => ({ best: {}, panes: [] });

export const xpOf = (p: Progress) => Object.values(p.best).reduce((a, b) => a + b, 0);
export const levelOf = (p: Progress) => 1 + LEVELS.filter((x) => x <= xpOf(p)).length;
export const pointsOf = (p: Progress) => levelOf(p) - 1 - p.panes.length;
export const hasDone = (p: Progress, trial: string) => p.best[trial] !== undefined;

export function canLight(p: Progress, pane: Pane) {
  return !p.panes.includes(pane.id) && pointsOf(p) > 0 && p.panes.length >= pane.after;
}

/** Keeps the better of the old and new results. Returns the experience gained. */
export function record(p: Progress, trial: string, xp: number) {
  const gained = Math.max(0, xp - (p.best[trial] ?? 0));
  p.best[trial] = (p.best[trial] ?? 0) + gained;
  return gained;
}

/** The trial that teaches the Whirl. */
export const WHIRL_FROM = 'corvin';

/** Special abilities in the order they go into the two slots. */
export function specialsOf(p: Progress): number[] {
  const known = hasDone(p, WHIRL_FROM) ? [Special.Whirl as number] : [];
  for (const id of p.panes) {
    const { special } = PANES.get(id)!;
    if (special) known.push(special);
  }
  return known.slice(0, 2);
}

/** What the player takes into a single-player fight. */
export function buildOf(p: Progress): Partial<Build> {
  const [slotA = Special.None, slotB = Special.None] = specialsOf(p);
  return {
    traits: p.panes.reduce((bits, id) => bits | (PANES.get(id)!.trait ?? 0), 0),
    slotA, slotB, side: 1, fallCost: 35,
  };
}

/** Reads a save, dropping anything that doesn't add up: it may be old, damaged or edited by hand. */
export function parse(text: string | null, trials: Map<string, number>): Progress {
  const p = fresh();
  try {
    const saved = JSON.parse(text ?? '') as Partial<Progress> | null;
    for (const [id, most] of trials) {
      const xp = saved?.best?.[id];
      if (typeof xp === 'number' && xp > 0) p.best[id] = Math.min(Math.round(xp), most);
    }
    for (const id of Array.isArray(saved?.panes) ? saved.panes : []) {
      const pane = PANES.get(id);
      if (pane && canLight(p, pane)) p.panes.push(id);
    }
  } catch { /* No save yet, or not one we can read. */ }
  return p;
}
