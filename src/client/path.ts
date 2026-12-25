import { Special } from '../shared/player';
import type { Isles } from '../solo/isles';
import { HILTS, ROBES } from '../solo/outfit';
import {
  ALL_SKILLS, EMBERS, LEVELS, MOVES, type Progress, SCHOOLS, type Skill, WHIRL_FROM,
  canLearn, embersOf, hasDone, knownWith, knowsMove, levelOf, owns, parse, pointsOf, specialsOf, wear, xpOf,
} from '../solo/progress';
import type { Saga } from '../vale/saga';
import { $, SPECIAL_KEYS } from './hud';
import { isTouch } from './input';
import { MapView } from './map';
import { store } from './store';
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
const inRows = (skills: readonly Skill[]) => [...new Set(skills.map((p) => p.after))].sort((a, b) => a - b).map((after) => skills.filter((p) => p.after === after));

const TABS = ['map', 'skills', 'wear'] as const;
type Tab = (typeof TABS)[number];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const e = document.createElement(tag);
  e.textContent = text;
  if (className) e.className = className;
  return e;
}

/** The map, the skills that points buy, and what the monk wears and carries. */
export class PathScreen {
  private tab: Tab = 'map';
  private chosen = '';
  private readonly skills = new Map<string, HTMLButtonElement>();
  private readonly things: Array<{ kind: 'blade' | 'robe'; id: string; from: string; b: HTMLButtonElement; note: HTMLElement }> = [];
  private readonly map: MapView;

  constructor(private readonly progress: Progress, land: () => Isles, private readonly on: { travel(bell: string): void; changed(): void; lit(): void; worn(): void }) {
    this.map = new MapView(progress, land, (bell) => on.travel(bell));
    $('schools').replaceChildren(...SCHOOLS.map((school) => {
      const box = el('section');
      const rows = inRows(school.skills);
      if (school === SCHOOLS[0]) rows.push([WHIRL]);
      box.append(el('h3', school.name), ...rows.map((row) => {
        const div = el('div', '', 'row');
        div.append(...row.map((p) => {
          const b = el('button');
          b.type = 'button';
          b.append(el('b', p.name), el('small'));
          b.addEventListener('click', () => this.choose(p.id));
          this.skills.set(p.id, b);
          return b;
        }));
        return div;
      }));
      return box;
    }));
    const rack = (kind: 'blade' | 'robe', list: readonly { id: string; name: string; text: string; from: string }[]) => list.map((thing) => {
      const b = el('button');
      b.type = 'button';
      const note = el('small');
      b.append(el('b', thing.name), el('span', thing.text), note);
      b.addEventListener('click', () => this.putOn(kind, thing.id));
      this.things.push({ kind, id: thing.id, from: thing.from, b, note });
      return b;
    });
    $('blades').append(...rack('blade', HILTS));
    $('robes').append(...rack('robe', ROBES));

    $('skill-learn').addEventListener('click', () => this.learn());
    $('path-points').addEventListener('click', () => this.turn('skills', true));
    $('take-back').addEventListener('click', () => {
      this.progress.panes.length = 0;
      this.changed();
    });
    for (const tab of TABS) {
      $(`tab-${tab}`).addEventListener('click', () => this.turn(tab));
      $(`tab-${tab}`).addEventListener('keydown', (e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? 2 : 0;
        if (!step) return;
        e.preventDefault();
        this.turn(TABS[(TABS.indexOf(tab) + step) % 3], true);
      });
    }
    // With a mouse, a button shouldn't hold on to the keyboard: Tab is what closes this screen.
    $('path').addEventListener('click', (e) => { if (e.detail > 0) (document.activeElement as HTMLElement | null)?.blur(); });
  }

  /** True while they're looking at themselves. */
  get fitting() { return this.tab === 'wear' && document.body.dataset.screen === 'path'; }

  show(you: { x: number; z: number; yaw: number; isle: string }, busy: boolean) {
    this.place('isles');
    $<HTMLButtonElement>('down').disabled = busy;
    this.map.show(you, busy);
    this.open();
  }
  showVale(saga: Saga, chart: Chart) {
    this.place('vale');
    chart.show(saga);
    this.open();
  }
  private place(where: 'isles' | 'vale') {
    $('path-where').textContent = ` to the ${where}`;
    $('undervale').hidden = where !== 'vale';
    $('the-isles').hidden = where === 'vale';
  }
  private open() {
    this.chosen = (ALL_SKILLS.find((p) => canLearn(this.progress, p)) ?? ALL_SKILLS.find((p) => !this.progress.panes.includes(p.id)) ?? ALL_SKILLS[0]).id;
    this.turn('map');
  }

  private turn(to: Tab, focus = false) {
    this.tab = to;
    $('path').dataset.tab = to;
    for (const tab of TABS) {
      const b = $(`tab-${tab}`);
      b.setAttribute('aria-selected', String(tab === to));
      b.tabIndex = tab === to ? 0 : -1;
      $(`path-${tab}`).hidden = tab !== to;
      if (focus && tab === to) b.focus();
    }
    this.render();
    $('path').scrollTop = 0;
  }

  private choose(id: string) {
    this.chosen = id;
    this.render();
  }

  private learn() {
    const skill = ALL_SKILLS.find((p) => p.id === this.chosen);
    if (!skill || !canLearn(this.progress, skill)) return;
    this.progress.panes.push(skill.id);
    this.on.lit();
    this.changed();
  }
  private putOn(kind: 'blade' | 'robe', id: string) {
    if (this.progress.wears[kind] === id || !wear(this.progress, kind, id)) return;
    this.on.worn();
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
    $('path-points').textContent = pointsText(points);
    $('path-points').hidden = points <= 0 || this.tab === 'skills';
    $('tab-skills').classList.toggle('new', points > 0);
    $('path-saving').hidden = store.lasting;

    const from = LEVELS[level - 2] ?? 0;
    const to = LEVELS[level - 1];
    $('skill-xp').style.transform = `scaleX(${to ? (xpOf(p) - from) / (to - from) : 1})`;
    $('skill-points').textContent = points > 0 ? pointsText(points) : 'No points to spend. Every level brings one.';
    this.renderSkills();

    for (const { kind, id, from: where, b, note } of this.things) {
      const mine = owns(p, kind, id);
      const on = p.wears[kind] === id;
      b.className = on ? 'known' : mine ? 'mine' : 'shut';
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-disabled', String(!mine));
      note.textContent = on ? (kind === 'blade' ? 'In your hand' : 'On your back') : mine ? (kind === 'blade' ? 'Take it up' : 'Put it on') : where;
    }
  }

  private renderSkills() {
    const p = this.progress;
    const learned = (id: string) => (id === 'whirl' ? hasDone(p, WHIRL_FROM) : p.panes.includes(id));
    /** What's in the way, for the button and in full. */
    const wants = (skill: Skill): [string, string] => {
      if (skill === WHIRL) return ['From Master Corvin', 'Master Corvin knows this one. Win his trial at the Ember Court.'];
      if (skill.needs && !knowsMove(p, skill.needs)) return [`Learn ${MOVES[skill.needs].name} first`, `Learn ${MOVES[skill.needs].name} first. Somebody up on the isles teaches it.`];
      const missing = skill.after - knownWith(p, skill);
      if (missing > 0) return [`After ${skill.after} other${skill.after === 1 ? '' : 's'} here`, `Learn ${missing === 1 ? 'one more skill' : `${missing} more skills`} from the same list first.`];
      return ['Needs a point', 'You need a point. Every level brings one.'];
    };
    for (const skill of [...ALL_SKILLS, WHIRL]) {
      const b = this.skills.get(skill.id)!;
      const state = learned(skill.id) ? 'known' : skill !== WHIRL && canLearn(p, skill) ? 'ready' : 'shut';
      b.className = `${state}${skill.id === this.chosen ? ' chosen' : ''}`;
      b.setAttribute('aria-pressed', String(skill.id === this.chosen));
      b.querySelector('small')!.textContent = state === 'known' ? 'Learned' : state === 'ready' ? 'You can learn this' : wants(skill)[0];
    }

    const skill = [...ALL_SKILLS, WHIRL].find((x) => x.id === this.chosen)!;
    $('skill-name').textContent = skill.name;
    $('skill-text').textContent = skill.text;
    const ready = skill !== WHIRL && canLearn(p, skill);
    $('skill-learn').hidden = !ready;
    const slot = skill.special ? specialsOf(p).indexOf(skill.special) : -1;
    $('skill-note').textContent = learned(skill.id)
      ? slot < 0 ? 'You know this one.' : isTouch ? 'You know this one. Its button is above Jump.' : `You know this one. Press ${SPECIAL_KEYS[slot]} in a fight.`
      : ready ? '' : wants(skill)[1];
    $('take-back').hidden = p.panes.length === 0;
  }
}
