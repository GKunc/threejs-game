import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** The poster's inks. */
export const INK = {
  sky: 0xf8b62d, haze: 0xfcd77a, sun: 0xfff3c4, sea: 0x137c8b, glint: 0x4fb0b0, deep: 0x10343c,
  grass: 0xa9ab45, field: 0x8c9c3e, sand: 0xf0cf8a, road: 0x6d6478, rubber: 0x5d5469, line: 0xfff6df,
  wall: 0xfdf3e0, hay: 0xe3ab3a, red: 0xd8232a, pine: 0x1d5a48, pineLight: 0x2f7552, bark: 0x6b3f35,
};

/** Colours a shape and moves it into place, ready to be joined with others into one mesh. */
export function part(
  shape: THREE.BufferGeometry, color: number,
  { at = [0, 0, 0], turn = [0, 0, 0], size = [1, 1, 1] }: { at?: number[]; turn?: number[]; size?: number[] } = {},
) {
  const g = shape.index ? shape.toNonIndexed() : shape;
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...at as [number, number, number]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn as [number, number, number])),
    new THREE.Vector3(...size as [number, number, number]),
  ));
  const c = new THREE.Color(color);
  const count = g.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
}

export const join = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts);

/** Joins shapes and gives every face one flat tone. Working it out here, not on the graphics card, avoids black specks far away. */
export function facet(parts: THREE.BufferGeometry[]) {
  const g = join(parts);
  g.computeVertexNormals();
  return g;
}

export const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
export const tube = (top: number, bottom: number, length: number, sides = 10) => new THREE.CylinderGeometry(top, bottom, length, sides);

/** Repeatable random numbers, so the scenery is the same every time. */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A small picture drawn in code, for numbers and signs. */
export function picture(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
