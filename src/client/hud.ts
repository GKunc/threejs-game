import { COST, KILL_TARGET, MAX_PLAYERS, TICK_RATE } from '../shared/config';
import { Key, type PlayerState, Special, costOf, isAlive } from '../shared/player';
import type { KillKind } from '../shared/world';
import type { Move } from '../solo/progress';
import type { Status } from '../solo/scenario';
import { isTouch } from './input';
import { PALETTE } from './palette';
import { Radar } from './radar';
import type { Session } from './session';

export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;

type Power = [name: string, key: string, cost: keyof typeof COST, bit: number];
const POWERS: Power[] = [
  ['Push', 'Q', 'push', Key.Push], ['Pull', 'E', 'pull', Key.Pull],
  ['Throw', 'F', 'throw', Key.Throw], ['Dash', 'Shift', 'dash', Key.Dash],
];

/** What each of them looks like on a small medal. */
const SIGNS: Record<string, string> = {
  push: 'M4 12h9M9 7l5 5-5 5M17 5v14M20.5 7.5v9',
  pull: 'M20 12h-9M15 7l-5 5 5 5M7 5v14M3.5 7.5v9',
  throw: 'M4 19 17 6M13 5l5 1 1 5M8 20a8 8 0 0 0 12-6',
  dash: 'M4 6l6 6-6 6M10 6l6 6-6 6M16 6l5 6-5 6',
  whirl: 'M12 3a9 9 0 1 1-8.5 6M3 4v5h5M12 9a3 3 0 1 0 3 3',
  flash: 'M13 2 5 13h6l-1 9 9-12h-6z',
  heave: 'M12 20V6M7 11l5-6 5 6M4 21h16',
};
const sign = (d: string) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
};

const BITS = { push: Key.Push, pull: Key.Pull, throw: Key.Throw, dash: Key.Dash };

/** The keys for special abilities, in the order they're learned. */
export const SPECIAL_KEYS = 'RCG';
const SPECIALS: Record<number, { name: string; cost: keyof typeof COST; does: string }> = {
  [Special.Whirl]: { name: 'Whirl', cost: 'whirl', does: 'Cut everyone around you' },
  [Special.Flash]: { name: 'Flash', cost: 'flash', does: 'Dash forward, cutting everyone you pass' },
  [Special.Heave]: { name: 'Heave', cost: 'heave', does: 'Throw everyone around you into the air' },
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
    [['Hart'], 'Call the hart, get on, get off', 'vale'], [['Listen'], 'Hear where the embers have been', 'vale'], [['Drink'], 'Drink a draught', 'vale']]
  : [[['W', 'A', 'S', 'D'], 'Move'], [['Left click'], 'Swing. Hold for a three-hit combo'],
    [['Right click'], 'Guard. Raise it just before a hit to parry'], [['Space'], 'Jump'], [['Space'], 'Again in the air to leap', 'leap'],
    [['Space'], 'Hold while falling to glide', 'glide'], [['Shift'], 'Dash through attacks', 'dash'],
    [['Q'], 'Push: weak on the healthy, sends the hurt flying', 'push'], [['E'], 'Pull someone towards you', 'pull'],
    [['F'], 'Throw your blade; it comes back', 'throw'], [['E'], 'Talk, take, open, sit down', 'vale'], [['X'], 'Call the hart, get on, get off', 'vale'],
    [['V'], 'Hold to hear where the embers have been', 'vale'], [['H'], 'Drink a draught', 'vale'], [['Tab'], 'Map, skills, blades and robes', 'solo'], [['Tab'], 'Standings', 'match'], [['Esc'], 'Release the mouse']];

const put = (id: string, text: string) => { if ($(id).textContent !== text) $(id).textContent = text; };
const keycap = (name: string) => {
  const kbd = document.createElement('kbd');
  kbd.textContent = name;
  return kbd;
};
/** Text with its {words} turned into keys. */
const rich = (text: string) => text.split(/\{(\w+)\}/).flatMap((piece, i): Array<string | HTMLElement> => (i % 2 ? WORDS[piece].map(keycap) : [piece]));

/** How much of something is left. What has just gone stays pale for a moment, so that you can see how much it was. */
class Bar {
  was = 1;
  private readonly now: HTMLElement;
  private readonly gone: HTMLElement;
  constructor(id: string) {
    this.gone = $(id).querySelector('.was')!;
    this.now = $(id).querySelector('.now')!;
  }
  show(share: number) {
    const k = Math.max(0, Math.min(1, share));
    this.was = k > this.was ? k : this.was + (k - this.was) * 0.07;
    this.now.style.transform = `scaleX(${k})`;
    this.gone.style.transform = `scaleX(${this.was})`;
  }
}

export class Hud {
  private readonly health = new Bar('health');
  private readonly bossHealth = new Bar('boss-health');
  private most = 0;
  /** Whose health it is, since when, and how much of it was there a moment ago. */
  private readonly foe = { name: '', since: 0, says: 0 };
  private list: Power[] = [];
  private powers: HTMLElement[] = [];
  private costs: HTMLElement[] = [];
  private lastGoal = '';
  private bannerTimer = 0;
  private waiting: Array<[string, number, string, boolean]> = [];
  private points = -1;
  private lastTime?: string;
  private tint = '';
  private readonly radar = new Radar($('radar').querySelector('canvas')!);
  /** Everybody in the match, along the top, and what it says about them there. */
  private readonly faces = new Map<number, { li: HTMLElement; now: string }>();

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
    const extra = [Key.SpecialA, Key.SpecialB, Key.SpecialC].flatMap((bit, i): Power[] => {
      const special = SPECIALS[slots[i]];
      const thumb = this.thumbs.get(bit);
      if (thumb) {
        thumb.hidden = !special;
        thumb.textContent = special?.name ?? '';
      }
      if (!special) return [];
      line([isTouch ? special.name : SPECIAL_KEYS[i]], isTouch ? special.does : `${special.name}. ${special.does}`);
      return [[special.name, SPECIAL_KEYS[i], special.cost, bit]];
    });
    const powers = POWERS.filter(([, , , bit]) => {
      const move = Object.entries(BITS).find(([, b]) => b === bit)![0];
      const thumb = this.thumbs.get(bit);
      if (thumb) thumb.hidden = !can(move);
      return can(move);
    });
    this.list = [...extra, ...powers];
    this.costs = this.list.map(() => document.createElement('small'));
    this.powers = this.list.map(([name, key, cost], i) => {
      const li = document.createElement('li');
      const said = document.createElement('span');
      const how = document.createElement('div');
      said.textContent = name;
      how.append(keycap(key), this.costs[i]);
      li.append(sign(SIGNS[cost]), said, how);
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
    $('tally').replaceChildren();
    this.faces.clear();
  }

  /** What only a match has: who's in it, where they all are, and your health in numbers. `yaw` is which way you're looking. */
  match(s: Session, players: PlayerState[], yaw: number) {
    const all = [...players].sort((a, b) => a.id - b.id);
    // Half of them go to the left of the clock and half to the right.
    const half = Math.ceil(all.length / 2);
    for (const [id, { li }] of this.faces) if (!all.some((p) => p.id === id)) { li.remove(); this.faces.delete(id); }
    all.forEach((p, i) => {
      let face = this.faces.get(p.id);
      if (!face) {
        const li = document.createElement('li');
        const hood = document.createElement('i');
        const won = document.createElement('b');
        li.style.setProperty('--c', PALETTE[s.roster.get(p.id)?.color ?? 0].tint);
        li.append(hood, won);
        this.faces.set(p.id, face = { li, now: '' });
        $('tally').append(li);
      }
      const out = !isAlive(p);
      const column = String(MAX_PLAYERS / 2 + 1 + i - half + (i < half ? 0 : 1));
      const now = `${column},${p.kills},${out},${p.id === s.id}`;
      if (now === face.now) return;
      face.now = now;
      face.li.style.gridColumn = column;
      face.li.classList.toggle('out', out);
      face.li.classList.toggle('me', p.id === s.id);
      face.li.lastElementChild!.textContent = String(p.kills);
    });
    const me = players.find((p) => p.id === s.id);
    if (!me) return;
    put('hp', String(Math.max(0, Math.ceil(me.hp))));
    put('who', s.roster.get(s.id)?.name ?? '');
    const near = this.radar.draw(me, players.filter((p) => p !== me && isAlive(p)).map((p) => ({ x: p.x, z: p.z, yaw: p.yaw, color: PALETTE[s.roster.get(p.id)?.color ?? 0].tint })), yaw);
    put('nearest', near < Infinity ? `${Math.round(near)} m` : '');
  }

  update(s: Session, showDelay: boolean, solo?: Status) {
    const seconds = Math.max(0, Math.ceil((solo ? solo.left ?? 0 : s.ticksLeft) / TICK_RATE));
    const time = s.phase === 'results' || (solo && solo.left === undefined) ? '' : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (time !== this.lastTime) $('time').textContent = this.lastTime = time;

    const me = s.me;
    if (me) {
      // More health is a longer bar.
      if (me.maxHp !== this.most) $('vitals').style.setProperty('--more', String((this.most = me.maxHp) / 10 - 10));
      this.health.show(me.hp / me.maxHp);
      $('health').classList.toggle('low', me.hp <= 30);
      ($('focus').firstElementChild as HTMLElement).style.transform = `scaleX(${me.focus / 100})`;
      // The same again, as how full the lantern is. It burns in the colour of your blade.
      $('oil').style.transform = `translateY(${(1 - me.focus / 100) * 60}px)`;
      const tint = PALETTE[s.roster.get(s.id)?.color ?? 0].tint;
      if (tint !== this.tint) $('hud').style.setProperty('--mine', this.tint = tint);
      $('focus').classList.toggle('short', me.focus < COST.dash);
      this.list.forEach(([, , cost, key], i) => {
        const price = costOf(me, cost);
        if (this.costs[i].textContent !== String(price)) this.costs[i].textContent = String(price);
        const spent = me.focus < price || ((key & (Key.Throw | Key.SpecialA | Key.SpecialB)) !== 0 && cost !== 'heave' && !me.blade);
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
        Object.assign(foe, { name: boss.name, since: now });
        this.bossHealth.was = 0;
        $('boss-name').textContent = boss.name;
        $('boss').classList.toggle('fire', !!boss.fire);
        $('boss-turns').replaceChildren(...(boss.turns ?? []).map((k) => {
          const mark = document.createElement('b');
          mark.style.left = `${k * 100}%`;
          return mark;
        }));
      }
      // It fills when you meet.
      this.bossHealth.show(Math.min(share, (now - foe.since) / 900));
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
        $('lesson-count').append(...Array.from({ length: total }, () => document.createElement('i')));
      }
    }
    if (total) [...$('lesson-count').children].forEach((pip, i) => pip.classList.toggle('on', i < done));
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
    else if (killer === s.id) this.banner(how === 'fall' ? 'Over the edge' : 'Beaten', 1100);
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
      chip.style.setProperty('--c', PALETTE[r?.color ?? 0].tint);
      cells[0].prepend(chip);
      tr.append(...cells);
      return tr;
    }));
  }
}
