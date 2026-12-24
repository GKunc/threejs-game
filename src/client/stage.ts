import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { buildArena } from './arena';

const LEVELS = ['low', 'medium', 'high'] as const;
export type Level = (typeof LEVELS)[number];
/** The abbey floor by itself, the isles round it, or the land underneath. */
export type Where = 'abbey' | 'isles' | 'vale';

/** Renderer, scene and camera. Lowers its own quality if the machine can't keep up. */
export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(68, 1, 0.1, 900);
  level: Level = 'high';
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly arena: ReturnType<typeof buildArena>;
  private readonly fixed: boolean;
  private where: Where = 'abbey';
  /** Told when the picture gets better or worse. */
  onLevel: (level: Level) => void = () => {};
  private slow = 0;
  private settle = 3;
  private lastFrame = performance.now();

  constructor(canvas: HTMLCanvasElement, startLow: boolean) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.arena = buildArena(this.scene);

    this.composer = new EffectComposer(
      this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }),
    );
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.55, 0.82);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    // ?quality=low|medium|high turns the automatic choice off.
    const asked = new URLSearchParams(location.search).get('quality') as Level | null;
    this.fixed = asked !== null && LEVELS.includes(asked);
    this.setLevel(this.fixed ? asked! : startLow ? 'medium' : 'high');
    addEventListener('resize', () => this.resize());
  }

  private setLevel(level: Level) {
    this.level = level;
    this.arena.sun.castShadow = level !== 'low';
    this.onLevel(level);
    this.resize();
  }

  private resize() {
    const cap = this.level === 'high' ? 2 : this.level === 'medium' ? 1.25 : 1;
    const ratio = Math.min(devicePixelRatio, cap);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    // Keep a sensible sideways view on a phone held upright.
    this.camera.fov = this.camera.aspect < 1 ? 82 : 68;
    this.camera.updateProjectionMatrix();
  }

  go(where: Where, fog?: THREE.Fog) {
    this.where = where;
    this.arena.show(where !== 'vale');
    this.arena.roam(where === 'isles');
    if (fog) this.scene.fog = fog;
    this.bloom.strength = where === 'vale' ? 0.42 : 0.6;
    this.bloom.threshold = where === 'vale' ? 0.9 : 0.82;
    Object.assign(this.camera, where === 'vale' ? { near: 0.15, far: 1500 } : { near: 0.1, far: 900 });
    this.camera.updateProjectionMatrix();
  }

  /** Moves what the camera's looking at to one side, as a share of the screen, and brightens everything. With nothing, puts it all back. */
  look(x = 0, y = 0, bright = 1) {
    this.renderer.toneMappingExposure = 1.05 * bright;
    if (x || y) this.camera.setViewOffset(innerWidth, innerHeight, x * innerWidth, y * innerHeight, innerWidth, innerHeight);
    else if (this.camera.view?.enabled) this.camera.clearViewOffset();
  }

  /** Takes a picture of something with nothing behind it, to be used as a texture. */
  bake = (object: THREE.Object3D, camera: THREE.Camera, width: number, height: number) => {
    const target = new THREE.WebGLRenderTarget(width, height, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 });
    const scene = new THREE.Scene();
    scene.add(object);
    this.renderer.setClearColor(0x3c4a28, 0);
    this.renderer.setRenderTarget(target);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0x000000, 1);
    return target.texture;
  };

  /** `focus` is what the light should be sharpest around. */
  render(dt: number, t: number, focus: THREE.Vector3) {
    if (this.where !== 'vale') this.arena.update(t, this.camera.position, focus);
    if (this.level === 'low') this.renderer.render(this.scene, this.camera);
    else this.composer.render(dt);
    this.adapt();
  }

  private adapt() {
    // Real elapsed time, not the game's capped step. One long pause (a hidden tab) shouldn't count for much.
    const now = performance.now();
    const dt = Math.min((now - this.lastFrame) / 1000, 0.5);
    this.lastFrame = now;
    if (this.fixed || this.level === 'low' || document.hidden) return;
    if (this.settle > 0) { this.settle -= dt; return; }
    // Two solid seconds below about 40 frames a second means it's time to ease off.
    this.slow = dt > 0.025 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    if (this.slow > 2) {
      this.slow = 0;
      this.settle = 2;
      this.setLevel(this.level === 'high' ? 'medium' : 'low');
    }
  }
}
