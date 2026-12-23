import { describe, expect, it } from 'vitest';
import * as C from '../src/shared/config';
import { Action, type Input, Key, Special, Trait, isAlive } from '../src/shared/player';
import { World, type Build } from '../src/shared/world';
import { LESSONS_ID, LESSONS_XP, Lessons } from '../src/solo/lessons';
import {
  BLADE, LEVELS, WHIRL_FROM, buildOf, canLight, fresh, levelOf, parse, pointsOf, record, specialsOf, xpOf,
} from '../src/solo/progress';
import { BLADE_TRIALS, STYLE_XP, TrialRun } from '../src/solo/trials';
import { play, standIn } from './play';

const idle: Input = { keys: 0, yaw: 0, pitch: 0 };

/** A fighter with a build, and still opponents wherever they're wanted. */
function floor(build: Partial<Build>, ...at: Array<[x: number, z: number]>) {
  const w = new World(7, true);
  const a = w.add(1, build);
  w.enter(1, 0, 0);
  const others = at.map(([x, z], i) => {
    const p = w.add(i + 2);
    w.enter(i + 2, x, z);
    p.shield = 0;
    return p;
  });
  a.shield = 0;
  const run = (ticks: number, keys = 0, yaw = 0) => {
    for (let i = 0; i < ticks; i++) {
      w.stepFighter(a, { ...idle, keys: i === 0 || keys === Key.Attack ? keys : 0, yaw });
      for (const o of others) w.stepFighter(o, { ...idle, yaw: o.yaw });
      w.endTick();
    }
  };
  return { w, a, others, run };
}

describe('special abilities', () => {
  it('the whirl cuts everyone around once', () => {
    const { others, run } = floor({ slotA: Special.Whirl }, [2, 0], [-2, 0], [0, 2.5], [0, -6]);
    run(C.WHIRL.total + 2, Key.SpecialA);
    expect(others.map((p) => p.hp)).toEqual([70, 70, 70, 100]);
  });

  it('the flash passes through people and cuts them on the way', () => {
    const { a, others, run } = floor({ slotB: Special.Flash }, [0, -2.5], [0, -4.5], [4, -3]);
    run(C.FLASH.total, Key.SpecialB);
    expect(a.z).toBeLessThan(-5.5);
    expect(others.map((p) => p.hp)).toEqual([70, 70, 100]);
  });

  it('cost focus, and do nothing for someone who has not learned them', () => {
    const { a, run } = floor({ slotA: Special.Whirl });
    run(1, Key.SpecialB);
    expect(a.action).toBe(Action.None);
    a.focus = C.COST.whirl - 5;
    run(1, Key.SpecialA);
    expect(a.action).toBe(Action.None);
    a.focus = 100;
    run(1);
    run(1, Key.SpecialA);
    expect(a.action).toBe(Action.Whirl);
    expect(a.focus).toBeCloseTo(100 - C.COST.whirl);
  });
});

describe('panes of the Blade', () => {
  it('Long Reach lands a cut that would have missed', () => {
    for (const [traits, hp] of [[0, 100], [Trait.LongReach, 82]]) {
      const { others: [b], run } = floor({ traits }, [0, -3.3]);
      run(1, Key.Attack);
      run(8);
      expect(b.hp).toBe(hp);
    }
  });

  it('Second Wind gives back more health and focus', () => {
    for (const [traits, hp, focus] of [[0, 50, 20], [Trait.SecondWind, 80, 60]]) {
      const { a, others: [b], run } = floor({ traits }, [0, -2]);
      Object.assign(b, { hp: 5 });
      Object.assign(a, { hp: 10, focus: 20 });
      run(1, Key.Attack);
      run(6);
      expect(isAlive(b)).toBe(false);
      expect(Math.abs(a.hp - hp)).toBeLessThan(3);
      expect(a.focus).toBeGreaterThanOrEqual(focus);
      expect(a.focus).toBeLessThan(focus + 6);
    }
  });

  it('Opening hurts the stunned more, but not somebody merely flinching from the last cut', () => {
    const { others: [b], run } = floor({ traits: Trait.Opening }, [0, -2]);
    run(1, Key.Attack);
    run(6);
    expect(b.hp).toBe(82);
    const again = floor({ traits: Trait.Opening }, [0, -2]);
    Object.assign(again.others[0], { action: Action.Stun, stunT: 40 });
    again.run(1, Key.Attack);
    again.run(6);
    expect(again.others[0].hp).toBe(73);
  });

  it('Quick Hands finishes the combo sooner, and Fourth Cut adds to it', () => {
    const lastCut = (traits: number, last: number) => {
      const { a, run } = floor({ traits });
      for (let t = 0; t < 120; t++) {
        run(1, Key.Attack);
        if (a.action === last) return t;
      }
      return Infinity;
    };
    expect(lastCut(Trait.QuickHands, Action.Swing3)).toBeLessThan(lastCut(0, Action.Swing3));
    expect(lastCut(0, Action.Swing4)).toBe(Infinity);
    expect(lastCut(Trait.FourthCut, Action.Swing4)).toBeLessThan(80);
  });
});

describe('scripted fights', () => {
  it('fighters on the same side cannot hurt each other', () => {
    const { w, others: [b], run } = floor({ side: 2 }, [0, -2]);
    w.rebuild(2, { side: 2 });
    run(1, Key.Attack);
    run(10);
    expect(b.hp).toBe(100);
  });

  it('a fall costs health until there is not enough left', () => {
    const { w, a, run } = floor({ fallCost: 35 });
    const drop = () => { Object.assign(a, { x: 30, y: -5, z: 0, grounded: 0 }); run(60); };
    drop();
    expect(a.hp).toBe(65);
    expect(Math.hypot(a.x, a.z)).toBeLessThan(C.ARENA_RADIUS);
    drop();
    expect(a.hp).toBe(30);
    drop();
    expect(isAlive(a)).toBe(false);
    run(200);
    expect(isAlive(a)).toBe(false);
    expect(w.phase).toBe('fight');
  });

  it('every trial can be won and lost, and pays what it promises', () => {
    for (const trial of BLADE_TRIALS) {
      const seen = new Set<string>();
      for (let seed = 1; seed < 60 && seen.size < 2; seed++) {
        const run = new TrialRun(trial);
        // Skilled and fully trained half the time, a beginner who hardly guards the other half.
        const strong = seed % 2 === 0;
        const game = play(run, { side: 1, fallCost: 35, traits: strong ? 31 : 0, ...(strong ? {} : { maxHp: 40 }) }, seed);
        const think = standIn(game.id, strong ? 0.9 : 0);
        for (let t = 0; t < 30 * 200 && !run.status.over; t++) game.tick(think(game.room));
        expect(run.status.over, `${trial.id} never ended`).toBe(true);
        seen.add(run.status.outcome!);
        if (run.status.outcome === 'lost') {
          expect(run.status.why).not.toBe('');
          continue;
        }
        const xp = run.status.tally.reduce((sum, t) => sum + t.xp, 0);
        expect(xp).toBeGreaterThanOrEqual(trial.xp);
        expect(xp).toBeLessThanOrEqual(trial.xp + STYLE_XP);
      }
      expect([...seen].sort(), trial.id).toEqual(['lost', 'won']);
    }
  });

  it('the hourglass runs out on someone who only waits', () => {
    const trial = BLADE_TRIALS.find((t) => t.seconds)!;
    const run = new TrialRun({ ...trial, foes: trial.foes.map((f) => ({ ...f, might: 0 })) });
    const game = play(run, { side: 1, fallCost: 0 });
    for (let t = 0; t < trial.seconds! * 30 + 60; t++) game.tick(idle);
    expect(run.status).toMatchObject({ outcome: 'lost', why: 'The sand ran out', over: true });
  });

  it('waves arrive together and only so many attack at once', () => {
    const run = new TrialRun(BLADE_TRIALS[1]);
    const game = play(run, { side: 1, maxHp: 1e6 });
    for (let t = 0; t < 30 * 8; t++) game.tick(idle);
    expect(game.room.world.players.size).toBe(4);
  });
});

describe('lessons', () => {
  it.each([0, 1, 2, 3])('can be finished with nothing but the controls they teach, reacting %i ticks after the ring closes', (late) => {
    const run = new Lessons();
    const game = play(run, { side: 1, fallCost: 0 });
    const titles = new Set<string>();
    let guard = 0;
    for (let t = 0; t < 30 * 180 && !run.status.over; t++) {
      titles.add(run.status.title);
      const { me } = game;
      const { status } = run;
      const she = [...game.room.world.players.values()].find((p) => p.id !== game.id && isAlive(p));
      const to = status.marker ?? she;
      const yaw = to ? Math.atan2(me.x - to.x, me.z - to.z) : me.yaw;
      const dist = to ? Math.hypot(me.x - to.x, me.z - to.z) : 0;
      const tap = (k: number) => (t % 12 === 0 ? k : 0);
      const near = (d: number) => (dist > d ? Key.Forward : 0);
      if (status.cue && status.cue.left < 0.04) guard = 8 + late;
      if (guard > 0) guard--;
      const now = guard > 0 && guard < 8;
      const keys = status.marker ? Key.Forward | (status.marker.y > 0 && dist < 3 ? tap(Key.Jump) : 0)
        : status.goal.includes('{attack}') ? near(2) | Key.Attack
        : status.goal.includes('to block') ? Key.Guard
        : status.goal.includes('{guard}') ? (now ? Key.Guard : 0)
        : status.goal.includes('{dash}') ? (now ? Key.Dash | Key.Forward : 0)
        : status.goal.includes('{push}') ? near(3) | (dist < 3.4 && she ? tap(Key.Push) : 0)
        : status.goal.includes('{pull}') ? tap(Key.Pull)
        : tap(Key.Throw);
      game.tick({ keys, yaw, pitch: 0 });
    }
    expect(run.status).toMatchObject({ outcome: 'won', over: true });
    expect(titles.size).toBe(6);
  });
});

describe('lessons that go sideways', () => {
  it.each([2, 4, 7])('Sister Wren comes back if she is sent over the edge in exercise %i', (skips) => {
    const run = new Lessons();
    const game = play(run, { side: 1, fallCost: 0 });
    const wait = (ticks: number) => { for (let t = 0; t < ticks; t++) game.tick(idle); };
    for (let i = 0; i < skips; i++) { run.skip(); wait(45); }
    const she = [...game.room.world.players.values()].find((p) => p.id !== game.id)!;
    Object.assign(she, { x: 30, y: -30, z: 0, grounded: 0 });
    wait(5);
    expect(isAlive(she)).toBe(false);
    wait(90);
    expect(isAlive(she)).toBe(true);
    expect(run.status.outcome).toBeUndefined();
  });

  it('skipping every exercise still finishes them', () => {
    const run = new Lessons();
    const game = play(run, { side: 1, fallCost: 0 });
    for (let t = 0; t < 30 * 30 && !run.status.over; t++) {
      run.skip();
      game.tick(idle);
    }
    expect(run.status).toMatchObject({ outcome: 'won', over: true });
  });
});

describe('progress', () => {
  const most = new Map([[LESSONS_ID, LESSONS_XP], ...BLADE_TRIALS.map((t) => [t.id, t.xp + STYLE_XP] as const)]);

  it('the lessons are worth the first point', () => {
    const p = fresh();
    expect([levelOf(p), pointsOf(p)]).toEqual([1, 0]);
    expect(record(p, LESSONS_ID, LESSONS_XP)).toBe(100);
    expect([levelOf(p), pointsOf(p)]).toEqual([2, 1]);
  });

  it('repeating a trial only counts for what it improves', () => {
    const p = fresh();
    record(p, 'courtyard', 110);
    expect(record(p, 'courtyard', 105)).toBe(0);
    expect(record(p, 'courtyard', 125)).toBe(15);
    expect(xpOf(p)).toBe(125);
  });

  it('simply winning everything is enough to reach the Flash, but not to light the whole window', () => {
    const p = fresh();
    for (const [id, xp] of most) record(p, id, id === LESSONS_ID ? xp : xp - STYLE_XP);
    expect(pointsOf(p)).toBe(4);
    const flash = BLADE.find((x) => x.id === 'flash')!;
    for (const pane of BLADE.slice(0, 3)) {
      expect(canLight(p, flash)).toBe(false);
      p.panes.push(pane.id);
    }
    expect(canLight(p, flash)).toBe(true);
    p.panes.push('flash');
    expect(specialsOf(p)).toEqual([Special.Whirl, Special.Flash]);
    expect(pointsOf(p)).toBe(0);
    for (const [id, xp] of most) record(p, id, xp);
    expect(pointsOf(p)).toBeLessThan(BLADE.length - 3);
  });

  it('the build carries what was lit and learned', () => {
    const p = { best: { [LESSONS_ID]: 100, [WHIRL_FROM]: 150 }, panes: ['reach', 'opening'] };
    expect(buildOf(p)).toMatchObject({ traits: Trait.LongReach | Trait.Opening, slotA: Special.Whirl, slotB: Special.None });
  });

  it('survives saving, and refuses saves that do not add up', () => {
    const p = { best: { [LESSONS_ID]: 100, courtyard: 130 }, panes: ['wind', 'quick'] };
    expect(parse(JSON.stringify(p), most)).toEqual(p);
    for (const bad of [null, '', '{', 'null', '7', '{"best":5,"panes":{}}']) expect(parse(bad, most)).toEqual(fresh());
    const cheat = parse(JSON.stringify({ best: { [LESSONS_ID]: 9999, nowhere: 500 }, panes: ['flash', 'reach', 'reach', 'wind'] }), most);
    expect(cheat).toEqual({ best: { [LESSONS_ID]: 100 }, panes: ['reach'] });
  });

  it('levels keep getting harder to reach', () => {
    const steps = LEVELS.map((x, i) => x - (LEVELS[i - 1] ?? 0));
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
  });
});
