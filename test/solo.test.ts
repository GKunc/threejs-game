import { describe, expect, it } from 'vitest';
import * as C from '../src/shared/config';
import { Action, type Input, Key, LEAP_LOCK, Special, Trait, isAlive } from '../src/shared/player';
import { World, type Build } from '../src/shared/world';
import {
  BLADE, EMBERS, LESSONS_ID, LEVELS, type Progress, STYLE_XP, WHIRL_FROM, WORTH, buildOf, canLearn, fresh, levelOf, parse, pointsOf, record,
  specialsOf, xpOf,
} from '../src/solo/progress';
import { Isles } from '../src/solo/isles';
import { BLADE_TRIALS, TrialRun } from '../src/solo/trials';
import { VALE_WORTH } from '../src/vale/state';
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

describe('skills of the Blade', () => {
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
        for (let t = 0; t < 30 * 200 && !run.over; t++) game.tick(think(game.room));
        expect(run.over, `${trial.id} never ended`).toBe(true);
        seen.add(run.outcome!);
        if (run.outcome === 'lost') {
          expect(run.why).not.toBe('');
          continue;
        }
        const xp = run.tally.reduce((sum, t) => sum + t.xp, 0);
        expect(xp).toBeGreaterThanOrEqual(trial.xp);
        expect(xp).toBeLessThanOrEqual(trial.xp + STYLE_XP);
      }
      expect([...seen].sort(), trial.id).toEqual(['lost', 'won']);
    }
  });

  it('the candle burns down on someone who only waits', () => {
    const trial = BLADE_TRIALS.find((t) => t.seconds)!;
    const run = new TrialRun({ ...trial, foes: trial.foes.map((f) => ({ ...f, might: 0 })) });
    const game = play(run, { side: 1, fallCost: 0 });
    for (let t = 0; t < trial.seconds! * 30 + 60; t++) game.tick(idle);
    expect(run).toMatchObject({ outcome: 'lost', why: 'The sand ran out', over: true });
  });

  it('waves arrive together and only so many attack at once', () => {
    const run = new TrialRun(BLADE_TRIALS[1]);
    const game = play(run, { side: 1, maxHp: 1e6 });
    for (let t = 0; t < 30 * 8; t++) game.tick(idle);
    expect(game.room.world.players.size).toBe(4);
  });
});

describe('progress', () => {
  const known = (more: Partial<Progress>): Progress => ({ ...fresh(), ...more });

  it('the lesson at the abbey is worth the first point', () => {
    const p = fresh();
    expect([levelOf(p), pointsOf(p)]).toEqual([1, 0]);
    expect(record(p, LESSONS_ID, WORTH.get(LESSONS_ID)!)).toBe(100);
    expect([levelOf(p), pointsOf(p)]).toEqual([2, 1]);
  });

  it('repeating a trial only counts for what it improves', () => {
    const p = fresh();
    record(p, 'courtyard', 110);
    expect(record(p, 'courtyard', 105)).toBe(0);
    expect(record(p, 'courtyard', 125)).toBe(15);
    expect(xpOf(p)).toBe(125);
  });

  it('there is a point for every skill, and it takes most of what the isles have to earn them all', () => {
    expect(LEVELS.length).toBe(BLADE.length);
    const vale = VALE_WORTH.reduce((n, [, xp]) => n + xp, 0);
    const all = [...WORTH.values()].reduce((a, b) => a + b, 0) - vale;
    expect(all).toBeGreaterThan(LEVELS.at(-1)! * 1.15);
    expect(all).toBeLessThan(LEVELS.at(-1)! * 1.85);
  });

  it('skills open in order', () => {
    const p = fresh();
    for (const [id, xp] of WORTH) record(p, id, xp);
    const flash = BLADE.find((x) => x.id === 'flash')!;
    for (const skill of BLADE.slice(0, 3)) {
      expect(canLearn(p, flash)).toBe(false);
      p.panes.push(skill.id);
    }
    expect(canLearn(p, flash)).toBe(true);
    p.panes.push('flash');
    expect(specialsOf(p)).toEqual([Special.Whirl, Special.Flash]);
  });

  it('the build carries what was lit, learned and found', () => {
    const p = known({ best: { [WHIRL_FROM]: 150, 'move:dash': 30 }, panes: ['reach', 'opening'], found: ['glass:abbey', 'glass:perch'] });
    const build = buildOf(p);
    expect(build).toMatchObject({ traits: Trait.LongReach | Trait.Opening, slotA: Special.Whirl, slotB: Special.None, maxHp: 120 });
    expect(build.locked).toBe(LEAP_LOCK | Key.Push | Key.Pull | Key.Throw);
    expect(buildOf(p, 'glide').traits! & Trait.Glide).toBeTruthy();
    expect(buildOf(p, 'leap').locked! & LEAP_LOCK).toBe(0);
  });

  it('survives saving, and refuses saves that do not add up', () => {
    const p = known({ best: { [LESSONS_ID]: 100, courtyard: 130 }, panes: ['wind', 'quick'], found: ['bell:choir', 'glass:orchard'], at: 'choir' });
    expect(parse(JSON.stringify(p))).toEqual(p);
    for (const bad of [null, '', '{', 'null', '7', '{"best":5,"panes":{},"found":7,"at":3}']) expect(parse(bad)).toEqual(fresh());
    const cheat = parse(JSON.stringify({
      best: { [LESSONS_ID]: 9999, nowhere: 500 }, panes: ['flash', 'reach', 'reach', 'wind'], found: ['glass:moon', 'glass:abbey', 'glass:abbey'], at: 'keep',
    }));
    expect(cheat).toEqual({ best: { [LESSONS_ID]: 100 }, panes: ['reach'], found: ['glass:abbey'], at: 'abbey' });
  });

  it('reads a save from before there was a world to explore', () => {
    expect(parse('{"best":{"lessons":100,"courtyard":120},"panes":["wind"]}')).toEqual(known({ best: { lessons: 100, courtyard: 120 }, panes: ['wind'] }));
  });

  it('there is an ember for every piece of health', () => {
    expect(new Isles().embers.map((g) => g.id).sort()).toEqual([...EMBERS].sort());
  });

  it('levels keep getting harder to reach', () => {
    const steps = LEVELS.map((x, i) => x - (LEVELS[i - 1] ?? 0));
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
  });
});
