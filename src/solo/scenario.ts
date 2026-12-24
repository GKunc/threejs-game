/** A spot to walk to, drawn as a column of light. */
export interface Marker { x: number; y: number; z: number; r: number }
/** Warns that somebody is about to strike: a ring that closes from 1 to 0. */
export interface Cue {
  by: number;
  left: number;
  /** Radius of the ground the blow will cover, when it's worth showing. */
  reach?: number;
  /** How far up it to draw the closing ring. */
  up?: number;
  /** Only this far to each side of straight ahead, in radians. */
  fan?: number;
  /** Straight ahead, and nowhere else. */
  lane?: { long: number; half: number };
}
export interface Tally { label: string; xp: number }
export interface Boss {
  name: string; hp: number; maxHp: number;
  /** The shares of its health at which it changes how it fights. */
  turns?: number[];
  /** Which colour its health is shown in. */
  hue?: number;
  /** It isn't somebody at all, but something to keep burning. */
  fire?: boolean;
}

/** Somebody talking, or setting an exercise. Words in {braces} are controls, shown as keys or as button names. */
export interface Panel {
  title: string;
  text: string;
  /** A correction, when the last attempt nearly worked. */
  hint: string;
  done: number;
  /** 0 when there's nothing to count. */
  total: number;
}

/** Everything the screen shows about what's going on right now. */
export interface Status {
  panel?: Panel;
  /** How a fight stands, in a few words. */
  line: string;
  /** Ticks left, in a fight against the clock. */
  left?: number;
  boss?: Boss;
  marker?: Marker;
  cue?: Cue;
}
