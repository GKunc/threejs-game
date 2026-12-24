import { type Brain, steer } from '../shared/bot';
import * as C from '../shared/config';
import { Action, type Input, Key, isAlive, isDodging, isGliding } from '../shared/player';
import type { Room } from '../shared/room';
import { type GameEvent, NEUTRAL, type World } from '../shared/world';
import type { Isles, Person } from './isles';
import type { Cue, Marker, Panel } from './scenario';

/** Anybody who lives on the isles. They stand where they belong and turn to look at whoever comes near. */
export class Local implements Brain {
  targetId = 0;
  /** Where to wait, or undefined to stay within sword's reach of the pupil. */
  post?: { x: number; z: number };
  strike = false;
  private yaw: number;

  constructor(readonly id: number, private readonly pupil: number, private readonly who: Person) {
    this.post = who;
    this.yaw = who.faces;
  }

  think(world: World): Input {
    const me = world.players.get(this.id)!;
    const p = world.players.get(this.pupil)!;
    const dx = p.x - me.x;
    const dz = p.z - me.z;
    const dist = Math.hypot(dx, dz);
    // Teachers commit to a cut, so somebody who dashes past is safe behind their back.
    if (me.action !== Action.None) return { keys: 0, yaw: this.yaw, pitch: 0 };
    const goal = dist < 13 && isAlive(p) ? Math.atan2(-dx, -dz) : this.who.faces;
    const turn = Math.atan2(Math.sin(goal - this.yaw), Math.cos(goal - this.yaw));
    this.yaw += this.post ? turn * 0.18 : turn;
    let keys = 0;
    if (this.post) {
      const hx = this.post.x - me.x;
      const hz = this.post.z - me.z;
      if (Math.hypot(hx, hz) > 0.6) keys = steer(this.yaw, Math.atan2(-hx, -hz));
    } else if (dist > 2.2) keys = Key.Forward;
    else if (dist < 1.4) keys = Key.Back;
    if (this.strike) keys |= Key.Attack;
    this.strike = false;
    return { keys, yaw: this.yaw, pitch: 0 };
  }
}

interface Step {
  goal: string;
  /** Times to get it right, or 0 for something that's only said. */
  need: number;
  /** The teacher joins in: they can hit and be hit. */
  spar?: boolean;
  start?: () => void;
  /** Runs every tick. True each time the pupil gets it right. */
  run?: (events: GameEvent[]) => boolean;
}

/** How far the pupil may wander before the teacher takes it as a no. */
const TETHER: Record<string, number> = { leap: 20, pull: 26, throw: 24, glide: 95 };
const CUE_TICKS = 32;
/** What each teacher says to somebody who comes back. */
export const LATER: Record<string, string> = {
  wren: 'Look for the tall lights. Each one is somebody with something to teach.',
  leap: 'North of the abbey the bridge is gone, but the stones are still there. You could reach them now.',
  dash: 'There are veils on the isles that only stop people who hesitate. Dash through them.',
  push: 'People fly farther the more hurt they are. Worth remembering near an edge.',
  pull: 'There is a gold ring out over the east side. It is the first of three, and the last is at the belfry.',
  throw: 'Three more chimes hang off the north side of the cloister. Corvin will not hear you knock any other way.',
  glide: 'Where you see sparks rising, the air is warm. Spread your robe in it and it will carry you up.',
};

/**
 * One teacher's lesson, given on the spot. Nobody can lose: health comes back while it lasts, and
 * walking away is a perfectly good answer.
 */
export class Tutor {
  readonly panel: Panel;
  marker?: Marker;
  cue?: Cue;
  finished = false;
  /** Goes up each time the pupil gets something right. */
  praise = 0;
  private readonly steps: Step[];
  private at = -1;
  private pause = 1;
  private tick = 0;
  private saying = 0;
  /** Ticks until the teacher's next cut. */
  private beat = 60;
  private sinceCut = 999;
  private dodged = false;
  private struck = false;
  private guarded = -99;
  private dashed = -99;
  private aloft = 0;

  constructor(private readonly room: Room, private readonly land: Isles, private readonly me: number, readonly who: Person, private readonly body: Local, private readonly rung: ReadonlySet<string>) {
    this.panel = { title: who.name, text: '', hint: '', done: 0, total: 0 };
    this.steps = this.lesson(who.id);
  }

  private get player() { return this.room.world.players.get(this.me)!; }
  private get teacher() { return this.room.world.players.get(this.body.id)!; }

  /** The teacher, while they have their blade out. */
  get sparring() { return this.steps[this.at]?.spar ? this.body.id : 0; }

  /** Whether the pupil has gone too far to still be listening. */
  get abandoned() {
    const p = this.player;
    return !isAlive(p) || Math.hypot(p.x - this.who.x, p.z - this.who.z) > (TETHER[this.who.id] ?? 15);
  }

  private lesson(id: string): Step[] {
    const { land } = this;
    const say = (goal: string): Step => ({ goal, need: 0 });
    const reach = (goal: string, to: Marker): Step => ({
      goal, need: 1, start: () => { this.marker = to; },
      run: () => {
        const p = this.player;
        return p.grounded === 1 && Math.hypot(p.x - to.x, p.z - to.z) < to.r && Math.abs(p.y - to.y) < 0.6;
      },
    });
    switch (id) {
      case 'wren': return [
        say('Good, you are up. The Beacon was broken in the night, and its embers came down all over the isles.'),
        say('It was our own people. They call themselves the Quenched, and they mean to put out the rest of us. Show me you can still hold a sword.'),
        {
          need: 1, spar: true, goal: 'Come close and hold {attack} until all three cuts have landed.',
          run: (events) => events.some((e) => e[0] === 'hit' && e[2] === this.me) && this.player.action === Action.Swing3,
        },
        {
          need: 2, spar: true, goal: 'Now I attack. Face me and hold {guard} to block.',
          start: () => this.close(),
          run: (events) => {
            this.attack();
            return events.some((e) => (e[0] === 'block' || e[0] === 'parry') && e[1] === this.me);
          },
        },
        {
          need: 2, spar: true, goal: 'A guard raised at the last moment parries, and leaves them open. Hold {guard} from the moment the ring closes until my blade lands.',
          start: () => this.close(),
          run: (events) => {
            this.ring(this.attack());
            if (events.some((e) => e[0] === 'block' && e[1] === this.me)) this.panel.hint = 'Too early. Let go of the guard, then press it as the ring closes.';
            if (this.player.guardT > 0) this.guarded = this.tick;
            if (events.some((e) => e[0] === 'hit' && e[1] === this.me)) {
              this.panel.hint = this.tick - this.guarded < 15 ? 'You let go too soon. Hold the guard until my blade lands.' : 'Too late. Raise it a touch sooner, and keep facing me.';
            }
            return events.some((e) => e[0] === 'parry' && e[1] === this.me);
          },
        },
        say('That will do. The rest you will have to learn from the others, and they are scattered too.'),
        say('Look for the tall lights. Each one is somebody with something to teach. Go wherever you like.'),
      ];
      case 'leap': return [
        say('You jump like somebody who expects the ground to be there afterwards.'),
        reach('Get up to the light on the rock behind me. Jump, then press {jump} again in mid-air.', { ...land.marks.leap, r: 1.6 }),
        say('There. North of the abbey the bridge is gone, but you will not need it now.'),
      ];
      case 'dash': return [
        say('The wind here does not go round things. Neither do I. Let me show you.'),
        {
          need: 2, spar: true, goal: 'Nothing can hit you in the middle of a dash. Press {dash} as the ring closes and go straight through me.',
          start: () => this.close(),
          run: (events) => this.dashThrough(events),
        },
        say('A veil is only light. Dash, and it lets you by. There is one just south of here.'),
      ];
      case 'push': return [
        say('I built that wall in a hurry and forgot something behind it. My shoulder is not what it was.'),
        {
          need: 1, goal: 'Stand in front of the loose wall and press {push}.',
          run: () => land.loose.every((w) => w.solid.gone),
        },
        say('Ha! It works on people too. The more hurt they are, the farther they fly.'),
      ];
      case 'pull': return [
        say('The arches sing if you wait. Most people do not wait.'),
        {
          need: 1, spar: true, goal: 'Aim at me and press {pull}.',
          run: (events) => events.some((e) => e[0] === 'pull' && e[1] === this.me && e[2] === this.body.id),
        },
        reach('Now the other way round. Aim at the gold ring over the tall rock and press {pull}: it will not come to you, so you go to it.', { ...land.marks.pull, r: 2.6 }),
        say('More of those hang off the east side, going up. Follow them and you will see everything.'),
      ];
      case 'throw': return [
        say('These grew where the embers fell. I hung bells in them. Nobody can reach, of course.'),
        {
          need: 3, goal: 'Ring all three. Aim at a glowing chime and press {throw}. Your blade comes back by itself.',
          start: () => { this.panel.done = this.ringing(); },
          run: () => this.ringing() > this.panel.done,
        },
        say('Lovely. Three more hang off the north side of the cloister. I hear they open something.'),
      ];
      case 'glide': return [
        say('You climbed all this way. I only ever go down.'),
        {
          need: 1, goal: 'Run off the edge, then hold {jump} to spread your robe. Try for the light down there.',
          start: () => { this.marker = { ...land.marks.glide, r: 4.5 }; },
          run: () => {
            const p = this.player;
            if (isGliding(p)) this.aloft++;
            else if (p.grounded) {
              if (this.aloft > 40) return true;
              this.aloft = 0;
            }
            return false;
          },
        },
        say('That is all there is to it. Sparks rising mean warm air: glide into it and it lifts you.'),
      ];
      default: return [];
    }
  }

  step(events: GameEvent[]) {
    this.tick++;
    const p = this.player;
    const step = this.steps[this.at];
    if (step?.spar) {
      // A teacher's patience: nobody runs out of health here.
      p.hp = Math.max(p.hp, Math.min(p.maxHp, 60));
      if (isAlive(this.teacher)) this.teacher.hp = this.teacher.maxHp;
    }
    p.focus = Math.max(p.focus, 60);
    if (this.pause > 0) {
      if (--this.pause === 0) this.advance();
      return;
    }
    if (!step) return;
    if (step.need === 0) {
      if (--this.saying <= 0) this.advance();
      return;
    }
    if (!step.run!(events)) return;
    this.panel.hint = '';
    this.praise++;
    if (++this.panel.done >= this.panel.total) {
      this.marker = this.cue = undefined;
      this.pause = 25;
    }
  }

  /** Puts the teacher back as they were. */
  leave() {
    this.body.post = this.who;
    this.room.world.rebuild(this.body.id, { side: NEUTRAL });
  }

  private advance() {
    const step = this.steps[++this.at];
    this.marker = this.cue = undefined;
    if (!step) {
      this.finished = true;
      return;
    }
    this.body.post = this.who;
    this.room.world.rebuild(this.body.id, { side: step.spar ? 2 : NEUTRAL });
    Object.assign(this.panel, { text: step.goal, hint: '', done: 0, total: step.need });
    // Long enough to read twice over.
    this.saying = 45 + step.goal.length * 1.7;
    step.start?.();
  }

  private ringing() {
    return this.land.chimes.filter((c) => c.set === 'garden' && this.rung.has(c.id)).length;
  }

  private gap() {
    return Math.hypot(this.teacher.x - this.player.x, this.teacher.z - this.player.z);
  }

  /** Comes within reach and gets ready to cut. */
  private close() {
    this.body.post = undefined;
    this.beat = 75;
    this.sinceCut = 999;
  }

  /** One cut every couple of seconds. Returns the ticks left until the next. */
  private attack() {
    this.sinceCut++;
    if (this.gap() > 3.2 && this.beat < CUE_TICKS) this.beat = CUE_TICKS;
    else this.beat--;
    if (this.beat === 0) {
      this.body.strike = true;
      this.sinceCut = -1;
      this.dodged = this.struck = false;
      this.beat = 85;
    }
    return this.beat;
  }

  /** Closes the ring as the next cut begins, or `lag` ticks into it. */
  private ring(beat: number, lag = 0) {
    const left = this.sinceCut < lag ? lag - 1 - this.sinceCut : beat + lag;
    this.cue = left < CUE_TICKS ? { by: this.body.id, left: left / CUE_TICKS } : undefined;
  }

  private dashThrough(events: GameEvent[]) {
    this.ring(this.attack(), 1);
    const p = this.player;
    const { windup, active } = C.SWINGS[0];
    if (isDodging(p)) this.dashed = this.tick;
    if (events.some((e) => (e[0] === 'hit' || e[0] === 'block') && e[1] === this.me)) {
      this.struck = true;
      this.panel.hint = this.tick - this.dashed < 20 ? 'Too early. Wait for the ring to close, then dash.' : 'Too late. Dash a touch sooner.';
    }
    if (this.sinceCut >= windup && this.sinceCut <= windup + active && isDodging(p) && this.gap() < 5) this.dodged = true;
    return this.sinceCut === windup + active + 2 && this.dodged && !this.struck;
  }
}
