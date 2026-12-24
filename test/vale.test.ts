import { describe, expect, it } from 'vitest';
import { Action, Key, Trait, has, isAlive } from '../src/shared/player';
import { fresh, hasDone } from '../src/solo/progress';
import { BEASTS } from '../src/vale/beasts';
import { EDGE, Vale } from '../src/vale/land';
import { PANES } from '../src/vale/panes';
import { CHESTS, HEARTHS, PLACES, TRAILS } from '../src/vale/places';
import { Saga, type ValeNote } from '../src/vale/saga';
import { type ValeSave, freshVale, maxDraughts, parseVale } from '../src/vale/state';
import { CLUES, NOTICES, QUESTS, STAGES, TALK, VILLAGERS } from '../src/vale/tale';
import { play } from './play';

const land = new Vale();

function begin(change: Partial<ValeSave> = {}, progress = fresh()) {
  const saga = new Saga(land, progress, { ...freshVale(), ...change });
  const game = play(saga, {}, 5, land);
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
    const v = VILLAGERS.find((x) => x.id === who)!;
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

describe('the land', () => {
  it('has dry, open ground at every place, hearth and chest', () => {
    for (const p of [...PLACES, ...HEARTHS, ...CHESTS]) expect(land.heightAt(p.x, p.z), JSON.stringify(p)).toBeGreaterThan(0.3);
    for (const v of VILLAGERS) for (const at of [v.day, v.evening]) {
      if (!at) continue;
      const y = land.heightAt(at[0], at[1]);
      expect(land.near(at[0], at[1]).some((s) => !s.gone && s.top > y + 0.4 && Math.hypot(s.ax - at[0], s.az - at[1]) < s.r + 0.4 && s.ax === s.bx), v.id).toBe(false);
    }
  });

  it('can be walked along every road, and nobody ends up inside the mountains', () => {
    for (const road of land.roads) {
      const { game, saga, me } = begin();
      void me;
      land.boom.gone = true;
      const [x, z] = road[0];
      game.room.world.enter(game.id, x + 2.4, z + 2, land.floor(x + 2.4, z + 2));
      let at = 1;
      let ticks = 0;
      let stuck = 0;
      let [lx, lz] = [game.me.x, game.me.z];
      while (at < road.length && ticks++ < 3200) {
        const [gx, gz] = road[at];
        const p = game.me;
        if (Math.hypot(gx - p.x, gz - p.z) < 3) { at++; continue; }
        p.hp = p.maxHp;
        if (ticks % 20 === 0) {
          stuck = Math.hypot(p.x - lx, p.z - lz) < 1 ? 14 : stuck;
          [lx, lz] = [p.x, p.z];
        }
        // Around whatever's in the way, like anybody would.
        game.tick({ keys: Key.Forward | (stuck-- > 0 ? Key.Right : 0), yaw: Math.atan2(-(gx - p.x), -(gz - p.z)), pitch: 0 });
        saga.takeNotes();
        if (Math.hypot(gx, gz) > EDGE - 20) break;
      }
      expect(at, `road from ${road[0]} got to ${game.me.x.toFixed(0)}, ${game.me.z.toFixed(0)}`).toBeGreaterThanOrEqual(road.length - (Math.hypot(...road[road.length - 1]) > EDGE - 20 ? 6 : 0));
    }
    for (let a = 0; a < 6.28; a += 0.4) {
      const { game } = begin();
      game.room.world.enter(game.id, Math.sin(a) * 330, Math.cos(a) * 330, land.floor(Math.sin(a) * 330, Math.cos(a) * 330));
      for (let i = 0; i < 500; i++) game.tick({ keys: Key.Forward, yaw: a + Math.PI, pitch: 0 });
      expect((game.me.x ** 4 + game.me.z ** 4) ** 0.25).toBeLessThanOrEqual(EDGE + 0.5);
      expect(game.me.y).toBeGreaterThan(-2);
      expect(isAlive(game.me)).toBe(true);
    }
  });

  it('has stepping stones and tracks that lead where they should', () => {
    expect(Math.hypot(TRAILS.mere.at(-1)![0] + 226, TRAILS.mere.at(-1)![1] - 146)).toBeLessThan(12);
    expect(Math.hypot(TRAILS.east.at(-1)![0] - 290, TRAILS.east.at(-1)![1] - 86)).toBeLessThan(12);
    expect(PANES.length).toBe(144);
  });
});

describe('what people say', () => {
  it('never leads nowhere', () => {
    for (const [who, { scenes }] of Object.entries(TALK)) {
      expect(VILLAGERS.some((v) => v.id === who), who).toBe(true);
      for (const [id, s] of Object.entries(scenes)) {
        if (s.then) expect(scenes[s.then], `${who}.${id} then ${s.then}`).toBeDefined();
        for (const c of s.ask ?? []) if (typeof c.go === 'string') expect(scenes[c.go], `${who}.${id} go ${c.go}`).toBeDefined();
      }
    }
    for (const n of NOTICES) expect(QUESTS[n.quest].stages[STAGES[n.quest][0]]).toBeDefined();
  });
});

describe('the hart', () => {
  it('comes when called, carries you faster than you can run, and lets you down to fight', () => {
    const g = begin({ flags: ['hart'], quests: { miller: 'reeve' } });
    g.stand(109, 161);
    g.saga.hart.x = 118; g.saga.hart.z = 196; g.saga.hart.state = 'stand';
    g.saga.whistle();
    g.wait(150);
    expect(g.saga.hart.state).toBe('stand');
    expect(Math.hypot(g.saga.hart.x - g.me.x, g.saga.hart.z - g.me.z)).toBeLessThan(3.6);
    g.saga.whistle();
    expect(has(g.me, Trait.Ride)).toBe(true);
    const from = { x: g.me.x, z: g.me.z };
    g.wait(60, Key.Forward | Key.Dash, 0.4);
    expect(Math.hypot(g.me.x - from.x, g.me.z - from.z)).toBeGreaterThan(24);
    expect(g.me.focus).toBeLessThan(90);
    g.wait(3, Key.Attack);
    expect(g.saga.riding).toBe(false);
    g.wait(3);
    g.wait(3, Key.Attack);
    expect(g.me.action).toBe(Action.Swing1);
  });
});

describe('notices', () => {
  it('pays for the hounds on the East Road, clues, trail and all', () => {
    const g = begin({ quests: { miller: 'cart' } });
    g.saga.takeNotice('teeth');
    g.look('harness');
    g.look('prints');
    expect(g.saga.at('teeth')).toBe('trail');
    expect(g.saga.trail.length).toBeGreaterThan(30);
    g.stand(286, 76);
    g.wait(20);
    expect(g.saga.at('teeth')).toBe('den');
    expect(g.saga.fighting).toBe(true);
    g.win();
    expect(g.saga.at('teeth')).toBe('paid');
    const coin = g.saga.save.coin;
    g.say('wilkin', 'The East Road is quiet');
    expect(g.saga.save.coin).toBe(coin + 60);
    expect(hasDone(g.saga.progress, 'quest:teeth')).toBe(true);
  });

  it('lets you settle the door with money, words or a fight', () => {
    const pay = begin({ coin: 40 });
    pay.say('gant', "Here's your thirty");
    expect(land.boom.gone).toBe(true);
    expect(pay.saga.save.coin).toBe(10);
    pay.say('edda', 'The north road is open');
    expect(pay.saga.save.coin).toBe(35);

    const talk = begin({ flags: ['clear:reeds'] });
    expect(land.boom.gone).toBe(false);
    talk.say('gant', 'Open it, and go home');
    expect(talk.saga.has('gate-open')).toBe(true);

    const fight = begin();
    fight.say('gant', "Then I'll open it");
    fight.wait(40);
    expect(fight.saga.fighting).toBe(true);
    fight.win();
    expect(fight.saga.at('toll')).toBe('paid');
  });

  it('counts what was already dealt with', () => {
    const g = begin({ flags: ['clear:reeds'] });
    g.saga.takeNotice('reeds');
    expect(g.saga.at('reeds')).toBe('paid');
    g.say('maud', 'The marsh is safe');
    expect(maxDraughts(g.saga.save)).toBe(3);
  });
});

describe("the miller's son", () => {
  const upToSedge = () => {
    const g = begin();
    g.say('nan', 'Which way');
    expect(g.saga.hart.state).toBe('stand');
    g.say('aldith', "I'll find it");
    for (const c of ['sacks', 'hook', 'canvas']) g.look(c);
    expect(g.saga.at('miller')).toBe('trail');
    g.stand(-222, 136);
    g.wait(5);
    for (const c of ['lanterns', 'name']) g.look(c);
    g.say('osric', 'This was at', 'Is there a way');
    expect(g.saga.at('miller')).toBe('sedge');
    return g;
  };
  const meet = (g: ReturnType<typeof begin>) => {
    g.saga.save.hour = 22;
    g.stand(-224, 143);
    g.wait(30);
    expect(g.saga.fighting).toBe(true);
    const thing = [...g.game.room.world.players.values()].find((p) => p.maxHp === BEASTS.lantern.build.maxHp)!;
    thing.hp = thing.maxHp * 0.2;
    g.me.hp = g.me.maxHp;
    g.wait(2);
    expect(g.saga.talk?.line).toContain('knees');
    g.saga.next();
    return thing;
  };
  const choose = (g: ReturnType<typeof begin>, text: string) => {
    const i = g.saga.talk!.choices.findIndex((c) => c.text.startsWith(text));
    expect(i).toBeGreaterThanOrEqual(0);
    g.saga.pick(i);
    g.wait(60);
  };

  it('can be ended, and paid for', () => {
    const g = upToSedge();
    meet(g);
    expect(g.saga.talk!.choices.some((c) => c.text.startsWith('Hold'))).toBe(false);
    choose(g, 'End it');
    expect(g.notes.some((n) => n.kind === 'ending' && n.lines[2].includes('did not turn'))).toBe(true);
    g.saga.save.hour = 9;
    const coin = g.saga.save.coin;
    g.say('aldith', 'It was Tam');
    expect(g.saga.save.coin).toBe(coin + 120);
    expect(g.saga.lampsLit).toBe(true);
    expect(g.saga.at('miller')).toBe('done');
    g.say('osric', "I'm sorry");
  });

  it('can be put off until there is a better answer', () => {
    const g = upToSedge();
    meet(g);
    choose(g, 'Lower');
    g.wait(300);
    expect(g.saga.fighting).toBe(false);
    expect(g.saga.at('miller')).toBe('sedge');
  });

  it('can be mended with a stolen glass, at a price', () => {
    const g = upToSedge();
    g.say('sedge', 'Can glass', 'Where would');
    g.saga.save.hour = 12;
    g.say('aldith', 'I need the glass');
    expect(g.saga.has('aldith-refused')).toBe(true);
    g.stand(58, 40.4);
    expect(g.saga.prompt?.text).toContain('Take the glass');
    g.use();
    expect(g.saga.has('well-glass')).toBe(false);
    g.saga.save.hour = 23.5;
    g.stand(58, 40.4);
    g.use();
    expect(g.saga.lampsLit).toBe(false);
    meet(g);
    choose(g, 'Hold');
    expect(g.saga.has('tam-home')).toBe(true);
    const most = g.me.maxHp;
    g.saga.save.hour = 10;
    g.say('osric');
    expect(g.me.maxHp).toBe(most + 20);
    g.say('tam', 'Do you remember');
    const coin = g.saga.save.coin;
    g.say('aldith');
    expect(g.saga.save.coin).toBe(coin);
    expect(g.saga.price('edge')).toBe(60);
  });

  it('has Aldith give the glass freely once the nights are safer', () => {
    const g = upToSedge();
    g.say('sedge', 'Can glass', 'Where would');
    Object.assign(g.saga.save.quests, { teeth: 'done', reeds: 'paid' });
    g.saga.save.hour = 12;
    g.say('aldith', 'I need the glass');
    expect(g.saga.has('glass-given')).toBe(true);
    meet(g);
    choose(g, 'Hold');
    g.saga.save.hour = 10;
    const coin = g.saga.save.coin;
    g.say('aldith');
    expect(g.saga.save.coin).toBe(coin + 60);
  });
});

describe('looking after yourself', () => {
  it('rests, brews and drinks', () => {
    const g = begin({ herbs: 5, draughts: 0, quests: { miller: 'cart' } });
    g.stand(119, 224.4);
    expect(g.saga.prompt?.text).toBe('Sit by the fire');
    g.use();
    g.saga.pick(0);
    expect(g.saga.save.hour).toBe(7);
    expect(g.saga.save.draughts).toBe(2);
    expect(g.saga.save.herbs).toBe(1);
    g.me.hp = 30;
    g.saga.drink();
    g.wait(40);
    expect(g.me.hp).toBeGreaterThan(80);
  });

  it('wakes by the last fire after a defeat, with everything kept', () => {
    const g = begin({ quests: { miller: 'cart' }, coin: 33 });
    g.stand(119, 224.4);
    g.stand(200, 100);
    g.game.room.world.slay(g.game.id, 0);
    g.wait(120);
    expect(isAlive(g.me)).toBe(true);
    expect(Math.hypot(g.me.x - 119, g.me.z - 222)).toBeLessThan(6);
    expect(g.saga.save.coin).toBe(33);
  });

  it('meets hounds on a dark road, but not by a fire', () => {
    const g = begin({ quests: { miller: 'cart' }, hour: 21.5 });
    g.stand(119, 224.4);
    g.wait(2600);
    expect(g.saga.fighting).toBe(false);
    g.stand(180, 110);
    for (let i = 0; i < 4000 && !g.saga.fighting; i++) g.wait(1);
    expect(g.saga.fighting).toBe(true);
    g.win();
    expect(g.saga.fighting).toBe(false);
  });
});

describe('the save', () => {
  it('keeps what makes sense and drops the rest', () => {
    const s: ValeSave = { ...freshVale(), coin: 50, quests: { miller: 'sedge' }, flags: ['hart'], hearths: ['mere'], at: 'mere', seen: [3, 4], tracked: 'miller' };
    expect(parseVale(JSON.stringify(s), STAGES)).toEqual(s);
    const bad = parseVale(JSON.stringify({ coin: -5, hour: 99, quests: { miller: 'nonsense', other: 'x' }, gear: { edge: 99 }, hearths: ['nowhere'], at: 'nowhere', seen: [-1, 'a', 7] }), STAGES);
    expect(bad).toMatchObject({ coin: 0, hour: 16.4, quests: {}, gear: { edge: 3 }, hearths: [], at: '', seen: [7] });
    expect(parseVale('not json', STAGES)).toEqual(freshVale());
  });
});
