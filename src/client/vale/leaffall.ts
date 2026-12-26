import * as THREE from 'three';
import { seeded } from '../../solo/isles';
import { air } from './air';

/** The space round your head that leaves come down through. When one leaves it on one side it comes back on the other. */
const BOX = [34, 11, 34] as const;

export interface Falling {
  /** The shader that knows how high the ground is, how much grows there, and what it reads. Without it the leaves come down onto a round floor. */
  land?: { glsl: string; maps: Record<string, THREE.IUniform> };
  /** How far out that floor goes. */
  floor?: number;
  count?: number;
}

/** Leaves, letting go one at a time and taking their time about it. */
export class Leaffall {
  readonly mesh: THREE.Mesh;
  private readonly all: number;

  constructor({ land, floor = 0, count = 420 }: Falling) {
    this.all = count;
    const rnd = seeded(604);
    const g = new THREE.InstancedBufferGeometry();
    // Folded along the middle, like the ones on the ground.
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -1, -0.7, 0.32, 0.05, 0, 0.12, 1.1, 0, 0, -1, 0, 0.12, 1.1, 0.7, 0.32, 0.05], 3));
    const seat = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seat.set([rnd() * BOX[0], rnd() * BOX[1], rnd() * BOX[2], rnd()], i * 4);
    g.setAttribute('seat', new THREE.InstancedBufferAttribute(seat, 4));
    const box = `vec3(${BOX.map((n) => n.toFixed(1)).join()})`;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { ...land?.maps, time: air.time, wind: air.wind, eye: air.eye, sunAt: air.sun, glow: air.glow, mid: air.mid, night: air.night, wet: air.wet },
      vertexShader: `${land?.glsl ?? ''}
        attribute vec4 seat; uniform float time, wind, wet; uniform vec3 eye; varying vec3 tone; varying vec3 n; varying vec3 w;
        void main(){
          float k = seat.w, slow = 0.55 + k * 0.5;
          vec3 box = ${box};
          // Where it would be with nothing in the way: down, along with the wind, and round and round.
          vec3 p = seat.xyz + vec3(time * 0.9 * wind + sin(time * 0.9 + k * 40.0) * 0.7, -time * slow, time * 0.35 * wind + cos(time * 0.7 + k * 31.0) * 0.7);
          p.xz = mod(p.xz - eye.xz + box.xz * 0.5, box.xz) - box.xz * 0.5 + eye.xz;
          ${land ? 'float ground = heightAt(p.xz); float here = smoothstep(0.01, 0.2, textureLod(cover, mapped(p.xz), 0.0).g) * 0.88 + 0.12;'
    : `float ground = 0.0; float here = 0.4 * step(length(p.xz), ${floor.toFixed(1)});`}
          p.y = ground + mod(p.y, box.y);
          float size = (0.05 + k * 0.035) * step(fract(k * 71.3), here) * smoothstep(box.x * 0.5, box.x * 0.38, distance(p.xz, eye.xz)) * smoothstep(0.02, 0.25, p.y - ground) * smoothstep(box.y, box.y - 1.5, p.y - ground) * (1.0 - wet * 0.5);
          float a = time * (1.4 + k) + k * 50.0, b = time * (0.8 + fract(k * 9.0)) + k * 90.0;
          mat3 spin = mat3(cos(a), 0.0, -sin(a), 0.0, 1.0, 0.0, sin(a), 0.0, cos(a)) * mat3(1.0, 0.0, 0.0, 0.0, cos(b), sin(b), 0.0, -sin(b), cos(b));
          w = p + spin * position * size;
          n = spin * vec3(0.0, 1.0, 0.0);
          float t = fract(k * 13.7);
          tone = t < 0.5 ? vec3(0.86, 0.50, 0.055) : t < 0.8 ? vec3(0.72, 0.24, 0.025) : vec3(0.52, 0.055, 0.02);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: `varying vec3 tone; varying vec3 n; varying vec3 w; uniform vec3 sunAt, glow, mid; uniform float night, wet;
        void main(){
          // Lit from one side and shining through from the other.
          float lit = abs(dot(normalize(n), sunAt)), through = pow(max(dot(normalize(w - cameraPosition), sunAt), 0.0), 4.0);
          vec3 c = tone * (mid * 0.75 + 0.05 + glow * (0.35 + lit * 1.2 + through * 2.2) * (1.0 - night * 0.8) * (1.0 - wet * 0.6));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
  }

  /** How many of them there are, 0 to 1. */
  thin(share: number) { (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(this.all * share); }
}
