/** Engine, tyres and bumps, all synthesised, so there are no sound files to download. */
export class RaceSound {
  enabled = true;
  private ctx?: AudioContext;
  private out?: GainNode;
  private noise?: AudioBuffer;
  private engine?: { low: OscillatorNode; high: OscillatorNode; tone: BiquadFilterNode; gain: GainNode };
  private tyres?: GainNode;

  /** Browsers only allow sound after a click or key press, so call this from one. */
  unlock() {
    if (!this.ctx) this.build();
    void this.ctx!.resume();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (this.ctx) this.out!.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.03);
  }

  /** Call every frame. `speed` is a fraction of top speed; `slide` is how hard the tyres are complaining, 0 to 1. */
  drive(speed: number, gas: number, slide: number, running: boolean) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    // Five gears: the note climbs through each one, then drops back as the next goes in.
    const gears = [0, 0.2, 0.38, 0.58, 0.79, 1.1];
    const gear = Math.max(0, gears.findIndex((top) => speed < top) - 1);
    const revs = 0.35 + 0.65 * Math.max(0, (speed - gears[gear] * 0.55) / (gears[gear + 1] - gears[gear] * 0.55));
    const pitch = 62 + revs * 150;
    this.engine.low.frequency.setTargetAtTime(pitch / 2, t, 0.04);
    this.engine.high.frequency.setTargetAtTime(pitch, t, 0.04);
    this.engine.tone.frequency.setTargetAtTime(280 + revs * 700 + gas * 900, t, 0.05);
    this.engine.gain.gain.setTargetAtTime(running ? 0.1 + gas * 0.1 : 0, t, 0.06);
    this.tyres!.gain.setTargetAtTime(running ? slide * 0.22 : 0, t, 0.05);
  }

  beep(go: boolean) { this.note(go ? 880 : 440, go ? 0.7 : 0.22, 0.3); }
  lap() { [660, 880].forEach((f, i) => this.note(f, 0.3, 0.2, i * 0.11)); }
  win() { [523, 659, 784, 1047].forEach((f, i) => this.note(f, 0.5, 0.25, i * 0.13)); }

  bump(force: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise!;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.min(1, force * 0.09), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    source.connect(filter).connect(gain).connect(this.out!);
    source.start(t, Math.random() * 0.5, 0.3);
  }

  private note(pitch: number, length: number, volume: number, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = pitch;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(gain).connect(this.out!);
    o.start(t);
    o.stop(t + length);
  }

  private build() {
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.enabled ? 0.5 : 0;
    this.out.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    const voice = (type: OscillatorType) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.start();
      return o;
    };
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 2;
    this.engine = { low: voice('square'), high: voice('sawtooth'), tone, gain };
    this.engine.low.connect(tone);
    this.engine.high.connect(tone);
    tone.connect(gain).connect(this.out);

    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noise;
    hiss.loop = true;
    const squeal = ctx.createBiquadFilter();
    squeal.type = 'bandpass';
    squeal.frequency.value = 1500;
    squeal.Q.value = 3;
    this.tyres = ctx.createGain();
    this.tyres.gain.value = 0;
    hiss.connect(squeal).connect(this.tyres).connect(this.out);
    hiss.start();
  }
}
