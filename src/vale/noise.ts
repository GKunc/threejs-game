/** Repeatable randomness for building the land: the same hills every time, on every machine. */
const hash = (x: number, z: number, seed: number) => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 0x1_0000_0000;
};
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Smooth noise from 0 to 1, with hills about one unit across. */
export function noise(x: number, z: number, seed = 1) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const u = fade(x - ix);
  const v = fade(z - iz);
  const a = hash(ix, iz, seed);
  const b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed);
  const d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Several sizes of noise on top of each other, still from 0 to 1. */
export function fbm(x: number, z: number, octaves: number, seed = 1) {
  let sum = 0;
  let amp = 0.5;
  let all = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, z, seed + i * 17) * amp;
    all += amp;
    amp *= 0.5;
    // Turned a little each time, so the grid underneath never lines up.
    [x, z] = [x * 1.62 - z * 1.18 + 7.3, x * 1.18 + z * 1.62 - 3.1];
  }
  return sum / all;
}

export const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
