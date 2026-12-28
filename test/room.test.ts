import { describe, expect, it } from 'vitest';
import { Session } from '../src/client/session';
import * as C from '../src/shared/config';
import { type Input, Key } from '../src/shared/player';
import { Close, cleanName, newRoomCode, ROOM_CODE } from '../src/shared/protocol';
import { Room } from '../src/shared/room';

/** Connects sessions to a room over a fake network with delay and jitter, on a fake clock. */
class Lab {
  now = 1000;
  private mail: Array<{ at: number; go: () => void }> = [];
  private lastAt = new Map<string, number>();
  private roomDue = 1000;
  sent = 0;
  constructor(readonly room: Room, private delay: number, private jitter: number) {}

  private post(lane: string, go: () => void) {
    // TCP keeps order, so a late message also holds up the ones behind it.
    const at = Math.max(this.now + this.delay + Math.random() * this.jitter, this.lastAt.get(lane) ?? 0);
    this.lastAt.set(lane, at);
    this.mail.push({ at, go });
  }

  /** Holds up everything in both directions for a moment. */
  hiccup(ms: number) {
    for (const lane of this.lastAt.keys()) this.lastAt.set(lane, this.now + ms);
  }

  connect(name: string) {
    const s = new Session();
    const id = this.room.join(name, 0, (d) => this.post(`down${name}`, () => s.receive(d, this.now)));
    s.attach({
      send: (d) => { this.sent++; this.post(`up${name}`, () => this.room.receive(id, d)); },
      close: () => {},
    });
    return s;
  }

  run(seconds: number, drive: Array<[Session, (t: number) => Input]>) {
    const frame = 1000 / 60;
    for (let t = 0; t < seconds; t += frame / 1000) {
      this.now += frame;
      const due = this.mail.filter((m) => m.at <= this.now).sort((a, b) => a.at - b.at);
      this.mail = this.mail.filter((m) => m.at > this.now);
      for (const m of due) m.go();
      while (this.roomDue <= this.now) { this.room.step(); this.roomDue += 1000 / C.TICK_RATE; }
      for (const [s, f] of drive) { const input = f(t); s.update(frame / 1000, () => input, this.now); }
    }
  }
}

const quiet = (o = {}) => new Room({ code: 'TESTS', isPrivate: true, seed: 3, ...o });
const still = (): Input => ({ keys: 0, yaw: 0, pitch: 0 });

describe('prediction over a laggy connection', () => {
  it('needs almost no correction while running, jumping and dashing', () => {
    const lab = new Lab(quiet(), 60, 25);
    const a = lab.connect('Ann');
    const b = lab.connect('Ben');
    lab.run(0.5, [[a, still], [b, still]]);
    Object.assign(lab.room.world.players.get(a.id)!, { x: 5, z: 0 });
    lab.run(1, [[a, still], [b, still]]);
    a.correction = 0; // moving them by hand just now counted as one
    let worst = 0;
    const dance = (t: number): Input => {
      worst = Math.max(worst, a.correction);
      return {
        keys: Key.Forward | (Math.floor(t * 2) % 3 === 0 ? Key.Jump : 0) | (Math.floor(t) % 4 === 1 ? Key.Dash : 0),
        yaw: t * 4, // tight circles, so we stay on the platform
        pitch: 0,
      };
    };
    lab.run(8, [[a, dance], [b, still]]);
    console.log('worst correction (m)', worst.toFixed(4));
    expect(worst).toBeLessThan(0.1);
  });

  it('agrees with the room once everything has arrived', () => {
    const lab = new Lab(quiet(), 80, 40);
    const a = lab.connect('Ann');
    const b = lab.connect('Ben');
    lab.run(1, [[a, still], [b, still]]);
    lab.run(3, [[a, (t) => ({ keys: Key.Forward | Key.Attack, yaw: t * 3, pitch: 0 })], [b, still]]);
    lab.run(2, [[a, still], [b, still]]);
    const truth = lab.room.world.players.get(a.id)!;
    expect(Math.hypot(a.me!.x - truth.x, a.me!.z - truth.z)).toBeLessThan(0.02);
  });

  it('recovers its normal delay after a connection hiccup', () => {
    const lab = new Lab(quiet(), 30, 5);
    const a = lab.connect('Ann');
    const b = lab.connect('Ben');
    const walk = (t: number): Input => ({ keys: Key.Forward, yaw: t * 4, pitch: 0 });
    Object.assign([...lab.room.world.players.values()][0], { x: 5, z: 0 });
    lab.run(4, [[a, walk], [b, still]]);
    const normal = a.delay;
    lab.hiccup(400);
    lab.run(10, [[a, walk], [b, still]]);
    console.log('delay before and after a 400 ms hiccup (60 ms round trip)', normal.toFixed(0), a.delay.toFixed(0));
    expect(normal).toBeLessThan(170);
    expect(a.delay).toBeLessThan(normal + 25);
  });

  it('stays inside the free-plan message budget', () => {
    const lab = new Lab(quiet(), 40, 10);
    const a = lab.connect('Ann');
    lab.run(1, [[a, still]]);
    lab.sent = 0;
    lab.run(10, [[a, (t) => ({ keys: Key.Forward, yaw: t * 2, pitch: 0 })]]);
    expect(lab.sent / 10).toBeLessThanOrEqual(10.5);
    lab.run(3, [[a, still]]);
    lab.sent = 0;
    lab.run(10, [[a, still]]);
    expect(lab.sent).toBe(0);
  });
});

describe('rooms', () => {
  it('bots fill a public room and step aside for people', () => {
    const room = new Room({ code: 'TESTS', seed: 1 });
    expect(room.world.players.size).toBe(4);
    for (let i = 0; i < 6; i++) room.join(`P${i}`, 0, () => {});
    expect(room.world.players.size).toBe(6);
  });

  it('bots leave a private room when a friend arrives', () => {
    const room = quiet();
    const first = room.join('Ann', 0, () => {});
    expect(room.world.players.size).toBe(4);
    room.join('Ben', 0, () => {});
    expect(room.world.players.size).toBe(2);
    room.leave(first);
    expect(room.world.players.size).toBe(4);
  });

  it('turns the ninth player away', () => {
    const room = quiet();
    for (let i = 0; i < 8; i++) expect(room.join(`P${i}`, 0, () => {})).toBeGreaterThan(0);
    expect(room.join('late', 0, () => {})).toBe(0);
  });

  it('drops people who have wandered off', () => {
    const room = quiet();
    let code = 0;
    room.join('Ann', 0, () => {}, (c) => { code = c; });
    for (let i = 0; i <= C.IDLE_KICK_TICKS + 1; i++) room.step();
    expect(code).toBe(Close.Idle);
    expect(room.humans).toBe(0);
  });

  it.each([
    'nonsense', '{}', '{"t":"i"}', '{"t":"i","seq":1,"view":0,"in":[1,2]}',
    '{"t":"i","seq":1,"view":0,"in":[1,null,0]}', `{"t":"i","seq":1,"view":0,"in":[${'0,'.repeat(3000)}0]}`,
  ])('closes the connection on a malformed message: %.40s', (bad) => {
    const room = quiet();
    let code = 0;
    const id = room.join('Ann', 0, () => {}, (c) => { code = c; });
    room.receive(id, bad);
    expect(code).toBe(Close.BadMessage);
  });

  it('flooding inputs does not make anyone faster', () => {
    const room = quiet();
    const id = room.join('Ann', 0, () => {});
    room.join('Ben', 0, () => {});
    const p = room.world.players.get(id)!;
    Object.assign(p, { x: 0, z: 12 });
    let seq = 1;
    for (let i = 0; i < 30; i++) {
      room.receive(id, JSON.stringify({ t: 'i', seq, view: 0, in: Array(20).fill([Key.Forward, 0, 0]).flat() }));
      seq += 20;
      room.step();
    }
    // One second at running speed, with a little room for the catch-up allowance.
    expect(12 - p.z).toBeLessThan(C.RUN_SPEED * 2.1);
  });
});

describe('bots', () => {
  it('win with swords and ring-outs alike, and rarely fall off unaided', () => {
    const how: Record<string, number> = { blade: 0, throw: 0, fall: 0 };
    let alone = 0;
    for (const seed of [11, 5, 99]) {
      const room = new Room({ code: 'TESTS', seed });
      room.watch((d) => {
        const m = JSON.parse(d);
        for (const e of m.e ?? []) if (e[0] === 'kill') { how[e[3]]++; if (e[2] === 0) alone++; }
      });
      for (let i = 0; i < C.TICK_RATE * 240; i++) room.step();
    }
    const total = how.blade + how.throw + how.fall;
    console.log('bot match', how, 'fell unaided', alone);
    expect(total).toBeGreaterThan(45);
    expect((how.blade + how.throw) / total).toBeGreaterThan(0.5);
    expect(how.fall / total).toBeGreaterThan(0.08);
    expect(alone / total).toBeLessThan(0.15);
  });
});

describe('text from players', () => {
  it('names are trimmed and cleaned', () => {
    expect(cleanName('  \u202eAda\u0000   Lovelace the First ')).toBe('Ada Lovelace the');
    expect(cleanName('')).toBe('Novice');
  });
  it('room codes match the pattern the server accepts', () => {
    for (let i = 0; i < 200; i++) expect(newRoomCode()).toMatch(ROOM_CODE);
  });
});
