import type { Room, Script } from '../shared/room';
import type { GameEvent } from '../shared/world';

/** A spot to walk to, drawn as a column of light. */
export interface Marker { x: number; y: number; z: number; r: number }
/** Warns that somebody is about to strike: a ring that closes from 1 to 0. */
export interface Cue {
  by: number;
  left: number;
  /** Radius of the ground the blow will cover, when it's worth showing. */
  reach?: number;
}
export interface Tally { label: string; xp: number }

/** Everything the screen shows about a scripted fight. */
export interface Status {
  title: string;
  /** Which of how many, for a series. */
  part?: [number, number];
  /** What to do now. Words in {braces} are controls, shown as keys or as button names. */
  goal: string;
  /** A correction, when the last attempt nearly worked. */
  hint: string;
  done: number;
  total: number;
  /** Ticks left, in a fight against the clock. */
  left?: number;
  boss?: { name: string; hp: number; maxHp: number };
  marker?: Marker;
  cue?: Cue;
  outcome?: 'won' | 'lost';
  /** The outcome has had time to sink in. */
  over: boolean;
  /** Who or what ended it, when lost. */
  why: string;
  tally: Tally[];
}

const SETTLE_TICKS = 50;

export abstract class Scenario implements Script {
  readonly status: Status;
  protected room!: Room;
  protected me = 0;
  protected tick = 0;
  private endedAt = 0;

  constructor(title: string) {
    this.status = { title, goal: '', hint: '', done: 0, total: 1, over: false, why: '', tally: [] };
  }

  begin(room: Room, me: number) {
    this.room = room;
    this.me = me;
    this.start();
  }

  step(events: GameEvent[]) {
    this.tick++;
    if (this.status.outcome) this.status.over = this.tick - this.endedAt > SETTLE_TICKS;
    this.run(events);
  }

  protected end(outcome: 'won' | 'lost', why = '') {
    if (this.status.outcome) return;
    Object.assign(this.status, { outcome, why, cue: undefined, marker: undefined });
    this.endedAt = this.tick;
  }

  protected get world() { return this.room.world; }
  protected get player() { return this.world.players.get(this.me)!; }
  protected abstract start(): void;
  protected abstract run(events: GameEvent[]): void;
}
