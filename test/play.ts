import { Bot } from '../src/shared/bot';
import type { Circle, Land } from '../src/shared/land';
import type { Input } from '../src/shared/player';
import { Room, type Script } from '../src/shared/room';
import type { Build, GameEvent } from '../src/shared/world';

/** Plays a scripted fight with somebody steering the player through the same messages a browser sends. */
export function play(script: Script, build: Partial<Build>, seed = 1, land?: Land) {
  const room = new Room({ code: 'TEST', local: true, script, build, seed, land });
  const id = room.join('Pupil', 0, () => {});
  const events: GameEvent[] = [];
  let seq = 0;
  return {
    room, id, events,
    get me() { return room.world.players.get(id)!; },
    tick({ keys, yaw, pitch }: Input) {
      room.receive(id, JSON.stringify({ t: 'i', seq: ++seq, view: room.world.tick, in: [keys, yaw, pitch] }));
      room.step();
    },
  };
}

/** A bot in the player's place, good for judging how hard a fight is. */
export function standIn(id: number, skill: number, ring?: Circle) {
  const bot = new Bot(id, skill, undefined, ring);
  return (room: Room) => bot.think(room.world, new Map());
}
