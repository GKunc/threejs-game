import { describe, expect, it } from 'vitest';
import { Presses } from '../src/client/presses';
import { TICK_RATE } from '../src/shared/config';
import { Key, newPlayer, stepPlayer } from '../src/shared/player';

const K = Key.Jump;
const ticks = (p: Presses, n: number) => Array.from({ length: n }, () => (p.take() ? 1 : 0)).join('');

describe('presses', () => {
  it('hold for as long as the key is down', () => {
    const p = new Presses();
    p.down(K);
    expect(ticks(p, 3)).toBe('111');
    p.up(K);
    expect(ticks(p, 2)).toBe('00');
  });

  it('are not lost between two ticks', () => {
    const p = new Presses();
    p.down(K); p.up(K);
    expect(ticks(p, 3)).toBe('100');
  });

  it('come up for a tick when the key was let go and pressed again before anybody looked', () => {
    const p = new Presses();
    p.down(K);
    expect(ticks(p, 1)).toBe('1');
    p.up(K); p.down(K);
    expect(ticks(p, 4)).toBe('0111');
  });

  it('are still two when both came at once, and never more', () => {
    const p = new Presses();
    for (let i = 0; i < 4; i++) { p.down(K); p.up(K); }
    expect(ticks(p, 6)).toBe('101000');
    p.down(K); p.up(K); p.down(K);
    expect(ticks(p, 5)).toBe('10111');
  });

  it('leave the other keys alone, and all go away together', () => {
    const p = new Presses();
    p.down(Key.Forward); p.down(K);
    p.take();
    p.up(K); p.down(K);
    expect(p.take()).toBe(Key.Forward);
    expect(p.take()).toBe(Key.Forward | K);
    p.down(Key.Push);
    p.clear();
    expect(ticks(p, 3)).toBe('000');
  });

  // Two taps on a phone, however quick the thumb and however slow the phone.
  for (const fps of [12, 20, 30, 45, 60]) {
    it(`make a leap out of two quick taps at ${fps} pictures a second`, () => {
      for (const [hold, gap] of [[20, 20], [40, 30], [60, 60], [90, 120], [120, 250]]) for (let shift = 0; shift < 90; shift += 15) {
        const [keys, me] = [new Presses(), newPlayer(1)];
        me.x = 3;
        me.z = 3;
        const events = [200, 200 + hold, 200 + hold + gap, 200 + 2 * hold + gap].map((at, i) => ({ at: at + shift, down: i % 2 === 0 }));
        let [due, leapt] = [0, false];
        for (let now = 0; now < 1500; now += 1000 / fps) {
          while (events.length && events[0].at <= now) (events.shift()!.down ? keys.down(K) : keys.up(K));
          for (due += 1 / fps; due >= 1 / TICK_RATE; due -= 1 / TICK_RATE) {
            stepPlayer(me, { keys: keys.take(), yaw: 0, pitch: 0 });
            leapt ||= me.leaps > 0;
          }
        }
        expect(leapt, `${hold} ms down, ${gap} ms up, ${shift} ms late`).toBe(true);
      }
    });
  }
});
