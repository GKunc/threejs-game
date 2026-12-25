import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/*
 * A graphics card has to learn how to draw anything it hasn't drawn before, and if it's told to draw it straight away, everything
 * stops until it has. So whatever is new waits in the wings while the card learns its part, and the show goes on without it.
 * That's a few frames as a rule, and none at all if somebody else has the same part already.
 */

type Program = { isReady(): boolean; getUniforms(): unknown; usedTimes: number };
/** Three writes different programs for the scene, for its shadows, and for a pass that has nothing to do with either. */
const enum Where { Scene, Shade, Pass }
/** One way of drawing one material. */
interface Part {
  material: THREE.Material;
  side: THREE.Side;
  /** Something that's drawn this way, until it's been handed over. */
  by?: THREE.Object3D;
  /** What it's a part of, and whether it goes straight to the screen. */
  where: Where; screen: boolean;
  /** Whether it'll be wanted again. */
  often: boolean;
  known: boolean;
}

/** Which side throws a shadow, if the material doesn't say. The same as in three. */
const SHADOW_SIDE: Record<number, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
/** What a pass is drawn on, and where nothing else is. */
const SHEET = (new FullScreenQuad() as unknown as { _mesh: THREE.Mesh })._mesh;
const NOWHERE = new THREE.Scene();

/** Whatever about a thing makes three write another program for it. */
function kindOf(o: THREE.Object3D) {
  const { geometry, isPoints } = o as THREE.Mesh & { isPoints?: boolean };
  const { isInstancedMesh, instanceColor } = o as THREE.InstancedMesh;
  const { color, tangent, normal } = geometry.attributes;
  return +!!isInstancedMesh | +!!instanceColor << 1 | +!!(o as THREE.SkinnedMesh).isSkinnedMesh << 2 | +!!isPoints << 3 | +(color?.itemSize === 4) << 4 | +!!tangent << 5 | +!!geometry.morphAttributes.position << 6 | +!!normal << 7;
}

export class Rehearsal {
  private parts = new WeakMap<THREE.Material, Map<number, Part>>();
  /** Everything that has been looked at, and what it was made of then. */
  private seen = new WeakMap<THREE.Object3D, THREE.Material | THREE.Material[]>();
  private readonly queue: Part[] = [];
  private readonly learning: Array<{ part: Part; program: Program }> = [];
  private readonly wings = new Map<THREE.Object3D, { mask: number; parts: Part[] }>();
  /** Stand-ins for the one material three draws every shadow with, which it keeps to itself. */
  private readonly shades = new Map<string, THREE.MeshDepthMaterial>();
  private readonly kept = new Set<Program>();
  private readonly paper = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  /** Whether the card learns many things side by side, and says when it's done. If not, one thing at a time is all there's any use in asking of it. */
  private readonly many: boolean;
  /** Things nobody can see yet, for when there's nothing better to do. */
  private spare: THREE.Object3D[] = [];

  /** `screen` is for whatever is drawn straight to the screen, and not to a picture first. */
  constructor(private readonly renderer: THREE.WebGLRenderer, public screen = false) {
    this.many = renderer.extensions.has('KHR_parallel_shader_compile');
  }

  /** Whether there's nothing left to learn. */
  get idle() { return !this.queue.length && !this.learning.length; }

  /** Looks for anything new. `each` gets everything that can be seen, new or not. */
  look(scene: THREE.Scene, each: (o: THREE.Object3D) => void) {
    scene.traverseVisible((o) => {
      each(o);
      const { material } = o as THREE.Mesh;
      if (!material || this.wings.has(o) || this.seen.get(o) === material) return;
      this.seen.set(o, material);
      const parts = this.partsOf(o);
      if (parts.every((p) => p.known)) return;
      this.wings.set(o, { mask: o.layers.mask, parts });
      o.layers.mask = 0;
    });
  }

  /** Something that isn't in the scene, like a pass of the lens. `often` is for whatever is drawn more than once. */
  pass(material: THREE.Material, { screen = false, often = true } = {}) { return this.part(SHEET, material, material.side, Where.Pass, screen, often); }

  /** Learns for so many milliseconds, and lets on whoever knows their part by now. */
  work(scene: THREE.Scene, camera: THREE.Camera, ms: number) {
    const { renderer, queue, learning } = this;
    const until = performance.now() + ms;
    if (this.idle) while (this.spare.length && !queue.length && performance.now() < until) {
      const o = this.spare.pop()!;
      if ((o as THREE.Mesh).material) this.partsOf(o);
    }
    if (queue.length) {
      const before = renderer.getRenderTarget();
      while (queue.length && performance.now() <= until) this.compile(scene, camera, until);
      renderer.setRenderTarget(before);
    }
    for (let i = 0; i < learning.length && performance.now() <= until;) {
      const { part, program } = learning[i];
      if (!program.isReady()) { i++; continue; }
      learning.splice(i, 1);
      // The first time takes three a moment as well.
      program.getUniforms();
      part.known = true;
    }
    this.letOn();
  }

  /** It's taking too long. Whatever isn't ready learns as it goes. */
  giveUp() {
    for (const p of [...this.queue, ...this.learning.map((l) => l.part)]) p.known = true;
    this.queue.length = this.learning.length = 0;
    this.letOn();
  }

  /** Everything is drawn another way from now on. */
  forget() {
    this.seen = new WeakMap();
    this.giveUp();
    this.parts = new WeakMap();
  }

  /** What's there but can't be seen yet: it can be learned in peace. Whole places that are out of sight can wait until somebody goes there. */
  readAhead(scene: THREE.Scene) {
    this.spare = [];
    for (const place of scene.children) if (place.visible) place.traverse((o) => { if (!this.seen.has(o)) this.spare.push(o); });
  }

  private letOn() {
    for (const [o, { mask, parts }] of this.wings) {
      if (!parts.every((p) => p.known)) continue;
      o.layers.mask = mask;
      this.wings.delete(o);
    }
  }

  private part(by: THREE.Object3D, material: THREE.Material, side: THREE.Side, where: Where, screen: boolean, often = true): Part {
    let all = this.parts.get(material);
    if (!all) this.parts.set(material, all = new Map());
    const key = kindOf(by) << 5 | side << 3 | where << 1 | +screen;
    let part = all.get(key);
    if (!part) {
      all.set(key, part = { material, side, by, where, screen, often, known: false });
      this.queue.push(part);
    }
    return part;
  }

  /** Every way something is drawn: itself, from both sides one after the other if it has to be, its shadow, and whatever it needs first. */
  private partsOf(o: THREE.Object3D) {
    const { screen } = this;
    const parts: Part[] = [];
    for (const m of [(o as THREE.Mesh).material].flat()) {
      const twice = m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass;
      for (const side of twice ? [THREE.BackSide, THREE.FrontSide] : [m.side]) parts.push(this.part(o, m, side, Where.Scene, screen));
      if (o.castShadow && this.renderer.shadowMap.enabled) parts.push(this.part(o, this.shadeOf(o, m), m.shadowSide ?? SHADOW_SIDE[m.side], Where.Shade, false));
    }
    for (const m of (o.userData.passes ?? []) as THREE.Material[]) parts.push(this.pass(m));
    return parts;
  }

  private shadeOf(o: THREE.Object3D, m: THREE.Material) {
    const { map = null, alphaMap = null, displacementMap = null } = m as THREE.MeshStandardMaterial;
    // Three only looks at these if there's something to cut out.
    const cut = m.alphaToCoverage ? 0.5 : m.alphaTest;
    const own = o.customDepthMaterial as THREE.MeshDepthMaterial | undefined;
    if (own) return Object.assign(own, { map, alphaMap, alphaTest: cut });
    const key = [!!map, !!alphaMap, cut > 0, !!displacementMap].join();
    let shade = this.shades.get(key);
    if (!shade) this.shades.set(key, shade = Object.assign(new THREE.MeshDepthMaterial(), { map, alphaMap, displacementMap, alphaTest: cut }));
    return shade;
  }

  /** Hands over as many parts of the same sort as there's time for. The card learns them side by side, if it can. */
  private compile(scene: THREE.Scene, camera: THREE.Camera, until: number) {
    const { renderer, queue } = this;
    const { where, screen } = queue[0];
    renderer.setRenderTarget(screen ? null : this.paper);
    const next = (learn: (o: THREE.Object3D) => void) => {
      do {
        const part = queue.shift()!;
        const { material, by } = part;
        const { side } = material;
        material.side = part.side;
        learn(Object.create(by!, { material: { value: material } }) as THREE.Object3D);
        material.side = side;
        part.by = undefined;
        const program = (renderer.properties.get(material) as { currentProgram: Program }).currentProgram;
        // Whoever has it last takes it along when they go. This way the next one needn't learn it again.
        if (part.often && !this.kept.has(program)) { this.kept.add(program); program.usedTimes++; }
        if (this.many) { this.learning.push({ part, program }); continue; }
        program.getUniforms();
        part.known = true;
      } while (queue.length && queue[0].where === where && queue[0].screen === screen && performance.now() < until);
    };
    // There's no fog in a shadow, but as many lamps as anywhere.
    const place = where === Where.Pass ? NOWHERE : where === Where.Shade ? Object.create(scene, { fog: { value: null }, environment: { value: null } }) as THREE.Scene : scene;
    renderer.compile({ traverse: next, traverseVisible() {} } as unknown as THREE.Object3D, camera, place);
  }
}
