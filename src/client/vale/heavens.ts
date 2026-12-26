import * as THREE from 'three';
import { seeded } from '../../solo/isles';
import { Masonry, at } from '../masonry';
import { airy } from '../atmosphere';
import type { Level } from '../stage';
import { PLANET, SKY, air, skyUniforms } from './air';
import { Clouds } from './clouds';

const FINISH = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const NOISE = /* glsl */ `
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.0; a *= 0.5; } return v; }`;

/** Everything over your head: sky, cloud, stars, the planet, the ribs of the ship, the undersides of the isles, and rain. */
export class Heavens {
  readonly root = new THREE.Group();
  private readonly far = new THREE.Group();
  private readonly rain: THREE.LineSegments;
  private readonly clouds: Clouds;
  /** Whether the sky has the plain clouds painted on it. */
  private readonly painted = { value: 1 };

  /** Without the ship there's only sky, and a few clouds in it. */
  constructor(ship = true) {
    this.clouds = new Clouds(ship ? undefined : 0.33);
    this.root.add(this.far);
    this.dome();
    if (ship) {
      this.planet();
      this.ship();
    }
    this.rain = this.streaks();
    this.root.add(this.rain);
    this.far.add(this.clouds.mesh);
  }

  quality(level: Level, slowly: boolean) {
    this.clouds.quality(level, slowly);
    this.painted.value = airy.rich ? 0 : 1;
  }

  update(eye: THREE.Vector3) {
    // The sky goes where you go. The ship stays put, like the hills.
    this.far.position.copy(eye);
    this.rain.visible = air.wet.value > 0.03;
  }

  private dome() {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 40, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { ...skyUniforms(), painted: this.painted },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 d; uniform float painted; ${SKY} ${NOISE}
        void main(){
          vec3 n = normalize(d);
          vec3 c = skyAt(n);
          float s = max(dot(n, sun), 0.0);
          float day = 1.0 - night;
          c += glow * smoothstep(0.9993, 0.9997, s) * 3.0 * day * (1.0 - wet);
          if (n.y > 0.0 && painted > 0.5) {
            // Cloud on a flat sheet, thinning out towards the horizon.
            vec2 p = n.xz / (n.y + 0.11);
            float drift = time * 0.006;
            float a = fbm(p * 1.1 + drift + fbm(p * 2.3 - drift) * 0.55);
            float toward = fbm(p * 1.1 + drift + normalize(sun.xz + 0.001) * 0.12 + fbm(p * 2.3 - drift) * 0.55);
            float cover = mix(0.52, 0.2, wet);
            float thick = smoothstep(cover, cover + 0.3, a) * smoothstep(0.01, 0.16, n.y);
            vec3 lit = mix(glow, vec3(1.0), 0.35) * (0.2 + 0.8 * day);
            vec3 shade = mix(mid, low, 0.45) * mix(0.82, 0.62, wet);
            vec3 cloud = mix(shade, lit, clamp((a - toward) * 3.2 + 0.42, 0.0, 1.0) * (1.0 - wet * 0.75));
            c = mix(c, cloud, thick * mix(0.62, 0.96, wet) * mix(1.0, 0.6, night));
          }
          if (night > 0.02 && n.y > 0.03) {
            // Green fire, a long way up: what the Beacon left behind it. You only see it when there's nothing brighter.
            vec2 p = n.xz / (n.y + 0.3);
            float bend = fbm(p * 0.8 + time * 0.004) * 2.6;
            float veil = pow(0.5 + 0.5 * sin(p.x * 1.6 + p.y * 0.7 + bend * 2.4), 5.0) * (0.35 + 0.9 * fbm(p * vec2(5.0, 1.4) + bend + time * 0.012));
            vec3 fire = mix(vec3(0.03, 0.42, 0.44), vec3(0.17, 0.10, 0.46), smoothstep(0.25, 0.8, n.y + bend * 0.08 - 0.1));
            c += fire * veil * night * night * (1.0 - wet) * smoothstep(0.03, 0.3, n.y) * 0.85;
          }
          gl_FragColor = vec4(c, 1.0);
          ${FINISH}
        }`,
    }));
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.far.add(sky);

    const rnd = seeded(321);
    const pts: number[] = [];
    const size: number[] = [];
    while (size.length < 2200) {
      const y = rnd() ** 0.8;
      if (y < 0.06) continue;
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      pts.push(Math.cos(a) * r * 780, y * 780, Math.sin(a) * r * 780);
      size.push(1 + rnd() ** 7 * 2.6);
    }
    const stars = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)).setAttribute('size', new THREE.Float32BufferAttribute(size, 1)),
      new THREE.ShaderMaterial({
        // Not marked transparent, or it would be drawn after the land, and over it.
        depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: skyUniforms(),
        vertexShader: `attribute float size; varying float h; uniform float time; varying float k;
          void main(){ h = position.y / 780.0; k = 0.75 + 0.25 * sin(time * (0.6 + size) + position.x); gl_PointSize = size * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying float h; varying float k; uniform float night, wet;
          void main(){ float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(1.0, 0.95, 0.86) * k * smoothstep(0.5, 0.1, r) * night * (1.0 - wet) * smoothstep(0.04, 0.3, h), 1.0); }`,
      }),
    );
    stars.renderOrder = -9;
    stars.frustumCulled = false;
    this.far.add(stars);
  }

  private planet() {
    const shader = (vertex: string, fragment: string, extra: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({
      uniforms: skyUniforms(), depthTest: false, depthWrite: false, vertexShader: vertex, fragmentShader: `${SKY} ${fragment}`, ...extra,
    });
    const g = new THREE.Group();
    // Never quite as solid as the land: there's a lot of air in front of it.
    const body = new THREE.Mesh(new THREE.SphereGeometry(88, 48, 32), shader(
      'varying vec3 n; varying vec3 p; varying vec3 w; void main(){ n = normalize(mat3(modelMatrix) * normal); p = position; w = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      `varying vec3 n; varying vec3 p; varying vec3 w;
        void main(){
          float light = smoothstep(-0.2, 0.9, dot(normalize(n), normalize(mix(sun, vec3(-0.7, 0.35, 0.5), night))));
          float band = sin(p.y * 0.17 + sin(p.y * 0.06 + p.x * 0.01) * 2.0) * 0.5 + 0.5;
          vec3 c = mix(vec3(0.62, 0.27, 0.27), vec3(0.95, 0.62, 0.42), band) * (0.06 + light);
          vec3 sky = skyAt(normalize(w));
          c = mix(c + sky * 0.75, c * 1.15 + sky * 0.3, night);
          gl_FragColor = vec4(mix(c, sky, wet * 0.9), 1.0);
          ${FINISH}
        }`,
    ));
    const ring = new THREE.Mesh(new THREE.RingGeometry(112, 176, 128, 1), shader(
      'varying vec2 p; varying vec3 q; void main(){ p = position.xy; q = mat3(modelMatrix) * position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      `varying vec2 p; varying vec3 q; uniform vec3 way;
        void main(){
          float behind = dot(q, way);
          if (behind > 0.0 && length(q - behind * way) < 88.0) discard;
          float r = (length(p) - 112.0) / 64.0;
          float a = (0.45 + 0.4 * sin(r * 34.0) * sin(r * 11.0)) * smoothstep(0.0, 0.06, r) * smoothstep(1.0, 0.9, r);
          gl_FragColor = vec4(vec3(0.95, 0.72, 0.5), a * mix(0.34, 0.8, night) * (1.0 - wet * 0.9));
          ${FINISH}
        }`, { side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor },
    ));
    ring.material.uniforms.way = { value: PLANET };
    ring.rotation.x = Math.PI / 2;
    body.renderOrder = -8;
    ring.renderOrder = -7;
    g.add(body, ring);
    // Seen nearly edge on, and leaning.
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(PLANET, -PLANET.y).normalize().applyAxisAngle(PLANET, -0.46);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up.multiplyScalar(Math.cos(0.3)).addScaledVector(PLANET, -Math.sin(0.3)));
    g.position.copy(PLANET).multiplyScalar(700);
    g.traverse((o) => { o.frustumCulled = false; });
    this.far.add(g);
  }

  /** The vale is the floor of a ship. Her ribs come up out of the mountains and most of them still meet. */
  private ship() {
    const w = new Masonry(8);
    const rnd = seeded(55);
    const plank = (a: THREE.Vector3, b: THREE.Vector3, wide: number, deep: number, color: number) => {
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const m = new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 0.01, 1)).setPosition(mid);
      w.add(new THREE.BoxGeometry(wide, deep, a.distanceTo(b) * 1.02), color, m, 0, 0.05);
    };
    const point = (z: number, a: number, r: number) => new THREE.Vector3(Math.cos(a) * r * 1.18, Math.sin(a) * r * 0.8 - 40, z + Math.sin(a) * 26);
    const ribs: Array<[z: number, from: number, to: number]> = [[-470, 0, 1], [-300, 0, 0.62], [-300, 0.8, 1], [-120, 0, 1], [70, 0, 0.36], [70, 0.55, 1], [250, 0, 1], [420, 0, 0.7]];
    for (const [z, from, to] of ribs) {
      const n = 26;
      for (let i = Math.round(from * n); i < Math.round(to * n); i++) {
        const [a, b] = [(i / n) * Math.PI, ((i + 1) / n) * Math.PI];
        const thin = 1 - 0.35 * Math.sin(a);
        plank(point(z, a, 560), point(z, b, 560), 15 * thin, 26 * thin, 0x4a4a68);
        // A lighter edge along the inside, where the plating used to be fixed.
        plank(point(z, a, 543), point(z, b, 543), 20 * thin, 5, 0x6a6580);
        if (rnd() < 0.2) plank(point(z, a, 540), point(z + 40 + rnd() * 60, b, 552), 3, 5, 0x565272);
      }
    }
    // The keelson: one long beam overhead, holding what's left together.
    for (let z = -470; z < 250; z += 46) if (Math.abs(z - 160) > 40) plank(point(z, Math.PI / 2, 556), point(z + 46, Math.PI / 2, 556), 12, 10, 0x4a4a68);

    const isle = (x: number, y: number, z: number, r: number) => {
      w.add(new THREE.ConeGeometry(r, r * 1.7, 9, 3), 0x5d5570, at(x, y - r * 0.85, z, rnd() * 6, Math.PI), r * 0.14);
      w.add(new THREE.CylinderGeometry(r * 1.02, r * 0.98, r * 0.16, 11), 0x6e7a5a, at(x, y + r * 0.06, z), r * 0.05);
      for (let k = 0; k < 3; k++) {
        const h = r * (0.4 + rnd() * 0.6);
        const [tx, tz] = [x + (rnd() - 0.5) * r, z + (rnd() - 0.5) * r];
        w.box(r * 0.13, h, r * 0.13, tx, y + h / 2, tz, 0x7a728c);
        w.add(new THREE.ConeGeometry(r * 0.11, h * 0.7, 4), 0x4f4a66, at(tx, y + h * 1.3, tz, Math.PI / 4));
      }
    };
    for (const [x, y, z, r] of [[150, 330, 90, 44], [-60, 380, -60, 52], [60, 350, 260, 34], [-250, 340, 120, 40], [260, 390, -160, 48], [-180, 360, -260, 36], [330, 330, 200, 30], [-360, 400, -80, 42], [40, 420, -330, 38]] as const) isle(x, y, z, r);

    // Its colour is mostly the air between you and it.
    const mesh = new THREE.Mesh(w.build(), new THREE.ShaderMaterial({
      vertexColors: true, uniforms: { ...skyUniforms(), painted: this.painted },
      vertexShader: 'varying vec3 c; varying vec3 n; varying vec3 w; void main(){ c = color; n = normal; w = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }',
      fragmentShader: `varying vec3 c; varying vec3 n; varying vec3 w; uniform float painted; ${SKY}
        void main(){
          // Real clouds come down lower than this when it rains.
          if (painted < 0.5 && smoothstep(0.12, 0.55, wet) > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
          vec3 d = w - cameraPosition;
          float lit = max(dot(normalize(n), sun), 0.0);
          vec3 stone = c * (mid * 0.75 + glow * lit * (1.0 - wet * 0.8) * (1.0 - night * 0.65) * 1.5);
          float haze = 1.0 - exp(-length(d) * mix(0.0019, 0.0065, wet));
          gl_FragColor = vec4(mix(stone, skyAt(normalize(d)), haze), 1.0);
          ${FINISH}
        }`,
    }));
    mesh.renderOrder = -5;
    this.root.add(mesh);

    // Lamps on the undersides, for anybody waving from below.
    const pts: number[] = [];
    for (const [x, y, z, r] of [[150, 330, 90, 44], [-60, 380, -60, 52], [-250, 340, 120, 40], [260, 390, -160, 48], [-180, 360, -260, 36]] as const) {
      for (let k = 0; k < 5; k++) pts.push(x + (rnd() - 0.5) * r * 1.1, y - r * (0.25 + rnd() * 0.3), z + (rnd() - 0.5) * r * 1.1);
    }
    const lamps = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: skyUniforms(),
      vertexShader: 'void main(){ gl_PointSize = 3.4; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float night, wet; void main(){ gl_FragColor = vec4(vec3(1.0, 0.72, 0.36) * (0.12 + night) * (1.0 - wet), 1.0); }',
    }));
    this.root.add(lamps);
  }

  private streaks() {
    const rnd = seeded(9);
    const n = 2600;
    const pos = new Float32Array(n * 6);
    const end = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [rnd() * 44, rnd() * 26, rnd() * 44];
      pos.set([x, y, z, x, y, z], i * 6);
      end.set([0, 1], i * 2);
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setAttribute('end', new THREE.BufferAttribute(end, 1));
    const mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...skyUniforms(), eye: air.eye },
      vertexShader: `attribute float end; uniform vec3 eye; uniform float time; varying float a;
        void main(){
          vec3 box = vec3(44.0, 26.0, 44.0);
          vec3 p = position + vec3(time * -3.0, time * -24.0, time * 1.5);
          p = mod(p - eye + box * 0.5, box) - box * 0.5 + eye;
          a = (1.0 - end) * smoothstep(22.0, 6.0, distance(p.xz, eye.xz));
          p += end * vec3(0.09, 0.72, -0.045);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: 'uniform vec3 mid, glow; uniform float wet; varying float a; void main(){ gl_FragColor = vec4(mid * 1.5 + 0.16, a * wet * 0.6); }',
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    return mesh;
  }
}
