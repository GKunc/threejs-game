import { COST, KILL_TARGET, TICK_RATE } from '../shared/config';
import { Key, type PlayerState, Special } from '../shared/player';
import type { KillKind } from '../shared/world';
import type { Move } from '../solo/progress';
import type { Status } from '../solo/scenario';
import { isTouch } from './input';
import { PALETTE, lancet } from './palette';
import type { Session } from './session';

export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;

/** Health in one pane of the bar. */
const PANE_HP = 10;
const BOSS_PANES = 20;
type Power = [name: string, key: string, cost: number, bit: number];
const POWERS: Power[] = [
  ['Push', 'Q', COST.push, Key.Push], ['Pull', 'E', COST.pull, Key.Pull],
  ['Throw blade', 'F', COST.throw, Key.Throw], ['Dash', 'Shift', COST.dash, Key.Dash],
];

const BITS = { push: Key.Push, pull: Key.Pull, throw: Key.Throw, dash: Key.Dash };

const SPECIALS: Record<number, { name: string; cost: number; does: string }> = {
  [Special.Whirl]: { name: 'Whirl', cost: COST.whirl, does: 'Cut everyone around you' },
  [Special.Flash]: { name: 'Flash', cost: COST.flash, does: 'Dash forward, cutting everyone you pass' },
};
/** How to use each move, once somebody has taught it. */
export const HOW: Record<Move, string> = {
  leap: 'Press {jump} again in mid-air.',
  dash: 'Press {dash}. Blows and veils go straight through you.',
  push: 'Press {push} at loose walls, and at people near an edge.',
  pull: 'Press {pull} at a gold ring to fly to it, or at somebody to bring them here.',
  throw: 'Press {throw}. Your blade hits whatever you aim at and comes back.',
  glide: 'Hold {jump} while you fall. Warm air will lift you.',
};
/** What the {words} in a goal stand for. */
const WORDS: Record<string, string[]> = isTouch
  ? { move: ['Left thumb'], look: ['Right thumb'], jump: ['Jump'], attack: ['Swing'], guard: ['Guard'], dash: ['Dash'], push: ['Push'], pull: ['Pull'], throw: ['Throw'], hart: ['Hart'], listen: ['Listen'], drink: ['Drink'], use: ['The button in the middle'], map: ['Map'] }
  : { move: ['W', 'A', 'S', 'D'], look: ['Mouse'], jump: ['Space'], attack: ['Left click'], guard: ['Right click'], dash: ['Shift'], push: ['Q'], pull: ['E'], throw: ['F'], hart: ['X'], listen: ['V'], drink: ['H'], use: ['E'], map: ['Tab'] };

/** Everything in the list of controls, and the move that has to be learned first. */
const CONTROLS: Array<[keys: string[], what: string, move?: Move | 'match' | 'solo' | 'vale']> = isTouch
  ? [[['Left thumb'], 'Move'], [['Right thumb'], 'Look around'], [['Swing'], 'Hold for a three-hit combo'],
    [['Guard'], 'Block. Raise it just before a hit to parry'], [['Push'], 'Sends hurt opponents flying', 'push'], [['Pull'], 'Brings people to you, and you to gold rings', 'pull'],
    [['Dash'], 'Goes through attacks', 'dash'], [['Jump'], 'Tap again in the air to leap', 'leap'], [['Jump'], 'Hold while falling to glide', 'glide'],
    [['Hart'], 'Call the hart, get on, get off', 'vale'], [['Listen'], 'Hear where the glass has been', 'vale'], [['Drink'], 'Drink a draught', 'vale']]
  : [[['W', 'A', 'S', 'D'], 'Move'], [['Left click'], 'Swing. Hold for a three-hit combo'],
    [['Right click'], 'Guard. Raise it just before a hit to parry'], [['Space'], 'Jump'], [['Space'], 'Again in the air to leap', 'leap'],
    [['Space'], 'Hold while falling to glide', 'glide'], [['Shift'], 'Dash through attacks', 'dash'],
    [['Q'], 'Push: weak on the healthy, sends the hurt flying', 'push'], [['E'], 'Pull someone towards you', 'pull'],
    [['F'], 'Throw your blade; it comes back', 'throw'], [['E'], 'Talk, take, open, sit down', 'vale'], [['X'], 'Call the hart, get on, get off', 'vale'],
    [['V'], 'Hold to hear where the glass has been', 'vale'], [['H'], 'Drink a draught', 'vale'], [['Tab'], 'Map and skills', 'solo'], [['Tab'], 'Standings', 'match'], [['Esc'], 'Release the mouse']];

const keycap = (name: string) => {
  const kbd = document.createElement('kbd');
  kbd.textContent = name;
  return kbd;
};
/** Text with its {words} turned into keys. */
const rich = (text: string) => text.split(/\{(\w+)\}/).flatMap((piece, i): Array<string | HTMLElement> => (i % 2 ? WORDS[piece].map(keycap) : [piece]));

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
function glaze(panes: SVGPathElement[], share: number, color: string, was = 0) {
  panes.forEach((p, i) => {
    const fill = Math.max(0, Math.min(1, share * panes.length - i));
    const going = Math.max(0, Math.min(1, was * panes.length - i));
    if (going - fill > 0.3) {
      p.setAttribute('fill', '#f5ead4');
      p.setAttribute('fill-opacity', String(0.25 + going * 0.6));
      return;
    }
    p.setAttribute('fill', fill > 0 ? color : '#2a2e4d');
    p.setAttribute('fill-opacity', fill > 0 ? String(0.35 + fill * 0.65) : '0.55');
  });
}

export class Hud {
  private panes: SVGPathElement[] = [];
  private readonly bossPanes = glazing($<SVGSVGElement>('boss-health'), BOSS_PANES, 25.8, 23, 24);
  private pips: SVGPathElement[] = [];
  /** Whose health it is, since when, and how much of it was there a moment ago. */
  private readonly foe = { name: '', since: 0, was: 1, says: 0 };
  private list: Power[] = [];
  private powers: HTMLElement[] = [];
  private lastGoal = '';
  private bannerTimer = 0;
  private waiting: Array<[string, number, string, boolean]> = [];
  private points = -1;
  private lastTime?: string;

  constructor(private readonly thumbs: Map<number, HTMLElement>) {
    this.setMoves(undefined, []);
  }

  /** Lists what the player can do, wherever controls are shown. Without `known`, that's everything but specials. */
  setMoves(known: Move[] | undefined, slots: number[], vale = false) {
    const can = (move?: string) => !move || (move === 'match' ? !known : move === 'solo' ? !!known : move === 'vale' ? vale : !known || known.includes(move as Move));
    $('controls').replaceChildren();
    const line = (keys: string[], what: string) => {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.append(...keys.map(keycap));
      dd.textContent = what;
      $('controls').append(dt, dd);
    };
    for (const [keys, what, move] of CONTROLS) if (can(move)) line(keys, what);
    const extra = [Key.SpecialA, Key.SpecialB].flatMap((bit, i): Power[] => {
      const special = SPECIALS[slots[i]];
      const thumb = this.thumbs.get(bit);
      if (thumb) {
        thumb.hidden = !special;
        thumb.textContent = special?.name ?? '';
      }
      if (!special) return [];
      line([isTouch ? special.name : 'RC'[i]], isTouch ? special.does : `${special.name}. ${special.does}`);
      return [[special.name, 'RC'[i], special.cost, bit]];
    });
    const powers = POWERS.filter(([, , , bit]) => {
      const move = Object.entries(BITS).find(([, b]) => b === bit)![0];
      const thumb = this.thumbs.get(bit);
      if (thumb) thumb.hidden = !can(move);
      return can(move);
    });
    this.list = [...extra, ...powers];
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
    clearTimeout(this.bannerTimer);
    this.waiting.length = 0;
    this.lastGoal = '';
    $('boss').hidden = $('lesson').hidden = true;
    $('leader').textContent = $('hint').textContent = '';
  }

  update(s: Session, showDelay: boolean, solo?: Status) {
    const seconds = Math.max(0, Math.ceil((solo ? solo.left ?? 0 : s.ticksLeft) / TICK_RATE));
    const time = s.phase === 'results' || (solo && solo.left === undefined) ? '' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (time !== this.lastTime) $('time').textContent = this.lastTime = time;

    const me = s.me;
    if (me) {
      const count = Math.round(me.maxHp / PANE_HP);
      if (count !== this.panes.length) {
        $('health').replaceChildren();
        $('health').setAttribute('viewBox', `0 0 ${count * 32.6 + 4} 46`);
        $('vitals').style.setProperty('--more', String(count - 10));
        this.panes = glazing($<SVGSVGElement>('health'), count, 32.6, 29, 40);
      }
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

  /** How things stand when you're alone: who's talking, what they ask, and how a fight is going. */
  solo({ panel, line, boss }: Status, points: number) {
    if ($('leader').textContent !== line) $('leader').textContent = line;
    if (this.points !== points) {
      this.points = points;
      const words = points > 0 ? (points === 1 ? 'A point to spend' : `${points} points to spend`) : 'Map';
      $('hint').replaceChildren(words, ...(isTouch ? [] : [keycap('Tab')]));
      $('hint').classList.toggle('rich', points > 0);
      $('map-button').textContent = points > 0 ? `Map (${points})` : 'Map';
    }
    $('boss').hidden = !boss;
    if (boss) {
      const now = performance.now();
      const { foe } = this;
      const share = boss.hp / boss.maxHp;
      if (foe.name !== boss.name) {
        Object.assign(foe, { name: boss.name, since: now, was: 0 });
        $('boss-name').textContent = boss.name;
        const marks = (boss.turns ?? []).map((k) => `<path d="M${3 + k * 515} 27l5 6l-5 6l-5 -6z"/>`).join('');
        $('boss-turns').innerHTML = marks;
      }
      // It lights up pane by pane when you meet, and what you've just broken takes a moment to go dark.
      const shown = Math.min(share, (now - foe.since) / 900);
      foe.was = shown > foe.was ? shown : foe.was + (shown - foe.was) * 0.07;
      glaze(this.bossPanes, shown, PALETTE[boss.hue ?? 1].glass, foe.was);
      $('boss-says').classList.toggle('on', now < foe.says);
    } else this.foe.name = '';
    $('lesson').hidden = !panel;
    if (!panel) return;
    const { title, text, hint, done, total } = panel;
    if (this.lastGoal !== title + text) {
      this.lastGoal = title + text;
      $('lesson-title').textContent = title;
      $('lesson-goal').replaceChildren(...rich(text));
      $('lesson-count').toggleAttribute('hidden', total === 0);
      $('lesson-count').replaceChildren();
      if (total) {
        $('lesson-count').setAttribute('viewBox', `0 0 ${total * 26 + 2} 36`);
        this.pips = glazing($<SVGSVGElement>('lesson-count'), total, 26, 20, 30);
      }
    }
    if (total) glaze(this.pips, Math.min(done, total) / total, PALETTE[3].glass);
    if ($('lesson-hint').textContent !== hint) $('lesson-hint').textContent = hint;
  }

  /** Under the name of whatever you're fighting, for as long as it takes to read. */
  bossSays(text: string) {
    $('boss-says').textContent = text;
    // Where you are matters less now than what is in front of you.
    this.waiting = this.waiting.filter((w) => !w[3]);
    if ($('banner').classList.contains('where')) $('banner').classList.remove('on');
    this.foe.says = performance.now() + 2600 + text.length * 45;
  }

  /** A line in the corner that fades by itself. */
  note(text: string) {
    const li = document.createElement('li');
    li.textContent = text;
    $('feed').prepend(li);
    while ($('feed').children.length > 5) $('feed').lastElementChild!.remove();
    setTimeout(() => li.classList.add('old'), 5200);
    setTimeout(() => li.remove(), 5900);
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
      : victim === s.id ? `${name(killer)} struck you down`
      : `${name(killer)} struck down ${object}`;
    this.note(text);
    if (victim === s.id) this.banner(killer ? `${name(killer)} got you` : 'You fell', 2300);
    else if (killer === s.id) this.banner(how === 'fall' ? 'Over the edge' : 'Shattered', 1100);
  }

  /** A few big words, at once. */
  banner(text: string, ms: number, more = '', where = false) {
    const b = $('banner');
    b.classList.toggle('where', where);
    b.classList.toggle('tip', !text);
    const small = document.createElement('small');
    small.append(...rich(more));
    b.replaceChildren(text, small);
    b.classList.add('on');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => {
      b.classList.remove('on');
      this.bannerTimer = window.setTimeout(() => {
        this.bannerTimer = 0;
        const next = this.waiting.shift();
        if (next) this.banner(...next);
      }, 300);
    }, ms);
  }

  /** The same, but waits its turn: for news that shouldn't be lost behind other news. */
  tell(text: string, more: string, ms = 2400 + more.length * 35, where = false) {
    if (this.bannerTimer) this.waiting.push([text, ms, more, where]);
    else this.banner(text, ms, more, where);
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
