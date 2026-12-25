import * as C from '../shared/config';
import { ARENA, type Circle, type Land, type Solid, distanceTo, inSolid, pillar } from '../shared/land';

// The open world: where every isle, bridge, teacher and secret is. Both the rules and the drawing read this,
// so what you see is what you can stand on. x grows to the east, z to the south, and y is up.

/** Colours, by their place in BLADE_COLORS. */
export const Hue = { sapphire: 0, ruby: 1, emerald: 2, amber: 3, amethyst: 4, pearl: 5 } as const;

export interface Isle extends Circle {
  id: string;
  name: string;
  /** Said when you first set foot on it. */
  about: string;
  y: number;
  hue: number;
  seed: number;
  hills: Array<Circle & { h: number }>;
  /** Small and out of the way: only on the map once found. */
  secret?: boolean;
  trees: number;
  tree: TreeShape;
}
/** What grows there, which is most of what tells one isle's weather from another's. */
export type TreeShape = 'blossom' | 'cypress' | 'pipes' | 'frost' | 'cap' | 'cinder';

const isle = (
  id: string, name: string, about: string, x: number, z: number, r: number, y: number, hue: number,
  more: Partial<Isle> = {},
): Isle => ({ id, name, about, x, z, r, y, hue, seed: x * 7 + z * 13, hills: [], trees: 0, tree: 'blossom', ...more });

const ABBEY = isle('abbey', 'The Abbey', 'Where the Beacon burned.', 0, 0, C.ARENA_RADIUS, 0, Hue.sapphire);
export const ISLES: Isle[] = [
  ABBEY,
  isle('orchard', 'Lantern Orchard', 'Somebody still lights the lanterns in the old tree.', 24, 84, 30, -1, Hue.amber,
    { trees: 26, hills: [{ x: 40, z: 66, r: 15, h: 3.4 }, { x: 14, z: 106, r: 13, h: 2.4 }] }),
  isle('windmoor', 'Windmoor Skyport', 'Ships still land here. Nobody asks where they have been.', 96, 4, 38, 4, Hue.emerald,
    { trees: 9, tree: 'cypress', hills: [{ x: 115, z: -12, r: 24, h: 4.4 }, { x: 80, z: 30, r: 14, h: 2.6 }] }),
  isle('cloister', 'The Broken Cloister', 'Something very large sleeps in the sand to the west.', -88, 2, 33, 3, Hue.sapphire,
    { trees: 13, tree: 'pipes', hills: [{ x: -110, z: -14, r: 14, h: 3.6 }] }),
  isle('choir', 'The Choir', 'It has snowed since the Beacon broke. Five arches still sing.', 30, -96, 28, 9, Hue.pearl,
    { trees: 13, tree: 'frost', hills: [{ x: 48, z: -106, r: 11, h: 2.2 }] }),
  isle('belfry', 'The Belfry', 'The highest place there is, still listening to the stars.', 118, -92, 22, 32, Hue.pearl,
    { trees: 3, tree: 'cypress' }),
  isle('keep', 'The Fallen Ship', 'She came to help. Her crew never left.', 118, 104, 36, 1, Hue.ruby,
    { trees: 10, tree: 'cinder', hills: [{ x: 98, z: 126, r: 13, h: 2.6 }] }),
  isle('garden', 'The Warm Garden', 'Embers fell in soft earth here, and everything grew.', -74, 100, 30, -4, Hue.amethyst,
    { trees: 20, tree: 'cap', hills: [{ x: -92, z: 86, r: 12, h: 2.6 }] }),
  isle('ember', 'The Ember Court', 'Master Corvin believes a fire can be lit twice.', -88, -100, 25, 16, Hue.ruby,
    { trees: 7, tree: 'cinder' }),
  isle('hermit', "Hermit's Stone", 'A kettle, a blanket, a small ship, and nobody home.', 70, 137, 8, 3, Hue.amber, { secret: true, trees: 1 }),
  isle('perch', 'The Perch', 'Just enough room for one tree and one thought.', 51, 44, 6.5, 12, Hue.emerald, { secret: true, trees: 1 }),
  isle('shrine', 'The Far Shrine', 'Someone walked a long way to be alone here.', -152, 34, 9, 3, Hue.amethyst, { secret: true, trees: 2, tree: 'cypress' }),
  isle('lastlight', 'Last Light', 'The sun sets here a little after everywhere else.', 22, -170, 9, 17, Hue.ruby, { secret: true, trees: 2 }),
];
const BY_ID = new Map(ISLES.map((i) => [i.id, i]));
export const isleOf = (id: string) => BY_ID.get(id)!;

/** How far the rim is from the middle in a given direction. Isles are lumpy; the abbey is a true circle. */
export function rim(i: Isle, a: number) {
  if (i === ABBEY) return i.r;
  return i.r * (1 + 0.075 * Math.sin(2 * a + i.seed) + 0.055 * Math.sin(3 * a + i.seed * 1.7) + 0.03 * Math.sin(5 * a + i.seed * 2.3));
}

const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

/** The lie of the land before any of it was levelled. */
function wild(i: Isle, x: number, z: number) {
  if (i === ABBEY) return 0;
  let h = i.y + 0.4 * Math.sin(x * 0.2 + i.seed) * Math.cos(z * 0.18 + i.seed * 1.3) + 0.2 * Math.sin((x - z) * 0.31 + i.seed);
  for (const m of i.hills) h += m.h * smooth(1 - Math.hypot(x - m.x, z - m.z) / m.r);
  return h;
}

// ---------- Places. Coordinates are in the world, so they can be checked against each other at a glance.

/** Bells wake you up again after a defeat, and carry you between isles. */
export interface Bell { id: string; isle: string; x: number; z: number; turn: number }
export const BELLS: Bell[] = [
  { id: 'abbey', isle: 'abbey', x: 0, z: -9.6, turn: 0 },
  { id: 'orchard', isle: 'orchard', x: 23, z: 66, turn: 0.3 },
  { id: 'windmoor', isle: 'windmoor', x: 70, z: 8, turn: -1.5 },
  { id: 'cloister', isle: 'cloister', x: -65, z: 8, turn: 1.6 },
  { id: 'choir', isle: 'choir', x: 20, z: -79, turn: 0.2 },
  { id: 'belfry', isle: 'belfry', x: 109, z: -82, turn: -0.8 },
  { id: 'keep', isle: 'keep', x: 104, z: 82, turn: 0.3 },
  { id: 'garden', isle: 'garden', x: -84, z: 82, turn: -0.2 },
  { id: 'ember', isle: 'ember', x: -78, z: -82, turn: 0.3 },
];

/** Where you stand after waking at a bell: in front and to one side, so it isn't between you and the view. */
export const besideBell = ({ x, z, turn }: Bell) => ({
  x: x + Math.sin(turn) * 2 + Math.cos(turn) * 3, z: z + Math.cos(turn) * 2 - Math.sin(turn) * 3,
});

/** Level circles of ground where fights and exercises happen. */
export const RINGS = {
  courtyard: { x: -88, z: 0, r: 11 },
  hourglass: { x: 88, z: -16, r: 11 },
  crowd: { x: 97, z: 113, r: 9 },
  corvin: { x: -88, z: -103, r: 12.5 },
} satisfies Record<string, Circle>;

/** Where ships come down at the skyport, and which way they're left facing. */
const LANDINGS = [
  { x: 102, z: 3, r: 5.4, turn: 2.3, hue: Hue.ruby },
  { x: 79.5, z: -2, r: 4.4, turn: -0.7, hue: Hue.amber },
];

/** Sand that has piled up against whatever stopped it. */
const DUNES = [{ x: -108, z: -14, r: 7.5, h: 2 }, { x: -109.5, z: -6.5, r: 6, h: 1.1 }];

export interface CampSpec extends Circle { id: string; isle: string; foes: number; skill: number; hp: number; might: number; attackers: number; warden?: boolean; xp: number }
export const CAMPS: CampSpec[] = [
  { id: 'orchard', isle: 'orchard', x: 39, z: 90, r: 10, foes: 2, skill: 0.05, hp: 45, might: 0.3, attackers: 1, xp: 40 },
  { id: 'windmoor', isle: 'windmoor', x: 112, z: 20, r: 11, foes: 3, skill: 0.15, hp: 50, might: 0.32, attackers: 1, xp: 40 },
  { id: 'cloister', isle: 'cloister', x: -100, z: 20, r: 8, foes: 2, skill: 0.2, hp: 60, might: 0.35, attackers: 1, xp: 40 },
  { id: 'choir', isle: 'choir', x: 45, z: -86, r: 9, foes: 2, skill: 0.35, hp: 70, might: 0.4, attackers: 1, xp: 50 },
  { id: 'garden', isle: 'garden', x: -62, z: 111, r: 10, foes: 3, skill: 0.25, hp: 60, might: 0.35, attackers: 1, xp: 50 },
  { id: 'keep', isle: 'keep', x: 123, z: 107, r: 12, foes: 3, skill: 0.2, hp: 52, might: 0.3, attackers: 2, warden: true, xp: 80 },
];

/** The people who stayed. `faces` is where they look until you come near. */
export interface Person extends Circle { id: string; name: string; look: number; color: number; robe?: number; faces: number }
const person = (id: string, name: string, look: number, color: number, x: number, z: number, faces = 0, robe?: number): Person =>
  ({ id, name, look, color, x, z, r: 7, faces, robe });
export const TEACHERS: Person[] = [
  person('wren', 'Sister Wren', 7, Hue.amber, 0, 2, Math.PI),
  person('leap', 'Sister Tansy', 1, Hue.emerald, 11, 90, 0.4),
  person('dash', 'Brother Fenn', 4, Hue.amethyst, 88, 14, 0.8),
  person('push', 'Brother Hobb', 2, Hue.amber, -80, 21, 2.4),
  person('pull', 'Sister Isolde', 3, Hue.emerald, 26, -98, Math.PI),
  person('throw', 'Sister Maud', 5, Hue.amethyst, -74, 92, 0),
  person('glide', 'Brother Alder', 6, Hue.pearl, 106, -76, 0.8),
];
/** People who stand by a trial and tell you what it is. */
export const HOSTS: Person[] = [
  person('courtyard', 'Brother Tam', 0, Hue.emerald, -77.5, 3.5, -1.6),
  person('hourglass', 'Sister Ilse', 5, Hue.amber, 77.5, -14, -1.6),
  person('crowd', 'Brother Rook', 4, Hue.amethyst, 97, 100, 0),
  person('corvin', 'Master Corvin', 6, Hue.ruby, -88, -108, Math.PI, 0x6b2230),
];
/** What you strike to begin a trial. */
export const GONGS = [
  { id: 'courtyard', x: -76, z: -2.5, turn: -1.5 },
  { id: 'hourglass', x: 76.2, z: -19, turn: -1.5 },
  { id: 'crowd', x: 92, z: 99.5, turn: 0.2 },
  { id: 'corvin', x: -82, z: -91, turn: 0.4 },
];

/**
 * The Hours: eight old machines that once rang the time, one to an isle. Each remembers a piece of what happened,
 * and says it a line at a time for as long as you stay.
 */
export interface Hour { id: string; name: string; isle: string; x: number; z: number; hue: number; lines: string[] }
export const HOURS: Hour[] = [
  { id: 'matins', name: 'Matins', isle: 'orchard', x: 30, z: 72.5, hue: Hue.amber, lines: [
    'You are awake early. I am Matins. There are eight of us, and we used to ring the hours.',
    'All of this was one ship once. She was called the Long Vigil, and she was so large that she had weather.',
    'She carried this orchard so that nobody born on the way would have to ask what autumn was.'] },
  { id: 'nones', name: 'Nones', isle: 'windmoor', x: 148.6, z: 1.2, hue: Hue.emerald, lines: [
    'Mind the step. This is the Patient, and I am Nones, who keeps her polished.',
    'She carried letters between the isles. There is nobody left who writes, but she likes to be ready.',
    'The small ones overhead fly themselves. They were told to go round, so they go round.'] },
  { id: 'terce', name: 'Terce', isle: 'cloister', x: -103.5, z: -20.8, hue: Hue.sapphire, lines: [
    'Quietly, please. I am Terce, and that is my brother under the sand.',
    'He carried every stone of the abbey up here. Then he sat down to rest, and the sand came.',
    'He is not broken. He was told to wait, and nobody remembered to tell him he could stop.'] },
  { id: 'prime', name: 'Prime', isle: 'choir', x: 14, z: -86, hue: Hue.pearl, lines: [
    'Do not mind the snow. I am Prime. I have swept this floor every morning for four hundred years.',
    'It never snowed in here before. The Beacon kept the dark out, and the cold is only the dark getting in.',
    'Five arches are still up. At night the wind hums the old songs in them. I hold the low note for them.'] },
  { id: 'lauds', name: 'Lauds', isle: 'belfry', x: 125, z: -82.5, hue: Hue.sapphire, lines: [
    'Hush a moment. I am Lauds, and I listen. That dish can hear a match being struck on another world.',
    'There were other ships like ours. I call them every evening, and I leave a gap for the answer.',
    'Since the Beacon broke, something has been answering. It is counting. Last night it had got to nine.'] },
  { id: 'compline', name: 'Compline', isle: 'keep', x: 129, z: 83, hue: Hue.ruby, lines: [
    'Stop there. I am Compline, and I say goodnight to the people in that wreck. It does not help.',
    'She saw the Beacon break and came to see who was hurt. She flew straight through the falling iron.',
    'The Quenched reached them first. They do not hate anybody. They put your light out, and they call it rest.'] },
  { id: 'vespers', name: 'Vespers', isle: 'garden', x: -88, z: 92, hue: Hue.amethyst, lines: [
    'Careful where you tread, that one is shy. I am Vespers. I do the watering.',
    'Everything here has come up in three nights. Embers remember the fire, and they are giving it all back.',
    'Hold one near your ear some time. You can hear everybody who ever warmed their hands at it.'] },
  { id: 'noon', name: 'Noon', isle: 'ember', x: -98, z: -87, hue: Hue.ruby, lines: [
    'Stand on this side of me. I am Noon, and I count the heat for Master Corvin.',
    'He is feeding it embers to light the Beacon again. He has lit it eleven times. It will not stay lit.',
    'It was never only a fire. It was how the ship saw where she was going. Without it we are drifting.'] },
];
/** How close you stand to be told something. */
export const HEARING = 4.6;

/** Rings of gold that a pull carries you to. `to` is where you come down. */
export interface Anchor { id: string; x: number; y: number; z: number; to: { x: number; y: number; z: number } }
/** Bronze that rings when a blade hits it, thrown or not. */
export interface Chime { id: string; set: 'garden' | 'ember'; x: number; y: number; z: number }
export interface Ember { id: string; isle: string; x: number; y: number; z: number }
export interface Lift extends Circle { bottom: number; top: number }
export interface Bridge { id: string; ax: number; az: number; ay: number; bx: number; bz: number; by: number; w: number; rise: number; light?: boolean; gone?: boolean }

export type Prop =
  | { kind: 'tree'; x: number; y: number; z: number; size: number; hue: number; shape: TreeShape; turn: number }
  | { kind: 'rock'; x: number; y: number; z: number; r: number; h: number; seed: number }
  | { kind: 'stone'; x: number; y: number; z: number; r: number; seed: number }
  | { kind: 'pillar'; x: number; y: number; z: number; h: number }
  | { kind: 'wall'; ax: number; az: number; bx: number; bz: number; y: number; h: number; seed: number }
  | { kind: 'archway'; x: number; y: number; z: number; w: number; h: number; turn: number; hue: number }
  | { kind: 'tower' | 'oldtree' | 'mill' | 'bellhouse' | 'cage'; x: number; y: number; z: number; r: number; h: number }
  | { kind: 'flower'; x: number; y: number; z: number; h: number; hue: number; turn: number }
  | { kind: 'brazier'; x: number; y: number; z: number }
  | { kind: 'landing'; x: number; y: number; z: number; r: number }
  | { kind: 'skiff' | 'barge'; x: number; y: number; z: number; turn: number; size: number; hue: number }
  | { kind: 'crate'; x: number; y: number; z: number; size: number; turn: number }
  | { kind: 'mast' | 'lamp'; x: number; y: number; z: number; h: number }
  | { kind: 'dish'; x: number; y: number; z: number }
  | { kind: 'sleeper'; x: number; y: number; z: number; turn: number }
  | { kind: 'crucible'; x: number; y: number; z: number; toX: number; toZ: number }
  | { kind: 'ribs'; x: number; y: number; z: number; w: number; long: number; h: number };

/** Ships are drawn from the stern forwards. This is how long and how high they are, so that you can stand on them. */
export const SKIFF = { long: 6, deck: 1.35 };
export const BARGE = { long: 20, beam: 2.9, deck: 3.4 };

const CELL = 8;
const cellOf = (x: number, z: number) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);

/** The isles as ground to walk on, with everything standing on them. Doors open and bridges appear by changing it. */
export class Isles implements Land {
  readonly step = 1.2;
  readonly snap = 0.55;
  readonly props: Prop[] = [];
  readonly bridges: Bridge[] = [];
  readonly anchors: Anchor[] = [];
  readonly chimes: Chime[] = [];
  readonly embers: Ember[] = [];
  readonly lifts: Lift[] = [];
  /** Walls a push brings down, and veils only a dash gets through. */
  readonly loose: Array<{ id: string; solid: Solid; y: number; h: number }> = [];
  readonly veils: Array<{ solid: Solid; y: number; h: number }> = [];
  /** Worn tracks, for the colour of the ground. */
  readonly paths: Array<[ax: number, az: number, bx: number, bz: number]> = [];
  /** Where a light waits during an exercise. */
  readonly marks = { leap: { x: 0, y: 0, z: 0 }, pull: { x: 0, y: 0, z: 0 }, glide: { x: 0, y: 0, z: 0 } };
  private readonly pads: Array<Circle & { y: number }> = [];
  private readonly hourY = new Map<string, number>();
  private readonly grid = new Map<number, Solid[]>();
  private readonly solids: Solid[] = [];

  constructor() {
    this.level();
    this.abbey();
    this.orchard();
    this.windmoor();
    this.cloister();
    this.choir();
    this.belfry();
    this.keep();
    this.garden();
    this.ember();
    this.outliers();
    this.scatter();
  }

  // ---------- Ground

  heightOf(i: Isle, x: number, z: number) {
    let h = wild(i, x, z);
    for (const p of this.pads) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < p.r + 6) h += (p.y - h) * smooth(1 - (d - p.r) / 6);
    }
    if (i.id === 'cloister') for (const d of DUNES) h += d.h * smooth(1 - Math.hypot(x - d.x, z - d.z) / d.r);
    return h;
  }

  /** The isle under or over a point, if any. */
  isleAt(x: number, z: number, margin = 0): Isle | undefined {
    for (const i of ISLES) {
      const dx = x - i.x;
      const dz = z - i.z;
      const d = Math.hypot(dx, dz);
      if (d < i.r * 1.17 + margin && d <= rim(i, Math.atan2(dz, dx)) + margin) return i;
    }
    return undefined;
  }

  groundAt(x: number, z: number, fromY: number) {
    let h = -Infinity;
    const i = this.isleAt(x, z);
    if (i) {
      const top = this.heightOf(i, x, z);
      if (fromY >= top - this.step) h = top;
    }
    for (const b of this.bridges) {
      if (b.gone) continue;
      const top = deckAt(b, x, z);
      if (top > h && fromY >= top - this.step) h = top;
    }
    for (const s of this.near(x, z)) {
      if (s.gone || s.veil || s.top <= h || fromY < s.top - 0.35) continue;
      if (distanceTo(s, x, z) <= s.r) h = s.top;
    }
    return h;
  }

  near(x: number, z: number): readonly Solid[] {
    return this.grid.get(cellOf(x, z)) ?? NONE;
  }

  rockAt(x: number, z: number, y: number) {
    for (const i of ISLES) {
      const dx = x - i.x;
      const dz = z - i.z;
      const d = Math.hypot(dx, dz);
      if (d > i.r * 1.17) continue;
      const edge = rim(i, Math.atan2(dz, dx));
      if (d > edge || y >= this.heightOf(i, x, z) - this.step) continue;
      // Rock narrows on the way down, much as it's drawn.
      const deep = (i.y - y) / (i.r * 0.75 + 4);
      const r = edge * Math.max(0, 1 - deep);
      if (d < r) return { x: i.x, z: i.z, r };
    }
    return undefined;
  }

  liftAt(x: number, z: number, y: number) {
    return this.lifts.some((l) => y > l.bottom && y < l.top && Math.hypot(x - l.x, z - l.z) < l.r);
  }

  blocked(x: number, y: number, z: number, margin: number) {
    for (const s of this.near(x, z)) if (inSolid(s, x, y, z, margin)) return true;
    const i = this.isleAt(x, z);
    if (i) {
      const top = this.heightOf(i, x, z);
      if (y < top + margin && y > top - 9) return true;
    }
    return this.bridges.some((b) => {
      if (b.gone) return false;
      const top = deckAt(b, x, z);
      return y < top + margin && y > top - 0.5;
    });
  }

  /** How high up one of the Hours is standing. Nones is on a ship. */
  hourAt(h: Hour) { return this.hourY.get(h.id) ?? this.groundAt(h.x, h.z, 999); }

  /** The floor at a point of an isle, whatever height you ask from. */
  floor(x: number, z: number) {
    const i = this.isleAt(x, z, 3);
    return i ? this.heightOf(i, x, z) : 0;
  }

  // ---------- Building

  private solid(s: Solid) {
    this.solids.push(s);
    const m = s.r + 1;
    const seen = new Set<number>();
    for (let x = Math.min(s.ax, s.bx) - m; ; x += CELL / 2) {
      const cx = Math.min(x, Math.max(s.ax, s.bx) + m);
      for (let z = Math.min(s.az, s.bz) - m; ; z += CELL / 2) {
        const cz = Math.min(z, Math.max(s.az, s.bz) + m);
        const key = cellOf(cx, cz);
        if (!seen.has(key)) {
          seen.add(key);
          const cell = this.grid.get(key);
          if (cell) cell.push(s); else this.grid.set(key, [s]);
        }
        if (cz < z) break;
      }
      if (cx < x) break;
    }
    return s;
  }

  /** Levels the ground wherever something needs to stand flat. */
  private level() {
    const pad = (x: number, z: number, r: number) => {
      const i = this.isleAt(x, z, 4)!;
      this.pads.push({ x, z, r, y: wild(i, x, z) });
    };
    for (const r of Object.values(RINGS)) pad(r.x, r.z, r.r);
    for (const b of BELLS) if (b.id !== 'abbey') pad(b.x, b.z, 2.5);
    pad(115, -12, 5);
    pad(24, 86, 3);
    for (const d of LANDINGS) pad(d.x, d.z, d.r);
    pad(-103.5, -91, 2.4);
    for (const h of HOURS) if (h.isle !== 'windmoor') pad(h.x, h.z, 1.2);
  }

  private bridge(id: string, a: [number, number], b: [number, number], rise = 0.8, more: Partial<Bridge> = {}, ay?: number, by?: number) {
    const d: Bridge = { id, ax: a[0], az: a[1], ay: ay ?? this.floor(...a) + 0.05, bx: b[0], bz: b[1], by: by ?? this.floor(...b) + 0.05, w: 1.7, rise, ...more };
    this.bridges.push(d);
    return d;
  }

  private rock(x: number, z: number, r: number, h: number, y = this.floor(x, z)) {
    this.props.push({ kind: 'rock', x, y, z, r, h, seed: x * 3 + z });
    this.solid(pillar(x, z, r * 0.92, y - 2, y + h));
    return y + h;
  }

  private stone(x: number, y: number, z: number, r: number) {
    this.props.push({ kind: 'stone', x, y, z, r, seed: x + z * 3 });
    this.solid(pillar(x, z, r * 0.96, y - 1.4, y));
    return y;
  }

  private pillar(x: number, z: number, h: number) {
    const y = this.floor(x, z);
    this.props.push({ kind: 'pillar', x, y, z, h });
    this.solid(pillar(x, z, 0.62, y - 1, y + h));
  }

  private wall(ax: number, az: number, bx: number, bz: number, h: number) {
    const y = Math.min(this.floor(ax, az), this.floor(bx, bz));
    this.props.push({ kind: 'wall', ax, az, bx, bz, y, h, seed: ax * 5 + bz });
    this.solid({ ax, az, bx, bz, r: 0.42, bottom: y - 2, top: y + h });
  }

  private archway(x: number, z: number, w: number, h: number, turn: number, hue: number) {
    const y = this.floor(x, z);
    this.props.push({ kind: 'archway', x, y, z, w, h, turn, hue });
    const dx = Math.cos(turn) * w / 2;
    const dz = -Math.sin(turn) * w / 2;
    this.solid({ ax: x - dx, az: z - dz, bx: x + dx, bz: z + dz, r: 0.5, bottom: y - 1, top: y + h });
  }

  /** A small ship, parked. You can climb on it, but it isn't yours. */
  private skiff(x: number, z: number, turn: number, hue: number, y = this.floor(x, z), size = 1) {
    this.props.push({ kind: 'skiff', x, y, z, turn, size, hue });
    const [dx, dz] = [Math.sin(turn) * size, Math.cos(turn) * size];
    this.solid({ ax: x - dx * 1.6, az: z - dz * 1.6, bx: x + dx * 1.4, bz: z + dz * 1.4, r: 0.95 * size, bottom: y - 1, top: y + SKIFF.deck * size });
  }

  private crate(x: number, z: number, size: number, turn: number, y = this.floor(x, z)) {
    this.props.push({ kind: 'crate', x, y, z, size, turn });
    this.solid(pillar(x, z, size * 0.58, y - 1, y + size));
    return y + size;
  }

  private post(kind: 'mast' | 'lamp', x: number, z: number, h: number, r: number) {
    const y = this.floor(x, z);
    this.props.push({ kind, x, y, z, h });
    this.solid(pillar(x, z, r, y - 1, y + h));
  }

  /** A line of floating stones, evenly spaced between two rims. */
  private stones(from: [x: number, y: number, z: number], to: [x: number, y: number, z: number], count: number, r: number) {
    for (let n = 1; n <= count; n++) {
      const t = n / (count + 1);
      const wobble = Math.sin(n * 2.4) * 0.7;
      this.stone(from[0] + (to[0] - from[0]) * t + wobble, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t, r);
    }
  }

  private piece(id: string, isle: string, x: number, y: number, z: number) {
    this.embers.push({ id, isle, x, y, z });
  }

  private abbey() {
    for (const s of ARENA.near(0, 0)) this.solid(s);
    this.piece('abbey', 'abbey', C.PLINTHS[2].x, C.PLINTHS[2].top, C.PLINTHS[2].z);
    this.bridge('east', [13.9, 0], [63, 2], 1.4, {}, 0.02);
    this.bridge('west', [-13.9, 0], [-61, 1], 1.4, {}, 0.02);
    this.bridge('south', [4.3, 13.2], [19, 60], 1.2, {}, 0.02);
    // The way north has fallen: each stone is higher than anybody can jump.
    this.stones([4.6, 0, -14.2], [21, 9, -70.5], 4, 2.7);
    // Somebody has tied a skiff up behind the arches.
    this.skiff(-13.4, -12, 2.4, Hue.sapphire, -1.1);
  }

  private orchard() {
    this.props.push({ kind: 'oldtree', x: 24, y: this.floor(24, 86), z: 86, r: 1.3, h: 13 });
    this.solid(pillar(24, 86, 1.25, -4, 12));
    // Tansy's rock, and the taller one behind it.
    const top = this.rock(5.5, 93, 2.5, 2.75);
    this.marks.leap = { x: 5.5, y: top, z: 93 };
    const high = this.rock(2.6, 97.4, 2.3, 5.4);
    this.piece('orchard', 'orchard', 2.6, high, 97.4);
    this.rock(47, 80, 1.6, 1.2);
    this.rock(33, 101, 1.8, 1.4);
    this.pillar(17, 70, 3.4);
    this.pillar(29, 68, 2.2);
    this.paths.push([19, 60, 23, 66], [23, 66, 24, 82], [24, 82, 11, 90], [24, 82, 39, 90], [39, 90, 50, 92], [11, 90, -2, 90]);
    // East, towards the keep: a bridge with its middle gone.
    this.bridge('orchard-stub', [49, 91], [60.5, 94], 0, {}, undefined, 0.2);
    this.bridge('keep-stub-west', [70.5, 96.5], [94, 103], 0, {}, 0.4);
    // West, to the garden.
    this.stones([-4.5, -1, 90], [-45.5, -3.6, 97], 2, 3);
    // An old ring points at the perch.
    this.anchors.push({ id: 'perch', x: 48.5, y: 15.2, z: 46.5, to: { x: 50, y: this.floor(50, 45), z: 45 } });
  }

  private windmoor() {
    const y = this.floor(115, -12);
    this.props.push({ kind: 'mill', x: 115, y, z: -12, r: 3.4, h: 11 });
    this.solid(pillar(115, -12, 3.3, y - 2, y + 11));
    // A cell with a veil for a door.
    this.wall(98, 27.5, 98, 33.5, 3.6);
    this.wall(103.5, 27.5, 103.5, 33.5, 3.6);
    this.wall(98, 33.5, 103.5, 33.5, 3.6);
    this.wall(98, 27.5, 98.9, 27.5, 3.6);
    this.wall(102.6, 27.5, 103.5, 27.5, 3.6);
    this.veil(98.9, 27.5, 102.6, 27.5, 3.6);
    this.piece('windmoor', 'windmoor', 100.75, this.floor(100.75, 31.5), 31.5);
    this.rock(80, 24, 1.7, 1.3);
    this.rock(124, 6, 2, 1.7);
    this.rock(104, -28, 2.2, 1.5);
    this.pillar(68, -4, 4.2);
    this.pillar(68, 13, 2.6);
    this.paths.push([63, 2, 70, 6], [70, 6, 88, 12], [88, 12, 112, 20], [88, 12, 88, -10], [88, -10, 112, -8], [100, 14, 107, 33]);
    this.lifts.push({ x: 126, z: -14, r: 4.5, bottom: 0, top: 46 });
    // Two places to land, and what gets left lying about beside them.
    for (const d of LANDINGS) {
      const top = this.floor(d.x, d.z) + 0.3;
      this.props.push({ kind: 'landing', x: d.x, y: top, z: d.z, r: d.r });
      this.solid(pillar(d.x, d.z, d.r, top - 1.5, top));
      this.skiff(d.x, d.z, d.turn, d.hue, top, 1.15);
    }
    this.post('mast', 95.5, -1.5, 13, 0.5);
    for (const [x, z] of [[108.6, 7], [97, 8.4], [73.6, -4.6], [84.6, 3]]) this.post('lamp', x, z, 3.4, 0.2);
    this.crate(108.8, -1.6, 1.1, 0.3);
    this.crate(110.3, -0.6, 1.3, 1.1);
    this.crate(108.8, 0.1, 0.8, 0.7);
    this.crate(74.4, -8.2, 1.2, 0.5);
    this.crate(75.9, -8.9, 0.9, 1.4);
    // The Patient, moored across the end of the jetty. Her deck is level with it.
    this.bridge('jetty', [131.5, -2], [146.2, -2], 0, { w: 1.9 }, undefined, this.floor(131.5, -2) + 0.35);
    const deck = this.floor(131.5, -2) + 0.35;
    const berth = { x: 148.6, z: 8 };
    this.props.push({ kind: 'barge', x: berth.x, y: deck - BARGE.deck, z: berth.z, turn: Math.PI, size: 1, hue: Hue.emerald });
    this.solid({ ax: berth.x, az: berth.z - BARGE.beam, bx: berth.x, bz: berth.z - 14, r: BARGE.beam, bottom: deck - 3, top: deck });
    this.solid(pillar(berth.x, berth.z - 2.6, 1.7, deck - 1, deck + 3.4));
    this.crate(147.2, -4.6, 0.9, 0.4, deck);
    this.crate(150.2, -5.8, 0.75, 1.2, deck);
    this.paths.push([112, -8, 131.5, -2], [88, 2, 102, 3], [88, -1, 80, -2]);
    // South, to the keep.
    this.bridge('windmoor-stub', [108, 36], [110.5, 48], 0, {}, undefined, 3.2);
    this.bridge('keep-stub-north', [112.5, 58.5], [114, 73], 0, {}, 2.4);
  }

  private veil(ax: number, az: number, bx: number, bz: number, h: number, y = this.floor((ax + bx) / 2, (az + bz) / 2)) {
    this.veils.push({ solid: this.solid({ ax, az, bx, bz, r: 0.15, bottom: y - 1, top: y + h, veil: true }), y, h });
  }

  private cloister() {
    // Two sides of the old square still stand; the others are rows of pillars.
    this.wall(-101, -13, -91, -13, 5);
    this.wall(-86, -13, -76.5, -13, 5);
    this.wall(-101, -13, -101, -3.5, 5);
    this.archway(-101, 2, 6, 8.5, Math.PI / 2, Hue.sapphire);
    for (const x of [-97, -91, -85, -79]) this.pillar(x, 13, x === -85 ? 2.4 : 4.6);
    this.pillar(-75.5, -9, 4.6);
    this.pillar(-75.5, 9, 3);
    // Hobb's wall, and what it hides.
    this.wall(-79, 28, -72.5, 28, 3.2);
    this.wall(-79, 22.5, -79, 28, 3.2);
    this.wall(-72.5, 22.5, -72.5, 28, 3.2);
    const y = this.floor(-75.7, 22.5);
    this.loose.push({ id: 'cloister', solid: this.solid({ ax: -78.4, az: 22.5, bx: -73, bz: 22.5, r: 0.45, bottom: y - 1, top: y + 3.2 }), y, h: 3.2 });
    this.piece('cloister', 'cloister', -75.7, this.floor(-75.7, 26), 26);
    this.paths.push([-61, 1, -75, 1], [-65, 8, -76, 19], [-88, 10, -86, 28], [-88, -12, -89, -26], [-88, 14, -100, 20]);
    // Terce's brother, up to the chest in the dune, facing the abbey he carried here.
    const sleeper = { x: -108, z: -14 };
    const sand = this.floor(sleeper.x, sleeper.z);
    this.props.push({ kind: 'sleeper', ...sleeper, y: sand, turn: Math.PI / 2 - 0.15 });
    this.solid({ ax: sleeper.x, az: sleeper.z - 1.6, bx: sleeper.x, bz: sleeper.z + 1.6, r: 2.1, bottom: sand - 2, top: sand + 7.4 });
    // South, to the garden, behind a veil.
    this.bridge('garden', [-88, 29], [-79, 78], 1);
    this.pillar(-90.3, 29.6, 3.6);
    this.pillar(-85.7, 28.8, 3.6);
    this.veil(-90.3, 29.6, -85.7, 28.8, 3.2);
    // North, to Corvin: a bridge of light that three chimes call up.
    this.chimes.push(
      { id: 'ember-1', set: 'ember', x: -96, y: 6.4, z: -35 }, { id: 'ember-2', set: 'ember', x: -84, y: 8, z: -37 }, { id: 'ember-3', set: 'ember', x: -78, y: 6.4, z: -34 },
    );
    this.bridge('ember', [-88.5, -24.5], [-88, -77], 1.5, { light: true, gone: true, w: 1.9 });
  }

  private choir() {
    // Five arches in a half circle, the way they stood behind the singers.
    for (let n = 0; n < 5; n++) {
      const a = Math.PI + 0.42 + (n * (Math.PI - 0.84)) / 4;
      const tall = [9, 11.5, 13.5, 11.5, 9][n];
      this.archway(28 + Math.cos(a) * 14, -100 + Math.sin(a) * 14, 4.6, tall, -a - Math.PI / 2, [Hue.emerald, Hue.sapphire, Hue.pearl, Hue.sapphire, Hue.emerald][n]);
    }
    // Too tall to climb. The ring over it is the way up.
    const top = this.rock(11, -96, 2.7, 6.6);
    this.marks.pull = { x: 11, y: top, z: -96 };
    this.anchors.push({ id: 'choir-rock', x: 11, y: top + 3.4, z: -96, to: { x: 11, y: top, z: -96 } });
    this.piece('choir', 'choir', 11, top, -97.5);
    this.pillar(17, -73, 3.4);
    this.pillar(26, -72, 5);
    this.rock(50, -96, 1.7, 1.4);
    this.paths.push([21, -71, 21, -78], [21, -78, 27, -95], [27, -95, 45, -87], [45, -87, 54, -94]);
    this.lifts.push({ x: 25, z: -121, r: 4.5, bottom: 0, top: 48 });
    // East and up, ring by ring, to the belfry.
    const hop = (id: string, x: number, y: number, z: number, r: number) => {
      this.stone(x, y, z, r);
      this.anchors.push({ id, x, y: y + 3.4, z, to: { x, y, z } });
    };
    hop('hop-1', 71, 17, -99, 3.4);
    hop('hop-2', 87, 25, -89, 3.4);
    this.anchors.push({ id: 'belfry', x: 101, y: this.floor(102, -88) + 3.4, z: -88, to: { x: 102, y: this.floor(102, -88), z: -88 } });
    this.anchors.push({ id: 'choir-back', x: 53, y: this.floor(52, -92) + 3.4, z: -92, to: { x: 52, y: this.floor(52, -92), z: -92 } });
  }

  private belfry() {
    const y = this.floor(124, -98);
    this.props.push({ kind: 'bellhouse', x: 124, y, z: -98, r: 3.6, h: 14 });
    this.solid(pillar(124, -98, 3.6, y - 2, y + 14));
    // Ledges round the outside, each a leap above the last.
    for (let n = 0; n < 5; n++) {
      const a = 2.5 + n * 1.02;
      this.stone(124 + Math.cos(a) * 5.4, y + 2.7 + n * 2.7, -98 + Math.sin(a) * 5.4, 1.7);
    }
    this.piece('belfry', 'belfry', 124, y + 14, -98);
    this.pillar(112, -98, 3);
    this.props.push({ kind: 'dish', x: 131, y: this.floor(131, -84), z: -84 });
    this.solid(pillar(131, -84, 0.9, this.floor(131, -84) - 1, this.floor(131, -84) + 3.4));
    this.paths.push([102, -88, 109, -82], [109, -82, 118, -94], [109, -82, 106, -76]);
    // Where Alder sends people for their first flight.
    this.stone(84, 21, -44, 5.5);
    this.marks.glide = { x: 84, y: 21, z: -44 };
  }

  private keep() {
    // What's left of the hull, open to the north and west where she broke.
    const [x0, x1, z0, z1] = [107, 139, 91, 123];
    this.wall(x0, z0, 118.5, z0, 5.2);
    this.wall(127.5, z0, x1, z0, 5.2);
    this.wall(x1, z0, x1, z1, 5.2);
    this.wall(x0, z1, x1, z1, 5.2);
    this.wall(x0, 112, x0, z1, 5.2);
    this.wall(x0, z0, x0, 100, 5.2);
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
      const y = this.floor(x, z);
      this.props.push({ kind: 'tower', x, y, z, r: 2.5, h: 8 });
      this.solid(pillar(x, z, 2.5, y - 2, y + 8));
    }
    this.archway(123, 121.6, 6.5, 9.5, 0, Hue.ruby);
    this.props.push({ kind: 'ribs', x: (x0 + x1) / 2, y: this.floor(123, 107), z: z0, w: x1 - x0, long: z1 - z0, h: 19 });
    this.crate(101, 88.5, 1.1, 0.8);
    this.crate(136.5, 86.5, 1.2, 0.2);
    this.rock(134, 118.6, 1.8, 2.5);
    this.piece('keep', 'keep', x1, this.floor(x1, z1) + 8, z1);
    this.rock(98, 91, 1.7, 1.3);
    this.paths.push([114, 73, 106, 82], [106, 82, 122, 88], [122, 88, 123, 104], [94, 103, 104, 105], [104, 105, 118, 106], [98, 104, 96, 110]);
    this.lifts.push({ x: 146, z: 92, r: 4.5, bottom: -3, top: 40 });
    this.anchors.push({ id: 'keep-back', x: 114, y: 6.4, z: 74.5, to: { x: 114, y: this.floor(114, 74.5), z: 74.5 } });
  }

  private garden() {
    const flower = (x: number, z: number, h: number, hue: number, turn = x) => {
      const y = this.floor(x, z);
      this.props.push({ kind: 'flower', x, y, z, h, hue, turn });
      this.solid(pillar(x, z, 0.28, y - 1, y + h));
      return y + h;
    };
    // Maud's three hang where nobody can reach them.
    [[-83, 97.5, 6.4], [-78, 104, 7.2], [-66, 86, 6.6]].forEach(([x, z, h], n) => {
      const top = flower(x, z, h, [Hue.amethyst, Hue.ruby, Hue.sapphire][n]);
      this.chimes.push({ id: `garden-${n + 1}`, set: 'garden', x, y: top - 1.5, z: z - 0.9 });
    });
    for (const [x, z, h, hue] of [[-92, 104, 4.4, 1], [-88, 113, 5.6, 4], [-79, 118, 4, 0], [-58, 90, 4.8, 4], [-54, 100, 5.4, 3], [-66, 80, 3.8, 0], [-70, 124, 5, 1]]) flower(x, z, h, hue);
    this.pillar(-94, 95, 7.5);
    this.piece('garden', 'garden', -94, this.floor(-94, 95) + 7.5, 95);
    this.paths.push([-79, 78, -83, 81], [-83, 81, -75, 90], [-75, 90, -62, 110], [-75, 90, -47, 97]);
    this.lifts.push({ x: -98, z: 114, r: 4.5, bottom: -8, top: 38 });
  }

  private ember() {
    const { x, z } = RINGS.corvin;
    this.props.push({ kind: 'cage', x, y: this.floor(x, -120), z: -120, r: 6.5, h: 15 });
    this.solid({ ax: x - 6.5, az: -120, bx: x + 6.5, bz: -120, r: 0.7, bottom: 14, top: 32 });
    for (let n = 0; n < 8; n++) {
      const a = ((n + 0.5) / 8) * Math.PI * 2;
      const bx = x + Math.cos(a) * 14;
      const bz = z + Math.sin(a) * 14;
      const y = this.floor(bx, bz);
      this.props.push({ kind: 'brazier', x: bx, y, z: bz });
      this.solid(pillar(bx, bz, 0.5, y - 1, y + 1.5));
    }
    this.paths.push([-88, -77, -88, -92]);
    // The furnace, and where the iron runs off over the side.
    const pot = { x: -103.5, z: -91 };
    this.props.push({ kind: 'crucible', ...pot, y: this.floor(pot.x, pot.z), toX: -114, toZ: -86.5 });
    this.solid(pillar(pot.x, pot.z, 1.9, this.floor(pot.x, pot.z) - 1, this.floor(pot.x, pot.z) + 3.6));
  }

  private outliers() {
    this.stones([44, -1, 107], [65.5, 3, 131], 2, 2.6);
    this.skiff(73.2, 133.2, 0.9, Hue.amber, undefined, 0.8);
    this.piece('hermit', 'hermit', 72.5, this.floor(72.5, 139), 139);
    this.piece('perch', 'perch', 53, this.floor(53, 42), 42);
    this.piece('shrine', 'shrine', -155, this.floor(-155, 33), 33);
    this.archway(-157.5, 33, 4, 7, Math.PI / 2, Hue.amethyst);
    this.piece('lastlight', 'lastlight', 22, this.floor(22, -174), -174);
    this.archway(22, -176.5, 4, 7, 0, Hue.ruby);
    // A way back up for anybody who comes down here without the wind.
    this.lifts.push({ x: 27, z: -164, r: 3.5, bottom: 12, top: 40 }, { x: -147, z: 38, r: 3.5, bottom: -2, top: 34 }, { x: 65, z: 134, r: 3, bottom: -1, top: 30 });
  }

  /** Fills the gaps with trees and rocks, keeping off everything that matters. */
  private scatter() {
    // Stood here last, so that everything above has settled.
    for (const h of HOURS) {
      const y = this.hourAt(h);
      this.hourY.set(h.id, y);
      this.solid(pillar(h.x, h.z, 0.5, y - 1, y + 1.7));
    }
    for (const i of ISLES) {
      const rnd = seeded(Math.abs(Math.round(i.seed)) + 11);
      const free = (x: number, z: number, room: number) => {
        const d = Math.hypot(x - i.x, z - i.z);
        if (d > rim(i, Math.atan2(z - i.z, x - i.x)) - 2.2) return false;
        const clear = (c: Circle, more: number) => Math.hypot(x - c.x, z - c.z) > c.r + more + room;
        return this.pads.every((p) => clear(p, 1)) && CAMPS.every((c) => clear(c, 0)) && Object.values(RINGS).every((r) => clear(r, 2))
          && [...TEACHERS, ...HOSTS, ...HOURS].every((p) => clear({ ...p, r: 4 }, 0)) && GONGS.every((g) => clear({ ...g, r: 2 }, 0))
          && this.embers.every((g) => clear({ x: g.x, z: g.z, r: 2 }, 0)) && this.lifts.every((l) => clear(l, 0))
          && this.chimes.every((c) => clear({ x: c.x, z: c.z, r: 4 }, 0)) && this.anchors.every((a) => clear({ ...a.to, r: 3 }, 0))
          && this.bridges.every((b) => clear({ x: b.ax, z: b.az, r: 4 }, 0) && clear({ x: b.bx, z: b.bz, r: 4 }, 0))
          && this.solids.every((s) => distanceTo(s, x, z) > s.r + 1.3 + room)
          && this.paths.every(([ax, az, bx, bz]) => distanceTo({ ax, az, bx, bz } as Solid, x, z) > 1.8 + room);
      };
      for (let made = 0, tries = 0; made < i.trees && tries < 900; tries++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * i.r;
        const x = i.x + Math.cos(a) * d;
        const z = i.z + Math.sin(a) * d;
        if (!free(x, z, 0.8)) continue;
        const size = 0.8 + rnd() * 0.55;
        const y = this.heightOf(i, x, z);
        this.props.push({ kind: 'tree', x, y, z, size, hue: i.hue, shape: i.tree, turn: rnd() * 6 });
        this.solid(pillar(x, z, i.tree === 'blossom' ? 0.3 * size : 0.45 * size, y - 1, y + 4.5 * size));
        made++;
      }
      for (let made = 0, tries = 0; made < i.r / 4 && tries < 300 && i !== ABBEY; tries++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * i.r;
        const x = i.x + Math.cos(a) * d;
        const z = i.z + Math.sin(a) * d;
        const r = 0.7 + rnd() * 0.9;
        if (!free(x, z, r)) continue;
        this.rock(x, z, r, r * (0.6 + rnd() * 0.35));
        made++;
      }
    }
  }
}

const NONE: Solid[] = [];

/** Height of a bridge's deck over a point, or -Infinity off to the side of it. */
export function deckAt(b: Bridge, x: number, z: number) {
  const dx = b.bx - b.ax;
  const dz = b.bz - b.az;
  const long = dx * dx + dz * dz;
  const t = ((x - b.ax) * dx + (z - b.az) * dz) / long;
  if (t < 0 || t > 1) return -Infinity;
  if (Math.hypot(x - b.ax - dx * t, z - b.az - dz * t) > b.w) return -Infinity;
  return b.ay + (b.by - b.ay) * t + b.rise * Math.sin(Math.PI * t);
}

/** Small repeatable random source, so the isles are the same for everybody. */
export function seeded(seed: number) {
  let s = (seed % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

