import { describe, expect, it } from 'vitest';
import { type Input, Key, LEAP_LOCK, Trait, isAlive } from '../src/shared/player';
import { BELLS, CAMPS, GONGS, HEARING, HOSTS, HOURS, Isles, RINGS, TEACHERS } from '../src/solo/isles';
import { Journey, type Note, findings } from '../src/solo/journey';
import { LESSONS_ID, type Progress, WHIRL_FROM, WORTH, buildOf, fresh, hasDone, knowsMove, levelOf } from '../src/solo/progress';
import { VALE_WORTH } from '../src/vale/state';
import { play, standIn } from './play';

const known = (more: Partial<Progress> = {}): Progress => ({ ...fresh(), best: { [LESSONS_ID]: 100 }, ...more });
const allMoves = Object.fromEntries(['leap', 'dash', 'push', 'pull', 'throw', 'glide'].map((m) => [`move:${m}`, 30]));

/** The open world with somebody in it who does exactly what they're told. */
function explore(progress: Progress, seed = 3) {
  const land = new Isles();
  const journey = new Journey(land, progress);
  const game = play(journey, buildOf(progress), seed, land);
  const notes: Note[] = [];
  let hold = 0;
  const wait = (ticks: number, input: Partial<Input> = {}) => {
    for (let t = 0; t < ticks; t++) {
      game.tick({ keys: 0, yaw: hold, pitch: 0, ...input });
      notes.push(...journey.takeNotes());
    }
  };
  const face = (x: number, z: number) => { hold = Math.atan2(game.me.x - x, game.me.z - z); };
  return {
    land, journey, game, notes, wait, face,
    kinds: () => notes.map((n) => n.kind),
    get me() { return game.me; },
    /** Puts the player down somewhere without the walk. */
    put(x: number, z: number, y = land.groundAt(x, z, 999)) {
      Object.assign(game.me, { x, y, z, vx: 0, vy: 0, vz: 0, grounded: 1, shield: 0 });
      wait(12);
    },
    walk(x: number, z: number, seconds = 30, near = 0.7) {
      for (let t = 0; t < seconds * 30 && Math.hypot(game.me.x - x, game.me.z - z) > near; t++) {
        face(x, z);
        wait(1, { keys: Key.Forward });
      }
      return Math.hypot(game.me.x - x, game.me.z - z) <= near;
    },
    press(key: number, input: Partial<Input> = {}) {
      wait(1, { keys: key, ...input });
      wait(20, input);
    },
  };
}
const teacher = (id: string) => TEACHERS.find((t) => t.id === id)!;
const at = <T extends { id: string }>(list: T[], id: string) => list.find((o) => o.id === id)!;

describe('setting out', () => {
  it('starts beside Sister Wren with nothing but a sword and a jump', () => {
    const w = explore(fresh());
    w.wait(20);
    expect(w.journey.status.panel?.title).toBe('Sister Wren');
    expect(w.me.locked).toBe(LEAP_LOCK | Key.Dash | Key.Push | Key.Pull | Key.Throw);
    w.press(Key.Dash);
    expect(w.me.dashCd).toBe(0);
  });

  it('nobody has to listen: you can walk straight out, and the isles count as you find them', () => {
    const w = explore(fresh());
    expect(w.walk(5, 9) && w.walk(4.3, 13.2) && w.walk(19, 60) && w.walk(22, 70)).toBe(true);
    expect(w.journey.status.panel).toBeUndefined();
    expect(w.kinds()).toContain('isle');
    expect(w.journey.progress.best).toEqual({ 'isle:orchard': 20 });
    expect(w.journey.where).toBe('orchard');
  });

  it('all three open directions can be walked from the abbey to a teacher', () => {
    const roads: Array<[string, Array<[number, number]>]> = [
      ['leap', [[5, 9], [4.3, 13.2], [19, 60], [21, 70], [15, 80], [11, 88]]],
      ['dash', [[9, 3], [13.9, 0], [63, 2], [72, 6], [84, 12]]],
      ['push', [[-9, 3], [-13.9, 0], [-61, 1], [-66, 5], [-76, 17]]],
    ];
    for (const [id, road] of roads) {
      const w = explore(known());
      for (const [x, z] of road) expect(w.walk(x, z), `${id}: stuck on the way to ${x}, ${z} at ${w.me.x}, ${w.me.z}`).toBe(true);
      w.wait(20);
      expect(w.journey.status.panel?.title).toBe(teacher(id).name);
    }
  });
});

/** Plays a whole lesson with nothing but the controls it asks for, reacting `late` ticks after the ring closes. */
function takeLesson(w: ReturnType<typeof explore>, id: string, late = 1) {
  const who = teacher(id);
  let guard = 0;
  const seen = new Set<string>();
  for (let t = 0; t < 30 * 150; t++) {
    const { me } = w;
    const { status } = w.journey;
    const text = status.panel?.text ?? '';
    seen.add(text);
    if (w.notes.some((n) => n.kind === 'move' || n.kind === 'taught')) return seen;
    const body = [...w.game.room.world.players.values()].find((p) => p.id !== w.game.id && Math.hypot(p.x - who.x, p.z - who.z) < 10);
    const to = status.marker ?? body ?? who;
    const dist = Math.hypot(me.x - to.x, me.z - to.z);
    let yaw = Math.atan2(me.x - to.x, me.z - to.z);
    let pitch = 0;
    const tap = (k: number, every = 14) => (t % every === 0 ? k : 0);
    const near = (d: number) => (dist > d ? Key.Forward : 0);
    if (status.cue && status.cue.left < 0.04) guard = 8 + late;
    if (guard > 0) guard--;
    const now = guard > 0 && guard < 8;
    let keys = 0;
    if (text.includes('{attack}')) keys = near(2) | Key.Attack;
    else if (text.includes('to block')) keys = Key.Guard;
    else if (text.includes('{guard}')) keys = now ? Key.Guard : 0;
    else if (text.includes('{dash}')) keys = now ? Key.Dash | Key.Forward : 0;
    else if (text.includes('{push}')) {
      const wall = w.land.loose[0].solid;
      yaw = Math.atan2(me.x - (wall.ax + wall.bx) / 2, me.z - wall.az);
      keys = me.z > wall.az - 3 ? 0 : Key.Forward;
      if (Math.abs(me.z - wall.az) < 4) keys |= tap(Key.Push);
    } else if (text.includes('Aim at me')) keys = tap(Key.Pull);
    else if (text.includes('gold ring')) {
      const ring = at(w.land.anchors, 'choir-rock');
      yaw = Math.atan2(me.x - ring.x, me.z - ring.z);
      pitch = Math.atan2(ring.y - me.y - 1.6, Math.hypot(me.x - ring.x, me.z - ring.z));
      keys = me.flungT || !me.grounded ? 0 : tap(Key.Pull, 40);
    } else if (text.includes('{throw}')) {
      const chime = w.land.chimes.find((c) => c.set === 'garden' && !w.journey.rung.has(c.id));
      if (chime) {
        const d = Math.hypot(me.x - chime.x, me.z - chime.z);
        yaw = Math.atan2(me.x - chime.x, me.z - chime.z);
        pitch = Math.atan2(chime.y - me.y - 1.35, d);
        keys = d > 9 ? Key.Forward : tap(Key.Throw, 30);
      }
    } else if (text.includes('{jump} again')) keys = near(0.6) | (dist < 5.5 && me.grounded ? tap(Key.Jump, 10) : 0) | (!me.grounded && me.vy < 1 && me.leaps === 0 ? Key.Jump : 0);
    else if (text.includes('spread your robe')) keys = near(1.5) | (!me.grounded ? Key.Jump : 0);
    w.wait(1, { keys, yaw, pitch });
  }
  return seen;
}

describe('teachers', () => {
  it.each([0, 1, 2, 3])('Sister Wren can be satisfied by someone %i ticks late', (late) => {
    const w = explore(fresh());
    const seen = takeLesson(w, 'wren', late);
    expect(hasDone(w.journey.progress, LESSONS_ID), [...seen].at(-1)).toBe(true);
    expect(levelOf(w.journey.progress)).toBe(2);
    expect(w.kinds()).toContain('level');
  });

  const spots: Record<string, [number, number]> = { leap: [13, 87], dash: [85, 11], push: [-77, 18], pull: [24, -95], throw: [-76, 90], glide: [108, -79] };
  it.each(Object.entries(spots))('%s is learned by doing it, and not before', (id, [x, z]) => {
    const w = explore(known());
    w.put(x, z);
    w.wait(20);
    expect(w.journey.status.panel?.title).toBe(teacher(id).name);
    // The move is lent while the lesson lasts, and gone again for anyone who walks off.
    const lent = w.me.locked + w.me.traits;
    w.put(0, 5);
    w.wait(10);
    expect(w.me.locked + w.me.traits).not.toBe(lent);
    expect(knowsMove(w.journey.progress, id as 'leap')).toBe(false);
    w.put(x, z);
    const seen = takeLesson(w, id);
    expect(knowsMove(w.journey.progress, id as 'leap'), [...seen].at(-1)).toBe(true);
  });

  it('they have something else to say to those who come back', () => {
    const w = explore(known({ best: { [LESSONS_ID]: 100, ...allMoves } }));
    for (const who of TEACHERS) {
      w.put(who.x + 1.2, who.z - 1.8);
      w.wait(15);
      expect(w.journey.status.panel, who.id).toMatchObject({ title: who.name, total: 0 });
    }
  });
});

describe('things to find', () => {
  it('a bell is where you wake up, and where you can go back to', () => {
    const w = explore(known());
    const bell = at(BELLS, 'cloister');
    w.journey.travel('cloister');
    expect(w.me.x).toBeGreaterThan(-20);
    w.put(bell.x + 1.6, bell.z);
    w.face(bell.x, bell.z);
    w.press(Key.Attack);
    expect(w.notes).toContainEqual({ kind: 'bell', id: 'cloister', first: true });
    expect(w.journey.progress.at).toBe('cloister');
    w.put(0, 5);
    w.me.hp = 1;
    Object.assign(w.me, { x: 25, y: -10, z: 0, grounded: 0 });
    w.wait(130);
    expect(isAlive(w.me)).toBe(true);
    expect(Math.hypot(w.me.x - bell.x, w.me.z - bell.z)).toBeLessThan(4);
    expect(w.me.hp).toBe(w.me.maxHp);
    w.put(0, 5);
    w.journey.travel('cloister');
    expect(w.me.x).toBeLessThan(-50);
  });

  it('a save wakes up at its bell', () => {
    const w = explore(known({ found: ['bell:choir'], at: 'choir' }));
    expect(w.journey.where).toBe('choir');
    expect(w.me.y).toBeGreaterThan(7);
  });

  it('glass makes you sturdier, for good, once', () => {
    const w = explore(known());
    const [x, z] = [w.land.glass[0].x, w.land.glass[0].z];
    w.put(x, z, w.land.glass[0].y);
    w.wait(30);
    expect(w.notes.filter((n) => n.kind === 'glass')).toHaveLength(1);
    expect([w.me.maxHp, w.me.hp]).toEqual([110, 110]);
    expect(buildOf(w.journey.progress).maxHp).toBe(110);
  });

  it('every piece of glass can be picked up from where it lies', () => {
    const w = explore(known({ best: { [LESSONS_ID]: 100, ...allMoves } }));
    for (const g of w.land.glass) w.put(g.x + 0.6, g.z, g.y);
    expect(w.me.maxHp).toBe(100 + 10 * w.land.glass.length);
  });

  it('three chimes call up the bridge to the Ember Court, and it stays', () => {
    const w = explore(known({ best: { [LESSONS_ID]: 100, ...allMoves } }));
    for (const c of w.land.chimes.filter((o) => o.set === 'ember')) {
      w.put(-88, -27);
      const yaw = Math.atan2(w.me.x - c.x, w.me.z - c.z);
      const pitch = Math.atan2(c.y - w.me.y - 1.35, Math.hypot(w.me.x - c.x, w.me.z - c.z));
      w.press(Key.Throw, { yaw, pitch });
      w.wait(50, { yaw, pitch });
    }
    expect(w.kinds()).toContain('bridge');
    const again = explore(w.journey.progress);
    again.put(-88.5, -26);
    expect(again.walk(-88, -76, 12, 1.5)).toBe(true);
  });

  it('a fall costs a little and puts you back where you last stood firm', () => {
    const w = explore(known());
    w.put(23, 70);
    w.wait(20);
    Object.assign(w.me, { x: 23, y: -12, z: 40, vy: -5, grounded: 0 });
    w.wait(30);
    expect(w.me.hp).toBe(80);
    expect(Math.hypot(w.me.x - 23, w.me.z - 70)).toBeLessThan(1.5);
  });

  it('a pull on a ring carries you to it, all the way up to the belfry', () => {
    const w = explore(known({ best: { [LESSONS_ID]: 100, ...allMoves } }));
    w.put(53, -92.5);
    for (const id of ['hop-1', 'hop-2', 'belfry']) {
      const a = at(w.land.anchors, id);
      const yaw = Math.atan2(w.me.x - a.x, w.me.z - a.z);
      const pitch = Math.atan2(a.y - w.me.y - 1.6, Math.hypot(w.me.x - a.x, w.me.z - a.z));
      w.press(Key.Pull, { yaw, pitch });
      w.wait(50, { yaw, pitch });
      expect(Math.hypot(w.me.x - a.to.x, w.me.z - a.to.z), id).toBeLessThan(2.6);
      expect(Math.abs(w.me.y - a.to.y), id).toBeLessThan(0.6);
    }
    expect(w.journey.where).toBe('belfry');
  });
});

describe('the hollow', () => {
  it('leave you alone until you come close, and give up when you run', () => {
    const w = explore(known());
    const camp = at(CAMPS, 'orchard');
    w.put(24, 78);
    w.wait(30);
    expect(w.journey.fighting).toBe(false);
    expect(w.me.traits & Trait.Stride).toBeTruthy();
    w.put(camp.x - 6, camp.z);
    expect(w.journey.fighting).toBe(true);
    w.wait(20);
    expect(w.me.traits & Trait.Stride).toBe(0);
    w.put(0, 5);
    expect(w.journey.fighting).toBe(false);
  });

  it('the hollow leave you be while somebody is teaching you, unless you walk right up to them', () => {
    const w = explore(known());
    const maud = teacher('throw');
    const camp = at(CAMPS, 'garden');
    w.put(maud.x, maud.z + 2);
    w.wait(20);
    expect(w.journey.status.panel?.title).toBe('Sister Maud');
    const foe = () => [...w.game.room.world.players.values()].filter((p) => p.id !== w.game.id && Math.hypot(p.x - camp.x, p.z - camp.z) < 14)
      .sort((a, b) => Math.hypot(a.x - w.me.x, a.z - w.me.z) - Math.hypot(b.x - w.me.x, b.z - w.me.z))[0];
    w.wait(2);
    const near = foe();
    const away = Math.atan2(maud.x - near.x, maud.z - near.z);
    w.put(near.x + Math.sin(away) * 8, near.z + Math.cos(away) * 8);
    expect(w.kinds()).not.toContain('roused');
    w.put(foe().x + Math.sin(away) * 2.5, foe().z + Math.cos(away) * 2.5);
    w.wait(10);
    expect(w.kinds()).toContain('roused');
  });

  it.each([...BELLS, ...GONGS.filter((g) => g.id !== 'corvin')].map((o) => [BELLS.includes(o as never) ? 'bell' : 'gong', o] as const))('the %s answers a swing even when you run right under it', (kind, o) => {
    for (const from of [0, 1.6, 3.1, 4.7]) {
      const w = explore(known());
      w.put(o.x + Math.sin(from) * 3, o.z + Math.cos(from) * 3);
      for (let t = 0; t < 30; t++) { w.face(o.x, o.z); w.wait(1, { keys: Key.Forward }); }
      w.press(Key.Attack);
      expect(w.kinds(), `${o.id} from ${from}`).toContain(kind);
    }
  });

  it.each(HOURS.map((h) => [h.id, h] as const))('%s tells its story to whoever stays to listen, and pays once', (_id, h) => {
    const w = explore(known());
    w.put(h.x + 1.8, h.z + 0.6);
    expect(w.journey.status.panel).toMatchObject({ title: h.name, text: h.lines[0] });
    w.wait(30 * 7);
    expect(w.journey.status.panel?.text).toBe(h.lines[1]);
    expect(w.kinds()).not.toContain('hour');
    w.wait(30 * 5);
    expect(w.journey.status.panel?.text).toBe(h.lines[2]);
    expect(w.notes.filter((n) => n.kind === 'hour')).toHaveLength(1);
    expect(w.journey.progress.best[`hour:${h.id}`]).toBe(15);
    w.put(h.x + HEARING + 3, h.z);
    w.put(h.x + 1.8, h.z + 0.6);
    w.wait(30 * 13);
    expect(w.notes.filter((n) => n.kind === 'hour')).toHaveLength(1);
  });

  it.each(CAMPS.map((c) => c.id))('the camp at the %s can be beaten, pays once and stays quiet', (id) => {
    const camp = at(CAMPS, id);
    let beaten = false;
    for (let seed = 1; seed < 9 && !beaten; seed++) {
      const w = explore(known({ best: { [LESSONS_ID]: 100, ...allMoves }, panes: ['wind'], found: ['glass:abbey', 'glass:orchard', 'glass:perch'] }), seed);
      w.put(camp.x - 5, camp.z);
      const think = standIn(w.game.id, 0.8, camp);
      for (let t = 0; t < 30 * 90 && !w.kinds().includes('camp') && isAlive(w.me); t++) w.wait(1, think(w.game.room));
      if (!w.kinds().includes('camp')) continue;
      beaten = true;
      expect(w.journey.progress.best[`camp:${id}`]).toBe(camp.xp);
      w.wait(60);
      expect(w.journey.fighting).toBe(false);
    }
    expect(beaten).toBe(true);
  });
});

describe('trials out on the isles', () => {
  it.each(GONGS.map((g) => g.id))('%s begins at the gong and is fought in its ring', (id) => {
    const gong = at(GONGS, id);
    const ring = RINGS[id as keyof typeof RINGS];
    const outcomes = new Set<string>();
    for (let seed = 1; seed < 14 && !outcomes.has('won'); seed++) {
      const w = explore(known({ best: { [LESSONS_ID]: 100, ...allMoves }, panes: ['wind'] }), seed);
      const d = Math.hypot(ring.x - gong.x, ring.z - gong.z);
      w.put(gong.x + ((ring.x - gong.x) / d) * 1.8, gong.z + ((ring.z - gong.z) / d) * 1.8);
      w.wait(20);
      w.face(gong.x, gong.z);
      w.press(Key.Attack);
      expect(w.kinds()).toContain('gong');
      expect(w.journey.fighting).toBe(true);
      w.game.room.world.rebuild(w.game.id, { traits: 31, maxHp: 260 });
      w.me.hp = 260;
      const think = standIn(w.game.id, 0.95, ring);
      for (let t = 0; t < 30 * 160 && w.journey.fighting; t++) {
        w.wait(1, think(w.game.room));
        for (const p of w.game.room.world.players.values()) if (w.game.room.world.hostile(p.id, w.game.id) && isAlive(p) && p.grounded) expect(Math.hypot(p.x - ring.x, p.z - ring.z)).toBeLessThan(ring.r + 9);
      }
      expect(w.journey.fighting).toBe(false);
      const end = w.notes.find((n) => n.kind === 'won' || n.kind === 'lost');
      outcomes.add(end!.kind);
      if (end!.kind === 'won') expect(w.journey.progress.best[id]).toBeGreaterThanOrEqual(100);
      else expect(hasDone(w.journey.progress, id)).toBe(false);
      w.wait(60);
    }
    expect(outcomes.has('won')).toBe(true);
  });

  it('walking away ends it, and nothing is lost', () => {
    const w = explore(known());
    const gong = at(GONGS, 'courtyard');
    w.put(gong.x - 1.6, gong.z);
    w.face(gong.x, gong.z);
    w.press(Key.Attack);
    expect(w.journey.fighting).toBe(true);
    w.wait(40);
    w.put(-20, 0);
    w.wait(90);
    expect(w.journey.fighting).toBe(false);
    expect(w.notes).toContainEqual(expect.objectContaining({ kind: 'lost', why: 'You left the trial' }));
    expect(w.game.room.world.players.size).toBeLessThan(8);
  });
});

describe('the map', () => {
  it('knows who and what is on each isle', () => {
    const p = known({ found: ['glass:orchard'] });
    expect(findings(p, 'orchard')).toMatchObject({ teacher: { id: 'leap' }, bell: { id: 'orchard' }, camp: { id: 'orchard' }, glass: true });
    expect(findings(p, 'ember').trials.map((t) => t.id)).toEqual([WHIRL_FROM]);
    expect(findings(p, 'abbey').teacher?.id).toBe('wren');
    const all = ['orchard', 'windmoor', 'cloister', 'choir', 'belfry', 'keep', 'garden', 'ember', 'hermit', 'abbey'].map((id) => findings(p, id));
    expect(all.filter((f) => f.teacher)).toHaveLength(TEACHERS.length);
    expect(all.flatMap((f) => f.trials)).toHaveLength(HOSTS.length);
    expect(WORTH.size - VALE_WORTH.length).toBe(1 + 12 + 6 + CAMPS.length + HOSTS.length + HOURS.length);
  });
});
