import { FIELDS, type PlayerState } from './player';
import type { GameEvent, Phase, World } from './world';

/** One of the Quenched, one of those who give the orders, or somebody who has listened to the embers for too long. */
export type Dress = 'quenched' | 'warden' | 'charred';
export interface RosterEntry {
  id: number;
  name: string;
  color: number;
  bot: boolean;
  /** A particular face and robe colour, for characters who should always look the same. */
  look?: number;
  robe?: number;
  /** Not there to fight, so there's no health to show. */
  calm?: boolean;
  /** What sort of creature, if it isn't a person. */
  kind?: string;
  /** What they wear, or what has happened to them, that nobody else has. */
  dress?: Dress;
  /** How big, next to anybody else of the kind. */
  size?: number;
  /** Which robe, if it isn't a plain one, and how many times it has been quilted. */
  garb?: string;
  quilt?: number;
}

/** Browser to room: a run of consecutive inputs, flattened as keys, yaw, pitch, keys, yaw, pitch… */
export type ClientMessage = { t: 'i'; seq: number; view: number; in: number[] };

export type ServerMessage =
  | { t: 'w'; id: number; room: string }
  | { t: 'r'; players: RosterEntry[] }
  | SnapshotMessage;

export interface SnapshotMessage {
  t: 's';
  k: number;
  ph: Phase;
  left: number;
  p: number[][];
  b: number[][];
  e: GameEvent[];
}

/** Reasons a room closes a connection, as WebSocket close codes. */
export const Close = { Idle: 4001, Full: 4002, BadMessage: 4003 } as const;

const round = (n: number) => Math.round(n * 1000) / 1000;

export function snapshot(world: World, events: GameEvent[]): SnapshotMessage {
  return {
    t: 's',
    k: world.tick,
    ph: world.phase,
    left: world.phaseLeft,
    p: [...world.players.values()].map((p) => FIELDS.map((f) => round(p[f]))),
    b: world.blades.map((b) => [b.owner, round(b.x), round(b.y), round(b.z)]),
    e: events,
  };
}

export function decodePlayer(a: number[]): PlayerState {
  const p = {} as PlayerState;
  FIELDS.forEach((f, i) => { p[f] = a[i]; });
  return p;
}

export function cleanName(raw: string | null | undefined): string {
  // Control and direction-override characters could scramble other players' screens.
  const s = (raw ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, 16).join('') || 'Novice';
}

export const ROOM_CODE = /^[A-Z2-9]{5}$/;
export function newRoomCode(random: () => number = Math.random): string {
  // No I, O, 0 or 1: codes get read out loud.
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 5 }, () => letters[Math.floor(random() * letters.length)]).join('');
}
