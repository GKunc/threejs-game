import * as THREE from 'three';
import { airy } from '../atmosphere';

/** What everything outdoors shares: the hour, the light, the wind. One set of values, read by every shader in the vale. */
export const air = {
  time: { value: 0 },
  /** Towards whatever is lighting the land: the sun, or the planet at night. */
  sun: { value: new THREE.Vector3(0.5, 0.6, 0.3) },
  glow: { value: new THREE.Color() },
  low: { value: new THREE.Color() },
  mid: { value: new THREE.Color() },
  top: { value: new THREE.Color() },
  /** 0 by day, 1 at night. */
  night: { value: 0 },
  /** Rises before night does: when people light lamps. */
  dusk: { value: 0 },
  /** How brightly the village lamps burn. */
  lamps: { value: 1 },
  /** Rain, 0 to 1. */
  wet: { value: 0 },
  wind: { value: 1 },
  /** 1 while the monk is listening for embers. */
  listen: { value: 0 },
  /** 1 while something has put the lights out. */
  gloom: { value: 0 },
  eye: { value: new THREE.Vector3() },
  feet: { value: new THREE.Vector3() },
};

interface Look { low: number; mid: number; top: number; light: number; power: number; above: number; below: number; fill: number }
/** The sky and the light at these hours, and in between a mixture. */
const HOURS: Array<[number, Look]> = [
  [0, { low: 0x33446e, mid: 0x1b2654, top: 0x0a1030, light: 0x9db4ea, power: 1.15, above: 0x5d75c4, below: 0x363b66, fill: 1.35 }],
  [4.6, { low: 0x435078, mid: 0x26305f, top: 0x0f1639, light: 0x9db4ea, power: 0.95, above: 0x5d75c4, below: 0x363b66, fill: 1.35 }],
  [5.9, { low: 0xf0a585, mid: 0x9d7ba3, top: 0x35467f, light: 0xffa67c, power: 1.5, above: 0x8a94d0, below: 0x7a5a5c, fill: 1.1 }],
  [8, { low: 0xeddcc2, mid: 0xa5c0d8, top: 0x4c7cbc, light: 0xffdfb0, power: 2.9, above: 0xa9c4ea, below: 0x7a6a50, fill: 1.15 }],
  [12.5, { low: 0xd9e3e4, mid: 0x98c0e0, top: 0x3d75c0, light: 0xfff0d6, power: 3.3, above: 0xb4d0f0, below: 0x7c7052, fill: 1.2 }],
  [16.5, { low: 0xf3d3a2, mid: 0xb4bccb, top: 0x4872b4, light: 0xffd092, power: 3.1, above: 0xa9bce6, below: 0x80684c, fill: 1.15 }],
  [18.8, { low: 0xf79a68, mid: 0xb0749a, top: 0x33427f, light: 0xff9558, power: 2.5, above: 0x8b8cc8, below: 0x7c5450, fill: 1.1 }],
  [20.4, { low: 0xa8627c, mid: 0x584a86, top: 0x1b2456, light: 0xd98a86, power: 1.15, above: 0x7a82cc, below: 0x584868, fill: 1.45 }],
  [21.6, { low: 0x3d4a74, mid: 0x222c5c, top: 0x0c1236, light: 0x9db4ea, power: 1.05, above: 0x5d75c4, below: 0x363b66, fill: 1.35 }],
  [24, { low: 0x33446e, mid: 0x1b2654, top: 0x0a1030, light: 0x9db4ea, power: 1.15, above: 0x5d75c4, below: 0x363b66, fill: 1.35 }],
];
const scratch = new THREE.Color();
const soft = new THREE.Color();
const grey = new THREE.Color(0x7d8694);
const hush = new THREE.Color(0x16204a);
/** Where the planet hangs. Its light is what there is at night. */
export const PLANET = new THREE.Vector3(0.52, 0.42, -0.74).normalize();

export interface Lights { hemi: THREE.HemisphereLight; fog: THREE.Fog }

/** Rain comes and goes by itself, the same way every time for the same day and hour. */
export function rainAt(day: number, hour: number) {
  const t = day * 24 + hour;
  const v = Math.sin(t * 0.31 + 1.3) + Math.sin(t * 0.173 + 4) * 0.9 + Math.sin(t * 0.71) * 0.4;
  return THREE.MathUtils.smoothstep(v, 1.25, 1.75);
}

/** Sets the light for an hour of the day. Gives back how strong the sun is, or whatever stands in for it. */
export function shine(hour: number, rain: number, lights: Lights) {
  let i = 1;
  while (HOURS[i][0] < hour) i++;
  const [h0, a] = HOURS[i - 1];
  const [h1, b] = HOURS[i];
  const t = (hour - h0) / (h1 - h0);
  const mix = (to: THREE.Color, key: keyof Look) => to.set(a[key]).lerp(scratch.set(b[key]), t);
  const num = (key: 'power' | 'fill') => a[key] + (b[key] - a[key]) * t;
  const listen = air.listen.value;
  const gloom = air.gloom.value;
  const night = 1 - THREE.MathUtils.smoothstep(hour, 4.8, 6.4) * (1 - THREE.MathUtils.smoothstep(hour, 19.4, 21.2));
  air.night.value = night;
  air.dusk.value = Math.max(night, THREE.MathUtils.smoothstep(hour, 17.6, 19), 1 - THREE.MathUtils.smoothstep(hour, 5.8, 7), rain * 0.6);
  air.wet.value = rain;
  air.wind.value = 1 + rain * 0.9;
  for (const [c, key, amount] of [[air.low, 'low', 0.62], [air.mid, 'mid', 0.75], [air.top, 'top', 0.7]] as const) {
    mix(c.value, key);
    // Cloud takes the colour out of the day, and most of the light with it.
    scratch.copy(grey).multiplyScalar(0.25 + 0.6 * (1 - night));
    c.value.lerp(scratch, rain * amount);
    c.value.lerp(hush, listen * 0.72);
    c.value.multiplyScalar(1 - gloom * 0.55);
  }
  mix(air.glow.value, 'light');
  // The sun goes over from east to west. When it's down the planet takes over.
  const up = (hour - 5.4) / (20.4 - 5.4);
  if (up > 0 && up < 1) {
    const s = Math.PI * up;
    air.sun.value.set(Math.cos(s), Math.max(0.12, Math.sin(s) * 0.92), 0.42).normalize();
  } else air.sun.value.copy(PLANET);
  const { hemi, fog } = lights;
  // Film can hold a bright sun and a dark shade at once. The plain picture can't.
  const [bold, dim] = airy.rich ? [1.6, 0.72] : [1, 1];
  const power = bold * num('power') * (1 - rain * 0.62) * (1 - listen * 0.75) * (1 - gloom * 0.5);
  mix(hemi.color, 'above');
  mix(hemi.groundColor, 'below');
  hemi.intensity = dim * num('fill') * (1 - rain * 0.18) * (1 - listen * 0.5) * (1 - gloom * 0.5);
  fog.color.copy(air.low.value).lerp(air.mid.value, 0.5);
  fog.near = THREE.MathUtils.lerp(80 - rain * 65, 5, gloom);
  fog.far = THREE.MathUtils.lerp(1250, 900, night) * (1 - rain * 0.62);
  fog.far = THREE.MathUtils.lerp(fog.far, 62, gloom ** 0.4 * Math.min(1, gloom * 1.4));

  airy.time = air.time.value;
  airy.night = night;
  airy.wet = rain;
  airy.sun.copy(air.sun.value);
  airy.glow.copy(air.glow.value).multiplyScalar(Math.min(1, power / 4));
  airy.low.copy(air.low.value);
  airy.mid.copy(air.mid.value);
  airy.top.copy(air.top.value);
  airy.haze = THREE.MathUtils.lerp(0.85, 3.2, gloom) / fog.far;
  airy.fall = 0.0045;
  // Mist gathers in the low places at both ends of the day, and never quite goes when it rains.
  const early = THREE.MathUtils.smoothstep(hour, 3.5, 5.6) * (1 - THREE.MathUtils.smoothstep(hour, 7.4, 10));
  const late = THREE.MathUtils.smoothstep(hour, 17.4, 19.6) * (1 - THREE.MathUtils.smoothstep(hour, 22, 24));
  airy.mist = Math.max(early * 0.006, late * 0.002, rain * 0.003, 0.0006) * (1 - gloom);
  airy.cloud = (1 - night) * 0.75 * (1 - rain);
  airy.soil.set(0.125, 0.125, 0.055).multiply(scratch.copy(air.glow.value).multiplyScalar(power * air.sun.value.y * 0.32).add(soft.copy(hemi.color).multiplyScalar(hemi.intensity * 0.3)));
  return power;
}

/** How a colour is given in the final picture, since the sky is painted rather than lit. */
export const SKY = /* glsl */ `
  uniform vec3 low, mid, top, glow, sun;
  uniform float night, wet, time;
  vec3 skyAt(vec3 d) {
    float h = d.y;
    vec3 c = mix(low, mix(low, mid, 0.35), smoothstep(-0.06, 0.02, h));
    c = mix(c, mid, smoothstep(0.02, 0.26, h));
    c = mix(c, top, smoothstep(0.18, 0.75, h));
    float s = max(dot(d, sun), 0.0);
    return c + glow * (pow(s, 6.0) * 0.2 + pow(s, 60.0) * 0.3) * (1.0 - night * 0.8) * (1.0 - wet * 0.8);
  }`;
export const skyUniforms = () => ({ low: air.low, mid: air.mid, top: air.top, glow: air.glow, sun: air.sun, night: air.night, wet: air.wet, time: air.time });
