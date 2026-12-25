import { expect } from 'vitest';
import { fresh } from '../src/solo/progress';
import { Vale } from '../src/vale/land';
import { Saga, type ValeNote } from '../src/vale/saga';
import { type ValeSave, freshVale } from '../src/vale/state';
import { CLUES, VILLAGERS } from '../src/vale/tale';
import { play } from './play';

export const land = new Vale();

/** The vale at any point in its story, with short ways to do what a player does. */
export function begin(change: Partial<ValeSave> = {}, progress = fresh(), seed = 5) {
  const saga = new Saga(land, progress, { ...freshVale(), ...change });
  const game = play(saga, {}, seed, land);
  const notes: ValeNote[] = [];
  const still = { keys: 0, yaw: 0, pitch: 0 };
  const wait = (ticks: number, keys = 0, yaw = game.me.yaw) => { for (let i = 0; i < ticks; i++) { game.tick({ ...still, keys, yaw }); notes.push(...saga.takeNotes()); } };
  const stand = (x: number, z: number) => {
    game.room.world.enter(game.id, x, z, land.floor(x, z));
    saga.refit();
    game.me.shield = 0;
    wait(14);
  };
  const use = () => { saga.prompt!.act(); notes.push(...saga.takeNotes()); };
  /** Talks to somebody, giving the answers that start like this, in order. */
  const say = (who: string, ...answers: string[]) => {
    const v = [...VILLAGERS, ...saga.roads.guests].find((x) => x.id === who)!;
    const b = game.room.world.players.get(saga.idOf(who));
    if (!b) { stand(v.day[0] + 1.6, v.day[1] + 0.6); wait(14); }
    const at = game.room.world.players.get(saga.idOf(who))!;
    stand(at.x + 1.3, at.z + 0.5);
    expect(saga.prompt?.text).toBe(`Talk to ${v.name}`);
    use();
    for (let guard = 0; saga.talk && guard < 80; guard++) {
      if (!saga.talk.choices.length) { saga.next(); continue; }
      const next = answers.shift();
      if (next === undefined) { saga.leave(); break; }
      const i = saga.talk.choices.findIndex((c) => c.text.startsWith(next));
      expect(i, `"${next}" among ${saga.talk.choices.map((c) => c.text).join(' / ')}`).toBeGreaterThanOrEqual(0);
      saga.pick(i);
    }
    notes.push(...saga.takeNotes());
    expect(answers).toEqual([]);
  };
  const look = (id: string) => {
    const c = CLUES.find((x) => x.id === id)!;
    stand(c.x + 0.6, c.z + 0.6);
    expect(saga.prompt?.text).toBe('Look closer');
    use();
  };
  /** Gets rid of whatever is fighting you. */
  const win = () => {
    for (let i = 0; i < 40 && saga.fighting; i++) {
      for (const p of [...game.room.world.players.values()]) if (game.room.world.hostile(game.id, p.id)) game.room.world.slay(p.id, game.id);
      game.me.hp = game.me.maxHp;
      wait(5);
    }
    wait(60);
  };
  return { saga, game, notes, wait, stand, use, say, look, win, get me() { return game.me; } };
}
