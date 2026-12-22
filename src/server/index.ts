import { DurableObject } from 'cloudflare:workers';
import { TICK_RATE } from '../shared/config';
import { Close, ROOM_CODE, newRoomCode } from '../shared/protocol';
import { Room } from '../shared/room';

export interface Env {
  ROOM: DurableObjectNamespace<RoomObject>;
  LOBBY: DurableObjectNamespace<LobbyObject>;
}

/** Everything except these two routes is a static file and never reaches this code. */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/quick') {
      if (request.method !== 'POST') return new Response('Use POST', { status: 405 });
      const code = await env.LOBBY.getByName('lobby').findRoom();
      return Response.json({ code });
    }

    const room = url.pathname.match(/^\/ws\/([^/]+)$/)?.[1];
    if (room) {
      if (!ROOM_CODE.test(room)) return new Response('Unknown room code', { status: 404 });
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      // Other websites must not be able to spend this account's free quota.
      const origin = request.headers.get('Origin');
      if (!origin || new URL(origin).host !== url.host) return new Response('Wrong origin', { status: 403 });
      return env.ROOM.getByName(room).fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;

/** Stored on each socket. `match` stops a socket from an earlier match steering someone in this one. */
interface Seat { id: number; match: string }

/**
 * One match. While anybody is connected it ticks 30 times a second, which is what uses up the
 * free plan's daily duration. As soon as the room is empty the timer stops and Cloudflare can
 * unload it, so an unused room costs nothing.
 */
export class RoomObject extends DurableObject<Env> {
  private room?: Room;
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private owed = 0;
  private code = '';
  private match = '';
  private isPublic = false;
  private lastReport = 0;

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);

    if (!this.room) {
      this.code = url.pathname.split('/').pop()!;
      this.isPublic = url.searchParams.has('public');
      this.match = crypto.randomUUID();
      this.room = new Room({ code: this.code, isPrivate: !this.isPublic });
    }
    const id = this.room.join(
      url.searchParams.get('name') ?? '',
      Number(url.searchParams.get('color')),
      (data) => { try { server.send(data); } catch { /* already closing; webSocketClose tidies up */ } },
      (code, reason) => { try { server.close(code, reason); } catch { /* already closed */ } },
    );
    if (!id) {
      server.close(Close.Full, 'room is full');
      return new Response(null, { status: 101, webSocket: client });
    }
    server.serializeAttachment({ id, match: this.match } satisfies Seat);
    this.start();
    this.report();
    return new Response(null, { status: 101, webSocket: client });
  }

  override webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const seat = ws.deserializeAttachment() as Seat | null;
    if (!seat) return;
    if (!this.room || seat.match !== this.match) {
      // The room was restarted (a new deploy, say) and the match is gone. The browser will reconnect.
      ws.close(1012, 'room restarted');
      return;
    }
    this.room.receive(seat.id, data);
  }

  override webSocketClose(ws: WebSocket) {
    this.drop(ws);
  }

  override webSocketError(ws: WebSocket) {
    this.drop(ws);
  }

  private drop(ws: WebSocket) {
    const seat = ws.deserializeAttachment() as Seat | null;
    if (!seat || !this.room || seat.match !== this.match) return;
    this.room.leave(seat.id);
    this.report();
    this.stopIfEmpty();
  }

  private start() {
    if (this.timer) return;
    this.last = Date.now();
    this.owed = 0;
    this.timer = setInterval(() => this.run(), 1000 / TICK_RATE);
  }

  private run() {
    const now = Date.now();
    this.owed = Math.min(this.owed + ((now - this.last) * TICK_RATE) / 1000, 6);
    this.last = now;
    while (this.owed >= 1) {
      this.owed--;
      this.room!.step();
    }
    if (this.room!.humans === 0 || now - this.lastReport > 60_000) this.report();
    this.stopIfEmpty();
  }

  private stopIfEmpty() {
    if (!this.room || this.room.humans > 0) return;
    clearInterval(this.timer);
    this.timer = null;
    this.room = undefined;
  }

  /** Tells the lobby how busy this room is, so quick play can fill it. Private rooms stay unlisted. */
  private report() {
    this.lastReport = Date.now();
    if (!this.isPublic || !this.room) return;
    this.ctx.waitUntil(this.env.LOBBY.getByName('lobby').report(this.code, this.room.humans));
  }
}

const STALE_MS = 150_000;
/** Leaves space in a public room for friends following an invite link. */
const QUICK_PLAY_LIMIT = 7;

/** Remembers which public rooms are open. Fewer, fuller rooms are more fun and use less quota. */
export class LobbyObject extends DurableObject<Env> {
  private rooms = new Map<string, { humans: number; seen: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.rooms = (await ctx.storage.get<typeof this.rooms>('rooms')) ?? new Map();
    });
  }

  async findRoom(): Promise<string> {
    const now = Date.now();
    let best: string | undefined;
    let most = -1;
    for (const [code, r] of this.rooms) {
      if (now - r.seen > STALE_MS) this.rooms.delete(code);
      else if (r.humans < QUICK_PLAY_LIMIT && r.humans > most) {
        best = code;
        most = r.humans;
      }
    }
    const code = best ?? newRoomCode();
    // Count the newcomer now, so people pressing the button together land in the same room.
    this.rooms.set(code, { humans: Math.max(most, 0) + 1, seen: now });
    await this.ctx.storage.put('rooms', this.rooms);
    return code;
  }

  async report(code: string, humans: number): Promise<void> {
    if (humans > 0) this.rooms.set(code, { humans, seen: Date.now() });
    else this.rooms.delete(code);
    await this.ctx.storage.put('rooms', this.rooms);
  }
}
