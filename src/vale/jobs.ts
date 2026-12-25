import * as C from '../shared/config';
import { type PlayerState, isAlive } from '../shared/player';
import { type Lair, type Sort, lairOf } from './lairs';
import { KILNS, type Spot } from './places';
import type { Saga } from './saga';
import { LETTERS, lettersLeft } from './tale';

/*
 * The two jobs that are over in one go: a night by the charcoal, and a ride against the clock.
 */

const WAVES: Array<Array<[Sort, number]>> = [[['hound', 3]], [['quenched', 2], ['hound', 1]], [['quenched', 3], ['hound', 1]]];
/** Seconds a fire lasts by itself, and what a log is worth out of a hundred. */
const LASTS = 72;
const LOG = 42;
const YARD = { x: -238, z: -203 };

export class Watch {
  on = false;
  /** What's left of the fire, out of a hundred. */
  heat = 100;
  private wave = 0;
  private wait = 0;
  private lair?: Lair;
  constructor(private readonly saga: Saga) {}

  begin() {
    Object.assign(this, { on: true, heat: 78, wave: 0, wait: 7 * C.TICK_RATE, lair: undefined });
    this.saga.go('fire', 'watch');
    this.saga.tip('watch', 'Stand by either heap to feed it. Do it before the glow is gone, even if something is trying to stop you.');
  }

  step(p: PlayerState) {
    if (!this.on) return;
    const { saga } = this;
    const was = this.heat;
    this.heat -= (100 / LASTS) * C.DT;
    if (was > 30 && this.heat <= 30) saga.tell({ kind: 'think', text: 'The glow is going down.' });
    if (this.heat <= 0) return this.lose('It has gone out. Joss says there is always tomorrow night, and does not sound as if there is.');
    if (!isAlive(p) || Math.hypot(p.x - YARD.x, p.z - YARD.z) > 58) return this.lose('Nobody was with the fire, and now there is no fire.');
    if (this.lair && saga.lairs.includes(this.lair)) return;
    if (this.lair) {
      this.lair = undefined;
      this.wait = 6 * C.TICK_RATE;
    }
    if (--this.wait > 0) return;
    if (this.wave < WAVES.length) return this.come(WAVES[this.wave++]);
    this.on = false;
    saga.tell({ kind: 'think', text: 'Nothing else is coming. It is ticking, the way iron does when it cools.' });
    saga.go('fire', 'paid');
  }

  private come(who: Array<[Sort, number]>) {
    const { saga } = this;
    const l = lairOf({ id: 'watch', ...YARD, r: 30, who, attackers: 2, passing: true, over: () => {} });
    const from: Spot[] = [];
    for (let i = 0; i < 200 && from.length < who.reduce((n, [, k]) => n + k, 0); i++) {
      const a = this.wave * 2.1 + (saga.world.random() - 0.5) * 2;
      const d = 23 + saga.world.random() * 6;
      const [x, z] = [YARD.x + Math.sin(a) * d, YARD.z + Math.cos(a) * d];
      if (!saga.land.blocked(x, saga.land.heightAt(x, z) + 0.8, z, 0.6)) from.push([x, z]);
    }
    saga.lairs.push(l);
    saga.fill(l, from);
    saga.rouse(l);
    this.lair = l;
  }

  /** The heap that's close enough to feed, if it wants feeding. */
  near(p: PlayerState) { return this.on && this.heat < 74 ? KILNS.find(([x, z]) => Math.hypot(x - p.x, z - p.z) < 4.4) : undefined; }
  feed([x, z]: Spot) {
    this.heat = Math.min(100, this.heat + LOG);
    this.saga.tell({ kind: 'fed', x, y: this.saga.land.heightAt(x, z) + 1.6, z });
  }

  private lose(why: string) {
    this.saga.tell({ kind: 'think', text: why });
    this.stop();
  }
  stop() {
    if (!this.on) return;
    this.on = false;
    if (this.lair && this.saga.lairs.includes(this.lair)) this.saga.drop(this.lair);
    this.saga.go('fire', 'dusk');
  }
}

/** Seconds for all three letters. At a gallop, by the roads, it's about seventy. */
export const POST = 125;
export class Ride {
  /** Ticks left. */
  left = 0;
  constructor(private readonly saga: Saga) {}

  begin() {
    this.left = POST * C.TICK_RATE;
    this.saga.go('letters', 'ride');
  }

  step(p: PlayerState) {
    const { saga } = this;
    if (saga.at('letters') !== 'ride') return;
    const to = lettersLeft(saga).find((l) => Math.hypot(l.at[0] - p.x, l.at[1] - p.z) < 8);
    if (to) {
      saga.raise(`letter:${to.id}`);
      saga.tell({ kind: 'letter', name: to.name });
      saga.tell({ kind: 'think', text: to.says });
      if (!lettersLeft(saga).length) return this.end('back');
    }
    if (--this.left > 0) return;
    saga.tell({ kind: 'think', text: 'Too late. I can hear Nan being disappointed from here.' });
    this.end('late');
  }

  end(stage: 'back' | 'late') {
    for (const l of LETTERS) this.saga.lower(`letter:${l.id}`);
    this.saga.go('letters', stage);
  }

  get clock() {
    const s = Math.max(0, Math.ceil(this.left / C.TICK_RATE));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
}
