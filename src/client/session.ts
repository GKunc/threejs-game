import * as C from '../shared/config';
import { ARENA, type Land } from '../shared/land';
import { type Input, type PlayerState, URGENT_KEYS, isAlive, stepPlayer } from '../shared/player';
import {
  type ClientMessage, type RosterEntry, type ServerMessage, type SnapshotMessage, decodePlayer,
} from '../shared/protocol';
import type { GameEvent, Phase } from '../shared/world';

export interface Transport {
  send(data: string): void;
  close(): void;
}

interface Frame { tick: number; players: Map<number, PlayerState>; blades: Map<number, number[]> }

/** What to draw this frame. Positions are smoothed; `actionT` may be fractional. */
export interface View { players: PlayerState[]; blades: number[][] }

const HISTORY = 24;
const REST_TICKS = 20;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

/**
 * The browser's side of a match. Your own fighter is simulated ahead of the server so it reacts
 * instantly, then corrected; everyone else is drawn slightly in the past so they move smoothly.
 */
export class Session {
  id = 0;
  roomCode = '';
  roster = new Map<number, RosterEntry>();
  phase: Phase = 'fight';
  ticksLeft = C.MATCH_TICKS;
  me?: PlayerState;
  /** How long the room takes to confirm an input, in milliseconds: network time plus about 100 ms of batching. */
  delay = 0;
  /** Largest recent prediction correction in metres. Used by the tests. */
  correction = 0;
  onEvents: (events: GameEvent[]) => void = () => {};
  onRoster: () => void = () => {};

  /** Has to be the same ground the room uses, or prediction would walk into walls that aren't there. */
  land: Land = ARENA;

  private transport?: Transport;
  private previous?: PlayerState;
  private pending: Array<{ seq: number; input: Input; at: number }> = [];
  private outbox: number[] = [];
  private outboxSeq = 0;
  private seq = 0;
  private lastInput: Input = { keys: 0, yaw: 0, pitch: 0 };
  private restFor = 0;
  private accumulator = 0;
  private frames: Frame[] = [];
  private clockOffset?: number;
  private slip = { x: 0, y: 0, z: 0 };

  attach(transport: Transport) {
    this.transport = transport;
  }

  close() {
    this.transport?.close();
  }

  receive(data: string, now: number) {
    const m = JSON.parse(data) as ServerMessage;
    if (m.t === 'w') {
      this.id = m.id;
      this.roomCode = m.room;
    } else if (m.t === 'r') {
      this.roster = new Map(m.players.map((p) => [p.id, p]));
      this.onRoster();
    } else {
      this.onSnapshot(m, now);
    }
  }

  private onSnapshot(m: SnapshotMessage, now: number) {
    const players = new Map(m.p.map((a) => { const p = decodePlayer(a); return [p.id, p] as const; }));
    this.frames.push({ tick: m.k, players, blades: new Map(m.b.map((b) => [b[0], b])) });
    if (this.frames.length > HISTORY) this.frames.shift();
    this.phase = m.ph;
    this.ticksLeft = m.left;

    // Track the room's clock. Nudge towards it rather than jumping on every late message.
    const offset = m.k - (now / 1000) * C.TICK_RATE;
    if (this.clockOffset === undefined || Math.abs(offset - this.clockOffset) > 10) this.clockOffset = offset;
    else this.clockOffset += (offset - this.clockOffset) * (offset > this.clockOffset ? 0.2 : 0.05);

    const truth = players.get(this.id);
    if (truth) this.reconcile(truth, now);
    if (m.e.length) this.onEvents(m.e);
  }

  /** Adopts the room's version of us, then replays whatever it hasn't seen yet. */
  private reconcile(truth: PlayerState, now: number) {
    const before = this.me && { x: this.me.x, y: this.me.y, z: this.me.z, alive: isAlive(this.me) };
    while (this.pending.length && this.pending[0].seq <= truth.ack) {
      const done = this.pending.shift()!;
      if (done.seq === truth.ack) this.delay = lerp(this.delay || now - done.at, now - done.at, 0.1);
    }
    const next = { ...truth };
    let prior = { ...truth };
    for (const { input } of this.pending) {
      prior = { ...next };
      stepPlayer(next, input, this.land);
    }
    this.me = next;
    this.previous = this.pending.length ? prior : { ...next };
    if (!before) return;

    const dx = before.x - next.x;
    const dy = before.y - next.y;
    const dz = before.z - next.z;
    const error = Math.hypot(dx, dy, dz);
    this.correction = Math.max(this.correction * 0.95, error);
    // Hide small corrections by easing them out. Teleports (respawning) should look like teleports.
    if (error < 4 && before.alive === isAlive(next)) {
      this.slip.x += dx; this.slip.y += dy; this.slip.z += dz;
    } else {
      this.slip = { x: 0, y: 0, z: 0 };
    }
  }

  /** Advances local time. Call once per rendered frame. `read` says what to do in each tick that has come due, and there may be none. */
  update(dt: number, read: () => Input, now: number) {
    this.accumulator = Math.min(this.accumulator + dt, 0.25);
    while (this.accumulator >= C.DT) {
      this.accumulator -= C.DT;
      const input = read();
      if (this.me) this.localTick(this.me, input, now);
    }
    const keep = Math.exp(-12 * dt);
    this.slip.x *= keep; this.slip.y *= keep; this.slip.z *= keep;
  }

  private localTick(me: PlayerState, input: Input, now: number) {
    const last = this.lastInput;
    const same = input.keys === last.keys && input.yaw === last.yaw && input.pitch === last.pitch;
    this.restFor = same && input.keys === 0 ? this.restFor + 1 : 0;
    this.lastInput = { ...input };
    // Standing still costs nothing: the room keeps an unattended fighter ticking by itself.
    if (this.restFor > REST_TICKS) {
      this.flush(now);
      return;
    }

    const seq = ++this.seq;
    this.previous = { ...me };
    stepPlayer(me, input, this.land);
    this.pending.push({ seq, input: { ...input }, at: now });
    if (this.pending.length > 90) this.pending.shift();

    if (this.outbox.length === 0) this.outboxSeq = seq;
    this.outbox.push(input.keys, input.yaw, input.pitch);
    const urgent = (input.keys & ~last.keys & URGENT_KEYS) !== 0;
    if (urgent || this.outbox.length >= C.INPUT_BATCH * 3) this.flush(now);
  }

  private flush(now: number) {
    if (this.outbox.length === 0) return;
    const m: ClientMessage = {
      t: 'i', seq: this.outboxSeq, view: Math.round(this.viewTick(now) * 10) / 10, in: this.outbox,
    };
    this.transport?.send(JSON.stringify(m));
    this.outbox = [];
  }

  private viewTick(now: number) {
    return (now / 1000) * C.TICK_RATE + (this.clockOffset ?? 0) - C.INTERP_TICKS;
  }

  view(now: number): View {
    const players: PlayerState[] = [];
    const tick = this.viewTick(now);
    const { frames } = this;
    if (frames.length === 0) return { players, blades: [] };

    let i = frames.length - 1;
    while (i > 0 && frames[i - 1].tick > tick) i--;
    const b = frames[i];
    const a = frames[Math.max(0, i - 1)];
    const t = b === a ? 1 : Math.max(0, Math.min(1, (tick - a.tick) / (b.tick - a.tick)));

    for (const [id, pb] of b.players) {
      if (id === this.id) continue;
      const pa = a.players.get(id);
      const jumped = !pa || Math.hypot(pb.x - pa.x, pb.z - pa.z) > 5;
      if (jumped) {
        players.push(pb);
        continue;
      }
      const base = t < 0.5 ? pa : pb;
      const at = tick - (t < 0.5 ? a.tick : b.tick);
      players.push({
        ...base,
        x: lerp(pa.x, pb.x, t), y: lerp(pa.y, pb.y, t), z: lerp(pa.z, pb.z, t),
        yaw: lerpAngle(pa.yaw, pb.yaw, t), pitch: lerp(pa.pitch, pb.pitch, t),
        actionT: Math.max(0, base.actionT + Math.max(-2, Math.min(2, at))),
      });
    }
    if (this.me && this.previous) {
      const k = this.accumulator / C.DT;
      const p = this.previous;
      const m = this.me;
      const near = Math.hypot(m.x - p.x, m.z - p.z) < 5;
      const f = near ? k : 1;
      players.push({
        ...m,
        x: lerp(p.x, m.x, f) + this.slip.x,
        y: lerp(p.y, m.y, f) + this.slip.y,
        z: lerp(p.z, m.z, f) + this.slip.z,
        actionT: Math.max(0, m.actionT - 1 + k),
      });
    }

    const blades: number[][] = [];
    for (const [owner, bb] of b.blades) {
      const ba = a.blades.get(owner);
      blades.push(ba ? [owner, lerp(ba[1], bb[1], t), lerp(ba[2], bb[2], t), lerp(ba[3], bb[3], t)] : bb);
    }
    return { players, blades };
  }
}
