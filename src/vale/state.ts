import { CHESTS, HEARTHS, PLACES } from './places';

/** What can be bought from Edda and Maud, and what each step costs. */
export const GEAR = {
  edge: { name: 'A keener edge', does: 'You do 12% more damage for each.', price: [40, 80, 140] },
  robe: { name: 'A quilted robe', does: 'You take 10% less damage for each.', price: [40, 80, 140] },
  tack: { name: 'Better tack', does: 'The hart gallops farther before it tires.', price: [60] },
  flask: { name: 'Another flask', does: 'Carry one more draught.', price: [30, 60] },
} as const;
export type Gear = keyof typeof GEAR;
/** Things worth carrying, and what each does for you. Ids are what saves hold, so they outlive the names. */
export const KEEPSAKES = {
  'patience-feather': { name: "Patience's feather", does: 'You are a little quicker on your feet in a fight.' },
  'snuffer-tusk': { name: "The Snuffer's tusk", does: 'Your blade does 8% more damage.' },
  'tam-glass': { name: "Tam's ember", does: '20 more health.' },
  'saint-lead': { name: "Iron from Vorrel's hem", does: 'You take 8% less damage.' },
  'averil-breath': { name: "Averil's way of breathing", does: 'Your focus comes back faster in a fight.' },
  'sedge-set': { name: 'A blade set straight', does: 'Your blade does 8% more damage.' },
} as const;
export type Keepsake = keyof typeof KEEPSAKES;
export const DRAUGHT_HEAL = 55;
/** Sprigs of emberwort in one draught. */
export const DRAUGHT_HERBS = 2;

/** Everything about the vale that's kept between visits. Experience is kept with the rest of the journey. */
export interface ValeSave {
  hour: number;
  day: number;
  coin: number;
  herbs: number;
  draughts: number;
  gear: Record<Gear, number>;
  /** How far along each quest is. */
  quests: Record<string, string>;
  /** Things that were said, seen or done, for people to remember. */
  flags: string[];
  /** Hearths you can come back to, and the last one. */
  hearths: string[];
  at: string;
  /** Patches of the map that have been cleared by going there. */
  seen: number[];
  /** The quest the compass follows. */
  tracked: string;
}

export const freshVale = (): ValeSave => ({
  hour: 16.4, day: 1, coin: 12, herbs: 0, draughts: 2, gear: { edge: 0, robe: 0, tack: 0, flask: 0 },
  quests: {}, flags: [], hearths: [], at: '', seen: [], tracked: '',
});
export const maxDraughts = (s: ValeSave) => 2 + s.gear.flask + (s.flags.includes('maud-thanks') ? 1 : 0);

/** What the vale adds to a monk's experience, by id. */
export const VALE_WORTH: Array<readonly [string, number]> = [
  ...PLACES.map((p) => [`vale:${p.id}`, p.xp] as const),
  ['quest:miller', 120], ['quest:teeth', 45], ['quest:toll', 45], ['quest:reeds', 60], ['quest:monk', 150],
  ['fight:olddens', 30], ['fight:wreck', 40], ['fight:glassfall', 45], ['fight:listeners', 35],
  ['fight:patience', 35], ['fight:snuffer', 45], ['fight:saint', 60],
];

const HEARTH_IDS = new Set(HEARTHS.map((h) => h.id));
const whole = (v: unknown, most: number, otherwise: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(most, Math.round(v))) : otherwise);
const words = (v: unknown, most: number) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length < 40))].slice(0, most) : []);

/** Reads a save, keeping only what makes sense. */
export function parseVale(text: string | null, stages: Record<string, readonly string[]>): ValeSave {
  const s = freshVale();
  try {
    const saved = JSON.parse(text ?? '') as Partial<ValeSave> | null;
    if (!saved || typeof saved !== 'object') return s;
    if (typeof saved.hour === 'number' && saved.hour >= 0 && saved.hour < 24) s.hour = saved.hour;
    s.day = Math.max(1, whole(saved.day, 9999, 1));
    s.coin = whole(saved.coin, 9999, s.coin);
    s.herbs = whole(saved.herbs, 99, 0);
    for (const g of Object.keys(GEAR) as Gear[]) s.gear[g] = whole(saved.gear?.[g], GEAR[g].price.length, 0);
    for (const [id, known] of Object.entries(stages)) {
      const at = saved.quests?.[id];
      if (typeof at === 'string' && known.includes(at)) s.quests[id] = at;
    }
    s.flags = words(saved.flags, 200);
    s.draughts = whole(saved.draughts, maxDraughts(s), 2);
    s.hearths = words(saved.hearths, 20).filter((h) => HEARTH_IDS.has(h));
    if (typeof saved.at === 'string' && s.hearths.includes(saved.at)) s.at = saved.at;
    s.seen = Array.isArray(saved.seen) ? [...new Set(saved.seen.filter((n) => Number.isInteger(n) && n >= 0 && n < 400))] : [];
    if (typeof saved.tracked === 'string' && s.quests[saved.tracked]) s.tracked = saved.tracked;
  } catch { /* Nothing saved yet, or nothing we can read. */ }
  return s;
}

export const CHEST_FLAG = (id: string) => `chest:${id}`;
export const chestOf = (id: string) => CHESTS.find((c) => c.id === id)!;
