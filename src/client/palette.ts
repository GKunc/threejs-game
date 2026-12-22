import { BLADE_COLORS } from '../shared/config';

/** Stained-glass colours, in the same order as BLADE_COLORS. `glow` is for light, `glass` for surfaces. */
const COLORS: Record<(typeof BLADE_COLORS)[number], { glass: string; glow: number }> = {
  sapphire: { glass: '#3f74ff', glow: 0x2f62ff },
  ruby: { glass: '#e2354f', glow: 0xff1f3c },
  emerald: { glass: '#27b573', glow: 0x12e07a },
  amber: { glass: '#f5b32e', glow: 0xffa314 },
  amethyst: { glass: '#a463f2', glow: 0x9a45ff },
  pearl: { glass: '#e9eef7', glow: 0xbfd4ff },
};
export const PALETTE = BLADE_COLORS.map((name) => ({ name, ...COLORS[name] }));

/** A lancet: the pointed-arch window shape used all over the interface. */
export function lancet(x: number, y: number, w: number, h: number) {
  const s = y + Math.min(w * 0.9, h * 0.5);
  return `M${x} ${y + h}V${s}Q${x} ${y + (s - y) * 0.35} ${x + w / 2} ${y}Q${x + w} ${y + (s - y) * 0.35} ${x + w} ${s}V${y + h}Z`;
}
