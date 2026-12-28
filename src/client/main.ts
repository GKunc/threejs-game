import * as THREE from 'three';
import './style.css';
import * as C from '../shared/config';
import { Action, type PlayerState, isGliding, strikeOf } from '../shared/player';
import { ROOM_CODE, type RosterEntry, newRoomCode } from '../shared/protocol';
import type { GameEvent } from '../shared/world';
import { ARENA } from '../shared/land';
import { HOURS, Isles } from '../solo/isles';
import { Journey, type Note } from '../solo/journey';
import { EMBERS, MOVES, WHIRL_FROM, buildOf, levelOf, pointsOf, specialsOf } from '../solo/progress';
import { Sound } from './audio';
import { Effects } from './effects';
import { hiltOf } from '../solo/outfit';
import { Fighter, pickLook } from './fighter';
import { makeSword } from './swords';
import { Guides } from './guides';
import { prepareLooks } from './human';
import { $, HOW, Hud } from './hud';
import { Controls, isTouch } from './input';
import { IslesView } from './isles';
import { PALETTE } from './palette';
import { PathScreen, loadProgress, saveProgress } from './path';
import { detail } from './sdf';
import { Session } from './session';
import { Stage, isLevel, rich } from './stage';
import { store } from './store';
import { adorn, lettered } from './ornament';
import { SEA } from './town/build';
import { TownView } from './town/view';
import { LocalRoom, ONLINE, findQuickRoom, joinRoom } from './transport';
import type { BeastKind } from '../vale/beasts';
import { Chart } from './vale/chart';
import { Creature } from './vale/creature';
import { RIDE_ZOOM, ValePlay } from './vale/play';
import { LUSH, VALLEY, ordered } from './workshop';

type Mode = 'menu' | 'vale' | 'solo' | 'practice' | 'online';

// People are built in code. Phones get coarser ones.
detail.coarseness = isTouch ? 1.6 : 1.15;
// Everything that takes a while to make is made on other threads, starting before anything else does.
adorn();
const valley = ordered(VALLEY);
const stage = new Stage($<HTMLCanvasElement>('view'), isTouch);
const effects = new Effects(stage.scene);
const guides = new Guides(stage.scene);
const inTheValley = Promise.all([valley, rich(stage.level) && ordered(LUSH)]);
// Nobody waits for the map, but it had better be there before somebody opens it.
void inTheValley.then(() => ordered(['engraving']));
prepareLooks();
const sound = new Sound();
const controls = new Controls($<HTMLCanvasElement>('view'), $('touch'), $('stick'));
const hud = new Hud(controls.thumbs);

let mode: Mode = 'menu';
let session = new Session();
let local: LocalRoom | undefined;
const fighters = new Map<number, Fighter | Creature>();
const thrown = new Map<number, THREE.Group>();
const seen = new Map<number, { action: number; dash: boolean; airborne: boolean; leaps: number; hoop: boolean }>();
/** What each creature was doing a moment ago. */
const beasts = new Map<number, { action: number; struck: boolean }>();
let shake = 0;
let bladeEnergy = 0;
const lastTip = new THREE.Vector3();

// ---------- Menu ----------

const invited = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
let inviteCode = ONLINE && ROOM_CODE.test(invited) ? invited : '';
const nameBox = $<HTMLInputElement>('name');
nameBox.value = store.get('name') ?? '';
let color = Number(store.get('color') ?? 0) % C.BLADE_COLORS.length || 0;

PALETTE.slice(0, C.BLADE_COLORS.length).forEach((c, i) => {
  const label = document.createElement('label');
  label.style.setProperty('--c', c.tint);
  label.title = c.name;
  const input = document.createElement('input');
  Object.assign(input, { type: 'radio', name: 'color', checked: i === color, ariaLabel: c.name });
  input.addEventListener('change', () => { color = i; store.set('color', String(i)); });
  label.append(input, document.createElement('i'));
  $('colors').append(label);
});

function showInvite() {
  $('start').textContent = inviteCode ? `Join room ${inviteCode}` : 'Go down to the Undervale';
  $('quick').textContent = inviteCode ? 'Play solo instead' : 'Play online';
}
showInvite();
$('quick').hidden = $('friends').hidden = !ONLINE;

const player = () => {
  const name = nameBox.value.trim();
  store.set('name', name);
  return { name, color };
};

// The click, not the form's submit: a sandboxed frame blocks submitting. Enter in the name box clicks this too.
$('start').addEventListener('click', (e) => {
  e.preventDefault();
  if (inviteCode) void playOnline(inviteCode, false);
  else startVale();
});
$('isles').addEventListener('click', () => startSolo());
// Whoever is about to press it would rather not wait.
for (const [button, place] of [['isles', 'isles'], ['practice', 'town'], ['quick', 'town'], ['friends', 'town']]) {
  for (const near of ['pointerenter', 'focus']) $(button).addEventListener(near, () => void ordered([place], true));
}
$('down').addEventListener('click', () => startVale());
$('quick').addEventListener('click', () => {
  if (inviteCode) {
    setInvite('');
    startVale();
  } else {
    void playOnline(undefined, false);
  }
});
$('friends').addEventListener('click', () => void playOnline(newRoomCode(), true));
$('practice').addEventListener('click', () => startPractice());
function startPractice() {
  sound.unlock();
  if (!town) return void soon('Opening the gates of the old town.', townBuilt(), () => { settle(); startPractice(); });
  begin('practice');
  local = new LocalRoom(session, player());
  openEyes();
  controls.capture();
}

function setInvite(code: string) {
  inviteCode = code;
  const url = new URL(location.href);
  if (code) url.searchParams.set('room', code); else url.searchParams.delete('room');
  history.replaceState(null, '', url);
  showInvite();
}

/** Without a code, finds a public room. `host` means the player is opening a room for friends. */
async function playOnline(code: string | undefined, host: boolean) {
  sound.unlock();
  const buttons = document.querySelectorAll<HTMLButtonElement>('#play button');
  buttons.forEach((b) => { b.disabled = true; });
  $('notice').textContent = 'Joining…';
  const next = new Session();
  try {
    const built = townBuilt();
    const room = code ?? await findQuickRoom();
    await built;
    settle();
    await joinRoom(next, room, player(), !code, (why) => {
      if (session === next) toMenu(why);
    });
    begin('online', next);
    setInvite(room);
    openPanel(host
      ? 'Your room is ready. Send the invite link to your friends; bots will keep you company until someone arrives.'
      : `You are in. ${isTouch ? 'Tap' : 'Click'} Fight to take control.`);
  } catch (e) {
    next.close();
    $('notice').textContent = e instanceof Error ? e.message : String(e);
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
}

// ---------- The open world ----------

const progress = loadProgress();
let world: { land: Isles; view: IslesView } | undefined;
let journey: Journey | undefined;
const nobodyRang = new Set<string>();

/** Where everything is up there. The map needs no more than that. */
let skies: Isles | undefined;
const isles = () => (skies ??= new Isles());
/** Builds the isles the first time they're needed. */
function raise() {
  if (!world) {
    const view = new IslesView(isles());
    world = { land: isles(), view };
    view.quality(rich(stage.level));
    stage.onLevel.push((level) => view.quality(rich(level)));
    stage.scene.add(view.root);
  }
  return world;
}
/** Where matches are fought. The rules think it's the abbey floor, and it's the same size and has the same things on it. */
let town: TownView | undefined;
/** Its shapes, and the letters people's names are written in there: nobody waits long for those, or minds if they don't come. */
const townBuilt = () => Promise.all([ordered(['town'], true), lettered]);
/** Builds the old town the first time it's needed. */
function settle() {
  if (town) return;
  const view = town = new TownView(stage.level, stage.slowly);
  view.root.visible = false;
  stage.onLevel.push((level) => view.quality(level, stage.slowly));
  stage.scene.add(view.root);
}
const inTown = () => mode === 'practice' || mode === 'online';
/** The vale is there behind the menu, the isles when you're up on them, and the old town during a match. */
function showPlace() {
  if (world) world.view.root.visible = mode === 'solo';
  if (mode !== 'vale') vale?.show(mode === 'menu');
  if (town) town.root.visible = inTown();
  if (mode === 'solo') stage.go('isles');
  else if (town && inTown()) stage.go('town', town.outdoors);
}

const path = new PathScreen(progress, isles, {
  travel: (bell) => { closeMap(); journey?.travel(bell); },
  changed: () => { journey?.refit(); vale?.saga?.refit(); learnedMoves(); },
  lit: () => { sound.unlock(); sound.chime(0.9, true); },
  worn: () => { sound.unlock(); sound.page(); },
});

// ---------- The land underneath ----------

let vale: ValePlay | undefined;
const chart = new Chart(() => vale!.land, (hearth) => { closeMap(); vale?.saga?.travel(hearth); });

/** On the way somewhere that isn't there yet. Nothing happens to anybody meanwhile. */
let waiting = false;
/** Building a whole country takes a moment. Say so first. */
async function soon(why: string, ready: Promise<unknown>, go: () => void) {
  if (waiting) return;
  waiting = document.body.inert = true;
  $('notice').textContent = why;
  $('eyes').classList.add('shut');
  // Once the page has had time to say it.
  await Promise.all([ready, new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)))]);
  waiting = document.body.inert = false;
  go();
}
function grow() {
  vale ??= new ValePlay({
    stage, effects, hud, controls, sound, progress, openEyes,
    shake: (much) => { shake = Math.max(shake, much); },
    saveProgress: () => saveProgress(progress),
    ferry: () => setTimeout(startSolo),
  });
  return vale;
}
/** Puts the vale behind the menu, if that's where everybody still is by then. */
function backdrop() {
  if (mode !== 'menu' || waiting) return;
  grow();
  showPlace();
  openEyes();
}
function startVale() {
  sound.unlock();
  if (!vale) return void soon('Waking the valley up.', inTheValley, () => { grow(); startVale(); });
  const v = vale;
  begin('vale');
  const game = v.start();
  local = new LocalRoom(session, player(), game);
  effects.land = game.land;
  learnedMoves();
  openEyes();
  controls.capture();
  last = performance.now();
}

controls.onKey = (code) => (mode === 'vale' && vale?.key(code)) || false;
controls.onClick = () => (mode === 'vale' && vale?.click()) || false;
controls.onWheel = (down) => { if (mode === 'vale') vale?.wheel(down); };
addEventListener('pagehide', () => { if (mode === 'vale') vale?.keep(); });

function startSolo() {
  sound.unlock();
  if (!world) return void soon('The ferry is going up. This takes a few seconds the first time.', ordered(['isles', rich(stage.level) ? 'rich trees' : 'trees'], true), () => { raise(); startSolo(); });
  const { land } = world;
  begin('solo');
  journey = new Journey(land, progress);
  local = new LocalRoom(session, player(), { script: journey, build: buildOf(progress), land });
  effects.land = land;
  learnedMoves();
  openEyes();
  controls.capture();
}

let shownMoves = '';
function learnedMoves() {
  const game = vale?.saga ?? journey;
  if (!game) return;
  const slots = specialsOf(progress);
  const now = `${mode},${game.moves},${slots}`;
  if (now === shownMoves) return;
  shownMoves = now;
  hud.setMoves(game.moves, slots, mode === 'vale');
}

/** From dark to light, for waking up somewhere. Not before there's something to see. */
function openEyes() {
  const el = $('eyes');
  el.classList.add('shut');
  void stage.ready.then(() => requestAnimationFrame(() => requestAnimationFrame(() => { if (!waiting) el.classList.remove('shut'); })));
}

function openMap() {
  const saga = vale?.saga;
  if (saga ? vale!.reading : !journey) return false;
  document.body.dataset.screen = 'path';
  $('pause').hidden = true;
  if (saga) path.showVale(saga, chart);
  else if (journey) {
    const { x, z, yaw } = journey.spot;
    path.show({ x, z, yaw, isle: journey.where }, journey.fighting);
  }
  controls.letGo();
  return true;
}
function closeMap() {
  mirror = undefined;
  stage.look();
  document.body.dataset.screen = 'game';
  controls.capture();
}
controls.onMap = openMap;
$('map-button').addEventListener('click', openMap);
$('path-back').addEventListener('click', closeMap);
addEventListener('keydown', (e) => {
  // The press that opened it comes through here too.
  if (document.body.dataset.screen !== 'path' || e.defaultPrevented) return;
  // Tab closes what Tab opened, unless somebody is using it to get about the page.
  const tab = e.code === 'Tab' && (document.activeElement === document.body || !document.activeElement);
  if (e.code !== 'Escape' && e.code !== 'KeyM' && !tab) return;
  e.preventDefault();
  closeMap();
});

const xpText = (xp: number) => (xp > 0 ? `+${xp} XP` : '');
/** What each thing that happens on the isles looks and sounds like. */
function tell(n: Note) {
  const { view } = world!;
  const at = 'x' in n ? new THREE.Vector3(n.x, n.y, n.z) : undefined;
  if (n.kind === 'isle') {
    hud.tell(n.isle.name, n.isle.about);
    hud.note(`${n.isle.secret ? 'A hidden place' : 'A new isle'}: ${xpText(n.xp)}`);
    sound.discover();
  } else if (n.kind === 'ember') {
    effects.burst({ x: at!.x, y: at!.y - 0.9, z: at!.z }, new THREE.Color(0xdfe8ff));
    effects.spark(at!, 0xffe2b0, 40, 6);
    sound.chime(0.9, true);
    hud.tell('An ember of the Beacon', `Your health grows. You have ${n.count} of ${EMBERS.length}.`);
  } else if (n.kind === 'bell') {
    view.ring(n.id);
    sound.bell(1);
    if (n.first) hud.tell('The bell knows you now', 'You will wake up here, and you can travel back from the map.');
    else hud.note('You will wake up here');
  } else if (n.kind === 'move') {
    hud.tell(`You learned to ${MOVES[n.move].name.toLowerCase()}`, HOW[n.move]);
    hud.note(xpText(n.xp));
    sound.chime(0.9, true);
  } else if (n.kind === 'taught') {
    hud.tell('Go wherever you like', 'The bridges lead east, west and south.');
    hud.note(xpText(n.xp));
    sound.chime(0.9, true);
  } else if (n.kind === 'camp') {
    hud.tell('Quiet again', n.xp ? xpText(n.xp) : '');
    sound.chime(0.8, true);
  } else if (n.kind === 'gong') {
    view.strike(n.id);
    sound.gong(1);
    hud.banner(n.title, 1700);
  } else if (n.kind === 'won') {
    sound.bell(0.6);
    sound.chime(0.8, n.gained > 0);
    if (n.id === WHIRL_FROM && n.first) hud.tell('The Whirl is yours', `Master Corvin bows. ${isTouch ? 'Tap its button above Jump' : 'Press R'} to cut everyone around you.`);
    else hud.tell('Trial won', n.first ? '' : n.gained > 0 ? `Better than before by ${n.gained} XP` : `Your best is still ${n.before} XP`);
    for (const t of [...n.tally].reverse()) hud.note(`${t.label}: ${t.xp} XP`);
  } else if (n.kind === 'lost') {
    sound.toll(0.9);
    hud.tell(n.why, n.tip, 3600);
  } else if (n.kind === 'wall') {
    sound.crumble(1);
    shake = Math.max(shake, 0.35);
    for (let i = 0; i < 3; i++) effects.burst({ x: at!.x + (i - 1) * 1.6, y: at!.y, z: at!.z }, new THREE.Color(0xa09080));
  } else if (n.kind === 'chime') {
    view.ring(n.id);
    effects.spark(at!, 0xffd9a0, 26, 5);
    sound.chime(0.8);
    if (n.left > 0) hud.note(n.left === 1 ? 'One more chime to ring' : `${n.left} more chimes to ring`);
  } else if (n.kind === 'bridge') {
    sound.chime(1, true);
    hud.tell('A bridge of light', 'It leads north, to the Ember Court.');
  } else if (n.kind === 'voice') {
    const i = HOURS.findIndex((h) => h.id === n.id);
    view.speak(n.id);
    sound.voice(HOURS[i].lines[n.turn].split(' ').length, 260 + i * 38);
  } else if (n.kind === 'hour') {
    sound.chime(0.7, true);
    hud.note(`${n.name} told you a story: ${xpText(n.xp)}`);
    if (n.left === 0) hud.tell('All eight Hours have spoken', 'The Beacon was how the ship could see. Whoever lights it again decides where she goes.', 4200);
    else hud.note(n.left === 1 ? 'One more of the Hours to find' : `${n.left} more of the Hours to find`);
  } else if (n.kind === 'praise') sound.chime(0.7, n.last);
  else if (n.kind === 'fling') {
    const me = session.me;
    if (me) effects.pull(chest(me), at!);
    sound.whirl(0.5);
  } else if (n.kind === 'roused') {
    sound.toll(0.35);
  } else if (n.kind === 'woke') {
    controls.yaw = n.yaw;
    controls.pitch = -0.12;
    openEyes();
  } else if (n.kind === 'level') {
    hud.tell(`Level ${levelOf(progress)}`, n.points > 0 ? (isTouch ? 'You have a point to spend. Tap Map.' : 'You have a point to spend. Press Tab.') : '');
  }
}

function soloFrame(j: Journey) {
  const notes = j.takeNotes();
  notes.forEach(tell);
  if (notes.length) saveProgress(progress);
  learnedMoves();
  hud.solo(j.status, pointsOf(progress));
}

// ---------- Switching between menu and match ----------

function begin(next: Mode, s = new Session()) {
  session.close();
  session = s;
  local = undefined;
  journey = undefined;
  shownMoves = '';
  effects.land = ARENA;
  vale?.stop();
  beasts.clear();
  mode = next;
  $('radar').hidden = !inTown();
  showPlace();
  for (const f of fighters.values()) f.dispose();
  for (const b of thrown.values()) b.removeFromParent();
  fighters.clear();
  thrown.clear();
  seen.clear();
  hud.reset();
  hud.setMoves(undefined, []);
  session.onEvents = onEvents;
  session.onRoster = () => {
    for (const [id, f] of fighters) {
      const r = session.roster.get(id);
      // Somebody who has changed their clothes is drawn afresh.
      if (r && (!(f instanceof Fighter) || (f.garb === garbOf(r) && f.quilt === (r.quilt ?? 0)))) continue;
      f.dispose();
      fighters.delete(id);
      seen.delete(id);
    }
  };
  facing = false;
  $('notice').textContent = '';
  $('pause').hidden = true;
  $('board').hidden = true;
  document.body.dataset.screen = next === 'menu' ? 'menu' : 'game';
  document.body.dataset.world = next === 'vale' ? 'vale' : inTown() ? 'town' : '';
  $('hud').classList.toggle('solo', next === 'solo' || next === 'vale');
  // A match doesn't wait for the valley.
  if (inTown() && (stage.waiting || $('eyes').classList.contains('shut'))) openEyes();
}

function toMenu(why = '') {
  controls.letGo();
  begin('menu');
  if (!vale) void inTheValley.then(backdrop);
  setInvite(why ? inviteCode : '');
  $('notice').textContent = why;
}

const alone = () => mode === 'solo' || mode === 'vale';
function openPanel(text: string) {
  $('pause-title').textContent = mode === 'online' ? `Room ${session.roomCode}` : alone() ? 'A moment of quiet' : 'Practice';
  $('pause-text').textContent = text;
  $('invite').hidden = mode !== 'online';
  $('resume').textContent = alone() ? 'Carry on' : 'Fight';
  $('leave').textContent = alone() ? 'Leave for the menu' : 'Leave match';
  $('pause').hidden = false;
}

controls.onCapture = (captured) => {
  if (mode === 'menu' || document.body.dataset.screen === 'path') return;
  if (captured) $('pause').hidden = true;
  else if ($('pause').hidden) openPanel(mode === 'online' ? 'The match carries on while you are here.' : alone() ? 'Everything you have found is kept.' : `Take your time. ${isTouch ? 'Tap' : 'Click'} Fight to carry on.`);
};
$('resume').addEventListener('click', () => { sound.unlock(); controls.capture(); });
$('leave').addEventListener('click', () => toMenu());
$('menu-button').addEventListener('click', () => controls.letGo());
$('invite').addEventListener('click', async () => {
  const link = `${location.origin}/?room=${session.roomCode}`;
  try {
    await navigator.clipboard.writeText(link);
    $('invite').textContent = 'Link copied';
  } catch {
    $('pause-text').textContent = `Send this link: ${link}`;
  }
  setTimeout(() => { $('invite').textContent = 'Copy invite link'; }, 2000);
});
const soundLabel = () => { $('sound').textContent = sound.enabled ? 'Turn sound off' : 'Turn sound on'; };
soundLabel();
$('sound').addEventListener('click', () => { sound.unlock(); sound.setEnabled(!sound.enabled); soundLabel(); });
const speed = $<HTMLInputElement>('speed');
speed.value = String(controls.sensitivity);
speed.addEventListener('input', () => {
  controls.sensitivity = Number(speed.value);
  store.set('speed', speed.value);
});
const picture = $<HTMLSelectElement>('picture');
picture.value = stage.picked ?? 'auto';
picture.addEventListener('change', () => stage.pick(isLevel(picture.value) ? picture.value : null));

// ---------- What happened, as sound and light ----------

const mute = () => mode === 'menu';
/** Everybody who comes to the old town to fight comes in a cape. */
const garbOf = (r: RosterEntry) => r.garb ?? (inTown() ? 'novice' : '');
function loudness(at: { x: number; y: number; z: number }) {
  if (mute()) return 0;
  const d = stage.camera.position.distanceTo(at as THREE.Vector3);
  return Math.min(1, 7 / (d + 2)) ** 1.3;
}
const chest = (p: PlayerState) => new THREE.Vector3(p.x, p.y + 1.15, p.z);

function onEvents(events: GameEvent[]) {
  for (const e of events) {
    if (e[0] === 'match') {
      if (!mute()) {
        sound.bell(0.8);
        if (e[1] === 'start') { hud.reset(); hud.banner('Begin', 1400); }
      }
      continue;
    }
    const f = fighters.get(e[1]);
    if (!f?.state) continue;
    const p = f.state;
    if (e[0] === 'hit') {
      const by = fighters.get(e[2]);
      effects.spark(chest(p), PALETTE[by?.color ?? 0].glow, 16, 5);
      sound.hit(loudness(p));
      if (e[1] === session.id) shake = Math.max(shake, 0.3);
      else if (e[2] === session.id) shake = Math.max(shake, 0.1);
    } else if (e[0] === 'glance') {
      // Straight into its face, which is what it has a face for.
      const by = fighters.get(e[2]);
      const at = chest(p);
      if (by?.state) at.lerp(chest(by.state), 0.62);
      effects.spark(at, 0xffe2b0, 20, 7);
      sound.clash(loudness(p) * 0.8, true);
      if (e[2] === session.id) shake = Math.max(shake, 0.14);
    } else if (e[0] === 'block' || e[0] === 'parry') {
      const by = fighters.get(e[2]);
      const at = chest(p);
      if (by?.state) at.lerp(chest(by.state), 0.35);
      effects.spark(at, 0xffe2b0, e[0] === 'parry' ? 34 : 14, e[0] === 'parry' ? 8 : 5);
      sound.clash(loudness(p), e[0] === 'parry');
      if (e[0] === 'parry' && !mute() && e[1] === session.id) hud.banner('Parry', 700);
    } else if (e[0] === 'break') {
      effects.spark(chest(p), 0xffffff, 26, 6);
      if (!mute() && e[1] === session.id) hud.banner('Guard broken', 900);
    } else if (e[0] === 'push') {
      effects.push(p.x, p.y, p.z, p.yaw);
      sound.push(loudness(p));
    } else if (e[0] === 'pull') {
      const target = fighters.get(e[2]);
      if (target?.state) effects.pull(chest(target.state), chest(p));
      sound.pull(loudness(p));
    } else if (e[0] === 'fall') {
      if (!mute() && e[1] === session.id) {
        hud.banner('You fell', 1100);
        shake = Math.max(shake, 0.4);
      } else if (!mute() && e[2] === session.id) hud.banner('Over the edge', 1100);
    } else if (e[0] === 'kill') {
      if (e[3] !== 'fall') effects.burst(p, f.color);
      else if (inTown()) effects.spark(new THREE.Vector3(p.x, SEA + 0.4, p.z), 0xffffff, 60, 9);
      sound.burst(loudness(p) * (e[3] === 'fall' ? 0.4 : 1));
      if (!mute()) hud.kill(session, e[1], e[2], e[3]);
    }
  }
}

/** Sounds that follow from what a fighter is doing, so your own play the instant you press the button. */
function actionSounds(p: PlayerState) {
  const was = seen.get(p.id);
  if (was) {
    const v = loudness(p);
    if (p.action !== was.action) {
      if (p.action === Action.Whirl) sound.whirl(v);
      else if (p.action === Action.Flash) sound.flash(v);
      else if (p.action === Action.Throw || p.action === Action.Heave) sound.swing(v, true);
      else if (strikeOf(p)) sound.swing(v, p.action === Action.Swing3 || p.action === Action.Swing4);
    }
    // The hoop goes out as the blade starts to turn, not as they draw it back.
    if (p.action === Action.Whirl && p.actionT >= C.WHIRL.windup && !was.hoop) effects.whirl(p, fighters.get(p.id)?.color ?? 0);
    if (p.action === Action.Heave && p.actionT >= C.HEAVE.windup && !was.hoop) {
      effects.heave(p, fighters.get(p.id)?.color ?? 0);
      sound.crumble(v);
      sound.push(v);
      if (p.id === session.id) shake = Math.max(shake, 0.4);
    }
    if (p.action === Action.Flash && p.dashT > 0) effects.embers(p, fighters.get(p.id)?.color ?? 0, 3);
    if (p.dashT > 0 && !was.dash) sound.dash(v);
    if ((!p.grounded && !was.airborne && p.vy > 4) || p.leaps > was.leaps) sound.jump(v);
  }
  const hoop = (p.action === Action.Whirl && p.actionT >= C.WHIRL.windup) || (p.action === Action.Heave && p.actionT >= C.HEAVE.windup);
  seen.set(p.id, { action: p.action, dash: p.dashT > 0, airborne: !p.grounded, leaps: p.leaps, hoop });
}

// ---------- Camera ----------

let facing = false;
const head = new THREE.Vector3();
const want = new THREE.Vector3();
let zoom = 4.3;
let saddle = 0;

function follow(me: PlayerState, dt: number) {
  if (!facing) {
    controls.yaw = me.yaw;
    facing = true;
  }
  const { yaw, pitch } = controls;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const y = Math.max(me.y, session.land === ARENA && me.action === Action.Dead ? -4 : -8) + 1.62;
  // On the hart, higher and farther back, or there'd be nothing to see but antlers.
  saddle += ((mode === 'vale' && vale?.saga?.riding ? 1 : 0) - saddle) * (1 - Math.exp(-4 * dt));
  const shoulder = 0.6 * (1 - saddle * 0.7);
  head.set(me.x + cos * shoulder, y + saddle * RIDE_ZOOM.up, me.z - sin * shoulder);
  const back = want.set(sin * Math.cos(pitch), -Math.sin(pitch), cos * Math.cos(pitch));

  // Slide in when a pillar or the floor would come between the camera and you.
  const far = 4.3 + (RIDE_ZOOM.back - 4.3) * saddle;
  let room = far;
  for (let d = 0.6; d <= far; d += 0.2) {
    // Nor under the water, where there's nothing to see.
    const drowned = mode === 'vale' && back.y < 0 && head.y > 0.3 && head.y + back.y * d < 0.3;
    if (!drowned && !session.land.blocked(head.x + back.x * d, head.y + back.y * d, head.z + back.z * d, 0.25)) continue;
    room = Math.max(0.6, d - 0.2);
    break;
  }
  zoom = room < zoom ? room : zoom + (room - zoom) * (1 - Math.exp(-5 * dt));
  const cam = stage.camera;
  cam.position.copy(head).addScaledVector(back, zoom);
  shake *= Math.exp(-9 * dt);
  cam.position.x += (Math.random() - 0.5) * shake * 0.5;
  cam.position.y += (Math.random() - 0.5) * shake * 0.5;
  cam.rotation.set(pitch, yaw, 0, 'YXZ');
}

let mirror: { yaw: number; far: number } | undefined;
/** In front of the monk, while they're trying things on. */
function reflect(me: PlayerState, dt: number) {
  const mounted = !!vale?.saga?.riding;
  const tall = innerWidth < innerHeight;
  const want = mounted ? 5 : tall ? 3.5 : 3.1;
  const y = me.y + (mounted ? 1.5 : 1);
  if (!mirror) {
    // From whichever side of the front there's room to stand on.
    const front = (mounted ? vale!.view.hartYaw : me.yaw) + Math.PI;
    let best = { yaw: front, far: 0 };
    for (const turn of [0.5, -0.5, 0, 0.9, -0.9, 1.4, -1.4]) {
      let far = 0.8;
      while (far < want && !session.land.blocked(me.x + Math.sin(front + turn) * far, y + 0.4, me.z + Math.cos(front + turn) * far, 0.3)) far += 0.15;
      if (far > best.far + 0.4) best = { yaw: front + turn, far: Math.min(far, want) };
    }
    mirror = best;
  }
  // Round to the back and home again, slowly, so that a cloak can be seen as well.
  mirror.yaw += dt * 0.35;
  const cam = stage.camera;
  cam.position.set(me.x + Math.sin(mirror.yaw) * mirror.far, y + 0.35, me.z + Math.cos(mirror.yaw) * mirror.far);
  cam.position.y = Math.max(cam.position.y, session.land.groundAt(cam.position.x, cam.position.z, y + 1) + 0.3);
  cam.lookAt(me.x, y, me.z);
  stage.look(tall ? 0 : -0.23, tall ? 0.24 : 0, vale?.saga ? 1 + vale.view.dark * 1.3 : 1.35);
}

const heightOf = (f: Fighter | Creature) => (f instanceof Creature ? f.height : (f.down ? 1.2 : 1.72) * (session.roster.get(f.state.id)?.size ?? 1));

// ---------- Every frame ----------

let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const t = now / 1000;

  if (mode !== 'menu') session.update(dt, () => controls.read(), now);
  // A match against the computer waits while the panel is open; an online one can't.
  if (local && !waiting && $('pause').hidden && document.body.dataset.screen === 'game') local.update(dt);

  const view = session.view(now);
  const saga = vale?.saga;
  vale?.before(view.players.find((p) => p.id === session.id), dt, t);
  const fitting = alone() && path.fitting;
  for (let p of view.players) {
    let f = fighters.get(p.id);
    // The game stands still behind the map, but what they pick up has to be in their hand.
    if (fitting && p.id === session.id) p = { ...p, hilt: hiltOf(progress.wears.blade).hilt, blade: 1 };
    const r = session.roster.get(p.id);
    if (!f) {
      if (!r) continue;
      // Only earlier arrivals count as taken, so everyone in the room sees the same faces.
      const taken = new Set([...fighters].filter(([id]) => id < p.id).map(([, other]) => other.look));
      const look = r.look ?? pickLook(r.name, p.id, taken);
      f = r.kind ? new Creature(r.name, r.color, r.kind as BeastKind, r.size ?? 1) : new Fighter(r.name, r.color, p.id, p.id === session.id, look, r.robe, r.calm, r.size, r.dress, garbOf(r), r.quilt);
      fighters.set(p.id, f);
      stage.scene.add(f.root, f.trail);
    }
    if (saga && p.id !== session.id) {
      f.down = saga.isDown(p.id);
      f.mood = saga.moodOf(p.id);
    }
    if (f instanceof Fighter) f.ground = (x, z, from) => session.land.groundAt(x, z, from);
    if (f instanceof Creature) {
      f.update(p, dt, t);
      beasts.set(p.id, { action: p.action, struck: vale!.beastSounds(p, beasts.get(p.id), f, loudness(p)) });
    } else if (saga && p.id === session.id) {
      f.armed = vale!.drawn(p, dt) || fitting;
      f.seat = saga.riding ? vale!.view.hartSeat : undefined;
      // In the saddle you face the way the hart does, whichever way you're looking.
      f.update(f.seat ? { ...p, yaw: vale!.view.hartYaw } : p, dt, t);
      // The camera stands where you do when somebody talks to you.
      if (vale!.speaking) f.root.visible = false;
    } else {
      f.armed = !r?.calm || journey?.sparring === p.id;
      // They look at you when you talk to them, and when you come close enough to be worth a look.
      const [near, mine] = [view.players.find((q) => q.id === session.id), fighters.get(session.id)];
      const talking = saga?.talk?.id === p.id;
      f.watching = near && mine && r?.calm && !f.down && (talking || Math.hypot(near.x - p.x, near.z - p.z) < 5.5) ? eyesAt.set(near.x, near.y + (f.root.position.y > near.y + 1 ? 1.7 : 1.6), near.z) : undefined;
      if (talking) f.watching = eyesAt.copy(stage.camera.position);
      f.talking = talking && vale!.uttering;
      f.update(p, dt, t);
    }
    f.seenFrom(stage.camera.position.distanceTo(f.root.position));
    if (stage.level === 'low') f.light.visible = false;
    actionSounds(p);
  }

  const flying = new Set(view.blades.map((b) => b[0]));
  for (const [owner, x, y, z] of view.blades) {
    let b = thrown.get(owner);
    if (!b) {
      b = makeSword(PALETTE[session.roster.get(owner)?.color ?? 0].glow, view.players.find((p) => p.id === owner)?.hilt);
      b.children.forEach((c) => { c.position.y -= 0.7; });
      thrown.set(owner, b);
      stage.scene.add(b);
    }
    b.position.set(x, y, z);
    b.rotation.set(Math.PI / 2, 0, t * 26);
  }
  for (const [owner, b] of thrown) {
    if (flying.has(owner)) continue;
    b.removeFromParent();
    thrown.delete(owner);
  }

  let focus = middle;
  const mine = fighters.get(session.id);
  if (mode !== 'menu' && mine?.state) {
    const me = view.players.find((p) => p.id === session.id) ?? mine.state;
    const speaker = saga?.talk && fighters.get(saga.talk.id);
    if (mirror && !fitting) {
      mirror = undefined;
      stage.look();
    }
    if (fitting) reflect(me, dt);
    else if (!vale?.camera(me, speaker && { x: speaker.root.position.x, y: speaker.root.position.y, z: speaker.root.position.z, h: heightOf(speaker) }, stage.camera, dt)) follow(me, dt);
    focus = focusAt.set(me.x, me.y, me.z);
    stage.subject = speaker ? speaker.root.position.distanceTo(stage.camera.position) : 0;
    if (speaker) stage.close = heightOf(speaker) > 1.9 ? 0.8 : 0.47;
    const moved = lastTip.distanceTo(mine.tip) / Math.max(dt, 0.001);
    lastTip.copy(mine.tip);
    bladeEnergy += (Math.min(1, moved / 28) - bladeEnergy) * 0.25;
    sound.setHum(me.blade && mine.armed && me.action !== Action.Dead ? 1 : 0, bladeEnergy);
    const flying = isGliding(me) ? 1 : 0;
    if (mode === 'solo') sound.setWind(0.02 + flying * 0.1, flying * Math.min(1, Math.abs(me.vy) / 5) + Math.sin(t * 0.3) * 0.1);
    hud.update(session, mode === 'online', saga?.status ?? journey?.status);
    if (saga) {
      vale!.frame(me, dt, t);
      learnedMoves();
      hud.solo(saga.status, pointsOf(progress));
    } else if (journey) soloFrame(journey);
    else {
      hud.leader(session, view.players);
      hud.match(session, view.players, controls.yaw);
      hud.board(session, view.players, $('pause').hidden && (controls.scoreboard || session.phase === 'results'));
    }
  } else {
    sound.setHum(0, 0);
    sound.setWind(0, 0);
    stage.subject = 0;
    // Only there. Whoever is posing has gone by the time a game begins, even if nobody has arrived in it yet.
    if (mode === 'menu') vale?.pose({ name: nameBox.value.trim() || 'Novice', color }, stage.camera, dt, t);
  }

  guides.update(saga?.status ?? journey?.status, view.players, stage.camera, t);
  if (world?.view.root.visible) world.view.update(t, dt, stage.camera, focus, { progress, rung: journey?.rung ?? nobodyRang }, stage.level === 'low');
  if (saga) vale!.view.update(t, dt, stage.camera, focus, saga, stage.level);
  if (town?.root.visible) town.update(t, stage.camera);
  effects.update(dt);
  // Until there's something behind the menu, the night does.
  if (mode !== 'menu' || vale) stage.render(dt, t, focus); else stage.prepare();
}
const middle = new THREE.Vector3();
const focusAt = new THREE.Vector3();
const eyesAt = new THREE.Vector3();

begin('menu');
requestAnimationFrame(frame);
// Behind the menu, once the page itself is up.
$('eyes').classList.add('shut');
void inTheValley.then(backdrop);

// Lets the browser tests look inside without adding anything to the page.
if (location.hostname === 'localhost') Object.assign(window, { game: { get session() { return session; }, get journey() { return journey; }, get world() { return world; }, get vale() { return vale; }, get town() { return town; }, progress, controls, stage, fighters } });
