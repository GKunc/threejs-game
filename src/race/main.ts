import * as THREE from 'three';
import './style.css';
import { CarModel } from './car';
import { Driver } from './controls';
import { $, Hud, clock } from './hud';
import { Puffs } from './puffs';
import { type Car, DT, ENTRANTS, LAPS, Race, TOP_SPEED } from './race';
import { INK } from './shapes';
import { RaceSound } from './sound';
import { Stage } from './stage';
import { place, sample } from './track';

const SMOKE = new THREE.Color(0xf7efe6);
const DUST = new THREE.Color(INK.sand);

/** Some browsers refuse to store anything, and the game should still run there. */
const memory = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* it just won't be remembered */ } },
};

async function start() {
  // Signs and race numbers are painted once, so their lettering has to be ready first.
  await Promise.allSettled([document.fonts.load("150px 'Shrikhand'"), document.fonts.load("700 168px 'Jost Variable'")]);

  const stage = new Stage($<HTMLCanvasElement>('view'));
  const hud = new Hud();
  const sound = new RaceSound();
  sound.enabled = memory.get('race-sound') !== 'off';
  const puffs = new Puffs(stage.scene);
  const models = ENTRANTS.map((e) => new CarModel(e.color, e.trim, e.number));
  for (const m of models) stage.scene.add(m.group);

  let race = new Race();
  /** 'over' is the lap after you finish, with the results on show. */
  let screen: 'menu' | 'race' | 'over' = 'menu';
  let paused = false;
  let owed = 0;
  let count = 0;
  let backwards = 0;
  let best = Number(memory.get('race-best-lap')) || null;
  /** Where each car was one step ago, for smooth motion on screens faster than the game's 60 steps a second. */
  let before: Array<Pick<Car, 'x' | 'z' | 'heading'>> = [];
  const remember = () => { before = race.cars.map(({ x, z, heading }) => ({ x, z, heading })); };
  remember();

  const racing = () => screen === 'race' && !paused;
  const driver = new Driver($('touch'), racing);

  function showRecord() {
    $('record').hidden = !best;
    if (best) $('record').textContent = `Your best lap is ${clock(best)}.`;
  }

  function show(next: typeof screen) {
    screen = next;
    document.body.dataset.screen = next;
  }

  function begin() {
    sound.unlock();
    race = new Race();
    remember();
    show('race');
    owed = 0;
    count = 0;
    backwards = 0;
    driver.release();
    setPaused(false);
    $('results').querySelector('tbody')!.innerHTML = '';
    (document.activeElement as HTMLElement | null)?.blur();
  }

  function setPaused(on: boolean) {
    paused = on;
    driver.release();
    $('panel').hidden = !on;
    if (!on) return;
    $('panel-title').textContent = 'Paused';
    $('panel-text').textContent = '';
    $('resume').hidden = $('rescue').hidden = false;
    $('resume').focus();
  }

  function finish() {
    show('over');
    hud.call('');
    hud.results(race);
    $('resume').hidden = $('rescue').hidden = true;
    $('panel').hidden = false;
    $('again').focus();
  }

  function rescue() {
    if (race.time > 0) race.rescue(race.player);
    remember();
  }

  function labelSound() { $('sound').textContent = sound.enabled ? 'Turn sound off' : 'Turn sound on'; }

  $('start').addEventListener('click', begin);
  $('again').addEventListener('click', begin);
  $('hold').addEventListener('click', () => setPaused(true));
  $('resume').addEventListener('click', () => setPaused(false));
  $('rescue').addEventListener('click', () => { rescue(); setPaused(false); });
  $('sound').addEventListener('click', () => {
    sound.setEnabled(!sound.enabled);
    memory.set('race-sound', sound.enabled ? 'on' : 'off');
    labelSound();
  });
  addEventListener('keydown', (e) => {
    if (e.repeat || screen !== 'race') return;
    if (e.code === 'KeyR' && !paused) rescue();
    if (e.code === 'KeyP' || e.code === 'Escape') setPaused(!paused);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && racing()) setPaused(true); });
  labelSound();
  showRecord();

  function handleEvents() {
    const me = race.player;
    for (const e of race.events) {
      if (e.type === 'go') {
        hud.call('Go!', 0.9, true);
        sound.beep(true);
      } else if (e.type === 'bump') {
        const far = Math.hypot(e.car.x - me.x, e.car.z - me.z);
        if (far < 30) sound.bump(e.force * (1 - far / 30));
      } else if (e.type === 'lap' && e.car === me) {
        const record = !best || e.time < best;
        if (record) {
          best = e.time;
          memory.set('race-best-lap', String(e.time));
          showRecord();
        }
        if (me.laps.length < LAPS) {
          sound.lap();
          hud.call(me.laps.length === LAPS - 1 ? 'Last lap' : record ? 'Best lap' : clock(e.time), 1.8);
        }
      } else if (e.type === 'finish') {
        if (e.car === me) {
          sound.win();
          finish();
        } else if (me.finish) {
          hud.results(race);
        }
      }
    }
    race.events = [];
  }

  function countDown() {
    const left = Math.ceil(-race.time);
    if (left === count || left < 1) return;
    count = left;
    hud.call(String(left), 0, true);
    sound.beep(false);
  }

  /** Tells you if you've been driving the wrong way for a second. */
  function checkDirection() {
    const me = race.player;
    const s = sample(me.index);
    const along = me.vx * s.tx + me.vz * s.tz;
    const facing = Math.cos(me.heading) * s.tx + Math.sin(me.heading) * s.tz;
    const was = backwards;
    backwards = along < -3 && facing < -0.3 ? backwards + DT : 0;
    if (was <= 1 && backwards > 1) hud.call('Wrong way');
    if (was > 1 && !backwards) hud.call('');
  }

  function trail(car: Car) {
    const speed = Math.hypot(car.vx, car.vz);
    const sliding = Math.abs(car.slide) > 4.5;
    if (speed < 6 || !(sliding || car.onGrass) || Math.random() > 0.4) return;
    const side = Math.random() < 0.5 ? -0.8 : 0.8;
    const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
    puffs.add(car.x - cos * 1.3 - sin * side, car.z - sin * 1.3 + cos * side, car.vx, car.vz, car.onGrass ? 0.55 : 0.4, car.onGrass ? DUST : SMOKE);
  }

  let last = performance.now();
  function frame(now: number) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    const moving = screen !== 'menu' && !paused;

    if (moving) {
      owed += dt;
      while (owed >= DT) {
        owed -= DT;
        remember();
        race.step(driver.read());
        for (const car of race.cars) trail(car);
        if (race.time < 0) countDown();
        else if (screen === 'race') checkDirection();
        handleEvents();
      }
    }

    const blend = owed / DT;
    race.cars.forEach((car, i) => {
      const was = before[i];
      const { group } = models[i];
      const turned = car.heading - was.heading;
      group.position.set(was.x + (car.x - was.x) * blend, 0, was.z + (car.z - was.z) * blend);
      group.rotation.y = -(was.heading + turned * blend);
      models[i].update(car, moving ? dt : 0);
    });
    if (moving) puffs.update(dt);

    const me = race.player;
    const speed = Math.hypot(me.vx, me.vz);
    if (screen === 'menu') {
      poster(now / 1000);
    } else {
      const { position, rotation } = models[0].group;
      stage.chase(position.x, position.z, -rotation.y, speed, moving ? dt : 0);
      hud.update(race, best);
    }
    const squeal = Math.min(1, Math.max(0, Math.abs(me.slide) - 3.5) / 8) * (me.onGrass ? 0.3 : 1);
    sound.drive(speed / TOP_SPEED, driver.read().gas, squeal, racing());
    stage.render();
  }

  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  /** The menu view: low down beside the grid, looking out to sea. */
  function poster(t: number) {
    const upright = stage.camera.aspect < 1;
    const line = place(0, 0);
    const sway = Math.sin(t * 0.12) * 0.5;
    if (upright) {
      from.set(line.x + 3 + sway, 1.9, line.z - 5.5);
      to.set(line.x - 14, 1.7, line.z + 0.4);
    } else {
      from.set(line.x - 0.6 + sway, 1.5, line.z - 8.2);
      to.set(line.x - 15, 3, line.z + 1.6);
    }
    stage.look(from, to, upright ? 60 : 46);
  }

  requestAnimationFrame(frame);
}

void start();
