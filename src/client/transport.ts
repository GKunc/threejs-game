import * as C from '../shared/config';
import { Close } from '../shared/protocol';
import { Room, type RoomOptions } from '../shared/room';
import type { Session, Transport } from './session';

/** GitHub Pages only hands out files. There's no server behind it to run rooms, so that build is for playing alone. */
export const ONLINE = import.meta.env.MODE !== 'pages';

/** Runs a whole room inside the browser. Practice and the menu backdrop use it, so neither touches the server. */
export class LocalRoom implements Transport {
  private readonly room: Room;
  private readonly id: number;
  private owed = 0;

  constructor(session: Session, player?: { name: string; color: number }, options: Partial<RoomOptions> = {}) {
    this.room = new Room({ ...options, code: 'LOCAL', local: true });
    if (options.land) session.land = options.land;
    const receive = (data: string) => session.receive(data, performance.now());
    if (player) this.id = this.room.join(player.name, player.color, receive);
    else {
      this.id = 0;
      this.room.watch(receive);
    }
    session.attach(this);
  }

  update(dt: number) {
    this.owed = Math.min(this.owed + dt * C.TICK_RATE, 8);
    while (this.owed >= 1) {
      this.owed--;
      this.room.step();
    }
  }

  send(data: string) { this.room.receive(this.id, data); }
  close() {}
}

export async function findQuickRoom(): Promise<string> {
  const r = await fetch('/api/quick', { method: 'POST' });
  if (!r.ok) throw new Error(BUSY);
  return ((await r.json()) as { code: string }).code;
}

const BUSY = "Online play can't be reached. The server may have used up today's free allowance, which resets at midnight UTC. Practice still works.";

/** Connects to a room on the server. Resolves once we're in, rejects with something worth showing people. */
export function joinRoom(
  session: Session, code: string, player: { name: string; color: number }, isPublic: boolean, onLost: (why: string) => void,
): Promise<void> {
  const q = new URLSearchParams({ name: player.name, color: String(player.color) });
  if (isPublic) q.set('public', '1');
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${code}?${q}`);
  session.attach({ send: (d) => { if (ws.readyState === WebSocket.OPEN) ws.send(d); }, close: () => ws.close() });

  return new Promise((resolve, reject) => {
    let joined = false;
    const giveUp = setTimeout(() => ws.close(), 10_000);
    ws.onmessage = (e) => {
      session.receive(e.data as string, performance.now());
      if (!joined && session.id) {
        joined = true;
        clearTimeout(giveUp);
        resolve();
      }
    };
    ws.onclose = (e) => {
      clearTimeout(giveUp);
      const why = e.code === Close.Full ? 'That room is full. Try quick play, or start a new room with friends.'
        : e.code === Close.Idle ? 'You were away for a while, so your place was given up.'
        : joined ? 'The connection to the match was lost.' : BUSY;
      if (joined) onLost(why);
      else reject(new Error(why));
    };
  });
}
