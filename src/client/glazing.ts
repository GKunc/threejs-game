import * as THREE from 'three';
import { seeded } from '../solo/isles';
import { PALETTE } from './palette';

const LEAD = '#14172c';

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

const windows = new Map<number, THREE.Texture>();
/** A tall window: diamond panes round a column of roundels, mostly in one colour. */
export function windowGlass(hue: number) {
  const made = windows.get(hue);
  if (made) return made;
  const W = 256;
  const H = 640;
  const { c, g } = canvas(W, H);
  const rnd = seeded(31 + hue * 17);
  const main = PALETTE[hue].glass;
  const accents = [PALETTE[(hue + 3) % 6].glass, PALETTE[(hue + 1) % 6].glass, PALETTE[3].glass];
  g.fillStyle = LEAD;
  g.fillRect(0, 0, W, H);
  const pane = (points: Array<[number, number]>, color: string) => {
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fillStyle = shade(color, 0.6 + rnd() * 0.65);
    g.fill();
    g.strokeStyle = LEAD;
    g.lineWidth = 5;
    g.stroke();
  };
  const [dx, dy] = [W / 5, H / 12];
  for (let row = -1; row < 13; row++) {
    for (let col = -1; col < 6; col++) {
      const x = (col + (row % 2 ? 0.5 : 0)) * dx + dx / 2;
      const y = row * dy + dy / 2;
      pane([[x, y - dy], [x + dx / 2, y], [x, y + dy], [x - dx / 2, y]], rnd() < 0.2 ? accents[Math.floor(rnd() * 3)] : main);
    }
  }
  // Roundels up the middle, each a small rose.
  for (let n = 0; n < 4; n++) {
    const y = 110 + n * 145;
    const r = 58;
    g.beginPath();
    g.arc(W / 2, y, r + 7, 0, Math.PI * 2);
    g.fillStyle = LEAD;
    g.fill();
    rose(g, W / 2, y, r, 8, [accents[n % 3], main, '#f5b32e'], rnd, 4);
  }
  g.strokeStyle = LEAD;
  g.lineWidth = 9;
  for (const x of [W * 0.02, W * 0.98]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  const t = finish(c);
  windows.set(hue, t);
  return t;
}

function rose(g: CanvasRenderingContext2D, x: number, y: number, r: number, petals: number, colors: string[], rnd: () => number, lead: number) {
  const step = (Math.PI * 2) / petals;
  g.strokeStyle = LEAD;
  g.lineWidth = lead;
  const wedge = (r0: number, r1: number, a0: number, a1: number, color: string) => {
    g.beginPath();
    g.arc(x, y, r1, a0, a1);
    g.arc(x, y, r0, a1, a0, true);
    g.closePath();
    g.fillStyle = shade(color, 0.7 + rnd() * 0.6);
    g.fill();
    g.stroke();
  };
  for (let i = 0; i < petals; i++) {
    const a = i * step - Math.PI / 2;
    wedge(r * 0.62, r, a, a + step, colors[i % 2]);
    wedge(r * 0.26, r * 0.62, a + step / 2, a + step * 1.5, colors[(i + 1) % 2]);
  }
  g.beginPath();
  g.arc(x, y, r * 0.24, 0, Math.PI * 2);
  g.fillStyle = colors[2];
  g.fill();
  g.stroke();
}

/** Corvin's window: the only great one still whole. */
export function roseGlass() {
  const S = 1024;
  const { c, g } = canvas(S, S);
  const rnd = seeded(77);
  g.fillStyle = LEAD;
  g.fillRect(0, 0, S, S);
  const m = S / 2;
  const petals = 16;
  const step = (Math.PI * 2) / petals;
  const [ruby, amber, blue, violet] = [PALETTE[1].glass, PALETTE[3].glass, PALETTE[0].glass, PALETTE[4].glass];
  const pane = (path: () => void, color: string, line = 9) => {
    g.beginPath();
    path();
    g.closePath();
    g.fillStyle = shade(color, 0.72 + rnd() * 0.55);
    g.fill();
    g.strokeStyle = LEAD;
    g.lineWidth = line;
    g.stroke();
  };
  const pt = (r: number, a: number): [number, number] => [m + Math.cos(a) * r * m, m + Math.sin(a) * r * m];
  for (let i = 0; i < petals; i++) {
    const a = i * step;
    for (let j = 0; j < 2; j++) {
      const b = a + (j * step) / 2;
      pane(() => { g.arc(m, m, m * 0.98, b, b + step / 2); g.arc(m, m, m * 0.88, b + step / 2, b, true); }, j ? amber : ruby);
    }
    for (const side of [0, 1]) {
      const mid = a + step / 2;
      const edge = side ? a + step : a;
      pane(() => {
        g.moveTo(...pt(0.44, mid));
        g.quadraticCurveTo(...pt(0.6, edge), ...pt(0.76, edge));
        g.quadraticCurveTo(...pt(0.88, edge), ...pt(0.87, mid));
      }, i % 2 ? ruby : side ? violet : blue);
    }
    pane(() => { g.arc(...pt(0.58, a), m * 0.05, 0, Math.PI * 2); }, amber, 7);
    pane(() => { g.arc(m, m, m * 0.41, a, a + step); g.arc(m, m, m * 0.2, a + step, a, true); }, i % 2 ? amber : ruby);
  }
  rose(g, m, m, m * 0.19, 8, [violet, blue, amber], rnd, 7);
  return finish(c);
}

/** Flagstones for the circles where trials are fought. */
export function ringStones() {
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
      const glass = ring === 6;
      wedge(r * R + 3, (r + 0.115) * R, a + gap, a + (Math.PI * 2) / n - gap, glass
        ? shade(PALETTE[i % 4 === 0 ? 1 : 3].glass, 0.55 + rnd() * 0.3)
        : `hsl(${236 + rnd() * 24} ${8 + rnd() * 6}% ${50 + rnd() * 13}%)`);
    }
  }
  rose(g, 0, 0, R * 0.12, 8, ['#8d8aa3', '#77748f', PALETTE[3].glass], rnd, 5);
  return finish(c);
}

/** Fine mottling laid over the grass so it holds up when you look at your feet. */
export function groundGrain() {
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
  const { c, g } = canvas(64, 64);
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
