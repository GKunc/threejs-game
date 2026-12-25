import { type Input, Key } from '../shared/player';
import { store } from './store';

const CODES: Record<string, number> = {
  KeyW: Key.Forward, ArrowUp: Key.Forward, KeyS: Key.Back, ArrowDown: Key.Back,
  KeyA: Key.Left, ArrowLeft: Key.Left, KeyD: Key.Right, ArrowRight: Key.Right,
  Space: Key.Jump, ShiftLeft: Key.Dash, ShiftRight: Key.Dash,
  KeyQ: Key.Push, KeyE: Key.Pull, KeyF: Key.Throw,
  KeyR: Key.SpecialA, KeyC: Key.SpecialB, KeyG: Key.SpecialC,
};
const BUTTONS: Record<number, number> = { 0: Key.Attack, 1: Key.Throw, 2: Key.Guard };

export const isTouch = matchMedia('(hover: none) and (pointer: coarse)').matches;

/** Thumb buttons: [label, key, size, distance from the right edge, distance from the bottom]. */
const THUMBS: Array<[string, number, number, number, number]> = [
  ['Swing', Key.Attack, 88, 26, 26], ['Guard', Key.Guard, 66, 126, 22], ['Jump', Key.Jump, 62, 34, 126],
  ['Dash', Key.Dash, 58, 112, 100], ['Push', Key.Push, 56, 186, 78], ['Pull', Key.Pull, 56, 172, 144], ['Throw', Key.Throw, 56, 106, 170],
  // These three get their names, and appear, once there's something to put in them.
  ['', Key.SpecialA, 60, 30, 200], ['', Key.SpecialB, 60, 98, 236], ['', Key.SpecialC, 60, 170, 212],
];

/** Turns keyboard, mouse and touch into the one Input shape the game understands. */
export class Controls {
  yaw = 0;
  pitch = -0.12;
  scoreboard = false;
  sensitivity = Number(store.get('speed')) || 1;
  /** Fires when the mouse is captured or let go. */
  onCapture: (captured: boolean) => void = () => {};
  /** Tab or M while playing. True if there was a map to open. */
  onMap: () => boolean = () => false;
  /** First look at any key pressed while playing. True if it was meant for something else. */
  onKey: (code: string) => boolean = () => false;
  /** A click or a tap on the view while playing. True if it was meant for something else. */
  onClick: () => boolean = () => false;
  onWheel: (down: boolean) => void = () => {};
  /** Set while there's something to read: the view stays where it is. */
  still = false;
  readonly thumbs = new Map<number, HTMLButtonElement>();
  private readonly down = new Set<string>();
  private held = 0;
  /** Taps shorter than one tick would otherwise be missed. */
  private tapped = 0;
  private stick = { id: -1, x: 0, y: 0, dx: 0, dy: 0 };
  private look = { id: -1, x: 0, y: 0 };

  constructor(private readonly canvas: HTMLCanvasElement, touch: HTMLElement, private readonly stickEl: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.freeLook) this.letGo();
      if ((e.code === 'Tab' || e.code === 'KeyM') && this.captured && this.onMap()) {
        e.preventDefault();
        return;
      }
      if (e.code === 'Tab' && this.captured) {
        e.preventDefault();
        this.scoreboard = true;
      }
      if (this.captured && !e.ctrlKey && !e.metaKey) {
        this.down.add(e.code);
        if (e.repeat ? this.taken.has(e.code) : this.onKey(e.code)) {
          this.taken.add(e.code);
          e.preventDefault();
          return;
        }
      }
      const k = CODES[e.code];
      if (!k || !this.captured) return;
      e.preventDefault();
      if (!e.repeat) this.press(k);
    });
    addEventListener('keyup', (e) => {
      if (e.code === 'Tab') this.scoreboard = false;
      this.down.delete(e.code);
      this.taken.delete(e.code);
      const k = CODES[e.code];
      if (k) this.held &= ~k;
    });
    addEventListener('blur', () => this.release());
    canvas.addEventListener('mousedown', (e) => {
      if (this.captured && !this.onClick() && BUTTONS[e.button]) this.press(BUTTONS[e.button]);
    });
    addEventListener('wheel', (e) => { if (this.captured) this.onWheel(e.deltaY > 0); }, { passive: true });
    addEventListener('mouseup', (e) => { this.held &= ~(BUTTONS[e.button] ?? 0); });
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (!this.captured || isTouch) return;
      // Browsers can report one enormous movement as they capture the mouse. Nobody moves that far in one event.
      if (Math.abs(e.movementX) > 220 || Math.abs(e.movementY) > 220) return;
      if (performance.now() - this.capturedAt < 80) return;
      this.turn(e.movementX * 0.0023, e.movementY * 0.0023);
    });
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement) {
        this.hasLocked = true;
        this.freeLook = false;
      }
      this.release();
      this.capturedAt = performance.now();
      this.onCapture(this.captured);
    });
    if (isTouch) this.setUpTouch(touch);
  }

  private readonly taken = new Set<string>();
  /** Whether a key is down, by where it is on the keyboard. */
  isDown(code: string) { return this.down.has(code); }

  private touchActive = false;
  private capturedAt = 0;
  /** Embedded pages may not be allowed to capture the mouse. The camera then follows plain mouse movement. */
  private freeLook = false;
  private hasLocked = false;
  get captured() { return isTouch ? this.touchActive : this.freeLook || document.pointerLockElement === this.canvas; }

  capture() {
    if (isTouch) {
      this.touchActive = true;
      this.onCapture(true);
      return;
    }
    // Chrome also refuses for about a second after Esc. The panel then stays up, so people can click again.
    const refused = () => {
      if (!this.hasLocked) this.freeLook = true;
      this.onCapture(this.captured);
    };
    try {
      const p = this.canvas.requestPointerLock() as Promise<void> | undefined;
      p?.catch(refused);
    } catch {
      refused();
    }
  }

  letGo() {
    this.release();
    if (isTouch) {
      this.touchActive = false;
      this.onCapture(false);
    } else if (this.freeLook) {
      this.freeLook = false;
      this.onCapture(false);
    } else {
      document.exitPointerLock();
    }
  }

  read(): Input {
    let keys = this.held | this.tapped;
    this.tapped = 0;
    const { dx, dy } = this.stick;
    if (Math.hypot(dx, dy) > 0.25) {
      const a = Math.atan2(dy, dx);
      if (Math.sin(a) < -0.38) keys |= Key.Forward;
      if (Math.sin(a) > 0.38) keys |= Key.Back;
      if (Math.cos(a) < -0.38) keys |= Key.Left;
      if (Math.cos(a) > 0.38) keys |= Key.Right;
    }
    return { keys: this.captured && !this.still ? keys : 0, yaw: this.yaw, pitch: this.pitch };
  }

  private press(k: number) {
    this.held |= k;
    this.tapped |= k;
  }

  private release() {
    this.held = 0;
    this.tapped = 0;
    this.down.clear();
    this.taken.clear();
    this.scoreboard = false;
  }

  private turn(dx: number, dy: number) {
    if (this.still) return;
    // Rounding keeps input messages short and is far finer than anyone can aim.
    const snap = (n: number) => Math.round(n * 1000) / 1000;
    this.yaw = snap(this.yaw - dx * this.sensitivity);
    this.pitch = snap(Math.max(-1.1, Math.min(0.9, this.pitch - dy * this.sensitivity)));
  }

  private setUpTouch(layer: HTMLElement) {
    document.documentElement.classList.add('touch');
    const knob = this.stickEl.firstElementChild as HTMLElement;

    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.captured || this.onClick()) return;
      if (e.clientX < innerWidth * 0.45 && this.stick.id < 0) {
        this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
        this.stickEl.style.left = `${e.clientX}px`;
        this.stickEl.style.top = `${e.clientY}px`;
        knob.style.transform = '';
        this.stickEl.classList.add('on');
      } else if (this.look.id < 0) {
        this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }
    });
    addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stick.id) {
        let dx = (e.clientX - this.stick.x) / 52;
        let dy = (e.clientY - this.stick.y) / 52;
        const d = Math.max(1, Math.hypot(dx, dy));
        dx /= d; dy /= d;
        this.stick.dx = dx;
        this.stick.dy = dy;
        knob.style.transform = `translate(${dx * 46}px, ${dy * 46}px)`;
      } else if (e.pointerId === this.look.id) {
        this.turn((e.clientX - this.look.x) * 0.0062, (e.clientY - this.look.y) * 0.005);
        this.look.x = e.clientX;
        this.look.y = e.clientY;
      }
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId === this.stick.id) {
        this.stick = { id: -1, x: 0, y: 0, dx: 0, dy: 0 };
        this.stickEl.classList.remove('on');
      }
      if (e.pointerId === this.look.id) this.look.id = -1;
    };
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);

    for (const [label, key, size, right, bottom] of THUMBS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = `width:${size}px;height:${size}px;right:calc(${right}px + env(safe-area-inset-right));bottom:calc(${bottom}px + env(safe-area-inset-bottom))`;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.press(key);
        b.classList.add('on');
        // Sliding a thumb off a button turns the camera, so you can aim while swinging.
        if (this.look.id < 0) this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
        const end = (u: PointerEvent) => {
          if (u.pointerId !== e.pointerId) return;
          this.held &= ~key;
          b.classList.remove('on');
          removeEventListener('pointerup', end);
          removeEventListener('pointercancel', end);
        };
        addEventListener('pointerup', end);
        addEventListener('pointercancel', end);
      });
      b.hidden = !label;
      layer.append(b);
      this.thumbs.set(key, b);
    }
  }
}
