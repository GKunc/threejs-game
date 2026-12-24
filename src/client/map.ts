import { CAMPS, GONGS, HOURS, ISLES, type Isle, TEACHERS, BELLS, rim, seeded } from '../solo/isles';
import type { Isles } from '../solo/isles';
import { findings } from '../solo/journey';
import { MOVES, type Move, type Progress, WORTH, hasDone, hasFound, isMove, knowsMove } from '../solo/progress';
import { $ } from './hud';
import { PALETTE, lancet } from './palette';

const known = (p: Progress, i: Isle) => i.id === 'abbey' || hasDone(p, `isle:${i.id}`);

/** An isle cut into panes from a point near its middle, the way a glazier would do it. */
function panes(i: Isle) {
  const rnd = seeded(Math.abs(Math.round(i.seed)) + 21);
  const cx = i.x + (rnd() - 0.5) * i.r * 0.4;
  const cz = i.z + (rnd() - 0.5) * i.r * 0.4;
  const cuts = i.secret ? 4 : i.r > 20 ? 9 : 7;
  const start = rnd() * 6;
  const at = (a: number) => {
    const r = rim(i, a);
    return `${(i.x + Math.cos(a) * r).toFixed(1)},${(i.z + Math.sin(a) * r).toFixed(1)}`;
  };
  return Array.from({ length: cuts }, (_, n) => {
    const steps = Math.ceil(48 / cuts);
    const arc = Array.from({ length: steps + 1 }, (_s, k) => at(start + ((n + k / steps) / cuts) * Math.PI * 2)).join(' ');
    return { points: `${cx.toFixed(1)},${cz.toFixed(1)} ${arc}`, light: 0.72 + rnd() * 0.5 };
  });
}
const outline = (i: Isle) => Array.from({ length: 48 }, (_, n) => {
  const a = (n / 48) * Math.PI * 2;
  return `${(i.x + Math.cos(a) * rim(i, a)).toFixed(1)},${(i.z + Math.sin(a) * rim(i, a)).toFixed(1)}`;
}).join(' ');

/** The isles as a window: dark where you haven't been, coloured glass where you have. */
export class MapView {
  private chosen = 'abbey';
  private you = { x: 0, z: 0, yaw: 0, isle: 'abbey' };
  private busy = false;

  constructor(private readonly progress: Progress, private readonly land: () => Isles, private readonly travel: (bell: string) => void) {
    $('map').addEventListener('click', (e) => this.pick(e.target as Element));
    $('map').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      this.pick(e.target as Element);
    });
    $('travel').addEventListener('click', () => this.travel(this.chosen));
  }

  /** `busy` while there's a fight on: nobody walks out of one by looking at a map. */
  show(you: MapView['you'], busy: boolean) {
    this.you = you;
    this.busy = busy;
    this.chosen = you.isle;
    this.render();
  }

  private pick(target: Element) {
    const id = target.closest<SVGGElement>('[data-isle]')?.dataset.isle;
    if (!id) return;
    this.chosen = id;
    this.render();
    $('map').querySelector<SVGGElement>(`[data-isle="${id}"]`)?.focus({ preventScroll: true });
  }

  render() {
    const p = this.progress;
    const land = this.land();
    const drawn = ISLES.filter((i) => !i.secret || known(p, i));
    const isle = (i: Isle) => {
      const seen = known(p, i);
      const name = seen ? i.name : 'Somewhere you have not been';
      return `<g class="isle${seen ? '' : ' dim'}${i.id === this.chosen ? ' chosen' : ''}" data-isle="${i.id}" tabindex="0" role="button" aria-pressed="${i.id === this.chosen}" aria-label="${name}" style="--c:${PALETTE[i.hue].glass}">
        ${seen ? panes(i).map((f) => `<polygon points="${f.points}" style="--l:${f.light.toFixed(2)}"/>`).join('') : ''}
        <polygon class="rim" points="${outline(i)}"/></g>`;
    };
    const spans = land.bridges.filter((b) => !b.gone).map((b) => `<line x1="${b.ax}" y1="${b.az}" x2="${b.bx}" y2="${b.bz}"/>`).join('');
    const steps = land.props.flatMap((o) => (o.kind === 'stone' && !(Math.hypot(o.x - 124, o.z + 98) < 9) ? [`<circle cx="${o.x}" cy="${o.z}" r="${o.r * 0.8}"/>`] : [])).join('');
    const mark = (x: number, z: number, cls: string, body: string) => `<g class="${cls}" transform="translate(${x} ${z})">${body}</g>`;
    const here = (o: { x: number; z: number }) => { const i = land.isleAt(o.x, o.z, 3); return !!i && known(p, i); };
    const marks = [
      ...BELLS.filter(here).map((b) => mark(b.x, b.z, `bell${hasFound(p, `bell:${b.id}`) ? ' lit' : ''}`, '<path d="M-4 3.4Q-2.6 1 -2.4 -1.4A2.4 2.6 0 0 1 2.4 -1.4Q2.6 1 4 3.4ZM-1.2 4.3h2.4"/>')),
      ...GONGS.filter(here).map((g) => mark(g.x, g.z, `gong${hasDone(p, g.id) ? ' lit' : ''}`, '<circle r="3.6"/><circle r="1.2"/>')),
      ...CAMPS.filter((c) => here(c) && !hasDone(p, `camp:${c.id}`)).map((c) => mark(c.x, c.z, 'camp', '<path d="M-3.6 3L-1.6 -4L-0.4 3ZM0.2 3L2 -2.4L3.8 3Z"/>')),
      ...HOURS.filter((h) => { const i = ISLES.find((o) => o.id === h.isle)!; return known(p, i) && !hasDone(p, `hour:${h.id}`); }).map((h) => mark(h.x, h.z, 'hour', '<path d="M-3 4V-0.6Q-3 -3.6 0 -5.4Q3 -3.6 3 -0.6V4Z"/><circle r="1.5" cy="-0.6"/>')),
      // Their lights can be seen from anywhere, so they're on the map from the start.
      ...TEACHERS.filter((t) => isMove(t.id) && !knowsMove(p, t.id as Move)).map((t) => mark(t.x, t.z, 'light', `<circle r="7" style="fill:${PALETTE[t.color].glass}"/><path d="${lancet(-2.6, -5.5, 5.2, 11)}" style="fill:${PALETTE[t.color].glass}"/>`)),
    ].join('');
    const names = drawn.filter((i) => known(p, i)).map((i) => {
      const words = i.name.split(' ');
      const lines = i.secret || words.length < 3 ? [i.name] : [words.slice(0, 2).join(' '), words[2]];
      // The perch has the Windmoor's name just below it.
      const y = i.id === 'perch' ? i.z - i.r - 4 : i.z + i.r * (i.secret ? 1 : 1.04) + 9;
      return lines.map((t, n) => `<text x="${i.x}" y="${y + n * 11}">${t}</text>`).join('');
    }).join('');
    const { x, z, yaw } = this.you;
    // Just large enough for what's drawn, with room for the names.
    const [x0, z0] = [Math.min(...drawn.map((i) => i.x - i.r)) - 12, Math.min(...drawn.map((i) => i.z - i.r)) - 8];
    const [x1, z1] = [Math.max(...drawn.map((i) => i.x + i.r)) + 12, Math.max(...drawn.map((i) => i.z + i.r)) + 20];
    $('map').setAttribute('viewBox', `${x0} ${z0} ${x1 - x0} ${z1 - z0}`);
    $('map').innerHTML = `<g class="spans">${spans}${steps}</g>${drawn.map(isle).join('')}<g class="marks">${marks}</g><g class="names">${names}</g>
      <g class="you" transform="translate(${x} ${z}) rotate(${(-yaw * 180) / Math.PI})"><path d="M0 -8L5.6 6L0 2.8L-5.6 6Z"/></g>`;
    this.describe();
  }

  /** What's known about the chosen isle. */
  private describe() {
    const p = this.progress;
    const f = findings(p, this.chosen);
    const seen = known(p, f.isle);
    const light = f.teacher && isMove(f.teacher.id) && !knowsMove(p, f.teacher.id);
    $('isle-name').textContent = seen ? f.isle.name : 'Somewhere you have not been';
    $('isle-about').textContent = seen ? f.isle.about : light ? 'There is a tall light over it. Somebody is there.' : 'Nobody at the abbey remembers how to get there.';
    const facts: string[] = [];
    if (seen) {
      if (f.teacher && isMove(f.teacher.id)) facts.push(light ? `${f.teacher.name} can teach you` : `${f.teacher.name} taught you to ${MOVES[f.teacher.id].name.toLowerCase()}`);
      if (f.hasGlass) facts.push(f.glass ? 'You found the glass' : 'There is glass to find');
      if (f.camp) facts.push(hasDone(p, `camp:${f.camp.id}`) ? 'You beat the hollow' : 'The hollow gather here');
      if (f.hour) facts.push(hasDone(p, `hour:${f.hour.id}`) ? `${f.hour.name} told you a story` : 'An old machine lives here');
      for (const t of f.trials) facts.push(hasDone(p, t.id) ? `${t.title}: ${p.best[t.id]} of ${WORTH.get(t.id)} XP` : `A trial: ${t.title}`);
    }
    $('isle-facts').replaceChildren(...facts.map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));
    const rung = !!f.bell && hasFound(p, `bell:${f.bell.id}`);
    $('travel').hidden = !rung;
    $<HTMLButtonElement>('travel').disabled = this.busy;
    $('travel').textContent = this.busy ? 'Not during a fight' : 'Travel to the bell';
    $('isle-bell').textContent = seen && f.bell && !rung ? 'Strike its bell and you can travel back here.' : '';
  }
}
