import { describe, expect, it } from 'vitest';
import { Key, isAlive } from '../src/shared/player';
import { fresh, hasDone } from '../src/solo/progress';
import { ECHOES, ECHO_GROUND as ECHO, type Echo, HUNTS } from '../src/vale/hunts';
import { KILNS, ORRA_STONE, WAYSIDE } from '../src/vale/places';
import type { Meeting } from '../src/vale/roads';
import { type ValeSave, parseVale } from '../src/vale/state';
import { LETTERS, QUESTS, QUEST_IDS, STAGES } from '../src/vale/tale';
import { begin, land } from './begin';

const known = { best: { 'vale:sallowford': 25, 'vale:ladder': 20, 'vale:hagwood': 20 } };
const under = (change: Partial<ValeSave> = {}) => begin({ quests: { miller: 'cart' }, flags: ['hart'], ...change }, { ...fresh(), ...known, best: { ...known.best } });
const after = (change: Partial<ValeSave> = {}) => under({ quests: { miller: 'done', monk: 'done' }, flags: ['hart', 'clear:patience', 'averil-home', 'clear:saint', 'clear:averil'], ...change });
type Game = ReturnType<typeof begin>;
/** Out on the East Road with nobody about, and then somebody. */
function meet(g: Game, kind: Meeting) {
  const at = g.saga.roads.open.filter((o) => o.x > 150).sort((a, b) => Math.hypot(a.x - 200, a.z - 10) - Math.hypot(b.x - 200, b.z - 10))[0];
  g.stand(at.x - 40, at.z);
  g.saga.roads.meet(kind, at);
  g.wait(3);
  return at;
}
const learned = (g: Game, id: string) => hasDone(g.saga.progress, id);

describe('people on the road', () => {
  it('turn up for somebody who is going somewhere, one meeting at a time, and never twice running the same', () => {
    const g = under({ hour: 10 });
    const kinds: string[] = [];
    let went = 0;
    g.stand(90, 20);
    for (let lap = 0; lap < 14; lap++) {
      const way = lap % 2 ? [[90, 20]] : [[250, 30]];
      for (const [x, z] of way) for (let i = 0; i < 1800 && Math.hypot(x - g.me.x, z - g.me.z) > 5; i++) {
        const was = [g.me.x, g.me.z];
        g.wait(1, Key.Forward, Math.atan2(g.me.x - x, g.me.z - z));
        went += Math.hypot(g.me.x - was[0], g.me.z - was[1]);
        g.me.hp = g.me.maxHp;
        const now = g.saga.roads.now;
        if (now && !kinds.length) expect(went).toBeGreaterThan(150);
        if (now && now.kind !== kinds.at(-1)) {
          expect(Math.hypot(now.x - g.me.x, now.z - g.me.z)).toBeGreaterThan(55);
          kinds.push(now.kind);
        }
        if (now) g.saga.roads.clear();
      }
    }
    expect(kinds.length).toBeGreaterThan(2);
    expect(new Set(kinds).size).toBeGreaterThan(2);
  });

  it('wait until you have been told what is going on', () => {
    const g = under({ quests: { miller: 'reeve' }, hour: 10 });
    g.stand(90, 20);
    for (let i = 0; i < 3000; i++) g.wait(1, Key.Forward, i % 1200 < 600 ? -1.6 : 1.6);
    expect(g.saga.roads.now).toBeUndefined();
  });

  it('can be got out from between robbers, and are grateful', () => {
    const g = under({ hour: 10 });
    const at = meet(g, 'robbers');
    g.stand(at.x - 8, at.z);
    expect(g.notes.some((n) => n.kind === 'think' && n.text.startsWith('Somebody is shouting'))).toBe(true);
    expect(g.saga.fighting).toBe(true);
    g.win();
    expect(learned(g, 'road:robbers')).toBe(true);
    const { coin } = g.saga.save;
    g.say('traveller');
    expect(g.saga.save.coin).toBeGreaterThan(coin + 10);
    const now = g.saga.save.coin;
    g.say('traveller');
    expect(g.saga.save.coin).toBe(now);
    g.stand(-80, 60);
    g.wait(20);
    expect(g.saga.roads.now).toBeUndefined();
    expect(g.saga.roads.guests).toEqual([]);
  });

  it('march along the road until they see you', () => {
    const g = under({ hour: 22 });
    meet(g, 'patrol');
    const ids = [...g.saga.roads.now!.lair!.foes.keys()];
    expect(ids.length).toBeGreaterThan(1);
    const at = () => ids.map((id) => ({ ...g.game.room.world.players.get(id)! }));
    const was = at();
    g.wait(200);
    at().forEach((p, i) => expect(Math.hypot(p.x - was[i].x, p.z - was[i].z)).toBeGreaterThan(6));
    const [first] = at();
    g.game.room.world.enter(g.game.id, first.x + 6, first.z + 1, land.floor(first.x + 6, first.z + 1));
    g.wait(60);
    expect(g.saga.fighting).toBe(true);
    const { coin } = g.saga.save;
    g.win();
    expect(g.saga.save.coin).toBeGreaterThan(coin);
    expect(learned(g, 'road:patrol')).toBe(true);
  });

  it('pay you back for a draught, if you had one to spare', () => {
    const g = under({ hour: 10, draughts: 1, coin: 0 });
    meet(g, 'hurt');
    const name = g.saga.roads.guests[0].name;
    expect(g.saga.isDown(g.saga.idOf('hurt'))).toBe(true);
    g.say('hurt', 'Take one');
    expect(g.saga.isDown(g.saga.idOf('hurt'))).toBe(false);
    expect(g.saga.save.draughts).toBe(0);
    expect(parseVale(JSON.stringify(g.saga.save), STAGES).flags).toContain(`owed:${name}`);
    meet(g, 'friend');
    expect(g.saga.roads.guests[0].name).toBe(name);
    g.say('friend');
    expect(g.saga.save.coin).toBe(35);
    g.say('friend');
    expect(g.saga.save.coin).toBe(35);
  });

  it('sell things: the pedlar has a cloak, once', () => {
    const g = under({ hour: 10, coin: 100 });
    meet(g, 'pedlar');
    g.say('pedlar', "What's in the pack?");
    expect(g.notes.some((n) => n.kind === 'shop' && n.who === 'pedlar')).toBe(true);
    expect(g.saga.buyWare('robe:marsh')).toBe(true);
    expect(g.saga.buyWare('robe:marsh')).toBe(false);
    expect(g.saga.progress.found).toContain('robe:marsh');
    expect(g.saga.buyWare('sprig')).toBe(true);
    expect([g.saga.save.coin, g.saga.save.herbs]).toEqual([35, 1]);
    expect(g.saga.buyWare('blade:reed')).toBe(false);
  });

  it('fight you for the fun of it, and nobody dies', () => {
    const g = under({ hour: 10 });
    for (const n of [1, 2, 3]) {
      meet(g, 'duel');
      g.say('pike', n === 1 ? 'Until' : n === 2 ? 'Show' : 'Come on');
      expect(g.saga.fighting).toBe(true);
      g.wait(1);
      expect(g.saga.status.boss?.name).toBe('Rowan Pike');
      // Losing the second is only a knock on the head.
      if (n === 2) {
        g.game.room.world.strike(g.game.id, [...g.saga.roads.now!.lair!.foes.keys()][0], 999, { x: g.me.x + 1, z: g.me.z });
        g.wait(3);
        expect(isAlive(g.me)).toBe(true);
        expect(g.saga.has('duel:2')).toBe(false);
        while (g.saga.talk) g.saga.next();
        g.say('pike');
        meet(g, 'duel');
        g.say('pike', 'Show');
      }
      const foe = [...g.saga.roads.now!.lair!.foes.keys()][0];
      g.game.room.world.players.get(foe)!.hp = 10;
      g.wait(2);
      expect(g.saga.talk?.name).toBe('Rowan Pike');
      while (g.saga.talk) g.saga.next();
      expect(g.saga.has(`duel:${n}`)).toBe(true);
      expect(g.saga.fighting).toBe(false);
      expect(learned(g, `road:duel${n}`)).toBe(true);
    }
    expect(g.saga.has('pike-ribbon')).toBe(true);
    // Back to a world where being hit counts.
    g.game.room.world.slay(g.game.id, 0);
    expect(isAlive(g.me)).toBe(false);
  });
});

describe('the four jobs', () => {
  it('are offered to somebody people know, and not to a stranger', () => {
    const ids = (g: Game) => g.saga.offers.map((o) => o.quest).sort();
    expect(ids(under({ quests: { miller: 'reeve' } }))).toEqual([]);
    expect(ids(under())).toEqual(['fire', 'letters', 'verses']);
    expect(ids(under({ flags: [] }))).toEqual(['fire', 'verses']);
    expect(ids(after())).toEqual(['fire', 'letters', 'list', 'verses']);
  });

  function sitUp() {
    const g = under({ hour: 20 });
    g.say('joss', 'You look tired', "I'll come after dark");
    expect(g.saga.at('fire')).toBe('dusk');
    g.saga.save.hour = 21.5;
    g.wait(10);
    g.say('joss', "I'll sit up", 'Go on');
    expect(g.saga.watch.on).toBe(true);
    return g;
  }
  it('Joss: the fire holds if somebody feeds it, whatever comes out of the wood', () => {
    const g = sitUp();
    const [kx, kz] = KILNS[0];
    let fights = 0;
    let was = false;
    for (let i = 0; i < 6000 && g.saga.watch.on; i++) {
      g.me.hp = g.me.maxHp;
      if (g.saga.fighting && !was) fights++;
      was = g.saga.fighting;
      if (g.saga.watch.heat < 35) {
        g.stand(kx + 3.3, kz + 1.4);
        // Even while there's something at your heels.
        expect(g.saga.prompt?.text).toBe('Feed the fire');
        g.use();
      }
      if (i % 120 === 0) g.win();
      g.wait(1);
    }
    expect(fights).toBe(3);
    expect(g.saga.at('fire')).toBe('paid');
    const { coin } = g.saga.save;
    g.say('joss', 'It held');
    expect(g.saga.save.coin).toBe(coin + 45);
    expect(learned(g, 'quest:fire')).toBe(true);
  });
  it('Joss: and goes out if nobody does, but there is always tomorrow', () => {
    const g = sitUp();
    for (let i = 0; i < 4000 && g.saga.watch.on; i++) { g.me.hp = g.me.maxHp; g.wait(1); }
    expect(g.saga.at('fire')).toBe('dusk');
    expect(g.saga.fighting).toBe(false);
    g.say('joss', "I'll sit up", 'Go on');
    expect(g.saga.watch.on).toBe(true);
    g.stand(-150, -140);
    expect(g.saga.watch.on).toBe(false);
  });

  it('Nan: three letters, in time, for forty and a coat', () => {
    const g = under({ hour: 10 });
    g.say('nan', 'Those letters', 'Give them');
    expect(g.saga.at('letters')).toBe('ride');
    expect(g.saga.tracked?.more).toContain('Hale, Bram and Osric');
    for (const l of LETTERS) g.stand(l.at[0] + 5, l.at[1] + 2);
    expect(g.notes.filter((n) => n.kind === 'letter')).toHaveLength(3);
    expect(g.saga.at('letters')).toBe('back');
    const { coin } = g.saga.save;
    g.say('nan', 'The post is in');
    expect(g.saga.save.coin).toBe(coin + 40);
    expect(g.saga.progress.found).toContain('robe:ferry');
    expect(g.saga.save.flags.some((f) => f.startsWith('letter:'))).toBe(false);
  });
  it('Nan: too late is too late, until you ask again', () => {
    const g = under({ hour: 10 });
    g.say('nan', 'Those letters', 'Give them');
    g.stand(LETTERS[0].at[0] + 5, LETTERS[0].at[1]);
    g.saga.ride.left = 20;
    g.wait(30);
    expect(g.saga.at('letters')).toBe('late');
    g.say('nan', "I'll try the letters", 'Give them');
    expect(g.saga.tracked?.more).toContain('Hale, Bram and Osric');
  });

  it('Aldith: five lamps, and something that would rather they were out', () => {
    const g = under({ hour: 10, quests: { miller: 'cart', lamps: 'light' } });
    const [first] = WAYSIDE;
    const by = (l: (typeof WAYSIDE)[number]) => g.stand(l.x + 1.4, l.z + 0.6);
    by(first);
    g.use();
    expect(g.saga.has(`lit:${first.id}`)).toBe(false);
    g.saga.save.hour = 21.5;
    g.saga.save.tracked = 'lamps';
    for (const l of WAYSIDE) {
      g.stand(150, 66);
      const at = g.saga.tracked!.at!;
      expect(WAYSIDE.some((w) => w.x === at[0] && w.z === at[1])).toBe(true);
      by(l);
      g.wait(40);
      expect(g.saga.fighting, l.id).toBe(true);
      g.win();
      by(l);
      expect(g.saga.prompt?.text).toBe('Light the lamp');
      g.use();
      expect(g.saga.has(`lit:${l.id}`)).toBe(true);
    }
    expect(g.saga.at('lamps')).toBe('paid');
    g.saga.save.hour = 10;
    const { coin } = g.saga.save;
    g.say('aldith', 'The five');
    expect(g.saga.save.coin).toBe(coin + 70);
  });

  it('Bram: three verses, three marks and a beam', () => {
    const g = under({ hour: 10 });
    g.say('bram', 'What was Orra');
    expect(g.saga.at('verses')).toBe('three');
    g.saga.save.tracked = 'verses';
    expect(g.saga.tracked?.at).toBeUndefined();
    g.look('fold');
    g.look('door');
    expect(g.saga.at('verses')).toBe('three');
    g.look('lantern');
    expect(g.saga.at('verses')).toBe('shrine');
    g.look('beam');
    expect(g.saga.progress.found).toContain('blade:crook');
    g.say('bram', 'Lost sheep');
    expect(g.saga.at('verses')).toBe('done');
  });

  it('and one thing nobody will tell you about', () => {
    const g = under({ hour: 10 });
    g.stand(ORRA_STONE.x + 1.2, ORRA_STONE.z + 1.2);
    expect(g.notes.some((n) => n.kind === 'think' && n.text.includes('humming'))).toBe(true);
    expect(g.saga.prompt?.text).not.toBe('Lift the loose stone');
    g.saga.listening = true;
    g.wait(12);
    g.saga.listening = false;
    g.wait(12);
    expect(g.saga.prompt?.text).toBe('Lift the loose stone');
    g.use();
    expect(g.saga.progress.found).toContain('robe:pilgrim');
    g.wait(3);
    expect(g.saga.prompt?.text).not.toBe('Lift the loose stone');
  });
});

describe('after the story', () => {
  it('there is a list, whoever had been living there before', () => {
    const g = after({ hour: 10 });
    g.say('aldith', 'Is that a list', "I'll take");
    g.saga.save.tracked = 'list';
    for (const h of HUNTS) {
      g.stand(150, 66);
      g.stand(h.at[0] + 5, h.at[1] + 5);
      g.wait(80);
      const foes = g.saga.lairs.filter((l) => l.awake).map((l) => l.spec.id);
      expect(foes, h.id).toEqual([h.id]);
      expect(g.saga.status.boss?.name).toBeDefined();
      g.win();
      expect(g.notes.some((n) => n.kind === 'beaten' && n.name === h.name && n.xp > 0), h.name).toBe(true);
      const at = g.saga.tracked?.at;
      if (at) expect(at).not.toEqual(h.at);
    }
    expect(g.saga.at('list')).toBe('paid');
    const { coin } = g.saga.save;
    g.say('aldith', "That's all five");
    expect(g.saga.save.coin).toBe(coin + 150);
    expect(g.saga.progress.found).toContain('robe:ember');
    // The old ones don't move back in.
    for (const h of HUNTS) {
      g.stand(150, 66);
      g.stand(h.at[0] + 5, h.at[1] + 5);
      g.wait(30);
      expect(g.saga.lairs.filter((l) => l.awake).map((l) => l.spec.id), h.id).toEqual([]);
    }
  });

  it('the stones remember all four, and each of them a little better every time', () => {
    const g = after({ hour: 22 });
    const ask = { heron: 'Patience', boar: 'The Snuffer', saint: 'Vorrel', averil: 'Averil' } as const;
    for (const who of Object.keys(ECHOES) as Echo[]) {
      const hp: number[] = [];
      for (const times of [0, 1]) {
        g.stand(-172, 252);
        g.game.room.world.enter(g.game.id, ECHO.x, ECHO.z, land.floor(ECHO.x, ECHO.z));
        g.wait(16);
        expect(g.saga.prompt?.text).toBe('Listen to the stones');
        g.use();
        while (g.saga.talk && !g.saga.talk.choices.length) g.saga.next();
        g.saga.pick(g.saga.talk!.choices.findIndex((c) => c.text.startsWith(ask[who])));
        g.wait(4);
        const boss = g.saga.status.boss!;
        expect(boss.name).toBe(ECHOES[who]);
        hp.push(boss.maxHp);
        expect(g.saga.fighting).toBe(true);
        g.win();
        while (g.saga.talk) g.saga.next();
        expect(g.saga.times(who)).toBe(times + 1);
      }
      expect(hp[1]).toBeGreaterThan(hp[0]);
      expect(learned(g, `echo:${who}`)).toBe(true);
    }
    expect(g.saga.at('monk')).toBe('done');
    expect(parseVale(JSON.stringify(g.saga.save), STAGES).flags).toEqual(g.saga.save.flags);
  });

  it('losing to one of them costs nothing', () => {
    const g = after({ hour: 22 });
    g.game.room.world.enter(g.game.id, ECHO.x, ECHO.z, land.floor(ECHO.x, ECHO.z));
    g.wait(16);
    g.use();
    while (g.saga.talk && !g.saga.talk.choices.length) g.saga.next();
    g.saga.pick(1);
    g.wait(4);
    g.game.room.world.slay(g.game.id, 0);
    g.wait(150);
    expect(isAlive(g.me)).toBe(true);
    expect(g.saga.lairs.some((l) => l.spec.passing)).toBe(false);
    expect(g.saga.times('boar')).toBe(0);
  });
});

it('nothing is ever half finished in a save', () => {
  for (const quest of QUEST_IDS) for (const stage of STAGES[quest]) {
    const g = under({ quests: { miller: 'cart', [quest]: stage }, hour: 12 });
    g.wait(5);
    const now = g.saga.at(quest);
    expect(QUESTS[quest].stages[now], `${quest}:${stage}`).toBeDefined();
    expect(['ride', 'watch']).not.toContain(now);
  }
});
