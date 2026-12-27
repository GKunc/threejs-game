import * as THREE from 'three';
import { HALF, type Vale } from '../../vale/land';
import type { Hart, Saga } from '../../vale/saga';
import { KILNS, WAYSIDE } from '../../vale/places';
import { CHEST_FLAG } from '../../vale/state';
import { seeded } from '../../solo/isles';
import { Cascades, FAR_SHADE, MID_SHADE } from '../atmosphere';
import { fill } from '../masonry';
import { softDot } from '../paint';
import { PALETTE } from '../palette';
import { type Level, type Outdoors, rich } from '../stage';
import { air, rainAt, shine } from './air';
import { Hazards } from './hazards';
import { Animal, GRAZING, IDLE } from './creature';
import { GLSL, Ground, MOST_BLADES } from './ground';
import { Heavens } from './heavens';
import { Leaffall } from './leaffall';
import { Living } from './living';
import { Undergrowth } from './undergrowth';
import { type Bake, Woods } from './woods';
import { Works } from './works';

const BLADES: Record<Level, number> = { low: 9000, medium: 20000, high: 34000, ultra: MOST_BLADES };
const LAMPS = 4;
/** Half the width of the ground that gets sharp shadows, plainly drawn and richly. The rich picture has two wider ones round it. */
const SHADE = [34, 24];
const MARKS = 26;

/** Everything you can see of the Undervale. */
export class ValeView {
  readonly root = new THREE.Group();
  readonly fog = new THREE.Fog(0xb08aa6, 60, 600);
  readonly works: Works;
  readonly sun = new Cascades(this.root, [
    { half: SHADE[0], size: 2048, every: 1, deep: 200, layers: [] },
    { half: 92, size: 2048, every: 3, deep: 520, layers: [0, MID_SHADE] },
    { half: 330, size: 2048, every: 24, deep: 1700, layers: [FAR_SHADE] },
  ]);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x808080, 1);
  private readonly heavens = new Heavens();
  private readonly ground: Ground;
  private readonly woods: Woods;
  private readonly under: Undergrowth;
  private readonly leaves: Leaffall;
  private readonly lamps: THREE.PointLight[] = [];
  private readonly living: Living;
  private readonly spots: Array<{ x: number; y: number; z: number; village: boolean; fire: boolean; id?: string; coal?: boolean }>;
  /** Lamps on the open road that somebody has seen to. */
  private lit = '';
  private readonly hart = new Animal('hart');
  private readonly hartLight = new THREE.PointLight(0xffb060, 0, 11, 1.6);
  private readonly flock: Array<{ body: Animal; x: number; z: number; yaw: number; to: number; wait: number }> = [];
  private readonly traces: THREE.InstancedMesh;
  private readonly marks: THREE.Sprite[] = [];
  private tracesOf: unknown;
  private lampTick = 0;
  private slope = 0;
  private lastHartYaw = 0;
  private readonly hazards: Hazards;

  constructor(private readonly land: Vale, bake: Bake, level: Level, slowly = false) {
    this.ground = new Ground(land);
    this.woods = new Woods(land, bake);
    this.under = new Undergrowth(GLSL, this.ground.maps, land);
    this.leaves = new Leaffall({ land: { glsl: GLSL, maps: this.ground.maps }, count: 700 });
    this.works = new Works(land);
    const living = this.living = new Living(land, this.works.fires, this.works.smoke);
    this.root.add(this.heavens.root, this.ground.root, this.woods.root, this.under.root, this.leaves.mesh, this.works.root, living.root);
    this.hazards = new Hazards(land);
    this.root.add(this.hazards.root);
    this.root.add(this.hemi);
    this.spots = [...land.lamps.map((l) => ({ ...l, fire: false })), ...this.works.fires.map((f) => ({ x: f.x, y: f.y + 0.9, z: f.z, village: false, fire: true })),
      // In front of each heap, or the light would be inside it.
      ...KILNS.map(([x, z], i) => ({ x: x + [2.6, -1.6][i], y: land.heightAt(x, z) + 1.1, z: z + [1.6, 2.8][i], village: false, fire: true, coal: true }))];
    for (let i = 0; i < LAMPS; i++) {
      const l = new THREE.PointLight(0xffb467, 0, 17, 1.5);
      this.lamps.push(l);
      this.root.add(l);
    }
    this.hart.group.visible = false;
    this.root.add(this.hart.group, this.hartLight);
    this.sheep();
    // An ember lying on the ground, and a thread of light standing over it.
    const print = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, -0.3, -0.12, 0, 0.1, 0.14, 0, 0.04, 0.1, 0, 0.3, -0.1, 0, 0.2, 0.2, 0, 0.17,
      0, 0.02, 0, 0.045, 0.34, 0, 0, 0.8, 0, 0, 0.02, 0, 0, 0.8, 0, -0.045, 0.34, 0,
      0, 0.02, 0, 0, 0.34, 0.045, 0, 0.8, 0, 0, 0.02, 0, 0, 0.8, 0, 0, 0.34, -0.045,
    ], 3));
    this.traces = new THREE.InstancedMesh(print, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false }), 260);
    this.traces.frustumCulled = false;
    fill(this.traces, 0);
    this.traces.renderOrder = 3;
    this.root.add(this.traces);
    const map = softDot();
    for (let i = 0; i < MARKS; i++) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      m.visible = false;
      this.marks.push(m);
      this.root.add(m);
    }
    this.quality(level, slowly);
  }

  get hartSeat() { return this.hart.seat; }
  get outdoors(): Outdoors { return { fog: this.fog, sun: this.sun, water: HALF, ripples: this.ground.ripples }; }

  quality(level: Level, slowly = false) {
    this.heavens.quality(level, slowly);
    this.sun.use(rich(level) ? 3 : 1, level !== 'low');
    this.sun.reach(0, SHADE[rich(level) ? 1 : 0]);
    this.ground.quality(rich(level));
    this.woods.quality(level);
    this.under.quality(level);
    this.leaves.thin(level === 'low' ? 0.25 : level === 'medium' ? 0.5 : 1);
    this.ground.thin(BLADES[level] / MOST_BLADES);
  }

  update(t: number, dt: number, camera: THREE.PerspectiveCamera, focus: THREE.Vector3, saga: Saga | undefined, level: Level, hour = saga?.save.hour ?? 17.6, day = saga?.save.day ?? 1) {
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    air.time.value = t % 3600;
    air.eye.value.copy(camera.position);
    air.feet.value.copy(focus);
    air.gloom.value += ((saga?.gloom ?? 0) - air.gloom.value) * ease(1.4);
    air.listen.value += ((saga?.listening ? 1 : 0) - air.listen.value) * ease(6);
    const power = shine(hour, saga ? rainAt(day, hour) : 0, { hemi: this.hemi, fog: this.fog });
    const lit = saga ? saga.lampsLit : true;
    // They come on one hour, not one moment: dusk is when lamps are worth looking at.
    air.lamps.value += ((lit ? Math.max(0.12, air.dusk.value) : 0) - air.lamps.value) * ease(1.6);
    this.sun.update(focus, air.sun.value, air.glow.value, power);
    this.heavens.update(camera.position);
    this.ground.update(camera);
    this.under.update(camera);
    this.woods.update(camera, level, (id) => !!saga?.picked(id), t);
    this.works.update(dt, {
      turning: !saga?.has('tam-dead'), open: !!saga?.has('gate-open'), well: lit, heat: saga?.watch.on ? saga.watch.heat / 100 : saga?.night ? 0.34 : 0.2, chests: (id) => !!saga?.has(CHEST_FLAG(id)),
    });
    const kept = WAYSIDE.filter((l) => saga?.has(`lit:${l.id}`)).map((l) => l.id).join();
    if (kept !== this.lit) {
      this.lit = kept;
      this.lampTick = 0;
      this.living.kindle((id) => kept.includes(id));
      this.works.kindle((id) => kept.includes(id));
    }
    this.lamplight(camera.position, t);
    this.graze(camera.position, dt, t);
    this.follow(saga, t, camera.position);
    if (saga) this.hazards.update(saga, dt, t);
    this.hazards.root.visible = !!saga;
  }

  /** Real light from the few lamps and fires close enough to matter. */
  private lamplight(eye: THREE.Vector3, t: number) {
    if (--this.lampTick < 0) {
      this.lampTick = 12;
      const near = this.spots.filter((s) => !s.id || this.lit.includes(s.id)).sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z)).slice(0, LAMPS);
      this.lamps.forEach((l, i) => {
        l.position.set(near[i].x, near[i].y - 0.15, near[i].z);
        l.userData = near[i];
      });
    }
    for (const l of this.lamps) {
      const { village, fire, coal } = l.userData as { village: boolean; fire: boolean; coal?: boolean };
      const flicker = fire ? 0.86 + 0.14 * Math.sin(t * 11 + l.position.x) * Math.sin(t * 7.3) : 1;
      l.intensity = (coal ? 4 + this.works.heat * 34 : fire ? 16 : 26) * flicker * (village ? air.lamps.value * air.dusk.value : fire ? 0.35 + air.dusk.value * 0.65 : air.dusk.value);
    }
  }

  /** From 0 by day to 1 at night. */
  get dark() { return air.dusk.value; }
  /** Which way the hart faces, as drawn. */
  get hartYaw() { return this.hart.group.rotation.y; }

  /** `rider` is where the monk is drawn this frame, if they're in the saddle. */
  placeHart(h: Hart | undefined, rider: { x: number; y: number; z: number } | undefined, dt: number, t: number) {
    const { group } = this.hart;
    group.visible = !!h && h.state !== 'none';
    this.hartLight.intensity = group.visible ? 7 * air.dusk.value : 0;
    if (!h || !group.visible) return;
    const snap = Math.hypot(h.x - group.position.x, h.z - group.position.z) > 6;
    const k = snap ? 1 : 1 - Math.exp(-26 * dt);
    if (rider) h = { ...h, x: rider.x, y: rider.y, z: rider.z };
    if (rider) group.position.copy(rider as THREE.Vector3);
    group.position.x += (h.x - group.position.x) * k;
    group.position.y += (h.y - group.position.y) * k;
    group.position.z += (h.z - group.position.z) * k;
    const off = Math.atan2(Math.sin(h.yaw - group.rotation.y), Math.cos(h.yaw - group.rotation.y));
    group.rotation.y += off * (snap ? 1 : 1 - Math.exp(-14 * dt));
    const turn = Math.atan2(Math.sin(h.yaw - this.lastHartYaw), Math.cos(h.yaw - this.lastHartYaw)) / Math.max(dt, 0.001);
    this.lastHartYaw = h.yaw;
    const [s, c] = [Math.sin(h.yaw), Math.cos(h.yaw)];
    const floor = (d: number) => this.land.groundAt(h.x - s * d, h.z - c * d, h.y + 1.2);
    const air_ = Math.max(0, Math.min(1, (h.y - floor(0) - 0.35) * 2));
    const slope = air_ > 0.1 ? 0 : Math.atan2(floor(0.8) - floor(-0.8), 1.6);
    this.slope += (Math.max(-0.55, Math.min(0.55, slope)) - this.slope) * (1 - Math.exp(-9 * dt));
    this.hart.move(dt, t, { speed: h.speed, turn: Math.max(-2.5, Math.min(2.5, turn)), slope: this.slope, air: air_, stance: IDLE, quick: 6, breath: 1.4 });
    this.hartLight.position.set(h.x - s * 1.2, h.y + 2.7, h.z - c * 1.2);
  }

  private sheep() {
    const rnd = seeded(40);
    for (let i = 0; i < 9; i++) {
      const [x, z] = [-6 + rnd() * 30, 276 + rnd() * 26];
      if (this.land.blocked(x, this.land.heightAt(x, z) + 0.6, z, 0.6)) continue;
      const body = new Animal('sheep');
      body.afar(true);
      this.flock.push({ body, x, z, yaw: rnd() * 6.3, to: rnd() * 6.3, wait: rnd() * 8 });
      this.root.add(body.group);
    }
  }

  private graze(eye: THREE.Vector3, dt: number, t: number) {
    const near = Math.hypot(eye.x - 8, eye.z - 290) < 150;
    for (const s of this.flock) {
      s.body.group.visible = near;
      if (!near) continue;
      s.wait -= dt;
      const walking = s.wait < 0;
      if (s.wait < -2.4) {
        s.wait = 4 + Math.random() * 11;
        // Never far from the others, and never through the fold.
        s.to = Math.hypot(s.x - 8, s.z - 288) > 17 ? Math.atan2(s.x - 8, s.z - 288) : Math.random() * 6.28;
      }
      let speed = 0;
      if (walking) {
        s.yaw += Math.max(-1.5 * dt, Math.min(1.5 * dt, Math.atan2(Math.sin(s.to - s.yaw), Math.cos(s.to - s.yaw))));
        const [x, z] = [s.x - Math.sin(s.yaw) * 0.6 * dt, s.z - Math.cos(s.yaw) * 0.6 * dt];
        if (!this.land.blocked(x, this.land.heightAt(x, z) + 0.6, z, 0.5)) { s.x = x; s.z = z; speed = 0.6; }
      }
      s.body.group.position.set(s.x, this.land.heightAt(s.x, s.z), s.z);
      s.body.group.rotation.y = s.yaw;
      s.body.move(dt, t + s.to, { speed, turn: 0, slope: 0, air: 0, stance: walking ? IDLE : GRAZING, quick: 2, breath: 1.8 });
    }
  }

  /** Tracks, clues, herbs and chests: what there is to find, and what lights up when you listen for it. */
  private follow(saga: Saga | undefined, t: number, eye: THREE.Vector3) {
    const trail = saga?.trail ?? [];
    const listen = air.listen.value;
    if (this.tracesOf !== trail) {
      this.tracesOf = trail;
      const mine = trail.slice(0, 260);
      mine.forEach((p, i) => this.traces.setMatrixAt(i, m1.makeRotationY(p.yaw).setPosition(p.x, p.y + 0.06, p.z)));
      fill(this.traces, mine.length);
    }
    if (trail.length) {
      // Heard more than seen: it shows through whatever is in the way, but not from far off, and it chimes along the path.
      for (let i = 0; i < this.traces.count; i++) {
        const p = trail[i];
        const near = 1 - THREE.MathUtils.smoothstep(Math.hypot(p.x - eye.x, p.z - eye.z), 26, 62);
        const run = 0.62 + 0.38 * Math.max(0, Math.sin(t * 3.4 - i * 0.55)) ** 3;
        this.traces.setColorAt(i, c1.set(PALETTE[p.hue].glow).multiplyScalar(near * run * (0.1 + listen * 1.5)));
      }
      if (this.traces.instanceColor) this.traces.instanceColor.needsUpdate = true;
    }
    let n = 0;
    const mark = (x: number, y: number, z: number, size: number, color: number, much: number) => {
      if (n >= MARKS || much < 0.02) return;
      const m = this.marks[n++];
      m.visible = true;
      m.position.set(x, y, z);
      m.scale.setScalar(size);
      m.material.color.set(color);
      m.material.opacity = much;
      m.material.depthTest = listen < 0.4;
    };
    if (saga) {
      for (const c of saga.clues) if (!c.found) mark(c.x, c.ground + c.y, c.z, 0.95 + Math.sin(t * 2.6 + c.x) * 0.2 + listen * 0.5, 0xffc46a, 1);
      if (listen > 0.02) {
        const lights: Array<[number, number, number, number, number]> = [];
        for (const h of this.land.herbs) if (!saga.picked(h.id)) lights.push([h.x, h.y + 0.35, h.z, 1, 0xffa04a]);
        for (const [id, lid] of this.works.lids) if (!saga.has(CHEST_FLAG(id))) lights.push([lid.parent!.position.x, lid.parent!.position.y + 0.6, lid.parent!.position.z, 1.6, 0xe8b84f]);
        for (const [x, y, z, s, c] of lights) {
          const d = Math.hypot(x - eye.x, z - eye.z);
          if (d < 70) mark(x, y, z, s * (1 + d * 0.02), c, listen * (1 - d / 80));
        }
      }
    }
    for (let i = n; i < MARKS; i++) this.marks[i].visible = false;
  }
}

const c1 = new THREE.Color();
const m1 = new THREE.Matrix4();
