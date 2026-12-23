import type { Controls } from './race';

type Key = 'gas' | 'brake' | 'left' | 'right' | 'handbrake' | 'nitro';

const KEYS: Record<string, Key> = {
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  Space: 'handbrake', ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyN: 'nitro', KeyX: 'nitro',
};

export const isTouch = matchMedia('(hover: none) and (pointer: coarse)').matches;

/** Turns keys and thumbs into driving. On a touch screen the car accelerates by itself. */
export class Driver {
  private readonly held = new Set<Key>();

  constructor(touch: HTMLElement, private readonly racing: () => boolean) {
    addEventListener('keydown', (e) => {
      const key = KEYS[e.code];
      if (!key || !racing()) return;
      e.preventDefault();
      this.held.add(key);
    });
    addEventListener('keyup', (e) => this.held.delete(KEYS[e.code]));
    addEventListener('blur', () => this.held.clear());
    if (!isTouch) return;
    document.documentElement.classList.add('touch');
    addEventListener('contextmenu', (e) => e.preventDefault());
    for (const button of touch.querySelectorAll('button')) {
      const key = button.dataset.key as Key;
      const set = (on: boolean) => {
        button.classList.toggle('on', on);
        if (on) this.held.add(key);
        else this.held.delete(key);
      };
      button.addEventListener('pointerdown', (e) => { button.setPointerCapture(e.pointerId); set(true); });
      for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(end, () => set(false));
    }
  }

  release() { this.held.clear(); }

  read(): Controls {
    if (!this.racing()) return { steer: 0, gas: 0, brake: 0, handbrake: 0, nitro: 0 };
    const on = (key: Key) => Number(this.held.has(key));
    return { steer: on('right') - on('left'), brake: on('brake'), gas: isTouch ? 1 - on('brake') : on('gas'), handbrake: on('handbrake'), nitro: on('nitro') };
  }
}
