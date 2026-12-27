import { LADDER, type Vale } from '../../vale/land';
import { BUILDINGS, HEARTHS } from '../../vale/places';
import type { Saga } from '../../vale/saga';
import { PALETTE } from '../palette';
import { Dial } from '../radar';
import { onShelf, once, order } from '../shelf';

/** The mountains fill the corners; the map stops where you can't go. One point of it is a metre. */
export const RIM = 452;
const WIDE = RIM * 2;

/**
 * The vale the way somebody would cut it into copper and rub ink and gold into it: lines where the ground is equally high, a dot
 * for every tree, hatching for wheat, and water that runs in rings along its shores.
 */
export const engraving = (land: Vale) => once('engraving', () => {
  const out = new Uint8ClampedArray(WIDE * WIDE * 4);
  const high = new Float32Array((WIDE + 1) ** 2);
  for (let j = 0; j <= WIDE; j++) for (let i = 0; i <= WIDE; i++) high[j * (WIDE + 1) + i] = land.heightAt(i - RIM, j - RIM);
  let [r, g, b] = [0, 0, 0];
  const over = (R: number, G: number, B: number, k: number) => {
    const a = k < 0 ? 0 : k > 1 ? 1 : k;
    r += (R - r) * a; g += (G - g) * a; b += (B - b) * a;
  };
  /** How much of a line runs through here, if there's one every `each` metres of height. */
  const line = (y: number, steep: number, each: number, wide: number) => {
    const f = y / each;
    return Math.max(0, 1 - (Math.abs(f - Math.round(f)) * each) / Math.max(steep, 0.02) / wide) * Math.min(1, steep * 14);
  };
  for (let j = 0; j < WIDE; j++) for (let i = 0; i < WIDE; i++) {
    const at = j * (WIDE + 1) + i;
    const y = high[at];
    const [dx, dz] = [high[at + 1] - y, high[at + WIDE + 1] - y];
    const steep = Math.hypot(dx, dz);
    const [x, z] = [i - RIM, j - RIM];
    if (y < 0) {
      [r, g, b] = [13, 30, 43];
      over(92, 158, 160, line(y + 0.35, steep, 0.7, 0.9) * Math.max(0.12, 0.7 + y * 0.16));
    } else {
      // Lit from the north-west, like every map.
      const lit = Math.max(0, Math.min(1, 0.36 + (dx + dz) * 0.42));
      [r, g, b] = [22 + lit * 58, 18 + lit * 42, 15 + lit * 22];
      over(12, 14, 12, land.coverAt(x, z, 1) * 0.55);
      if ((i + j) % 6 < 2) over(196, 156, 82, land.coverAt(x, z, 2) * 0.75);
      if (j % 5 === 0 && (i + j * 3) % 14 < 9) over(96, 142, 136, land.coverAt(x, z, 3) * 0.5);
      over(190, 178, 160, (y - 58) / 90 * lit);
      over(188, 148, 80, line(y, steep, 6, 0.85) * 0.42);
      over(226, 190, 118, line(y, steep, 30, 1.2) * 0.6);
    }
    over(232, 204, 142, Math.max(0, 1 - Math.abs(y) / Math.max(steep, 0.05) / 1.1) * 0.85);
    out.set([r, g, b, 255], (j * WIDE + i) * 4);
  }
  const dot = (x: number, z: number, size: number, lit: readonly number[], dark: readonly number[]) => {
    const reach = Math.ceil(size);
    for (let v = -reach; v <= reach; v++) for (let u = -reach; u <= reach; u++) {
      const [i, j] = [Math.round(x + RIM) + u, Math.round(z + RIM) + v];
      if (i < 0 || j < 0 || i >= WIDE || j >= WIDE || Math.hypot(u, v) > size) continue;
      out.set(u + v > 0.5 ? dark : lit, (j * WIDE + i) * 4);
    }
  };
  for (const t of land.trees) if (t.kind !== 'dead') dot(t.x, t.z, t.kind === 'pine' ? 1.6 : 2.3, t.kind === 'pine' ? [112, 120, 80] : [206, 150, 66], [20, 16, 12]);
  for (const o of land.rocks) dot(o.x, o.z, Math.min(3, o.r), [142, 134, 122], [26, 24, 24]);
  return out;
});

let sheet: HTMLCanvasElement | undefined;
/** The same, as a picture. */
export function printed(land: Vale) {
  if (sheet) return sheet;
  sheet = document.createElement('canvas');
  sheet.width = sheet.height = WIDE;
  sheet.getContext('2d')!.putImageData(new ImageData(engraving(land) as Uint8ClampedArray<ArrayBuffer>, WIDE, WIDE), 0, 0);
  return sheet;
}

const REACH = 62;
/** The country round you, in the corner of the screen, with whatever is worth walking to. */
export class Plan extends Dial {
  private roads?: Path2D;
  private last = '';

  draw(land: Vale, saga: Saga, yaw: number) {
    const me = saga.spot;
    const goal = saga.tracked?.at;
    const { hart } = saga;
    const now = [me.x.toFixed(1), me.z.toFixed(1), yaw.toFixed(2), me.yaw.toFixed(1), goal, saga.offers.length, saga.save.hearths.length, hart.state, hart.x.toFixed(0), hart.z.toFixed(0), onShelf('engraving')].join();
    if (now === this.last) return;
    this.last = now;
    const { g } = this;
    this.open(me, yaw, REACH, '#14110e');
    // It comes from another thread. Until then there are only the roads.
    if (sheet || onShelf('engraving') || !order('engraving')) {
      const [x, z] = [Math.max(-RIM, me.x - REACH * 1.05), Math.max(-RIM, me.z - REACH * 1.05)];
      const [w, h] = [Math.min(RIM, me.x + REACH * 1.05) - x, Math.min(RIM, me.z + REACH * 1.05) - z];
      if (w > 1 && h > 1) g.drawImage(printed(land), x + RIM, z + RIM, w, h, x, z, w, h);
    }
    if (!this.roads) {
      this.roads = new Path2D();
      for (const road of land.roads) road.forEach(([x, z], i) => (i ? this.roads!.lineTo(x, z) : this.roads!.moveTo(x, z)));
    }
    g.lineCap = g.lineJoin = 'round';
    for (const [wide, color] of [[4, 'rgba(12,10,8,0.8)'], [2.1, '#d8be84']] as const) { g.lineWidth = wide; g.strokeStyle = color; g.stroke(this.roads); }
    for (const b of BUILDINGS) {
      if (Math.hypot(b.x - me.x, b.z - me.z) > REACH + 12) continue;
      g.save();
      g.translate(b.x, b.z);
      g.rotate(-b.turn);
      g.fillStyle = '#120f0d';
      g.strokeStyle = '#ecd59c';
      g.lineWidth = 1.1;
      g.fillRect(-b.w / 2, -b.d / 2, b.w, b.d);
      g.strokeRect(-b.w / 2, -b.d / 2, b.w, b.d);
      g.beginPath();
      g.moveTo(-b.w / 2, 0);
      g.lineTo(b.w / 2, 0);
      g.lineWidth = 0.6;
      g.stroke();
      g.restore();
    }
    for (const h of HEARTHS) if (saga.save.hearths.includes(h.id)) this.gem(me, h.x, h.z, 2.7, '#ff9a3c');
    this.gem(me, LADDER.x, LADDER.z, 2.7, PALETTE[0].tint);
    if (hart.state === 'stand' && Math.hypot(hart.x - me.x, hart.z - me.z) > 12) this.gem(me, hart.x, hart.z, 2.7, '#e8dcc0', true);
    // Hollow: somebody close by has work, but you haven't said yes to it.
    for (const o of saga.offers) if (Math.hypot(o.at[0] - me.x, o.at[1] - me.z) < 90) this.gem(me, o.at[0], o.at[1], 3.6, '#14110e', true, '#ffd98a');
    // What you're following waits at the edge until you're near.
    if (goal) this.gem(me, goal[0], goal[1], 4.6, '#ffd98a', true, '#14110e');
    this.arrow(me.x, me.z, yaw, 5, '#ffffff');
    this.close(yaw);
  }

  private gem(me: { x: number; z: number }, x: number, z: number, size: number, color: string, held = false, rim = '#14110e') {
    const { g } = this;
    const far = Math.hypot(x - me.x, z - me.z);
    const edge = REACH - 7;
    if (far > edge) {
      if (!held) return;
      x = me.x + ((x - me.x) / far) * edge;
      z = me.z + ((z - me.z) / far) * edge;
    }
    g.save();
    g.translate(x, z);
    // It stands upright, however the land is turned.
    g.rotate(Math.PI / 4 - Math.atan2(g.getTransform().b, g.getTransform().a));
    g.fillStyle = color;
    g.strokeStyle = rim;
    g.lineWidth = 1.5;
    g.beginPath();
    g.rect(-size * 0.72, -size * 0.72, size * 1.44, size * 1.44);
    g.stroke();
    g.fill();
    if (rim !== '#14110e') { g.lineWidth = 1.1; g.stroke(); }
    g.restore();
  }
}
