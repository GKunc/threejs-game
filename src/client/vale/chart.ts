import { CHESTS, HEARTHS, PLACES, RIVER, ROADS } from '../../vale/places';
import { LADDER, type Vale, curve } from '../../vale/land';
import { PATCHES } from '../../vale/patches';
import type { Saga } from '../../vale/saga';
import { CHEST_FLAG, KEEPSAKES, type Keepsake } from '../../vale/state';
import { QUESTS, QUEST_IDS } from '../../vale/tale';
import { hasDone } from '../../solo/progress';
import { $ } from '../hud';

type P = [number, number];
/** The mountains fill the corners; the map stops where you can't go. */
const RIM = 452;

/** One patch of the map: everything nearer to its own point than to anybody else's. */
function cut(i: number): P[] {
  const [px, pz] = PATCHES[i];
  let shape: P[] = [];
  // Rounded at the corners, like the valley.
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2;
    const r = RIM / (Math.abs(Math.cos(a)) ** 4 + Math.abs(Math.sin(a)) ** 4) ** 0.25;
    shape.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  for (let j = 0; j < PATCHES.length && shape.length; j++) {
    if (j === i || Math.hypot(PATCHES[j][0] - px, PATCHES[j][1] - pz) > 260) continue;
    const [qx, qz] = PATCHES[j];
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

/** Points across the picture of the ground. */
const FINE = 300;
/** The vale from above, lit from the north-west: grass, wood, wheat, marsh, rock, snow and water. */
function survey(land: Vale) {
  const c = document.createElement('canvas');
  c.width = c.height = FINE;
  const g = c.getContext('2d')!;
  const img = g.createImageData(FINE, FINE);
  const step = (RIM * 2) / FINE;
  const heights = new Float32Array((FINE + 1) ** 2);
  for (let j = 0; j <= FINE; j++) for (let i = 0; i <= FINE; i++) heights[j * (FINE + 1) + i] = land.heightAt(i * step - RIM, j * step - RIM);
  for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) {
    const [x, z] = [(i + 0.5) * step - RIM, (j + 0.5) * step - RIM];
    const y = heights[j * (FINE + 1) + i];
    let ground = [124, 138, 84];
    const over = (rgb: number[], k: number) => { const a = Math.max(0, Math.min(1, k)); ground = ground.map((v, n) => v + (rgb[n] - v) * a); };
    over([62, 88, 60], land.coverAt(x, z, 1) * 0.85);
    over([192, 162, 88], land.coverAt(x, z, 2) * 0.9);
    over([92, 112, 88], land.coverAt(x, z, 3) * 0.6);
    over([126, 118, 112], (y - 24) / 26);
    over([226, 226, 230], (y - 74) / 30);
    const slope = (heights[j * (FINE + 1) + i + 1] - y) * 0.7 + (heights[(j + 1) * (FINE + 1) + i] - y) * 0.7;
    const lit = Math.max(0.55, Math.min(1.35, 1 + slope * 0.16));
    if (y < 0) ground = [70, 104, 128];
    const at = (j * FINE + i) * 4;
    for (let n = 0; n < 3; n++) img.data[at + n] = ground[n] * (y < 0 ? 1 : lit);
    img.data[at + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL('image/jpeg', 0.9);
}

const points = (s: P[]) => s.map(([x, z]) => `${x.toFixed(1)},${z.toFixed(1)}`).join(' ');
const path = (line: readonly (readonly [number, number])[]) => `M${curve(line, 5).map(([x, z]) => `${x.toFixed(1)} ${z.toFixed(1)}`).join('L')}`;
const el = (tag: string, text = '', cls = '') => {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

/** The map of the vale, which clears as you go, and the list of what you've promised people. */
export class Chart {
  private patches?: string[];
  private picture = '';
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
    this.patches ??= PATCHES.map((_, i) => { const shape = cut(i); return shape.length < 3 ? '' : points(shape); });
    this.picture ||= survey(land);
    const seen = save.seen.map((i) => (this.patches![i] ? `<polygon points="${this.patches![i]}"/>` : '')).join('');
    const known = PLACES.filter((p) => hasDone(saga.progress, `vale:${p.id}`));
    const rumours = PLACES.filter((p) => !known.includes(p) && saga.has(`rumour:${p.id}`));
    // Names keep out of each other's way by hand: there are only thirteen.
    const under = new Set(['ladder', 'sedge', 'glassfall', 'wreck', 'mere', 'lambdown', 'hollowoak', 'sallowford']);
    const label = (p: { id: string; x: number; z: number }, text: string, cls = '') => {
      const anchor = p.x > 300 ? 'end' : p.x < -300 ? 'start' : 'middle';
      return `<text class="${cls}" x="${anchor === 'end' ? p.x + 60 : anchor === 'start' ? p.x - 60 : p.x}" y="${p.z + (under.has(p.id) ? 40 : -24)}" text-anchor="${anchor}">${text}</text>`;
    };
    const hearth = (h: (typeof HEARTHS)[number]) => `<g class="hearth${h.id === this.chosen ? ' chosen' : ''}" data-hearth="${h.id}" transform="translate(${h.x} ${h.z})" tabindex="0" role="button" aria-label="${h.name}" aria-pressed="${h.id === this.chosen}">
      <circle r="24" class="reach"/><circle r="14" class="disc"/><path class="flame" d="M0 -10Q7 -1 5.5 5Q4 10 0 10Q-4 10 -5.5 5Q-7 -1 0 -10Z"/></g>`;
    const tracked = saga.tracked;
    const goals = QUEST_IDS.flatMap((q) => {
      const stage = QUESTS[q].stages[save.quests[q]];
      const at = stage && !QUESTS[q].ends.includes(save.quests[q]) ? (typeof stage.at === 'function' ? stage.at(saga) : stage.at) : undefined;
      return at ? [`<g class="goal${tracked?.quest === q ? ' on' : ''}" transform="translate(${at[0]} ${at[1]})"><path d="M0 -20L13 0L0 20L-13 0Z"/></g>`] : [];
    });
    // Somebody has something to ask.
    const asks = saga.offers.map((o) => `<g class="ask" transform="translate(${o.at[0]} ${o.at[1]})"><path d="M0 -17L11 0L0 17L-11 0Z"/></g>`);
    const chests = CHESTS.filter((c) => c.guard && saga.has(`clear:${c.guard}`) && !saga.has(CHEST_FLAG(c.id))).map((c) => `<rect class="chest" x="${c.x - 8}" y="${c.z - 6}" width="16" height="12"/>`);
    const you = saga.spot;
    const turn = (-you.yaw * 180) / Math.PI;
    $('chart').setAttribute('viewBox', `${-RIM - 14} ${-RIM - 14} ${RIM * 2 + 28} ${RIM * 2 + 28}`);
    $('chart').innerHTML = `<defs>
        <filter id="mist" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="13"/></filter>
        <mask id="been"><g fill="#fff" stroke="#fff" stroke-width="14" filter="url(#mist)">${seen}</g></mask>
        <clipPath id="edge"><rect x="${-RIM}" y="${-RIM}" width="${RIM * 2}" height="${RIM * 2}" rx="26"/></clipPath>
      </defs>
      <g clip-path="url(#edge)"><rect class="unknown" x="${-RIM}" y="${-RIM}" width="${RIM * 2}" height="${RIM * 2}"/>
      <g mask="url(#been)"><image href="${this.picture}" x="${-RIM}" y="${-RIM}" width="${RIM * 2}" height="${RIM * 2}"/><path class="river" d="${path(RIVER)}"/>${ROADS.map((r) => `<path class="road" d="${path(r)}"/>`).join('')}</g></g>
      <g class="marks">${save.seen.length ? `<path class="ladder" transform="translate(${LADDER.x} ${LADDER.z})" d="M-7 15V-22M7 15V-22M-7 -13H7M-7 -3H7M-7 7H7"/>` : ''}${chests.join('')}</g>
      ${HEARTHS.filter((h) => save.hearths.includes(h.id)).map(hearth).join('')}
      <g class="goals">${asks.join('')}${goals.join('')}</g>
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
