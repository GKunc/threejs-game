import { ARENA_RADIUS as R, PILLARS, PLINTHS } from '../shared/config';

interface Blip { x: number; z: number; yaw: number; color: string }
/** How big it is on the screen, and how many metres the town's shows from the middle to the rim. */
const SIZE = 148;
const REACH = 23;
const TURN = Math.PI * 2;

/** The land from above on something round, with you in the middle and whatever you're looking at on top. */
export class Dial {
  protected readonly g: CanvasRenderingContext2D;
  private readonly wide: number;

  constructor(canvas: HTMLCanvasElement) {
    this.wide = canvas.width = canvas.height = SIZE * Math.min(2, devicePixelRatio || 1);
    this.g = canvas.getContext('2d')!;
  }

  /** From here until `close`, everything is drawn where it is, in metres. */
  protected open(me: { x: number; z: number }, yaw: number, reach: number, under: string) {
    const { g, wide } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, wide, wide);
    g.save();
    g.beginPath();
    g.arc(wide / 2, wide / 2, wide / 2 - 1, 0, TURN);
    g.clip();
    g.fillStyle = under;
    g.fillRect(0, 0, wide, wide);
    g.translate(wide / 2, wide / 2);
    g.scale(wide / 2 / reach, wide / 2 / reach);
    g.rotate(yaw);
    g.translate(-me.x, -me.z);
  }

  /** Darker towards the frame, and a letter where north is. */
  protected close(yaw: number) {
    const { g, wide } = this;
    g.restore();
    const c = wide / 2;
    const shade = g.createRadialGradient(c, c, c * 0.62, c, c, c);
    shade.addColorStop(0, 'rgba(6,8,14,0)');
    shade.addColorStop(1, 'rgba(6,8,14,0.78)');
    g.fillStyle = shade;
    g.beginPath();
    g.arc(c, c, c - 1, 0, TURN);
    g.fill();
    g.font = `600 ${wide * 0.085}px Cinzel, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#e9d196';
    g.fillText('N', c + Math.sin(yaw) * c * 0.86, c - Math.cos(yaw) * c * 0.86);
  }

  protected disc(x: number, z: number, r: number, color: string) {
    this.g.beginPath();
    this.g.arc(x, z, r, 0, TURN);
    this.g.fillStyle = color;
    this.g.fill();
  }

  /** Points the way they face. Nobody's yaw of nought is up the page. */
  protected arrow(x: number, z: number, yaw: number, size: number, color: string) {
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
    g.strokeStyle = 'rgba(9,11,17,0.95)';
    g.lineWidth = size * 0.24;
    g.lineJoin = 'round';
    g.stroke();
    g.fill();
    g.restore();
  }
}

/** The bastion in the old town, and everybody on it. */
export class Radar extends Dial {
  /** Gives back how far off the nearest of the others is. */
  draw(me: { x: number; z: number }, others: Blip[], yaw: number) {
    const { g } = this;
    // Water, and the bastion standing in it, with the sun laid into its floor.
    this.open(me, yaw, REACH, 'rgba(10,26,38,0.94)');
    this.disc(0, 0, R, '#2b2620');
    g.strokeStyle = 'rgba(224,197,135,0.5)';
    g.lineWidth = 0.16;
    for (const r of [6, 6.6, R - 1.4]) { g.beginPath(); g.arc(0, 0, r, 0, TURN); g.stroke(); }
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TURN;
      g.moveTo(Math.sin(a) * 6.6, Math.cos(a) * 6.6);
      g.lineTo(Math.sin(a) * (i % 2 ? 9 : 12), Math.cos(a) * (i % 2 ? 9 : 12));
    }
    g.stroke();
    for (const p of [...PILLARS, ...PLINTHS]) {
      this.disc(p.x, p.z, p.r + 0.15, '#0d0f16');
      g.lineWidth = 0.22;
      g.stroke();
    }
    g.beginPath();
    g.arc(0, 0, R, 0, TURN);
    g.lineWidth = 0.4;
    g.strokeStyle = '#e0c587';
    g.stroke();

    let nearest = Infinity;
    for (const o of others) {
      const [dx, dz] = [o.x - me.x, o.z - me.z];
      const far = Math.hypot(dx, dz);
      nearest = Math.min(nearest, far);
      const held = Math.min(1, (REACH - 2) / Math.max(far, 0.01));
      this.arrow(me.x + dx * held, me.z + dz * held, o.yaw, 1.6, o.color);
    }
    this.arrow(me.x, me.z, yaw, 1.9, '#ffffff');
    this.close(yaw);
    return nearest;
  }
}
