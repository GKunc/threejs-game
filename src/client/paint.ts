import * as THREE from 'three';
import { seeded } from '../solo/isles';

/** There's nothing to paint on where the other threads are, and nobody there to look at it. */
const PAPER = typeof document !== 'undefined';
function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}
function finish(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const shade = (hex: string, k: number) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;

/** Flagstones for the circles where trials are fought. */
export function ringStones() {
  if (!PAPER) return new THREE.Texture();
  const S = 1024;
  const { c, g } = canvas(S, S);
  const rnd = seeded(5);
  g.translate(S / 2, S / 2);
  const R = S / 2;
  const wedge = (r0: number, r1: number, a0: number, a1: number, color: string) => {
    g.beginPath();
    g.arc(0, 0, r1, a0, a1);
    g.arc(0, 0, r0, a1, a0, true);
    g.closePath();
    g.fillStyle = color;
    g.fill();
  };
  g.beginPath();
  g.arc(0, 0, R, 0, Math.PI * 2);
  g.fillStyle = '#3c3a50';
  g.fill();
  for (let r = 0.13, ring = 0; r < 0.98; r += 0.121, ring++) {
    const n = Math.round(r * 34);
    for (let i = 0; i < n; i++) {
      // Some stones have gone, and grass has come up between them.
      if (rnd() < 0.05 && ring !== 6) continue;
      const a = ((i + (ring % 2) / 2) / n) * Math.PI * 2;
      const gap = 0.006 / r;
      // One ring of fired clay and bronze, so that you can see where the edge is.
      const inlay = ring === 6;
      wedge(r * R + 3, (r + 0.115) * R, a + gap, a + (Math.PI * 2) / n - gap, inlay
        ? shade(i % 4 === 0 ? '#a14a36' : '#bd8c4c', 0.75 + rnd() * 0.3)
        : `hsl(${236 + rnd() * 24} ${8 + rnd() * 6}% ${50 + rnd() * 13}%)`);
    }
  }
  for (let i = 0; i < 8; i++) wedge(R * 0.045, R * 0.115, (i / 8) * Math.PI * 2 + 0.03, ((i + 1) / 8) * Math.PI * 2 - 0.03, i % 2 ? '#8d8aa3' : '#77748f');
  wedge(0, R * 0.036, 0, Math.PI * 2, '#bd8c4c');
  return finish(c);
}

/** Fine mottling laid over the grass so it holds up when you look at your feet. */
export function groundGrain() {
  if (!PAPER) return new THREE.Texture();
  const S = 256;
  const { c, g } = canvas(S, S);
  const rnd = seeded(12);
  g.fillStyle = '#e4e4e4';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 5200; i++) {
    const l = 74 + rnd() * 26;
    g.strokeStyle = `hsl(80 6% ${l}% / 0.4)`;
    g.lineWidth = 1 + rnd() * 1.4;
    const x = rnd() * S;
    const y = rnd() * S;
    const a = rnd() * 6.3;
    const long = 3 + rnd() * 6;
    // Wrapped at the edges, so the tile has no seams.
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      if (x + ox < -9 || x + ox > S + 9 || y + oy < -9 || y + oy > S + 9) continue;
      g.beginPath();
      g.moveTo(x + ox, y + oy);
      g.lineTo(x + ox + Math.cos(a) * long, y + oy + Math.sin(a) * long);
      g.stroke();
    }
  }
  const t = finish(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** A soft round glow, for lights and sparks. */
export function softDot() {
  if (!PAPER) return new THREE.Texture();
  const { c, g } = canvas(64, 64);
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
