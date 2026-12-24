import type { Dress } from '../shared/protocol';
import { Hue } from '../solo/isles';
import { HUNTS } from './hunts';
import { BASKET, CART, EAST_CART, KNEELER, LISTENERS, SHALLOWS, SOUTH_GATE, type Spot, WAYSIDE } from './places';
import type { ValeSave } from './state';

/*
 * Who lives in the Undervale, what they say, and what they ask for.
 */

/** What a conversation can see and change. */
export interface Tale {
  readonly save: ValeSave;
  readonly night: boolean;
  /** The monk's level, for people who judge by looks. */
  readonly level: number;
  has(flag: string): boolean;
  raise(flag: string): void;
  /** How far along a quest is: '' if it hasn't begun. */
  at(quest: QuestId): string;
  go(quest: QuestId, stage: string): void;
  pay(coin: number): void;
  /** Something the world has to do. */
  act(what: string): void;
  /** How things stand with whoever has been met on the road. */
  readonly meeting: string;
  /** The monk's own things: `blade:reed`, `robe:ferry`. */
  owns(what: string): boolean;
  readonly spot: { x: number; z: number };
}

export interface Choice {
  text: string;
  if?: (t: Tale) => boolean;
  do?: (t: Tale) => void;
  /** The scene that follows. Without one the talk is over. */
  go?: string | ((t: Tale) => string);
  /** Greyed out, with the reason, when this returns one. */
  bar?: (t: Tale) => string | undefined;
}
export interface Scene {
  say: string[] | ((t: Tale) => string[]);
  do?: (t: Tale) => void;
  /** With nothing to choose the talk goes on here, or ends. */
  then?: string;
  ask?: Choice[];
}

// ---------- Quests

export type QuestId = 'miller' | 'monk' | 'teeth' | 'toll' | 'reeds' | 'fire' | 'letters' | 'lamps' | 'verses' | 'list';
export interface Stage { goal: string; at?: Spot | ((t: Tale) => Spot | undefined); note: string }
export interface Quest { name: string; kind: 'story' | 'notice'; stages: Record<string, Stage>; ends: readonly string[] }

const ALDITH: Spot = [55, 42];
const CHAPEL: Spot = [-226, 146];
const NAN: Spot = [124, 229];
const BRAM: Spot = [76.5, 48.5];
const JOSS: Spot = [-233, -203];
/** Whichever of these is closest, out of those still to do. */
const nearest = (t: Tale, list: Array<{ at: Spot; done: boolean }>): Spot | undefined =>
  list.filter((o) => !o.done).map((o) => o.at).sort((a, b) => Math.hypot(a[0] - t.spot.x, a[1] - t.spot.z) - Math.hypot(b[0] - t.spot.x, b[1] - t.spot.z))[0];
/** Who Nan's letters are for. None of them is ever in bed. */
export const LETTERS: Array<{ id: string; name: string; at: Spot; says: string }> = [
  { id: 'hale', name: 'Hale', at: [12, 285], says: '"For me? Nobody writes to me. Hold it up, so the sheep can see."' },
  { id: 'bram', name: 'Bram', at: BRAM, says: '"It\'s the brewery. It\'s always the brewery. Mind the step, that hart\'s got no idea."' },
  { id: 'osric', name: 'Osric', at: [29.5, -83], says: '"Put it on the sack. ...No. Give it here."' },
];
export const lettersLeft = (t: Tale) => LETTERS.filter((l) => !t.has(`letter:${l.id}`));
export const huntsLeft = (t: Tale) => HUNTS.filter((h) => !t.has(`clear:${h.id}`));
export const lampsLeft = (t: Tale) => WAYSIDE.filter((l) => !t.has(`lit:${l.id}`));
export const QUESTS: Record<QuestId, Quest> = {
  miller: {
    name: "The Miller's Son", kind: 'story', ends: ['done'],
    stages: {
      nan: { goal: 'Talk to Nan Tallow by the Ladder', at: [124, 229], note: 'The vale asked the isles for a monk. The ferry has just put one down.' },
      reeve: { goal: 'Find Aldith Crane in Sallowford', at: ALDITH, note: 'Something comes out of the mere at night. The reeve of Sallowford wants it dealt with.' },
      cart: { goal: "Look over Wat Harrow's cart on the mere road", at: [CART.x, CART.z], note: 'Three people have gone from the mere road since harvest, all after dark.' },
      trail: { goal: 'Listen for the embers, and follow them', note: 'Whatever wrecked the cart left mill canvas and blue cinders behind it. They can be heard, by somebody who listens.' },
      heron: { goal: 'Get past what is standing in the shallows', at: [SHALLOWS.x, SHALLOWS.z], note: 'A heron as tall as two people, with an ember in her crop, fishing where the trail goes into the water. It lets you move first. That is how it catches things.' },
      chapel: { goal: 'Search the Drowned Chapel', at: CHAPEL, note: 'The trail goes over the stepping stones to the old chapel in the mere.' },
      osric: { goal: "Ask Osric Penn about his son's lantern", at: [29.5, -83], note: "It has been collecting lanterns. One of them belongs to Tam Penn, the miller's son." },
      sedge: { goal: 'Find Sedge across the mere, or wait at the chapel after dark', at: [-330, 243], note: 'The thing in the mere is Tam Penn, with an ember of the Beacon grown into him. Osric says one called Sedge may know how to call it out. Or it could be ended tonight.' },
      glass: { goal: "Get the ember out of Sallowford's well", at: [58, 38], note: 'Ember goes to ember. The biggest in the vale is down the well in Sallowford, and it is what keeps the lamps lit and the nights safe. Aldith could give it, if she thought they could do without. It could also be taken, once everybody is asleep.' },
      snuffer: { goal: 'Keep it out of Sallowford', at: SOUTH_GATE, note: 'The lamps were keeping something out, and it knew the moment they went dark. Nothing gets through its face. But it charges, and Sallowford is full of walls.' },
      ready: { goal: 'Wait at the Drowned Chapel after dark', at: CHAPEL, note: 'Wear him down until the ember is hardly holding on, then put the one from the well to his chest.' },
      killed: { goal: 'Tell Aldith Crane it is over', at: ALDITH, note: 'It is done. Aldith will want to hear it.' },
      healed: { goal: 'Go and see the Penns at the mill', at: [29.5, -83], note: 'The ember let go. Tam walked home over the bridge on his own feet.' },
      done: { goal: '', note: '' },
    },
  },
  monk: {
    name: 'The Last Monk', kind: 'story', ends: ['done'],
    stages: {
      nan: { goal: 'Talk to Nan Tallow by the Ladder', at: [124, 229], note: 'Somebody has been whistling for the hart at night, from the hills in the east. Nobody else in the vale has a hart.' },
      stones: { goal: 'Look around the Nine Listeners', at: [LISTENERS.x, LISTENERS.z], note: 'The last monk was called Averil. She went up to the Nine Listeners one night in spring, to hear better, and sent the hart back on its own.' },
      trail: { goal: 'Listen for the embers, and follow them', note: 'Something comes up to the stones at night, and goes home before morning. It is very heavy, and it leaves violet cinders.' },
      saint: { goal: 'See what gets up at night at Cinderfall', at: [KNEELER.x, KNEELER.z], note: "The tracks end in the bottom of the bowl, under the tallest piece of the Beacon's cage. The first of the Quenched knelt beneath that cage three hundred years ago, put out her own light, and never got up. She came down with it." },
      pane: { goal: 'Take the plate to Sedge', at: [-330, 243], note: "Vorrel is down. She was wearing the Beacon's own iron. One plate of it is whole, and it has Sedge's name on it." },
      night: { goal: 'Go to the Nine Listeners after dark', at: [LISTENERS.x, LISTENERS.z], note: "Averil has listened for so long that the embers answer her. Sedge's plate could call them out of her, and it would be used up doing it. Or it could be ended, and Sedge could have it back." },
      home: { goal: 'Tell Nan Tallow', at: [124, 229], note: 'Averil put it down. She came down from the stones on her own feet, complaining about the noise the birds make.' },
      ended: { goal: 'Tell Nan Tallow', at: [124, 229], note: 'It is quiet at the Listeners. Nan will want to hear it from somebody.' },
      done: { goal: '', note: 'Nobody whistles in the hills at night any more. The embers lie where they fell.' },
    },
  },
  teeth: {
    name: 'Teeth on the East Road', kind: 'notice', ends: ['done'],
    stages: {
      cart: { goal: "Look over Wilkin's cart on the East Road", at: [EAST_CART.x, EAST_CART.z], note: "Something took Wilkin's second-best horse. He pays sixty to have it stopped." },
      trail: { goal: 'Listen for the embers, and follow them', note: 'Five of them, running together, dropping red cinders as they go.' },
      den: { goal: 'Clear out the cinderhounds', at: [290, 84], note: 'Their den is in the hollow south of the road.' },
      paid: { goal: 'Collect sixty from Wilkin', at: [76, 32], note: 'The East Road is quiet.' },
      done: { goal: '', note: 'Carts go east again. Wilkin has bought another second-best horse.' },
    },
  },
  toll: {
    name: 'The Door on the North Road', kind: 'notice', ends: ['done'],
    stages: {
      gate: { goal: 'See about the men at the Bulkhead', at: [115, -200], note: 'Gant and three others have shut the old door across the north road, and nothing comes down from the wreck. Edda needs iron.' },
      paid: { goal: 'Tell Edda Voss the road is open', at: [77, 24], note: 'The door is open.' },
      done: { goal: '', note: 'There is iron in the smithy again.' },
    },
  },
  reeds: {
    name: 'A Very Big Animal', kind: 'notice', ends: ['done'],
    stages: {
      basket: { goal: "Find where Maud lost her basket", at: [BASKET.x, BASKET.z], note: 'Maud Thistle picks emberwort in the west marsh. Or she did, until something stood up out of the reeds.' },
      trail: { goal: 'Listen for the embers, and follow them', note: 'Nine paces across, and it sleeps here when it rains.' },
      kill: { goal: 'Deal with the Reedwalker', at: [-348, 112], note: 'It cannot be moved, and its slam goes straight through a guard. It can be sidestepped, and worn down until it staggers.' },
      paid: { goal: 'Tell Maud Thistle the marsh is safe', at: [70, 30.5], note: 'Nothing bigger than a heron is left in the west marsh.' },
      done: { goal: '', note: 'Maud goes to the marsh every other day. She has a new basket.' },
    },
  },
  fire: {
    name: 'Keep the Fire In', kind: 'notice', ends: ['done'],
    stages: {
      dusk: { goal: "Talk to Joss at Burners' Clearing after nine", at: JOSS, note: 'Charcoal takes three nights to burn, and twice now something has come out of the Hagwood on the third and put it out. Joss wants somebody to sit up with it.' },
      watch: { goal: 'Keep the charcoal burning until they stop coming', at: [-240, -208], note: 'It sinks all the time. Feed it before it goes out, whatever else is going on.' },
      paid: { goal: 'Tell Joss it held', at: JOSS, note: 'It burned through.' },
      done: { goal: '', note: 'Forty sacks. Edda has bought all of it, and complained about the price of every one.' },
    },
  },
  letters: {
    name: 'Late Letters', kind: 'notice', ends: ['done'],
    stages: {
      ride: { goal: "Ride past Hale, Bram and Osric with Nan's letters", at: (t) => nearest(t, LETTERS.map((l) => ({ at: l.at, done: t.has(`letter:${l.id}`) }))), note: 'The post is late, and it has never been late. You need not even get down: hold them out, and somebody will take them.' },
      late: { goal: 'Go back to Nan Tallow for the letters', at: NAN, note: 'Not fast enough. She will let you have another go.' },
      back: { goal: 'Tell Nan Tallow the post is in', at: NAN, note: 'All three delivered, and nobody can say it was late.' },
      done: { goal: '', note: 'The post in the vale has still never been late. There is a coat to prove it.' },
    },
  },
  lamps: {
    name: 'Five Lamps', kind: 'notice', ends: ['done'],
    stages: {
      light: { goal: 'Light the five lamps on the open roads, after dark', at: (t) => nearest(t, WAYSIDE.map((l) => ({ at: [l.x, l.z] as Spot, done: t.has(`lit:${l.id}`) }))), note: 'Every time somebody lights one, the Quenched walk out of the dark and put it out again. So it needs somebody who can stay for that part.' },
      paid: { goal: 'Tell Aldith Crane the roads are lit', at: ALDITH, note: 'Five lamps, all burning. You can see them from one another.' },
      done: { goal: '', note: 'People walk home after dark again. They do not go far, but they go.' },
    },
  },
  verses: {
    name: 'What Orra Was the Saint Of', kind: 'notice', ends: ['done'],
    stages: {
      three: { goal: 'Find the three places in the verses', note: '"She counted them in where the road gives out, forty, and all of one mind. She washed her feet where the bell went down, and left one lantern behind. She knocked on a door with no house at its back, and went through it to look for the last."' },
      shrine: { goal: 'Look properly at Saint Orra in the Wood', at: [-128, -268], note: 'A shepherd, then. Three marks, three crooks cut in stone, and all of them lean towards the wood.' },
      told: { goal: 'Tell Bram Oatley', at: BRAM, note: 'It was never a beam. It was her crook, and somebody had whitewashed it.' },
      done: { goal: '', note: 'The saint of lost sheep, and of whoever goes out after dark to look for them.' },
    },
  },
  list: {
    name: "The Reeve's List", kind: 'notice', ends: ['done'],
    stages: {
      hunt: { goal: 'Strike all five names off the list', at: (t) => nearest(t, HUNTS.map((h) => ({ at: h.at, done: t.has(`clear:${h.id}`) }))), note: 'Five things that got bigger while everybody was looking at the mere.' },
      paid: { goal: 'Give Aldith Crane her list back', at: ALDITH, note: 'All five names have a line through them.' },
      done: { goal: '', note: 'The list is nailed up in the hall, with the lines through it, where the children can read it.' },
    },
  },
};
export const QUEST_IDS = Object.keys(QUESTS) as QuestId[];
/** Both of the vale's stories, told to the end. */
export const storyOver = (t: Pick<Tale, 'at'>) => t.at('miller') === 'done' && t.at('monk') === 'done';
/** Nobody gives work to a stranger. */
const settledIn = (t: Tale) => !['', 'nan', 'reeve'].includes(t.at('miller'));
export const STAGES = Object.fromEntries(QUEST_IDS.map((q) => [q, Object.keys(QUESTS[q].stages)])) as Record<QuestId, string[]>;

export interface Notice { quest: QuestId; text: string; by: string; coin: number; if?: (t: Tale) => boolean }
export const NOTICES: Notice[] = [
  { quest: 'teeth', coin: 60, by: 'Wilkin, carter. Ask at the stall', text: 'Something on the East Road took my second-best horse, and ate the harness as well. Sixty to whoever makes it stop.' },
  { quest: 'toll', coin: 50, by: 'E. Voss, at the smithy', text: 'The old door on the north road is shut and four men are sitting behind it. I need iron. Fifty, and I will sharpen whatever you did it with.' },
  { quest: 'reeds', coin: 80, by: 'Maud Thistle, by the well', text: 'Would whoever goes past the withies in the west marsh please not. There is a very big animal and it has my basket. Eighty, and you may keep the basket.' },
  { quest: 'lamps', coin: 70, by: 'A. Crane, reeve', if: settledIn, text: 'Five lamps on the open roads want lighting after dark. Lighting them is easy. It is what comes to put them out again that I am paying for. Seventy.' },
  { quest: 'fire', coin: 45, by: "Joss, Burners' Clearing", if: settledIn, text: 'Wanted, one night, somebody to sit up with a fire. It is not as restful as it sounds. Forty-five.' },
  { quest: 'list', coin: 150, by: 'A. Crane, reeve', if: storyOver, text: 'I have a list. There are five names on it, and none of them is anybody. A hundred and fifty for all five, and something Edda has been making.' },
];
/** Who has work for you, besides whatever is on the board. */
export const OFFERS: Array<{ quest: QuestId; who: string; at: Spot; if: (t: Tale) => boolean }> = [
  { quest: 'fire', who: 'joss', at: JOSS, if: settledIn },
  { quest: 'letters', who: 'nan', at: NAN, if: (t) => settledIn(t) && t.has('hart') },
  { quest: 'verses', who: 'bram', at: BRAM, if: settledIn },
  { quest: 'list', who: 'aldith', at: ALDITH, if: storyOver },
];
export const offered = (t: Tale, quest: QuestId) => !t.at(quest) && OFFERS.some((o) => o.quest === quest && o.if(t));
export const OLD_NOTICE = 'Lost: one monk. Went up to the Listeners one evening in spring. Owes me for a hat.';

// ---------- Things to look at closely

export interface Clue { id: string; quest: QuestId; stage: string; x: number; z: number; y: number; think: string }
const beside = (c: { x: number; z: number }, dx: number, dz: number) => ({ x: c.x + dx, z: c.z + dz });
export const CLUES: Clue[] = [
  { id: 'sacks', quest: 'miller', stage: 'cart', ...beside(CART, 2.6, 0.6), y: 0.3, think: 'The sacks are torn open and the bread is still in them. It was not hungry.' },
  { id: 'hook', quest: 'miller', stage: 'cart', ...beside(CART, -2.2, -1.4), y: 1.1, think: 'The lantern hook has been bent out straight. It wanted the light, not the horse.' },
  { id: 'canvas', quest: 'miller', stage: 'cart', ...beside(CART, -0.4, 2.7), y: 0.7, think: 'A strip of mill canvas, caught on the rail, with blue cinders ground into it.' },
  { id: 'lanterns', quest: 'miller', stage: 'chapel', x: -227.5, z: 143, y: 0.3, think: 'Lanterns. Eleven of them, set out in a row, all dead. It has been collecting them.' },
  { id: 'name', quest: 'miller', stage: 'chapel', x: -223, z: 149.5, y: 0.3, think: "This one is older than the rest. Somebody scratched a name in the base: Tam Penn, Penn's Mill." },
  { id: 'hat', quest: 'monk', stage: 'stones', x: 305.5, z: -61.5, y: 0.25, think: 'A good felt hat, and the price still inside the band. Somebody in Sallowford is owed for this.' },
  { id: 'knees', quest: 'monk', stage: 'stones', x: LISTENERS.x, z: LISTENERS.z, y: 0.1, think: 'Two hollows in the grass, side by side, a hand deep. Somebody has knelt here all spring and all summer.' },
  { id: 'hum', quest: 'monk', stage: 'stones', x: 289.6, z: -69.6, y: 1.4, think: 'The stone hums, if you put your ear to it. All nine, on one note. It is the note the whistle ends on.' },
  { id: 'harness', quest: 'teeth', stage: 'cart', ...beside(EAST_CART, 2.4, -1), y: 0.4, think: 'The harness has been bitten through. The teeth left red cinders in the holes, still warm.' },
  { id: 'prints', quest: 'teeth', stage: 'cart', ...beside(EAST_CART, -0.8, 3), y: 0.1, think: 'Five of them, side by side. One is a good deal bigger than the others.' },
  { id: 'basket', quest: 'reeds', stage: 'basket', x: BASKET.x, z: BASKET.z, y: 0.2, think: 'One basket. It has been sat on.' },
  { id: 'nest', quest: 'reeds', stage: 'basket', ...beside(BASKET, -4.5, 3.6), y: 0.2, think: 'The reeds are pressed flat in a circle, nine paces across. Something sleeps here when it rains.' },
  { id: 'fold', quest: 'verses', stage: 'three', x: 21.5, z: 299, y: 0.5, think: 'Where the road gives out, and forty of one mind. There is a stone in the corner of the fold with a shepherd\'s crook cut in it, very old. It leans north-west.' },
  { id: 'lantern', quest: 'verses', stage: 'three', x: -219.4, z: 143.6, y: 0.4, think: 'Where the bell went down. Somebody has cut a crook into the step, under the weed, and a lantern hanging on it. It leans north.' },
  { id: 'door', quest: 'verses', stage: 'three', x: 111, z: -209.5, y: 1.3, think: 'A door with no house at its back. The crook is scratched into the iron at the height of a hand, where somebody would knock. It leans west.' },
  { id: 'beam', quest: 'verses', stage: 'shrine', x: -126, z: -273.6, y: 1.5, think: 'The beam over the niche is not holding anything up. It has a grip worn into it. Under the whitewash there is brass.' },
];
/** What the monk makes of it all once every clue at a spot has been seen. */
export const CONCLUSIONS: Record<string, { to: string; think: string }> = {
  'miller:cart': { to: 'trail', think: 'It went west along the water, shedding cinders. If I listen, they will answer.' },
  'miller:chapel': { to: 'osric', think: 'The miller told the reeve his son was staying with an aunt.' },
  'monk:stones': { to: 'trail', think: 'Something comes up here to her at night. The prints are as deep as a cart sinks. South, by the sound of it.' },
  'teeth:cart': { to: 'trail', think: 'They went south off the road. I can hear where.' },
  'verses:three': { to: 'shrine', think: 'North-west, north and west. There is only one place where those three cross: Saint Orra in the Wood.' },
  'verses:shrine': { to: 'told', think: 'She left it here for the next one to go looking. That is me, apparently.' },
  'reeds:basket': { to: 'trail', think: 'It went off towards the mountains, slowly. Nothing that size needs to hurry.' },
};
export const TRAIL_ENDS: Partial<Record<QuestId, { trail: string; to: string }>> = {
  miller: { trail: 'mere', to: 'heron' }, monk: { trail: 'saint', to: 'saint' }, teeth: { trail: 'east', to: 'den' }, reeds: { trail: 'reeds', to: 'kill' },
};

// ---------- People

export interface Villager {
  id: string; name: string; color: number; look: number; robe: number; size?: number;
  /** Where they stand through the day, where they go in the evening, and whether they turn in at night. */
  day: readonly [x: number, z: number, turn: number];
  evening?: readonly [x: number, z: number, turn: number];
  sleeps: boolean;
  r: number;
  if?: (t: Tale) => boolean;
  /** What has happened to them that has happened to nobody else. */
  dress?: Dress;
  /** What they wear over it. */
  garb?: string;
  /** Sitting in the road, and not getting up. */
  hurt?: boolean;
}
const healed = (t: Tale) => t.has('tam-home');
const killed = (t: Tale) => t.has('tam-dead');
export const VILLAGERS: Villager[] = [
  { id: 'nan', name: 'Nan Tallow', color: Hue.amber, look: 1, robe: 0x6d7f96, garb: 'ferry', day: [124, 229, 0.5], sleeps: false, r: 4.6 },
  { id: 'aldith', name: 'Aldith Crane', color: Hue.sapphire, look: 3, robe: 0x4d4668, day: [55, 42, -2.4], evening: [72, 44, 0.9], sleeps: true, r: 4 },
  { id: 'edda', name: 'Edda Voss', color: Hue.ruby, look: 7, robe: 0x7a4b3a, day: [77, 24, 1], evening: [74, 47.5, -0.4], sleeps: true, r: 4 },
  { id: 'maud', name: 'Maud Thistle', color: Hue.emerald, look: 5, robe: 0x7f8f6a, day: [70, 30.5, 2.2], sleeps: true, r: 3.8 },
  { id: 'bram', name: 'Bram Oatley', color: Hue.amber, look: 0, robe: 0xa3805a, day: [76.5, 48.5, 0.9], sleeps: false, r: 4 },
  { id: 'wilkin', name: 'Wilkin', color: Hue.amethyst, look: 4, robe: 0x8c7a5c, day: [76, 32, 1.4], evening: [70, 49, -2.2], sleeps: true, r: 3.8 },
  { id: 'pip', name: 'Pip', color: Hue.pearl, look: 1, robe: 0xb58b6b, size: 0.7, day: [50.5, 34.5, 2.6], evening: [60, 43, 0], sleeps: true, r: 3.4 },
  { id: 'osric', name: 'Osric Penn', color: Hue.pearl, look: 2, robe: 0xd5cbb8, day: [29.5, -83, 2.6], sleeps: false, r: 4.4 },
  { id: 'tam', name: 'Tam Penn', color: Hue.sapphire, look: 4, robe: 0x9fb0c4, day: [33, -86.5, 1.6], sleeps: true, r: 3.8, if: healed },
  { id: 'sedge', name: 'Sedge', color: Hue.emerald, look: 6, robe: 0x566b5c, day: [-330, 243, -2.1], sleeps: false, r: 4.4 },
  { id: 'joss', name: 'Joss', color: Hue.ruby, look: 2, robe: 0x4a4040, day: [-233, -203, -1], sleeps: false, r: 4.4 },
  { id: 'hale', name: 'Hale', color: Hue.emerald, look: 0, robe: 0x9a9468, day: [12, 285, 2.4], sleeps: false, r: 4.6 },
  { id: 'gant', name: 'Gant', color: Hue.ruby, look: 4, robe: 0x5b3f3a, day: [115.5, -200, -2.6], sleeps: false, r: 5, if: (t) => !t.has('toll-over') },
  { id: 'listener', name: 'Averil', color: Hue.amethyst, look: 8, robe: 0x8f8aa6, day: [LISTENERS.x, LISTENERS.z, 0.6], sleeps: false, r: 6, dress: 'charred', if: (t) => t.at('monk') === 'night' && t.night },
  { id: 'averil', name: 'Averil', color: Hue.amethyst, look: 8, robe: 0x8f8aa6, garb: 'pilgrim', day: [130.6, 226.4, -0.5], sleeps: false, r: 4.2, if: (t) => t.has('averil-home') },
];

const leave: Choice = { text: 'I should go.' };
const wellNeeded = (t: Tale) => t.at('miller') === 'glass' && !t.has('well-glass');
/** Aldith can do without the lamps once the road and the marsh are quiet. */
export const nightsAreSafer = (t: Tale) => ['paid', 'done'].includes(t.at('teeth')) && ['paid', 'done'].includes(t.at('reeds'));

export const TALK: Record<string, { start: (t: Tale) => string; scenes: Record<string, Scene> }> = {
  nan: {
    start: (t) => (t.at('miller') === 'nan' ? 'first' : ({ nan: 'whistle', home: 'came', ended: 'gone' } as Record<string, string>)[t.at('monk')] ?? 'hub'),
    scenes: {
      whistle: {
        say: ["There you are. Somebody's been whistling for your hart.", 'Nights, from over east. Two notes, the second one higher. It gets up and stands at the end of its rope, and it hasn\'t got a rope.', 'I know that whistle. I heard it every evening for six years.'],
        then: 'whose',
      },
      whose: {
        say: [], ask: [
          { text: "The last monk's.", go: 'averil' },
          { text: "She's been gone since spring.", go: 'spring' },
          { text: "I'll go up to the Listeners.", go: 'up' },
        ],
      },
      averil: { say: ['Averil. Sister Averil, if you were being formal, and she never was.', 'They never sent us a better listener. She could hear a candle go out in the next valley. She started going up there of an evening so as to hear it more clearly.'], then: 'whose' },
      spring: { say: ["She has. And it's been a bad year for embers, hasn't it, ever since spring.", "I've been sat here being careful not to think that. You may as well do it for me."], then: 'whose' },
      up: { say: ["If it's her, tell her the hart's been looked after.", "If it isn't, you can take a day or two over coming to tell me."], do: (t) => t.go('monk', 'stones') },
      came: {
        say: ["She walked down that road at four in the morning and told me I'd let the lamp smoke.", 'I had a whole speech ready. I\'d been working on it since May.'],
        do: (t) => t.go('monk', 'done'),
      },
      gone: {
        say: ['I know. The hart came back on its own again.', 'I always did think that was considerate of her.'],
        do: (t) => t.go('monk', 'done'),
      },
      first: { say: ['Mind the last rung. Everybody trips on the last rung.', "You'll be the monk, then. We asked for one at midsummer. It's nearly winter."], then: 'ask' },
      ask: {
        say: [], ask: [
          { text: "What's wrong down here?", go: 'trouble' },
          { text: 'How did the Beacon get this far?', go: 'beacon' },
          { text: 'Which way to Sallowford?', go: 'hart' },
        ],
      },
      trouble: { say: ["Something comes up out of the mere at night. It's had three off the road since harvest.", "Aldith Crane will tell you the rest. She's the reeve. She'll wish she could do it herself."], then: 'ask' },
      beacon: { say: ['It fell. Same as it fell on you. Only up there it landed on stone, and down here it landed on animals.'], then: 'ask' },
      hart: {
        say: ["Down the road, and don't stop for the view. Or take the hart, it was the last monk's.", "Brass, mostly. It doesn't eat. Whistle and it finds you. I never did work out how."],
        do: (t) => { t.act('hart'); t.go('miller', 'reeve'); },
      },
      hub: {
        say: (t) => [healed(t) ? "I hear the Penn boy walked home. I hear all sorts, but I hear that one from everybody." : t.has('lamps-out') ? "It's dark over Sallowford at night now. I can see it from here. Or I can't." : 'Still in one piece. Good. Going up, or staying down?'],
        ask: [
          { text: 'Take me up to the isles.', do: (t) => t.act('ferry') },
          { text: 'Those letters look old.', if: (t) => offered(t, 'letters'), go: 'letters' },
          { text: "I'll try the letters again.", if: (t) => t.at('letters') === 'late', go: 'ready' },
          { text: 'The post is in.', if: (t) => t.at('letters') === 'back', go: 'coat' },
          { text: 'What happened to the last monk?', if: (t) => !t.at('monk'), go: 'last' },
          { text: "What's over at Cinderfall?", if: (t) => t.at('monk') === 'saint', go: 'fall' },
          { text: 'I was only passing.' },
        ],
      },
      letters: {
        say: ['They came down with the noon ferry, and then I sat and talked to you.', "Hale, Bram and Osric. The post has never been late in this vale. Not once. I'd have to tell people why.", "Take the hart. You needn't get down. Go past, hold it out, and somebody'll have it off you. I'd say two minutes, if you don't stop to look at anything."],
        ask: [{ text: 'Give them here.', do: (t) => t.act('letters') }, { text: 'Not just now.' }],
      },
      ready: { say: ["I've told them it's coming. I didn't say which day."], ask: [{ text: 'Give them here.', do: (t) => t.act('letters') }, { text: 'Not just now.' }] },
      coat: {
        say: ["I know. Hale's waved. He only waves for post.", "This was the last carrier's. Two layers of felt. She was a good deal faster than you, but she's eighty now, and you're here.", "Forty for the ride. And if anybody asks, it was never late."],
        do: (t) => { t.pay(40); t.act('own:robe:ferry'); t.go('letters', 'done'); },
      },
      last: { say: ['Went to see the Nine Listeners one night in spring, and sent the hart back on its own.', 'I always thought that was considerate.'], then: 'hub' },
      fall: { say: ["The biggest piece of the cage that ever landed. There's a suit of armour under it, on its knees. I used to take my dinner there.", "I stopped when it turned its head. I told myself it was the light."], then: 'hub' },
    },
  },

  aldith: {
    start: (t) => {
      const at = t.at('miller');
      return at === 'reeve' || at === 'nan' || at === '' ? 'first' : at === 'killed' ? 'killed' : at === 'healed' || (at === 'done' && healed(t) && !t.has('aldith-heard')) ? 'healed' : at === 'done' ? 'after' : 'hub';
    },
    scenes: {
      first: { say: ["You're shorter than the last one.", 'Three gone. Wat Harrow with his cart, Selby the thatcher, and a tinker nobody knew the name of. All on the mere road, all after dark.', 'I want it dead, and I want to be told it is dead by somebody who saw.'], then: 'ask' },
      ask: {
        say: [], ask: [
          { text: 'Has anybody seen it?', go: 'seen' },
          { text: 'What does the village pay?', go: 'coin' },
          { text: 'Why does it leave the village alone?', go: 'lamps' },
          { text: "I'll find it.", go: 'cart' },
        ],
      },
      seen: { say: ['Hale, out at Lambdown. Tall as a door, he says, with a light inside it.', 'He also says his sheep have views on me, so I give it what it weighs.'], then: 'ask' },
      coin: { say: ["A hundred and twenty. That's the winter money, so don't ask me for more of it."], then: 'ask' },
      lamps: { say: ["There's an ember of the Beacon down our well. It has been there since it fell. It keeps the water sweet and the lamps lit, and nothing with a smaller one in it will come near.", 'Forty people sleep because of that ember.'], then: 'ask' },
      cart: { say: ["Start with Wat's cart. Over the bridge, then left at the post. Nobody has had the stomach to move it."], do: (t) => t.go('miller', 'cart') },
      hub: {
        say: ['Well? Is it dead?'],
        ask: [
          { text: "I found Tam Penn's lantern at the chapel.", if: (t) => ['osric', 'sedge', 'glass', 'ready'].includes(t.at('miller')) && !t.has('told-aldith'), go: 'tam' },
          { text: 'I need the ember out of your well.', if: wellNeeded, go: (t) => (nightsAreSafer(t) ? 'yes' : 'no') },
          { text: 'Tell me about the lamps again.', if: (t) => !wellNeeded(t), go: 'lamps2' },
          { text: 'The five on the road are lit.', if: (t) => t.at('lamps') === 'paid', go: 'five' },
          { text: 'Not yet.' },
        ],
      },
      lamps2: { say: ['The ember is in the well. The lamps burn off the well. While they burn, nothing comes past the fence.', "I don't know how it works either. I know what it was like before."], then: 'hub' },
      tam: {
        say: ['Osric told me the lad was with an aunt.', "Then you know who it is, and you know why I'd sooner it was quick."],
        do: (t) => t.raise('told-aldith'), then: 'hub',
      },
      no: {
        say: ['No.', "I'm sorry for Osric. I am. But there's a pack on the east road, and worse than that in the west marsh, and you want me to put the lamps out.", 'Make the nights safer and ask me again. Or do what you were sent for.'],
        do: (t) => t.raise('aldith-refused'),
      },
      yes: {
        say: ['A week ago I would have put you down there with it.', "But carts are going east, and Maud has been out to the marsh and come home. We got through winters on tallow and a night watch before there was ever an ember.", 'Take it. And if it works, bring him in by the front gate, where people can see.'],
        do: (t) => { t.raise('glass-given'); t.act('wellglass'); },
      },
      killed: { say: ["It's done, then."], ask: [{ text: 'It was Tam Penn.', go: 'knew' }, { text: "It's done.", go: 'paid' }] },
      knew: { say: ["I know who it was. I've known since the second week.", 'It had to be somebody from outside. Nobody from here could have done it and gone on buying flour.'], then: 'paid' },
      paid: { say: ["Here's the hundred and twenty. Count it if you like.", 'The lamps are lit. The road is open. Go and get something hot at the inn, and let nobody thank you.'], do: (t) => { t.pay(120); t.go('miller', 'done'); } },
      healed: {
        say: (t) => t.has('glass-given')
          ? ['I saw him come over the bridge on his own feet. So did everybody.', "I don't know what I think yet. Wat's wife was standing next to me.", "Sixty is yours. The other sixty is going on tallow."]
          : ['You put out the lamps.', 'There were two of them at the fence last night. Just sitting there, looking in.', "I don't care what you saved. I won't pay you for it, and I would like you to be somewhere else when it gets dark."],
        do: (t) => { t.raise('aldith-heard'); if (t.has('glass-given')) t.pay(60); else t.raise('cold'); },
      },
      after: {
        say: (t) => [killed(t) ? "Quiet nights. It's what I asked for." : t.has('cold') ? 'I have nothing for you, monk.' : "Wilkin fell asleep on watch again. We're all still here, so I've decided it doesn't matter."],
        ask: [
          { text: 'The five on the road are lit.', if: (t) => t.at('lamps') === 'paid', go: 'five' },
          { text: 'Is that a list?', if: (t) => offered(t, 'list'), go: 'list' },
          { text: "That's all five.", if: (t) => t.at('list') === 'paid', go: 'struck' },
          { text: 'Look after them.' },
        ],
      },
      five: {
        say: (t) => [t.has('cold') ? "You put one lot of lamps out, and you've lit another. I can count. It comes to less than you'd think." : "I walked out to the first one last night, to look. Then I could see the second from there. So I kept walking.", 'Seventy. I had it ready.'],
        do: (t) => { t.pay(70); t.go('lamps', 'done'); },
      },
      list: {
        say: (t) => [t.has('cold') ? "It is. I'd sooner ask anybody else, and I have." : "It is. I've been writing it since spring, and I kept thinking somebody else would find it.", 'We all watched the mere for so long that nobody watched anything else. Five of them. They have had a very good year.', "Don't bring me anything back. I only want the names crossed out."],
        ask: [{ text: "I'll take the list.", do: (t) => t.go('list', 'hunt') }, { text: 'Another day.' }],
      },
      struck: {
        say: ['...', "I didn't think I would ever get this back. I'd stopped leaving room at the bottom.", "A hundred and fifty. And Edda made this. She says the seams are out of the forge, and not to stand near hay."],
        do: (t) => { t.pay(150); t.act('own:robe:ember'); t.go('list', 'done'); },
      },
    },
  },

  osric: {
    start: (t) => {
      const at = t.at('miller');
      if (killed(t)) return 'grave';
      if (healed(t)) return t.has('tam-glass') ? 'happy' : 'thanks';
      return at === 'osric' ? 'lantern' : ['sedge', 'glass', 'ready'].includes(at) ? 'waiting' : 'shut';
    },
    scenes: {
      shut: { say: ["Mill's open. I'm not talking, that's all."], ask: [{ text: 'Is something wrong?', go: 'aunt' }, leave] },
      aunt: { say: ["My son's away. At his aunt's, up in the hills. It's quiet without him.", "That's all it is."] },
      lantern: { say: ["Mill's open. I'm not talking, that's all."], ask: [{ text: "This was at the Drowned Chapel. It has your son's name on it.", go: 'truth' }, leave] },
      truth: {
        say: ['...', 'He found a piece of it in the river. Blue. Wore it under his shirt, and by the time he told me it had grown in.', 'He used to hold that lantern for me when I worked late. Nineteen years old, and he never did like the dark.'],
        then: 'ask',
      },
      ask: {
        say: [], ask: [
          { text: 'And the three on the road?', go: 'three' },
          { text: 'Is there a way to get it out of him?', go: 'way' },
          { text: "He'll be there after dark. I'll be quick.", go: 'quick' },
        ],
      },
      three: { say: ["He goes to lights. He goes to anybody carrying one. I think he only wants to be let in.", "And then he doesn't know his own hands."], then: 'ask' },
      way: { say: ["There's one across the mere. Sedge. Cast iron for the Beacon, before.", "I'd have gone myself, but if the wheel stops, people ask why."], do: (t) => t.go('miller', 'sedge') },
      quick: { say: ["Then don't tell me when.", "There's one across the mere who worked on the Beacon once. Sedge. I'd have asked there first. But I'm his father."], do: (t) => { t.raise('promised-quick'); t.go('miller', 'sedge'); } },
      waiting: { say: ["I've left his light on the step. In case."], ask: [{ text: 'I know what he is now.', go: 'three2' }, leave] },
      three2: { say: ["So do I. I'm asking you to remember what he was."] },
      grave: { say: ["I'd stopped the wheel before you ever got back. I heard it go quiet and I was still surprised."], ask: [{ text: "I'm sorry.", go: 'twenty' }, { text: 'Say nothing.', go: 'nothing' }] },
      twenty: { say: ["He'd have been twenty at Candlemas."] },
      nothing: { say: ['...', "No. There isn't anything, is there."] },
      thanks: {
        say: ["He's asleep. He's been asleep for two days, and he snores. I'd forgotten he snores.", "It came out of him in one piece. I don't want it in the house. You'd know what to do with a thing like that."],
        do: (t) => { t.act('tamglass'); t.go('miller', 'done'); },
      },
      happy: { say: ['Mind the sacks. The lad stacked them. He stacks like his mother did.'], ask: [{ text: 'How is he?', go: 'how' }, leave] },
      how: { say: ["He keeps the lantern by the bed. Lit. I don't say anything about it."] },
    },
  },

  tam: {
    start: () => 'hub',
    scenes: {
      hub: { say: ['I remember lights. I remember thinking, if I could only get near one.'], ask: [{ text: 'Do you remember the people?', go: 'people' }, { text: 'Rest. It will come back or it won\'t.' }] },
      people: { say: ['...Yes.', "Wat's wife came yesterday. She sat down just there. I don't know how she did that."] },
    },
  },

  sedge: {
    start: (t) => (t.at('monk') === 'pane' ? 'found' : t.at('monk') === 'night' ? 'lent' : t.has('averil-dead') && t.has('sedge-pane') ? 'back' : healed(t) || killed(t) ? 'after' : 'hub'),
    scenes: {
      found: { say: ["Put that down. Slowly. On the table, where there's light."], then: 'mine' },
      mine: {
        say: ["That's my hand. I was nineteen, and I thought everybody would look up and see it.", 'Where was it? In her hem. Yes. I did the hem.'],
        ask: [{ text: 'Somebody called her up off her knees.', go: 'called2' }],
      },
      called2: {
        say: ["You can't call a thing that size, any more than you can call a hill. You can only go on answering it until it comes to see who's talking.", "That'll be your monk. Listen to a fire for long enough and you start making the noise yourself. There'll be more ember in her by now than monk."],
        ask: [{ text: 'Can it be called out of her?', go: 'lend' }],
      },
      lend: {
        say: ["Ember goes to ember. But it'll go to the iron that used to hold it sooner than either. And this one's got my name on.", "It would go with her. All of it. I'd not see it again.", "Take it up there after dark, she'll be nothing by day but a dent in the grass. And don't decide now. Decide when you're looking at her."],
        do: (t) => t.go('monk', 'night'),
      },
      lent: { say: ["Still got it? Good. No, I don't want to hold it. Go on, before I do."] },
      back: {
        say: ["You brought it back. So either you didn't need it, or you did.", "It can go on the nail by the door. It'll get the morning.", 'Give me that sword a minute. Whoever set the crystal in it was thinking about dinner at the time.'],
        do: (t) => { t.save.flags.splice(t.save.flags.indexOf('sedge-pane'), 1); t.act('keep:sedge-set'); },
      },
      hub: {
        say: ['You came round by the shore. Most people wade it, and then they complain.'],
        ask: [
          { text: 'Can an ember be called out of somebody?', if: (t) => t.at('miller') === 'sedge', go: 'called' },
          { text: 'Tell me again what I need.', if: (t) => ['glass', 'ready'].includes(t.at('miller')), go: 'again' },
          { text: 'What did you do, before this?', go: 'plates' },
          { text: 'What are those, over the valley?', go: 'ribs' },
          leave,
        ],
      },
      called: {
        say: ['Called, yes. Ember goes to ember. A small one will always leave home for a bigger one off the same fire.', "He'll have to be worn down first, so it's holding on to less. Then put the big one to his chest, and don't let go."],
        ask: [{ text: 'Where would I find a bigger piece?', go: 'well' }],
      },
      well: { say: ["You've drunk from it. It's down the well in Sallowford.", 'The lamps go out, of course. I never said it was a nice answer.'], do: (t) => t.go('miller', 'glass') },
      again: { say: ['The big piece, out of the well. A dark night at the chapel. Wear him down till he kneels, and then do the kind thing before he gets up again.'], then: 'hub' },
      plates: { say: ['I cast plates for the Beacon\'s cage. My name is on one of them, very small, low down on the left.', 'If you ever come across it, I would like it back.'], then: 'hub' },
      ribs: { say: ["Ribs. You're standing in the bottom of a ship, monk.", 'Everybody down here knows it, and nobody brings it up at supper.'], then: 'hub' },
      after: { say: (t) => [t.has('averil-home') ? 'I hear she walked home. Then it went to a better place than a nail.' : healed(t) ? 'It let go, then. It does, if you hold on longer than it does.' : 'I heard. The mere has been very flat ever since.'], ask: [{ text: 'What are those, over the valley?', go: 'ribs' }, leave] },
    },
  },

  edda: {
    start: () => 'hub',
    scenes: {
      hub: {
        say: (t) => [t.has('cold') ? "My forge light comes from that well. Came. It'll cost you more, and you know why." : "If it's sharp, I can make it sharper. If it's broken, I can tell you it's broken."],
        ask: [
          { text: 'Show me what you can do.', do: (t) => t.act('shop:edda') },
          { text: 'About your notice.', if: (t) => t.at('toll') !== 'done' && t.at('toll') !== 'paid', go: 'notice' },
          { text: 'The north road is open.', if: (t) => t.at('toll') === 'paid', go: (t) => (t.has('toll-paid') ? 'half' : 'paid') },
          leave,
        ],
      },
      notice: {
        say: ["Gant and three others. They've shut the old door at the Bulkhead, and they charge for opening it.", "There's a whole ship's worth of iron up at the wreck. Without it I'm a woman with a hot room."],
        do: (t) => { if (!t.at('toll')) t.go('toll', 'gate'); },
      },
      paid: { say: ["Fifty, as I wrote. Wilkin's boy brought the first load down this morning.", "And Gant can come and work the bellows, if he's cold. Tell him that, if you left enough of him to tell."], do: (t) => { t.pay(50); t.go('toll', 'done'); } },
      half: { say: ["You paid him? Then he'll want it from me as well, every load.", "That's twenty-five. It's half open, so it's half the money."], do: (t) => { t.pay(25); t.go('toll', 'done'); } },
    },
  },

  maud: {
    start: () => 'hub',
    scenes: {
      hub: {
        say: (t) => [t.at('reeds') === 'done' ? 'Good picking this week. The herons are back, and they only want fish.' : 'Emberwort, all of it. The orange one. If you find it before I do, two sprigs make a draught.'],
        ask: [
          { text: 'What do you have?', do: (t) => t.act('shop:maud') },
          { text: 'About your basket.', if: (t) => t.at('reeds') !== 'done' && t.at('reeds') !== 'paid', go: 'notice' },
          { text: 'The marsh is safe.', if: (t) => t.at('reeds') === 'paid', go: 'paid' },
          leave,
        ],
      },
      notice: {
        say: ["West side of the mere, past the withies. I thought it was a bank until it stood up.", "It wasn't angry. It was just very much larger than me, and it was walking where I was."],
        do: (t) => { if (!t.at('reeds')) t.go('reeds', 'basket'); },
      },
      paid: { say: ['Oh, well done. Here, eighty, and one of my own flasks. Keep it.', "Poor thing. I don't suppose it asked for the ember either."], do: (t) => { t.pay(80); t.raise('maud-thanks'); t.go('reeds', 'done'); } },
    },
  },

  wilkin: {
    start: () => 'hub',
    scenes: {
      hub: {
        say: (t) => [t.at('teeth') === 'done' ? "This one's called Harness. My wife says that's in poor taste." : 'Turnips. Or, if you go east and come back, turnips and my thanks.'],
        ask: [
          { text: 'About your horse.', if: (t) => t.at('teeth') !== 'done' && t.at('teeth') !== 'paid', go: 'notice' },
          { text: 'The East Road is quiet.', if: (t) => t.at('teeth') === 'paid', go: 'paid' },
          leave,
        ],
      },
      notice: { say: ["Second-best horse. I only have the two. I left the cart where it stood and I ran, and I'm not ashamed of it.", "It's out past the fields, on the rise. You'll know it. It's the one with no horse."], do: (t) => { if (!t.at('teeth')) t.go('teeth', 'cart'); } },
      paid: { say: ["All of them? Even the big one? Sixty. I'd have paid eighty, but you've said yes now."], do: (t) => { t.pay(60); t.go('teeth', 'done'); } },
    },
  },

  bram: {
    start: () => 'hub',
    scenes: {
      hub: {
        say: ["Beds are two coins. The soup's free, because I don't like to charge for it."],
        ask: [
          { text: 'A bed for the night.', bar: (t) => (t.save.coin < 2 ? 'You have no coin' : undefined), do: (t) => { t.pay(-2); t.act('rest:7'); } },
          { text: 'What was Orra the saint of?', if: (t) => offered(t, 'verses'), go: 'orra' },
          { text: 'Read me those verses again.', if: (t) => t.at('verses') === 'three', go: 'verses' },
          { text: 'Lost sheep.', if: (t) => t.at('verses') === 'told', go: 'sheep' },
          { text: 'Heard anything?', go: (t) => ['rumour1', 'rumour2', 'rumour3', 'rumour4'][['wreck', 'glassfall', 'hollowoak', 'listeners'].findIndex((p) => !t.has(`rumour:${p}`))] ?? 'rumour5' },
          leave,
        ],
      },
      orra: { say: ["Nobody knows. That's what's written up on the shrine, more or less.", "But I had a hymn book left here once, against a bill. There's a page in it about her. I've read it to every carter who's come through, and all I ever get is an opinion."], then: 'verses' },
      verses: {
        say: ['"She counted them in where the road gives out, forty, and all of one mind."', '"She washed her feet where the bell went down, and left one lantern behind."', '"She knocked on a door with no house at its back, and went through it to look for the last."', "That's all three. I think it's directions. I've never had the legs to find out."],
        do: (t) => { if (!t.at('verses')) t.go('verses', 'three'); }, then: 'hub',
      },
      sheep: {
        say: ['Sheep. All this time I had her down for something to do with weather.', "And she left it there, up on the wall, for the next one. Well. I'm not going to be the next one. It suits you.", "Here's thirty. It's what the hymn book was worth, and I've been meaning to give it to somebody."],
        do: (t) => { t.pay(30); t.go('verses', 'done'); },
      },
      rumour1: { say: ['Edda swears the wreck on the north road still has a crew. Not alive. Just punctual.'], do: (t) => t.act('rumour:wreck'), then: 'hub' },
      rumour2: { say: ["South-east there's a piece of the Beacon's cage as tall as this inn, standing in a hole it made. People go to warm their hands at it. Something else moved in."], do: (t) => t.act('rumour:glassfall'), then: 'hub' },
      rumour3: { say: ["Joss burns charcoal in the Hagwood, and he won't go west of his own clearing. Ask him about the rock."], do: (t) => t.act('rumour:hollowoak'), then: 'hub' },
      rumour4: { say: ['The Nine Listeners are just stones, by day. Nobody will tell you about by night, and I notice nobody goes.'], do: (t) => t.act('rumour:listeners'), then: 'hub' },
      rumour5: { say: ["You've been everywhere I'd tell you not to go. Have some soup."], then: 'hub' },
    },
  },

  pip: {
    start: () => 'hub',
    scenes: {
      hub: { say: (t) => [t.has('clear:snuffer') ? 'You made the pig run into a house. I saw. I was supposed to be asleep.' : 'Are you a real one?'], ask: [{ text: 'A real what?', if: (t) => !t.has('clear:snuffer'), go: 'sword' }, { text: 'It was a very big pig.', if: (t) => t.has('clear:snuffer'), go: 'pig' }, { text: 'Have you seen the thing in the mere?', go: 'seen' }, { text: 'Very nearly.' }] },
      pig: { say: ["It was the biggest pig there's ever been. It breathes on candles till they go out. It used to stand past the fence and breathe.", 'Do the sword.'], ask: [{ text: 'Do the sword.', go: 'wow' }, { text: 'Not near the washing.' }] },
      sword: { say: ['A monk. Do the sword.'], ask: [{ text: 'Do the sword.', go: 'wow' }, { text: 'Not near the washing.' }] },
      wow: { say: ['...', 'Again.'], do: (t) => t.act('sword') },
      seen: { say: ["It came to the fence once. I had bread, and it didn't want the bread.", 'It was looking at the lamp. I think it was sad. You\'re not allowed to say that here.'], then: 'hub' },
    },
  },

  hale: {
    start: () => 'hub',
    scenes: {
      hub: {
        say: ["Don't mind them. They like to know who's coming."],
        ask: [{ text: 'You saw the thing from the mere?', go: 'apron' }, { text: 'What do the sheep think?', go: 'sheep' }, leave],
      },
      apron: { say: ['Tall as a door, with a light in its chest.', "It was wearing an apron. I left that out when I told the reeve. She was already giving me the look."], then: 'hub' },
      sheep: { say: ["They think it'll rain. They've thought so for eleven years, and some of the time they're right."], then: 'hub' },
    },
  },

  joss: {
    start: () => 'hub',
    scenes: {
      hub: {
        say: ["Keep to the path. The trees don't mind you on the path."],
        ask: [
          { text: 'You look tired.', if: (t) => offered(t, 'fire'), go: 'tired' },
          { text: "I'll sit up with it.", if: (t) => t.at('fire') === 'dusk', bar: (t) => (t.night ? undefined : 'It is the third night that matters. Come after nine'), go: 'watch' },
          { text: 'It held.', if: (t) => t.at('fire') === 'paid', go: 'held' },
          { text: "What's west of here?", go: 'west' }, { text: 'Do you live out here alone?', go: 'alone' }, leave,
        ],
      },
      tired: {
        say: ["It's three nights to make charcoal. You sit by it, and it sulks, and you feed it. If it goes out you've got a very large heap of nothing.", "Twice now they've come out of the wood on the third night, and I've gone up a tree. I'm not proud of the tree.", 'Tonight would be the third.'],
        ask: [{ text: "I'll come after dark.", do: (t) => t.go('fire', 'dusk') }, { text: 'I would have gone up the tree.' }],
      },
      watch: {
        say: ["Those two heaps. When the glow goes down, open the side and give it a log. Don't let it go all the way.", "They'll come from over there. And over there. I'll be close by, thinking about the tree."],
        ask: [{ text: 'Go on, then.', do: (t) => t.act('watch') }, { text: 'Give me a minute.' }],
      },
      held: { say: ["It rang. Did you hear it? You knock on it when it's done, and good charcoal rings.", "Forty-five. And I never went up the tree. I had one foot on it, but I never went up."], do: (t) => { t.pay(45); t.go('fire', 'done'); } },
      west: { say: ["There's an old hound under a rock. She's the size of a calf, and there's a piece of the cage stuck in her side, still hot.", "I've seen her lick it. I don't go west."], do: (t) => t.act('rumour:hollowoak'), then: 'hub' },
      alone: { say: ['Alone. No. Look up at dusk, when the smoke clears.', "There's somebody's lamp up there on the bottom of an isle. I wave. I like to think they've noticed."], then: 'hub' },
    },
  },

  listener: {
    start: (t) => (t.has('averil-met') ? 'again' : 'first'),
    scenes: {
      first: { say: ["Don't step on the quiet part. There. You can stand there.", "You'll be the new one. Did they give you a hat? They never do. You have to buy your own."], then: 'ask' },
      ask: {
        say: [], ask: [
          { text: 'Nan sent me.', go: 'nan' },
          { text: 'What are you listening to?', go: 'what' },
          { text: 'People have died of it, Averil.', go: 'died' },
          { text: 'Put it down, and come home.', go: 'no' },
        ],
      },
      nan: { say: ['Nan. She still puts a lamp out for me. I can hear it burning from here.', 'It wants its wick trimming.'], then: 'ask' },
      what: { say: ["The Beacon. All of it, every ember, wherever it fell. It's still one fire, you know. It doesn't know that it's broken.", "I haven't had the heart to tell it."], then: 'ask' },
      died: { say: ['I know. I hear that as well.', 'I thought, if I kept hold of this end, it would come quietly.'], then: 'ask' },
      no: {
        say: ["If I stop, it stops being a fire. Then it's only coals, in everything, with teeth.", "I'm very tired, and I can't put it down. You would have to make me.", 'I wish you would try.'],
        do: (t) => t.act('averil'),
      },
      again: { say: ['You got up. Oh, good. I listened for it all day.'], ask: [{ text: 'Put it down, Averil.', do: (t) => t.act('averil') }, { text: 'Not yet.' }] },
    },
  },

  averil: {
    start: () => 'hub',
    scenes: {
      hub: {
        say: (t) => [t.at('monk') === 'home' ? "Go and tell Nan. She's pretending she hasn't seen you." : "It's very loud, isn't it? Birds. Nobody warned me about the birds."],
        ask: [
          { text: 'What was it like?', go: 'like' },
          { text: 'You owe somebody for a hat.', go: 'hat' },
          { text: 'Show me how you listen.', if: (t) => !t.has('averil-breath'), go: 'teach' },
          leave,
        ],
      },
      like: { say: ['Like sitting in the next room from a party, for eight months.', "Some of it was lovely. I'd be lying if I said it wasn't."], then: 'hub' },
      hat: { say: ["Four coin. I know. I can't go down there yet. They'll all be so nice about it."], then: 'hub' },
      teach: { say: ['You hold your breath when you do it. Everybody does.', "Don't. That's all there is. It took me six years, and I've just told you standing up."], do: (t) => t.act('keep:averil-breath') },
    },
  },

  gant: {
    start: (t) => (t.has('toll-paid') ? 'open' : 'hub'),
    scenes: {
      hub: {
        say: ["Road's closed. For thirty it's open again."],
        ask: [
          { text: "It's a door. Who put you in charge of it?", go: 'door' },
          { text: "Here's your thirty.", bar: (t) => (t.save.coin < 30 ? `You have ${t.save.coin}` : undefined), go: 'pay' },
          { text: 'Open it, and go home.', bar: (t) => (t.level >= 3 || t.has('clear:eastden') || t.has('clear:reeds') ? undefined : 'They have never heard of you'), go: 'home' },
          { text: "Then I'll open it.", go: 'fight' },
          { text: 'Not today.' },
        ],
      },
      door: { say: ['Nobody. But a door like that, somebody ought to be on one side of it.'], then: 'hub' },
      pay: { say: ['There. See? Works like any other door.'], do: (t) => { t.pay(-30); t.raise('toll-paid'); t.act('gate'); } },
      home: { say: ["You're the one who's been clearing things out. We heard. We hear a lot, sitting here.", "...It's been cold, anyway. Lads. Get your boots."], do: (t) => { t.raise('toll-talked'); t.act('gate'); t.act('tollgone'); } },
      fight: { say: ["I had a feeling. You've got the look of somebody who opens doors."], do: (t) => t.act('tollfight') },
      open: { say: ["Go on through. You've paid."], ask: [{ text: 'Go home, Gant.', bar: (t) => (t.level >= 3 || t.has('clear:eastden') || t.has('clear:reeds') ? undefined : 'They have never heard of you'), go: 'home' }, { text: 'Good day.' }] },
    },
  },

  // ---------- Met on the road

  traveller: {
    start: (t) => (t.meeting === 'held' ? 'held' : t.meeting === 'free' ? 'free' : 'gone'),
    scenes: {
      held: { say: ["Not now! They're right behind you!"] },
      free: { say: ["I had my speech all ready, about how I'd nothing worth taking. They'd heard it.", "Here. It's what I was going to tell them I didn't have."], do: (t) => t.act('road:thanked') },
      gone: { say: ["I'm just getting my breath. You go on."] },
    },
  },
  hurt: {
    start: (t) => (t.meeting === 'hurt' ? 'hurt' : 'better'),
    scenes: {
      hurt: {
        say: ["I'm all right. I'm just going to sit here until I'm not.", "Hounds. I threw them my supper and they weren't interested in supper. You wouldn't have a draught on you?"],
        ask: [
          { text: 'Take one of mine.', bar: (t) => (t.save.draughts < 1 ? 'You have none left' : undefined), do: (t) => t.act('road:healed'), go: 'better' },
          { text: "I can't spare one." },
        ],
      },
      better: { say: ['Oh. That goes all the way down, doesn\'t it.', "I come this way often enough. I'll find you."] },
    },
  },
  friend: {
    start: (t) => (t.meeting === 'owing' ? 'owing' : 'even'),
    scenes: {
      owing: { say: ["There you are. I've been asking after you at both ends of this road.", "That's for the draught, and that's because I sat there an hour first, and four people walked round me."], do: (t) => t.act('road:repaid') },
      even: { say: ['Mind how you go. There are hounds about. I should know.'] },
    },
  },
  pedlar: {
    start: () => 'hub',
    scenes: {
      hub: {
        say: ["If it isn't in the pack, you don't need it. If it is in the pack, you do, and I'd hate to see you go without."],
        ask: [{ text: "What's in the pack?", do: (t) => t.act('shop:pedlar') }, { text: 'Anything on the road?', go: 'road' }, leave],
      },
      road: { say: (t) => [storyOver(t) ? "Bigger than it was. Everything's bigger than it was. I've started walking on the outside of bends." : t.night ? "Me, and I shouldn't be. I got talking." : "Robbers, when it's dry. Hounds, when it's wet. When it's in between, somebody called Pike, who wants to fight everybody and then shake hands."], then: 'hub' },
    },
  },
  pike: {
    start: (t) => (t.meeting === 'won' ? `won${[1, 2, 3].findLast((n) => t.has(`duel:${n}`)) ?? 1}` : t.meeting === 'lost' ? 'lost' : t.has('duel:2') ? 'third' : t.has('duel:1') ? 'second' : 'first'),
    scenes: {
      first: {
        say: ['Rowan Pike. I walk about, and I fight people, and I buy them a drink after. Everybody has to have something.', "You're from the isles. I've never lost to anybody from the isles. I've never met one."],
        ask: [{ text: 'Until somebody yields.', do: (t) => t.act('duel') }, { text: 'What happens if I lose?', go: 'lose' }, { text: 'Not today.' }],
      },
      lose: { say: ['You get up again, and I tell people about it. Nobody dies. It would be a very short hobby.'], then: 'first' },
      second: { say: ["I've been working on something. It starts a good way off, and then it's behind you.", 'I was going to say no hard feelings about last time, but I had some, so I practised.'], ask: [{ text: 'Show me.', do: (t) => t.act('duel') }, { text: 'Not today.' }] },
      third: { say: ["Third time. I've not slept, I've not eaten, and I've worn out a fence post.", "If I lose this one, I'm going to have to admire you, and I don't know how that's done."], ask: [{ text: 'Come on, Pike.', do: (t) => t.act('duel') }, { text: 'Not today.' }] },
      won1: { say: ['Ha! No, wait. Ow. Ha!', "Here's the drink. You'll have to turn it into a drink yourself, I've only got the coin. I'll see you again when I'm better."] },
      won2: { say: ["I had you. I had you, and then you weren't there.", "Same again. I'm going to go away and think about my feet."] },
      won3: { say: ["That's that, then. I've lost three times to the same person. That isn't losing any more, that's lessons.", "Take the ribbon. I tie it on so I'll know which wrist to watch. You were watching it anyway."] },
      lost: { say: ["Got you! Oh, that was good. Up you come. Did you see where I came from? No? That's the whole idea.", 'Find me again. I am always on one road or another.'] },
    },
  },
};

/** What came of it. */
export const ENDINGS: Record<'killed' | 'given' | 'stolen' | 'home' | 'ended', { title: string; lines: string[] }> = {
  killed: {
    title: "The Miller's Son",
    lines: [
      'It went out like any other light, and what was left on the stones was a young man in a mill apron.',
      'The lamps of Sallowford burned all winter, and nothing came past the fence.',
      "Penn's Mill did not turn again that year. People said the bread was not the same, and left it at that.",
    ],
  },
  given: {
    title: "The Miller's Son",
    lines: [
      'It was a long time letting go. Then there was a young man lying in the shallows, and he asked whether it was morning.',
      'The lamps went out, and Sallowford sat up with tallow and took it in turns.',
      "Tam Penn took his turn with the rest. He asked for the dark end of the fence, and after a while people let him have it.",
    ],
  },
  stolen: {
    title: "The Miller's Son",
    lines: [
      'It was a long time letting go. Then there was a young man lying in the shallows, and he asked whether it was morning.',
      'In Sallowford every lamp had gone out at once, and nobody knew why until they looked down the well.',
      'Things sit at the fence now, after dark, looking in. The mill turns all day. You can hear it from the houses that no longer buy flour there.',
    ],
  },
  home: {
    title: 'The Last Monk',
    lines: [
      "It went the way water goes downhill. When it was over there was nothing left in your hand, not even Sedge's name.",
      'She slept by the Ladder for four days. Nan sat with her, and the hart stood over the two of them and would not be moved.',
      'On the first clear night nobody called, and nothing answered. It was only a fire, all over the valley, burning down where it fell.',
    ],
  },
  ended: {
    title: 'The Last Monk',
    lines: [
      'She thanked you, which was the worst part. Then it was quiet, the way a mill is quiet.',
      'You buried her between the fifth stone and the sixth, facing the same way as they do, and put the hat on top.',
      'The hart went up there by itself the next evening, and stood until it was too dark to see it. Nobody whistled.',
    ],
  },
};

/** What it does when it's down, and what you can do about it. */
export const KNEELING: Scene = {
  say: ['It folds down on its knees in the water. The light in its chest is loose, and blue, and about the size of a hand.'],
  ask: [
    { text: 'Hold the ember from the well to its chest.', if: (t) => t.has('well-glass'), do: (t) => t.act('heal') },
    { text: 'End it.', do: (t) => t.act('end') },
    { text: 'Lower your blade and step back.', do: (t) => t.act('spare') },
  ],
};

/** The same place in the last monk's story. */
export const AVERIL_KNEELING: Scene = {
  say: ['She goes down on her knees, in the two places where the grass is worn.', 'Quickly. I can hear myself. It won\'t last.'],
  ask: [
    { text: "Hold Sedge's plate to her, and don't let go.", if: (t) => t.has('sedge-pane'), do: (t) => t.act('bring') },
    { text: 'End it.', do: (t) => t.act('finish') },
  ],
};
