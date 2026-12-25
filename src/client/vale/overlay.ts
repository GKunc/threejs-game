import { LADDER } from '../../vale/land';
import { HEARTHS } from '../../vale/places';
import type { Saga } from '../../vale/saga';
import { maxDraughts } from '../../vale/state';
import { $ } from '../hud';
import { PALETTE } from '../palette';

const W = 460;
const H = 44;
/** How much of the horizon the compass covers, each way. */
const SPAN = 1.25;
const POINTS: Array<[string, number]> = [['N', 0], ['E', Math.PI / 2], ['S', Math.PI], ['W', -Math.PI / 2]];

/** The part of the screen that belongs to the vale: compass, quest, purse, prompt, and thoughts. */
export class Overlay {
  private readonly g: CanvasRenderingContext2D;
  private thinking = 0;
  private readonly thoughts: string[] = [];
  private last = '';

  constructor() {
    const c = $<HTMLCanvasElement>('compass');
    const k = Math.min(2, devicePixelRatio || 1);
    c.width = W * k;
    c.height = H * k;
    this.g = c.getContext('2d')!;
    this.g.scale(k, k);
  }

  show(on: boolean) {
    for (const id of ['compass', 'quest', 'purse', 'use', 'think']) $(id).hidden = !on;
    if (!on) {
      this.thoughts.length = 0;
      this.thinking = 0;
      $('think').classList.remove('on');
    }
    this.last = '';
  }

  think(text: string) { this.thoughts.push(text); }

  update(saga: Saga, dt: number, yaw: number, quiet: boolean) {
    const p = saga.spot;
    const tracked = saga.tracked;
    const far = tracked?.at ? Math.hypot(tracked.at[0] - p.x, tracked.at[1] - p.z) : undefined;
    const { coin, draughts, herbs } = saga.save;
    const most = maxDraughts(saga.save);
    const prompt = quiet ? '' : saga.prompt?.text ?? '';
    const now = JSON.stringify([tracked?.name, tracked?.goal, tracked?.more, far && Math.round(far / 5), coin, draughts, herbs, most, prompt, quiet, saga.has('hart')]);
    if (now !== this.last) {
      this.last = now;
      $('quest').hidden = !tracked || quiet;
      if (tracked) {
        $('quest-name').textContent = tracked.name;
        $('quest-goal').textContent = tracked.goal;
        const paces = far === undefined || far < 12 ? '' : `${Math.round(far / 5) * 5} paces`;
        $('quest-more').textContent = [paces, tracked.more].filter(Boolean).join('. ');
      }
      $('coin').textContent = `${coin} coin`;
      $('sprigs').textContent = `${herbs} emberwort`;
      $('draughts').textContent = `${draughts} of ${most} draughts`;
      $('draughts').classList.toggle('none', draughts === 0);
      $('use').hidden = !prompt;
      $('use-text').textContent = prompt;
    }
    this.compass(saga, yaw);
    this.thinking -= dt;
    if (this.thinking < 0 && !quiet) {
      const next = this.thoughts.shift();
      $('think').classList.toggle('on', !!next);
      if (next) {
        $('think').textContent = next;
        this.thinking = 2 + next.length * 0.055;
      }
    }
  }

  private compass(saga: Saga, yaw: number) {
    const { g } = this;
    const p = saga.spot;
    g.clearRect(0, 0, W, H);
    const at = (bearing: number) => {
      const off = Math.atan2(Math.sin(bearing + yaw), Math.cos(bearing + yaw));
      return Math.abs(off) < SPAN ? { x: W / 2 + (off / SPAN) * (W / 2 - 14), a: Math.min(1, (SPAN - Math.abs(off)) * 4) } : undefined;
    };
    const to = (x: number, z: number) => at(Math.atan2(x - p.x, -(z - p.z)));
    g.lineJoin = 'round';
    g.textAlign = 'center';
    // Dark behind the line, so that it shows against the sky.
    g.strokeStyle = 'rgba(22,26,51,0.75)';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(8, 27);
    g.lineTo(W - 8, 27);
    g.stroke();
    g.strokeStyle = 'rgba(245,234,212,0.75)';
    g.lineWidth = 1.5;
    g.stroke();
    for (let i = -11; i <= 12; i++) {
      const s = at((i / 12) * Math.PI);
      if (!s || i % 6 === 0) continue;
      g.globalAlpha = s.a * 0.7;
      g.beginPath();
      g.moveTo(s.x, 27);
      g.lineTo(s.x, i % 3 === 0 ? 20 : 23);
      g.stroke();
    }
    g.font = '600 19px Grenze, Georgia, serif';
    for (const [name, bearing] of POINTS) {
      const s = at(bearing);
      if (!s) continue;
      g.globalAlpha = s.a;
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(22,26,51,0.85)';
      g.strokeText(name, s.x, 19);
      g.fillStyle = '#f5ead4';
      g.fillText(name, s.x, 19);
    }
    const mark = (x: number, w: number, h: number, color: string, a: number, rim = '#161a33') => {
      const path = new Path2D(`M${x} ${27 - h / 2}L${x + w / 2} 27L${x} ${27 + h / 2}L${x - w / 2} 27Z`);
      g.globalAlpha = a;
      g.fillStyle = color;
      g.fill(path);
      g.lineWidth = 2.5;
      g.strokeStyle = rim;
      g.stroke(path);
    };
    for (const h of HEARTHS) {
      if (!saga.save.hearths.includes(h.id) || Math.hypot(h.x - p.x, h.z - p.z) > 220) continue;
      const s = to(h.x, h.z);
      if (s) mark(s.x, 10, 13, '#e8833a', s.a * 0.9);
    }
    if (Math.hypot(LADDER.x - p.x, LADDER.z - p.z) < 220) {
      const s = to(LADDER.x, LADDER.z);
      if (s) mark(s.x, 10, 13, PALETTE[0].tint, s.a * 0.9);
    }
    const h = saga.hart;
    if (h.state === 'stand' && Math.hypot(h.x - p.x, h.z - p.z) > 12) {
      const s = to(h.x, h.z);
      if (s) mark(s.x, 10, 13, '#c98f4e', s.a);
    }
    // Hollow: somebody close by has work, but you haven't said yes to it.
    for (const o of saga.offers) {
      if (Math.hypot(o.at[0] - p.x, o.at[1] - p.z) > 90) continue;
      const s = to(o.at[0], o.at[1]);
      if (s) mark(s.x, 13, 18, '#161a33', s.a, '#f5b32e');
    }
    const goal = saga.tracked?.at;
    if (goal) {
      const s = to(goal[0], goal[1]);
      // Behind you it waits at the edge, on the side that's quicker to turn to.
      const off = Math.atan2(Math.sin(Math.atan2(goal[0] - p.x, -(goal[1] - p.z)) + yaw), Math.cos(Math.atan2(goal[0] - p.x, -(goal[1] - p.z)) + yaw));
      mark(s ? s.x : off > 0 ? W - 14 : 14, 17, 25, '#f5b32e', 1);
    }
    g.globalAlpha = 1;
  }
}
