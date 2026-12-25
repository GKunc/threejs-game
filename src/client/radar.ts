import { ARENA_RADIUS as R, PILLARS, PLINTHS } from '../shared/config';

interface Blip { x: number; z: number; yaw: number; color: string }
/** How many metres it shows from the middle to the rim, and how big it is on the screen. */
const REACH = 23;
const SIZE = 132;

/** The floor from above, with you in the middle and whatever you're looking at on top. */
export class Radar {
  private readonly g: CanvasRenderingContext2D;
  private readonly fine = Math.min(2, devicePixelRatio || 1);

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = canvas.height = SIZE * this.fine;
    this.g = canvas.getContext('2d')!;
  }

  /** Gives back how far off the nearest of the others is. */
  draw(me: { x: number; z: number }, others: Blip[], yaw: number) {
    const { g } = this;
    const k = (SIZE / 2 / REACH) * this.fine;
    const c = (SIZE / 2) * this.fine;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c * 2, c * 2);
    g.save();
    g.beginPath();
    g.arc(c, c, c - 2 * this.fine, 0, Math.PI * 2);
    g.clip();
    // Water, and the bastion standing in it.
    g.fillStyle = 'rgba(24,52,60,0.78)';
    g.fillRect(0, 0, c * 2, c * 2);
    g.translate(c, c);
    g.scale(k, k);
    g.rotate(yaw);
    g.translate(-me.x, -me.z);
    const disc = (x: number, z: number, r: number, color: string) => { g.beginPath(); g.arc(x, z, r, 0, Math.PI * 2); g.fillStyle = color; g.fill(); };
    disc(0, 0, R, 'rgba(196,181,150,0.62)');
    disc(0, 0, 6, 'rgba(120,86,66,0.5)');
    for (const p of [...PILLARS, ...PLINTHS]) disc(p.x, p.z, p.r + 0.15, 'rgba(36,32,30,0.85)');
    g.beginPath();
    g.arc(0, 0, R, 0, Math.PI * 2);
    g.lineWidth = 0.5;
    g.strokeStyle = 'rgba(255,248,232,0.9)';
    g.stroke();

    let nearest = Infinity;
    for (const o of others) {
      const [dx, dz] = [o.x - me.x, o.z - me.z];
      const far = Math.hypot(dx, dz);
      nearest = Math.min(nearest, far);
      const held = Math.min(1, (REACH - 2) / Math.max(far, 0.01));
      this.arrow(me.x + dx * held, me.z + dz * held, o.yaw, 1.55, o.color);
    }
    this.arrow(me.x, me.z, yaw, 1.9, '#ffffff');
    g.restore();
    return nearest;
  }

  /** Points the way they face. Nobody's yaw of nought is up the page. */
  private arrow(x: number, z: number, yaw: number, size: number, color: string) {
    const { g } = this;
    g.save();
    g.translate(x, z);
    g.rotate(-yaw);
    g.beginPath();
    g.moveTo(0, -size);
    g.lineTo(size * 0.72, size * 0.8);
    g.lineTo(0, size * 0.42);
    g.lineTo(-size * 0.72, size * 0.8);
    g.closePath();
    g.fillStyle = color;
    g.strokeStyle = 'rgba(10,12,16,0.9)';
    g.lineWidth = 0.4;
    g.fill();
    g.stroke();
    g.restore();
  }
}
