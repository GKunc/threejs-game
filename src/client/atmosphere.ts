import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/*
 * The air between you and everything else. Three's own fog and sunlight are replaced, once, for every
 * material there is: haze that thins out with height and glows towards the sun, the shadows of clouds,
 * and shadows drawn at three sizes, one inside the next.
 */

/** One object, read by every material. Nothing in it is ever replaced, only changed. */
export const airy = {
  /** 1 while the picture goes through the lens. 0 is the plain look, for machines that can't. */
  rich: 0,
  /** 1 while the lens draws sunbeams, so the haze needn't. */
  beams: 0,
  /** How much air there is in a metre, down at the bottom, and how quickly it thins with height. */
  haze: 0.001,
  fall: 0.004,
  /** Mist that lies on the ground. */
  mist: 0,
  night: 0,
  wet: 0,
  time: 0,
  /** How much of the ground clouds put in the shade, 0 to 1. */
  cloud: 0,
  /** Light thrown back into the face of whoever is being talked to, so that they're never only a shape. */
  fill: 0,
  sun: new THREE.Vector3(0.5, 0.6, 0.3).normalize(),
  glow: new THREE.Color(1, 1, 1),
  low: new THREE.Color(0.7, 0.7, 0.8),
  mid: new THREE.Color(0.4, 0.5, 0.8),
  top: new THREE.Color(0.1, 0.2, 0.5),
  /** What light looks like once the ground has had it. */
  soil: new THREE.Color(0.1, 0.1, 0.06),
};

/** What the sky and the air look like, for shaders that aren't anybody's material. */
export const AIRY = /* glsl */ `
  struct Airy { float rich, beams, haze, fall, mist, night, wet, time, cloud, fill; vec3 sun, glow, low, mid, top, soil; };
  uniform Airy airy;
  /** The colour of the sky that way, without clouds. */
  vec3 airAt(vec3 d) {
    float h = d.y;
    vec3 c = mix(airy.low, mix(airy.low, airy.mid, 0.35), smoothstep(-0.06, 0.02, h));
    c = mix(c, airy.mid, smoothstep(0.02, 0.26, h));
    c = mix(c, airy.top, smoothstep(0.18, 0.75, h));
    float s = max(dot(d, airy.sun), 0.0);
    return c + airy.glow * (pow(s, 5.0) * 0.13 + pow(s, 48.0) * 0.32) * (1.0 - airy.night * 0.8) * (1.0 - airy.wet * 0.8);
  }
  /** How much of what's over there is lost in the air on the way. */
  float hazeOver(vec3 from, vec3 way) {
    float l = length(way);
    float a = airy.fall * way.y, b = way.y * 0.09;
    float thin = abs(a) > 0.002 ? (1.0 - exp(-a)) / a : 1.0;
    float low = abs(b) > 0.002 ? (1.0 - exp(-b)) / b : 1.0;
    float air = airy.haze * exp(-airy.fall * max(from.y, -20.0)) * thin;
    float mist = airy.mist * exp(-0.09 * max(from.y, 0.0)) * low;
    return 1.0 - exp(-(air + min(mist, airy.mist * 3.0)) * l);
  }
  /** The colour of that air. */
  vec3 hazeAt(vec3 d) {
    vec3 flat_ = normalize(vec3(d.x, max(d.y, 0.0) * 0.6 + 0.03, d.z));
    float s = max(dot(d, airy.sun), 0.0);
    vec3 c = mix(airAt(flat_), airy.mid, 0.18);
    // Under a storm, the air is as dark as the storm.
    return (c - airy.glow * airy.beams * (pow(s, 5.0) * 0.11) * (1.0 - airy.night * 0.8) * (1.0 - airy.wet * 0.8)) * (1.0 - airy.wet * 0.36);
  }
  float pebble(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float dapple(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(pebble(i), pebble(i + vec2(1, 0)), f.x), mix(pebble(i + vec2(0, 1)), pebble(i + vec2(1, 1)), f.x), f.y);
  }
  /** Clouds passing over: 1 in the sun, less in the shade of one. */
  float underCloud(vec3 p) {
    if (airy.cloud < 0.01) return 1.0;
    vec2 q = (p.xz + airy.sun.xz / max(airy.sun.y, 0.25) * (320.0 - p.y)) * 0.0052 + airy.time * vec2(0.0085, 0.0042);
    float n = dapple(q) * 0.55 + dapple(q * 2.3 + 7.0) * 0.28 + dapple(q * 5.1 + 3.0) * 0.17;
    return 1.0 - airy.cloud * 0.78 * smoothstep(0.5, 0.66, n);
  }`;

/** Shadows from up to three maps, each covering more ground than the last. */
const CASCADES = /* glsl */ `
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
    float cascade( sampler2DShadow map, vec2 size, float bias, float radius, vec3 at ) {
      at.z += bias;
      float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
      vec2 r = radius / size;
      float s = 0.0;
      for ( int k = 0; k < 7; k ++ ) s += texture( map, vec3( at.xy + vogelDiskSample( k, 7, phi ) * r, at.z ) );
      return s / 7.0;
    }
    /** Kept, for whatever else wants to know. */
    float sunHere = 1.0;
    float inTheSun() {
      float shade = 0.0, left = 1.0;
      vec3 at;
      vec2 off;
      float here;
      #pragma unroll_loop_start
      for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
        if ( left > 0.001 ) {
          at = vDirectionalShadowCoord[ i ].xyz;
          off = abs( at.xy - 0.5 );
          here = ( 1.0 - smoothstep( 0.44, 0.49, max( off.x, off.y ) ) ) * step( at.z, 1.0 );
          if ( here > 0.0 ) {
            shade += left * here * ( 1.0 - cascade( directionalShadowMap[ i ], directionalLightShadows[ i ].shadowMapSize, directionalLightShadows[ i ].shadowBias, directionalLightShadows[ i ].shadowRadius, at ) );
            left *= 1.0 - here;
          }
        }
      }
      #pragma unroll_loop_end
      return 1.0 - shade;
    }
  #endif`;

const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
const swap = (name: string, from: string, to: string) => {
  if (!chunk[name].includes(from)) throw new Error(`three's ${name} has changed`);
  chunk[name] = chunk[name].replace(from, to);
};

let done = false;
/** Has to happen before anything is drawn for the first time. */
export function changeTheAir() {
  if (done) return;
  done = true;
  // Only fragment shaders: \`attribute\` is a word three defines for vertex shaders.
  chunk.common += `\n#ifndef attribute\n${AIRY}\n#endif\n`;
  chunk.fog_pars_vertex = chunk.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vWay;');
  // From the camera to here, the way the world is turned.
  chunk.fog_vertex = chunk.fog_vertex.replace('vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z;\n\tvWay = mvPosition.xyz * mat3( viewMatrix );');
  swap('fog_pars_fragment', 'varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vWay;');
  swap('fog_fragment', 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );', `
    if ( airy.rich > 0.5 ) gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeAt( normalize( vWay ) ), hazeOver( cameraPosition, vWay ) );
    else gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );`);
  chunk.shadowmap_pars_fragment += CASCADES;

  // Most lamps are too far away to matter wherever you look. The first loop there is the one for lamps.
  const LAMP = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  swap('lights_fragment_begin', LAMP, `if ( directLight.visible ) ${LAMP}`);

  // With more than one shadowed sun, they are all the same sun.
  const [before, rest] = split(chunk.lights_fragment_begin, '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  const [loop, after] = split(rest, '#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )');
  chunk.lights_fragment_begin = `${before}
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1 && defined( RE_Direct )
      getDirectionalLightInfo( directionalLights[ 0 ], directLight );
      directLight.color *= underCloud( ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz );
      #if defined( LEAVES ) || defined( FLESH )
        sunHere = inTheSun();
      #else
        if ( receiveShadow && dot( geometryNormal, directLight.direction ) > -0.2 ) sunHere = inTheSun();
      #endif
      directLight.color *= sunHere;
      RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    #else
      ${loop}
    #endif
    ${after}`;

  for (const name of ['basic', 'lambert', 'phong', 'standard', 'physical', 'toon', 'points', 'dashed', 'sprite'] as const) {
    (THREE.ShaderLib[name].uniforms as Record<string, THREE.IUniform>).airy = { value: airy };
  }
}
function split(s: string, at: string): [string, string] {
  const i = s.indexOf(at);
  if (i < 0) throw new Error("three's lights have changed");
  return [s.slice(0, i), s.slice(i)];
}

/** Anything on this layer is only there to throw shadows a long way off. */
export const FAR_SHADE = 5;
/** The same, for the middle distance. */
export const MID_SHADE = 6;

interface Ring { half: number; size: number; every: number; deep: number; layers: number[] }

/** One sun, with its shadows drawn at several sizes. The small ones are drawn all the time and the big ones now and then. */
export class Cascades {
  readonly lights: THREE.DirectionalLight[];
  private readonly held = new THREE.Vector3(0, 0, 1);
  private tick = 0;
  private count = 1;
  private fresh = 0;
  private readonly last: THREE.Vector3[];

  constructor(parent: THREE.Object3D, private readonly rings: Ring[]) {
    this.lights = rings.map((r, i) => {
      const l = new THREE.DirectionalLight(0xffffff, 1);
      const s = l.shadow;
      s.mapSize.set(r.size, r.size);
      s.autoUpdate = false;
      s.needsUpdate = true;
      Object.assign(s.camera, { left: -r.half, right: r.half, top: r.half, bottom: -r.half, near: 1, far: r.deep });
      s.camera.updateProjectionMatrix();
      for (const n of r.layers) s.camera.layers.enable(n);
      const texel = (r.half * 2) / r.size;
      s.bias = -(texel * 0.9 + 0.012) / r.deep;
      s.normalBias = texel * 1.6;
      s.radius = i === 0 ? 2.4 : 1.7;
      l.castShadow = true;
      l.visible = i === 0;
      parent.add(l, l.target);
      return l;
    });
    this.last = rings.map(() => new THREE.Vector3(1e9, 0, 0));
  }

  /** How many of the sizes to use. */
  use(count: number, shadows = true) {
    this.count = Math.min(count, this.rings.length);
    this.lights.forEach((l, i) => {
      l.visible = i < this.count;
      l.castShadow = shadows;
      l.shadow.needsUpdate = true;
    });
    this.fresh = 3;
  }

  /** Draws all of them again over the next few frames. */
  again() { this.fresh = 3; }

  /** Changes how much ground one of them covers. */
  reach(i: number, half: number) {
    const r = this.rings[i];
    if (r.half === half) return;
    r.half = half;
    const s = this.lights[i].shadow;
    Object.assign(s.camera, { left: -half, right: half, top: half, bottom: -half });
    s.camera.updateProjectionMatrix();
    s.normalBias = ((half * 2) / r.size) * 1.6;
    s.needsUpdate = true;
  }

  update(focus: THREE.Vector3, sun: THREE.Vector3, color: THREE.Color, power: number) {
    // The sun moves in small steps. If it crept, so would the edge of every shadow.
    const turned = this.held.angleTo(sun) > 0.0022;
    if (turned) this.held.copy(sun);
    this.tick++;
    const s = this.held;
    const right = v1.set(s.z, 0, -s.x);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const up = v2.crossVectors(s, right);
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i];
      l.color.copy(color);
      l.intensity = power;
      if (i >= this.count) continue;
      const r = this.rings[i];
      const moved = this.last[i].distanceTo(focus) > r.half * 0.12;
      if (!(this.fresh > 0 || moved || (this.tick + i) % r.every === 0)) continue;
      this.last[i].copy(focus);
      // Whole steps of the map, so that edges stay put as you walk.
      const texel = (r.half * 2) / r.size;
      const [a, b] = [Math.round(focus.dot(right) / texel) * texel, Math.round(focus.dot(up) / texel) * texel];
      l.target.position.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(s, focus.dot(s));
      l.position.copy(l.target.position).addScaledVector(s, r.deep * 0.55);
      l.updateMatrixWorld();
      l.target.updateMatrixWorld();
      l.shadow.needsUpdate = true;
    }
    if (this.fresh > 0) this.fresh--;
  }

  /** For shaders of the lens that need to know what's in the sun. */
  get maps() { return this.lights.slice(0, this.count).map((l) => ({ map: l.shadow.map?.depthTexture ?? null, matrix: l.shadow.matrix })); }
  get active() { return this.count; }
}

/** A small picture of the whole sky, which everything shiny reflects and everything in the shade is lit by. */
export class Mirror {
  private readonly target = new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
  private readonly quad: FullScreenQuad;
  private readonly was = { sun: new THREE.Vector3(), low: new THREE.Color(), soil: new THREE.Color(), wet: -1 };

  constructor() {
    this.target.texture.mapping = THREE.EquirectangularReflectionMapping;
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { airy: { value: airy } }, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 at; void main(){ at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 at; ${AIRY}
        void main(){
          float a = (at.x - 0.5) * 6.2831853, e = (at.y - 0.5) * 3.14159265;
          vec3 d = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a));
          vec3 sky = airAt(d);
          // Clouds, as far as a reflection can tell.
          float n = dapple(d.xz / (max(d.y, 0.0) + 0.25) * 2.1 + 3.0) * 0.6 + dapple(d.xz / (max(d.y, 0.0) + 0.25) * 4.7) * 0.4;
          sky = mix(sky, (airy.glow * 0.42 + airy.mid * 0.4) * (1.0 - airy.night * 0.8), smoothstep(0.5, 0.75, n) * 0.5 * smoothstep(0.02, 0.3, d.y));
          gl_FragColor = vec4(mix(airy.soil, sky, smoothstep(-0.1, 0.03, d.y)), 1.0);
        }`,
    }));
  }

  get texture() { return this.target.texture; }
  get material() { return this.quad.material as THREE.Material; }

  /** Looks again, if there's anything new to see. */
  update(renderer: THREE.WebGLRenderer) {
    const { was } = this;
    const off = was.sun.distanceTo(airy.sun) + gap(was.low, airy.low) + gap(was.soil, airy.soil) + Math.abs(was.wet - airy.wet);
    if (off < 0.04) return;
    was.sun.copy(airy.sun);
    was.low.copy(airy.low);
    was.soil.copy(airy.soil);
    was.wet = airy.wet;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    renderer.setRenderTarget(before);
    this.target.texture.needsPMREMUpdate = true;
  }
}
const gap = (a: THREE.Color, b: THREE.Color) => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b);

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
