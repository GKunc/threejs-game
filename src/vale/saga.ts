import * as C from '../shared/config';
import { distanceTo } from '../shared/land';
import { Action, BLOWS, Key, type PlayerState, Trait, isAlive, isGalloping, setAction } from '../shared/player';
import type { Room, Script } from '../shared/room';
import { type GameEvent, NEUTRAL } from '../shared/world';
import { Hue } from '../solo/isles';
import { MOVES, type Move, type Progress, buildOf, hasDone, knowsMove, levelOf, owns, pointsOf, record } from '../solo/progress';
import { HILTS, ROBES } from '../solo/outfit';
import type { Status } from '../solo/scenario';
import { AVERIL, BEASTS, Beast, type BeastKind, type DuelSort, DUELLISTS, Duellist, styled } from './beasts';
import { ECHO_GROUND, ECHOES, type Echo, HUNTS, STONES, echoCoin, echoOf, isEcho } from './hunts';
import { Ride, Watch } from './jobs';
import { Folk, Guard, LAIRS, LEFT, type Lair, type Sort, isNight, lairOf, turnTo } from './lairs';
import { GATE, LADDER, type Vale, curve } from './land';
import { patchesFrom } from './patches';
import { CHESTS, HEARTHS, LISTENERS, ORRA_STONE, type Place, type Spot, TRAILS, WAYSIDE, placeOf } from './places';
import { Roads } from './roads';
import { CHEST_FLAG, DRAUGHT_HEAL, DRAUGHT_HERBS, GEAR, type Gear, KEEPSAKES, type Keepsake, SPRIG_PRICE, VALE_WORTH, type ValeSave, WARES, type Ware, chestOf, maxDraughts } from './state';
import {
  AVERIL_KNEELING, CLUES, CONCLUSIONS, type Choice, type Clue, ENDINGS, KNEELING, OFFERS, QUESTS, QUEST_IDS, type QuestId, type Scene, TALK, TRAIL_ENDS, type Tale,
  VILLAGERS, type Villager, huntsLeft, lampsLeft, lettersLeft, nightsAreSafer, offered, storyOver,
} from './tale';

/** News for the screen, in the order it happened. */
export type ValeNote =
  | { kind: 'place'; place: Place; xp: number }
  | { kind: 'quest'; name: string; news: 'new' | 'next' | 'done'; goal: string; xp: number }
  | { kind: 'coin'; n: number }
  | { kind: 'herb'; x: number; y: number; z: number; n: number }
  | { kind: 'chest'; id: string; coin: number; herbs: number }
  | { kind: 'think'; text: string }
  | { kind: 'clue'; x: number; y: number; z: number }
  | { kind: 'hearth'; name: string; first: boolean }
  | { kind: 'whistle' } | { kind: 'mounted'; on: boolean } | { kind: 'drink' }
  | { kind: 'brewed'; n: number }
  | { kind: 'bought'; gear: Gear }
  | { kind: 'roused'; x: number; y: number; z: number; beast: boolean }
  | { kind: 'cleared'; xp: number }
  /** One of the great ones gets up, changes how it fights, and falls. */
  | { kind: 'boss'; who: Sort; name: string; title: string; x: number; y: number; z: number }
  | { kind: 'phase'; who: Sort; phase: number; says: string; x: number; y: number; z: number }
  | { kind: 'beaten'; name: string; xp: number }
  | { kind: 'keepsake'; name: string; does: string }
  | { kind: 'crash'; x: number; y: number; z: number }
  /** Something came down, or went off along a line. */
  | { kind: 'burst'; how: 'coal' | 'body' | 'song'; x: number; y: number; z: number; hue: number; r: number }
  | { kind: 'sing'; x: number; y: number; z: number; note: number }
  | { kind: 'level'; points: number }
  | { kind: 'woke'; yaw: number }
  | { kind: 'gate'; x: number; y: number; z: number }
  | { kind: 'lamps' }
  | { kind: 'ember'; x: number; y: number; z: number }
  | { kind: 'ending'; title: string; lines: string[] }
  | { kind: 'shop'; who: Shop } | { kind: 'board' } | { kind: 'ferry' }
  /** Something settled that nobody had asked for. */
  | { kind: 'did'; text: string; xp: number }
  | { kind: 'fed'; x: number; y: number; z: number }
  | { kind: 'letter'; name: string }
  | { kind: 'lit'; x: number; y: number; z: number; left: number }
  /** A blade or a robe, theirs from now on. */
  | { kind: 'owned'; name: string; text: string }
  | { kind: 'refused'; text: string }
  | { kind: 'tip'; text: string };

export type Shop = 'edda' | 'maud' | 'pedlar';

export interface Talk {
  name: string;
  /** Where to look: whoever is speaking, or nobody. */
  id: number;
  line: string;
  /** Empty while there's more to be said. */
  choices: Array<{ text: string; bar?: string }>;
}
export interface Prompt { text: string; act: () => void }
export interface Hart { x: number; y: number; z: number; yaw: number; speed: number; state: 'none' | 'stand' | 'come' | 'ridden' }
export interface Trace { x: number; y: number; z: number; yaw: number; hue: number }

/** What's about to happen to a piece of ground. Each has a `mark` of its own, so that the screen can follow it. */
export type Hazard = { mark: number; by: number; damage: number; hue: number } & (
  /** A ring going outwards. It passes under anybody in the air. */
  | { kind: 'wave'; x: number; y: number; z: number; r: number; most: number; hit: boolean }
  /** Somewhere not to be standing when `left` runs out. */
  | { kind: 'spot'; x: number; y: number; z: number; r: number; left: number; of: number; falls: boolean }
  | { kind: 'line'; ax: number; az: number; bx: number; bz: number; y: number; half: number; left: number; of: number }
);

/** Down here nobody waits to be shown how to get out of the way, or how to jump twice. */
const GIVEN: readonly Move[] = ['dash', 'leap'];
/** Game hours in one second of play: a day is twenty minutes. */
const PACE = 24 / (20 * 60);
const NEAR = 74;
const FAR = 92;
const LAIR_NEAR = 105;
const LAIR_FAR = 130;
const DOWN_TICKS = 85;

/** The Undervale as it happens. */
export class Saga implements Script, Tale {
  readonly status: Status = { line: '' };
  readonly hart: Hart = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, state: 'none' };
  /** Set by whoever holds the key: the monk stands still inside and listens for embers. */
  listening = false;
  talk?: Talk;
  prompt?: Prompt;
  /** Stops the clock, and everybody's quarrel with you, while something is being read. */
  busy = false;
  private notes: ValeNote[] = [];
  private room!: Room;
  private me = 0;
  tick = 0;
  private downAt = 0;
  private lastTrouble = -999;
  private healing = 0;
  private striding = false;
  private readonly folk = new Map<string, Folk>();
  readonly lairs: Lair[] = LAIRS.map(lairOf);
  readonly roads: Roads;
  readonly watch = new Watch(this);
  readonly ride = new Ride(this);
  private speaker?: Villager;
  private script?: { scenes: Record<string, Scene>; scene: Scene; lines: string[]; at: number };
  private prowlIn = 60 * C.TICK_RATE;
  private kneeling = 0;
  private thingGone = false;
  private readonly tips = new Set<string>();
  readonly trails: Record<string, Trace[]>;
  readonly hazards: Hazard[] = [];
  private marks = 0;
  /** The Listeners singing: who is making them, how many verses are left, and how long until the next. */
  private song?: { by: number; verses: number; wait: number };
  private refrain = 0;

  constructor(readonly land: Vale, readonly progress: Progress, readonly save: ValeSave) {
    land.boom.gone = this.has('gate-open');
    this.roads = new Roads(this);
    const hues: Record<string, number> = { mere: Hue.sapphire, east: Hue.ruby, reeds: Hue.emerald, saint: Hue.amethyst };
    this.trails = Object.fromEntries(Object.entries(TRAILS).map(([id, line]) => [id, prints(land, line, hues[id])]));
  }

  // ---------- What conversations may ask

  get night() { return isNight(this.save.hour); }
  get level() { return levelOf(this.progress); }
  has(flag: string) { return this.save.flags.includes(flag); }
  raise(flag: string) { if (!this.has(flag)) this.save.flags.push(flag); }
  lower(flag: string) {
    const i = this.save.flags.indexOf(flag);
    if (i >= 0) this.save.flags.splice(i, 1);
  }
  get meeting() { return this.roads.stage; }
  owns(what: string) {
    const [kind, id] = what.split(':') as ['blade' | 'robe', string];
    return owns(this.progress, kind, id);
  }
  /** Something to wear or to fight with, on the isles as well as here. */
  own(what: string) {
    if (this.owns(what)) return;
    this.progress.found.push(what);
    const [kind, id] = what.split(':');
    const thing = [...(kind === 'blade' ? HILTS : ROBES)].find((x) => x.id === id)!;
    this.notes.push({ kind: 'owned', name: thing.name, text: thing.text });
  }
  tell(note: ValeNote) { this.notes.push(note); }
  /** What something is worth the first time. After that it's its own reward. */
  worth(id: string) {
    const w = VALE_WORTH.find(([x]) => x === id);
    return w && !hasDone(this.progress, id) ? this.earn(id, w[1]) : 0;
  }
  at(quest: QuestId) { return this.save.quests[quest] ?? ''; }

  go(quest: QuestId, stage: string) {
    const was = this.at(quest);
    if (was === stage) return;
    this.save.quests[quest] = stage;
    const { name, stages, ends } = QUESTS[quest];
    const over = ends.includes(stage);
    let xp = 0;
    if (over) {
      xp = VALE_WORTH.find(([id]) => id === `quest:${quest}`)![1];
      xp = this.earn(`quest:${quest}`, xp);
    }
    this.notes.push({ kind: 'quest', name, news: over ? 'done' : was ? 'next' : 'new', goal: stages[stage].goal, xp });
    if (over) {
      if (this.save.tracked === quest) this.save.tracked = QUEST_IDS.find((q) => this.at(q) && !QUESTS[q].ends.includes(this.at(q))) ?? '';
    } else if (!was || !this.save.tracked) this.save.tracked = quest;
    // Whatever's already been dealt with doesn't have to be dealt with again.
    if (quest === 'teeth' && stage === 'cart' && this.has('clear:eastden')) this.go('teeth', 'paid');
    if (quest === 'reeds' && stage === 'basket' && this.has('clear:reeds')) this.go('reeds', 'paid');
    if (quest === 'toll' && stage === 'gate' && this.has('gate-open')) this.go('toll', 'paid');
    if (quest === 'miller' && over) this.sendWord();
  }

  /** Once the miller's son is settled, one way or the other, Nan has something to say. */
  private sendWord() {
    if (this.at('monk')) return;
    this.notes.push({ kind: 'think', text: 'Word from Nan Tallow, up at the Ladder. Somebody has been whistling for the hart, and it was not me.' });
    this.go('monk', 'nan');
  }

  pay(coin: number) {
    this.save.coin = Math.max(0, this.save.coin + coin);
    this.notes.push({ kind: 'coin', n: coin });
  }

  act(what: string) {
    const [verb, id = ''] = what.split(':');
    if (verb === 'hart') this.giveHart();
    else if (verb === 'ferry') this.notes.push({ kind: 'ferry' });
    else if (verb === 'shop') {
      this.notes.push({ kind: 'shop', who: id as Shop });
      if (id === 'pedlar') this.roads.act('met');
    } else if (verb === 'own') this.own(what.slice(4));
    else if (verb === 'letters') this.ride.begin();
    else if (verb === 'watch') this.watch.begin();
    else if (verb === 'road') this.roads.act(id);
    else if (verb === 'duel') {
      this.endTalk();
      this.roads.duel();
    } else if (verb === 'echo') this.callUp(id);
    else if (verb === 'rest') this.rest(Number(id));
    else if (verb === 'rumour') {
      this.raise(`rumour:${id}`);
      const p = placeOf(id);
      this.light(p.x, p.z, 40);
    } else if (verb === 'wellglass') this.takeEmber();
    else if (verb === 'tamglass') {
      this.keep('tam-glass');
      this.notes.push({ kind: 'ember', x: this.player.x, y: this.player.y + 1.2, z: this.player.z });
    } else if (verb === 'gate') this.openGate();
    else if (verb === 'tollgone') this.raise('toll-over');
    else if (verb === 'tollfight') {
      this.raise('toll-fight');
      this.raise('toll-over');
    } else if (verb === 'averil') this.meetAveril();
    else if (verb === 'bring' || verb === 'finish') this.settleAveril(verb);
    else if (verb === 'keep') this.keep(id as Keepsake);
    else if (verb === 'heal' || verb === 'end' || verb === 'spare') this.settleThing(verb);
  }

  // ---------- Running

  begin(room: Room, me: number) {
    this.room = room;
    this.me = me;
    if (!this.at('miller')) this.go('miller', 'nan');
    if (this.save.at) this.wakeAt(this.save.at);
    else {
      this.stand(127, 236, 0.62);
      this.light(128, 234, 60);
    }
    if (this.has('hart')) this.parkHart();
    // Neither of these can be picked up where it was left.
    if (this.at('letters') === 'ride') this.ride.end('late');
    if (this.at('fire') === 'watch') this.save.quests.fire = 'dusk';
    // Somebody who finished before there was any more to it.
    if (this.at('miller') === 'done') this.sendWord();
  }

  takeNotes() {
    const taken = this.notes;
    this.notes = [];
    return taken;
  }

  get moves() { return (Object.keys(MOVES) as Move[]).filter((m) => GIVEN.includes(m) || knowsMove(this.progress, m)); }
  get spot() { return this.player; }
  get riding() { return this.hart.state === 'ridden'; }
  get fighting() { return this.lairs.some((l) => l.awake); }
  /** The one on its knees, waiting for you to make up your mind. */
  get kneeler() { return this.kneeling; }
  get lampsLit() { return !this.has('lamps-out'); }
  /** Nobody is calling the embers any more. */
  get quiet() { return ['home', 'ended', 'done'].includes(this.at('monk')); }
  /** How a creature feels, for whoever has to draw it. */
  moodOf(id: number): Mood {
    for (const l of this.lairs) {
      const b = l.foes.get(id);
      if (b instanceof Duellist) return { awake: b.awake, phase: b.phase, ready: b.ready && (b.ready.key === Key.SpecialA ? 'whirl' : 'flash'), singing: !!this.song };
      if (b) return { awake: b.awake, phase: b instanceof Guard ? 0 : b.phase };
    }
    return CALM;
  }
  /** 1 while somebody has put the lights out. */
  get gloom() {
    for (const l of this.lairs) if (l.awake) for (const b of l.foes.values()) if (b instanceof Beast && b.kind === 'lantern' && b.phase > 0 && !b.still) return 1;
    return this.song ? 0.6 : 0;
  }
  /** Somebody who can't get up by themselves. */
  isDown(id: number) { return id === this.kneeling || this.roads.guests.some((g) => g.hurt && this.idOf(g.id) === id); }
  /** Everybody the place can see, by who they are, for anything that has to find them on the screen. */
  idOf(villager: string) { return this.folk.get(villager)?.id ?? 0; }

  step(events: GameEvent[]) {
    this.tick++;
    const p = this.player;
    for (const e of events) {
      if ((e[0] === 'hit' || e[0] === 'glance') && (e[1] === this.me || e[2] === this.me)) this.lastTrouble = this.tick;
      if (e[0] === 'glance' && e[2] === this.me) this.tip('front', "Its face is all slag, and nothing gets through that. Get round the side of it, or let it charge into something that won't move.");
      if (e[0] === 'hit' && e[1] === this.me && this.riding) this.dismount();
      if (e[0] === 'kill' && e[1] === this.me) this.downAt = this.tick;
    }
    const still = this.busy || !!this.talk;
    if (still) p.shield = Math.max(p.shield, 12);
    else this.save.hour += PACE * C.DT;
    if (this.save.hour >= 24) {
      this.save.hour -= 24;
      this.save.day++;
    }
    if (this.tick % 10 === 1) {
      this.streamFolk(p);
      this.streamLairs(p);
    }
    this.runLairs(p, events);
    if (!still) {
      this.runHazards(p);
      this.watch.step(p);
    }
    this.runHart(p);
    if (!isAlive(p)) {
      this.prompt = undefined;
      this.endTalk();
      if (this.downAt && this.tick - this.downAt > DOWN_TICKS) this.wakeAfterDefeat();
      this.show();
      return;
    }
    if (this.healing > 0) {
      this.healing--;
      p.hp = Math.min(p.maxHp, p.hp + DRAUGHT_HEAL / 36);
    }
    if (this.save.gear.tack && isGalloping(p)) p.focus = Math.min(C.MAX_FOCUS, p.focus + 5 * C.DT);
    if (this.has('averil-breath') && this.fighting) p.focus = Math.min(C.MAX_FOCUS, p.focus + 5 * C.DT);
    if (this.riding && p.prevKeys & (Key.Attack | Key.Guard)) this.dismount();
    if (this.tick % 6 === 0) {
      this.explore(p);
      this.hearken(p);
      if (!still && !this.fighting && this.offers.some((o) => Math.hypot(o.at[0] - p.x, o.at[1] - p.z) < 60)) this.tip('offer', 'A hollow diamond on the round map is somebody with work for you.');
    }
    this.follow(p);
    if (this.tick % 3 === 0) this.prompt = still ? undefined : this.lookFor(p);
    this.waitForNight(p);
    if (!still) {
      this.ride.step(p);
      this.roads.step(p);
      this.prowl(p);
    }
    this.ease();
    this.show();
  }

  // ---------- Finding things

  private explore(p: PlayerState) {
    this.light(p.x, p.z);
    const place = this.land.placeAt(p.x, p.z);
    if (place && !hasDone(this.progress, `vale:${place.id}`)) this.notes.push({ kind: 'place', place, xp: this.earn(`vale:${place.id}`, place.xp) });
    for (const h of this.land.herbs) {
      if (Math.hypot(h.x - p.x, h.z - p.z) > (this.riding ? 2.4 : 1.5) || Math.abs(h.y - p.y) > 2 || this.picked(h.id)) continue;
      this.save.flags.push(`herb:${h.id}:${this.save.day}`);
      this.save.herbs++;
      this.notes.push({ kind: 'herb', x: h.x, y: h.y + 0.4, z: h.z, n: this.save.herbs });
      this.tip('herbs', `Emberwort. ${DRAUGHT_HERBS} sprigs make a draught when you rest by a fire.`);
    }
    for (const h of HEARTHS) {
      if (this.save.at !== h.id && Math.hypot(h.x - p.x, h.z - p.z) < 5) {
        const first = !this.save.hearths.includes(h.id);
        if (first) this.save.hearths.push(h.id);
        this.save.at = h.id;
        this.notes.push({ kind: 'hearth', name: h.name, first });
      }
    }
  }

  /** Herbs grow back in three days. */
  picked(id: string) {
    const flag = this.save.flags.find((f) => f.startsWith(`herb:${id}:`));
    if (!flag) return false;
    if (this.save.day - Number(flag.split(':')[2]) < 3) return true;
    this.save.flags.splice(this.save.flags.indexOf(flag), 1);
    return false;
  }

  private light(x: number, z: number, reach?: number) {
    for (const i of patchesFrom(x, z, reach)) if (!this.save.seen.includes(i)) this.save.seen.push(i);
  }

  /** The clues that matter now. */
  get clues(): Array<Clue & { found: boolean; ground: number }> {
    return CLUES.filter((c) => this.at(c.quest) === c.stage).map((c) => ({ ...c, found: this.has(`clue:${c.id}`), ground: this.land.floor(c.x, c.z) }));
  }

  /** The tracks that matter now, if there are any. */
  get trail(): Trace[] {
    const quest = QUEST_IDS.find((q) => this.at(q) === 'trail' && (q === this.save.tracked || !this.trailOf(this.save.tracked)));
    return quest ? this.trails[TRAIL_ENDS[quest]!.trail] : [];
  }
  private trailOf(quest: string) { return this.save.quests[quest] === 'trail' ? TRAIL_ENDS[quest as QuestId] : undefined; }

  private follow(p: PlayerState) {
    for (const q of QUEST_IDS) {
      if (this.at(q) !== 'trail') continue;
      const { trail, to } = TRAIL_ENDS[q]!;
      const line = TRAILS[trail];
      const end = line[line.length - 1];
      if (Math.hypot(end[0] - p.x, end[1] - p.z) < 13) this.go(q, to);
    }
    if (this.at('teeth') === 'cart' && this.has('clear:eastden')) this.go('teeth', 'paid');
  }

  private examine(c: Clue) {
    this.raise(`clue:${c.id}`);
    this.notes.push({ kind: 'clue', x: c.x, y: this.land.floor(c.x, c.z) + c.y, z: c.z }, { kind: 'think', text: c.think });
    if (CLUES.some((o) => o.quest === c.quest && o.stage === c.stage && !this.has(`clue:${o.id}`))) return;
    if (c.id === 'beam') this.own('blade:crook');
    const end = CONCLUSIONS[`${c.quest}:${c.stage}`];
    this.notes.push({ kind: 'think', text: end.think });
    this.go(c.quest, end.to);
    if (end.to === 'trail') this.tip('listen', 'Hold {listen} to listen. Cinders dropped along the way will light up.');
  }

  private lookFor(p: PlayerState): Prompt | undefined {
    if (this.riding) return undefined;
    const gap = (o: { x: number; z: number }) => Math.hypot(o.x - p.x, o.z - p.z);
    const near = <T extends { x: number; z: number }>(list: T[], r: number) => list.filter((o) => gap(o) < r).sort((a, b) => gap(a) - gap(b))[0];
    const clue = near(this.clues.filter((c) => !c.found), 2.1);
    if (clue) return { text: 'Look closer', act: () => this.examine(clue) };
    const heap = this.watch.near(p);
    if (heap) return { text: 'Feed the fire', act: () => this.watch.feed(heap) };
    if (this.fighting) return undefined;
    const lamp = this.at('lamps') === 'light' ? near(lampsLeft(this), 2.6) : undefined;
    if (lamp) return { text: 'Light the lamp', act: () => this.kindle(lamp) };
    if (this.has('orra-heard') && !this.owns('robe:pilgrim') && gap(ORRA_STONE) < 2.6) return { text: 'Lift the loose stone', act: () => this.own('robe:pilgrim') };
    const chest = near(CHESTS.filter((c) => !this.has(CHEST_FLAG(c.id))), 2.3);
    if (chest) return { text: 'Open the chest', act: () => this.open(chest.id) };
    let best: Villager | undefined;
    for (const f of this.folk.values()) {
      const b = this.world.players.get(f.id)!;
      if (gap(b) < Math.min(3.4, f.who.r) && Math.abs(b.y - p.y) < 2 && (!best || gap(b) < gap(this.world.players.get(this.folk.get(best.id)!.id)!))) best = f.who;
    }
    if (best) return { text: `Talk to ${best.name}`, act: () => this.speak(best!) };
    if (gap({ x: 51.5, z: 31.5 }) < 2.9) return { text: 'Read the board', act: () => this.notes.push({ kind: 'board' }) };
    if (this.at('miller') === 'glass' && gap({ x: 58, z: 38 }) < 3.2) return { text: 'Take the ember out of the well', act: () => this.steal() };
    if (storyOver(this) && this.night && gap(LISTENERS) < 3) return { text: 'Listen to the stones', act: () => this.askStones() };
    const hearth = this.watch.on ? undefined : near(HEARTHS, 3);
    if (hearth) return { text: 'Sit by the fire', act: () => this.sit() };
    if (gap(LADDER) < 5.5) return { text: 'Call the ferry', act: () => this.notes.push({ kind: 'ferry' }) };
    if (this.hart.state === 'stand' && gap(this.hart) < 3) return { text: 'Ride', act: () => this.mount() };
    return undefined;
  }

  /** Lamps on the open road only stay lit if you're there for what comes to put them out. */
  private kindle(l: (typeof WAYSIDE)[number]) {
    if (!this.night) {
      this.notes.push({ kind: 'think', text: 'No use by day. Something would only put it out again tonight, and I would not be here.' });
      return;
    }
    this.raise(`lit:${l.id}`);
    const left = lampsLeft(this).length;
    this.notes.push({ kind: 'lit', x: l.x, y: this.land.heightAt(l.x, l.z) + 2.6, z: l.z, left });
    if (!left) this.go('lamps', 'paid');
  }

  /** There's something behind Saint Orra for whoever stops to listen, and nothing at all for anybody else. */
  private hearken(p: PlayerState) {
    if (this.owns('robe:pilgrim') || Math.hypot(p.x - ORRA_STONE.x, p.z - ORRA_STONE.z) > 13) return;
    if (!this.has('orra-hum')) {
      this.raise('orra-hum');
      this.notes.push({ kind: 'think', text: 'Something here is humming, just on the edge of hearing.' });
    }
    if (!this.listening || this.has('orra-heard')) return;
    this.raise('orra-heard');
    this.notes.push({ kind: 'think', text: 'It comes from behind the wall, low down. One of those stones is loose.' });
  }

  private open(id: string) {
    const c = chestOf(id);
    this.raise(CHEST_FLAG(id));
    this.save.coin += c.coin;
    this.save.herbs += c.herbs;
    this.notes.push({ kind: 'chest', id, coin: c.coin, herbs: c.herbs });
  }

  private steal() {
    if (!this.night) {
      this.notes.push({ kind: 'think', text: 'Not with half the village watching. Tonight, when they are asleep. Or I could ask Aldith.' });
      return;
    }
    this.takeEmber();
  }

  private takeEmber() {
    this.raise('well-glass');
    this.raise('lamps-out');
    this.notes.push({ kind: 'lamps' }, { kind: 'ember', x: 58, y: this.land.heightAt(58, 38) + 1.4, z: 38 });
    this.go('miller', 'snuffer');
    // It has been standing out there for years, waiting for exactly this.
    const l = this.lairs.find((o) => o.spec.id === 'snuffer')!;
    if (!l.foes.size) this.fill(l);
    this.rouse(l);
  }

  private openGate() {
    this.raise('gate-open');
    this.land.boom.gone = true;
    this.notes.push({ kind: 'gate', x: GATE.x, y: this.land.heightAt(GATE.x, GATE.z) + 1.5, z: GATE.z });
    this.go('toll', 'paid');
  }

  // ---------- Talking

  /** Says something to you before you've said anything to them. */
  greet(id: string) {
    this.streamFolk(this.player);
    const f = this.folk.get(id);
    if (f) this.speak(f.who);
  }
  sendOff(id: string) {
    const f = this.folk.get(id);
    if (f) this.dismiss(id, f);
  }

  private speak(who: Villager) {
    const { start, scenes } = TALK[who.id];
    this.speaker = who;
    this.folk.get(who.id)!.busy = true;
    this.play(scenes, start(this));
  }

  private play(scenes: Record<string, Scene>, id: string) {
    const scene = scenes[id];
    const lines = typeof scene.say === 'function' ? scene.say(this) : scene.say;
    this.script = { scenes, scene, lines, at: 0 };
    this.prompt = undefined;
    if (!lines.length) this.showLine(this.talk?.line ?? '', true);
    else this.showLine(lines[0], lines.length === 1);
  }

  private showLine(line: string, last: boolean) {
    const { scene } = this.script!;
    const choices = last ? this.options(scene).map((c) => ({ text: c.text, bar: c.bar?.(this) })) : [];
    this.talk = { name: this.speaker?.name ?? '', id: this.speaker ? this.folk.get(this.speaker.id)?.id ?? 0 : this.kneeling, line, choices };
  }

  private options(scene: Scene) { return (scene.ask ?? []).filter((c) => !c.if || c.if(this)); }

  /** On to the next line, or whatever comes after the last one. */
  next() {
    const s = this.script;
    if (!s || !this.talk || this.talk.choices.length) return;
    if (s.at < s.lines.length - 1) {
      s.at++;
      this.showLine(s.lines[s.at], s.at === s.lines.length - 1);
      return;
    }
    const { scene, scenes } = s;
    scene.do?.(this);
    if (this.script !== s) return;
    if (scene.then) this.play(scenes, scene.then);
    else this.endTalk();
  }

  pick(i: number) {
    const s = this.script;
    const choice: Choice | undefined = s && this.talk?.choices.length ? this.options(s.scene)[i] : undefined;
    if (!s || !choice || choice.bar?.(this)) return;
    s.scene.do?.(this);
    choice.do?.(this);
    if (this.script !== s) return;
    const go = typeof choice.go === 'function' ? choice.go(this) : choice.go;
    if (go) this.play(s.scenes, go);
    else this.endTalk();
  }

  /** Walks away, unless there's something that has to be answered. */
  leave() { if (!this.kneeling) this.endTalk(); }

  private endTalk() {
    if (this.speaker) {
      const f = this.folk.get(this.speaker.id);
      if (f) f.busy = false;
    }
    this.speaker = undefined;
    this.script = undefined;
    this.talk = undefined;
  }

  private sit() {
    const until = (text: string, hour: number): Choice => ({ text, do: () => this.rest(hour) });
    this.speaker = undefined;
    this.play({ fire: { say: ['You sit down by the fire.'], ask: [until('Rest until morning.', 7), until('Rest until noon.', 12), until('Rest until evening.', 19), until('Rest until midnight.', 23.9), { text: 'Get up.' }] } }, 'fire');
  }

  // ---------- Looking after yourself

  private rest(hour: number) {
    this.endTalk();
    if (hour <= this.save.hour) this.save.day++;
    this.save.hour = hour;
    this.thingGone = false;
    const n = Math.min(maxDraughts(this.save) - this.save.draughts, Math.floor(this.save.herbs / DRAUGHT_HERBS));
    if (n > 0) {
      this.save.herbs -= n * DRAUGHT_HERBS;
      this.save.draughts += n;
      this.notes.push({ kind: 'brewed', n });
    }
    this.scatter();
    for (const [id, f] of [...this.folk]) this.dismiss(id, f);
    const p = this.player;
    p.hp = p.maxHp;
    this.notes.push({ kind: 'woke', yaw: p.yaw });
  }

  drink() {
    const p = this.player;
    if (!isAlive(p) || this.healing > 0 || this.talk || p.hp >= p.maxHp) return;
    if (this.save.draughts < 1) {
      this.notes.push({ kind: 'refused', text: 'No draughts left. Rest by a fire with emberwort to make more.' });
      return;
    }
    this.save.draughts--;
    this.healing = 36;
    this.notes.push({ kind: 'drink' });
  }

  price(gear: Gear) {
    const base = GEAR[gear].price[this.save.gear[gear]];
    return base === undefined ? undefined : Math.round(base * (this.has('cold') ? 1.5 : 1));
  }
  buy(gear: Gear) {
    const cost = this.price(gear);
    if (cost === undefined || cost > this.save.coin) return false;
    this.save.coin -= cost;
    this.save.gear[gear]++;
    if (gear === 'flask') this.save.draughts++;
    this.refit();
    this.notes.push({ kind: 'bought', gear });
    return true;
  }
  get draughtPrice() { return this.has('cold') ? 12 : 8; }
  buyDraught() {
    if (this.save.coin < this.draughtPrice || this.save.draughts >= maxDraughts(this.save)) return false;
    this.save.coin -= this.draughtPrice;
    this.save.draughts++;
    return true;
  }

  /** Blades, robes, and the odd sprig. */
  buyWare(what: Ware | 'sprig') {
    const cost = what === 'sprig' ? SPRIG_PRICE : WARES[what];
    if (cost > this.save.coin || (what !== 'sprig' && this.owns(what))) return false;
    this.save.coin -= cost;
    if (what === 'sprig') this.save.herbs++;
    else this.own(what);
    return true;
  }

  takeNotice(quest: QuestId) { if (!this.at(quest)) this.go(quest, STAGE_ONE[quest]); }
  track(quest: string) { if (this.save.quests[quest]) this.save.tracked = quest; }

  /** Goes to a hearth that remembers you. */
  travel(hearth: string) {
    if (!this.save.hearths.includes(hearth) || !isAlive(this.player) || this.fighting) return;
    this.endTalk();
    if (this.riding) this.dismount();
    this.scatter();
    this.save.hour = (this.save.hour + 0.5) % 24;
    this.wakeAt(hearth);
    if (this.has('hart')) this.parkHart();
  }

  refit() {
    const build = buildOf(this.progress);
    const { gear } = this.save;
    this.world.rebuild(this.me, {
      ...build,
      locked: GIVEN.reduce((bits, m) => bits & ~MOVES[m].lock, build.locked ?? 0),
      maxHp: (build.maxHp ?? C.MAX_HP) + (this.has('tam-glass') ? 20 : 0),
      might: (build.might ?? 1) * (1 + gear.edge * 0.12 + (this.has('snuffer-tusk') ? 0.08 : 0) + (this.has('sedge-set') ? 0.08 : 0)),
      armour: (1 - gear.robe * 0.1) * (this.has('saint-lead') ? 0.92 : 1) * (this.has('pike-ribbon') ? 0.95 : 1),
      pace: (build.pace ?? 1) * (this.has('patience-feather') ? 1.07 : 1),
      bulk: this.riding ? 0.35 : 0,
      // Between friends it's only until somebody has had enough.
      least: this.roads.bout ? 1 : 0,
      traits: (build.traits ?? 0) | (this.striding ? Trait.Stride : 0) | (this.riding ? Trait.Ride : 0),
    });
    this.room.dress(this.me, { garb: this.progress.wears.robe, quilt: gear.robe });
    const p = this.player;
    p.hp = Math.min(p.hp, p.maxHp);
  }

  private ease() {
    const calm = !this.fighting && this.tick - this.lastTrouble > 2 * C.TICK_RATE;
    if (calm === this.striding) return;
    this.striding = calm;
    this.refit();
  }

  private earn(id: string, xp: number) {
    const before = levelOf(this.progress);
    const gained = record(this.progress, id, xp);
    if (levelOf(this.progress) > before) this.notes.push({ kind: 'level', points: pointsOf(this.progress) });
    return gained;
  }

  tip(id: string, text: string) {
    if (this.tips.has(id) || this.has(`tip:${id}`)) return;
    this.tips.add(id);
    this.raise(`tip:${id}`);
    this.notes.push({ kind: 'tip', text });
  }

  // ---------- The hart

  private giveHart() {
    this.raise('hart');
    Object.assign(this.hart, { x: 118, z: 230.5, y: this.land.floor(118, 230.5), yaw: -0.9, state: 'stand', speed: 0 });
    this.tip('hart', 'Press {hart} to call the hart, and again to get down. Hold {dash} to gallop.');
  }

  private parkHart() {
    const p = this.player;
    const x = p.x + Math.cos(p.yaw) * 2.6;
    const z = p.z - Math.sin(p.yaw) * 2.6;
    Object.assign(this.hart, { x, z, y: this.land.floor(x, z), yaw: p.yaw, state: 'stand', speed: 0 });
  }

  /** The one key for it: calls it, gets on it, gets off it. */
  whistle() {
    const p = this.player;
    if (!this.has('hart') || !isAlive(p) || this.talk) return;
    if (this.riding) return this.dismount();
    if (this.fighting) {
      this.notes.push({ kind: 'refused', text: "It won't come while there's a fight." });
      return;
    }
    const h = this.hart;
    const far = Math.hypot(h.x - p.x, h.z - p.z);
    if (far < 3.6) return this.mount();
    this.notes.push({ kind: 'whistle' });
    if (far > 46) {
      // Out of sight behind you is as good a place as any to have been.
      for (let i = 0; i < 12; i++) {
        const a = p.yaw + (i % 2 ? 1 : -1) * i * 0.28;
        const [x, z] = [p.x + Math.sin(a) * 38, p.z + Math.cos(a) * 38];
        h.x = x;
        h.z = z;
        if (this.land.heightAt(x, z) > 0.2 && Math.abs(this.land.heightAt(x, z) - p.y) < 14) break;
      }
      h.y = this.land.floor(h.x, h.z);
    }
    h.state = 'come';
  }

  private mount() {
    const p = this.player;
    this.hart.state = 'ridden';
    p.vx = p.vz = 0;
    p.yaw = this.hart.yaw;
    this.refit();
    this.notes.push({ kind: 'mounted', on: true });
  }

  private dismount() {
    const p = this.player;
    Object.assign(this.hart, { x: p.x, y: p.y, z: p.z, state: 'stand', speed: 0 });
    for (const s of [1, -1]) {
      const x = p.x + Math.cos(this.hart.yaw) * 1.15 * s;
      const z = p.z - Math.sin(this.hart.yaw) * 1.15 * s;
      if (this.land.blocked(x, p.y + 1, z, 0.3)) continue;
      p.x = x;
      p.z = z;
      break;
    }
    p.vx *= 0.3;
    p.vz *= 0.3;
    this.refit();
    this.notes.push({ kind: 'mounted', on: false });
  }

  private runHart(p: PlayerState) {
    const h = this.hart;
    if (h.state === 'ridden') {
      h.speed = Math.hypot(p.vx, p.vz);
      if (h.speed > 0.8) h.yaw += Math.max(-0.16, Math.min(0.16, turnTo(Math.atan2(-p.vx, -p.vz), h.yaw)));
      Object.assign(h, { x: p.x, y: p.y, z: p.z });
      return;
    }
    if (h.state !== 'come') {
      h.speed *= 0.8;
      return;
    }
    const dx = p.x - h.x;
    const dz = p.z - h.z;
    const d = Math.hypot(dx, dz);
    h.yaw += Math.max(-0.2, Math.min(0.2, turnTo(Math.atan2(-dx, -dz), h.yaw)));
    h.speed += (Math.min(17, 3 + (d - 2.4) * 2.4) - h.speed) * 0.12;
    if (d < 2.7) {
      h.state = 'stand';
      return;
    }
    h.x -= Math.sin(h.yaw) * h.speed * C.DT;
    h.z -= Math.cos(h.yaw) * h.speed * C.DT;
    for (const s of this.land.near(h.x, h.z)) {
      const r = distanceTo(s, h.x, h.z);
      if (s.gone || s.top < h.y + 0.6 || r >= s.r + 0.6 || r === 0) continue;
      const cx = s.ax === s.bx ? s.ax : h.x;
      const cz = s.az === s.bz ? s.az : h.z;
      if (cx === h.x && cz === h.z) continue;
      h.x = cx + ((h.x - cx) / r) * (s.r + 0.6);
      h.z = cz + ((h.z - cz) / r) * (s.r + 0.6);
    }
    h.y += (this.land.groundAt(h.x, h.z, h.y + 1) - h.y) * 0.5;
  }

  // ---------- Who's about

  private postOf(v: Villager) {
    if (v.if && !v.if(this)) return undefined;
    if (v.id === 'gant' && this.has('toll-over')) return undefined;
    if (v.id === 'listener' && this.lairs.some((l) => l.spec.id === 'averil')) return undefined;
    // Nobody in Sallowford stays out of doors with that in the street.
    if (Math.hypot(v.day[0] - 59, v.day[1] - 38) < 50 && this.lairs.some((l) => l.awake && l.spec.id === 'snuffer')) return undefined;
    // Once his son is gone, the miller sits outside by himself.
    if (v.id === 'osric' && this.has('tam-dead')) return [31, -98, 0.4] as const;
    const h = this.save.hour;
    if (v.sleeps && (h >= 22.5 || h < 5.5)) return undefined;
    return v.evening && h >= 18.5 ? v.evening : v.day;
  }

  /** Whether somebody has gone in for the night. */
  asleep(villager: string) {
    const v = VILLAGERS.find((x) => x.id === villager);
    return !!v && !this.postOf(v);
  }

  private streamFolk(p: PlayerState) {
    for (const v of [...VILLAGERS, ...this.roads.guests]) {
      const post = this.postOf(v);
      const here = this.folk.get(v.id);
      const far = Math.hypot(v.day[0] - p.x, v.day[1] - p.z);
      if (here) {
        if (far > FAR || (!post && this.speaker !== v)) this.dismiss(v.id, here);
        else if (post) here.post = post;
      } else if (post && far < NEAR) {
        const id = this.room.addCharacter({ name: v.name, color: v.color, look: v.look, robe: v.robe, calm: true, size: v.size, dress: v.dress, garb: v.garb }, { side: NEUTRAL, fallCost: 0 }, (n) => {
          const brain = new Folk(n, v, this.me, this.land, post);
          this.folk.set(v.id, brain);
          return brain;
        });
        this.place(id, post[0], post[1], post[2] + Math.PI);
      }
    }
  }

  private dismiss(id: string, f: Folk) {
    if (this.speaker?.id === id) this.endTalk();
    this.folk.delete(id);
    this.room.removeCharacter(f.id);
  }

  private place(id: number, x: number, z: number, yaw: number) {
    this.world.enter(id, x, z, this.land.floor(x, z));
    Object.assign(this.world.players.get(id)!, { yaw, shield: 0 });
  }

  // ---------- Fights

  private streamLairs(p: PlayerState) {
    for (const l of this.lairs) {
      const { spec } = l;
      const gap = Math.hypot(spec.x - p.x, spec.z - p.z);
      const here = l.foes.size > 0;
      const ousted = this.at('list') === 'hunt' && LAIRS.some((o) => o.instead === spec.id && !this.has(`clear:${o.id}`));
      const wanted = !l.done && !ousted && !this.has(`clear:${spec.id}`) && (!spec.when || spec.when(this));
      if (spec.passing || l.awake) continue;
      if (!here && wanted && gap < LAIR_NEAR) this.fill(l);
      else if (here && (gap > LAIR_FAR || (!wanted && !l.awake))) this.empty(l);
      if (spec.nightly && !this.night) l.done = false;
    }
  }

  fill(l: Lair, at?: Spot[]) {
    const { spec } = l;
    let n = 0;
    const all = spec.who.reduce((a, [, k]) => a + k, 0);
    for (const [sort, count] of spec.who) for (let k = 0; k < count; k++, n++) {
      const a = (n / all) * Math.PI * 2 + spec.x;
      const out = all === 1 ? 0 : spec.r * 0.36;
      let [x, z] = at?.[n] ?? spec.home ?? [spec.x + Math.cos(a) * out, spec.z + Math.sin(a) * out];
      if (this.land.blocked(x, this.land.heightAt(x, z) + 1, z, 0.3)) [x, z] = [spec.x + 1.5 * k, spec.z];
      // The great ones face the way you'll come. Everybody else is just standing about.
      const yaw = spec.great ? Math.atan2(x - this.player.x, z - this.player.z) : Math.atan2(spec.x - x, spec.z - z) + (n % 3) - 1;
      this.enlist(l, sort, n, x, z, yaw);
    }
  }

  enlist(l: Lair, sort: Sort, n: number, x: number, z: number, yaw: number) {
    const { spec } = l;
    const strong = spec.strong;
    const [more, harder] = [strong?.hp ?? 1, strong?.might ?? 1];
    let id: number;
    if (sort in BEASTS) {
      const nature = BEASTS[sort as BeastKind];
      const first = n === 0 || !!spec.names;
      const build = { ...nature.build, maxHp: Math.round(nature.build.maxHp! * more), might: (nature.build.might ?? 1) * harder };
      id = this.room.addCharacter({ name: spec.names?.[n] ?? (first ? strong?.name : undefined) ?? nature.name, color: COLORS[sort as BeastKind] ?? Hue.ruby, kind: sort, size: nature.size * (first ? strong?.size ?? 1 : 1) },
        { side: 2, fallCost: 0, ...build }, (m) => {
          const brain = new Beast(m, sort as BeastKind, spec, this.me, yaw);
          brain.phase = strong?.phase ?? 0;
          l.foes.set(m, brain);
          return brain;
        });
    } else if (sort in DUELLISTS) {
      const duel = sort as DuelSort;
      const style = duel === 'pike' ? this.roads.style : DUELLISTS[duel];
      const { look, robe } = VILLAGERS.find((v) => v.id === 'listener')!;
      const as = duel === 'pike' ? { color: Hue.emerald, look: 7, robe: 0x5a4a3a, garb: 'ferry' }
        : duel === 'captain' ? { color: C.CINDER, look: 3, robe: C.SOOT, dress: 'warden' as const, size: 1.06, garb: 'ember' } : { color: Hue.amethyst, look, robe, dress: 'charred' as const };
      const build = styled(style);
      id = this.room.addCharacter({ name: style.name, ...as }, { ...build, maxHp: Math.round(style.maxHp * more), might: style.might * harder }, (m) => {
        const brain = new Duellist(m, duel, style, { x: spec.x, z: spec.z, r: spec.r }, this.me, yaw);
        l.foes.set(m, brain);
        return brain;
      });
    } else {
      const chief = sort === 'warden' || (sort === 'keeper' && n === 0);
      const theirs = sort === 'quenched' || sort === 'warden';
      const name = sort === 'warden' ? 'Quenched Mate' : theirs ? ['Quenched Hand', 'Quenched Pilot', 'Quenched Cook', 'Quenched Stoker'][n % 4] : (sort === 'keeper' ? ['Gant', 'Dace', 'Little Rook', 'Morrow'] : ['Crake', 'Long Nell', 'Sully', 'Dob'])[n % 4];
      id = this.room.addCharacter({ name, color: theirs ? C.CINDER : Hue.ruby, look: !theirs ? [4, 0, 6, 2][(n + (sort === 'robber' ? 1 : 0)) % 4] : [4, 3, 0, 2, 6][n % 5], robe: theirs ? C.SOOT : sort === 'robber' ? 0x4c4a3c : 0x5b3f3a, ...(theirs ? { dress: sort === 'warden' ? 'warden' as const : 'quenched' as const } : {}) },
        { side: 2, fallCost: 0, maxHp: Math.round((chief ? 170 : 84) * more), might: (chief ? 0.72 : 0.52) * harder, traits: chief ? Trait.FourthCut : 0 }, (m) => {
          const brain = new Guard(m, chief ? 0.45 : 0.28, spec, this.me, yaw);
          l.foes.set(m, brain);
          return brain;
        });
    }
    this.place(id, x, z, yaw);
    return id;
  }

  private empty(l: Lair) {
    for (const id of [...l.foes.keys(), ...l.fallen.keys()]) this.room.removeCharacter(id);
    l.foes.clear();
    l.fallen.clear();
    l.awake = false;
    if (l.spec.great || l.spec.passing) this.hush();
  }

  /** The same, for one that isn't coming back to this spot. */
  drop(l: Lair) {
    this.empty(l);
    const i = this.lairs.indexOf(l);
    if (i >= 0) this.lairs.splice(i, 1);
  }

  private hush() {
    this.hazards.length = 0;
    this.song = undefined;
  }

  private runLairs(p: PlayerState, events: GameEvent[]) {
    for (const l of [...this.lairs]) {
      for (const e of events) {
        if (e[0] === 'kill' && l.foes.delete(e[1])) {
          l.fallen.set(e[1], this.tick);
          if (l.spec.great || l.spec.passing) this.hush();
        }
        if ((e[0] === 'hit' || e[0] === 'glance') && e[2] === this.me && l.foes.has(e[1])) this.rouse(l);
      }
      for (const [id, at] of l.fallen) {
        if (this.tick - at < 45) continue;
        l.fallen.delete(id);
        this.room.removeCharacter(id);
      }
      if (l.foes.size === 0) {
        if (l.awake && l.fallen.size === 0) this.cleared(l);
        continue;
      }
      if (this.busy || this.talk) continue;
      const gap = Math.hypot(p.x - l.spec.x, p.z - l.spec.z);
      if (!l.awake) {
        for (const id of l.foes.keys()) {
          const f = this.world.players.get(id)!;
          const sight = (this.riding ? 19 : 14) * (l.spec.id === 'toll' ? 2 : 1);
          if (isAlive(p) && p.shield === 0 && Math.hypot(f.x - p.x, f.z - p.z) < sight && Math.abs(f.y - p.y) < 6) {
            this.rouse(l);
            break;
          }
        }
      } else if (!isAlive(p) || (gap > l.spec.r + 30 && ![...l.foes.keys()].some((id) => this.gapTo(id) < 16))) this.settle(l);
      if (l.awake) {
        for (const [id, b] of [...l.foes]) if (!(b instanceof Guard)) this.lead(id, b);
        const all = [...l.foes.values()];
        const turn = Math.floor(this.tick / 75);
        all.forEach((b, i) => { b.hold = (i + turn) % all.length >= l.spec.attackers; });
      }
    }
  }

  private gapTo(id: number) {
    const f = this.world.players.get(id);
    return f ? Math.hypot(f.x - this.player.x, f.z - this.player.z) : Infinity;
  }

  rouse(l: Lair) {
    if (l.awake) return;
    l.awake = true;
    for (const b of l.foes.values()) b.awake = true;
    const [id, first] = [...l.foes][0];
    const f = this.world.players.get(id)!;
    const nature = first instanceof Beast ? BEASTS[first.kind] : first instanceof Duellist ? first.style : undefined;
    const title = l.spec.strong?.title ?? nature?.title;
    if (nature && title && !(first instanceof Guard)) {
      const rising = first instanceof Beast ? BEASTS[first.kind].rising ?? 0 : 30;
      first.pause = rising;
      // Nobody gets to hit her while she's getting up.
      if (rising > 60) f.shield = rising;
      this.notes.push({ kind: 'boss', who: first instanceof Beast ? first.kind : first.sort, name: l.spec.strong?.name ?? nature.name, title, x: f.x, y: f.y, z: f.z });
    } else this.notes.push({ kind: 'roused', x: f.x, y: f.y, z: f.z, beast: first instanceof Beast });
    if (l.spec.id === 'patience' && this.at('miller') === 'trail') this.go('miller', 'heron');
    if (l.spec.id === 'patience') this.tip('patience', 'She waits for you to move first. Step aside when the beak comes down, or raise your guard just before it, and hit her while it is stuck.');
    const kinds = [...l.foes.values()].flatMap((b) => (b instanceof Beast ? [b.kind] : []));
    if (kinds.some((k) => BEASTS[k].build.poise)) this.tip('big', 'A ring on the ground means a blow no guard can stop. Get out of it, or jump.');
    if (this.save.draughts) this.tip('drink', 'Press {drink} to drink a draught.');
  }

  private settle(l: Lair) {
    if (l.spec.passing) return this.drop(l);
    if (l.spec.great) return this.empty(l);
    l.awake = false;
    for (const [id, b] of l.foes) {
      b.awake = false;
      const f = this.world.players.get(id)!;
      f.hp = f.maxHp;
    }
  }

  /** Everybody who was only passing is gone. */
  private scatter() {
    this.calm();
    this.watch.stop();
    this.roads.clear();
    for (const l of [...this.lairs]) if (l.spec.passing) this.drop(l);
  }
  private calm() { for (const l of [...this.lairs]) if (l.awake) this.settle(l); }

  private cleared(l: Lair) {
    l.awake = false;
    const { id, nightly } = l.spec;
    if (l.spec.passing) {
      this.drop(l);
      return l.spec.over?.();
    }
    l.done = true;
    if (!nightly) this.raise(`clear:${id}`);
    const xp = this.worth(`fight:${id}`);
    const chief = l.spec.who[0][0];
    const name = l.spec.strong?.name ?? (chief in BEASTS ? BEASTS[chief as BeastKind].name : DUELLISTS[chief as DuelSort]?.name);
    this.notes.push(l.spec.great ? { kind: 'beaten', name, xp } : { kind: 'cleared', xp });
    if (HUNTS.some((h) => h.id === id) && !huntsLeft(this).length) this.go('list', 'paid');
    const { instead } = l.spec;
    // Whatever it had moved in on won't be back either.
    if (instead && !this.has(`clear:${instead}`)) {
      this.raise(`clear:${instead}`);
      this.worth(`fight:${instead}`);
      if (instead === 'eastden' && ['cart', 'trail', 'den'].includes(this.at('teeth'))) this.go('teeth', 'paid');
      if (instead === 'reeds' && ['basket', 'trail', 'kill'].includes(this.at('reeds'))) this.go('reeds', 'paid');
    }
    if (LEFT[id]) this.keep(LEFT[id]);
    if (id === 'patience') {
      this.notes.push({ kind: 'think', text: 'She was only fishing. The stones go on from here, out to the chapel.' });
      this.go('miller', 'chapel');
    }
    if (id === 'snuffer') {
      this.notes.push({ kind: 'think', text: 'That was what the lamps were for. Now for what I put them out for.' });
      this.go('miller', 'ready');
    }
    if (id === 'saint') {
      this.raise('sedge-pane');
      this.notes.push({ kind: 'think', text: 'One plate of her armour has not cracked. Low down on the left of it, very small, somebody has scratched a name: Sedge.' });
      this.go('monk', 'pane');
    }
    if (id === 'eastden' && this.at('teeth') && this.at('teeth') !== 'done') this.go('teeth', 'paid');
    if (id === 'reeds' && this.at('reeds') && this.at('reeds') !== 'done') this.go('reeds', 'paid');
    if (id === 'toll') this.openGate();
  }

  /** Something to carry, and what it does for you. */
  keep(what: Keepsake) {
    if (this.has(what)) return;
    this.raise(what);
    this.refit();
    this.notes.push({ kind: 'keepsake', ...KEEPSAKES[what] });
  }

  // ---------- The great ones

  /** What a fight with one of them does beyond trading blows. */
  private lead(id: number, b: Beast | Duellist) {
    const f = this.world.players.get(id)!;
    if (!isAlive(f) || b.still) return;
    const next = (b instanceof Beast ? BEASTS[b.kind].phases : b.style.phases)?.[b.phase];
    if (next && f.hp <= f.maxHp * next.below && f.grounded) return this.turn(id, b, f, next);
    if (b instanceof Duellist) {
      if (b.sort !== 'averil' && b.sort !== 'echo') return;
      if (b.sort === 'averil' && f.hp <= f.maxHp * AVERIL.spent && f.grounded) return this.kneel(b, f);
      // Once they've begun, the stones never quite stop.
      if (b.phase > 0 && b.pause === 0 && --this.refrain < 0) {
        this.refrain = b.phase > 1 ? 105 : 170;
        this.verse(id, 1, 36);
      }
      return;
    }
    const blow = BLOWS[f.action];
    if (!blow) return;
    if (f.actionT === blow.windup) this.unleash(b, f);
    if (f.action !== Action.Charge || !BEASTS[b.kind].crashes) return;
    if (f.actionT < blow.windup + 3 || f.actionT >= blow.windup + blow.active || Math.hypot(f.vx, f.vz) > blow.rush! * 0.5) return;
    // It was going too fast to stop, and the house wasn't going anywhere.
    this.world.stagger(id, C.CRASH);
    this.notes.push({ kind: 'crash', x: f.x - Math.sin(f.yaw) * 1.6, y: f.y, z: f.z - Math.cos(f.yaw) * 1.6 });
  }

  private turn(id: number, b: Beast | Duellist, f: PlayerState, next: { says: string; pace?: number }) {
    b.change(b instanceof Duellist ? 0 : 44);
    setAction(f, Action.None);
    f.vx = f.vz = 0;
    f.shield = Math.max(f.shield, 44);
    if (next.pace) this.world.rebuild(id, { pace: next.pace });
    if (this.gapTo(id) < 6) this.world.strike(this.me, id, 0, f, 13);
    this.notes.push({ kind: 'phase', who: b instanceof Duellist ? 'averil' : b.kind, phase: b.phase, says: next.says, x: f.x, y: f.y, z: f.z });
    if (!(b instanceof Duellist)) return;
    // Back to the middle, where nothing can touch her, and the stones do it for her.
    b.still = true;
    f.shield = 9999;
    if (Math.hypot(f.x - LISTENERS.x, f.z - LISTENERS.z) > 1) this.world.fling(id, { ...LISTENERS, y: this.land.floor(LISTENERS.x, LISTENERS.z) });
    this.song = { by: id, verses: 4 + b.phase, wait: 46 };
  }

  /** The other half of a blow: what it does to the ground, and to anywhere but right in front. */
  private unleash(b: Beast, f: PlayerState) {
    const p = this.player;
    const nature = BEASTS[b.kind];
    const blow = BLOWS[f.action]!;
    const hue = COLORS[b.kind] ?? Hue.ruby;
    const common = { by: f.id, hue, damage: blow.damage * (nature.build.might ?? 1) };
    const spot = (x: number, z: number, r: number, left: number, falls: boolean) =>
      this.hazards.push({ ...common, mark: ++this.marks, kind: 'spot', x, z, y: this.land.groundAt(x, z, p.y + 1.5), r, left, of: left, falls });
    if (f.action === Action.Dive) {
      const d = Math.hypot(p.x - f.x, p.z - f.z) || 1;
      const [x, z] = [p.x + p.vx * 0.22 - ((p.x - f.x) / d) * 0.7, p.z + p.vz * 0.22 - ((p.z - f.z) / d) * 0.7];
      this.world.fling(f.id, { x, y: this.land.groundAt(x, z, p.y + 1.5), z });
      spot(x, z, blow.range, f.flungT + 3, false);
    } else if (f.action === Action.Quake) {
      const rings = b.kind === 'saint' && b.phase > 1 ? 2 : 1;
      for (let i = 0; i < rings; i++) this.hazards.push({ ...common, damage: common.damage * C.WAVE.share, mark: ++this.marks, kind: 'wave', x: f.x, y: f.y, z: f.z, r: 0.2 - i * 6.5, most: 17, hit: false });
      this.tip('wave', 'When the ground goes, jump the ring.');
    } else if (f.action === Action.Call) {
      const n = [3, 5, 7][b.phase] ?? 3;
      spot(p.x, p.z, blow.range, 34, true);
      for (let i = 1; i < n; i++) {
        const a = this.world.random() * Math.PI * 2;
        const d = 2.4 + this.world.random() * 4.6;
        spot(p.x + p.vx * 0.5 + Math.cos(a) * d, p.z + p.vz * 0.5 + Math.sin(a) * d, blow.range, 34 + i * 5, true);
      }
    }
  }

  private runHazards(p: PlayerState) {
    this.sing();
    const lands = (h: Hazard, amount: number, from: { x: number; z: number }, shove: number) => isAlive(p) && this.world.strike(this.me, h.by, amount, from, shove);
    const up = p.y - this.land.groundAt(p.x, p.z, p.y + 0.5);
    for (const h of [...this.hazards]) {
      const over = () => this.hazards.splice(this.hazards.indexOf(h), 1);
      if (h.kind === 'wave') {
        h.r += C.WAVE.speed * C.DT;
        if (!h.hit && Math.abs(Math.hypot(p.x - h.x, p.z - h.z) - h.r) < 0.5 && up < C.WAVE.clear && Math.abs(p.y - h.y) < 3) h.hit = lands(h, h.damage, h, 7);
        if (h.r > h.most) over();
        continue;
      }
      if (--h.left > 0) continue;
      over();
      if (h.kind === 'spot') {
        this.notes.push({ kind: 'burst', how: h.falls ? 'coal' : 'body', x: h.x, y: h.y, z: h.z, hue: h.hue, r: h.r });
        if (Math.hypot(p.x - h.x, p.z - h.z) < h.r + 0.2 && Math.abs(p.y - h.y) < 1.7) lands(h, h.damage, h, 8);
      } else {
        const [dx, dz] = [h.bx - h.ax, h.bz - h.az];
        const t = Math.max(0, Math.min(1, ((p.x - h.ax) * dx + (p.z - h.az) * dz) / (dx * dx + dz * dz)));
        const near = { x: h.ax + dx * t, z: h.az + dz * t };
        this.notes.push({ kind: 'burst', how: 'song', x: near.x, y: h.y, z: near.z, hue: h.hue, r: h.half });
        if (Math.hypot(p.x - near.x, p.z - near.z) < h.half + 0.25 && Math.abs(p.y - h.y) < 2.6) lands(h, h.damage, near, 6);
      }
    }
  }

  /** One verse: lines from stone to stone, and the first of them always through you. */
  private verse(by: number, lines: number, left: number) {
    const p = this.player;
    const stone = (i: number) => { const a = ((i % 9) / 9) * Math.PI * 2; return { x: LISTENERS.x + Math.cos(a) * LISTENERS.ring, z: LISTENERS.z + Math.sin(a) * LISTENERS.ring }; };
    let first = Math.floor(this.world.random() * 9);
    for (let i = 0; i < 9 && Math.hypot(stone(first).x - p.x, stone(first).z - p.z) < 7; i++) first++;
    for (let n = 0; n < lines; n++) {
      const from = stone(first + n * 2);
      const to = n === 0 ? p : stone(first + n * 2 + 4 + (n % 2));
      const d = Math.hypot(to.x - from.x, to.z - from.z) || 1;
      const long = n === 0 ? LISTENERS.ring * 2 : d;
      this.hazards.push({
        mark: ++this.marks, by, hue: Hue.amethyst, damage: 17, kind: 'line', half: 0.8, left, of: left, y: this.land.heightAt(LISTENERS.x, LISTENERS.z),
        ax: from.x, az: from.z, bx: from.x + ((to.x - from.x) / d) * long, bz: from.z + ((to.z - from.z) / d) * long,
      });
      this.notes.push({ kind: 'sing', ...from, y: p.y + 2, note: (first + n * 2) % 9 });
    }
  }

  private sing() {
    const s = this.song;
    if (!s) return;
    const b = this.lairs.find((l) => l.foes.has(s.by))?.foes.get(s.by);
    const f = this.world.players.get(s.by);
    if (!(b instanceof Duellist) || !f) return void (this.song = undefined);
    if (f.grounded) f.vx = f.vz = 0;
    if (--s.wait > 0) return;
    if (s.verses-- > 0) {
      s.wait = 40 - b.phase * 4;
      this.verse(s.by, b.phase + 1, 36 - b.phase * 3);
      return;
    }
    this.song = undefined;
    b.still = false;
    b.pause = 16;
    f.shield = 0;
    this.refrain = 90;
  }

  // ---------- The last monk

  /** She was asked to come home, and she'd sooner be made to. */
  private meetAveril() {
    const f = this.folk.get('listener');
    const at = f && this.world.players.get(f.id);
    if (!f || !at) return;
    const [x, z, yaw] = [at.x, at.z, at.yaw];
    this.raise('averil-met');
    this.endTalk();
    this.dismiss('listener', f);
    const l = lairOf({ id: 'averil', x: LISTENERS.x, z: LISTENERS.z, r: LISTENERS.ring + 0.5, who: [['averil', 1]], attackers: 1, passing: true });
    this.lairs.push(l);
    this.enlist(l, 'averil', 0, x, z, yaw);
    this.rouse(l);
  }

  private settleAveril(how: 'bring' | 'finish') {
    const l = this.lairs.find((o) => o.spec.id === 'averil')!;
    const [id] = [...l.foes.keys()];
    const f = this.world.players.get(id)!;
    this.kneeling = 0;
    f.shield = 0;
    this.endTalk();
    if (how === 'finish') {
      this.world.slay(id, this.me);
      this.raise('averil-dead');
      this.notes.push({ kind: 'ending', ...ENDINGS.ended });
      this.go('monk', 'ended');
      return;
    }
    this.notes.push({ kind: 'ember', x: f.x, y: f.y + 1.3, z: f.z });
    this.drop(l);
    this.raise('averil-home');
    this.save.flags.splice(this.save.flags.indexOf('sedge-pane'), 1);
    this.notes.push({ kind: 'ending', ...ENDINGS.home });
    this.go('monk', 'home');
  }

  // ---------- What the stones remember

  private askStones() {
    this.speaker = undefined;
    this.play(STONES, 'stones');
  }

  private callUp(who: string) {
    if (!isEcho(who)) return;
    this.endTalk();
    const times = this.times(who);
    const p = this.player;
    const { x, z } = ECHO_GROUND;
    const a = p.yaw;
    const sort: Sort = who === 'averil' ? 'echo' : who;
    const l = lairOf({ id: 'echo', ...ECHO_GROUND, who: [[sort, 1]], attackers: 1, passing: true, strong: { ...echoOf(times), name: ECHOES[who] }, over: () => this.stilled(who, times) });
    this.lairs.push(l);
    this.fill(l, [[x - Math.sin(a) * 8.5, z - Math.cos(a) * 8.5]]);
    this.rouse(l);
  }
  /** How often you've put this one back into the stone. */
  times(who: Echo) { return Number(this.save.flags.find((f) => f.startsWith(`echo:${who}:`))?.split(':')[2] ?? 0); }
  private stilled(who: Echo, times: number) {
    this.lower(`echo:${who}:${times}`);
    this.raise(`echo:${who}:${times + 1}`);
    this.notes.push({ kind: 'beaten', name: ECHOES[who], xp: this.worth(`echo:${who}`) });
    this.pay(echoCoin(times));
  }

  /** At night, away from a fire and the lamps, something may have picked up your scent. */
  private prowl(p: PlayerState) {
    if (this.watch.on || this.roads.now) return;
    const pack = this.lairs.find((l) => l.spec.id === 'prowl');
    if (pack && !this.night && !this.fighting) return this.drop(pack);
    if (pack || !this.night || this.fighting || this.lairs.some((l) => l.foes.size > 0)) return;
    const village = Math.hypot(p.x - 59, p.z - 38) < 56;
    if ((village && (this.lampsLit || this.has('glass-given'))) || HEARTHS.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < 18)) return;
    if (WAYSIDE.some((l) => this.has(`lit:${l.id}`) && Math.hypot(l.x - p.x, l.z - p.z) < 26)) return;
    if (--this.prowlIn > 0) return;
    // With nobody calling them, the animals keep more to themselves.
    this.prowlIn = (this.lampsLit ? 110 : 75) * (this.quiet ? 2.2 : 1) * C.TICK_RATE * (0.7 + this.world.random() * 0.8);
    const a = p.yaw + Math.PI + (this.world.random() - 0.5) * 2.6;
    const [x, z] = [p.x - Math.sin(a) * 40, p.z - Math.cos(a) * 40];
    if (this.land.heightAt(x, z) < 0.4) return;
    const l = lairOf({ id: 'prowl', x, z, r: 26, who: this.roads.power > 8 ? [['alpha', 1], ['hound', 3]] : [['hound', this.level > 3 ? 3 : 2]], attackers: 1, passing: true });
    this.lairs.push(l);
    this.fill(l, [[x, z], [x + 2.5, z + 1], [x - 2, z + 2], [x + 0.5, z + 3.5]]);
    this.rouse(l);
  }

  // ---------- The thing in the mere

  private waitForNight(p: PlayerState) {
    const at = this.at('miller');
    const l = this.lairs.find((o) => o.spec.id === 'mere');
    if (l) {
      const [id, b] = [...l.foes][0] ?? [];
      if (!(b instanceof Beast) || !id) return;
      const f = this.world.players.get(id)!;
      // At a quarter of its strength the ember is hardly holding on.
      if (!b.still && !b.fleeing && isAlive(f) && f.hp < f.maxHp * 0.27) this.kneel(b, f);
      if (b.fleeing && (this.gapTo(id) > 34 || !this.night)) this.drop(l);
      return;
    }
    if (!['osric', 'sedge', 'glass', 'ready'].includes(at) || !this.night || this.thingGone) return;
    const chapel = placeOf('mere');
    if (Math.hypot(p.x - chapel.x, p.z - chapel.z) > 21) return;
    const lair = lairOf({ id: 'mere', x: chapel.x, z: chapel.z, r: 22, who: [['lantern', 1]], attackers: 1, passing: true });
    this.lairs.push(lair);
    // Up out of the water, on the far side from you.
    const a = Math.atan2(p.x - chapel.x, p.z - chapel.z) + Math.PI;
    this.enlist(lair, 'lantern', 0, chapel.x + Math.sin(a) * 15, chapel.z + Math.cos(a) * 15, a);
    this.rouse(lair);
    this.notes.push({ kind: 'think', text: 'A light, coming up through the water.' });
  }

  private kneel(b: Beast | Duellist, f: PlayerState) {
    b.still = true;
    this.hush();
    setAction(f, Action.None);
    f.vx = f.vz = 0;
    f.shield = 9999;
    this.kneeling = f.id;
    this.speaker = undefined;
    this.play({ down: b instanceof Duellist ? AVERIL_KNEELING : KNEELING }, 'down');
  }

  private settleThing(how: 'heal' | 'end' | 'spare') {
    const l = this.lairs.find((o) => o.spec.id === 'mere')!;
    const [id, b] = [...l.foes][0] as [number, Beast];
    const f = this.world.players.get(id)!;
    this.kneeling = 0;
    f.shield = 0;
    this.endTalk();
    if (how === 'spare') {
      b.still = false;
      b.fleeing = true;
      this.thingGone = true;
      this.notes.push({ kind: 'think', text: 'It ran. It will be back tomorrow night, and so will I.' });
      return;
    }
    if (how === 'end') {
      this.world.slay(id, this.me);
      this.raise('tam-dead');
      this.notes.push({ kind: 'ending', ...ENDINGS.killed });
      this.go('miller', 'killed');
      return;
    }
    this.notes.push({ kind: 'ember', x: f.x, y: f.y + 1.3, z: f.z });
    this.drop(l);
    this.raise('tam-home');
    this.save.flags.splice(this.save.flags.indexOf('well-glass'), 1);
    this.notes.push({ kind: 'ending', ...ENDINGS[this.has('glass-given') ? 'given' : 'stolen'] });
    this.go('miller', 'healed');
  }

  // ---------- Waking up

  private wakeAfterDefeat() {
    this.downAt = 0;
    this.scatter();
    if (isNight(this.save.hour) || this.save.hour > 18) {
      if (this.save.hour > 7) this.save.day++;
      this.save.hour = 7;
    } else this.save.hour = Math.min(23.9, this.save.hour + 2);
    this.wakeAt(this.save.at || 'ladder');
    if (this.has('hart')) this.parkHart();
    this.notes.push({ kind: 'think', text: 'Somebody carried me back to the fire. They have not left a name.' });
  }

  private wakeAt(id: string) {
    const h = HEARTHS.find((x) => x.id === id) ?? HEARTHS[0];
    const away = Math.atan2(h.x, h.z) + 2.2;
    this.stand(h.x + Math.sin(away) * 2.2, h.z + Math.cos(away) * 2.2, away);
  }

  private stand(x: number, z: number, yaw: number) {
    if (this.hart.state === 'ridden') this.hart.state = 'stand';
    this.world.enter(this.me, x, z, this.land.floor(x, z));
    const p = this.player;
    p.yaw = yaw;
    this.refit();
    p.hp = p.maxHp;
    this.notes.push({ kind: 'woke', yaw });
  }

  // ---------- For the screen

  /** People with something to ask of you, as far as anybody has said. */
  get offers() { return OFFERS.filter((o) => offered(this, o.quest) && hasDone(this.progress, `vale:${PLACE_OF[o.who]}`)); }

  /** What the gold diamond stands over: the quest being followed, and where. */
  get tracked(): { quest: QuestId; name: string; goal: string; at?: Spot; more: string } | undefined {
    const quest = this.save.tracked as QuestId;
    const at = quest && this.at(quest);
    if (!at || QUESTS[quest].ends.includes(at)) return undefined;
    const stage = QUESTS[quest].stages[at];
    const spot = typeof stage.at === 'function' ? stage.at(this) : stage.at;
    const left = this.clues.filter((c) => c.quest === quest);
    const whom: Partial<Record<string, string>> = { reeve: 'aldith', killed: 'aldith' };
    let more = '';
    if (left.length) more = `${left.filter((c) => c.found).length} of ${left.length} things looked at`;
    else if (whom[at] && this.asleep(whom[at]!)) more = 'Gone in for the night. Up again at half past five';
    else if (at === 'paid' && this.asleep(PAYS[quest] ?? '')) more = 'Gone in for the night. Up again at half past five';
    else if (at === 'ride') more = `${this.ride.clock} left, and ${lettersLeft(this).map((l) => l.name).join(', ').replace(/, ([^,]*)$/, ' and $1')} to go`;
    else if (quest === 'lamps' && at === 'light') more = `${WAYSIDE.length - lampsLeft(this).length} of ${WAYSIDE.length} lit${this.night ? '' : '. They come out after nine'}`;
    else if (quest === 'list' && at === 'hunt') more = `${HUNTS.length - huntsLeft(this).length} of ${HUNTS.length} struck off`;
    else if (quest === 'fire' && at === 'dusk' && !this.night) more = 'It is burning quietly until nine';
    else if (quest === 'miller' && at === 'ready' && !this.night) more = 'It comes after nine';
    else if (quest === 'miller' && at === 'snuffer' && !this.fighting) more = 'It is waiting on the south road';
    else if (quest === 'monk' && at === 'night' && !this.night) more = 'She is there after nine';
    else if (quest === 'miller' && at === 'glass') more = nightsAreSafer(this) ? 'Aldith might say yes now' : this.has('aldith-refused') ? 'Make the nights safer, or take it after nine' : 'Ask Aldith, or take it after nine';
    return { quest, name: QUESTS[quest].name, goal: stage.goal, at: spot, more };
  }

  private show() {
    const { status } = this;
    status.boss = this.watch.on ? { name: 'The charcoal', hp: this.watch.heat, maxHp: 100, hue: Hue.amber, fire: true } : undefined;
    status.cue = undefined;
    for (const l of this.lairs) {
      if (!l.awake) continue;
      for (const id of l.foes.keys()) {
        const f = this.world.players.get(id)!;
        const b = l.foes.get(id)!;
        const phases = b instanceof Beast ? BEASTS[b.kind].phases : b instanceof Duellist ? b.style.phases : undefined;
        if (f.maxHp >= 170 && !this.watch.on) status.boss = { name: this.room.nameOf(id), hp: Math.max(0, f.hp), maxHp: f.maxHp, turns: phases?.map((x) => x.below), hue: b instanceof Beast ? COLORS[b.kind] : b instanceof Duellist ? this.room.colorOf(id) : undefined };
        if (b instanceof Duellist && b.ready) status.cue = { by: id, left: b.ready.left / b.ready.of, reach: b.ready.reach };
        const blow = BLOWS[f.action];
        if (!blow?.heavy || f.actionT >= blow.windup) continue;
        const all = f.action === Action.Slam || f.action === Action.Quake;
        const lane = f.action === Action.Charge ? { long: Math.min(17, blow.rush! * blow.active * C.DT), half: f.bulk + C.PLAYER_RADIUS + 0.3 } : undefined;
        status.cue = {
          by: id, left: 1 - f.actionT / blow.windup, lane, up: b instanceof Beast ? { heron: 2.1, saint: 2.9 }[b.kind as string] : undefined, fan: f.action === Action.Gust ? blow.arc : undefined,
          reach: all || f.action === Action.Gust ? blow.range + f.bulk + C.PLAYER_RADIUS : undefined,
        };
      }
    }
  }

  get world() { return this.room.world; }
  private get player() { return this.world.players.get(this.me)!; }
}

interface Mood { awake: boolean; phase: number; ready?: 'whirl' | 'flash'; singing?: boolean }
const CALM: Mood = { awake: false, phase: 0 };
const COLORS: Partial<Record<BeastKind, number>> = { lantern: Hue.sapphire, fenbull: Hue.emerald, cinderback: Hue.amethyst, heron: Hue.sapphire, boar: Hue.amber, saint: C.CINDER };
const STAGE_ONE: Record<QuestId, string> = { miller: 'nan', monk: 'nan', teeth: 'cart', toll: 'gate', reeds: 'basket', fire: 'dusk', letters: 'late', lamps: 'light', verses: 'three', list: 'hunt' };
const PLACE_OF: Record<string, string> = { joss: 'hagwood', nan: 'ladder', bram: 'sallowford', aldith: 'sallowford' };
/** Who hands over the money, for the ones who might be in bed. */
const PAYS: Partial<Record<QuestId, string>> = { teeth: 'wilkin', toll: 'edda', reeds: 'maud', lamps: 'aldith', list: 'aldith' };

/** Tracks along a line, a pace apart, left and right. */
function prints(land: Vale, line: readonly Spot[], hue: number): Trace[] {
  const out: Trace[] = [];
  const pts = curve(line, 8);
  let left = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const long = Math.hypot(bx - ax, bz - az);
    for (; left < long; left += 1.7) {
      const t = left / long;
      const s = out.length % 2 ? 0.34 : -0.34;
      const x = ax + (bx - ax) * t + ((bz - az) / long) * s;
      const z = az + (bz - az) * t - ((bx - ax) / long) * s;
      out.push({ x, y: Math.max(0.02, land.floor(x, z)), z, yaw: Math.atan2(-(bx - ax), -(bz - az)), hue });
    }
    left -= long;
  }
  return out;
}
