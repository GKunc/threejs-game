import * as THREE from 'three';
import { seeded } from '../solo/isles';

/*
 * Rings of light on the ground: two thin lines, and between them the sort of thing that people carve who know more than they'll say.
 */

let drawn: THREE.CanvasTexture | undefined;
/** White on black: whoever uses it says which colour. */
export function runes() {
  if (drawn) return drawn;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillRect(0, 0, size, size);
  g.translate(size / 2, size / 2);
  g.strokeStyle = g.fillStyle = '#fff';
  g.lineCap = 'round';
  const circle = (r: number, wide: number, light: number) => { g.globalAlpha = light; g.lineWidth = wide; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); };
  // A glow under the lines, stronger outside.
  for (let i = 0; i < 9; i++) circle(236 - i * 5, 9, 0.13 - i * 0.011);
  circle(244, 5, 1);
  circle(199, 2.6, 0.8);
  circle(191, 1.4, 0.5);
  const rnd = seeded(61);
  const many = 28;
  for (let i = 0; i < many; i++) {
    g.save();
    g.rotate((i / many) * Math.PI * 2);
    g.translate(0, -221);
    g.globalAlpha = 0.9;
    if (i % 7 === 0) {
      g.rotate(Math.PI / 4);
      g.fillRect(-7, -7, 14, 14);
    } else {
      // A stave, and one or two strokes across it.
      g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(0, -11); g.lineTo(0, 11);
      for (let k = 0; k < 1 + (i % 2); k++) {
        const [y, s] = [-9 + rnd() * 14, rnd() < 0.5 ? -1 : 1];
        g.moveTo(0, y); g.lineTo(s * 8, y + (rnd() - 0.3) * 9);
      }
      g.stroke();
    }
    g.restore();
  }
  drawn = new THREE.CanvasTexture(c);
  drawn.colorSpace = THREE.SRGBColorSpace;
  drawn.anisotropy = 4;
  return drawn;
}

/** Something flat to put them on, whose outer line has this radius. */
export const runeRing = (r: number) => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2).scale(r * 1.05, 1, r * 1.05);
