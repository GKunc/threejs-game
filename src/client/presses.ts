/**
 * Which keys are down, one tick of the game at a time.
 *
 * Thumbs are quicker than a busy phone. Between two ticks a key can go down and up again, or come up and go down again, and just looking at it
 * would miss both. So every press gets a tick of its own, with one before it in which the key is up. A second one waits its turn.
 */
export class Presses {
  private held = 0;
  /** Pressed, and not passed on yet: once, and once more after that. */
  private first = 0;
  private second = 0;
  /** What the last tick was told. */
  private told = 0;

  down(k: number) {
    this.held |= k;
    this.second |= this.first & k;
    this.first |= k;
  }
  up(k: number) { this.held &= ~k; }

  /** For the next tick. */
  take() {
    // Still down as far as the game knows, so it has to come up first.
    const late = this.first & this.told, now = this.first & ~late, again = this.second & now;
    this.told = ((this.held & ~again) | now) & ~late;
    this.first = late | again;
    this.second &= ~again;
    return this.told;
  }

  /** Everything up, and nothing waiting. */
  clear() { this.held = this.first = this.second = this.told = 0; }
}
