import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { buildArena } from './arena';

const LEVELS = ['low', 'medium', 'high'] as const;
type Level = (typeof LEVELS)[number];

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

  /** Whether there's a world out there, or only the abbey floor. */
  roam(on: boolean) { this.arena.roam(on); }

  /** `focus` is what the light should be sharpest around. */
  render(dt: number, t: number, focus: THREE.Vector3) {
    this.arena.update(t, this.camera.position, focus);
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
