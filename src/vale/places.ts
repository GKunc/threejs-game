import { Hue } from '../solo/isles';

/** Where everything in the Undervale is. +x is east, +z is south. */
export type Spot = readonly [x: number, z: number];

export interface Place { id: string; name: string; about: string; x: number; z: number; r: number; xp: number }
export const PLACES: Place[] = [
  { id: 'ladder', name: 'The Ladder', about: 'Where the ferry comes down from the isles.', x: 128, z: 234, r: 20, xp: 10 },
  { id: 'sallowford', name: 'Sallowford', about: 'Forty people, one well, and a wall of lamps.', x: 58, z: 38, r: 46, xp: 20 },
  { id: 'mill', name: "Penn's Mill", about: 'It grinds for the whole valley. Not much lately.', x: 24, z: -92, r: 18, xp: 10 },
  { id: 'mere', name: 'The Drowned Chapel', about: 'The mere came up one night and never went back.', x: -226, z: 146, r: 24, xp: 15 },
  { id: 'sedge', name: "Sedge's Stilts", about: 'A hut on long legs, a good way from anybody.', x: -335, z: 238, r: 16, xp: 15 },
  { id: 'hagwood', name: "Burners' Clearing", about: 'Charcoal, smoke, and trees that lean in to listen.', x: -238, z: -202, r: 18, xp: 10 },
  { id: 'hollowoak', name: 'The Old Den', about: 'Something has been sleeping under this rock for years.', x: -318, z: -268, r: 18, xp: 15 },
  { id: 'shrine', name: 'Saint Orra in the Wood', about: 'Nobody remembers what Orra was the saint of.', x: -128, z: -268, r: 14, xp: 15 },
  { id: 'listeners', name: 'The Nine Listeners', about: 'Nine stones, all facing the same way. Up.', x: 300, z: -70, r: 24, xp: 15 },
  { id: 'toll', name: 'The Bulkhead', about: 'A door from some enormous ship, standing open across the road.', x: 118, z: -206, r: 18, xp: 10 },
  { id: 'wreck', name: 'Wreck of the Candour', about: 'She came down in one piece, and then she did not.', x: 252, z: -294, r: 30, xp: 15 },
  { id: 'glassfall', name: 'Cinderfall', about: 'The biggest piece of the Beacon that anyone ever saw land.', x: 320, z: 245, r: 34, xp: 15 },
  { id: 'lambdown', name: 'Lambdown', about: 'Forty sheep and one opinion.', x: 8, z: 292, r: 22, xp: 10 },
];
export const placeOf = (id: string) => PLACES.find((p) => p.id === id)!;

/** Stones that remember you: sit by the fire, or come back from anywhere on the map. */
export interface Hearth { id: string; name: string; x: number; z: number }
export const HEARTHS: Hearth[] = [
  { id: 'ladder', name: 'The Ladder', x: 119, z: 222 },
  { id: 'sallowford', name: 'Sallowford', x: 64, z: 27 },
  { id: 'mere', name: 'Mereside', x: -166, z: 72 },
  { id: 'sedge', name: "Sedge's Stilts", x: -322, z: 247 },
  { id: 'hagwood', name: "Burners' Clearing", x: -230, z: -193 },
  { id: 'listeners', name: 'The Nine Listeners', x: 289, z: -40 },
  { id: 'wreck', name: 'Wreck of the Candour', x: 214, z: -270 },
  { id: 'glassfall', name: 'Cinderfall', x: 285, z: 205 },
  { id: 'lambdown', name: 'Lambdown', x: 18, z: 280 },
];

export const RIVER: Spot[] = [[100, -520], [84, -400], [40, -300], [62, -205], [28, -130], [6, -88], [-16, -46], [-36, 8], [-66, 62], [-126, 114], [-196, 158]];
export const MERE = { x: -238, z: 188, r: 92 };

export const ROADS: Spot[][] = [
  // South, to the Ladder.
  [[58, 38], [64, 62], [84, 104], [108, 160], [122, 226]],
  // West over the bridge to the Hagwood.
  [[58, 38], [30, 28], [4, 14], [-20, 12]],
  [[-54, 14], [-76, 14], [-104, -4], [-148, -44], [-192, -104], [-218, -160], [-234, -192]],
  // Down to the mere.
  [[-76, 14], [-108, 30], [-132, 50], [-166, 80], [-198, 103]],
  // North past the mill and the Bulkhead to the wreck.
  [[58, 38], [52, 8], [42, -38], [46, -86], [66, -146], [104, -190], [118, -206], [134, -222], [176, -252], [226, -280]],
  [[45, -70], [32, -84]],
  // East to the pass.
  [[58, 38], [92, 34], [150, 20], [214, 8], [288, 12], [358, 30], [430, 26]],
  [[288, 12], [292, -20], [296, -48]],
  [[150, 20], [186, 74], [226, 134], [272, 188], [302, 222]],
  // Lambdown.
  [[108, 160], [76, 214], [44, 262], [16, 286]],
  // Saint Orra.
  [[-148, -44], [-150, -120], [-140, -200], [-129, -256]],
];

/** The flat at the edge of the mere where Patience fishes, the place at Cinderfall where Vorrel knelt, and the middle of the Listeners. */
export const SHALLOWS = { x: -201, z: 110 };
export const KNEELER = { x: 315, z: 243 };
export const LISTENERS = { x: 300, z: -70, ring: 12 };
/** Where the Snuffer comes from: the south road, just past the lamps. */
export const SOUTH_GATE: Spot = [72, 80];

/** Five lamps on the open road that nobody has kept lit. */
export interface Wayside { id: string; x: number; z: number; name: string }
export const WAYSIDE: Wayside[] = [
  { id: 'hag', x: -171, z: -80, name: 'the Hagwood road' },
  { id: 'mere', x: -99.8, z: 20.9, name: 'the mere road' },
  { id: 'north', x: 88, z: -178, name: 'the north road' },
  { id: 'east', x: 184, z: 9, name: 'the East Road' },
  { id: 'down', x: 58, z: 236, name: 'the road to Lambdown' },
];
/** Where the charcoal burns, and the loose stone behind Saint Orra. */
export const KILNS: Spot[] = [[-244, -207], [-236, -211]];
export const ORRA_STONE = { x: -132.2, z: -271.4 };

/** Level ground, `r` across, easing back into the hills over `ease`. Without a height it takes that of the land around it. */
export const PADS: Array<{ x: number; z: number; r: number; ease: number; h?: number }> = [
  { x: 60, z: 38, r: 46, ease: 46, h: 5.4 },
  { x: -18, z: 12, r: 6, ease: 16, h: 2.4 },
  { x: -56, z: 14, r: 6, ease: 16, h: 2.4 },
  { x: 26, z: -91, r: 11, ease: 18, h: 2.2 },
  { x: 128, z: 232, r: 17, ease: 30 },
  { x: -226, z: 146, r: 13, ease: 12, h: 1.1 },
  { x: -331, z: 240, r: 13, ease: 18, h: 1.2 },
  { x: -236, z: -200, r: 15, ease: 26 },
  { x: -318, z: -268, r: 12, ease: 18 },
  { x: -128, z: -268, r: 10, ease: 20 },
  { x: 300, z: -70, r: 18, ease: 34 },
  { x: 290, z: -40, r: 6, ease: 16 },
  { x: 118, z: -206, r: 9, ease: 14 },
  { x: 250, z: -294, r: 25, ease: 30 },
  { x: 214, z: -271, r: 7, ease: 18 },
  { x: 285, z: 206, r: 7, ease: 18 },
  { x: 10, z: 290, r: 13, ease: 28 },
  { x: -166, z: 72, r: 6, ease: 14, h: 2.6 },
  { x: 232, z: 6, r: 8, ease: 20 },
  { x: 290, z: 86, r: 12, ease: 20 },
  { x: -348, z: 112, r: 11, ease: 14, h: 0.7 },
  { x: -276, z: 84, r: 5, ease: 14, h: 1.3 },
  // Where the great ones are met: a flat a hand deep in water, and the bottom of the bowl at Cinderfall.
  { x: SHALLOWS.x, z: SHALLOWS.z, r: 10, ease: 7, h: -0.07 },
  { x: KNEELER.x, z: KNEELER.z, r: 12, ease: 9, h: 9.2 },
];

export interface Building {
  id: string; x: number; z: number; w: number; d: number; h: number; turn: number;
  style: 'cottage' | 'inn' | 'smithy' | 'hall' | 'mill' | 'hut'; hue: number;
}
const WELL = { x: 58, z: 38 };
/** A house with its door towards the well. */
const facing = (id: string, x: number, z: number, w: number, d: number, h: number, style: Building['style'], hue: number, skew = 0): Building =>
  ({ id, x, z, w, d, h, style, hue, turn: Math.atan2(WELL.x - x, WELL.z - z) + skew });
export const BUILDINGS: Building[] = [
  facing('inn', 83, 53, 13, 8, 5.4, 'inn', Hue.amber),
  facing('smithy', 82, 18, 9, 7, 3.6, 'smithy', Hue.ruby),
  facing('hall', 37, 56, 11, 8, 4.8, 'hall', Hue.sapphire),
  facing('maud', 32, 20, 7, 6, 3.2, 'cottage', Hue.emerald, 0.15),
  facing('c1', 60, 68.5, 7, 6, 3.2, 'cottage', Hue.amber, 0.2),
  facing('c2', 63, 8, 7.5, 6, 3.3, 'cottage', Hue.amethyst, -0.1),
  facing('c3', 97, 37.5, 6.5, 6, 3.1, 'cottage', Hue.ruby, 0.2),
  facing('c4', 19, 40, 7, 6, 3.2, 'cottage', Hue.sapphire, -0.2),
  facing('c5', 42, 2, 7, 6, 3.3, 'cottage', Hue.emerald, 0.1),
  facing('c6', 23, 66, 6.5, 6, 3, 'cottage', Hue.amber, 0.3),
  { id: 'mill', x: 23, z: -92, w: 9, d: 8, h: 6.4, turn: 0.55, style: 'mill', hue: Hue.sapphire },
  { id: 'sedge', x: -335, z: 236, w: 6, d: 5.4, h: 3, turn: 0.9, style: 'hut', hue: Hue.emerald },
  { id: 'lambhut', x: 4, z: 296, w: 6, d: 5, h: 2.8, turn: 2.4, style: 'hut', hue: Hue.amber },
];

/** Wheat, in rows. */
export const FIELDS: Array<{ x: number; z: number; w: number; d: number; turn: number }> = [
  { x: 142, z: 62, w: 62, d: 38, turn: 0.32 }, { x: 118, z: -14, w: 56, d: 30, turn: -0.2 }, { x: -8, z: 62, w: 34, d: 40, turn: 0.4 },
  { x: 164, z: 112, w: 44, d: 36, turn: 0.32 },
];

export const BRIDGE = { ax: -18, az: 12, bx: -56, bz: 14, half: 2.3, top: 2.55, rise: 0.9 };
/** A road through the Bulkhead: a ridge with one gap in it. */
export const RIDGE = { ax: 78, az: -236, bx: 196, bz: -160, h: 17, gap: [118, -206] as Spot };

/** What's left of the cart on the mere road, the one on the East Road, and Maud's basket. */
export const CART = { x: -120, z: 37.5, turn: 0.9 };
export const EAST_CART = { x: 232, z: 4, turn: 1.9 };
export const BASKET = { x: -276, z: 84 };
export const TRAILS: Record<string, Spot[]> = {
  mere: [[-122, 40], [-127, 56], [-143, 65], [-160, 62], [-178, 80], [-189, 96], [-204, 108], [-213, 124], [-222, 138]],
  east: [[234, 8], [240, 24], [252, 34], [258, 52], [272, 60], [280, 72], [288, 82]],
  reeds: [[-278, 86], [-290, 92], [-301, 84], [-314, 92], [-324, 104], [-336, 106], [-347, 112]],
  saint: [[303, -56], [303, -36], [307, -10], [304, 16], [309, 48], [304, 84], [310, 120], [305, 156], [309, 190], [313, 214], [315, 233]],
};

export interface Chest { id: string; x: number; z: number; turn: number; coin: number; herbs: number; guard?: string }
export const CHESTS: Chest[] = [
  { id: 'den', x: 294, z: 88, turn: 2.4, coin: 20, herbs: 0, guard: 'eastden' },
  { id: 'oak', x: -323, z: -273, turn: 0.8, coin: 45, herbs: 1, guard: 'olddens' },
  { id: 'orra', x: -128, z: -273, turn: 0, coin: 25, herbs: 2 },
  { id: 'toll', x: 127, z: -198, turn: 3.6, coin: 40, herbs: 0, guard: 'toll' },
  { id: 'candour', x: 262, z: -299, turn: -1.9, coin: 60, herbs: 1, guard: 'wreck' },
  { id: 'fall', x: 326, z: 252, turn: -2.4, coin: 60, herbs: 0, guard: 'glassfall' },
  { id: 'reeds', x: -354, z: 116, turn: 1.4, coin: 20, herbs: 3, guard: 'reeds' },
  { id: 'lamb', x: -6, z: 300, turn: 1.2, coin: 15, herbs: 1 },
];
