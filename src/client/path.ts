import { Special } from '../shared/player';
import type { Isles } from '../solo/isles';
import {
  BLADE, LEVELS, type Pane, type Progress, WHIRL_FROM, canLight, glassOf, GLASS, hasDone, levelOf, parse, pointsOf, specialsOf, xpOf,
} from '../solo/progress';
import { $ } from './hud';
import { isTouch } from './input';
import { MapView } from './map';
import { store } from './store';
import type { Saga } from '../vale/saga';
import type { Chart } from './vale/chart';

export const loadProgress = () => parse(store.get('path'));
export const saveProgress = (p: Progress) => store.set('path', JSON.stringify(p));

/** Said the same way wherever the level comes up. */
export function levelText(p: Progress) {
  const level = levelOf(p);
  const next = LEVELS[level - 1];
  return next ? `Level ${level}, ${next - xpOf(p)} XP from the next` : `Level ${level}, the highest there is`;
}
export const pointsText = (n: number) => (n === 1 ? 'You have a point to spend.' : `You have ${n} points to spend.`);

/** Where each pane sits in the window, cut into facets, with its glass and the spots for its name. */
const CUTS: Record<string, { color: string; facets: string[]; words: Array<[x: number, y: number, text: string]>; edge: string }> = {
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

/** The map of the isles, and beside it the window that earned points light up pane by pane. */
export class PathScreen {
  private chosen = '';
  private readonly panes = new Map<string, SVGGElement>();

  private readonly map: MapView;

  constructor(private readonly progress: Progress, land: () => Isles, private readonly on: { travel(bell: string): void; changed(): void; lit(): void }) {
    this.map = new MapView(progress, land, (bell) => on.travel(bell));
    $('window').innerHTML = `
      <defs>
        <clipPath id="arch"><path d="${ARCH}"/></clipPath>
        <clipPath id="risen"><rect id="light" x="140" width="40" y="${HILT_Y}" height="0"/></clipPath>
      </defs>
      <g clip-path="url(#arch)">${BLADE.map((p) => `
        <g class="pane" data-id="${p.id}" style="--c:${CUTS[p.id].color}" tabindex="0" role="button">
          ${CUTS[p.id].facets.map((f) => `<polygon points="${f}"/>`).join('')}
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
      <g class="words">${BLADE.flatMap((p) => CUTS[p.id].words.map(([x, y, t]) => `<text x="${x}" y="${y}" data-for="${p.id}">${t}</text>`)).join('')}</g>`;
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

  show(you: { x: number; z: number; yaw: number; isle: string }, busy: boolean) {
    this.heading('The Isles', 'Back to the isles', false);
    $<HTMLButtonElement>('down').disabled = busy;
    this.map.show(you, busy);
    this.open();
  }
  showVale(saga: Saga, chart: Chart) {
    this.heading('The Undervale', 'Back to the vale', true);
    chart.show(saga);
    this.open();
  }
  private heading(title: string, back: string, vale: boolean) {
    $('path-title').textContent = title;
    $('path-back').textContent = back;
    $('undervale').hidden = !vale;
    $('isle').hidden = vale;
    $('map').toggleAttribute('hidden', vale);
  }
  private open() {
    this.chosen = (BLADE.find((p) => canLight(this.progress, p)) ?? BLADE.find((p) => !this.progress.panes.includes(p.id)) ?? BLADE[0]).id;
    this.render();
    $('path').scrollTop = 0;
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
    this.on.changed();
    this.render();
  }

  private render() {
    const p = this.progress;
    const points = pointsOf(p);
    const level = levelOf(p);
    $('path-level').textContent = `${levelText(p)}. ${glassOf(p)} of ${GLASS.length} pieces of glass.`;
    // In the vale the map takes all the room there is, and the window is further down.
    const below = document.body.dataset.world === 'vale' && innerWidth <= 1700;
    $('path-points').textContent = points > 0 ? pointsText(points) : 'See your skills';
    $('path-points').hidden = points <= 0 && !below;
    $('path-saving').hidden = store.lasting;

    const from = LEVELS[level - 2] ?? 0;
    const to = LEVELS[level - 1];
    const risen = (HILT_Y - TIP_Y) * (to ? (xpOf(p) - from) / (to - from) : 1);
    $('light').setAttribute('y', String(HILT_Y - risen));
    $('light').setAttribute('height', String(risen));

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
    const edge = CUTS[pane.id]?.edge;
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
      : pane === WHIRL ? 'Master Corvin knows this one. Win his trial at the Ember Court.'
      : ready ? '' : missing > 0 ? `Light ${missing === 1 ? 'one more pane' : `${missing} more panes`} first.`
      : 'You need a point. Every level brings one.';
    $('take-back').hidden = p.panes.length === 0;
  }
}
