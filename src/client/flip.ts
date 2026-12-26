import type { PlayerState } from '../shared/player';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** How long it takes, in seconds. It's most of the way round at the top of a leap, which is the soonest anybody could land. */
const LASTS = 0.56;
/** Somebody with something else to do gets it over with this much faster, and with the ground under them faster still. */
const [BUSY, LANDED] = [2.2, 5];

/** The somersault in a leap. It's only for show: whatever hits them doesn't know which way up they are. */
export class Flip {
  /** How far round they are, from 0 to 1, and how tightly they're curled up. */
  turn = 0;
  tuck = 0;
  /** What they go round: head first the way they're going, to the right and back. */
  readonly axis = { x: -1, z: 0 };
  private t = 1;
  /** Nobody comes into the world halfway round. */
  private leaps = 1;

  /** `side` and `forward` are how fast they're going, and `busy` is whether they're doing anything besides. */
  update(dt: number, p: Pick<PlayerState, 'leaps' | 'grounded'>, side: number, forward: number, busy: boolean) {
    if (p.leaps > this.leaps && !p.grounded && this.t >= 1) {
      this.t = 0;
      const speed = Math.hypot(side, forward);
      Object.assign(this.axis, speed > 1 ? { x: -forward / speed, z: -side / speed } : { x: -1, z: 0 });
    }
    this.leaps = p.leaps;
    if (this.t < 1) this.t = Math.min(1, this.t + (dt / LASTS) * (p.grounded ? LANDED : busy ? BUSY : 1));
    const { t } = this;
    this.turn = t < 1 ? t * 0.35 + smooth(t) * 0.65 : 0;
    this.tuck = smooth(clamp(t / 0.28, 0, 1)) * (1 - smooth(clamp((t - 0.58) / 0.4, 0, 1)));
  }

  /** Back on their feet at once. */
  stop() {
    this.t = 1;
    this.turn = this.tuck = 0;
  }
}
