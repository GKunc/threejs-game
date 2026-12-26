import * as THREE from 'three';
import type { Vale } from '../../vale/land';
import type { Saga } from '../../vale/saga';
import { maxDraughts } from '../../vale/state';
import { $ } from '../hud';
import { isTouch } from '../input';
import { Plan } from './plan';

/** The part of the screen that belongs to the vale: the plan of the country, quest, marker, purse, prompt, and thoughts. */
export class Overlay {
  private readonly plan = new Plan($('radar').querySelector('canvas')!);
  private thinking = 0;
  private readonly thoughts: string[] = [];
  private last = '';
  private readonly at = new THREE.Vector3();

  constructor(private readonly land: Vale) {}

  show(on: boolean) {
    for (const id of ['radar', 'quest', 'purse', 'coin', 'use', 'think']) $(id).hidden = !on;
    $('marker').hidden = true;
    if (on) $('nearest').textContent = '';
    else {
      this.thoughts.length = 0;
      this.thinking = 0;
      $('think').classList.remove('on');
    }
    this.last = '';
  }

  think(text: string) { this.thoughts.push(text); }

  update(saga: Saga, dt: number, yaw: number, quiet: boolean, camera: THREE.PerspectiveCamera) {
    const p = saga.spot;
    const tracked = saga.tracked;
    const far = tracked?.at ? Math.hypot(tracked.at[0] - p.x, tracked.at[1] - p.z) : undefined;
    const paces = far === undefined || far < 12 ? '' : `${Math.round(far / 5) * 5} paces`;
    const { coin, draughts, herbs } = saga.save;
    const most = maxDraughts(saga.save);
    const prompt = quiet ? '' : saga.prompt?.text ?? '';
    const now = JSON.stringify([tracked?.name, tracked?.goal, tracked?.more, paces, coin, draughts, herbs, most, prompt, quiet, saga.has('hart')]);
    if (now !== this.last) {
      this.last = now;
      $('quest').hidden = !tracked || quiet;
      if (tracked) {
        $('quest-name').textContent = tracked.name;
        $('quest-goal').textContent = tracked.goal;
        $('quest-more').textContent = [paces, tracked.more].filter(Boolean).join('. ');
      }
      const count = (id: string, text: string) => { $(id).querySelector('b')!.textContent = text; };
      count('coin', String(coin));
      count('sprigs', String(herbs));
      count('draughts', `${draughts}/${most}`);
      $('draughts').classList.toggle('none', draughts === 0);
      $('sprigs').classList.toggle('none', herbs === 0);
      $('use').hidden = !prompt;
      $('use-text').textContent = prompt;
    }
    this.plan.draw(this.land, saga, yaw);
    this.point(quiet ? undefined : tracked?.at, far ?? 0, paces, camera);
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

  /** A gold stone over the place you're looking for. If it's out of sight, it waits at the side that's quicker to turn to. */
  private point(goal: readonly [number, number] | undefined, far: number, paces: string, camera: THREE.PerspectiveCamera) {
    const m = $('marker');
    // Close by you can see for yourself what's meant.
    m.hidden = !goal || far < 7;
    if (!goal || m.hidden) return;
    camera.updateMatrixWorld();
    const { at } = this;
    at.set(goal[0], Math.max(0, this.land.heightAt(goal[0], goal[1])) + 2.9, goal[1]).applyMatrix4(camera.matrixWorldInverse);
    const behind = at.z > -0.1;
    const side = Math.sign(at.x) || 1;
    if (!behind) at.applyMatrix4(camera.projectionMatrix);
    const edge = Math.min(64, innerWidth * 0.09);
    const x = behind ? (side > 0 ? innerWidth : 0) : (at.x * 0.5 + 0.5) * innerWidth;
    const off = x < edge ? 'left' : x > innerWidth - edge ? 'right' : '';
    // Not under the plan and what's written there.
    const top = Math.max(innerHeight * 0.17, x > innerWidth - 330 ? Math.min(330, innerHeight * 0.55) : 0);
    const y = off ? Math.max(innerHeight * 0.52, off === 'right' && !isTouch ? 362 : 0) : Math.max(top, Math.min(innerHeight * 0.66, (0.5 - at.y * 0.5) * innerHeight));
    m.style.transform = `translate(${Math.max(edge, Math.min(innerWidth - edge, x)).toFixed(1)}px, ${y.toFixed(1)}px)`;
    m.classList.toggle('left', off === 'left');
    m.classList.toggle('right', off === 'right');
    if (m.lastElementChild!.textContent !== paces) m.lastElementChild!.textContent = paces;
  }
}
