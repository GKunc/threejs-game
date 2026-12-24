import { Special } from '../shared/player';
import type { Isles } from '../solo/isles';
import {
  BLADE, LEVELS, type Skill, type Progress, WHIRL_FROM, canLearn, embersOf, EMBERS, hasDone, levelOf, parse, pointsOf, specialsOf, xpOf,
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

const WHIRL: Skill = {
  id: 'whirl', name: 'Whirl', after: 0, special: Special.Whirl,
  text: 'A special ability. Spin on the spot and cut everyone around you, throwing them back.',
};
/** The skills in rows, the first to learn at the top. */
const ROWS = [...new Set(BLADE.map((p) => p.after))].sort((a, b) => a - b).map((after) => BLADE.filter((p) => p.after === after));

/** The map, and beside it the skills that points buy. */
export class PathScreen {
  private chosen = '';
  private readonly skills = new Map<string, HTMLButtonElement>();
  private readonly level = document.createElement('i');
  private readonly map: MapView;

  constructor(private readonly progress: Progress, land: () => Isles, private readonly on: { travel(bell: string): void; changed(): void; lit(): void }) {
    this.map = new MapView(progress, land, (bell) => on.travel(bell));
    const title = document.createElement('h3');
    title.textContent = 'Skills';
    const bar = document.createElement('div');
    bar.className = 'bar';
    this.level.className = 'now';
    bar.append(this.level);
    const rows = [...ROWS, [WHIRL]].map((row) => {
      const div = document.createElement('div');
      div.className = 'row';
      div.append(...row.map((p) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.append(Object.assign(document.createElement('b'), { textContent: p.name }), document.createElement('small'));
        b.addEventListener('click', () => {
          this.choose(p.id);
          // On a narrow screen what it does is written under the list.
          $('skill').scrollIntoView({ block: 'nearest' });
        });
        this.skills.set(p.id, b);
        return b;
      }));
      return div;
    });
    $('skills').replaceChildren(title, bar, ...rows);
    $('skill-learn').addEventListener('click', () => this.learn());
    $('path-points').addEventListener('click', () => $('skills').scrollIntoView({ block: innerHeight > 520 ? 'center' : 'nearest' }));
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
    this.chosen = (BLADE.find((p) => canLearn(this.progress, p)) ?? BLADE.find((p) => !this.progress.panes.includes(p.id)) ?? BLADE[0]).id;
    this.render();
    $('path').scrollTop = 0;
  }

  private choose(id: string) {
    this.chosen = id;
    this.render();
  }

  private learn() {
    const skill = BLADE.find((p) => p.id === this.chosen);
    if (!skill || !canLearn(this.progress, skill)) return;
    this.progress.panes.push(skill.id);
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
    $('path-level').textContent = `${levelText(p)}. ${embersOf(p)} of ${EMBERS.length} embers.`;
    // In the vale the map takes all the room there is, and the skills are further down.
    const below = document.body.dataset.world === 'vale' && innerWidth <= 1700;
    $('path-points').textContent = points > 0 ? pointsText(points) : 'See your skills';
    $('path-points').hidden = points <= 0 && !below;
    $('path-saving').hidden = store.lasting;

    const from = LEVELS[level - 2] ?? 0;
    const to = LEVELS[level - 1];
    this.level.style.transform = `scaleX(${to ? (xpOf(p) - from) / (to - from) : 1})`;

    const learned = (id: string) => (id === 'whirl' ? hasDone(p, WHIRL_FROM) : p.panes.includes(id));
    for (const skill of [...BLADE, WHIRL]) {
      const b = this.skills.get(skill.id)!;
      const state = learned(skill.id) ? 'known' : skill !== WHIRL && canLearn(p, skill) ? 'ready' : 'shut';
      b.className = `${state}${skill.id === this.chosen ? ' chosen' : ''}`;
      b.setAttribute('aria-pressed', String(skill.id === this.chosen));
      b.querySelector('small')!.textContent = state === 'known' ? 'Learned' : state === 'ready' ? 'You can learn this' : skill === WHIRL ? 'From Master Corvin' : p.panes.length < skill.after ? `After ${skill.after} other${skill.after === 1 ? '' : 's'}` : 'Needs a point';
    }

    const skill = [...BLADE, WHIRL].find((x) => x.id === this.chosen)!;
    $('skill-name').textContent = skill.name;
    $('skill-text').textContent = skill.text;
    const ready = skill !== WHIRL && canLearn(p, skill);
    $('skill-learn').hidden = !ready;
    const missing = skill.after - p.panes.length;
    const slot = skill.special ? specialsOf(p).indexOf(skill.special) : -1;
    $('skill-note').textContent = learned(skill.id)
      ? slot < 0 ? 'You know this one.' : isTouch ? 'You know this one. Its button is above Jump.' : `You know this one. Press ${'RC'[slot]} in a fight.`
      : skill === WHIRL ? 'Master Corvin knows this one. Win his trial at the Ember Court.'
      : ready ? '' : missing > 0 ? `Learn ${missing === 1 ? 'one more skill' : `${missing} more skills`} first.`
      : 'You need a point. Every level brings one.';
    $('take-back').hidden = p.panes.length === 0;
  }
}
