import * as THREE from 'three';
import { type Car, wrapAngle } from './race';
import { buildScenery } from './scenery';

const LIGHT = new THREE.Vector3(26, 58, 14);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const ramp = (v: number, from: number, to: number) => THREE.MathUtils.clamp((v - from) / (to - from), 0, 1);

/** Renderer, light and camera. Drops to simpler graphics if the machine can't keep up. */
export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.3, 3000);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly sun = new THREE.DirectionalLight(0xffefcf, 2.25);
  /** ?quality=low or ?quality=high overrides the automatic choice. */
  private readonly asked = new URLSearchParams(location.search).get('quality');
  private simple = this.asked === 'low';
  private slow = 0;
  private last = performance.now();
  private readonly blur = new SpeedBlur();
  /** The chase camera's own movement, eased separately from the car's so the car can pull away from it and swing. */
  private readonly rig = { fresh: true, yaw: 0, back: 0, fov: 0, roll: 0, shake: 0 };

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
    const ratio = Math.min(devicePixelRatio, this.simple ? 1 : 2);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.blur.resize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio));
    this.sun.castShadow = !this.simple;
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** Jolts the camera, for crashes. */
  jolt(force: number) { this.rig.shake = Math.min(1, this.rig.shake + force * 0.05); }

  /** The camera behind your car. `x`, `z` and `heading` are where the car is drawn, which is smoother than where it is. */
  chase(car: Car, x: number, z: number, heading: number, dt: number) {
    const rig = this.rig;
    const speed = Math.hypot(car.vx, car.vz);
    const upright = this.camera.aspect < 1;
    const ease = (rate: number) => (rig.fresh ? 1 : 1 - Math.exp(-rate * dt));

    // Look mostly along the car's path, not its nose, so a drift shows you the side of the car.
    const forwards = car.vx * Math.cos(heading) + car.vz * Math.sin(heading) > 4;
    const slide = forwards ? wrapAngle(Math.atan2(car.vz, car.vx) - heading) : 0;
    const yaw = heading + THREE.MathUtils.clamp(slide, -1, 1) * 0.72;
    if (rig.fresh) rig.yaw = yaw;
    rig.yaw += wrapAngle(yaw - rig.yaw) * ease(9);
    // Hang back under power, close up under braking.
    rig.back += ((upright ? 7.4 : 6.1) + THREE.MathUtils.clamp(car.push * 0.07, -0.9, 0.7) + (car.boosting ? 0.9 : 0) - rig.back) * ease(3.5);
    rig.fov += ((upright ? 70 : 56) + 24 * ramp(speed, 5, 80) ** 1.4 + (car.boosting ? 9 : 0) - rig.fov) * ease(4);
    rig.roll += (THREE.MathUtils.clamp(car.pull * 0.0016, -0.04, 0.04) - rig.roll) * ease(5);
    rig.shake = Math.max(0, rig.shake - 2.2 * dt);
    rig.fresh = false;

    const rattle = calm.matches || !dt ? 0 : rig.shake * 0.22 + ramp(speed, 45, 85) * 0.022 + (car.boosting ? 0.02 : 0) + (car.onGrass ? ramp(speed, 4, 25) * 0.05 : 0);
    const shake = () => (Math.random() - 0.5) * rattle;
    const [cos, sin] = [Math.cos(rig.yaw), Math.sin(rig.yaw)];
    this.camera.position.set(x - cos * rig.back + shake(), (upright ? 3.4 : 2.3) + shake(), z - sin * rig.back + shake());
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(x + cos * 9, 0.95, z + sin * 9);
    this.camera.rotateZ(calm.matches ? 0 : rig.roll);
    this.zoom(rig.fov);
    this.light(x + cos * 18, z + sin * 18);
    this.blur.amount = calm.matches || !dt ? 0 : ramp(speed, 32, 85) * 0.07 + (car.boosting ? 0.06 : 0);
  }

  /** A fixed view, for the menu. */
  look(from: THREE.Vector3, to: THREE.Vector3, fov: number) {
    this.rig.fresh = true;
    this.blur.amount = 0;
    this.camera.position.copy(from);
    this.camera.lookAt(to);
    this.zoom(fov);
    this.light(to.x, to.z);
  }

  /** Makes the chase camera jump straight to the car instead of gliding there. */
  cut() { this.rig.fresh = true; }

  private zoom(fov: number) {
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private light(x: number, z: number) {
    this.sun.target.position.set(x, 0, z);
    this.sun.position.copy(this.sun.target.position).add(LIGHT);
  }

  render() {
    if (this.simple || this.blur.amount < 0.004) this.renderer.render(this.scene, this.camera);
    else this.blur.render(this.renderer, this.scene, this.camera);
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

/** Streaks the edges of the picture away from the middle, leaving the car sharp. */
class SpeedBlur {
  amount = 0;
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  private readonly material = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { map: { value: this.target.texture }, amount: { value: 0 } },
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D map;
      uniform float amount;
      varying vec2 at;
      void main() {
        vec2 away = at - vec2(0.5, 0.52);
        // Nothing below the middle of the screen blurs near the car.
        float edge = smoothstep(0.16, 0.62, length(away * vec2(1.0, 0.85)));
        float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        vec3 sum = vec3(0.0);
        for (int i = 0; i < 14; i++) sum += texture2D(map, at - away * amount * edge * 2.0 * (float(i) + jitter) / 14.0).rgb;
        gl_FragColor = vec4(sum / 14.0, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
  private readonly camera = new THREE.Camera();

  constructor() { this.quad.frustumCulled = false; }

  resize(width: number, height: number) { this.target.setSize(width, height); }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    this.material.uniforms.amount.value = this.amount;
    renderer.render(this.quad, this.camera);
  }
}
