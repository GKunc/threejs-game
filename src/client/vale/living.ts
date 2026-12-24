import * as THREE from 'three';
import { seeded } from '../../solo/isles';
import type { Vale } from '../../vale/land';
import { air } from './air';

const FINISH = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const uniforms = () => ({ time: air.time, night: air.night, lamps: air.lamps, wet: air.wet, wind: air.wind, eye: air.eye, low: air.low, mid: air.mid, glow: air.glow });

/** A quad for each of these places that always faces you. */
function sprites(places: Array<[x: number, y: number, z: number, size: number, more: number]>, vertex: string, fragment: string, extra: THREE.ShaderMaterialParameters = {}) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(places.flatMap(([x, y, z, s]) => [x, y, z, s])), 4));
  g.setAttribute('more', new THREE.InstancedBufferAttribute(new Float32Array(places.map((p) => p[4])), 1));
  g.instanceCount = places.length;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: uniforms(),
    vertexShader: `attribute vec4 spot; attribute float more; varying vec2 q; varying float k; varying float m; uniform float time, night, lamps, wet, wind; uniform vec3 eye;
      void main(){ q = position.xy; m = more; ${vertex} }`,
    fragmentShader: `varying vec2 q; varying float k; varying float m; uniform float time, night, lamps, wet; uniform vec3 low, mid, glow;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main(){ ${fragment} ${FINISH} }`,
    ...extra,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

/** The small things that move by themselves: fire, smoke, lamplight, fireflies and birds. */
export class Living {
  readonly root = new THREE.Group();
  private readonly halos: THREE.Mesh;

  constructor(private readonly land: Vale, fires: Array<{ x: number; y: number; z: number; s: number }>, smoke: Array<{ x: number; y: number; z: number; s: number }>) {
    const rnd = seeded(808);
    const flames = sprites(fires.flatMap((f) => [0, 1, 2].map((i) => [f.x + (i - 1) * 0.16 * f.s, f.y, f.z + (i % 2) * 0.12, f.s * (0.62 + (i % 2) * 0.24), i * 3.7 + f.x] as [number, number, number, number, number])), `
        vec3 up = vec3(0.0, 1.0, 0.0);
        vec3 side = normalize(cross(up, cameraPosition - spot.xyz));
        vec3 p = spot.xyz + side * q.x * spot.w * 0.62 + up * (q.y + 0.92) * spot.w * 0.95;
        k = 1.0; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);`, `
        float y = q.y * 0.5 + 0.5;
        float n = noise(vec2(q.x * 2.4 + m, y * 2.2 - time * 2.6)) + 0.5 * noise(vec2(q.x * 5.0 - m, y * 4.6 - time * 4.1));
        float body = 1.0 - abs(q.x) / (0.12 + 0.85 * (1.0 - y) * smoothstep(-0.05, 0.22, y));
        float f = smoothstep(0.35, 1.0, body * 0.75 + n * 0.55 - y * 0.55);
        vec3 c = mix(vec3(1.0, 0.22, 0.03), vec3(1.0, 0.75, 0.25), f);
        gl_FragColor = vec4(c * f * 2.2, f);`, { blending: THREE.AdditiveBlending });
    const puffs = sprites(smoke.flatMap((s) => Array.from({ length: 7 }, (_, i) => [s.x, s.y, s.z, s.s, i / 7 + (s.x % 1)] as [number, number, number, number, number])), `
        float a = fract(more + time * 0.085);
        vec3 p = spot.xyz + vec3(a * a * 5.0 * wind, a * 7.5, a * 2.0) * spot.w + vec3(sin(more * 40.0 + time * 0.6), 0.0, cos(more * 31.0 + time * 0.5)) * a * 0.55;
        float size = (0.32 + a * 1.75) * spot.w;
        vec4 at = viewMatrix * vec4(p, 1.0);
        at.xy += q * size;
        k = smoothstep(0.0, 0.12, a) * (1.0 - a) * (1.0 - wet * 0.4) * smoothstep(260.0, 160.0, distance(spot.xyz, cameraPosition));
        gl_Position = projectionMatrix * at;`, `
        float d = length(q);
        float n = noise(q * 2.3 + m * 17.0 + time * 0.13);
        float a = smoothstep(1.0, 0.15, d + n * 0.45) * k * 0.4;
        gl_FragColor = vec4(mix(mid, low, 0.5) * 0.85 + glow * 0.07 * (1.0 - night), a);`);
    // Lamplight in the air. The village ones go out together; the others are ordinary oil.
    const halos = sprites(land.lamps.map((l) => [l.x, l.y, l.z, l.id ? 0 : 1, l.village ? 1 : 0]), `
        float on = mix(1.0, lamps, more) * night;
        vec4 at = viewMatrix * vec4(spot.xyz, 1.0);
        float far = -at.z;
        at.xy += q * (1.35 + far * 0.012);
        at.z += 0.5;
        k = on * spot.w * (0.94 + 0.06 * sin(time * 7.0 + spot.x * 3.0)) * smoothstep(620.0, 200.0, far);
        gl_Position = projectionMatrix * at;`, `
        float d = length(q);
        float a = pow(max(0.0, 1.0 - d), 2.4) * 0.62 + pow(max(0.0, 1.0 - d * 3.2), 2.0) * 0.8;
        gl_FragColor = vec4(vec3(1.0, 0.68, 0.32) * a * k, a);`, { blending: THREE.AdditiveBlending });
    this.halos = halos;
    const swarm = sprites(Array.from({ length: 150 }, () => [rnd() * 60, rnd() * 3.4, rnd() * 60, 0.05 + rnd() * 0.05, rnd() * 10]), `
        vec3 box = vec3(60.0, 3.4, 60.0);
        vec3 p = spot.xyz + vec3(sin(time * 0.31 + more), sin(time * 0.5 + more * 2.0) * 0.4, cos(time * 0.27 + more * 3.0)) * 1.6;
        p.xz = mod(p.xz - eye.xz + 30.0, box.xz) - 30.0 + eye.xz;
        p.y += eye.y - 2.6;
        vec4 at = viewMatrix * vec4(p, 1.0);
        k = night * (1.0 - wet) * pow(max(0.0, sin(time * 0.9 + more * 9.0)), 3.0) * smoothstep(30.0, 22.0, distance(p.xz, eye.xz));
        at.xy += q * spot.w * 2.0;
        gl_Position = projectionMatrix * at;`, `
        float a = pow(max(0.0, 1.0 - length(q)), 1.8);
        gl_FragColor = vec4(vec3(0.75, 1.0, 0.42) * a * k * 1.6, a * k);`, { blending: THREE.AdditiveBlending });
    swarm.renderOrder = 4;
    halos.renderOrder = 3;
    flames.renderOrder = 3;
    puffs.renderOrder = 4;
    this.root.add(flames, puffs, halos, swarm, this.birds());
  }

  /** Rooks, mostly round the hall and the chapel, a few wherever you are. */
  private birds() {
    const rnd = seeded(61);
    const n = 46;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 1, 0.1, 0.1, 0, 0, 0.35, 0, 0, -0.5, 0, 0, 0.35, -1, 0.1, 0.1], 3));
    const ring = new Float32Array(n * 4);
    const home = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = i < 16 ? [37, 26, 56] : i < 30 ? [-226, 20, 146] : i < 38 ? [250, 24, -294] : [0, 34, 0];
      home.set([x, y + rnd() * 12, z], i * 3);
      ring.set([9 + rnd() * 22, rnd() * 6.28, 0.16 + rnd() * 0.14, i < 38 ? 0 : 1], i * 4);
    }
    g.setAttribute('home', new THREE.InstancedBufferAttribute(home, 3));
    g.setAttribute('ring', new THREE.InstancedBufferAttribute(ring, 4));
    g.instanceCount = n;
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: true, uniforms: uniforms(),
      vertexShader: `attribute vec3 home; attribute vec4 ring; uniform float time; uniform vec3 eye; varying float far;
        void main(){
          float a = ring.y + time * ring.z;
          vec3 c = home + vec3(eye.x, max(eye.y, 0.0), eye.z) * ring.w;
          float beat = sin(time * 9.0 + ring.y * 7.0) * step(0.0, sin(time * 0.7 + ring.y * 5.0) + 0.35);
          vec3 p = position * 0.62;
          p.y += abs(position.x) * beat * 0.42;
          float t = a;
          vec3 at = c + vec3(cos(a) * ring.x, sin(time * 0.4 + ring.y) * 2.5, sin(a) * ring.x);
          p = vec3(p.x * cos(t) + p.z * -sin(t), p.y, p.x * sin(t) + p.z * cos(t));
          far = distance(at, cameraPosition);
          gl_Position = projectionMatrix * viewMatrix * vec4(at + p, 1.0);
        }`,
      fragmentShader: `uniform vec3 mid; uniform float night, wet; varying float far;
        void main(){ gl_FragColor = vec4(mix(vec3(0.03, 0.03, 0.06), mid, smoothstep(30.0, 260.0, far)), (1.0 - night) * (1.0 - wet * 0.7) * smoothstep(320.0, 200.0, far)); ${FINISH} }`,
    }));
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Puts a glow round the road lamps that are lit, and takes it away from the ones that aren't. */
  kindle(lit: (id: string) => boolean) {
    const spot = this.halos.geometry.attributes.spot as THREE.InstancedBufferAttribute;
    this.land.lamps.forEach((l, i) => { if (l.id) spot.setW(i, lit(l.id) ? 1 : 0); });
    spot.needsUpdate = true;
  }
}
