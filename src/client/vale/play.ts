import * as THREE from 'three';
import { Action, BLOWS, type PlayerState, isGalloping, newPlayer } from '../../shared/player';
import { type Progress, buildOf, levelOf } from '../../solo/progress';
import { Vale } from '../../vale/land';
import { Saga, type Shop, type ValeNote } from '../../vale/saga';
import { DRAUGHT_HEAL, GEAR, type Gear, SPRIG_PRICE, type ValeSave, WARES, type Ware, maxDraughts, parseVale } from '../../vale/state';
import { hiltOf, robeOf } from '../../solo/outfit';
import { NOTICES, OLD_NOTICE, QUESTS, STAGES } from '../../vale/tale';
import type { Sound } from '../audio';
import type { Effects } from '../effects';
import { $, type Hud } from '../hud';
import { Fighter, pickLook } from '../fighter';
import { isReady } from '../human';
import { type Controls, isTouch } from '../input';
import type { Stage } from '../stage';
import { once } from '../shelf';
import { store } from '../store';
import { air } from './air';
import { Creature, prepareBeasts } from './creature';
import { Overlay } from './overlay';
import { type Option, Speech } from './speech';
import { ValeView } from './view';

interface Around {
  stage: Stage; effects: Effects; hud: Hud; controls: Controls; sound: Sound; progress: Progress;
  shake(much: number): void;
  openEyes(): void;
  saveProgress(): void;
  /** Takes the ferry up to the isles. */
  ferry(): void;
}
const xpText = (xp: number) => (xp > 0 ? `+${xp} XP` : '');

/** Plays the Undervale: shows what the saga says, and tells it what you do. */
export class ValePlay {
  readonly land = once('land', () => new Vale());
  readonly view: ValeView;
  readonly save: ValeSave;
  saga?: Saga;
  private readonly speech: Speech;
  private readonly overlay = new Overlay(this.land);
  private panel: 'board' | Shop | '' = '';
  private listenTap = false;
  private lastSave = 0;
  private hoof = 0;
  private song = 6;
  private chirp = 3;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  speaking = false;

  constructor(private readonly a: Around) {
    this.save = parseVale(store.get('vale'), STAGES);
    this.view = new ValeView(this.land, a.stage.bake, a.stage.level, a.stage.slowly);
    a.stage.onLevel.push((level) => this.view.quality(level, a.stage.slowly));
    a.stage.scene.add(this.view.root);
    this.view.root.visible = false;
    this.speech = new Speech({
      next: () => this.saga?.next(),
      pick: (i) => this.pick(i),
      leave: () => (this.panel ? this.closePanel() : this.saga?.leave()),
      moved: () => a.sound.tick(),
    });
    $('use').addEventListener('click', () => this.use());
    $('ending-on').addEventListener('click', () => this.closeEnding());
    const tap = (id: string, does: () => void) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); does(); });
    tap('deed-hart', () => this.saga?.whistle());
    tap('deed-drink', () => this.saga?.drink());
    tap('deed-listen', () => { this.listenTap = !this.listenTap; $('deed-listen').classList.toggle('on', this.listenTap); });
    // The animals take a moment to sculpt. Do it bit by bit before anybody meets one.
    const work = () => { if (!prepareBeasts(performance.now() + 7)) setTimeout(work, 24); };
    work();
  }

  start() {
    const { progress } = this.a;
    this.saga = new Saga(this.land, progress, this.save);
    this.dismissMonk();
    this.view.root.visible = true;
    this.a.stage.go('vale', this.view.outdoors);
    this.overlay.show(true);
    this.listenTap = false;
    return { script: this.saga, build: buildOf(progress), land: this.land };
  }

  /** In sight, but not being played: behind the menu. */
  show(on: boolean) {
    this.view.root.visible = on;
    if (on) this.a.stage.go('vale', this.view.outdoors);
    else this.dismissMonk();
  }

  stop() {
    if (!this.saga) return;
    this.keep();
    this.saga = undefined;
    this.panel = '';
    this.speaking = false;
    this.speech.hide();
    this.a.controls.still = false;
    $('ending').hidden = true;
    this.overlay.show(false);
    this.a.sound.setRain(0);
  }

  keep() {
    store.set('vale', JSON.stringify(this.save));
    this.a.saveProgress();
  }

  /** Whether whoever is speaking is in the middle of a sentence. */
  get uttering() { return this.speech.saying; }

  /** True while there's something to read, and the monk shouldn't be running about. */
  get reading() { return this.speech.open || !$('ending').hidden; }

  key(code: string) {
    if (!this.saga) return false;
    if (!$('ending').hidden) {
      if (['KeyE', 'Enter', 'Space'].includes(code)) this.closeEnding();
      return code !== 'Escape';
    }
    if (this.speech.key(code)) return true;
    if (code === 'KeyE' && this.saga.prompt) this.use();
    else if (code === 'KeyX') this.saga.whistle();
    else if (code === 'KeyH') this.saga.drink();
    else return code === 'KeyV';
    return true;
  }
  click() {
    if (!this.reading) return false;
    // A tap anywhere moves things on, but an answer has to be meant.
    if (this.speech.open) { if (!isTouch || !this.speech.asking) this.speech.confirm(); }
    else this.closeEnding();
    return true;
  }
  wheel(down: boolean) { if (this.speech.open) this.speech.step(down ? 1 : -1); }

  private use() {
    const act = this.saga?.prompt?.act;
    if (act && !this.reading) { this.a.sound.tick(); act(); }
  }

  // ---------- Behind the menu

  private monk?: Fighter;
  private readonly spot = { x: 24, z: 122 };
  /** The hart and whoever is about to ride it, looking down at Sallowford as the lamps come on. */
  pose(who: { name: string; color: number }, camera: THREE.PerspectiveCamera, dt: number, t: number) {
    const { spot, land, view } = this;
    const wide = innerWidth > 760;
    const turn = -0.24 + Math.sin(t * 0.07) * 0.025;
    const [s, c] = [Math.sin(turn), Math.cos(turn)];
    const at = (right: number, ahead: number) => { const [x, z] = [spot.x + c * right - s * ahead, spot.z - s * right - c * ahead]; return { x, y: land.heightAt(x, z), z }; };
    const floor = land.heightAt(spot.x, spot.z);
    camera.position.set(spot.x, floor + 1.75 + Math.sin(t * 0.11) * 0.08, spot.z);
    camera.rotation.set(wide ? 0.13 : 0.02, turn, 0, 'YXZ');
    view.placeHart({ ...at(wide ? 4.3 : 1.1, wide ? 6.2 : 7), yaw: 0.75, speed: 0, state: 'stand' }, undefined, dt, t);
    const look = pickLook(who.name, 1, new Set());
    // Dressed the way they were left.
    const { blade, robe } = this.a.progress.wears;
    const quilt = this.save.gear.robe;
    const m = this.monk;
    if (m && (m.color !== who.color || m.look !== look || m.garb !== robe || m.quilt !== quilt)) this.dismissMonk();
    if (!this.monk && isReady(look)) {
      this.monk = new Fighter('', who.color, 1, true, look, undefined, false, 1, undefined, robe, quilt);
      this.a.stage.scene.add(this.monk.root, this.monk.trail);
    }
    this.monk?.update({ ...newPlayer(1), ...at(wide ? 2.1 : -0.7, wide ? 4.9 : 5.2), yaw: -0.5, grounded: 1, hilt: hiltOf(blade).hilt }, dt, t);
    view.update(t, dt, camera, this.from.copy(at(2, 5) as THREE.Vector3), undefined, this.a.stage.level, 19.1, 1);
  }
  private dismissMonk() {
    this.monk?.dispose();
    this.monk = undefined;
  }

  // ---------- Every frame

  /** Before people are drawn: the hart has to be where its rider is about to sit. */
  before(me: PlayerState | undefined, dt: number, t: number) {
    const { saga, view } = this;
    if (!saga || !me) return;
    view.placeHart(saga.hart, saga.riding ? me : undefined, dt, t);
  }

  frame(me: PlayerState, dt: number, t: number) {
    const { saga, a } = this;
    if (!saga) return;
    for (const n of saga.takeNotes()) this.tell(n);
    if (!this.saga) return;
    if (saga.talk && !this.panel) {
      const { name, line, choices } = saga.talk;
      this.speech.show(name, line, choices);
    } else if (!this.panel) this.speech.hide();
    saga.busy = !!this.panel || !$('ending').hidden;
    a.controls.still = this.reading;
    saga.listening = !this.reading && (a.controls.isDown('KeyV') || this.listenTap);
    this.overlay.update(saga, dt, a.controls.yaw, this.reading, a.stage.camera);
    const hart = saga.has('hart');
    if (isTouch) $('deed-hart').hidden = !hart;
    this.lastSave += dt;
    if (this.lastSave > 12) { this.lastSave = 0; this.keep(); }
    this.listenTo(me, dt, t);
  }

  private beat = { step: 0, wait: 0 };
  /** Keeps time under a fight with one of the great ones. */
  private drums(dt: number) {
    const saga = this.saga!;
    const boss = saga.status.boss;
    if (!boss?.turns || saga.kneeler) return;
    const phase = boss.turns.filter((k) => boss.hp <= boss.maxHp * k).length;
    if ((this.beat.wait -= dt) > 0) return;
    this.beat.wait += 0.27 - phase * 0.025;
    if (this.beat.wait < 0) this.beat.wait = 0.2;
    this.a.sound.drum(this.beat.step++, phase);
  }

  /** What the place sounds like. */
  private listenTo(me: PlayerState, dt: number, t: number) {
    const saga = this.saga!;
    const { sound } = this.a;
    const [rain, night] = [air.wet.value, air.night.value];
    sound.setRain(rain * 0.1);
    const speed = Math.hypot(me.vx, me.vz);
    const riding = saga.riding;
    this.drums(dt);
    sound.setWind(0.022 + rain * 0.02 + (riding ? speed * 0.0026 : 0) + air.listen.value * 0.02, (riding ? speed / 26 : 0) + Math.sin(t * 0.3) * 0.1 - air.listen.value * 0.25);
    if (riding && me.grounded && speed > 1.5) {
      this.hoof += dt * (isGalloping(me) ? 8.4 : 4.6) * Math.min(1, speed / 9);
      if (this.hoof >= 1) {
        this.hoof -= 1;
        const road = this.land.coverAt(me.x, me.z, 0) > 0.4;
        sound.hoof(road ? 0.3 : 0.2, road);
      }
    }
    this.chirp -= dt * (saga.fighting ? 0 : 1);
    if (this.chirp < 0) {
      this.chirp = 1.2 + Math.random() * (night > 0.5 ? 2.4 : 5);
      if (rain < 0.5) (night > 0.5 ? sound.cricket(0.05) : sound.bird(0.05 + this.land.coverAt(me.x, me.z, 1) * 0.05));
    }
    this.song -= dt * (saga.fighting || this.reading ? 0 : 1);
    if (this.song < 0) {
      this.song = 26 + Math.random() * 30;
      sound.strum(0.6, night > 0.5);
    }
  }

  /** Where the camera should be instead of behind you, while somebody is speaking to you. */
  camera(me: PlayerState, speaker: { x: number; y: number; z: number; h: number } | undefined, camera: THREE.PerspectiveCamera, dt: number) {
    if (!this.saga?.talk || !speaker || this.panel) {
      this.speaking = false;
      return false;
    }
    const big = speaker.h > 1.9;
    const yaw = Math.atan2(me.x - speaker.x, me.z - speaker.z);
    const back = big ? 4.2 : 1.62;
    // Over your shoulder, and a little to the side it's clearer on.
    let best = 1;
    for (const s of [1, -1]) {
      const a = yaw + s * 0.42;
      this.from.set(speaker.x + Math.sin(a) * back, speaker.y + speaker.h * 0.94, speaker.z + Math.cos(a) * back);
      if (!this.land.blocked(this.from.x, this.from.y, this.from.z, 0.35)) { best = s; break; }
    }
    const a = yaw + best * 0.42;
    this.from.set(speaker.x + Math.sin(a) * back, speaker.y + speaker.h * 0.94, speaker.z + Math.cos(a) * back);
    this.from.y = Math.max(this.from.y, this.land.heightAt(this.from.x, this.from.z) + 0.5);
    // They sit above the words, not behind them.
    this.to.set(speaker.x, speaker.y + (big ? -0.35 : speaker.h * 0.835), speaker.z);
    if (innerWidth < 760) this.to.y -= 0.12;
    const k = this.speaking ? 1 - Math.exp(-7 * dt) : 1;
    this.speaking = true;
    camera.position.lerp(this.from, k);
    this.aim.lerp(this.to, k);
    camera.lookAt(this.aim);
    return true;
  }

  private ready = 0;
  /** Nobody walks through a village with their blade lit. It comes out when there's a reason. */
  drawn(p: PlayerState, dt: number) {
    if (this.saga?.fighting || p.action !== Action.None || p.guardT > 0) this.ready = 3.5;
    else this.ready -= dt;
    return this.ready > 0;
  }

  // ---------- The board, the shops and the endings

  private openPanel(which: 'board' | Shop) {
    this.panel = which;
    this.fillPanel();
  }
  private closePanel() {
    this.panel = '';
    this.speech.hide();
  }

  /** What each of them has out. Blades and robes go off the table once they're yours. */
  private stock(who: Shop): Good[] {
    const saga = this.saga!;
    const wares = (Object.keys(WARES) as Ware[]).filter((w) => !saga.owns(w));
    if (who === 'maud') return ['draught', 'flask'];
    if (who === 'pedlar') return ['draught', 'sprig', ...wares.filter((w) => w === 'robe:marsh')];
    return ['edge', 'robe', 'tack', ...wares.filter((w) => w === 'blade:reed' || (w === 'blade:bell' && saga.at('toll') === 'done'))];
  }
  private get notices() { return NOTICES.filter((n) => !this.saga!.at(n.quest) && (!n.if || n.if(this.saga!))); }

  private fillPanel() {
    const saga = this.saga!;
    if (this.panel === 'board') {
      const open = this.notices;
      const list: Option[] = [
        ...open.map((n) => ({ text: QUESTS[n.quest].name, detail: `${n.coin} coin`, about: `${n.text} Signed, ${n.by}.` })),
        { text: 'An old notice', about: OLD_NOTICE },
        { text: 'Leave the board' },
      ];
      this.speech.show('Notice board', open.length ? 'Take a notice down and the work is yours.' : 'Nothing new. Everything else on it has been here for years.', list);
      return;
    }
    if (!this.panel) return;
    const { coin } = saga.save;
    const list: Option[] = this.stock(this.panel).map((g) => {
      if (g === 'sprig') return { text: 'A sprig of emberwort', about: `Two make a draught, when you rest by a fire. You carry ${saga.save.herbs}, and you have ${coin} coin.`, detail: `${SPRIG_PRICE} coin`, bar: coin < SPRIG_PRICE ? `${SPRIG_PRICE} coin, more than you have` : undefined };
      if (g in WARES) {
        const [kind, id] = g.split(':');
        const thing = kind === 'blade' ? hiltOf(id) : robeOf(id);
        const cost = WARES[g as Ware];
        return { text: thing.name, about: `${kind === 'blade' ? 'A blade' : 'A robe'}. ${thing.text} You have ${coin} coin.`, detail: `${cost} coin`, bar: coin < cost ? `${cost} coin, more than you have` : undefined };
      }
      if (g === 'draught') {
        const full = saga.save.draughts >= maxDraughts(saga.save);
        return { text: 'A draught', about: `Gives back ${DRAUGHT_HEAL} health. You carry ${saga.save.draughts} of ${maxDraughts(saga.save)}, and you have ${coin} coin.`, detail: `${saga.draughtPrice} coin`, bar: full ? 'You can carry no more' : coin < saga.draughtPrice ? `${saga.draughtPrice} coin, more than you have` : undefined };
      }
      const gear = g as Gear;
      const price = saga.price(gear);
      const have = saga.save.gear[gear];
      const of = GEAR[gear].price.length;
      return {
        text: of > 1 && have ? `${GEAR[gear].name} (you have ${have} of ${of})` : GEAR[gear].name, about: `${GEAR[gear].does} You have ${coin} coin.`,
        detail: `${price} coin`, bar: price === undefined ? 'Nothing better to be had' : coin < price ? `${price} coin, more than you have` : undefined,
      };
    });
    this.speech.show({ edda: 'Edda Voss', maud: 'Maud Thistle', pedlar: 'Tansy Fob' }[this.panel], `You have ${coin} coin.`, [...list, { text: "That's all." }]);
  }

  private pick(i: number) {
    const saga = this.saga!;
    if (!this.panel) return saga.pick(i);
    if (this.panel === 'board') {
      const open = this.notices;
      if (i < open.length) saga.takeNotice(open[i].quest);
      else if (i === open.length) return;
      else return this.closePanel();
      this.a.sound.page();
      return this.fillPanel();
    }
    const goods = this.stock(this.panel);
    if (i >= goods.length) return this.closePanel();
    const g = goods[i];
    if (g === 'draught' ? saga.buyDraught() : g === 'sprig' || g in WARES ? saga.buyWare(g as Ware | 'sprig') : saga.buy(g as Gear)) this.a.sound.coin();
    this.fillPanel();
  }

  private ending(title: string, lines: string[]) {
    $('ending-title').textContent = title;
    $('ending-lines').replaceChildren(...lines.map((text, i) => {
      const p = document.createElement('p');
      p.textContent = text;
      p.style.setProperty('--n', String(i));
      return p;
    }));
    // A breath first: something has just happened.
    setTimeout(() => {
      if (!this.saga) return;
      $('ending').hidden = false;
      this.endingSince = performance.now();
      this.a.sound.discover();
      if (isTouch) return;
      $('ending-on').focus({ preventScroll: true });
    }, 1700);
  }
  private endingSince = 0;
  private closeEnding() {
    if (performance.now() - this.endingSince > 1200) $('ending').hidden = true;
  }

  // ---------- What happened

  private tell(n: ValeNote) {
    const { hud, sound, effects, controls } = this.a;
    const at = 'x' in n ? new THREE.Vector3(n.x, n.y, n.z) : undefined;
    if (n.kind === 'place') {
      hud.tell(n.place.name, n.place.about, undefined, true);
      hud.note(`A new place: ${xpText(n.xp)}`);
      sound.discover();
    } else if (n.kind === 'quest') {
      if (n.news === 'next') hud.note(n.goal);
      else hud.tell(n.name, n.news === 'new' ? n.goal : `Settled. ${xpText(n.xp)}`);
      sound.chime(n.news === 'done' ? 0.9 : 0.5, n.news === 'done');
    } else if (n.kind === 'coin') {
      hud.note(n.n > 0 ? `${n.n} coin` : `You paid ${-n.n} coin`);
      sound.coin();
    } else if (n.kind === 'herb') {
      effects.spark(at!, 0xffa04a, 12, 2.4);
      hud.note('Emberwort');
      sound.pluck();
    } else if (n.kind === 'chest') {
      hud.note([n.coin && `${n.coin} coin`, n.herbs && `${n.herbs} emberwort`].filter(Boolean).join(' and '));
      sound.creak();
      sound.coin();
    } else if (n.kind === 'think') this.overlay.think(n.text);
    else if (n.kind === 'clue') {
      effects.spark(at!, 0xffd9a0, 18, 2.6);
      sound.chime(0.4);
    } else if (n.kind === 'hearth') {
      if (n.first) {
        hud.tell('A fire that knows you', 'You will wake here, and you can come back to it from the map.');
        sound.chime(0.7, true);
      } else hud.note('You will wake here');
    } else if (n.kind === 'whistle') sound.whistle();
    else if (n.kind === 'mounted') {
      sound.hoof(0.4, true);
      if (n.on) controls.yaw = this.saga!.hart.yaw;
    } else if (n.kind === 'drink') {
      sound.drink();
      hud.note(`A draught. ${this.save.draughts} left`);
    } else if (n.kind === 'brewed') hud.note(n.n === 1 ? 'You brewed a draught' : `You brewed ${n.n} draughts`);
    else if (n.kind === 'bought') hud.note(GEAR[n.gear].name);
    else if (n.kind === 'roused') {
      if (n.beast) sound.growl(0.9, 1);
      else sound.toll(0.35);
    } else if (n.kind === 'cleared') {
      hud.tell('Quiet again', xpText(n.xp));
      sound.chime(0.8, true);
    } else if (n.kind === 'level') {
      hud.tell(`Level ${levelOf(this.a.progress)}`, n.points > 0 ? (isTouch ? 'You have a point to spend. Tap Map.' : 'You have a point to spend. Press Tab.') : '');
    } else if (n.kind === 'woke') {
      controls.yaw = n.yaw;
      controls.pitch = -0.12;
      this.a.openEyes();
    } else if (n.kind === 'gate') sound.creak();
    else if (n.kind === 'lamps') {
      sound.toll(0.9);
      hud.tell('The lamps go out', 'All of them, all at once.');
    } else if (n.kind === 'ember') {
      effects.burst({ x: at!.x, y: at!.y - 0.9, z: at!.z }, 0);
      effects.spark(at!, 0x9db8ff, 40, 6);
      sound.chime(0.9, true);
    } else if (n.kind === 'boss') {
      hud.bossSays(n.title);
      this.beat = { step: 0, wait: 0.9 };
      if (n.who === 'heron') sound.croak(1);
      else if (n.who === 'saint') sound.waking(1);
      else if (n.who === 'averil' || n.who === 'echo') sound.stone(1, 4);
      else if (n.who === 'captain') sound.gong(0.7);
      else if (n.who === 'pike') sound.chime(0.5);
      else sound.growl(1, 0.4);
      if (n.who === 'boar' || n.who === 'lantern') this.a.shake(0.35);
    } else if (n.kind === 'phase') {
      hud.bossSays(n.says);
      const hue = this.saga!.status.boss?.hue ?? 1;
      const big = n.who === 'saint' ? 2.3 : n.who === 'averil' ? 1 : 1.5;
      effects.burst(at!, hue, 110, big);
      effects.push(at!.x, at!.y, at!.z, controls.yaw + Math.PI);
      sound.burst(0.9);
      sound.gong(0.8);
      if (n.who === 'heron') sound.croak(0.9);
      this.a.shake(0.45);
    } else if (n.kind === 'beaten') {
      hud.tell(n.name, `Beaten. ${xpText(n.xp)}`);
      sound.chime(0.9, true);
    } else if (n.kind === 'keepsake') {
      hud.tell(n.name, n.does);
      sound.chime(0.6);
    } else if (n.kind === 'crash') {
      effects.spark(at!.setY(at!.y + 0.9), 0xffe2b0, 60, 8);
      effects.burst({ x: at!.x, y: at!.y - 0.9, z: at!.z }, 3, 40);
      sound.crumble(1);
      sound.gong(0.5);
      this.a.shake(0.6);
    } else if (n.kind === 'sing') sound.stone(0.6, n.note);
    else if (n.kind === 'burst') {
      const near = Math.min(1, 7 / (at!.distanceTo(this.a.stage.camera.position) + 1));
      if (n.how === 'song') sound.song(near);
      else {
        effects.burst({ x: n.x, y: n.y - 0.2, z: n.z }, n.hue, n.how === 'coal' ? 30 : 20, 1.3);
        effects.whirl({ x: n.x, y: n.y - 0.85, z: n.z }, n.hue);
        if (n.how === 'coal') sound.burst(near * 0.8);
        else { sound.crumble(near); this.a.shake(0.45 * near); }
      }
    } else if (n.kind === 'ending') this.ending(n.title, n.lines);
    else if (n.kind === 'shop') this.openPanel(n.who);
    else if (n.kind === 'board') this.openPanel('board');
    else if (n.kind === 'ferry') this.a.ferry();
    else if (n.kind === 'did') {
      hud.tell(n.text, xpText(n.xp));
      sound.chime(0.7, true);
    } else if (n.kind === 'fed') {
      effects.spark(at!, 0xff8a34, 46, 5);
      sound.crumble(0.4);
    } else if (n.kind === 'letter') {
      hud.note(`A letter for ${n.name}`);
      sound.page();
    } else if (n.kind === 'lit') {
      effects.spark(at!, 0xffc46a, 40, 4);
      sound.chime(0.8, true);
      hud.note(n.left ? `Lit. ${n.left} to go` : 'All five are lit');
    } else if (n.kind === 'owned') {
      hud.tell(n.name, `${n.text} ${isTouch ? 'Tap Map' : 'Press Tab'} to try it on.`);
      sound.chime(0.8, true);
    } else if (n.kind === 'refused') hud.note(n.text);
    else if (n.kind === 'tip') hud.tell('', n.text);
  }

  /** The noises a creature makes, and what its blows do to the ground. */
  beastSounds(p: PlayerState, was: { action: number; struck: boolean } | undefined, body: Creature, volume: number) {
    const blow = BLOWS[p.action];
    const struck = !!blow && p.actionT >= blow.windup;
    const { kind } = body;
    if (blow && p.action !== was?.action) {
      if (kind === 'heron') this.a.sound.croak(volume * (blow.heavy ? 0.9 : 0.35));
      else if (kind === 'saint') this.a.sound.stone(volume, p.action === Action.Call ? 7 : p.action === Action.Quake ? 0 : 3);
      else this.a.sound.growl(volume * (blow.heavy ? 1 : 0.6), p.maxHp > 150 ? 0.55 : 1.2);
    }
    if (blow && struck && !was?.struck) {
      if (p.action === Action.Slam || p.action === Action.Quake) {
        this.a.sound.crumble(volume);
        this.a.effects.whirl({ x: p.x, y: p.y - 0.85, z: p.z }, body.color);
        this.a.shake(0.5 * volume);
      } else if (p.action === Action.Gust) {
        this.a.effects.push(p.x, p.y + 0.4, p.z, p.yaw);
        this.a.sound.push(volume);
      } else if (p.action !== Action.Call) this.a.sound.swing(volume, true);
    }
    return struck;
  }
}
type Good = Gear | Ware | 'draught' | 'sprig';
export const RIDE_ZOOM = { back: 7.4, up: 1.05 };
