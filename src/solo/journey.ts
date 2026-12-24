import { Bot } from '../shared/bot';
import * as C from '../shared/config';
import { type Input, type PlayerState, Trait, isAlive, strikeOf } from '../shared/player';
import type { Room, Script } from '../shared/room';
import { type GameEvent, NEUTRAL, type World } from '../shared/world';
import { BELLS, CAMPS, type CampSpec, GONGS, HEARING, HOSTS, HOURS, type Isle, type Isles, type Person, RINGS, TEACHERS, besideBell, isleOf } from './isles';
import {
  EMBER_HP, LESSONS_ID, MOVES, type Move, type Progress, WORTH, buildOf, embersOf, hasDone, hasFound, isMove, knowsMove, levelOf, pointsOf, record,
} from './progress';
import type { Status, Tally } from './scenario';
import { LATER, Local, Tutor } from './teachers';
import { BLADE_TRIALS, JUST_SWORDS, TrialRun } from './trials';

/** Something worth showing or hearing. The screen takes these off the list as it gets to them. */
export type Note =
  | { kind: 'isle'; isle: Isle; xp: number }
  | { kind: 'ember'; count: number; x: number; y: number; z: number }
  | { kind: 'bell'; id: string; first: boolean }
  | { kind: 'move'; move: Move; xp: number }
  | { kind: 'taught'; xp: number }
  | { kind: 'camp'; xp: number }
  | { kind: 'gong'; id: string; title: string }
  | { kind: 'won'; id: string; tally: Tally[]; gained: number; before: number; first: boolean }
  | { kind: 'lost'; why: string; tip: string }
  | { kind: 'wall'; x: number; y: number; z: number }
  | { kind: 'chime'; id: string; x: number; y: number; z: number; left: number }
  | { kind: 'bridge' }
  | { kind: 'praise'; last: boolean }
  /** One of the Hours says another line; `turn` is which. */
  | { kind: 'voice'; id: string; turn: number }
  /** One of them has told you all it knows. */
  | { kind: 'hour'; name: string; xp: number; left: number }
  | { kind: 'fling'; x: number; y: number; z: number }
  /** The Quenched have seen you. */
  | { kind: 'roused' }
  /** You're standing somewhere else now, looking that way. */
  | { kind: 'woke'; yaw: number }
  | { kind: 'level'; points: number };

/** People come and go as you do, so there are never more than a handful to look after. */
const NEAR = 62;
const FAR = 78;
const SIGHT = 12.5;
/** The same while somebody is teaching you, so a lesson isn't cut short by strangers. */
const SIGHT_IN_LESSON = 4;
const DOWN_TICKS = 75;
/** How long one of the Hours leaves a line up before going on. */
const LINE_TICKS = 5.5 * C.TICK_RATE;
const QUENCHED = ['Quenched Monk', 'Quenched Sister', 'Quenched Novice', 'Quenched Brother'];
/** Nobody sees their faces, but some are taller than others. */
const THEIR_LOOKS = [4, 3, 0, 2];
const RINGS_BY_ID: Record<string, (typeof RINGS)[keyof typeof RINGS]> = RINGS;

/** Someone who put their own light out. Stands about until you come close, and won't be led far from home. */
class Quencher extends Bot {
  awake = false;
  private face: number;

  constructor(id: number, skill: number, camp: CampSpec, private readonly post: { x: number; z: number }, private readonly prey: number) {
    super(id, skill, JUST_SWORDS, camp);
    this.face = Math.atan2(camp.x - post.x, camp.z - post.z) + Math.PI;
    this.yaw = this.face;
  }

  think(world: World, crowd: Map<number, number>): Input {
    if (this.awake) return super.think(world, crowd);
    const me = world.players.get(this.id)!;
    const dx = this.post.x - me.x;
    const dz = this.post.z - me.z;
    const away = Math.hypot(dx, dz) > 1;
    if (!away && world.random() < 0.006) this.face += (world.random() - 0.5) * 2;
    const goal = away ? Math.atan2(-dx, -dz) : this.face;
    const turn = Math.atan2(Math.sin(goal - this.yaw), Math.cos(goal - this.yaw));
    this.yaw += Math.max(-0.12, Math.min(0.12, turn));
    return { keys: away && Math.abs(turn) < 0.6 ? 1 : 0, yaw: this.yaw, pitch: 0 };
  }

  protected pickTarget() { return this.prey; }
}

interface Camp { spec: CampSpec; foes: Map<number, Quencher>; fallen: Map<number, number>; awake: boolean; beaten: boolean }

/** The open world as it happens: who's near, what you've found, who's teaching you, and who's fighting you. */
export class Journey implements Script {
  readonly status: Status = { line: '' };
  /** The isle under your feet, or the last one that was. */
  where = 'abbey';
  /** Chimes that have been rung, and glow. */
  readonly rung = new Set<string>();
  bout?: TrialRun;
  private boutId = '';
  private notes: Note[] = [];
  private room!: Room;
  private me = 0;
  private tick = 0;
  private downAt = 0;
  private lastTrouble = -999;
  private tutor?: Tutor;
  private praised = 0;
  /** Whoever has just been listened to, or walked away from, waits until you leave and come back. */
  private quiet = '';
  /** Which of the Hours is talking to you, and for how long it has been. */
  private hearing = '';
  private heard = 0;
  private readonly people = new Map<string, Local>();
  private readonly camps: Camp[] = CAMPS.map((spec) => ({ spec, foes: new Map(), fallen: new Map(), awake: false, beaten: false }));
  /** Things this swing has already struck. */
  private readonly struck = new Set<string>();
  private striding = false;

  constructor(readonly land: Isles, readonly progress: Progress) {
    for (const w of land.loose) w.solid.gone = hasFound(progress, `wall:${w.id}`);
    for (const b of land.bridges) if (b.light) b.gone = !hasFound(progress, `bridge:${b.id}`);
    if (hasDone(progress, 'move:throw')) for (const c of land.chimes) if (c.set === 'garden') this.rung.add(c.id);
    if (hasFound(progress, 'bridge:ember')) for (const c of land.chimes) if (c.set === 'ember') this.rung.add(c.id);
  }

  begin(room: Room, me: number) {
    this.room = room;
    this.me = me;
    if (hasDone(this.progress, LESSONS_ID) || this.progress.at !== 'abbey') this.wakeAt(this.progress.at);
    else this.world.enter(me, 0, 8.2);
    this.status.panel = undefined;
  }

  /** Hands over everything that's happened since the last time. */
  takeNotes() {
    const taken = this.notes;
    this.notes = [];
    return taken;
  }

  /** Goes to a bell that has been rung before. */
  travel(bell: string) {
    if (!hasFound(this.progress, `bell:${bell}`) || !isAlive(this.player)) return;
    this.endBout();
    this.stopTutor();
    this.calm();
    this.progress.at = bell;
    this.wakeAt(bell);
  }

  /** Call when points have been spent, so they count at once. */
  refit() {
    this.world.rebuild(this.me, { ...buildOf(this.progress, this.trying()), ...this.stride() });
    this.room.dress(this.me, { garb: this.progress.wears.robe });
    const p = this.player;
    p.hp = Math.min(p.hp, p.maxHp);
  }

  /** The teacher who has a blade out just now, or 0. */
  get sparring() { return this.tutor?.sparring ?? 0; }
  /** Which moves work, the one being taught included. */
  get moves(): Move[] {
    return (Object.keys(MOVES) as Move[]).filter((m) => knowsMove(this.progress, m) || this.trying() === m);
  }
  /** Where the player is, for the map. */
  get spot() { return this.player; }

  get fighting() { return !!this.bout || this.camps.some((c) => c.awake); }

  step(events: GameEvent[]) {
    this.tick++;
    const p = this.player;
    for (const e of events) {
      if (e[0] === 'hit' && (e[1] === this.me || e[2] === this.me)) this.lastTrouble = this.tick;
      if (e[0] === 'kill' && e[1] === this.me) this.downAt = this.tick;
      if (e[0] === 'push' && e[1] === this.me) this.pushWalls(p);
      if (e[0] === 'pull' && e[1] === this.me && e[2] === 0) this.pullRings(p);
    }
    this.stream(p);
    this.runCamps(p, events);
    this.runBout(p, events);
    if (!isAlive(p)) {
      this.stopTutor();
      if (this.downAt && this.tick - this.downAt > DOWN_TICKS) this.wakeAfterDefeat();
      this.show();
      return;
    }
    this.look(p);
    this.touch(p);
    this.listen(p, events);
    this.ease();
    this.show();
  }

  // ---------- Finding things

  private look(p: PlayerState) {
    if (!p.grounded) return;
    const isle = this.land.isleAt(p.x, p.z);
    if (!isle) return;
    this.where = isle.id;
    const id = `isle:${isle.id}`;
    if (WORTH.has(id) && !hasDone(this.progress, id)) {
      const xp = WORTH.get(id)!;
      this.notes.push({ kind: 'isle', isle, xp });
      this.earn(id, xp);
    }
  }

  private earn(id: string, xp: number) {
    const before = levelOf(this.progress);
    const gained = record(this.progress, id, xp);
    if (levelOf(this.progress) > before) this.notes.push({ kind: 'level', points: pointsOf(this.progress) });
    return gained;
  }

  private find(fact: string) {
    if (hasFound(this.progress, fact)) return false;
    this.progress.found.push(fact);
    return true;
  }

  /** Embers picked up, and bells, gongs and chimes struck. */
  private touch(p: PlayerState) {
    const blade = this.world.blades.find((b) => b.owner === this.me);
    const swing = strikeOf(p);
    const cutting = !!swing && p.actionT >= swing.windup && p.actionT < swing.windup + swing.active;
    if (!cutting && !blade) this.struck.clear();
    /** Whether the sword, in hand or thrown, has just reached a point. */
    const hit = (key: string, x: number, y: number, z: number, size: number) => {
      if (this.struck.has(key)) return false;
      const flying = !!blade && Math.hypot(blade.x - x, blade.y - y, blade.z - z) < size + 0.7;
      const dx = x - p.x;
      const dz = z - p.z;
      const off = Math.abs(turnTo(Math.atan2(-dx, -dz), p.yaw));
      const away = Math.hypot(dx, dz);
      // Right up against it, which way you face says nothing.
      const near = cutting && away < swing!.range + size && Math.abs(p.y + 1.2 - y) < 1.9 && (away < 1.4 || off < swing!.arc + 0.35);
      if (!flying && !near) return false;
      this.struck.add(key);
      return true;
    };

    for (const g of this.land.embers) {
      if (hasFound(this.progress, `glass:${g.id}`)) continue;
      const close = Math.hypot(g.x - p.x, g.z - p.z) < 1.5 && Math.abs(g.y - p.y) < 2;
      if (!close && !(blade && Math.hypot(blade.x - g.x, blade.y - g.y - 0.9, blade.z - g.z) < 1.7)) continue;
      this.find(`glass:${g.id}`);
      this.notes.push({ kind: 'ember', count: embersOf(this.progress), x: g.x, y: g.y + 0.9, z: g.z });
      this.refit();
      p.hp = Math.min(p.maxHp, p.hp + EMBER_HP * 3);
    }
    for (const b of BELLS) {
      const y = this.land.floor(b.x, b.z);
      if (!hit(`bell:${b.id}`, b.x, y + 1.7, b.z, 0.6)) continue;
      const first = this.find(`bell:${b.id}`);
      this.progress.at = b.id;
      if (!this.fighting) p.hp = p.maxHp;
      this.notes.push({ kind: 'bell', id: b.id, first });
    }
    for (const g of GONGS) {
      if (this.bout || !hit(`gong:${g.id}`, g.x, this.land.floor(g.x, g.z) + 1.5, g.z, 0.6)) continue;
      this.startBout(g.id);
    }
    for (const c of this.land.chimes) {
      if (!hit(c.id, c.x, c.y, c.z, 0.7)) continue;
      const fresh = !this.rung.has(c.id);
      this.rung.add(c.id);
      const left = this.land.chimes.filter((o) => o.set === c.set && !this.rung.has(o.id)).length;
      this.notes.push({ kind: 'chime', id: c.id, x: c.x, y: c.y, z: c.z, left });
      if (c.set === 'ember' && fresh && left === 0) {
        this.find('bridge:ember');
        for (const b of this.land.bridges) if (b.light) b.gone = false;
        this.notes.push({ kind: 'bridge' });
      }
    }
  }

  private pushWalls(p: PlayerState) {
    for (const w of this.land.loose) {
      const x = (w.solid.ax + w.solid.bx) / 2;
      const z = (w.solid.az + w.solid.bz) / 2;
      const dx = x - p.x;
      const dz = z - p.z;
      if (w.solid.gone || Math.hypot(dx, dz) > 7 || Math.abs(turnTo(Math.atan2(-dx, -dz), p.yaw)) > 0.9) continue;
      w.solid.gone = true;
      this.find(`wall:${w.id}`);
      this.notes.push({ kind: 'wall', x, y: w.y, z });
    }
  }

  /** A pull that catches nobody can catch a ring instead, and then it's you who moves. */
  private pullRings(p: PlayerState) {
    let best: { off: number; a: Isles['anchors'][number] } | undefined;
    const cos = Math.cos(p.pitch);
    const aim = { x: -Math.sin(p.yaw) * cos, y: Math.sin(p.pitch), z: -Math.cos(p.yaw) * cos };
    for (const a of this.land.anchors) {
      const dx = a.x - p.x;
      const dy = a.y - p.y - 1.6;
      const dz = a.z - p.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 28 || d < 3) continue;
      const off = Math.acos(Math.min(1, (dx * aim.x + dy * aim.y + dz * aim.z) / d));
      if (off < 0.32 && (!best || off < best.off)) best = { off, a };
    }
    if (!best) return;
    const { a } = best;
    this.world.fling(this.me, a.to);
    this.notes.push({ kind: 'fling', x: a.x, y: a.y, z: a.z });
  }

  // ---------- People

  private stream(p: PlayerState) {
    if (this.tick % 10 !== 1) return;
    const gap = (o: { x: number; z: number }) => Math.hypot(o.x - p.x, o.z - p.z);
    for (const who of [...TEACHERS, ...HOSTS]) {
      const body = this.people.get(who.id);
      const wanted = gap(who) < (body ? FAR : NEAR) && !(this.bout && this.boutId === who.id);
      if (wanted && !body) {
        this.room.addCharacter({ name: who.name, color: who.color, look: who.look, robe: who.robe, calm: true }, { side: NEUTRAL, might: 0.35, fallCost: 0 }, (id) => {
          const brain = new Local(id, this.me, who);
          this.people.set(who.id, brain);
          return brain;
        });
        this.place(this.people.get(who.id)!.id, who.x, who.z, who.faces);
      } else if (!wanted && body && this.tutor?.who.id !== who.id) {
        this.people.delete(who.id);
        this.room.removeCharacter(body.id);
      }
    }
    for (const c of this.camps) {
      const here = c.foes.size > 0;
      const wanted = gap(c.spec) < (here ? FAR : NEAR) && !c.beaten && !this.bout;
      if (wanted && !here) this.fill(c);
      else if (!wanted && here && !c.beaten) this.empty(c);
    }
  }

  private place(id: number, x: number, z: number, yaw: number) {
    this.world.enter(id, x, z, this.land.floor(x, z));
    Object.assign(this.world.players.get(id)!, { yaw, shield: 0 });
  }

  private listen(p: PlayerState, events: GameEvent[]) {
    const { tutor } = this;
    if (tutor) {
      tutor.step(events);
      if (tutor.praise > this.praised) {
        this.praised = tutor.praise;
        this.notes.push({ kind: 'praise', last: tutor.panel.done >= tutor.panel.total });
      }
      if (tutor.finished) this.learned(tutor.who);
      else if (tutor.abandoned || this.fighting) this.stopTutor();
      return;
    }
    const close = this.nearby(p);
    if (!close) this.quiet = '';
    this.status.panel = undefined;
    if (!close) this.hear(p);
    else this.hearing = '';
    if (!close || this.fighting) return;
    const taught = close.id === 'wren' ? hasDone(this.progress, LESSONS_ID) : !isMove(close.id) || hasDone(this.progress, `move:${close.id}`);
    if (!taught && this.quiet !== close.id) {
      this.praised = 0;
      this.tutor = new Tutor(this.room, this.land, this.me, close, this.people.get(close.id)!, this.rung);
      this.refit();
      return;
    }
    const trial = BLADE_TRIALS.find((t) => t.id === close.id);
    const text = trial ? (hasDone(this.progress, trial.id) ? 'Again? You know where the gong is.' : trial.about) : LATER[close.id];
    // Somebody who has just finished a lesson doesn't need the last line said twice.
    if (this.quiet !== close.id) this.status.panel = { title: close.name, text, hint: '', done: 0, total: 0 };
  }

  /** The Hours only talk while nobody else is, and pick up from the start if you wander off. */
  private hear(p: PlayerState) {
    const h = this.fighting ? undefined : HOURS.find((o) => Math.hypot(o.x - p.x, o.z - p.z) < HEARING && Math.abs(this.land.hourAt(o) - p.y) < 3);
    if (!h) { this.hearing = ''; return; }
    if (h.id !== this.hearing) {
      this.hearing = h.id;
      this.heard = 0;
    }
    const last = h.lines.length - 1;
    const turn = Math.min(last, Math.floor(this.heard / LINE_TICKS));
    if (this.heard === turn * LINE_TICKS) {
      this.notes.push({ kind: 'voice', id: h.id, turn });
      const id = `hour:${h.id}`;
      if (turn === last && !hasDone(this.progress, id)) {
        const xp = WORTH.get(id)!;
        this.notes.push({ kind: 'hour', name: h.name, xp, left: HOURS.filter((o) => o !== h && !hasDone(this.progress, `hour:${o.id}`)).length });
        this.earn(id, xp);
      }
    }
    this.heard++;
    this.status.panel = { title: h.name, text: h.lines[turn], hint: '', done: 0, total: 0 };
  }

  private nearby(p: PlayerState): Person | undefined {
    let best: Person | undefined;
    let least = Infinity;
    for (const who of [...TEACHERS, ...HOSTS]) {
      if (!this.people.has(who.id)) continue;
      const d = Math.hypot(who.x - p.x, who.z - p.z);
      if (d < who.r && d < least && Math.abs(this.land.floor(who.x, who.z) - p.y) < 3) {
        least = d;
        best = who;
      }
    }
    return best;
  }

  private learned(who: Person) {
    this.stopTutor();
    if (isMove(who.id)) {
      const id = `move:${who.id}`;
      const xp = WORTH.get(id)!;
      this.notes.push({ kind: 'move', move: who.id, xp });
      this.earn(id, xp);
    } else {
      const xp = WORTH.get(LESSONS_ID)!;
      this.notes.push({ kind: 'taught', xp });
      this.earn(LESSONS_ID, xp);
    }
    this.refit();
  }

  private stopTutor() {
    if (!this.tutor) return;
    this.quiet = this.tutor.who.id;
    this.tutor.leave();
    this.tutor = undefined;
    this.refit();
  }

  /** The move being taught right now, if any: it works for as long as the lesson lasts. */
  private trying() {
    const id = this.tutor?.who.id ?? '';
    return isMove(id) ? id : undefined;
  }

  // ---------- The Quenched

  private fill(c: Camp) {
    const { spec } = c;
    const count = spec.foes + (spec.warden ? 1 : 0);
    for (let n = 0; n < count; n++) {
      const chief = spec.warden && n === spec.foes;
      const a = (n / count) * Math.PI * 2 + spec.x;
      const spread = chief ? 0 : spec.r * 0.45;
      const post = { x: spec.x + Math.cos(a) * spread, z: spec.z + Math.sin(a) * spread };
      const id = this.room.addCharacter(
        { name: chief ? 'Quenched Warden' : QUENCHED[n % 4], color: C.CINDER, look: chief ? 6 : THEIR_LOOKS[n % 4], robe: C.SOOT, dress: chief ? 'warden' : 'quenched' },
        { side: 2, maxHp: chief ? spec.hp * 2.5 : spec.hp, might: spec.might * (chief ? 1.3 : 1), traits: chief ? Trait.FourthCut : 0 },
        (me) => {
          const brain = new Quencher(me, spec.skill + (chief ? 0.2 : 0), spec, post, this.me);
          c.foes.set(me, brain);
          return brain;
        },
      );
      this.place(id, post.x, post.z, Math.atan2(spec.x - post.x, spec.z - post.z) + Math.PI);
    }
  }

  private empty(c: Camp) {
    for (const id of [...c.foes.keys(), ...c.fallen.keys()]) this.room.removeCharacter(id);
    c.foes.clear();
    c.fallen.clear();
    c.awake = false;
  }

  private runCamps(p: PlayerState, events: GameEvent[]) {
    for (const c of this.camps) {
      for (const e of events) {
        if (e[0] === 'kill' && c.foes.delete(e[1])) c.fallen.set(e[1], this.tick);
        // Hitting one wakes the lot, however far away you threw from.
        if (e[0] === 'hit' && e[2] === this.me && c.foes.has(e[1])) this.rouse(c);
      }
      for (const [id, at] of c.fallen) {
        if (this.tick - at < 45) continue;
        c.fallen.delete(id);
        this.room.removeCharacter(id);
      }
      if (c.foes.size === 0) {
        if (c.awake) {
          c.awake = false;
          // Quiet until the next time you play. The experience only comes once.
          c.beaten = true;
          const id = `camp:${c.spec.id}`;
          const xp = hasDone(this.progress, id) ? 0 : c.spec.xp;
          this.notes.push({ kind: 'camp', xp });
          if (xp) this.earn(id, xp);
        }
        continue;
      }
      const away = Math.hypot(p.x - c.spec.x, p.z - c.spec.z);
      if (!c.awake) {
        const sight = this.tutor ? SIGHT_IN_LESSON : SIGHT;
        for (const id of c.foes.keys()) {
          const f = this.world.players.get(id)!;
          if (isAlive(p) && p.shield === 0 && Math.hypot(f.x - p.x, f.z - p.z) < sight && Math.abs(f.y - p.y) < 4) {
            this.rouse(c);
            break;
          }
        }
      } else if (away > c.spec.r + 15 || !isAlive(p)) {
        this.settle(c);
      }
      if (c.awake) {
        const bots = [...c.foes.values()];
        const turn = Math.floor(this.tick / 80);
        bots.forEach((b, i) => { b.hold = (i + turn) % bots.length >= c.spec.attackers; });
      }
    }
  }

  private rouse(c: Camp) {
    if (c.awake) return;
    c.awake = true;
    for (const b of c.foes.values()) b.awake = true;
    this.notes.push({ kind: 'roused' });
  }

  private settle(c: Camp) {
    c.awake = false;
    for (const [id, b] of c.foes) {
      b.awake = false;
      const f = this.world.players.get(id)!;
      f.hp = f.maxHp;
    }
  }

  private calm() {
    for (const c of this.camps) if (c.awake) this.settle(c);
  }

  // ---------- Trials

  private startBout(id: string) {
    const trial = BLADE_TRIALS.find((t) => t.id === id)!;
    this.stopTutor();
    this.calm();
    for (const c of this.camps) if (!c.beaten) this.empty(c);
    const host = this.people.get(id);
    if (host) {
      this.people.delete(id);
      this.room.removeCharacter(host.id);
    }
    this.boutId = id;
    this.bout = new TrialRun(trial, RINGS_BY_ID[id]);
    this.bout.begin(this.room, this.me);
    const p = this.player;
    p.hp = p.maxHp;
    this.notes.push({ kind: 'gong', id, title: trial.title });
  }

  private runBout(p: PlayerState, events: GameEvent[]) {
    const { bout } = this;
    if (!bout) return;
    const ring = RINGS_BY_ID[this.boutId];
    const wasOpen = !bout.outcome;
    bout.step(events);
    if (!bout.outcome && isAlive(p) && Math.hypot(p.x - ring.x, p.z - ring.z) > ring.r + 16) bout.end('lost', 'You left the trial');
    if (wasOpen && bout.outcome === 'won') {
      const id = this.boutId;
      const before = this.progress.best[id] ?? 0;
      const sum = bout.tally.reduce((n, t) => n + t.xp, 0);
      const gained = this.earn(id, sum);
      this.notes.push({ kind: 'won', id, tally: bout.tally, gained, before, first: before === 0 });
      this.refit();
    }
    if (!bout.over) return;
    if (bout.outcome === 'lost') this.notes.push({ kind: 'lost', why: bout.why, tip: bout.trial.tip });
    this.endBout();
  }

  private endBout() {
    this.bout?.dismiss();
    this.bout = undefined;
    this.boutId = '';
  }

  // ---------- Yourself

  private wakeAfterDefeat() {
    this.downAt = 0;
    if (this.bout) {
      if (this.bout.outcome === 'lost') this.notes.push({ kind: 'lost', why: this.bout.why, tip: this.bout.trial.tip });
      this.endBout();
    }
    this.calm();
    // Somebody who hasn't rung a bell yet wakes up where they started.
    this.wakeAt(this.progress.at);
  }

  private wakeAt(id: string) {
    const b = BELLS.find((x) => x.id === id) ?? BELLS[0];
    const { x, z } = besideBell(b);
    this.world.enter(this.me, x, z, this.land.floor(x, z));
    const p = this.player;
    p.yaw = b.turn + Math.PI;
    this.notes.push({ kind: 'woke', yaw: p.yaw });
    this.where = b.isle;
    this.refit();
    p.hp = p.maxHp;
  }

  /** With nobody to fight, you run. */
  private stride() {
    return { traits: (buildOf(this.progress, this.trying()).traits ?? 0) | (this.striding ? Trait.Stride : 0) };
  }

  private ease() {
    const calm = !this.fighting && this.tick - this.lastTrouble > 2 * C.TICK_RATE && !this.status.cue;
    if (calm === this.striding) return;
    this.striding = calm;
    this.refit();
  }

  private show() {
    const { status, bout, tutor } = this;
    if (tutor) status.panel = tutor.panel;
    else if (!isAlive(this.player)) status.panel = undefined;
    status.marker = tutor?.marker;
    status.cue = tutor?.cue ?? bout?.cue;
    status.boss = bout?.boss;
    status.left = bout && !bout.outcome ? bout.left : undefined;
    status.line = !bout || bout.boss ? '' : `${bout.trial.goal}: ${bout.done} of ${bout.trial.foes.length}`;
  }

  private get world() { return this.room.world; }
  private get player() { return this.world.players.get(this.me)!; }
}

const turnTo = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** What there is to find on an isle, for the map. */
export function findings(p: Progress, id: string) {
  const isle = isleOf(id);
  const here = (o: { x: number; z: number }) => Math.hypot(o.x - isle.x, o.z - isle.z) < isle.r * 1.25;
  return {
    isle,
    bell: BELLS.find((b) => b.isle === id),
    teacher: TEACHERS.find(here),
    trials: BLADE_TRIALS.filter((t) => here(RINGS_BY_ID[t.id])),
    camp: CAMPS.find((c) => c.isle === id),
    hour: HOURS.find((h) => h.isle === id),
    ember: hasFound(p, `glass:${id}`),
    hasEmber: id !== 'ember',
  };
}
