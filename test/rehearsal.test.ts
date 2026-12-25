import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rehearsal } from '../src/client/rehearsal';

/** A renderer that draws nothing, but learns the way a real one does: one program for everything that's drawn alike. */
function studio(sideBySide = true) {
  const programs = new Map<string, { ready: boolean; usedTimes: number; used: number; isReady(): boolean; getUniforms(): void }>();
  const properties = new Map<unknown, { currentProgram: unknown }>();
  const renderer = {
    extensions: { has: () => sideBySide }, shadowMap: { enabled: true }, properties: { get: (m: unknown) => properties.get(m) },
    getRenderTarget: () => null, setRenderTarget: () => {},
    compile(some: THREE.Object3D) {
      some.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material;
        const key = [m.type, m.side, !!(o as THREE.InstancedMesh).isInstancedMesh, m.name].join();
        if (!programs.has(key)) programs.set(key, { ready: false, usedTimes: 1, used: 0, isReady() { return !sideBySide || this.ready; }, getUniforms() { this.used++; } });
        properties.set(m, { currentProgram: programs.get(key) });
      });
    },
  };
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const r = new Rehearsal(renderer as unknown as THREE.WebGLRenderer);
  const frame = () => { r.look(scene, () => {}); r.work(scene, camera, 1000); };
  const learned = () => { for (const p of programs.values()) p.ready = true; };
  const box = (m: THREE.Material = new THREE.MeshStandardMaterial(), shadow = false) => { const b = new THREE.Mesh(new THREE.BoxGeometry(), m); b.castShadow = shadow; scene.add(b); return b; };
  return { r, scene, frame, learned, box, programs };
}
const seen = (o: THREE.Object3D) => o.layers.mask !== 0;

describe('the rehearsal', () => {
  it('keeps something new out of sight until it can be drawn', () => {
    const { r, frame, learned, box } = studio();
    const b = box();
    b.layers.enable(5);
    const { mask } = b.layers;
    frame();
    frame();
    expect([seen(b), r.idle]).toEqual([false, false]);
    learned();
    frame();
    expect([b.layers.mask, r.idle]).toEqual([mask, true]);
  });

  it('lets on at once whoever has the same part as somebody else', () => {
    const { frame, learned, box, programs } = studio();
    box(undefined, true);
    frame();
    learned();
    frame();
    const n = programs.size;
    const late = box(undefined, true);
    frame();
    expect([seen(late), programs.size]).toEqual([true, n]);
  });

  it('learns shadows as well, and both sides of what can be seen through', () => {
    const { frame, box, programs } = studio();
    box(new THREE.MeshStandardMaterial(), true);
    box(new THREE.MeshStandardMaterial({ transparent: true, side: THREE.DoubleSide }));
    frame();
    expect([...programs.keys()].sort()).toEqual([
      `MeshDepthMaterial,${THREE.BackSide},false,`, `MeshStandardMaterial,${THREE.BackSide},false,`, `MeshStandardMaterial,${THREE.FrontSide},false,`,
    ].sort());
  });

  it('gives up waiting when it has to', () => {
    const { r, frame, box } = studio();
    const b = box();
    frame();
    r.giveUp();
    expect([seen(b), r.idle]).toEqual([true, true]);
  });

  it('looks at everything again once it has been told to forget', () => {
    const { r, frame, learned, box, programs } = studio();
    const b = box();
    frame();
    learned();
    frame();
    b.material = new THREE.MeshLambertMaterial();
    frame();
    expect(seen(b)).toBe(false);
    r.forget();
    expect(seen(b)).toBe(true);
    frame();
    expect([seen(b), programs.size]).toEqual([false, 2]);
  });

  it('reads ahead, but only where somebody is', () => {
    const { r, scene, frame, learned, programs } = studio();
    const hidden = (name: string) => { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ name })); m.visible = false; g.add(m); scene.add(g); return g; };
    hidden('here');
    hidden('elsewhere').visible = false;
    frame();
    r.readAhead(scene);
    frame();
    frame();
    learned();
    frame();
    expect([...programs.keys()].map((k) => k.split(',').pop())).toEqual(['here']);
  });

  it('finishes one thing after the other where they can\'t be learned side by side', () => {
    const { r, frame, box, programs } = studio(false);
    const b = box();
    frame();
    expect([seen(b), r.idle, [...programs.values()][0].used]).toEqual([true, true, 1]);
  });
});
