import { describe, expect, it } from 'vitest';
import * as C from '../src/shared/config';
import { Action, type Input, Key, LEAP_LOCK, Special, Trait, isAlive } from '../src/shared/player';
import { World, type Build } from '../src/shared/world';
import { HILTS, ROBES } from '../src/solo/outfit';
import {
  ALL_SKILLS, BLADE, EMBERS, HAND, LESSONS_ID, LEVELS, type Progress, STYLE_XP, WHIRL_FROM, WORTH, buildOf, canLearn, fresh, levelOf, parse, pointsOf, record,
  specialsOf, wear, xpOf,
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

describe('skills of the Open Hand', () => {
  const push = (traits: number, ...at: Array<[number, number]>) => { const f = floor({ traits }, ...at); f.run(C.PUSH.fire + 2, Key.Push); return f; };
  const gone = (p: { vx: number; vz: number }) => Math.hypot(p.vx, p.vz) > 1;

  it('Wide Push reaches farther, and to the sides', () => {
    const spots: Array<[number, number]> = [[0, -4], [4, -2.4], [0, -(C.PUSH.range + 1)]];
    expect(push(0, ...spots).others.map(gone)).toEqual([true, false, false]);
    expect(push(Trait.WidePush, ...spots).others.map(gone)).toEqual([true, true, true]);
  });

  it('Light Touch makes the hand cheaper, but not the blade', () => {
    expect(push(0, [0, -4]).a.focus).toBeLessThan(100 - C.COST.push + 4);
    expect(push(Trait.LightTouch, [0, -4]).a.focus).toBeGreaterThan(100 - C.COST.push * 0.7);
    const { a, run } = floor({ traits: Trait.LightTouch, slotA: Special.Whirl });
    run(1, Key.SpecialA);
    expect(a.focus).toBeCloseTo(100 - C.COST.whirl);
  });

  it('Gather brings three at once', () => {
    for (const [traits, n] of [[0, 1], [Trait.Gather, 3]]) {
      const { others, run } = floor({ traits }, [0, -7], [2, -7], [-2, -7], [2.6, -8]);
      run(C.PULL.fire + 2, Key.Pull);
      expect(others.filter((p) => p.vz > 1).length).toBe(n);
    }
  });

  it('Dead Weight hurts, and Long Throw flies farther and cuts deeper', () => {
    expect(push(0, [0, -4]).others[0].hp).toBe(100);
    expect(push(Trait.DeadWeight, [0, -4]).others[0].hp).toBe(100 - C.DEAD_WEIGHT.push);
    const thrown = (traits: number, z: number) => { const { a, others: [b], run } = floor({ traits }, [0, z + 12]); a.z = 12; run(1, Key.Throw); for (let t = 0; t < 45 && b.hp === 100; t++) run(1); return 100 - b.hp; };
    expect(thrown(Trait.LongThrow, -6)).toBeGreaterThan(thrown(0, -6));
    const far = -(C.THROW.range + 3);
    expect(thrown(0, far)).toBe(0);
    expect(thrown(Trait.LongThrow, far)).toBeGreaterThan(0);
  });

  it('Heave throws everyone around up in the air, with or without a blade in hand', () => {
    for (const blade of [1, 0]) {
      const { a, others, run } = floor({ slotC: Special.Heave }, [3, 0], [-3, 1], [0, 5], [0, -9]);
      a.blade = blade;
      run(C.HEAVE.windup + 5, Key.SpecialC);
      expect(others.map((p) => p.y > 0.5)).toEqual([true, true, true, false]);
      expect(others[0].hp).toBe(100 - C.HEAVE.damage);
      expect(others[3].hp).toBe(100);
    }
  });

  it('nobody can knock you out of Heave, though it still hurts', () => {
    const { w, a, others: [b], run } = floor({ slotC: Special.Heave }, [2, 0]);
    run(3, Key.SpecialC);
    w.strike(1, 2, 20, b);
    expect(a.action).toBe(Action.Heave);
    expect(a.hp).toBe(80);
    run(C.HEAVE.windup + 2);
    expect(b.y).toBeGreaterThan(0.5);
  });
});

describe('blades', () => {
  /** How long three cuts take, and what the first one does to somebody this far off. */
  const cut = (hilt: number, z: number) => {
    const { others: [b], run } = floor({ hilt }, [0, z]);
    run(1, Key.Attack);
    run(12);
    const one = 100 - b.hp;
    const { a, run: go } = floor({ hilt });
    let t = 0;
    while (a.action !== Action.Swing3 && t < 200) { go(1, Key.Attack); t++; }
    return { one, t };
  };
  it('each one is better at something and worse at something else', () => {
    const [plain, reed, bell, crook] = [0, 1, 2, 3].map((h) => cut(h, -2));
    expect(reed.t).toBeLessThan(plain.t);
    expect(reed.one).toBeLessThan(plain.one);
    expect(bell.one).toBeGreaterThan(plain.one * 1.4);
    expect(bell.t).toBeGreaterThan(plain.t);
    expect(crook.one).toBeLessThan(plain.one);
    expect(cut(0, -3.4).one).toBe(0);
    expect(cut(3, -3.4).one).toBeGreaterThan(0);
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
    expect(LEVELS.length).toBe(ALL_SKILLS.length);
    const all = [...WORTH.values()].reduce((a, b) => a + b, 0);
    const isles = all - VALE_WORTH.reduce((n, [, xp]) => n + xp, 0);
    // The isles alone are good for one whole school. The other takes the vale.
    expect(isles).toBeGreaterThan(LEVELS[BLADE.length - 1] * 1.15);
    expect(isles).toBeLessThan(LEVELS[BLADE.length - 1] * 1.85);
    expect(all).toBeGreaterThan(LEVELS.at(-1)! * 1.15);
    expect(all).toBeLessThan(LEVELS.at(-1)! * 1.4);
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

  it('each school opens by itself, and the open hand only teaches what your hands can do', () => {
    const p = fresh();
    for (const [id, xp] of WORTH) if (!id.startsWith('move:')) record(p, id, xp);
    const by = (id: string) => ALL_SKILLS.find((s) => s.id === id)!;
    p.panes.push('reach', 'wind', 'opening');
    // Three of the blade are no help to the hand.
    expect(canLearn(p, by('gather'))).toBe(false);
    expect(canLearn(p, by('wide'))).toBe(false);
    record(p, 'move:push', 30);
    expect(canLearn(p, by('wide'))).toBe(true);
    expect(canLearn(p, by('light'))).toBe(true);
    p.panes.push('wide');
    expect(canLearn(p, by('gather'))).toBe(false);
    record(p, 'move:pull', 30);
    expect(canLearn(p, by('gather'))).toBe(true);
    for (const s of HAND) if (!p.panes.includes(s.id)) p.panes.push(s.id);
    expect(specialsOf(p)).toEqual([Special.Whirl, Special.Heave]);
    p.panes.push('flash');
    expect(specialsOf(p)).toEqual([Special.Whirl, Special.Heave, Special.Flash]);
    expect(buildOf(p)).toMatchObject({ slotA: Special.Whirl, slotB: Special.Heave, slotC: Special.Flash });
  });

  it('blades and robes have to be found before they can be worn, and then they count', () => {
    const p = fresh();
    expect(wear(p, 'robe', 'ferry')).toBe(false);
    expect(wear(p, 'blade', 'bell')).toBe(false);
    p.found.push(...HILTS.slice(1).map((h) => `blade:${h.id}`), ...ROBES.slice(1).map((r) => `robe:${r.id}`));
    const plain = buildOf(p);
    for (const h of HILTS) { expect(wear(p, 'blade', h.id)).toBe(true); expect(buildOf(p).hilt).toBe(h.hilt); }
    const wearing = (id: string) => { expect(wear(p, 'robe', id)).toBe(true); return buildOf(p); };
    expect(wearing('ferry').maxHp).toBe(plain.maxHp! + 25);
    expect(wearing('marsh').pace).toBeGreaterThan(1);
    expect(wearing('pilgrim').traits! & Trait.Calm).toBeTruthy();
    expect(wearing('ember').might).toBeGreaterThan(1);
    expect(parse(JSON.stringify(p))).toEqual(p);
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
    const p = known({ best: { [LESSONS_ID]: 100, courtyard: 130 }, panes: ['wind', 'quick'], found: ['bell:choir', 'glass:orchard', 'robe:marsh'], at: 'choir', wears: { blade: 'novice', robe: 'marsh' } });
    expect(parse(JSON.stringify(p))).toEqual(p);
    for (const bad of [null, '', '{', 'null', '7', '{"best":5,"panes":{},"found":7,"at":3}']) expect(parse(bad)).toEqual(fresh());
    const cheat = parse(JSON.stringify({
      best: { [LESSONS_ID]: 9999, nowhere: 500 }, panes: ['flash', 'reach', 'reach', 'wind'], found: ['glass:moon', 'glass:abbey', 'glass:abbey'], at: 'keep', wears: { blade: 'bell', robe: 7 },
    }));
    expect(cheat).toEqual({ best: { [LESSONS_ID]: 100 }, panes: ['reach'], found: ['glass:abbey'], at: 'abbey', wears: { blade: 'novice', robe: 'novice' } });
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
