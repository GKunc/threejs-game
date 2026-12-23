import { Special } from '../shared/player';
import { LESSONS_ID, LESSONS_XP } from '../solo/lessons';
import {
  BLADE, LEVELS, type Pane, type Progress, WHIRL_FROM, canLight, hasDone, levelOf, parse, pointsOf, specialsOf, xpOf,
} from '../solo/progress';
import { BLADE_TRIALS, STYLE_XP } from '../solo/trials';
import { $ } from './hud';
import { isTouch } from './input';
import { lancet } from './palette';
import { store } from './store';

/** Everything on the Path that earns experience, in order, and the most it can earn. */
const STAGES = [
  { id: LESSONS_ID, title: 'Lessons', about: 'Six short exercises with Sister Wren. They earn your first point.', most: LESSONS_XP },
  ...BLADE_TRIALS.map((t) => ({ id: t.id, title: t.title, about: t.about, most: t.xp + STYLE_XP })),
];
const MOST = new Map(STAGES.map((s) => [s.id, s.most]));

export const loadProgress = () => parse(store.get('path'), MOST);
export const saveProgress = (p: Progress) => store.set('path', JSON.stringify(p));

/** Trials open one after another. The lessons never hold anybody up. */
export function isOpen(p: Progress, id: string) {
  const i = BLADE_TRIALS.findIndex((t) => t.id === id);
  return i < 1 || hasDone(p, BLADE_TRIALS[i - 1].id);
}
/** What to do next: the first open thing not yet done. */
export const nextStage = (p: Progress) => STAGES.find((s) => !hasDone(p, s.id) && isOpen(p, s.id));

/** Said the same way wherever the level comes up. */
export function levelText(p: Progress) {
  const level = levelOf(p);
  const next = LEVELS[level - 1];
  return next ? `Level ${level}, ${next - xpOf(p)} XP from the next` : `Level ${level}, the highest there is`;
}
export const pointsText = (n: number) => (n === 1 ? 'You have a point to spend.' : `You have ${n} points to spend.`);

/** Where each pane sits in the window, cut into facets, with its glass and the spots for its name. */
const GLASS: Record<string, { color: string; facets: string[]; words: Array<[x: number, y: number, text: string]>; edge: string }> = {
  reach: { color: '#e2354f', facets: ['10,462 92,439 66,550 10,550', '92,439 160,420 160,550 66,550'], words: [[79, 508, 'Long Reach']], edge: '10,462 160,420 160,550 10,550' },
  wind: { color: '#f5b32e', facets: ['310,462 228,439 254,550 310,550', '228,439 160,420 160,550 254,550'], words: [[241, 508, 'Second Wind']], edge: '310,462 160,420 160,550 310,550' },
  opening: { color: '#ee7a35', facets: ['10,362 70,342 104,436 10,462', '70,342 160,312 160,420 104,436'], words: [[78, 397, 'Opening']], edge: '10,362 160,312 160,420 10,462' },
  quick: { color: '#e2354f', facets: ['310,362 250,342 216,436 310,462', '250,342 160,312 160,420 216,436'], words: [[242, 397, 'Quick Hands']], edge: '310,362 160,312 160,420 310,462' },
  fourth: { color: '#c4264a', facets: ['10,255 96,219 64,344 10,362', '96,219 160,192 160,312 64,344', '224,219 160,192 160,312 256,344', '310,255 224,219 256,344 310,362'], words: [[76, 292, 'Fourth'], [244, 292, 'Cut']], edge: '10,255 160,192 310,255 310,362 160,312 10,362' },
  flash: { color: '#3f74ff', facets: ['160,192 10,255 10,120', '160,192 10,120 10,0 110,0', '160,192 110,0 210,0', '160,192 210,0 310,0 310,120', '160,192 310,120 310,255'], words: [[94, 184, 'Flash']], edge: '' },
};
const WHIRL: Pane = {
  id: 'whirl', name: 'Whirl', after: 0, special: Special.Whirl,
  text: 'A special ability. Spin on the spot and cut everyone around you, throwing them back.',
};
const ARCH = 'M10 550V270A300 300 0 0 1 160 10A300 300 0 0 1 310 270V550Z';
const TIP_Y = 96;
const HILT_Y = 470;

/** The screen between fights: the trials, and the window that earned points light up pane by pane. */
export class PathScreen {
  private chosen = '';
  private readonly panes = new Map<string, SVGGElement>();

  constructor(private readonly progress: Progress, private readonly on: { start(id: string): void; lit(): void }) {
    $('window').innerHTML = `
      <defs>
        <clipPath id="arch"><path d="${ARCH}"/></clipPath>
        <clipPath id="risen"><rect id="light" x="140" width="40" y="${HILT_Y}" height="0"/></clipPath>
      </defs>
      <g clip-path="url(#arch)">${BLADE.map((p) => `
        <g class="pane" data-id="${p.id}" style="--c:${GLASS[p.id].color}" tabindex="0" role="button">
          ${GLASS[p.id].facets.map((f) => `<polygon points="${f}"/>`).join('')}
        </g>`).join('')}
        <g class="leads">${['10,462 160,420 310,462', '10,362 160,312 310,362', '10,255 160,192 310,255', '160,420 160,550'].map((l) => `<polyline points="${l}"/>`).join('')}</g>
      </g>
      <path class="frame" d="${ARCH}"/>
      <g clip-path="url(#arch)"><path id="mark"/></g>
      <g class="pane ring" data-id="whirl" style="--c:#f3a987" tabindex="0" role="button">
        <path fill-rule="evenodd" d="M160 266a46 46 0 1 0 .1 0ZM160 281a31 31 0 1 1-.1 0Z"/>
      </g>
      <g class="sword">
        <path d="M149 ${HILT_Y}V128L160 ${TIP_Y}L171 128V${HILT_Y}Z"/>
        <path class="risen" clip-path="url(#risen)" d="M149 ${HILT_Y}V128L160 ${TIP_Y}L171 128V${HILT_Y}Z"/>
        <path class="hilt" d="M116 ${HILT_Y}H204V482H168V520H152V482H116Z"/><circle class="hilt" cx="160" cy="529" r="10"/>
      </g>
      <g class="words">${BLADE.flatMap((p) => GLASS[p.id].words.map(([x, y, t]) => `<text x="${x}" y="${y}" data-for="${p.id}">${t}</text>`)).join('')}</g>`;
    for (const g of $('window').querySelectorAll<SVGGElement>('.pane')) {
      const id = g.dataset.id!;
      this.panes.set(id, g);
      g.addEventListener('click', () => this.choose(id));
      g.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        this.choose(id);
      });
    }
    $('pane-light').addEventListener('click', () => this.light());
    $('path-points').addEventListener('click', () => this.scrollToWindow());
    $('take-back').addEventListener('click', () => {
      this.progress.panes.length = 0;
      this.changed();
    });
  }

  /** `toWindow` goes straight to the glass, which on a phone is below the list. */
  show(toWindow = false) {
    this.chosen = (BLADE.find((p) => canLight(this.progress, p)) ?? BLADE.find((p) => !this.progress.panes.includes(p.id)) ?? BLADE[0]).id;
    this.render();
    $('path').scrollTop = 0;
    if (toWindow) requestAnimationFrame(() => this.scrollToWindow());
  }

  private scrollToWindow() {
    $('window').scrollIntoView({ block: innerHeight > 520 ? 'center' : 'nearest' });
  }

  private choose(id: string) {
    this.chosen = id;
    this.render();
  }

  private light() {
    const pane = BLADE.find((p) => p.id === this.chosen);
    if (!pane || !canLight(this.progress, pane)) return;
    this.progress.panes.push(pane.id);
    const g = this.panes.get(pane.id)!;
    g.classList.add('kindling');
    setTimeout(() => g.classList.remove('kindling'), 1200);
    this.on.lit();
    this.changed();
  }

  private changed() {
    saveProgress(this.progress);
    this.render();
  }

  private render() {
    const p = this.progress;
    const points = pointsOf(p);
    const level = levelOf(p);
    $('path-level').textContent = `${levelText(p)}.`;
    $('path-points').textContent = points > 0 ? pointsText(points) : '';
    $('path-points').hidden = points <= 0;
    $('path-saving').hidden = store.lasting;

    const from = LEVELS[level - 2] ?? 0;
    const to = LEVELS[level - 1];
    const risen = (HILT_Y - TIP_Y) * (to ? (xpOf(p) - from) / (to - from) : 1);
    $('light').setAttribute('y', String(HILT_Y - risen));
    $('light').setAttribute('height', String(risen));

    const next = nextStage(p);
    $('trials').replaceChildren(...STAGES.map((s) => {
      const li = document.createElement('li');
      const done = hasDone(p, s.id);
      const open = isOpen(p, s.id);
      li.classList.toggle('done', done);
      li.classList.toggle('shut', !open);
      li.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 26 40" aria-hidden="true"><path d="${lancet(3, 3, 20, 34)}"/></svg>`);
      const words = document.createElement('div');
      const title = document.createElement('h3');
      title.textContent = s.title;
      const about = document.createElement('p');
      about.textContent = s.about;
      words.append(title, about);
      const side = document.createElement('div');
      side.className = 'side';
      if (open) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = done ? 'Again' : 'Begin';
        b.ariaLabel = `${b.textContent}: ${s.title}`;
        b.classList.toggle('primary', s === next);
        b.addEventListener('click', () => this.on.start(s.id));
        side.append(b);
      }
      const note = document.createElement('small');
      note.textContent = done ? `${p.best[s.id]} of ${s.most} XP` : open ? '' : 'Win the one before';
      if (note.textContent) side.append(note);
      li.append(words, side);
      return li;
    }));

    const learned = (id: string) => (id === 'whirl' ? hasDone(p, WHIRL_FROM) : p.panes.includes(id));
    for (const pane of [...BLADE, WHIRL]) {
      const g = this.panes.get(pane.id)!;
      const state = learned(pane.id) ? 'lit' : pane !== WHIRL && canLight(p, pane) ? 'ready' : 'dark';
      for (const s of ['lit', 'ready', 'dark']) g.classList.toggle(s, s === state);
      g.classList.toggle('chosen', pane.id === this.chosen);
      g.setAttribute('aria-pressed', String(pane.id === this.chosen));
      g.setAttribute('aria-label', `${pane.name}, ${state === 'lit' ? 'lit' : 'not lit'}`);
      for (const t of $('window').querySelectorAll(`[data-for="${pane.id}"]`)) t.classList.toggle('lit', state === 'lit');
    }

    const pane = [...BLADE, WHIRL].find((x) => x.id === this.chosen)!;
    const edge = GLASS[pane.id]?.edge;
    // The top pane follows the arch itself; the ring marks itself.
    $('mark').setAttribute('d', edge ? `M${edge}Z` : edge === '' ? 'M10 255L160 192L310 255A300 300 0 0 0 160 10A300 300 0 0 0 10 255Z' : '');
    $('pane-name').textContent = pane.name;
    $('pane-text').textContent = pane.text;
    const ready = pane !== WHIRL && canLight(p, pane);
    $('pane-light').hidden = !ready;
    const missing = pane.after - p.panes.length;
    const slot = pane.special ? specialsOf(p).indexOf(pane.special) : -1;
    $('pane-note').textContent = learned(pane.id)
      ? slot < 0 ? 'This pane is lit.' : isTouch ? 'You know this one. Its button is above Jump.' : `You know this one. Press ${'RC'[slot]} in a fight.`
      : pane === WHIRL ? 'Beat Master Corvin and he will teach it to you.'
      : ready ? '' : missing > 0 ? `Light ${missing === 1 ? 'one more pane' : `${missing} more panes`} first.`
      : 'You need a point. Every level brings one.';
    $('take-back').hidden = p.panes.length === 0;
  }
}
