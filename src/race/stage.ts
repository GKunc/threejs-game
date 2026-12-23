import * as THREE from 'three';
import { buildScenery } from './scenery';

const LIGHT = new THREE.Vector3(26, 58, 14);

/** Renderer, light and camera. Drops to simpler graphics if the machine can't keep up. */
export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.3, 2000);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly sun = new THREE.DirectionalLight(0xffefcf, 2.25);
  /** ?quality=low or ?quality=high overrides the automatic choice. */
  private readonly asked = new URLSearchParams(location.search).get('quality');
  private simple = this.asked === 'low';
  private slow = 0;
  private last = performance.now();
  private readonly heading = { value: 0, set: false };

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -46, right: 46, top: 46, bottom: -46, near: 1, far: 140 });
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.bias = -0.0004;
    // A cool light from inland keeps the shaded sides of things from going muddy.
    const fill = new THREE.DirectionalLight(0xe2e2ff, 1.35);
    fill.position.set(-30, 12, -40);
    this.scene.add(this.sun, this.sun.target, fill, new THREE.HemisphereLight(0xfff3dc, 0xc8b7a6, 1.45));
    buildScenery(this.scene);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  private resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.simple ? 1 : 2));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.sun.castShadow = !this.simple;
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** The camera behind your car. It swings round a little late, which is what makes a slide visible. */
  chase(x: number, z: number, heading: number, speed: number, dt: number) {
    if (!this.heading.set) this.heading.value = heading;
    this.heading.set = true;
    const off = heading - this.heading.value;
    this.heading.value += (off - Math.PI * 2 * Math.round(off / (Math.PI * 2))) * (1 - Math.exp(-7 * dt));
    const upright = this.camera.aspect < 1;
    const [cos, sin] = [Math.cos(this.heading.value), Math.sin(this.heading.value)];
    const back = upright ? 7.6 : 6.4;
    this.camera.position.set(x - cos * back, upright ? 3.6 : 2.55, z - sin * back);
    this.camera.lookAt(x + cos * 8, 0.9, z + sin * 8);
    this.zoom((upright ? 72 : 58) + Math.min(speed, 55) * 0.3);
    this.light(x + cos * 18, z + sin * 18);
  }

  /** A fixed view, for the menu. */
  look(from: THREE.Vector3, to: THREE.Vector3, fov: number) {
    this.heading.set = false;
    this.camera.position.copy(from);
    this.camera.lookAt(to);
    this.zoom(fov);
    this.light(to.x, to.z);
  }

  private zoom(fov: number) {
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private light(x: number, z: number) {
    this.sun.target.position.set(x, 0, z);
    this.sun.position.copy(this.sun.target.position).add(LIGHT);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
    const now = performance.now();
    const dt = Math.min((now - this.last) / 1000, 0.25);
    this.last = now;
    if (this.asked || this.simple || document.hidden) return;
    // Two solid seconds below about 40 frames a second means it's time to ease off.
    this.slow = dt > 0.025 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    if (this.slow > 2) {
      this.simple = true;
      this.resize();
    }
  }
}
