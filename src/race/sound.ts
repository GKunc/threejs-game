/** Engine, tyres and bumps, all synthesised, so there are no sound files to download. */
export class RaceSound {
  enabled = true;
  private ctx?: AudioContext;
  private out?: GainNode;
  private noise?: AudioBuffer;
  private engine?: { low: OscillatorNode; high: OscillatorNode; tone: BiquadFilterNode; gain: GainNode };
  private tyres?: GainNode;
  private rush?: GainNode;
  private grind?: GainNode;

  /** Browsers only allow sound after a click or key press, so call this from one. */
  unlock() {
    if (!this.ctx) this.build();
    void this.ctx!.resume();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (this.ctx) this.out!.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.03);
  }

  /** Call every frame. Everything runs from 0 to 1; `slide` is how hard the tyres are complaining. */
  drive({ revs, gas, slide, nitro, scrape, shifting }: { revs: number; gas: number; slide: number; nitro: number; scrape: number; shifting: boolean }, running: boolean) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    const on = Number(running);
    const pitch = 48 + revs * 190;
    this.engine.low.frequency.setTargetAtTime(pitch / 2, t, 0.025);
    this.engine.high.frequency.setTargetAtTime(pitch, t, 0.025);
    this.engine.tone.frequency.setTargetAtTime(240 + revs * 900 + gas * 1000 + nitro * 700, t, 0.04);
    // The engine goes quiet for a moment while the next gear goes in.
    this.engine.gain.gain.setTargetAtTime(on * (shifting ? 0.05 : 0.09 + gas * 0.11), t, shifting ? 0.01 : 0.05);
    this.tyres!.gain.setTargetAtTime(on * slide * 0.26, t, 0.05);
    this.rush!.gain.setTargetAtTime(on * nitro * 0.5, t, nitro ? 0.05 : 0.18);
    this.grind!.gain.setTargetAtTime(on * scrape * 0.3, t, 0.03);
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

    // Tyres, nitro and scraping are all the same hiss, each with a different band let through.
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noise;
    hiss.loop = true;
    hiss.start();
    const band = (pitch: number, narrow: number) => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = pitch;
      filter.Q.value = narrow;
      const level = ctx.createGain();
      level.gain.value = 0;
      hiss.connect(filter).connect(level).connect(this.out!);
      return level;
    };
    this.tyres = band(1350, 5);
    this.rush = band(520, 0.8);
    this.grind = band(3400, 1.4);
  }
}
