import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { buildArena } from './arena';
import { type Cascades, Mirror, airy, changeTheAir } from './atmosphere';
import { CRAFT, Lens } from './lens';
import { store } from './store';
import { drawSkins } from './surface';

changeTheAir();

export const LEVELS = ['low', 'medium', 'high', 'ultra'] as const;
export type Level = (typeof LEVELS)[number];
export const isLevel = (s: string | null): s is Level => LEVELS.includes(s as Level);
/** The levels whose picture goes through the lens. */
export const rich = (level: Level) => level === 'high' || level === 'ultra';
/** The abbey floor by itself, the isles round it, or the land underneath. */
export type Where = 'abbey' | 'isles' | 'vale';
/** What the lens has to know about a place: its sun, and how far its water goes. */
export interface Outdoors { fog: THREE.Fog; sun: Cascades; water: number; ripples: THREE.Texture }

/** The most pixels each level draws, however big the window is. */
const PIXELS: Record<Level, number> = { low: 1.3e6, medium: 3.2e6, high: 2.4e6, ultra: 3.9e6 };
const SHARPEST: Record<Level, number> = { low: 1, medium: 1.25, high: 1.5, ultra: 2 };
/** Before giving up on a level, it's drawn a little coarser. */
const SHARES = [1, 0.8, 0.66];

/** Renderer, scene and camera. Lowers its own quality if the machine can't keep up. */
export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(68, 1, 0.1, 900);
  level: Level = 'high';
  /** The level somebody asked for, or nothing if it's up to us. */
  picked: Level | null;
  /** How far away the thing is that everybody's looking at. What's behind it goes out of focus. 0 for no such thing. */
  subject = 0;
  /** How much narrower the view is then: 1 for not at all. */
  close = 1;
  private field = 68;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly lens: Lens;
  private readonly mirror = new Mirror();
  private readonly arena: ReturnType<typeof buildArena>;
  private where: Where = 'abbey';
  private outdoors?: Outdoors;
  /** Told when the picture gets better or worse. */
  onLevel: (level: Level) => void = () => {};
  private bright = 1;
  private soft = 0;
  private share = 0;
  private slow = 0;
  private settle = 4;
  private lastFrame = performance.now();

  constructor(canvas: HTMLCanvasElement, small: boolean) {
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
    this.lens = new Lens(this.renderer);

    // ?quality=low|medium|high|ultra beats what was picked in the menu.
    const asked = new URLSearchParams(location.search).get('quality');
    const kept = store.get('picture');
    this.picked = isLevel(asked) ? asked : isLevel(kept) ? kept : null;
    this.setLevel(this.picked ?? this.guess(small));
    addEventListener('resize', () => this.resize());
  }

  /** What this machine is likely to manage: what it managed last time, or else going by the name of its graphics card. */
  private guess(small: boolean): Level {
    const known = store.get('managed');
    if (isLevel(known)) return known;
    if (small) return 'medium';
    const { card } = this;
    if (this.slowly) return 'low';
    if (/RTX|RX ?[5-9]\d{3}|Arc\W+[AB]\d{3}|Apple M\d+ (Pro|Max|Ultra)|Apple M[3-9]/i.test(card)) return 'ultra';
    if (/Intel|Mali|Adreno|PowerVR|HD Graphics/i.test(card)) return 'medium';
    return 'high';
  }

  private get card() {
    const gl = this.renderer.getContext();
    const names = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  }
  /** Whether there's no graphics card at all, only a program pretending to be one. */
  get slowly() { return /swiftshader|llvmpipe|software|basic render/i.test(this.card); }

  /** A level to stay at, or nothing to go by how fast the machine is. */
  pick(level: Level | null) {
    this.picked = level;
    store.set('picture', level ?? 'auto');
    this.share = 0;
    this.slow = 0;
    this.settle = 4;
    if (!level) store.set('managed', '');
    this.setLevel(level ?? this.guess(false));
  }

  private setLevel(level: Level) {
    this.level = level;
    airy.rich = rich(level) ? 1 : 0;
    airy.beams = 0;
    this.scene.environment = rich(level) ? this.mirror.texture : null;
    this.scene.environmentIntensity = 0.8;
    if (rich(level)) {
      this.lens.fit(CRAFT[level as 'high' | 'ultra']);
      drawSkins(this.renderer, level === 'ultra' && !this.slowly ? 1024 : 512);
    }
    this.arena.quality(level !== 'low', rich(level));
    this.onLevel(level);
    this.resize();
  }

  private resize() {
    const { level } = this;
    const ratio = Math.min(devicePixelRatio, SHARPEST[level], Math.sqrt(PIXELS[level] / (innerWidth * innerHeight))) * SHARES[this.share];
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    // Whichever way of drawing isn't in use shouldn't hold on to any memory.
    const lens = rich(level);
    this.composer.setPixelRatio(lens || level === 'low' ? 0.01 : ratio);
    this.composer.setSize(innerWidth, innerHeight);
    this.lens.size(lens ? innerWidth * ratio : 2, lens ? innerHeight * ratio : 2);
    this.camera.aspect = innerWidth / innerHeight;
    // Keep a sensible sideways view on a phone held upright.
    this.field = this.camera.aspect < 1 ? 82 : 68;
    this.camera.fov = this.field * this.zoomed;
    this.camera.updateProjectionMatrix();
  }

  /** A longer lens for faces, so that they fill the picture without anybody standing on anybody's toes. */
  private get zoomed() { return 1 + (this.close - 1) * this.soft * this.soft * (3 - 2 * this.soft); }

  go(where: Where, outdoors?: Outdoors) {
    this.where = where;
    this.outdoors = outdoors;
    this.arena.show(where !== 'vale');
    this.arena.roam(where === 'isles');
    if (outdoors) this.scene.fog = outdoors.fog;
    this.bloom.strength = where === 'vale' ? 0.42 : 0.6;
    this.bloom.threshold = where === 'vale' ? 0.9 : 0.82;
    Object.assign(this.camera, where === 'vale' ? { near: 0.15, far: 1500 } : { near: 0.1, far: 900 });
    this.camera.updateProjectionMatrix();
  }

  /** Moves what the camera's looking at to one side, as a share of the screen, and brightens everything. With nothing, puts it all back. */
  look(x = 0, y = 0, bright = 1) {
    this.bright = bright;
    this.renderer.toneMappingExposure = 1.05 * bright;
    if (x || y) this.camera.setViewOffset(innerWidth, innerHeight, x * innerWidth, y * innerHeight, innerWidth, innerHeight);
    else if (this.camera.view?.enabled) this.camera.clearViewOffset();
  }

  /** Takes a picture of something with nothing behind it, to be used as a texture. */
  bake = (object: THREE.Object3D, camera: THREE.Camera, width: number, height: number) => {
    const target = new THREE.WebGLRenderTarget(width, height, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 });
    const scene = new THREE.Scene();
    scene.add(object);
    this.renderer.setClearColor(0x000000, 0);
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
    this.soft += ((this.subject > 0 ? 1 : 0) - this.soft) * (1 - Math.exp(-5 * dt));
    if (this.soft < 0.002 && !this.subject) this.soft = 0;
    airy.fill = this.soft * 0.5;
    const fov = this.field * this.zoomed;
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    if (this.level === 'low') this.renderer.render(this.scene, this.camera);
    else if (rich(this.level)) {
      this.mirror.update(this.renderer);
      const o = this.outdoors;
      this.lens.render(this.scene, this.camera, o?.sun ?? this.arena.sun, {
        dt, time: t, bright: this.bright * (o ? 0.92 : 1.05), water: o?.water ?? 0, ripples: o?.ripples ?? null, soft: this.soft, focus: Math.max(1, this.subject), bloom: o ? 0.055 + airy.night * 0.05 : 0.075,
      });
    } else this.composer.render(dt);
    this.adapt();
  }

  private adapt() {
    // Real elapsed time, not the game's capped step. One long pause (a hidden tab) shouldn't count for much.
    const now = performance.now();
    const dt = Math.min((now - this.lastFrame) / 1000, 0.5);
    this.lastFrame = now;
    if (this.picked || this.level === 'low' || document.hidden) return;
    if (this.settle > 0) { this.settle -= dt; return; }
    // Two solid seconds below about 40 frames a second means it's time to ease off.
    this.slow = dt > 0.025 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    if (this.slow > 2) {
      this.slow = 0;
      this.settle = 2;
      if (rich(this.level) && this.share < SHARES.length - 1 && dt < 0.06) {
        this.share++;
        this.resize();
        return;
      }
      this.share = 0;
      const next = LEVELS[LEVELS.indexOf(this.level) - 1];
      store.set('managed', next);
      this.setLevel(next);
    }
  }
}
