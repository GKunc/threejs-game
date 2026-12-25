import { $ } from '../hud';
import { isTouch } from '../input';

export interface Option {
  text: string;
  /** To the right of it: a price, or how much you have. */
  detail?: string;
  /** Why it can't be chosen. */
  bar?: string;
  /** Replaces the line above while this one is picked out. */
  about?: string;
}

/** Whoever is speaking, what they say, and what you can say back. The notice board and the shops use it too. */
export class Speech {
  private options: Option[] = [];
  private at = 0;
  private line = '';
  private since = 0;
  private shown = '';

  constructor(private readonly on: { next(): void; pick(i: number): void; leave(): void; moved(): void }) {
    $('talk').addEventListener('pointerdown', (e) => e.stopPropagation());
    $('talk-next').addEventListener('click', () => this.confirm());
  }

  get open() { return !$('talk').hidden; }
  /** For as long as it would take to say the line out loud. */
  get saying() { return this.open && performance.now() - this.since < 250 + Math.min(this.line.length, 170) * 58; }
  get asking() { return this.options.length > 0; }

  show(name: string, line: string, options: Option[]) {
    const now = JSON.stringify([name, line, options]);
    if (now === this.shown) return;
    this.shown = now;
    this.options = options;
    this.line = line;
    this.at = Math.max(0, options.findIndex((o) => !o.bar));
    this.since = performance.now();
    $('talk').hidden = false;
    $('talk-name').textContent = name;
    $('talk-name').hidden = !name;
    $('talk-next').hidden = options.length > 0;
    $('talk-choices').replaceChildren(...options.map((o, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.disabled = !!o.bar;
      const key = document.createElement('kbd');
      key.textContent = String(i + 1);
      const text = document.createElement('span');
      text.textContent = o.text;
      b.append(...(isTouch || i > 8 ? [] : [key]), text);
      if (o.bar ?? o.detail) {
        const more = document.createElement('small');
        more.textContent = o.bar ?? o.detail!;
        b.append(more);
      }
      b.addEventListener('pointerenter', () => { if (!isTouch) this.move(i); });
      b.addEventListener('click', () => { this.at = i; this.confirm(); });
      li.append(b);
      return li;
    }));
    this.mark();
  }

  hide() {
    this.shown = '';
    this.options = [];
    $('talk').hidden = true;
  }

  /** True for any key, so that nobody walks off in the middle of a sentence. */
  key(code: string) {
    if (!this.open) return false;
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (digit && Number(digit[1]) <= this.options.length) {
      this.at = Number(digit[1]) - 1;
      this.confirm();
    } else if (code === 'ArrowUp' || code === 'KeyW') this.step(-1);
    else if (code === 'ArrowDown' || code === 'KeyS') this.step(1);
    else if (code === 'KeyE' || code === 'Enter' || code === 'Space') this.confirm();
    else if (code === 'KeyX') this.on.leave();
    else if (code === 'Escape') return false;
    return true;
  }

  step(by: number) {
    const n = this.options.length;
    if (!n) return;
    for (let k = 1; k <= n; k++) {
      const i = (this.at + by * k + n * k) % n;
      if (!this.options[i].bar) return this.move(i);
    }
  }

  confirm() {
    // Whoever is still pressing the button from before hasn't read this yet.
    if (performance.now() - this.since < 260) return;
    if (!this.options.length) this.on.next();
    else if (!this.options[this.at]?.bar) this.on.pick(this.at);
  }

  private move(i: number) {
    if (i === this.at || this.options[i]?.bar) return;
    this.at = i;
    this.on.moved();
    this.mark();
  }

  private mark() {
    const all = [...$('talk-choices').children];
    all.forEach((li, i) => li.classList.toggle('on', i === this.at));
    all[this.at]?.scrollIntoView({ block: 'nearest' });
    $('talk-line').textContent = this.options[this.at]?.about ?? this.line;
  }
}
