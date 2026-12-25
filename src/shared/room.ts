import { BOT_NAMES, Bot, type Brain } from './bot';
import * as C from './config';
import type { Land } from './land';
import { ALL_KEYS, type Input } from './player';
import { type ClientMessage, Close, type RosterEntry, type ServerMessage, cleanName, snapshot } from './protocol';
import { type Build, type GameEvent, World } from './world';

const MAX_QUEUE = 20;
/** With no input for this long the fighter carries on by itself, so nobody can hang frozen in mid-air. */
const STARVE_TICKS = 6;

interface Client {
  id: number;
  send: (data: string) => void;
  close: (code: number, reason: string) => void;
  queue: Array<Input & { seq: number }>;
  view: number;
  lastSeq: number;
  starved: number;
  silent: number;
  lastYaw: number;
  /** Fewest inputs left waiting during the current second: anything that never drains is pure delay. */
  spare: number;
}

/** Runs a single-player fight: who turns up, and when it's over. */
export interface Script {
  begin(room: Room, playerId: number): void;
  /** Called after every tick with what just happened. */
  step(events: GameEvent[]): void;
}

export interface RoomOptions {
  code: string;
  /** In a private room, bots only keep a lone player company until a friend arrives. */
  isPrivate?: boolean;
  seed?: number;
  botSkill?: number;
  /** Runs inside one person's browser, so standing still costs nobody anything. */
  local?: boolean;
  /** The ground it happens on, if not the abbey floor. */
  land?: Land;
  /** Replaces the usual match and its bots. */
  script?: Script;
  /** What the player brings to a scripted fight. */
  build?: Partial<Build>;
}

/**
 * A running match and the people connected to it. The Cloudflare room and the in-browser
 * practice mode both use this class; only the way messages travel is different.
 */
export class Room {
  readonly world: World;
  private readonly clients = new Map<number, Client>();
  private readonly watchers = new Set<(data: string) => void>();
  private readonly bots = new Map<number, Brain>();
  private readonly roster = new Map<number, RosterEntry>();
  private events: GameEvent[] = [];
  private nextId = 1;

  constructor(private readonly options: RoomOptions) {
    this.world = new World(options.seed ?? (Math.random() * 2 ** 32) >>> 0, !!options.script, options.land);
    this.balanceBots();
  }

  get humans() { return this.clients.size; }
  get isFull() { return this.clients.size >= C.MAX_PLAYERS; }

  /** Returns the new fighter's id, or 0 if there's no space. */
  join(name: string, color: number, send: Client['send'], close: Client['close'] = () => {}): number {
    if (this.isFull) return 0;
    const id = this.nextId++;
    this.clients.set(id, {
      id, send, close, queue: [], view: 0, lastSeq: 0, starved: 0, silent: 0, lastYaw: 0, spare: MAX_QUEUE,
    });
    this.roster.set(id, { id, name: cleanName(name), color: this.validColor(color), bot: false });
    this.balanceBots();
    this.world.add(id, this.options.build);
    this.sendTo(send, { t: 'w', id, room: this.options.code });
    this.options.script?.begin(this, id);
    this.broadcastRoster();
    return id;
  }

  leave(id: number) {
    if (!this.clients.delete(id)) return;
    this.roster.delete(id);
    this.world.remove(id);
    this.balanceBots();
    this.broadcastRoster();
  }

  /** Receives snapshots without taking part. */
  watch(send: (data: string) => void) {
    this.watchers.add(send);
    this.sendTo(send, { t: 'r', players: [...this.roster.values()] });
  }

  receive(id: number, data: unknown) {
    const c = this.clients.get(id);
    if (!c) return;
    const m = parse(data);
    if (!m) {
      c.close(Close.BadMessage, 'bad message');
      return;
    }
    for (let i = 0; i < m.in.length; i += 3) {
      const seq = m.seq + i / 3;
      if (seq <= c.lastSeq) continue;
      c.lastSeq = seq;
      c.queue.push({
        seq,
        keys: m.in[i] & ALL_KEYS,
        yaw: m.in[i + 1],
        pitch: Math.max(-1.5, Math.min(1.5, m.in[i + 2])),
      });
    }
    // One tick of play costs one input, so flooding the queue gains nothing.
    if (c.queue.length > MAX_QUEUE) c.queue.splice(0, c.queue.length - MAX_QUEUE);
    c.view = m.view;
    c.silent = 0;
  }

  step() {
    const { world } = this;
    for (const c of [...this.clients.values()]) {
      const p = world.players.get(c.id)!;
      if (!this.options.local && ++c.silent > C.IDLE_KICK_TICKS) {
        c.close(Close.Idle, 'idle');
        this.leave(c.id);
        continue;
      }
      // Catch up when messages arrive in a bunch, and work off any backlog a hiccup leaves behind.
      const secondUp = world.tick % C.TICK_RATE === 0;
      const n = c.queue.length > 6 || (secondUp && c.spare >= 1) ? 2 : 1;
      if (secondUp) c.spare = MAX_QUEUE;
      for (let i = 0; i < n; i++) {
        const input = c.queue.shift();
        if (input) {
          c.starved = 0;
          c.lastYaw = input.yaw;
          p.ack = input.seq;
          world.stepFighter(p, input, c.view);
        } else if (++c.starved > STARVE_TICKS) {
          world.stepFighter(p, { keys: 0, yaw: c.lastYaw || p.yaw, pitch: p.pitch });
        }
      }
      c.spare = Math.min(c.spare, c.queue.length);
    }
    const crowd = new Map<number, number>();
    for (const b of this.bots.values()) crowd.set(b.targetId, (crowd.get(b.targetId) ?? 0) + 1);
    for (const bot of this.bots.values()) {
      const before = bot.targetId;
      const input = bot.think(world, crowd);
      if (bot.targetId !== before) {
        crowd.set(before, crowd.get(before)! - 1);
        crowd.set(bot.targetId, (crowd.get(bot.targetId) ?? 0) + 1);
      }
      world.stepFighter(world.players.get(bot.id)!, input);
    }
    world.endTick();
    this.options.script?.step([...world.events]);
    this.events.push(...world.events);
    world.events = [];

    if (world.tick % C.SNAPSHOT_EVERY === 0) {
      this.broadcast(snapshot(world, this.events));
      this.events = [];
    }
  }

  /** Adds a character to a scripted fight. */
  addCharacter(who: Omit<RosterEntry, 'id' | 'bot'>, build: Partial<Build>, brain: (id: number) => Brain): number {
    const id = this.nextId++;
    this.bots.set(id, brain(id));
    this.roster.set(id, { ...who, id, bot: true });
    this.world.add(id, build);
    this.broadcastRoster();
    return id;
  }

  /** Changes how somebody looks, for everybody watching. */
  dress(id: number, change: Pick<RosterEntry, 'garb' | 'quilt'>) {
    const r = this.roster.get(id);
    if (!r || (r.garb === change.garb && r.quilt === change.quilt)) return;
    Object.assign(r, change);
    this.broadcastRoster();
  }

  nameOf(id: number) { return this.roster.get(id)?.name ?? ''; }
  colorOf(id: number) { return this.roster.get(id)?.color; }

  removeCharacter(id: number) {
    this.bots.delete(id);
    this.roster.delete(id);
    this.world.remove(id);
    this.broadcastRoster();
  }

  private balanceBots() {
    if (this.options.script) return;
    const friendsOnly = this.options.isPrivate && this.clients.size > 1;
    const target = friendsOnly ? 0 : Math.max(0, C.BOT_FILL - this.clients.size);
    while (this.bots.size > target) {
      const id = [...this.bots.keys()].pop()!;
      this.bots.delete(id);
      this.roster.delete(id);
      this.world.remove(id);
    }
    while (this.bots.size < target) {
      const id = this.nextId++;
      const used = new Set([...this.roster.values()].map((r) => r.name));
      const free = BOT_NAMES.filter((n) => !used.has(n));
      const name = free[Math.floor(this.world.random() * free.length)];
      const skill = this.options.botSkill ?? 0.1 + this.world.random() * 0.4;
      this.bots.set(id, new Bot(id, skill));
      this.roster.set(id, { id, name, color: this.validColor(id), bot: true });
      this.world.add(id);
    }
  }

  private validColor(c: number) {
    const n = C.BLADE_COLORS.length;
    return Number.isInteger(c) ? ((c % n) + n) % n : 0;
  }

  private broadcastRoster() {
    this.broadcast({ t: 'r', players: [...this.roster.values()] });
  }

  private broadcast(m: ServerMessage) {
    const data = JSON.stringify(m);
    for (const c of this.clients.values()) c.send(data);
    for (const send of this.watchers) send(data);
  }

  private sendTo(send: (data: string) => void, m: ServerMessage) {
    send(JSON.stringify(m));
  }
}

/** Anyone can open a WebSocket, so nothing in a message is trusted until it has been checked. */
function parse(data: unknown): ClientMessage | undefined {
  if (typeof data !== 'string' || data.length > 2000) return;
  try {
    const m = JSON.parse(data) as ClientMessage;
    if (m?.t !== 'i' || !Number.isSafeInteger(m.seq) || !Number.isFinite(m.view)) return;
    if (!Array.isArray(m.in) || m.in.length % 3 !== 0 || m.in.length > 3 * MAX_QUEUE) return;
    if (!m.in.every((n) => Number.isFinite(n))) return;
    return m;
  } catch {
    return;
  }
}
