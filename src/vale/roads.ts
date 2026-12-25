import * as C from '../shared/config';
import type { PlayerState } from '../shared/player';
import { Hue } from '../solo/isles';
import { PIKE } from './beasts';
import { type Lair, type Sort, lairOf, Guard } from './lairs';
import { deckAt } from './land';
import { CART, EAST_CART, HEARTHS, PLACES, type Spot } from './places';
import type { Saga } from './saga';
import { type Villager, storyOver } from './tale';

/*
 * Whoever happens to be on the road. One meeting at a time, always somewhere ahead of you, and never twice running of the same kind.
 */

export type Meeting = 'robbers' | 'patrol' | 'hounds' | 'pedlar' | 'hurt' | 'friend' | 'duel';
interface Met { kind: Meeting; x: number; z: number; stage: string; seen: boolean; lair?: Lair; who?: Villager }

/** What you make of it from a way off. */
const SIGHT: Record<Meeting, string> = {
  robbers: 'Somebody is shouting, up ahead. Somebody else is laughing.',
  patrol: 'Lanterns, all in step. The Quenched are walking the road.',
  hounds: 'Growling, up ahead. They have got hold of something.',
  pedlar: 'Somebody with a very large pack.',
  hurt: 'Somebody is sitting in the road, and not getting up.',
  friend: 'I know that one.',
  duel: 'Somebody is standing in the middle of the road, looking pleased to see me.',
};
const NAMES = ['Corrin Hask', 'Ada Merrow', 'Tobit Lane', 'Wren Ashby', 'Old Perrin', 'Ffion Drew', 'Jory Clay', 'Hester Moss'];
const WOOLS = [0x7a6a52, 0x5f6f7a, 0x8a6f5a, 0x6d7a5a, 0x7d5f6a];
/** How far apart meetings are, in metres of going somewhere. */
const APART = 430;

interface Step { x: number; z: number; road: number; n: number }

export class Roads {
  now?: Met;
  guests: Villager[] = [];
  /** Which of Pike's three bouts is going on, if one is. */
  bout = 0;
  /** Metres to go until the next meeting. */
  private left = 260;
  private last: Meeting | '' = '';
  private readonly lines: Spot[][];
  /** Every stretch of road with nothing else going on beside it. */
  readonly open: Step[] = [];

  constructor(private readonly saga: Saga) {
    const { land } = saga;
    // The roads, a pace of four metres at a time, and the parts of them where there's nothing else.
    this.lines = land.roads.map((line) => {
      const out: Spot[] = [];
      for (let i = 1; i < line.length; i++) {
        const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
        const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 4));
        for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
      }
      return out;
    });
    const busy = [
      { x: 59, z: 38, r: 64 }, ...PLACES.map((p) => ({ ...p, r: p.r + 16 })), ...HEARTHS.map((h) => ({ ...h, r: 26 })),
      ...saga.lairs.map((l) => ({ ...l.spec, r: l.spec.id.startsWith('lamp-') ? 24 : l.spec.r + 24 })), { ...CART, r: 16 }, { ...EAST_CART, r: 16 },
    ];
    this.lines.forEach((line, road) => line.forEach(([x, z], n) => {
      if (land.heightAt(x, z) < 0.6 || Number.isFinite(deckAt(x, z)) || Math.hypot(x, z) > 385) return;
      if (busy.every((b) => Math.hypot(b.x - x, b.z - z) > b.r)) this.open.push({ x, z, road, n });
    }));
  }

  /** How things stand, for whoever is being talked to. */
  get stage() { return this.now?.stage ?? ''; }
  /** What the vale thinks you can take. */
  get power() { return this.saga.level + (storyOver(this.saga) ? 4 : 0); }

  step(p: PlayerState) {
    const { saga, now } = this;
    if (now) {
      const gap = Math.hypot(now.x - p.x, now.z - p.z);
      if (!now.seen && gap < 46) {
        now.seen = true;
        saga.tell({ kind: 'think', text: now.kind === 'friend' ? `${SIGHT.friend} ${now.who!.name}, who had the draught.` : SIGHT[now.kind] });
      }
      if (now.kind === 'patrol' && now.lair && !now.lair.awake) this.march(now.lair);
      if (this.bout) return this.referee(p);
      // Too far off to matter, or somebody ran and the others didn't wait.
      if (gap > 130 || (now.lair && !saga.lairs.includes(now.lair))) this.clear();
      return;
    }
    if (saga.fighting) return;
    this.left -= Math.hypot(p.vx, p.vz) * C.DT;
    if (this.left > 0 || saga.tick % 15 || !this.welcome()) return;
    const at = this.ahead(p);
    if (at) this.meet(this.choose(), at);
    else this.left = 25;
  }

  /** Not while there's something else that can't wait. */
  private welcome() {
    const { saga } = this;
    return !['', 'nan', 'reeve'].includes(saga.at('miller')) && saga.at('letters') !== 'ride' && saga.at('fire') !== 'watch' && !saga.lairs.some((l) => l.spec.passing);
  }

  /** Somewhere on a road that you're heading for, and can't quite see yet. */
  private ahead(p: PlayerState): Step | undefined {
    const speed = Math.hypot(p.vx, p.vz);
    const [hx, hz] = speed > 1 ? [p.vx / speed, p.vz / speed] : [-Math.sin(p.yaw), -Math.cos(p.yaw)];
    const can = this.open.filter((o) => {
      const [dx, dz] = [o.x - p.x, o.z - p.z];
      const d = Math.hypot(dx, dz);
      return d > 62 && d < 90 && (dx * hx + dz * hz) / d > 0.55;
    });
    return can[Math.floor(this.saga.world.random() * can.length)];
  }

  private choose(): Meeting {
    const { saga } = this;
    const { night } = saga;
    const known = (k: string) => saga.has(`met:${k}`);
    const bouts = [1, 2, 3].filter((n) => saga.has(`duel:${n}`)).length;
    const odds: Record<Meeting, number> = {
      robbers: night ? 1 : 3,
      patrol: night ? 3.5 : this.power > 3 ? 1.5 : 0,
      hounds: night ? 3 : 1.5,
      pedlar: night ? 0.4 : !known('pedlar') ? 6 : saga.owns('robe:marsh') ? 1 : 2.5,
      hurt: this.owing ? 0 : night ? 0.7 : 1.6,
      friend: this.owing ? 2.5 : 0,
      // Pike practises in between.
      duel: night || bouts > 2 || saga.level < 2 + bouts * 2 ? 0 : 2.2,
    };
    if (this.last) odds[this.last] = 0;
    let roll = saga.world.random() * Object.values(odds).reduce((a, b) => a + b, 0);
    return (Object.keys(odds) as Meeting[]).find((k) => (roll -= odds[k]) < 0) ?? 'hounds';
  }

  private get owing() { return this.saga.save.flags.find((f) => f.startsWith('owed:'))?.slice(5); }

  /** Sets it all out at a spot on the road. */
  meet(kind: Meeting, at: { x: number; z: number }) {
    const { saga } = this;
    this.clear();
    const { x, z } = at;
    const now: Met = { kind, x, z, stage: '', seen: false };
    this.now = now;
    this.last = kind;
    saga.raise(`met:${kind}`);
    const rnd = saga.world.random;
    const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)];
    const p = saga.spot;
    // Whoever it is, they're looking your way.
    const turn = Math.atan2(x - p.x, z - p.z) - Math.PI;
    const guest = (id: string, more: Partial<Villager>) => {
      now.who = { id, name: pick(NAMES), color: Math.floor(rnd() * 5), look: Math.floor(rnd() * 8), robe: pick(WOOLS), day: [x, z, turn], sleeps: false, r: 3.6, ...more };
      this.guests = [now.who];
    };
    const { power } = this;
    const more = Math.max(0, power - 4);
    const foes = (who: Array<[Sort, number]>, over: () => void, spread = 3.4) => {
      const l = lairOf({ id: kind, x, z, r: 18, who, attackers: power > 9 ? 2 : 1, passing: true, over, strong: { hp: 1 + more * 0.035, might: 1 + more * 0.01 } });
      const all = who.reduce((n, [, k]) => n + k, 0);
      saga.lairs.push(l);
      saga.fill(l, Array.from({ length: all }, (_, i): Spot => [x + Math.cos((i / all) * 6.28 + 0.6) * spread, z + Math.sin((i / all) * 6.28 + 0.6) * spread]));
      now.lair = l;
      return l;
    };
    if (kind === 'robbers') {
      now.stage = 'held';
      guest('traveller', {});
      foes([['robber', power > 4 ? 3 : 2]], () => { now.stage = 'free'; now.lair = undefined; this.won('robbers', 0); });
    } else if (kind === 'patrol') {
      const l = foes([['quenched', power > 3 ? 3 : 2], ...(power > 5 ? [['warden', 1] as [Sort, number]] : [])], () => this.won('patrol', 10 + Math.floor(rnd() * 9) + more), 1.6);
      this.line(l, at);
    } else if (kind === 'hounds') {
      foes([['hound', power > 9 ? 4 : power > 4 ? 3 : 2], ...(power > 6 ? [['alpha', 1] as [Sort, number]] : [])], () => {
        saga.save.herbs++;
        saga.tell({ kind: 'herb', x, y: saga.land.heightAt(x, z) + 0.4, z, n: saga.save.herbs });
        this.won('hounds', 0);
      });
    } else if (kind === 'pedlar') guest('pedlar', { name: 'Tansy Fob', color: Hue.emerald, look: 5, robe: 0x7a6248, garb: 'pedlar' });
    else if (kind === 'hurt') {
      now.stage = 'hurt';
      guest('hurt', { hurt: true });
    } else if (kind === 'friend') {
      now.stage = 'owing';
      const name = this.owing ?? NAMES[0];
      guest('friend', { name, look: NAMES.indexOf(name) % 8 });
    } else guest('pike', { name: 'Rowan Pike', color: Hue.emerald, look: 7, robe: 0x5a4a3a, garb: 'ferry' });
  }

  /** Two by two, along the road and back. */
  private line(l: Lair, at: { x: number; z: number }) {
    const near = (line: Spot[]) => line.reduce((best, [x, z], i) => (Math.hypot(x - at.x, z - at.z) < Math.hypot(line[best][0] - at.x, line[best][1] - at.z) ? i : best), 0);
    const gap = (line: Spot[]) => { const [x, z] = line[near(line)]; return Math.hypot(x - at.x, z - at.z); };
    const road = [...this.lines].sort((a, b) => gap(a) - gap(b))[0];
    const i = near(road);
    const way = road.slice(Math.max(0, i - 9), i + 10);
    [...l.foes.values()].forEach((b, n) => {
      if (b instanceof Guard) b.beat = { way, at: Math.min(way.length - 1, 9 - Math.floor(n / 2)), step: 1, off: [(n % 2) * 1.9 - 0.95, (n % 2) * 1.2 - 0.6 - Math.floor(n / 2) * 0.8] };
    });
  }
  /** The place it's all happening goes where they go. */
  private march(l: Lair) {
    const first = this.saga.world.players.get([...l.foes.keys()][0]);
    if (first && this.now) Object.assign(this.now, { x: l.spec.x = first.x, z: l.spec.z = first.z });
  }

  private won(kind: string, coin: number) {
    const xp = this.saga.worth(`road:${kind}`);
    if (coin) this.saga.pay(coin);
    this.saga.tell({ kind: 'cleared', xp });
    if (this.now && this.now.stage !== 'free') this.finish();
  }

  /** What people on the road ask for. */
  act(what: string) {
    const { saga, now } = this;
    if (!now) return;
    if (what === 'thanked') {
      now.stage = 'gone';
      saga.pay(14 + Math.floor(saga.world.random() * 12) + this.power);
    } else if (what === 'healed') {
      saga.save.draughts--;
      now.stage = 'better';
      now.who!.hurt = false;
      saga.raise(`owed:${now.who!.name}`);
      saga.tell({ kind: 'drink' });
      const xp = saga.worth('road:hurt');
      if (xp) saga.tell({ kind: 'did', text: 'Up again', xp });
    } else if (what === 'repaid') {
      now.stage = 'even';
      saga.lower(`owed:${now.who!.name}`);
      saga.pay(35);
    } else if (what === 'met') {
      const xp = saga.worth('road:pedlar');
      if (xp) saga.tell({ kind: 'did', text: 'A pedlar', xp });
    }
  }

  // ---------- Rowan Pike

  duel() {
    const { saga, now } = this;
    const at = now?.who && saga.world.players.get(saga.idOf('pike'));
    if (!now || !at) return;
    const { x, z, yaw } = at;
    this.bout = Math.min(3, 1 + [1, 2, 3].filter((n) => saga.has(`duel:${n}`)).length);
    saga.sendOff('pike');
    this.guests = [];
    now.lair = lairOf({ id: 'bout', x, z, r: 15, who: [['pike', 1]], attackers: 1, passing: true });
    saga.lairs.push(now.lair);
    saga.enlist(now.lair, 'pike', 0, x, z, yaw);
    saga.refit();
    saga.rouse(now.lair);
  }
  get style() { return PIKE[Math.max(1, this.bout) - 1]; }

  /** Nobody dies of it. */
  private referee(p: PlayerState) {
    const { saga } = this;
    const lair = this.now!.lair!;
    const [id] = [...lair.foes.keys()];
    const f = id === undefined ? undefined : saga.world.players.get(id);
    if (!f || !saga.lairs.includes(lair)) {
      this.bout = 0;
      saga.refit();
      return this.clear();
    }
    const won = f.hp <= f.maxHp * this.style.spent!;
    if (!won && p.hp > 1.5) return;
    const n = this.bout;
    this.bout = 0;
    const { x, z, yaw } = f;
    saga.drop(lair);
    saga.refit();
    p.hp = Math.max(p.hp, p.maxHp * 0.6);
    const now = this.now!;
    now.stage = won ? 'won' : 'lost';
    now.lair = undefined;
    if (won) saga.raise(`duel:${n}`);
    this.guests = [{ ...now.who!, day: [x, z, yaw - Math.PI] }];
    saga.greet('pike');
    if (!won) return;
    saga.pay(15 + n * 10);
    saga.tell({ kind: 'did', text: n > 2 ? 'Three times out of three' : 'Rowan Pike yields', xp: saga.worth(`road:duel${n}`) });
    if (n > 2) saga.keep('pike-ribbon');
  }

  // ---------- And on you go

  private finish() {
    this.now = undefined;
    this.left = APART * (0.75 + this.saga.world.random() * 0.6);
  }
  /** Everybody goes home, whatever they were doing. */
  clear() {
    const { now, saga } = this;
    if (!now) return;
    if (now.lair && saga.lairs.includes(now.lair)) saga.drop(now.lair);
    for (const g of this.guests) saga.sendOff(g.id);
    this.guests = [];
    if (this.bout) {
      this.bout = 0;
      saga.refit();
    }
    this.finish();
  }
}
