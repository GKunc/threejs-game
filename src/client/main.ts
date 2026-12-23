import * as THREE from 'three';
import './style.css';
import * as C from '../shared/config';
import { Action, type PlayerState } from '../shared/player';
import { ROOM_CODE, newRoomCode } from '../shared/protocol';
import type { GameEvent } from '../shared/world';
import { Sound } from './audio';
import { Effects } from './effects';
import { Fighter, makeSword, pickLook } from './fighter';
import { isReady, prepareLooks } from './human';
import { $, Hud } from './hud';
import { Controls, isTouch } from './input';
import { PALETTE, lancet } from './palette';
import { detail } from './sdf';
import { Session } from './session';
import { Stage } from './stage';
import { LocalRoom, findQuickRoom, joinRoom } from './transport';

type Mode = 'menu' | 'practice' | 'online';

const stage = new Stage($<HTMLCanvasElement>('view'), isTouch);
const effects = new Effects(stage.scene);
// People are built in code. Phones get coarser ones.
detail.coarseness = isTouch ? 1.6 : 1.15;
prepareLooks();
const sound = new Sound();
const controls = new Controls($<HTMLCanvasElement>('view'), $('touch'), $('stick'));
const hud = new Hud(controls.thumbs);

let mode: Mode = 'menu';
let session = new Session();
let local: LocalRoom | undefined;
const fighters = new Map<number, Fighter>();
const thrown = new Map<number, THREE.Group>();
const seen = new Map<number, { action: number; dash: boolean; airborne: boolean; leaps: number }>();
let shake = 0;
let bladeEnergy = 0;
const lastTip = new THREE.Vector3();

// ---------- Menu ----------

const invited = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
let inviteCode = ROOM_CODE.test(invited) ? invited : '';
const nameBox = $<HTMLInputElement>('name');
nameBox.value = localStorage.getItem('name') ?? '';
let color = Number(localStorage.getItem('color') ?? 0) % PALETTE.length || 0;

PALETTE.forEach((c, i) => {
  const label = document.createElement('label');
  label.style.setProperty('--c', c.glass);
  label.title = c.name;
  const input = document.createElement('input');
  Object.assign(input, { type: 'radio', name: 'color', checked: i === color, ariaLabel: c.name });
  input.addEventListener('change', () => { color = i; localStorage.setItem('color', String(i)); });
  label.append(input);
  label.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 38 62"><path d="${lancet(3, 3, 32, 56)}" fill="${c.glass}" stroke="#161a33" stroke-width="5" stroke-linejoin="round"/><path d="M19 6V58M5 34H33" stroke="#161a33" stroke-width="2.5"/></svg>`);
  $('colors').append(label);
});

function showInvite() {
  $('quick').textContent = inviteCode ? `Join room ${inviteCode}` : 'Quick play';
  $('friends').textContent = inviteCode ? 'Quick play instead' : 'Play with friends';
}
showInvite();

const player = () => {
  const name = nameBox.value.trim();
  localStorage.setItem('name', name);
  return { name, color };
};

$('play').addEventListener('submit', (e) => {
  e.preventDefault();
  void playOnline(inviteCode || undefined, false);
});
$('friends').addEventListener('click', () => {
  if (inviteCode) {
    setInvite('');
    void playOnline(undefined, false);
  } else {
    void playOnline(newRoomCode(), true);
  }
});
$('practice').addEventListener('click', () => {
  sound.unlock();
  begin('practice');
  local = new LocalRoom(session, player());
  controls.capture();
});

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
    const room = code ?? await findQuickRoom();
    await joinRoom(next, room, player(), !code, (why) => {
      if (session === next) toMenu(why);
    });
    begin('online', next);
    setInvite(room);
    openPanel(host
      ? 'Your room is ready. Send the invite link to your friends; bots will keep you company until someone arrives.'
      : 'You are in. Click Fight to take control.');
  } catch (e) {
    next.close();
    $('notice').textContent = e instanceof Error ? e.message : String(e);
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
}

// ---------- Switching between menu and match ----------

function begin(next: Mode, s = new Session()) {
  session.close();
  session = s;
  local = undefined;
  mode = next;
  for (const f of fighters.values()) f.dispose();
  for (const b of thrown.values()) b.removeFromParent();
  fighters.clear();
  thrown.clear();
  seen.clear();
  hud.reset();
  session.onEvents = onEvents;
  session.onRoster = () => {
    for (const [id, f] of fighters) {
      if (session.roster.has(id)) continue;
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
  if (next === 'menu') local = new LocalRoom(session);
}

function toMenu(why = '') {
  controls.letGo();
  begin('menu');
  setInvite(why ? inviteCode : '');
  $('notice').textContent = why;
}

function openPanel(text: string) {
  $('pause-title').textContent = mode === 'online' ? `Room ${session.roomCode}` : 'Practice';
  $('pause-text').textContent = text;
  $('invite').hidden = mode !== 'online';
  $('pause').hidden = false;
}

controls.onCapture = (captured) => {
  if (mode === 'menu') return;
  if (captured) $('pause').hidden = true;
  else if ($('pause').hidden) openPanel(mode === 'online' ? 'The match carries on while you are here.' : 'Take your time. Click Fight to carry on.');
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
  localStorage.setItem('speed', speed.value);
});

// ---------- What happened, as sound and light ----------

const mute = () => mode === 'menu';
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
    } else if (e[0] === 'kill') {
      if (e[3] !== 'fall') effects.shatter(p, f.color);
      sound.shatter(loudness(p) * (e[3] === 'fall' ? 0.4 : 1));
      if (!mute()) hud.kill(session, e[1], e[2], e[3]);
    }
  }
}

/** Sounds that follow from what a fighter is doing, so your own play the instant you press the button. */
function actionSounds(p: PlayerState) {
  const was = seen.get(p.id);
  if (was) {
    const v = loudness(p);
    if (p.action !== was.action && p.action >= Action.Swing1 && p.action <= Action.Swing3) sound.swing(v, p.action === Action.Swing3);
    if (p.action !== was.action && p.action === Action.Throw) sound.swing(v, true);
    if (p.dashT > 0 && !was.dash) sound.dash(v);
    if ((!p.grounded && !was.airborne && p.vy > 4) || p.leaps > was.leaps) sound.jump(v);
  }
  seen.set(p.id, { action: p.action, dash: p.dashT > 0, airborne: !p.grounded, leaps: p.leaps });
}

// ---------- Camera ----------

let facing = false;
const head = new THREE.Vector3();
const want = new THREE.Vector3();
let zoom = 4.3;

function follow(me: PlayerState, dt: number) {
  if (!facing) {
    controls.yaw = me.yaw;
    facing = true;
  }
  const { yaw, pitch } = controls;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const y = Math.max(me.y, me.action === Action.Dead ? -4 : -8) + 1.62;
  head.set(me.x + cos * 0.6, y, me.z - sin * 0.6);
  const back = want.set(sin * Math.cos(pitch), -Math.sin(pitch), cos * Math.cos(pitch));

  // Slide in when a pillar or the floor would come between the camera and you.
  let room = 4.3;
  for (let d = 0.6; d <= 4.3; d += 0.2) {
    const x = head.x + back.x * d;
    const cy = head.y + back.y * d;
    const z = head.z + back.z * d;
    const blocked = C.OBSTACLES.some((o) => cy < o.top + 0.2 && Math.hypot(x - o.x, z - o.z) < o.r + 0.25)
      || (cy < 0.25 && Math.hypot(x, z) < C.ARENA_RADIUS);
    if (blocked) { room = Math.max(0.6, d - 0.2); break; }
  }
  zoom = room < zoom ? room : zoom + (room - zoom) * (1 - Math.exp(-5 * dt));
  const cam = stage.camera;
  cam.position.copy(head).addScaledVector(back, zoom);
  shake *= Math.exp(-9 * dt);
  cam.position.x += (Math.random() - 0.5) * shake * 0.5;
  cam.position.y += (Math.random() - 0.5) * shake * 0.5;
  cam.rotation.set(pitch, yaw, 0, 'YXZ');
}

function drift(t: number) {
  const a = t * 0.045 + 0.6;
  // Just inside the colonnade, so no pillar crosses the view.
  stage.camera.position.set(Math.cos(a) * 11.9, 4.2 + Math.sin(t * 0.13) * 0.6, Math.sin(a) * 11.9);
  // Aim past the middle so the fight sits to the right of the menu text, or above it on a phone.
  const wide = innerWidth > 760;
  want.set(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(wide ? 4.5 : 0);
  stage.camera.lookAt(want.x, wide ? 1.6 : -2.6, want.z);
}

// ---------- Every frame ----------

let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const t = now / 1000;

  if (mode !== 'menu') session.update(dt, controls.read(), now);
  // A practice match waits while the panel is open; an online one can't.
  if (local && (mode === 'menu' || $('pause').hidden)) local.update(dt);

  const view = session.view(now);
  for (const p of view.players) {
    let f = fighters.get(p.id);
    const r = session.roster.get(p.id);
    if (!f) {
      if (!r) continue;
      // Only earlier arrivals count as taken, so everyone in the room sees the same faces.
      const taken = new Set([...fighters].filter(([id]) => id < p.id).map(([, other]) => other.look));
      const look = pickLook(r.name, p.id, taken);
      // Behind the menu, people can walk on as they get ready rather than holding up the page.
      if (mode === 'menu' && !isReady(look)) break;
      f = new Fighter(r.name, r.color, p.id, p.id === session.id, look);
      fighters.set(p.id, f);
      stage.scene.add(f.root, f.trail);
    }
    f.update(p, dt, t);
    if (stage.level === 'low') f.light.visible = false;
    actionSounds(p);
  }

  const flying = new Set(view.blades.map((b) => b[0]));
  for (const [owner, x, y, z] of view.blades) {
    let b = thrown.get(owner);
    if (!b) {
      b = makeSword(PALETTE[session.roster.get(owner)?.color ?? 0].glow);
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

  const mine = fighters.get(session.id);
  if (mode !== 'menu' && mine?.state) {
    const me = view.players.find((p) => p.id === session.id) ?? mine.state;
    follow(me, dt);
    const moved = lastTip.distanceTo(mine.tip) / Math.max(dt, 0.001);
    lastTip.copy(mine.tip);
    bladeEnergy += (Math.min(1, moved / 28) - bladeEnergy) * 0.25;
    sound.setHum(me.blade && me.action !== Action.Dead ? 1 : 0, bladeEnergy);
    hud.update(session, mode === 'online');
    hud.leader(session, view.players);
    hud.board(session, view.players, $('pause').hidden && (controls.scoreboard || session.phase === 'results'));
  } else {
    sound.setHum(0, 0);
    drift(t);
  }

  effects.update(dt);
  stage.render(dt, t);
}

begin('menu');
requestAnimationFrame(frame);

// Lets the browser tests look inside without adding anything to the page.
if (location.hostname === 'localhost') Object.assign(window, { game: { get session() { return session; }, controls, stage, fighters } });
