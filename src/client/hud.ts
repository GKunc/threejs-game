import { COST, KILL_TARGET, TICK_RATE } from '../shared/config';
import { Key, type PlayerState, Special } from '../shared/player';
import type { KillKind } from '../shared/world';
import type { Status } from '../solo/scenario';
import { isTouch } from './input';
import { PALETTE, lancet } from './palette';
import type { Session } from './session';

export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;

const PANES = 10;
const BOSS_PANES = 20;
type Power = [name: string, key: string, cost: number, bit: number];
const POWERS: Power[] = [
  ['Push', 'Q', COST.push, Key.Push], ['Pull', 'E', COST.pull, Key.Pull],
  ['Throw blade', 'F', COST.throw, Key.Throw], ['Dash', 'Shift', COST.dash, Key.Dash],
];

const SPECIALS: Record<number, { name: string; cost: number; does: string }> = {
  [Special.Whirl]: { name: 'Whirl', cost: COST.whirl, does: 'Cut everyone around you' },
  [Special.Flash]: { name: 'Flash', cost: COST.flash, does: 'Dash forward, cutting everyone you pass' },
};
/** What the {words} in a goal stand for. */
const WORDS: Record<string, string[]> = isTouch
  ? { move: ['Left thumb'], look: ['Right thumb'], jump: ['Jump'], attack: ['Swing'], guard: ['Guard'], dash: ['Dash'], push: ['Push'], pull: ['Pull'], throw: ['Throw'] }
  : { move: ['W', 'A', 'S', 'D'], look: ['Mouse'], jump: ['Space'], attack: ['Left click'], guard: ['Right click'], dash: ['Shift'], push: ['Q'], pull: ['E'], throw: ['F'] };

const keycap = (name: string) => {
  const kbd = document.createElement('kbd');
  kbd.textContent = name;
  return kbd;
};

/** A row of little windows: health, or how far along something is. */
function glazing(svg: SVGSVGElement, count: number, step: number, width: number, height: number) {
  return Array.from({ length: count }, (_, i) => {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', lancet(3 + i * step, 3, width, height));
    p.setAttribute('stroke', '#161a33');
    p.setAttribute('stroke-width', '4');
    p.setAttribute('stroke-linejoin', 'round');
    svg.append(p);
    return p;
  });
}
function glaze(panes: SVGPathElement[], share: number, color: string) {
  panes.forEach((p, i) => {
    const fill = Math.max(0, Math.min(1, share * panes.length - i));
    p.setAttribute('fill', fill > 0 ? color : '#2a2e4d');
    p.setAttribute('fill-opacity', fill > 0 ? String(0.35 + fill * 0.65) : '0.55');
  });
}

export class Hud {
  private readonly panes = glazing($<SVGSVGElement>('health'), PANES, 32.6, 29, 40);
  private readonly bossPanes = glazing($<SVGSVGElement>('boss-health'), BOSS_PANES, 25.8, 23, 24);
  private pips: SVGPathElement[] = [];
  private list: Power[] = [];
  private powers: HTMLElement[] = [];
  private lastGoal = '';
  private bannerTimer = 0;
  private lastTime?: string;

  constructor(private readonly thumbs: Map<number, HTMLElement>) {
    this.setSpecials([]);
    const controls: Array<[string[], string]> = isTouch
      ? [[['Left thumb'], 'Move'], [['Right thumb'], 'Look around'], [['Swing'], 'Hold for a three-hit combo'],
        [['Guard'], 'Block. Raise it just before a hit to parry'], [['Push'], 'Sends hurt opponents flying'], [['Jump'], 'Tap again in the air to leap']]
      : [[['W', 'A', 'S', 'D'], 'Move'], [['Left click'], 'Swing. Hold for a three-hit combo'],
        [['Right click'], 'Guard. Raise it just before a hit to parry'], [['Q'], 'Push: weak on the healthy, sends the hurt flying'],
        [['E'], 'Pull someone towards you'], [['F'], 'Throw your blade; it comes back'], [['Shift'], 'Dash through attacks'],
        [['Space'], 'Jump. Press again in the air to leap'], [['Esc'], 'Release the mouse'], [['Tab'], 'Standings']];
    for (const [keys, what] of controls) {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.append(...keys.map(keycap));
      dd.textContent = what;
      $('controls').append(dt, dd);
    }
  }

  /** Lists the special abilities in the two slots, wherever controls are shown. */
  setSpecials(slots: number[]) {
    for (const el of $('controls').querySelectorAll('.special')) el.remove();
    const extra = [Key.SpecialA, Key.SpecialB].flatMap((bit, i): Power[] => {
      const special = SPECIALS[slots[i]];
      const thumb = this.thumbs.get(bit);
      if (thumb) {
        thumb.hidden = !special;
        thumb.textContent = special?.name ?? '';
      }
      if (!special) return [];
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.className = dd.className = 'special';
      dt.append(keycap(isTouch ? special.name : 'RC'[i]));
      dd.textContent = isTouch ? special.does : `${special.name}. ${special.does}`;
      $('controls').append(dt, dd);
      return [[special.name, 'RC'[i], special.cost, bit]];
    });
    this.list = [...extra, ...POWERS];
    this.powers = this.list.map(([name, key]) => {
      const li = document.createElement('li');
      li.append(name, keycap(key));
      return li;
    });
    $('powers').replaceChildren(...this.powers);
  }

  reset() {
    $('feed').replaceChildren();
    $('banner').classList.remove('on');
    this.lastGoal = '';
    $('boss').hidden = $('lesson').hidden = true;
  }

  update(s: Session, showDelay: boolean, solo?: Status) {
    const seconds = Math.max(0, Math.ceil((solo ? solo.left ?? 0 : s.ticksLeft) / TICK_RATE));
    const time = s.phase === 'results' || (solo && solo.left === undefined) ? '' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (time !== this.lastTime) $('time').textContent = this.lastTime = time;

    const me = s.me;
    if (me) {
      const color = PALETTE[s.roster.get(s.id)?.color ?? 0].glass;
      glaze(this.panes, me.hp / me.maxHp, color);
      $('health').classList.toggle('low', me.hp <= 30);
      ($('focus').firstElementChild as HTMLElement).style.transform = `scaleX(${me.focus / 100})`;
      $('focus').classList.toggle('short', me.focus < COST.dash);
      this.list.forEach(([, , cost, key], i) => {
        const spent = me.focus < cost || ((key & (Key.Throw | Key.SpecialA | Key.SpecialB)) !== 0 && !me.blade);
        this.powers[i].classList.toggle('spent', spent);
        this.thumbs.get(key)?.classList.toggle('spent', spent);
      });
    }
    $('ping').textContent = showDelay && s.delay ? `${Math.round(s.delay)} ms delay` : '';
  }

  /** The goal of a single-player fight: a short line for a trial, a full explanation for a lesson. */
  goal(status: Status) {
    const { boss, part, done, total, title, hint } = status;
    $('leader').textContent = part || boss ? '' : `${status.goal}: ${done} of ${total}`;
    $('boss').hidden = !boss;
    if (boss) {
      $('boss-name').textContent = boss.name;
      glaze(this.bossPanes, boss.hp / boss.maxHp, PALETTE[1].glass);
    }
    $('lesson').hidden = !part || !!status.outcome;
    if (!part) return;
    if (this.lastGoal !== status.goal) {
      this.lastGoal = status.goal;
      const small = document.createElement('small');
      small.textContent = `${part[0]} of ${part[1]}`;
      $('lesson-title').replaceChildren(title, small);
      $('lesson-goal').replaceChildren(...status.goal.split(/\{(\w+)\}/).flatMap((piece, i): Array<string | HTMLElement> => (i % 2 ? WORDS[piece].map(keycap) : [piece])));
      $('lesson-count').replaceChildren();
      $('lesson-count').setAttribute('viewBox', `0 0 ${total * 26 + 2} 36`);
      this.pips = glazing($<SVGSVGElement>('lesson-count'), total, 26, 20, 30);
    }
    glaze(this.pips, Math.min(done, total) / total, PALETTE[3].glass);
    if ($('lesson-hint').textContent !== hint) $('lesson-hint').textContent = hint;
  }

  leader(s: Session, players: PlayerState[]) {
    const best = [...players].sort((a, b) => b.kills - a.kills)[0];
    const who = best && best.kills > 0 ? (best.id === s.id ? 'You lead' : `${s.roster.get(best.id)?.name ?? '?'} leads`) : '';
    $('leader').textContent = who ? `${who} with ${best.kills} of ${KILL_TARGET}` : `First to ${KILL_TARGET} wins`;
  }

  kill(s: Session, victim: number, killer: number, how: KillKind) {
    const name = (id: number) => (id === s.id ? 'You' : s.roster.get(id)?.name ?? 'Someone');
    const object = victim === s.id ? 'you' : name(victim);
    const text = killer === 0 ? `${name(victim)} fell off`
      : how === 'fall' ? `${name(killer)} knocked ${object} off`
      : how === 'throw' ? `${name(killer)} hit ${object} with a thrown blade`
      : `${name(killer)} struck down ${object}`;
    const li = document.createElement('li');
    li.textContent = text;
    $('feed').prepend(li);
    while ($('feed').children.length > 5) $('feed').lastElementChild!.remove();
    setTimeout(() => li.classList.add('old'), 4500);
    setTimeout(() => li.remove(), 5200);
    if (victim === s.id) this.banner(killer ? `${name(killer)} got you` : 'You fell', 2300);
    else if (killer === s.id) this.banner(how === 'fall' ? 'Over the edge' : 'Shattered', 1100);
  }

  banner(text: string, ms: number) {
    const b = $('banner');
    b.textContent = text;
    b.classList.add('on');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => b.classList.remove('on'), ms);
  }

  board(s: Session, players: PlayerState[], show: boolean) {
    $('board').hidden = !show;
    if (!show) return;
    const sorted = [...players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const over = s.phase === 'results';
    const first = sorted[0];
    $('board-title').textContent = !over || !first ? 'Standings' : first.id === s.id ? 'You win' : `${s.roster.get(first.id)?.name ?? '?'} wins`;
    $('board-note').textContent = over ? `Next match in ${Math.ceil(s.ticksLeft / TICK_RATE)} seconds` : '';
    $('rows').replaceChildren(...sorted.map((p) => {
      const r = s.roster.get(p.id);
      const tr = document.createElement('tr');
      tr.classList.toggle('me', p.id === s.id);
      const cells = [r?.name ?? '?', String(p.kills), String(p.deaths)].map((text) => {
        const td = document.createElement('td');
        td.textContent = text;
        return td;
      });
      const chip = document.createElement('i');
      chip.style.setProperty('--c', PALETTE[r?.color ?? 0].glass);
      cells[0].prepend(chip);
      tr.append(...cells);
      return tr;
    }));
  }
}
