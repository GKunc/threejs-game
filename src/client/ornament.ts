import { seeded } from '../solo/isles';

/*
 * What the words on the screen are written on, and what's round the pictures: ink laid on with a dry brush, and thin gold.
 * It's all drawn here, once, and the stylesheet knows it by name.
 */

type G = CanvasRenderingContext2D;
const INK = '9, 11, 17';
const TURN = Math.PI * 2;

function drawn(w: number, h: number, draw: (g: G) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}
const gilt = (g: G, x0: number, y0: number, x1: number, y1: number) => {
  const f = g.createLinearGradient(x0, y0, x1, y1);
  for (const [at, c] of [[0, '#8d6b30'], [0.25, '#e9d196'], [0.5, '#b08a45'], [0.75, '#f2dfae'], [1, '#8a672c']] as const) f.addColorStop(at, c);
  return f;
};

/** One pull of a wide, nearly dry brush, from left to right: solid in the middle, and every bristle for itself at the ends. */
const stroke = () => drawn(1200, 260, (g) => {
  const rnd = seeded(12);
  const [w, h] = [1200, 260];
  g.lineCap = 'round';
  // How far each bristle gets goes up and down slowly, so that the ends are torn rather than cut.
  const waver = Array.from({ length: 5 }, () => [0.02 + rnd() * 0.1, rnd() * 7]);
  const torn = (y: number, k: number) => waver.reduce((s, [f, p]) => s + Math.sin(y * f + p + k), 0) / 5;
  for (let y = 14; y < h - 14; y += 1.5) {
    const off = Math.abs(y / h - 0.5) * 2;
    const from = 120 + torn(y, 0) * 85 + off ** 3 * 120 + rnd() * 70;
    const to = w - 120 - torn(y, 40) * 95 - off ** 3 * 150 - rnd() * 80;
    const dry = off > 0.78 ? (off - 0.78) * 3.6 : 0;
    // Wet underneath, except where the brush was running out.
    if (dry < 0.7) {
      const wet = g.createLinearGradient(from, 0, to, 0);
      const full = 0.62 * (1 - dry * 0.8);
      for (const [at, a] of [[0, 0], [0.1 + rnd() * 0.08, full], [0.84 - rnd() * 0.12, full], [1, 0]]) wet.addColorStop(at, `rgba(${INK}, ${a})`);
      g.fillStyle = wet;
      g.fillRect(from, y - 0.9, to - from, 1.8);
    }
    let x = from - rnd() * 90;
    while (x < to + 95) {
      const edge = Math.max(0, (from - x) / 90, (x - to) / 95);
      const long = 30 + rnd() * (edge > 0 ? 40 : 170);
      if (rnd() > edge * 0.7 + dry * 0.8) {
        g.strokeStyle = `rgba(${INK}, ${0.42 + rnd() * 0.4 - edge * 0.2})`;
        g.lineWidth = 1 + rnd() * 2.4;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + long / 2, y + (rnd() - 0.5) * 2.5, x + long, y + (rnd() - 0.5) * 2);
        g.stroke();
      }
      x += long * (0.55 + rnd() * 0.4) + dry * rnd() * 60;
    }
  }
});

/** A drop of ink that landed on something and ran a little. */
const blot = () => drawn(320, 320, (g) => {
  const rnd = seeded(5);
  g.translate(160, 160);
  const waves = Array.from({ length: 7 }, (_, i) => [i + 3, rnd() * 7, 0.05 / (1 + i * 0.4)]);
  const edge = (a: number) => 112 * (1 + waves.reduce((s, [n, p, k]) => s + Math.sin(a * n + p) * k, 0));
  for (const [grow, alpha] of [[1.1, 0.16], [1.05, 0.26], [1, 0.5], [0.95, 0.72]]) {
    g.beginPath();
    for (let i = 0; i <= 200; i++) { const a = (i / 200) * TURN; g.lineTo(Math.cos(a) * edge(a) * grow, Math.sin(a) * edge(a) * grow); }
    g.fillStyle = `rgba(${INK}, ${alpha})`;
    g.fill();
  }
  g.lineCap = 'round';
  for (let i = 0; i < 190; i++) {
    const a = rnd() * TURN;
    const r = edge(a) * (0.93 + rnd() * 0.1);
    const long = 4 + rnd() ** 3 * 26;
    const bend = a + (rnd() - 0.5) * 0.2;
    g.strokeStyle = `rgba(${INK}, ${0.3 + rnd() * 0.5})`;
    g.lineWidth = 1 + rnd() * 3;
    g.beginPath();
    g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    g.lineTo(Math.cos(bend) * (r + long), Math.sin(bend) * (r + long));
    g.stroke();
  }
  for (let i = 0; i < 26; i++) {
    const [a, r] = [rnd() * TURN, 122 + rnd() ** 2 * 34];
    g.fillStyle = `rgba(${INK}, 0.7)`;
    g.beginPath();
    g.arc(Math.cos(a) * r, Math.sin(a) * r, 0.8 + rnd() ** 3 * 4, 0, TURN);
    g.fill();
  }
});

/** A leaf lying along the x axis, from its stalk to its tip. */
function leaf(g: G, long: number, wide: number) {
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(long * 0.45, -wide, long, 0);
  g.quadraticCurveTo(long * 0.45, wide, 0, 0);
  g.fill();
}

/** A gold frame for something round. What's inside is left open. */
const ring = () => drawn(400, 400, (g) => {
  g.translate(200, 200);
  const gold = gilt(g, -170, -170, 170, 170);
  g.strokeStyle = gold;
  g.fillStyle = gold;
  const circle = (r: number, wide: number) => { g.lineWidth = wide; g.beginPath(); g.arc(0, 0, r, 0, TURN); g.stroke(); };
  // Ink under it, so that it reads against the sky.
  g.save();
  g.strokeStyle = `rgba(${INK}, 0.72)`;
  circle(163, 20);
  g.restore();
  circle(154, 3.4);
  circle(170, 2);
  // Tendrils running round between the two, turning back on themselves.
  g.lineWidth = 1.7;
  for (let i = 0; i < 24; i++) {
    g.save();
    g.rotate((i / 24) * TURN);
    if (i % 6) {
      const s = i % 2 ? 1 : -1;
      g.beginPath();
      g.arc(0, -162 + s * 1.5, 4.6, s > 0 ? 0.4 : 3.6, s > 0 ? 5 : 8.4);
      g.stroke();
      for (const side of [-1, 1]) {
        g.save();
        g.translate(side * 7, -170);
        g.rotate(-Math.PI / 2 + side * 0.95);
        leaf(g, i % 3 ? 10 : 15, 3.4);
        g.restore();
      }
    } else {
      // At the four quarters, a lily.
      for (const [turn, long, wide] of [[0, 27, 5.4], [0.62, 21, 4.4], [-0.62, 21, 4.4], [1.15, 14, 3.4], [-1.15, 14, 3.4]]) {
        g.save();
        g.translate(0, -167);
        g.rotate(-Math.PI / 2 + turn);
        leaf(g, long, wide);
        g.restore();
      }
      g.save();
      g.translate(0, -162);
      g.rotate(Math.PI / 4);
      g.fillStyle = '#f6e6b8';
      g.fillRect(-4, -4, 8, 8);
      g.restore();
    }
    g.restore();
  }
});

/** The end of a bar: a spray of gold feathers, pointing left. */
const laurel = () => drawn(260, 150, (g) => {
  g.translate(250, 75);
  const gold = gilt(g, -220, -50, 0, 50);
  g.fillStyle = gold;
  g.strokeStyle = gold;
  g.shadowColor = `rgba(${INK}, 0.8)`;
  g.shadowBlur = 6;
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    g.save();
    g.fillStyle = gilt(g, 0, 0, 96, 0);
    g.translate(-14 - i * 27, s * (2 + i * 0.6));
    g.rotate(Math.PI + s * (0.68 - i * 0.085));
    leaf(g, 84 - i * 6, 10 - i * 0.7);
    g.restore();
  }
  g.save();
  g.rotate(Math.PI);
  g.fillStyle = gilt(g, 0, 0, 236, 0);
  leaf(g, 236, 6.4);
  g.restore();
  g.lineWidth = 2;
  g.beginPath();
  g.arc(-10, 0, 7, 0, TURN);
  g.stroke();
});

/** Sprigs of gold in the corner of a page, so faint that you only see them if you aren't reading. */
const spray = () => drawn(560, 560, (g) => {
  const rnd = seeded(77);
  g.strokeStyle = g.fillStyle = gilt(g, 0, 0, 480, 480);
  const grow = (x: number, y: number, a: number, long: number, left: number) => {
    let bend = (rnd() - 0.5) * 0.02;
    const n = Math.floor(long / 7);
    g.lineWidth = 0.6 + left * 0.55;
    for (let i = 0; i < n; i++) {
      const [px, py] = [x, y];
      a += bend;
      bend += (rnd() - 0.5) * 0.012;
      x += Math.cos(a) * 7;
      y += Math.sin(a) * 7;
      g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke();
      if (i % 3 === 2) {
        const s = (i / 3) % 2 < 1 ? 1 : -1;
        g.save();
        g.translate(x, y);
        g.rotate(a + s * (0.75 + rnd() * 0.3));
        g.globalAlpha = 0.5 + rnd() * 0.5;
        leaf(g, (13 + rnd() * 9) * (1.2 - i / n / 2), 3.4 + rnd() * 1.6);
        g.restore();
      }
      if (left && i % 11 === 8) grow(x, y, a + (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd() * 0.3), long * 0.42, left - 1);
    }
  };
  grow(0, 26, 0.18, 460, 2);
  grow(26, 0, 1.4, 460, 2);
  grow(0, 0, 0.78, 330, 2);
});

/** Faint stars, for behind pages. It repeats. */
const stars = () => drawn(512, 512, (g) => {
  const rnd = seeded(31);
  for (let i = 0; i < 150; i++) {
    const [x, y, r] = [rnd() * 512, rnd() * 512, 0.4 + rnd() ** 6 * 1.5];
    g.fillStyle = `rgba(${rnd() < 0.3 ? '170, 220, 230' : '240, 228, 196'}, ${0.08 + rnd() * 0.26})`;
    g.beginPath(); g.arc(x, y, r, 0, TURN); g.fill();
    if (r > 1.2) { g.fillRect(x - r * 4, y - 0.35, r * 8, 0.7); g.fillRect(x - 0.35, y - r * 4, 0.7, r * 8); }
  }
});

const PIECES: Record<string, () => HTMLCanvasElement> = { stroke, blot, ring, laurel, spray, stars };

const FACES = ["500 20px 'Cinzel'", "600 20px 'Cinzel'", "500 20px 'EB Garamond'", "600 20px 'EB Garamond'"];
/** When the letters that get painted on canvases are there. Nobody waits long for them, or minds if they don't come. */
export const lettered: Promise<unknown> = typeof document === 'undefined' || !document.fonts ? Promise.resolve()
  : Promise.race([Promise.all(FACES.map((f) => document.fonts.load(f).catch(() => {}))), new Promise((r) => setTimeout(r, 1500))]);

/** Who somebody is, over their head, and unless they mean no harm, how much is left of them. */
export function nameplate(c: HTMLCanvasElement, name: string, left?: number, tint = '#b8382c') {
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 512, 128);
  g.font = "600 47px 'EB Garamond', Georgia, serif";
  g.textAlign = 'center';
  g.lineJoin = 'round';
  g.lineWidth = 8;
  g.strokeStyle = `rgba(${INK}, 0.8)`;
  g.strokeText(name, 256, 62, 500);
  g.fillStyle = '#f4e6c4';
  g.fillText(name, 256, 62, 500);
  if (left === undefined) return;
  // A thin bar, pointed at both ends like yours.
  const bar = (from: number, to: number, half: number) => {
    g.beginPath();
    g.moveTo(from - half, 93); g.lineTo(from, 93 - half); g.lineTo(to, 93 - half); g.lineTo(to + half, 93); g.lineTo(to, 93 + half); g.lineTo(from, 93 + half);
    g.closePath();
    g.fill();
  };
  g.fillStyle = '#a8843f';
  bar(150, 362, 11);
  g.fillStyle = `rgb(${INK})`;
  bar(150, 362, 8.5);
  const k = Math.max(0, Math.min(1, left));
  if (!k) return;
  g.fillStyle = tint;
  bar(150, 150 + 212 * k, 6);
}

/** Draws all of it, and tells the stylesheet where it is. */
export function adorn() {
  for (const [name, make] of Object.entries(PIECES)) make().toBlob((b) => { if (b) document.documentElement.style.setProperty(`--${name}`, `url("${URL.createObjectURL(b)}")`); });
}
