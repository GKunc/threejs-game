import { seeded } from '../solo/isles';
import { HALF } from './land';

/** The map of the vale is a window. This is where its panes are: each point of the vale belongs to the nearest of these. */
const ACROSS = 12;
export const PANES: ReadonlyArray<readonly [x: number, z: number]> = (() => {
  const rnd = seeded(911);
  const step = (HALF * 2) / ACROSS;
  return Array.from({ length: ACROSS * ACROSS }, (_, i) => [
    ((i % ACROSS) + 0.14 + rnd() * 0.72) * step - HALF, (Math.floor(i / ACROSS) + 0.14 + rnd() * 0.72) * step - HALF,
  ] as const);
})();

export function paneAt(x: number, z: number) {
  let best = 0;
  let least = Infinity;
  PANES.forEach(([px, pz], i) => {
    const d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < least) { least = d; best = i; }
  });
  return best;
}

/** The pane underfoot, and the ones close enough to see into. */
export const panesFrom = (x: number, z: number, reach = 58) => {
  const here = paneAt(x, z);
  return PANES.flatMap(([px, pz], i) => (i === here || Math.hypot(px - x, pz - z) < reach ? [i] : []));
};
