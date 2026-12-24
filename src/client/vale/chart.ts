import { CHESTS, HEARTHS, PLACES, RIVER, ROADS } from '../../vale/places';
import { LADDER, type Vale, curve } from '../../vale/land';
import { PANES } from '../../vale/panes';
import type { Saga } from '../../vale/saga';
import { CHEST_FLAG, KEEPSAKES, type Keepsake } from '../../vale/state';
import { QUESTS, QUEST_IDS } from '../../vale/tale';
import { hasDone } from '../../solo/progress';
import { $ } from '../hud';
import { lancet } from '../palette';

type P = [number, number];
/** The mountains fill the corners; the map stops where you can't go. */
const RIM = 452;

/** Each pane: everything nearer to its own point than to anybody else's. */
function cut(i: number): P[] {
  const [px, pz] = PANES[i];
  let shape: P[] = [];
  // Rounded at the corners, like the valley.
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2;
    const r = RIM / (Math.abs(Math.cos(a)) ** 4 + Math.abs(Math.sin(a)) ** 4) ** 0.25;
    shape.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  for (let j = 0; j < PANES.length && shape.length; j++) {
    if (j === i || Math.hypot(PANES[j][0] - px, PANES[j][1] - pz) > 260) continue;
    const [qx, qz] = PANES[j];
    const [nx, nz] = [qx - px, qz - pz];
    const side = (p: P) => (p[0] - (px + qx) / 2) * nx + (p[1] - (pz + qz) / 2) * nz;
    const next: P[] = [];
    shape.forEach((a, k) => {
      const b = shape[(k + 1) % shape.length];
      const [sa, sb] = [side(a), side(b)];
      if (sa <= 0) next.push(a);
      if (sa <= 0 !== sb <= 0) next.push([a[0] + ((b[0] - a[0]) * sa) / (sa - sb), a[1] + ((b[1] - a[1]) * sa) / (sa - sb)]);
    });
    shape = next;
  }
  return shape;
}

/** What colour of glass suits what's there. */
function tint(land: Vale, shape: P[]) {
  let [wood, wheat, wet, high, water, n] = [0, 0, 0, 0, 0, 0];
  const [cx, cz] = [shape.reduce((a, p) => a + p[0], 0) / shape.length, shape.reduce((a, p) => a + p[1], 0) / shape.length];
  for (const [x, z] of shape) for (const t of [0.15, 0.45, 0.75]) {
    const [u, v] = [cx + (x - cx) * t, cz + (z - cz) * t];
    const y = land.heightAt(u, v);
    n++;
    wood += land.coverAt(u, v, 1);
    wheat += land.coverAt(u, v, 2);
    wet += land.coverAt(u, v, 3);
    high += Math.max(0, Math.min(1, (y - 26) / 40));
    if (y < 0) water++;
  }
  const mix: Array<[number, [number, number, number]]> = [
    [0.35, [150, 178, 82]], [(wood / n) * 1.6, [38, 128, 92]], [(wheat / n) * 3, [240, 178, 56]], [(wet / n) * 0.7, [92, 150, 128]], [(high / n) * 2.2, [128, 108, 186]], [(water / n) * 2.6, [58, 112, 220]],
  ];
  const all = mix.reduce((a, [w]) => a + w, 0);
  return [0, 1, 2].map((c) => Math.round(mix.reduce((a, [w, rgb]) => a + w * rgb[c], 0) / all));
}

const points = (s: P[]) => s.map(([x, z]) => `${x.toFixed(1)},${z.toFixed(1)}`).join(' ');
const path = (line: readonly (readonly [number, number])[]) => `M${curve(line, 5).map(([x, z]) => `${x.toFixed(1)} ${z.toFixed(1)}`).join('L')}`;
const el = (tag: string, text = '', cls = '') => {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

/** The map of the vale, a window that fills with glass as you go, and the list of what you've promised people. */
export class Chart {
  private glass?: Array<{ shape: string; color: string }>;
  private chosen = '';
  private saga?: Saga;

  constructor(private readonly land: () => Vale, private readonly travel: (hearth: string) => void) {
    const pick = (e: Event) => {
      const id = (e.target as Element).closest<SVGGElement>('[data-hearth]')?.dataset.hearth;
      if (!id) return;
      this.chosen = id;
      this.render();
      $('chart').querySelector<SVGGElement>(`[data-hearth="${id}"]`)?.focus({ preventScroll: true });
    };
    $('chart').addEventListener('click', pick);
    $('chart').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      pick(e);
    });
    $('chart-go').addEventListener('click', () => { if (this.chosen) this.travel(this.chosen); });
  }

  show(saga: Saga) {
    this.saga = saga;
    this.chosen = saga.save.at;
    this.render();
  }

  private render() {
    const saga = this.saga!;
    const land = this.land();
    const { save } = saga;
    this.glass ??= PANES.map((_, i) => {
      const shape = cut(i);
      if (shape.length < 3) return { shape: '', color: '' };
      const k = 0.82 + ((i * 37) % 11) * 0.034;
      return { shape: points(shape), color: `rgb(${tint(land, shape).map((c) => Math.min(255, Math.round(c * k))).join()})` };
    });
    const lit = new Set(save.seen);
    const panes = this.glass.map((p, i) => (p.shape ? `<polygon points="${p.shape}"${lit.has(i) ? ` style="fill:${p.color}"` : ' class="dark"'}/>` : '')).join('');
    const seen = this.glass.map((p, i) => (p.shape && lit.has(i) ? `<polygon points="${p.shape}"/>` : '')).join('');
    const known = PLACES.filter((p) => hasDone(saga.progress, `vale:${p.id}`));
    const rumours = PLACES.filter((p) => !known.includes(p) && saga.has(`rumour:${p.id}`));
    // Names keep out of each other's way by hand: there are only thirteen.
    const under = new Set(['ladder', 'sedge', 'glassfall', 'wreck', 'mere', 'lambdown', 'hollowoak', 'sallowford']);
    const label = (p: { id: string; x: number; z: number }, text: string, cls = '') => {
      const anchor = p.x > 300 ? 'end' : p.x < -300 ? 'start' : 'middle';
      return `<text class="${cls}" x="${anchor === 'end' ? p.x + 60 : anchor === 'start' ? p.x - 60 : p.x}" y="${p.z + (under.has(p.id) ? 40 : -24)}" text-anchor="${anchor}">${text}</text>`;
    };
    const hearth = (h: (typeof HEARTHS)[number]) => `<g class="hearth${h.id === this.chosen ? ' chosen' : ''}" data-hearth="${h.id}" transform="translate(${h.x} ${h.z})" tabindex="0" role="button" aria-label="${h.name}" aria-pressed="${h.id === this.chosen}">
      <circle r="24" class="reach"/><path d="${lancet(-9, -16, 18, 32)}"/><path class="flame" d="M0 -8Q6 0 4.5 6Q3 11 0 11Q-3 11 -4.5 6Q-6 0 0 -8Z"/></g>`;
    const tracked = saga.tracked;
    const goals = QUEST_IDS.flatMap((q) => {
      const stage = QUESTS[q].stages[save.quests[q]];
      const at = stage && !QUESTS[q].ends.includes(save.quests[q]) ? (typeof stage.at === 'function' ? stage.at(saga) : stage.at) : undefined;
      return at ? [`<g class="goal${tracked?.quest === q ? ' on' : ''}" transform="translate(${at[0]} ${at[1]})"><path d="M0 -20L13 0L0 20L-13 0Z"/></g>`] : [];
    });
    const chests = CHESTS.filter((c) => c.guard && saga.has(`clear:${c.guard}`) && !saga.has(CHEST_FLAG(c.id))).map((c) => `<rect class="chest" x="${c.x - 8}" y="${c.z - 6}" width="16" height="12"/>`);
    const you = saga.spot;
    const turn = (-you.yaw * 180) / Math.PI;
    $('chart').setAttribute('viewBox', `${-RIM - 14} ${-RIM - 14} ${RIM * 2 + 28} ${RIM * 2 + 28}`);
    $('chart').innerHTML = `<defs><clipPath id="been">${seen || '<rect width="0" height="0"/>'}</clipPath></defs>
      <g class="glass">${panes}</g>
      <g clip-path="url(#been)"><path class="river" d="${path(RIVER)}"/>${ROADS.map((r) => `<path class="road" d="${path(r)}"/>`).join('')}</g>
      <g class="marks">${lit.size ? `<path class="ladder" transform="translate(${LADDER.x} ${LADDER.z})" d="M-7 15V-22M7 15V-22M-7 -13H7M-7 -3H7M-7 7H7"/>` : ''}${chests.join('')}</g>
      ${HEARTHS.filter((h) => save.hearths.includes(h.id)).map(hearth).join('')}
      <g class="goals">${goals.join('')}</g>
      <g class="names">${known.map((p) => label(p, p.name)).join('')}${rumours.map((p) => `<circle class="rumour" cx="${p.x}" cy="${p.z}" r="7"/>${label(p, `${p.name}?`, 'rumour')}`).join('')}</g>
      <g class="you" transform="translate(${you.x} ${you.z}) rotate(${turn})"><path d="M0 -24L16 18L0 9L-16 18Z"/></g>`;

    const h = HEARTHS.find((x) => x.id === this.chosen);
    $('chart-hearth').textContent = h ? `The fire at ${h.name.replace(/^The /, 'the ')}` : 'Sit by a fire and you can come back to it from here.';
    $('chart-go').hidden = !h;
    $<HTMLButtonElement>('chart-go').disabled = saga.fighting;
    $('chart-go').textContent = saga.fighting ? 'Not during a fight' : 'Travel there';
    this.journal(saga);
  }

  private journal(saga: Saga) {
    const { quests } = saga.save;
    const open = QUEST_IDS.filter((q) => quests[q] && !QUESTS[q].ends.includes(quests[q]));
    const over = QUEST_IDS.filter((q) => quests[q] && QUESTS[q].ends.includes(quests[q]));
    const entry = (q: (typeof QUEST_IDS)[number], done: boolean) => {
      const { name, stages } = QUESTS[q];
      const li = document.createElement('li');
      const following = saga.tracked?.quest === q;
      const title = el('h4', name);
      li.className = done ? 'over' : following ? 'on' : '';
      if (!done && !following) {
        const b = el('button', 'Follow this') as HTMLButtonElement;
        b.type = 'button';
        b.addEventListener('click', () => { saga.track(q); this.render(); });
        title.append(b);
      }
      li.append(title, ...(done ? [] : [el('p', stages[quests[q]].goal, 'goal')]), el('p', stages[quests[q]].note));
      return li;
    };
    const none = el('li', 'Nobody has asked you for anything yet.');
    const kept = (Object.keys(KEEPSAKES) as Keepsake[]).filter((k) => saga.has(k));
    const carried = el('li', '');
    carried.className = 'kept';
    carried.append(el('h4', 'What you carry'), ...kept.map((k) => { const p = el('p', ''); p.append(el('b', KEEPSAKES[k].name), `. ${KEEPSAKES[k].does}`); return p; }));
    $('journal').replaceChildren(...(open.length + over.length ? [...open.map((q) => entry(q, false)), ...(kept.length ? [carried] : []), ...over.map((q) => entry(q, true))] : [none]));
  }
}
