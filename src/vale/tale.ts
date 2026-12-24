import type { Dress } from '../shared/protocol';
import { Hue } from '../solo/isles';
import { BASKET, CART, EAST_CART, KNEELER, LISTENERS, SHALLOWS, SOUTH_GATE, type Spot } from './places';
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

export type QuestId = 'miller' | 'monk' | 'teeth' | 'toll' | 'reeds';
export interface Stage { goal: string; at?: Spot | ((t: Tale) => Spot | undefined); note: string }
export interface Quest { name: string; kind: 'story' | 'notice'; stages: Record<string, Stage>; ends: readonly string[] }

const ALDITH: Spot = [55, 42];
const CHAPEL: Spot = [-226, 146];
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
};
export const QUEST_IDS = Object.keys(QUESTS) as QuestId[];
export const STAGES = Object.fromEntries(QUEST_IDS.map((q) => [q, Object.keys(QUESTS[q].stages)])) as Record<QuestId, string[]>;

export interface Notice { quest: QuestId; text: string; by: string; coin: number }
export const NOTICES: Notice[] = [
  { quest: 'teeth', coin: 60, by: 'Wilkin, carter. Ask at the stall', text: 'Something on the East Road took my second-best horse, and ate the harness as well. Sixty to whoever makes it stop.' },
  { quest: 'toll', coin: 50, by: 'E. Voss, at the smithy', text: 'The old door on the north road is shut and four men are sitting behind it. I need iron. Fifty, and I will sharpen whatever you did it with.' },
  { quest: 'reeds', coin: 80, by: 'Maud Thistle, by the well', text: 'Would whoever goes past the withies in the west marsh please not. There is a very big animal and it has my basket. Eighty, and you may keep the basket.' },
];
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
];
/** What the monk makes of it all once every clue at a spot has been seen. */
export const CONCLUSIONS: Record<string, { to: string; think: string }> = {
  'miller:cart': { to: 'trail', think: 'It went west along the water, shedding cinders. If I listen, they will answer.' },
  'miller:chapel': { to: 'osric', think: 'The miller told the reeve his son was staying with an aunt.' },
  'monk:stones': { to: 'trail', think: 'Something comes up here to her at night. The prints are as deep as a cart sinks. South, by the sound of it.' },
  'teeth:cart': { to: 'trail', think: 'They went south off the road. I can hear where.' },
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
}
const healed = (t: Tale) => t.has('tam-home');
const killed = (t: Tale) => t.has('tam-dead');
export const VILLAGERS: Villager[] = [
  { id: 'nan', name: 'Nan Tallow', color: Hue.amber, look: 1, robe: 0x6d7f96, day: [124, 229, 0.5], sleeps: false, r: 4.6 },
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
  { id: 'averil', name: 'Averil', color: Hue.amethyst, look: 8, robe: 0x8f8aa6, day: [130.6, 226.4, -0.5], sleeps: false, r: 4.2, if: (t) => t.has('averil-home') },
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
          { text: 'What happened to the last monk?', if: (t) => !t.at('monk'), go: 'last' },
          { text: "What's over at Cinderfall?", if: (t) => t.at('monk') === 'saint', go: 'fall' },
          { text: 'I was only passing.' },
        ],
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
        ask: [{ text: 'Look after them.' }],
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
          { text: 'Heard anything?', go: (t) => ['rumour1', 'rumour2', 'rumour3', 'rumour4'][['wreck', 'glassfall', 'hollowoak', 'listeners'].findIndex((p) => !t.has(`rumour:${p}`))] ?? 'rumour5' },
          leave,
        ],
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
        ask: [{ text: "What's west of here?", go: 'west' }, { text: 'Do you live out here alone?', go: 'alone' }, leave],
      },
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
