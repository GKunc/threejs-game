import { seeded } from '../solo/isles';
import { HALF } from './land';

/** The map of the vale clears a patch at a time. This is where the patches are: each point of the vale belongs to the nearest of these. */
const ACROSS = 12;
export const PATCHES: ReadonlyArray<readonly [x: number, z: number]> = (() => {
  const rnd = seeded(911);
  const step = (HALF * 2) / ACROSS;
  return Array.from({ length: ACROSS * ACROSS }, (_, i) => [
    ((i % ACROSS) + 0.14 + rnd() * 0.72) * step - HALF, (Math.floor(i / ACROSS) + 0.14 + rnd() * 0.72) * step - HALF,
  ] as const);
})();

export function paneAt(x: number, z: number) {
  let best = 0;
  let least = Infinity;
  PATCHES.forEach(([px, pz], i) => {
    const d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < least) { least = d; best = i; }
  });
  return best;
}

/** The patch underfoot, and the ones close enough to see into. */
export const patchesFrom = (x: number, z: number, reach = 58) => {
  const here = paneAt(x, z);
  return PATCHES.flatMap(([px, pz], i) => (i === here || Math.hypot(px - x, pz - z) < reach ? [i] : []));
};
