import { COST, KILL_TARGET, MAX_HP, TICK_RATE } from '../shared/config';
import { Key, type PlayerState } from '../shared/player';
import type { KillKind } from '../shared/world';
import { isTouch } from './input';
import { PALETTE, lancet } from './palette';
import type { Session } from './session';

export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;

const PANES = 10;
const POWERS: Array<[string, string, number, number]> = [
  ['Push', 'Q', COST.push, Key.Push], ['Pull', 'E', COST.pull, Key.Pull],
  ['Throw blade', 'F', COST.throw, Key.Throw], ['Dash', 'Shift', COST.dash, Key.Dash],
];

export class Hud {
  private readonly panes: SVGPathElement[] = [];
  private readonly powers: HTMLElement[] = [];
  private bannerTimer = 0;
  private lastTime = '';

  constructor(private readonly thumbs: Map<number, HTMLElement>) {
    const svg = $<SVGSVGElement>('health');
    for (let i = 0; i < PANES; i++) {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', lancet(3 + i * 32.6, 3, 29, 40));
      p.setAttribute('stroke', '#161a33');
      p.setAttribute('stroke-width', '4');
      p.setAttribute('stroke-linejoin', 'round');
      svg.append(p);
      this.panes.push(p);
    }
    for (const [name, key] of POWERS) {
      const li = document.createElement('li');
      const kbd = document.createElement('kbd');
      kbd.textContent = key;
      li.append(name, kbd);
      $('powers').append(li);
      this.powers.push(li);
    }
    const controls: Array<[string[], string]> = isTouch
      ? [[['Left thumb'], 'Move'], [['Right thumb'], 'Look around'], [['Swing'], 'Hold for a three-hit combo'],
        [['Guard'], 'Block. Raise it just before a hit to parry'], [['Push'], 'Sends hurt opponents flying'], [['Jump'], 'Tap again in the air to leap']]
      : [[['W', 'A', 'S', 'D'], 'Move'], [['Left click'], 'Swing. Hold for a three-hit combo'],
        [['Right click'], 'Guard. Raise it just before a hit to parry'], [['Q'], 'Push: weak on the healthy, sends the hurt flying'],
        [['E'], 'Pull someone towards you'], [['F'], 'Throw your blade; it comes back'], [['Shift'], 'Dash through attacks'],
        [['Space'], 'Jump. Press again in the air to leap'], [['Tab'], 'Standings'], [['Esc'], 'Release the mouse']];
    for (const [keys, what] of controls) {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      for (const k of keys) {
        const kbd = document.createElement('kbd');
        kbd.textContent = k;
        dt.append(kbd);
      }
      dd.textContent = what;
      $('controls').append(dt, dd);
    }
  }

  reset() {
    $('feed').replaceChildren();
    $('banner').classList.remove('on');
  }

  update(s: Session, showDelay: boolean) {
    const seconds = Math.max(0, Math.ceil(s.ticksLeft / TICK_RATE));
    const time = s.phase === 'results' ? '' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (time !== this.lastTime) $('time').textContent = this.lastTime = time;

    const me = s.me;
    if (me) {
      const color = PALETTE[s.roster.get(s.id)?.color ?? 0].glass;
      const per = MAX_HP / PANES;
      this.panes.forEach((p, i) => {
        const fill = Math.max(0, Math.min(1, (me.hp - i * per) / per));
        p.setAttribute('fill', fill > 0 ? color : '#2a2e4d');
        p.setAttribute('fill-opacity', fill > 0 ? String(0.35 + fill * 0.65) : '0.55');
        p.classList.toggle('low', fill > 0 && me.hp <= 30);
      });
      ($('focus').firstElementChild as HTMLElement).style.transform = `scaleX(${me.focus / 100})`;
      $('focus').classList.toggle('short', me.focus < COST.dash);
      POWERS.forEach(([, , cost, key], i) => {
        const spent = me.focus < cost || (key === Key.Throw && !me.blade);
        this.powers[i].classList.toggle('spent', spent);
        this.thumbs.get(key)?.classList.toggle('spent', spent);
      });
    }
    $('ping').textContent = showDelay && s.delay ? `${Math.round(s.delay)} ms delay` : '';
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
