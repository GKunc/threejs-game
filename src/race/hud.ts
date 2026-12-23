import { ENTRANTS, LAPS, type Race } from './race';
import { TRACK } from './track';

export const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;

const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;

export function clock(seconds: number) {
  // Work in whole hundredths, so 59.999 doesn't come out as 0:60.00.
  const h = Math.round(seconds * 100);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(h / 6000)}:${pad(Math.floor(h / 100) % 60)}.${pad(h % 100)}`;
}

/** Everything drawn over the race. */
export class Hud {
  private readonly dots: SVGCircleElement[];
  private readonly shown = new Map<Element, string>();
  private callUntil = 0;

  constructor() {
    const map = $<SVGSVGElement>('map');
    const xs = TRACK.map((s) => s.x);
    const zs = TRACK.map((s) => s.z);
    const [left, top] = [Math.min(...xs) - 20, Math.min(...zs) - 20];
    map.setAttribute('viewBox', `${left} ${top} ${Math.max(...xs) + 20 - left} ${Math.max(...zs) + 20 - top}`);
    const outline = `M${TRACK.filter((_, i) => i % 3 === 0).map((s) => `${s.x.toFixed(1)} ${s.z.toFixed(1)}`).join('L')}Z`;
    const start = TRACK[0];
    map.innerHTML = `<path class="edge" d="${outline}"/><path class="road" d="${outline}"/>`
      + `<path class="edge" style="stroke-width:10" d="M${start.x} ${start.z - 24}v48"/>`
      + ENTRANTS.map((e, i) => `<circle r="${i ? 15 : 22}" fill="${hex(e.color)}"/>`).join('');
    this.dots = [...map.querySelectorAll('circle')];
    // Yours goes on top.
    map.append(this.dots[0]);
  }

  private set(id: string, text: string) {
    const el = $(id);
    if (this.shown.get(el) === text) return;
    this.shown.set(el, text);
    el.textContent = text;
  }

  update(race: Race, best: number | null) {
    const me = race.player;
    this.set('place', ordinal(race.order.indexOf(me) + 1));
    this.set('lap', `Lap ${Math.min(me.laps.length + 1, LAPS)} of ${LAPS}`);
    this.set('time', clock(me.finish ? me.laps[LAPS - 1] : Math.max(0, race.time - me.lapStart)));
    this.set('best', best ? clock(best) : 'None yet');
    this.set('speed', String(Math.round(Math.hypot(me.vx, me.vz) * 3.6)));
    this.set('gear', String(me.gear + 1));
    $('gear').classList.toggle('high', me.revs > 0.9);
    $('nitro').style.setProperty('--full', me.nitro.toFixed(3));
    $('nitro').classList.toggle('filling', me.drift > 0.5 && !me.boosting);
    $('nitro').classList.toggle('on', me.boosting);
    race.cars.forEach((c, i) => {
      this.dots[i].setAttribute('cx', c.x.toFixed(1));
      this.dots[i].setAttribute('cy', c.z.toFixed(1));
    });
    if (this.callUntil && performance.now() > this.callUntil) this.call('');
  }

  /** Big words in the middle of the screen. */
  call(text: string, seconds = 0, big = false) {
    this.set('call', text);
    $('call').classList.toggle('big', big);
    this.callUntil = seconds ? performance.now() + seconds * 1000 : 0;
  }

  results(race: Race) {
    const place = race.order.indexOf(race.player) + 1;
    $('panel-title').textContent = place === 1 ? 'You won' : `${ordinal(place)} place`;
    $('panel-text').textContent = `Your best lap was ${clock(Math.min(...race.player.laps))}.`;
    const rows = race.order.map((c, i) => {
      const { name, color } = ENTRANTS[c.id];
      return `<tr${c === race.player ? ' class="me"' : ''}><td>${i + 1}</td><td><i style="--c:${hex(color)}"></i>${name}</td><td>${c.finish ? clock(c.finish) : 'Still racing'}</td></tr>`;
    }).join('');
    $('results').querySelector('tbody')!.innerHTML = rows;
  }
}
