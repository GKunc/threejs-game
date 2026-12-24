import * as THREE from 'three';
import type { PlayerState } from '../shared/player';
import type { Status } from '../solo/scenario';

const DAWN = 0xf3a987;
const glow = (opacity: number, map: THREE.Texture | null = null) => new THREE.MeshBasicMaterial({
  color: DAWN, map, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});

/** Help drawn into the world: the light to walk to, and the ring that closes when a blow is coming. */
export class Guides {
  private readonly beam = new THREE.Group();
  private readonly ring = new THREE.Group();
  private readonly closing: THREE.Mesh;
  private readonly ground: THREE.Mesh;
  private readonly fan: THREE.Mesh;
  private readonly lane: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 7, 32, 1, true).translate(0, 3.5, 0), glow(0.22, fadeUp()));
    const edge = new THREE.Mesh(new THREE.RingGeometry(0.93, 1.03, 48).rotateX(-Math.PI / 2).translate(0, 0.04, 0), glow(0.7));
    this.beam.add(shaft, edge);

    // Always faces the camera and shows through people, so it reads the same from any side.
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.535, 48), glow(0.95));
    this.closing = new THREE.Mesh(new THREE.RingGeometry(0.985, 1.015, 64), glow(0.95));
    for (const m of [rim, this.closing]) {
      (m.material as THREE.Material).depthTest = false;
      m.renderOrder = 5;
    }
    this.ring.add(rim, this.closing);
    this.ground = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64).rotateX(-Math.PI / 2), glow(0.4));
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), glow(0.13));
    this.ground.add(floor);
    const flat = (g: THREE.BufferGeometry, k: number) => new THREE.Mesh(g.rotateX(-Math.PI / 2), glow(k));
    const arc = 1.15;
    this.fan = flat(new THREE.RingGeometry(0.965, 1, 32, 1, Math.PI / 2 - arc, arc * 2), 0.5);
    this.fan.add(flat(new THREE.CircleGeometry(1, 32, Math.PI / 2 - arc, arc * 2), 0.16));
    this.lane = flat(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), 0.15);
    for (const s of [-1, 1]) this.lane.add(flat(new THREE.PlaneGeometry(0.05, 1).translate(s * 0.475, 0.5, 0), 0.5));
    scene.add(this.beam, this.ring, this.ground, this.fan, this.lane);
    this.update(undefined, [], new THREE.Camera(), 0);
  }

  update(status: Status | undefined, players: PlayerState[], camera: THREE.Camera, t: number) {
    const m = status?.marker;
    this.beam.visible = !!m;
    if (m) {
      this.beam.position.set(m.x, m.y, m.z);
      this.beam.scale.set(m.r, 1 + Math.sin(t * 2.2) * 0.05, m.r);
    }
    const cue = status?.cue;
    const who = cue && players.find((p) => p.id === cue.by);
    this.ring.visible = !!who;
    this.ground.visible = !!who && cue?.reach !== undefined && !cue.fan;
    this.fan.visible = !!who && !!cue?.fan;
    this.lane.visible = !!who && !!cue?.lane;
    if (!who || !cue) return;
    this.ring.position.set(who.x, who.y + (cue.up ?? 1.15), who.z);
    this.ring.quaternion.copy(camera.quaternion);
    this.closing.scale.setScalar(0.52 + cue.left * 1.5);
    for (const m of [this.ground, this.fan, this.lane]) {
      m.position.set(who.x, who.y + 0.05, who.z);
      m.rotation.y = who.yaw;
    }
    const r = cue.reach ?? 1;
    this.ground.scale.set(r, 1, r);
    this.fan.scale.set(r, 1, r);
    if (cue.lane) this.lane.scale.set(cue.lane.half * 2, 1, cue.lane.long);
  }
}

/** Bright at the floor, gone at the top. */
function fadeUp() {
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 64;
  const g = c.getContext('2d')!;
  const fade = g.createLinearGradient(0, 0, 0, 64);
  fade.addColorStop(0, 'rgba(255,255,255,0)');
  fade.addColorStop(1, 'rgba(255,255,255,0.75)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 1, 64);
  return new THREE.CanvasTexture(c);
}
