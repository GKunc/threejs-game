import { describe, expect, it } from 'vitest';
import { Action, Key, Trait, has, isAlive, setAction } from '../src/shared/player';
import { fresh, hasDone } from '../src/solo/progress';
import { AVERIL, BEASTS } from '../src/vale/beasts';
import { EDGE, Vale } from '../src/vale/land';
import { PATCHES } from '../src/vale/patches';
import { CHESTS, HEARTHS, PLACES, TRAILS } from '../src/vale/places';
import { Saga, type ValeNote } from '../src/vale/saga';
import { type ValeSave, freshVale, maxDraughts, parseVale } from '../src/vale/state';
import { CLUES, NOTICES, QUESTS, STAGES, TALK, VILLAGERS } from '../src/vale/tale';
import { careful } from './careful';
import { play } from './play';

const land = new Vale();

function begin(change: Partial<ValeSave> = {}, progress = fresh(), seed = 5) {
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
    expect(PATCHES.length).toBe(144);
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
    g.stand(-199, 104);
    expect(g.saga.at('miller')).toBe('heron');
    expect(g.notes.some((n) => n.kind === 'boss' && n.name === 'Patience')).toBe(true);
    g.win();
    expect(g.saga.at('miller')).toBe('chapel');
    expect(g.saga.has('patience-feather')).toBe(true);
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
  /** With the lamps out, the street isn't yours until this is done with. */
  const defend = (g: ReturnType<typeof begin>) => {
    expect(g.saga.at('miller')).toBe('snuffer');
    expect(g.saga.fighting).toBe(true);
    g.wait(20);
    expect(g.saga.idOf('pip')).toBe(0);
    g.win();
    expect(g.saga.at('miller')).toBe('ready');
    expect(g.saga.has('snuffer-tusk')).toBe(true);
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

  it('comes back after you have run away from it', () => {
    const g = upToSedge();
    for (let i = 0; i < 2; i++) {
      g.saga.save.hour = 22;
      g.stand(-224, 143);
      g.wait(30);
      expect(g.saga.fighting).toBe(true);
      g.stand(60, 45);
      g.wait(5);
      expect(g.saga.fighting).toBe(false);
    }
  });

  it('can be mended with a stolen ember, at a price', () => {
    const g = upToSedge();
    g.say('sedge', 'Can an ember', 'Where would');
    g.saga.save.hour = 12;
    g.say('aldith', 'I need the ember');
    expect(g.saga.has('aldith-refused')).toBe(true);
    g.stand(58, 40.4);
    expect(g.saga.prompt?.text).toContain('Take the ember');
    g.use();
    expect(g.saga.has('well-glass')).toBe(false);
    g.saga.save.hour = 23.5;
    g.stand(58, 40.4);
    g.use();
    expect(g.saga.lampsLit).toBe(false);
    defend(g);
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

  it('has Aldith give the ember freely once the nights are safer', () => {
    const g = upToSedge();
    g.say('sedge', 'Can an ember', 'Where would');
    Object.assign(g.saga.save.quests, { teeth: 'done', reeds: 'paid' });
    g.saga.save.hour = 12;
    g.say('aldith', 'I need the ember');
    expect(g.saga.has('glass-given')).toBe(true);
    defend(g);
    meet(g);
    choose(g, 'Hold');
    g.saga.save.hour = 10;
    const coin = g.saga.save.coin;
    g.say('aldith');
    expect(g.saga.save.coin).toBe(coin + 60);
  });
});

describe('the last monk', () => {
  const ON = { quests: { miller: 'done', monk: 'stones' } };
  const upToNight = (progress = fresh()) => {
    const g = begin(structuredClone(ON), progress);
    for (const c of ['hat', 'knees', 'hum']) g.look(c);
    expect(g.saga.at('monk')).toBe('trail');
    const [x, z] = TRAILS.saint.at(-1)!;
    g.stand(x, z);
    expect(g.saga.at('monk')).toBe('saint');
    g.wait(3);
    expect(g.notes.some((n) => n.kind === 'boss' && n.who === 'saint')).toBe(true);
    g.win();
    expect(g.saga.at('monk')).toBe('pane');
    g.say('sedge', 'Somebody called', 'Can it be');
    expect(g.saga.at('monk')).toBe('night');
    return g;
  };
  const duel = (g: ReturnType<typeof begin>, ...answers: string[]) => {
    g.saga.save.hour = 22;
    g.stand(300, -60);
    g.say('listener', ...answers);
    expect(g.saga.fighting).toBe(true);
    return [...g.game.room.world.players.values()].find((p) => p.maxHp === AVERIL.maxHp)!;
  };
  const kneel = (g: ReturnType<typeof begin>, her: ReturnType<typeof duel>) => {
    for (let i = 0; i < 900 && !g.saga.kneeler; i++) {
      her.shield = 0;
      if (her.grounded) her.hp = Math.min(her.hp, her.maxHp * 0.1);
      g.me.hp = g.me.maxHp;
      g.me.shield = 5;
      g.wait(1);
    }
    expect(g.saga.kneeler).toBe(her.id);
    while (!g.saga.talk!.choices.length) g.saga.next();
  };
  const choose = (g: ReturnType<typeof begin>, text: string) => {
    g.saga.pick(g.saga.talk!.choices.findIndex((c) => c.text.startsWith(text)));
    g.wait(60);
  };

  it('has word sent, also to somebody who finished before there was any more to it', () => {
    const g = begin({ quests: { miller: 'done' } });
    expect(g.saga.at('monk')).toBe('nan');
    g.say('nan', "She's been", "I'll go up");
    expect(g.saga.at('monk')).toBe('stones');
  });

  it('can be brought home, at the price of a plate', () => {
    const g = upToNight();
    kneel(g, duel(g, 'Nan sent me', 'Put it down'));
    choose(g, 'Hold Sedge');
    expect(g.saga.has('averil-home')).toBe(true);
    expect(g.saga.has('sedge-pane')).toBe(false);
    g.saga.save.hour = 10;
    g.say('nan');
    expect(g.saga.at('monk')).toBe('done');
    g.say('averil', 'Show me');
    expect(g.saga.has('averil-breath')).toBe(true);
    g.say('sedge');
  });

  it('can be ended, and the plate given back', () => {
    const g = upToNight();
    kneel(g, duel(g, 'Put it down'));
    choose(g, 'End it');
    expect(g.saga.at('monk')).toBe('ended');
    expect(g.notes.some((n) => n.kind === 'ending' && n.title === 'The Last Monk')).toBe(true);
    g.saga.save.hour = 10;
    g.say('nan');
    g.say('sedge');
    expect(g.saga.has('sedge-set')).toBe(true);
    expect(g.saga.has('sedge-pane')).toBe(false);
    g.saga.save.hour = 23;
    g.stand(300, -60);
    g.wait(20);
    expect(g.saga.fighting).toBe(false);
  });

  it('can be tried again after losing', () => {
    const g = upToNight();
    const her = duel(g, 'Put it down');
    g.game.room.world.slay(g.game.id, her.id);
    g.wait(300);
    expect(isAlive(g.me)).toBe(true);
    expect(g.saga.fighting).toBe(false);
    expect(g.saga.hazards).toEqual([]);
    duel(g, 'Put it down');
  });
});

describe('the great ones', () => {
  const ALL = ['snuffer-tusk', 'patience-feather', 'tam-glass'];
  const FIGHTS: Record<string, { save: Partial<ValeSave>; at: [number, number]; careless: 'may win' | 'loses' }> = {
    Patience: { save: { quests: { miller: 'trail' } }, at: [-196, 101], careless: 'may win' },
    'The Snuffer': { save: { quests: { miller: 'snuffer' }, flags: ['lamps-out'] }, at: [60, 45], careless: 'loses' },
    'The Thing in the Mere': { save: { quests: { miller: 'ready' }, flags: ['lamps-out'], hour: 22, gear: { edge: 1, robe: 1, tack: 0, flask: 0 } }, at: [-226, 140], careless: 'loses' },
    'Vorrel, First of the Quenched': { save: { quests: { miller: 'done', monk: 'saint' }, flags: ALL, gear: { edge: 2, robe: 1, tack: 0, flask: 0 } }, at: [315, 235], careless: 'loses' },
    Averil: { save: { quests: { miller: 'done', monk: 'night' }, flags: [...ALL, 'saint-lead', 'sedge-pane'], hour: 22, gear: { edge: 2, robe: 2, tack: 0, flask: 0 } }, at: [300, -60], careless: 'loses' },
  };
  const fight = (name: string, seed: number, blind: boolean) => {
    const { save, at } = FIGHTS[name];
    const g = begin(structuredClone(save), fresh(), seed);
    g.stand(...at);
    if (name === 'Averil') g.say('listener', 'Put it down');
    g.wait(5);
    let turns = 0;
    let ticks = 0;
    for (; ticks < 30 * 180 && isAlive(g.me) && !g.saga.kneeler && (g.saga.fighting || ticks < 300); ticks++) {
      g.game.tick(careful(g.game.room.world, g.game.id, g.saga.hazards, blind));
      for (const n of g.saga.takeNotes()) if (n.kind === 'phase') turns++;
    }
    return { won: isAlive(g.me), turns, seconds: ticks / 30 };
  };

  for (const [name, { careless }] of Object.entries(FIGHTS)) it(`${name}: falls to somebody who pays attention${careless === 'loses' ? ', and not to somebody who only swings' : ''}`, () => {
    const seeds = [1, 2, 3, 4, 5, 6];
    const paid = seeds.map((s) => fight(name, s, false));
    const won = paid.filter((f) => f.won);
    expect(won.length, JSON.stringify(paid)).toBeGreaterThanOrEqual(4);
    for (const f of won) {
      expect(f.turns).toBe(name === 'Averil' || name === 'Vorrel, First of the Quenched' ? 2 : 1);
      expect(f.seconds).toBeGreaterThan(10);
      expect(f.seconds).toBeLessThan(120);
    }
    if (careless === 'loses') expect(seeds.map((s) => fight(name, s, true)).filter((f) => f.won).length).toBeLessThanOrEqual(1);
  });

  it('start again from the beginning, and do not follow you home', () => {
    const g = begin({ quests: { miller: 'trail' } });
    g.stand(-199, 104);
    const her = () => [...g.game.room.world.players.values()].find((p) => p.maxHp === BEASTS.heron.build.maxHp)!;
    her().hp = 90;
    g.wait(60);
    g.stand(-150, 60);
    g.wait(5);
    expect(g.saga.fighting).toBe(false);
    g.stand(-199, 104);
    expect(her().hp).toBe(her().maxHp);
    expect(g.saga.at('miller')).toBe('heron');
  });

  it('runs into a wall, and is sorry', () => {
    const g = begin({ quests: { miller: 'snuffer' }, flags: ['lamps-out'] });
    g.stand(60, 45);
    const w = g.game.room.world;
    const boar = [...w.players.values()].find((p) => p.maxHp === BEASTS.boar.build.maxHp)!;
    [boar.x, boar.z] = [66, 52];
    g.wait(2);
    expect(g.saga.fighting).toBe(true);
    // Straight at the nearest house, from across the road.
    const near = [44, 52, 60, 68, 76].flatMap((x) => [30, 38, 46, 54].flatMap((z) => land.near(x, z))).filter((s) => s.top - land.heightAt(s.ax, s.az) > 2 && Math.hypot(s.bx - s.ax, s.bz - s.az) > 5);
    const mid = (s: (typeof near)[number]) => [(s.ax + s.bx) / 2, (s.az + s.bz) / 2];
    const wall = near.sort((a, b) => Math.hypot(mid(a)[0] - 60, mid(a)[1] - 45) - Math.hypot(mid(b)[0] - 60, mid(b)[1] - 45))[0];
    const [mx, mz] = mid(wall);
    const away = Math.hypot(60 - mx, 45 - mz);
    const [nx, nz] = [(60 - mx) / away, (45 - mz) / away];
    boar.x = mx + nx * 7; boar.z = mz + nz * 7; boar.y = land.floor(boar.x, boar.z);
    g.game.room.world.enter(g.game.id, mx - nx * 4, mz - nz * 4, land.heightAt(mx, mz));
    g.me.shield = 9999;
    g.wait(40);
    [boar.x, boar.z, boar.vx, boar.vz] = [mx + nx * 7, mz + nz * 7, 0, 0];
    setAction(boar, Action.Charge);
    for (let i = 0; i < 60 && boar.action !== Action.Stun; i++) g.wait(1);
    expect(boar.action).toBe(Action.Stun);
    expect(boar.stunT).toBeGreaterThan(60);
    expect(g.notes.some((n) => n.kind === 'crash')).toBe(true);
  });

  it('cannot be hurt through its face, only through its side', () => {
    const g = begin({ quests: { miller: 'snuffer' }, flags: ['lamps-out'] });
    g.stand(60, 45);
    const w = g.game.room.world;
    const boar = [...w.players.values()].find((p) => p.maxHp === BEASTS.boar.build.maxHp)!;
    const hit = (yaw: number) => {
      const had = boar.hp;
      boar.yaw = yaw;
      w.strike(boar.id, g.game.id, 40, g.me);
      return had - boar.hp;
    };
    const facing = Math.atan2(-(g.me.x - boar.x), -(g.me.z - boar.z));
    expect(hit(facing)).toBe(10);
    expect(hit(facing + Math.PI)).toBe(40);
  });

  it('send rings along the ground that pass under anybody in the air', () => {
    for (const jump of [false, true]) {
      const g = begin({ quests: { miller: 'done', monk: 'pane' } });
      g.stand(315, 243);
      const { me } = g;
      const by = g.game.room.addCharacter({ name: 'Somebody', color: 0 }, { side: 2 }, (id) => ({ id, targetId: 0, think: () => ({ keys: 0, yaw: 0, pitch: 0 }) }));
      g.wait(3);
      g.saga.hazards.push({ kind: 'wave', mark: 1, by, damage: 20, hue: 0, x: me.x, y: me.y, z: me.z - 6, r: 0, most: 12, hit: false });
      const had = me.hp;
      for (let i = 0; i < 40; i++) {
        const h = g.saga.hazards[0];
        g.wait(1, jump && h?.kind === 'wave' && h.r > 4.4 ? Key.Jump : 0);
      }
      expect(me.hp < had).toBe(!jump);
      expect(g.saga.hazards).toEqual([]);
    }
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
