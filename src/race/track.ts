/** Where the road goes, as [x, z] in metres. The road curves smoothly past these points; move them to redraw the circuit. */
const LAYOUT: Array<[number, number]> = [
  [-102, 156], [34, 156], [170, 156], [299, 150], [333, 58], [272, -24], [177, 10], [92, 17], [58, -75], [119, -156],
  [51, -238], [-85, -221], [-177, -163], [-122, -61], [-177, 10], [-292, -24], [-364, 65], [-323, 153], [-221, 156],
];

/** Tarmac runs this far either side of the middle; the walls stand at WALL. Between them is grass. */
export const HALF_WIDTH = 8.5;
export const WALL = 14;
/** Distance between samples along the road. */
export const STEP = 2;

export interface Sample {
  x: number; z: number;
  /** Unit vector along the road. The right-hand side is (-tz, tx). */
  tx: number; tz: number;
  /** How sharply the road bends here, in 1/metres. Positive bends right. */
  bend: number;
  /** Where the racing line runs, in metres right of the middle. */
  line: number;
  /** How sharply the racing line bends here. Always positive. */
  lineBend: number;
}

export const TRACK: Sample[] = build();
export const LENGTH = TRACK.length * STEP;

/** The sample at an index that may run past either end of the lap. */
export function sample(i: number): Sample {
  const n = TRACK.length;
  return TRACK[((Math.round(i) % n) + n) % n];
}

/** A point on the road, `along` metres past the start line and `side` metres right of the middle. */
export function place(along: number, side: number) {
  const s = sample(Math.floor(along / STEP));
  const rest = along - Math.floor(along / STEP) * STEP;
  return { x: s.x + s.tx * rest - s.tz * side, z: s.z + s.tz * rest + s.tx * side, heading: Math.atan2(s.tz, s.tx) };
}

/**
 * Finds where a car is on the road, searching outwards from where it was a moment ago. Searching nearby
 * instead of everywhere is what stops a car jumping to another part of the lap that passes close by.
 */
export function locate(x: number, z: number, from: number) {
  const gap = (i: number) => (sample(i).x - x) ** 2 + (sample(i).z - z) ** 2;
  let i = from;
  while (gap(i + 1) < gap(i)) i++;
  while (gap(i - 1) < gap(i)) i--;
  const s = sample(i);
  const dx = x - s.x;
  const dz = z - s.z;
  return { index: i, along: i * STEP + dx * s.tx + dz * s.tz, side: -dx * s.tz + dz * s.tx };
}

function build(): Sample[] {
  const dense = spline(LAYOUT, 60);
  const middle = resample(dense);
  const n = middle.length;
  const at = <T>(list: T[], i: number) => list[(i + n) % n];

  const tangents = middle.map((_, i) => unit(at(middle, i - 1), at(middle, i + 1)));

  // The racing line: pull a string tight around the lap without letting it leave the tarmac.
  const line = new Array<number>(n).fill(0);
  const room = HALF_WIDTH - 1.8;
  const point = (i: number): [number, number] => {
    const [x, z] = at(middle, i);
    const [tx, tz] = at(tangents, i);
    return [x - tz * at(line, i), z + tx * at(line, i)];
  };
  const REACH = 9;
  for (let pass = 0; pass < 260; pass++) {
    for (let i = 0; i < n; i++) {
      const [ax, az] = point(i - REACH);
      const [bx, bz] = point(i + REACH);
      const [x, z] = point(i);
      const [tx, tz] = tangents[i];
      const pull = ((ax + bx) / 2 - x) * -tz + ((az + bz) / 2 - z) * tx;
      line[i] = Math.max(-room, Math.min(room, line[i] + pull * 0.5));
    }
  }

  return middle.map(([x, z], i) => ({
    x, z, tx: tangents[i][0], tz: tangents[i][1],
    bend: turn(at(middle, i - 3), [x, z], at(middle, i + 3)),
    line: line[i],
    lineBend: Math.abs(turn(point(i - 4), point(i), point(i + 4))),
  }));
}

/** A closed cubic B-spline. It rounds corners off gently, with no sudden changes in how hard you have to steer. */
function spline(knots: Array<[number, number]>, perKnot: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const n = knots.length;
  for (let i = 0; i < n; i++) {
    const near = [0, 1, 2, 3].map((k) => knots[(i + k) % n]);
    for (let j = 0; j < perKnot; j++) {
      const t = j / perKnot;
      const w = [(1 - t) ** 3, 3 * t ** 3 - 6 * t ** 2 + 4, -3 * t ** 3 + 3 * t ** 2 + 3 * t + 1, t ** 3];
      out.push([0, 1].map((axis) => near.reduce((sum, p, k) => sum + (p[axis] * w[k]) / 6, 0)) as [number, number]);
    }
  }
  return out;
}

/** Spaces the points evenly. The spacing is stretched very slightly so that a whole number of steps fits the lap. */
function resample(points: Array<[number, number]>): Array<[number, number]> {
  const lengths = points.map((p, i) => dist(p, points[(i + 1) % points.length]));
  const total = lengths.reduce((a, b) => a + b, 0);
  const count = Math.round(total / STEP);
  // Scaling the whole circuit makes the spacing exactly STEP.
  const scale = (count * STEP) / total;
  const out: Array<[number, number]> = [];
  let i = 0;
  let passed = 0;
  for (let k = 0; k < count; k++) {
    const want = (k / count) * total;
    while (passed + lengths[i] < want) passed += lengths[i++];
    const t = (want - passed) / lengths[i];
    const a = points[i];
    const b = points[(i + 1) % points.length];
    out.push([(a[0] + (b[0] - a[0]) * t) * scale, (a[1] + (b[1] - a[1]) * t) * scale]);
  }
  return out;
}

function dist(a: [number, number], b: [number, number]) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }

function unit(a: [number, number], b: [number, number]): [number, number] {
  const d = dist(a, b);
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
}

/** One over the radius of the circle through three points. Positive when they bend right. */
function turn(a: [number, number], b: [number, number], c: [number, number]) {
  const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  return (2 * cross) / (dist(a, b) * dist(b, c) * dist(a, c));
}
