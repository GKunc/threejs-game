import { type Brain, steer } from '../shared/bot';
import * as C from '../shared/config';
import { Action, type Input, Key, isAlive, isDodging } from '../shared/player';
import type { GameEvent, World } from '../shared/world';
import { Scenario } from './scenario';

export const LESSONS_ID = 'lessons';
export const LESSONS_XP = 100;

interface Step {
  lesson: number;
  goal: string;
  need: number;
  start: () => void;
  /** Runs every tick. True each time the pupil gets it right. */
  run: (events: GameEvent[]) => boolean;
}

/** The training partner. Does nothing on her own except stand where she's told and face the pupil. */
class Partner implements Brain {
  targetId = 0;
  /** Where to wait, or undefined to stay within sword's reach of the pupil. */
  post?: { x: number; z: number };
  strike = false;
  private yaw = 0;

  constructor(readonly id: number, private readonly pupil: number) {}

  think(world: World): Input {
    const me = world.players.get(this.id)!;
    const p = world.players.get(this.pupil)!;
    const dx = p.x - me.x;
    const dz = p.z - me.z;
    // She commits to a cut, so somebody who dashes past her is safe behind her back.
    if (me.action !== Action.None) return { keys: 0, yaw: this.yaw, pitch: 0 };
    const yaw = (this.yaw = Math.atan2(-dx, -dz));
    let keys = 0;
    if (this.post) {
      const hx = this.post.x - me.x;
      const hz = this.post.z - me.z;
      if (Math.hypot(hx, hz) > 0.5) keys = steer(yaw, Math.atan2(-hx, -hz));
    } else {
      const dist = Math.hypot(dx, dz);
      if (dist > 2.2) keys = Key.Forward;
      else if (dist < 1.4) keys = Key.Back;
      if (Math.hypot(me.x, me.z) > C.ARENA_RADIUS - 2) keys = steer(yaw, Math.atan2(me.x, me.z));
    }
    if (this.strike) keys |= Key.Attack;
    this.strike = false;
    return { keys, yaw, pitch: 0 };
  }
}

const LESSONS = ['On your feet', 'The cut', 'Guard and parry', 'The dash', 'The push', 'The long reach'];
/** Places on the rim with neither a pillar nor a plinth in the way. */
const GAPS = [0, 72, 108, 180, 252, 288].map((d) => (d * Math.PI) / 180);
const CUE_TICKS = 32;

/** Six short exercises. Nobody can lose: health comes back and a fall costs nothing. */
export class Lessons extends Scenario {
  private partner?: Partner;
  private at = -1;
  private pause = 0;
  /** Ticks until the partner's next cut. */
  private beat = 60;
  private sinceCut = 999;
  private dodged = false;
  private struck = false;
  private guarded = -99;
  private dashed = -99;
  private gone = 0;

  constructor() {
    super(LESSONS[0]);
  }

  protected start() {
    this.world.enter(this.me, 0, 7);
    this.advance();
  }

  private readonly steps: Step[] = [
    {
      lesson: 0, need: 2, goal: 'Walk into the light. {move} moves you, {look} turns you.',
      start: () => this.light(0, 0),
      run: () => {
        if (!this.reached()) return false;
        this.light(-6, 2);
        return true;
      },
    },
    {
      lesson: 0, need: 1, goal: 'This one is up on the stone. Jump with {jump}.',
      start: () => {
        const p = this.player;
        const near = [...C.PLINTHS].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
        this.light(near.x, near.z, near.top);
      },
      run: () => this.reached(),
    },
    {
      lesson: 1, need: 2, goal: 'Go up to Sister Wren and hold {attack} until all three cuts have landed.',
      start: () => this.summon(4),
      run: (events) => events.some((e) => e[0] === 'hit' && e[2] === this.me) && this.player.action === Action.Swing3,
    },
    {
      lesson: 2, need: 2, goal: 'Now she attacks. Face her and hold {guard} to block.',
      start: () => this.spar(),
      run: (events) => {
        this.attack();
        return events.some((e) => (e[0] === 'block' || e[0] === 'parry') && e[1] === this.me);
      },
    },
    {
      lesson: 2, need: 2, goal: 'A guard raised at the last moment parries, and leaves her open. Hold {guard} from the moment the ring closes until her blade lands.',
      start: () => this.spar(),
      run: (events) => {
        this.cue(this.attack());
        if (events.some((e) => e[0] === 'block' && e[1] === this.me)) this.status.hint = 'Too early. Let go of the guard, then press it as the ring closes.';
        if (this.player.guardT > 0) this.guarded = this.tick;
        if (events.some((e) => e[0] === 'hit' && e[1] === this.me)) {
          this.status.hint = this.tick - this.guarded < 15 ? 'You let go too soon. Hold the guard until her blade lands.' : 'Too late. Raise it a touch sooner, and keep facing her.';
        }
        return events.some((e) => e[0] === 'parry' && e[1] === this.me);
      },
    },
    {
      lesson: 3, need: 2, goal: 'Nothing can hit you in the middle of a dash. Press {dash} as the ring closes and go straight through her.',
      start: () => this.spar(),
      run: (events) => {
        this.cue(this.attack(), 1);
        const p = this.player;
        const { windup, active } = C.SWINGS[0];
        if (isDodging(p)) this.dashed = this.tick;
        if (events.some((e) => (e[0] === 'hit' || e[0] === 'block') && e[1] === this.me)) {
          this.struck = true;
          this.status.hint = this.tick - this.dashed < 20 ? 'Too early. Wait for the ring to close, then dash.' : 'Too late. Dash a touch sooner.';
        }
        if (this.sinceCut >= windup && this.sinceCut <= windup + active && isDodging(p) && this.gap() < 5) this.dodged = true;
        if (this.sinceCut !== windup + active + 2) return false;
        return this.dodged && !this.struck;
      },
    },
    {
      lesson: 4, need: 2, goal: 'A push sends the wounded flying. She is hurt and close to the edge: stand in front of her and press {push}.',
      start: () => this.toEdge(),
      run: (events) => {
        const she = this.world.players.get(this.partner!.id)!;
        if (isAlive(she)) she.hp = Math.min(she.hp, 25);
        for (const e of events) {
          if (e[0] !== 'kill' || e[1] !== she.id) continue;
          this.gone = this.tick;
          if (e[3] === 'fall') return true;
          this.status.hint = 'She needs to go over the edge. Leave the blade and use {push}.';
        }
        if (!isAlive(she) && this.tick - this.gone > 45) this.toEdge();
        return false;
      },
    },
    {
      lesson: 5, need: 1, goal: 'She is out of reach. Aim at her and press {pull} to bring her to you.',
      start: () => this.summon(9),
      run: (events) => events.some((e) => e[0] === 'pull' && e[1] === this.me && e[2] === this.partner!.id),
    },
    {
      lesson: 5, need: 1, goal: 'Or send the blade to her. Aim and press {throw}. It comes back on its own.',
      start: () => this.summon(9),
      run: (events) => !this.player.blade && events.some((e) => e[0] === 'hit' && e[2] === this.me),
    },
  ];

  /** Moves on without getting it right. */
  skip() {
    if (!this.status.outcome && this.pause === 0) this.finishStep();
  }

  protected run(events: GameEvent[]) {
    const p = this.player;
    // A teacher's patience: nobody runs out of health or focus here.
    p.hp = Math.max(p.hp, 60);
    p.focus = Math.max(p.focus, 60);
    const she = this.partner && this.world.players.get(this.partner.id);
    if (she && isAlive(she) && this.steps[this.at]?.lesson !== 4) she.hp = she.maxHp;
    if (this.status.outcome) return;

    if (this.pause > 0) {
      if (--this.pause === 0) this.advance();
      return;
    }
    // Sent over the edge when that wasn't the exercise? She comes back and it starts again.
    if (she && !isAlive(she) && this.steps[this.at].lesson !== 4) {
      if (she.actionT > 40) {
        this.summon(3);
        this.steps[this.at].start();
      }
      return;
    }
    if (!this.steps[this.at].run(events)) return;
    this.status.hint = '';
    if (++this.status.done >= this.status.total) this.finishStep();
  }

  private finishStep() {
    Object.assign(this.status, { cue: undefined, marker: undefined, hint: '' });
    this.pause = 40;
  }

  private advance() {
    const step = this.steps[++this.at];
    if (!step) {
      this.status.tally = [{ label: 'For all six', xp: LESSONS_XP }];
      this.end('won');
      return;
    }
    Object.assign(this.status, { title: LESSONS[step.lesson], part: [step.lesson + 1, LESSONS.length], goal: step.goal, hint: '', done: 0, total: step.need });
    step.start();
  }

  private light(x: number, z: number, y = 0) {
    this.status.marker = { x, y, z, r: 1.1 };
  }

  private reached() {
    const m = this.status.marker;
    const p = this.player;
    return !!m && p.grounded === 1 && Math.hypot(p.x - m.x, p.z - m.z) < m.r && Math.abs(p.y - m.y) < 0.4;
  }

  private gap() {
    const she = this.world.players.get(this.partner!.id)!;
    return Math.hypot(she.x - this.player.x, she.z - this.player.z);
  }

  /** Brings the partner in, or back, `ahead` metres in front of the pupil and leaves her standing there. */
  private summon(ahead: number) {
    const p = this.player;
    let x = p.x - Math.sin(p.yaw) * ahead;
    let z = p.z - Math.cos(p.yaw) * ahead;
    if (Math.hypot(x, z) > 6) {
      // Too near the rim that way, so put her across the floor instead.
      const d = Math.hypot(p.x, p.z) || 1;
      x = p.x - (p.x / d) * ahead;
      z = p.z - (p.z / d) * ahead;
    }
    this.move(x, z);
  }

  private move(x: number, z: number) {
    if (!this.partner) {
      this.room.addCharacter({ name: 'Sister Wren', color: 3, look: 7 }, { side: 2, might: 0.4 }, (id) => (this.partner = new Partner(id, this.me)));
    }
    this.partner!.post = { x, z };
    this.world.enter(this.partner!.id, x, z, 5);
    this.world.players.get(this.partner!.id)!.shield = 0;
  }

  private spar() {
    if (!isAlive(this.world.players.get(this.partner!.id)!)) this.summon(3);
    this.partner!.post = undefined;
    this.beat = 75;
    this.sinceCut = 999;
  }

  /** One cut every couple of seconds. Returns the ticks left until the next. */
  private attack() {
    this.sinceCut++;
    if (this.gap() > 3.2 && this.beat < CUE_TICKS) this.beat = CUE_TICKS;
    else this.beat--;
    if (this.beat === 0) {
      this.partner!.strike = true;
      this.sinceCut = -1;
      this.dodged = this.struck = false;
      this.beat = 85;
    }
    return this.beat;
  }

  /** Closes the ring as the next cut begins, or `lag` ticks into it. */
  private cue(beat: number, lag = 0) {
    const left = this.sinceCut < lag ? lag - 1 - this.sinceCut : beat + lag;
    this.status.cue = left < CUE_TICKS ? { by: this.partner!.id, left: left / CUE_TICKS } : undefined;
  }

  private toEdge() {
    const p = this.player;
    const facing = Math.atan2(-Math.cos(p.yaw), -Math.sin(p.yaw));
    const off = (a: number) => Math.abs(Math.atan2(Math.sin(a - facing), Math.cos(a - facing)));
    const a = [...GAPS].sort((m, n) => off(m) - off(n))[0];
    this.move(Math.cos(a) * 12, Math.sin(a) * 12);
  }
}
