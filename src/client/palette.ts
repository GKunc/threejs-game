import { BLADE_COLORS } from '../shared/config';

/** Blade colours, in the same order as BLADE_COLORS. `glow` is for light, `tint` for cloth, paint and the screen. */
const COLORS: Record<(typeof BLADE_COLORS)[number] | 'cinder', { tint: string; glow: number }> = {
  sapphire: { tint: '#3f74ff', glow: 0x2f62ff },
  ruby: { tint: '#e2354f', glow: 0xff1f3c },
  emerald: { tint: '#27b573', glow: 0x12e07a },
  amber: { tint: '#f5b32e', glow: 0xffa314 },
  amethyst: { tint: '#a463f2', glow: 0x9a45ff },
  pearl: { tint: '#e9eef7', glow: 0xbfd4ff },
  // Only the Quenched carry this one. It has to be CINDER in config.ts.
  cinder: { tint: '#e2622a', glow: 0xff5512 },
};
export const PALETTE = [...BLADE_COLORS, 'cinder' as const].map((name) => ({ name, ...COLORS[name] }));
