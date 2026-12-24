import { store } from './store';

/** Every sound is synthesised, so there are no audio files to download. */
export class Sound {
  enabled = store.get('sound') !== 'off';
  private ctx?: AudioContext;
  private out?: GainNode;
  private noise?: AudioBuffer;
  private hum?: { gain: GainNode; osc: OscillatorNode };
  private rain?: GainNode;
  private wind?: { gain: GainNode; band: BiquadFilterNode };

  /** Browsers only allow sound after a click or key press, so call this from one. */
  unlock() {
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.out = ctx.createGain();
      const squash = ctx.createDynamicsCompressor();
      this.out.connect(squash).connect(ctx.destination);
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.startHum();
      this.startWind();
      this.startRain();
    }
    void this.ctx.resume();
    this.setEnabled(this.enabled);
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    store.set('sound', on ? 'on' : 'off');
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.03);
  }

  /** Your own blade's hum: louder and higher the faster it moves. */
  setHum(volume: number, energy: number) {
    if (!this.hum || !this.ctx) return;
    this.hum.gain.gain.setTargetAtTime(volume * (0.035 + energy * 0.09), this.ctx.currentTime, 0.05);
    this.hum.osc.detune.setTargetAtTime(energy * 500, this.ctx.currentTime, 0.04);
  }

  /** Air going past: a breath of it out on the isles, a rush of it when you fly. */
  setWind(volume: number, speed: number) {
    if (!this.wind || !this.ctx) return;
    this.wind.gain.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.35);
    this.wind.band.frequency.setTargetAtTime(Math.max(90, 240 + speed * 700), this.ctx.currentTime, 0.3);
  }

  swing(volume: number, heavy: boolean) {
    this.whoosh(volume * 0.5, heavy ? 260 : 420, heavy ? 1500 : 1900, heavy ? 0.3 : 0.2);
    this.tone(volume * 0.16, 'sawtooth', heavy ? 95 : 130, heavy ? 190 : 240, 0.2, 900);
  }
  hit(volume: number) {
    this.whoosh(volume * 0.8, 1600, 180, 0.18);
    this.tone(volume * 0.4, 'square', 170, 50, 0.16, 700);
  }
  clash(volume: number, bright: boolean) {
    this.whoosh(volume * 0.7, 5200, 1800, 0.16);
    for (const f of bright ? [1240, 1870, 2790] : [680, 1130]) this.tone(volume * 0.14, 'triangle', f, f * 0.985, bright ? 0.6 : 0.25);
  }
  push(volume: number) {
    this.tone(volume * 0.8, 'sine', 150, 34, 0.45);
    this.whoosh(volume * 0.6, 900, 120, 0.4);
  }
  pull(volume: number) {
    this.tone(volume * 0.5, 'sine', 50, 210, 0.35);
    this.whoosh(volume * 0.4, 150, 1300, 0.3);
  }
  whirl(volume: number) {
    this.whoosh(volume * 0.8, 300, 2100, 0.5);
    this.tone(volume * 0.22, 'sawtooth', 90, 300, 0.45, 1000);
  }
  flash(volume: number) {
    this.whoosh(volume * 0.8, 900, 5200, 0.3);
    this.tone(volume * 0.2, 'triangle', 420, 1700, 0.3);
  }
  /** Something went right: two glass notes, or a whole rising chord for something big. */
  chime(volume: number, grand = false) {
    (grand ? [523, 659, 784, 1046, 1318] : [784, 1046]).forEach((f, i) => {
      this.tone(volume * 0.2, 'triangle', f, f * 0.998, grand ? 1.5 : 0.5, 0, i * 0.09);
      this.tone(volume * 0.06, 'sine', f * 2.76, f * 2.75, grand ? 0.8 : 0.3, 0, i * 0.09);
    });
  }
  /** Somewhere new: a slow open chord. */
  discover() {
    [196, 294, 392, 587, 880].forEach((f, i) => {
      this.tone(0.16, 'triangle', f, f * 0.999, 2.8 - i * 0.2, 1800, i * 0.17);
      this.tone(0.07, 'sine', f * 2, f * 1.998, 1.8, 0, i * 0.17);
    });
  }
  /** One of the Hours talking: a run of small wound-up notes, as many as the line is long. */
  voice(words: number, pitch: number) {
    const scale = [0, 2, 4, 7, 9, 12];
    let step = 2;
    for (let i = 0; i < Math.min(14, 4 + words * 0.6); i++) {
      step = Math.max(0, Math.min(5, step + Math.round((Math.random() - 0.5) * 3)));
      const f = pitch * 2 ** (scale[step] / 12);
      const at = i * 0.13 + (i % 5 === 4 ? 0.1 : 0);
      this.tone(0.07, 'triangle', f, f * (Math.random() < 0.3 ? 1.12 : 0.99), 0.16, 0, at);
      this.tone(0.025, 'square', f * 2, f * 2, 0.05, 2400, at);
    }
  }
  gong(volume: number) {
    for (const [f, g] of [[82, 0.45], [123, 0.25], [207, 0.16], [331, 0.1], [524, 0.05]]) this.tone(volume * g, 'sine', f * 1.04, f, 3.4);
    this.whoosh(volume * 0.35, 900, 200, 1.1);
  }
  crumble(volume: number) {
    this.tone(volume * 0.8, 'sine', 110, 28, 0.8);
    for (let i = 0; i < 7; i++) this.tone(volume * 0.22, 'square', 90 + Math.random() * 140, 40, 0.12 + Math.random() * 0.2, 500, i * 0.06 + Math.random() * 0.04);
    this.whoosh(volume * 0.7, 1200, 160, 0.9);
  }
  /** A fight lost. */
  toll(volume: number) {
    for (const [f, g] of [[98, 0.4], [147, 0.16], [233, 0.1]]) this.tone(volume * g, 'sine', f, f * 0.985, 2.2);
  }
  jump(volume: number) { this.whoosh(volume * 0.22, 300, 900, 0.14); }
  dash(volume: number) { this.whoosh(volume * 0.5, 700, 2400, 0.2); }
  shatter(volume: number) {
    this.whoosh(volume * 0.5, 7000, 3000, 0.3);
    for (let i = 0; i < 9; i++) this.tone(volume * 0.07, 'triangle', 1500 + Math.random() * 3600, 1400, 0.18 + Math.random() * 0.4, 0, i * 0.035);
  }
  bell(volume: number) {
    for (const [r, g] of [[1, 0.35], [2.01, 0.2], [2.74, 0.14], [4.1, 0.07]]) this.tone(volume * g, 'sine', 196 * r, 195 * r, 2.6);
  }

  // ---------- The Undervale

  /** Steady rain, on everything. */
  setRain(volume: number) {
    if (!this.rain || !this.ctx) return;
    this.rain.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.8);
  }
  /** One brass hoof: a clack on stone, a thud on grass. */
  hoof(volume: number, hard: boolean) {
    const f = 0.9 + Math.random() * 0.2;
    if (hard) this.tone(volume * 0.5, 'triangle', 620 * f, 380 * f, 0.05, 2600);
    this.tone(volume, 'sine', (hard ? 180 : 120) * f, 46, 0.09);
    this.whoosh(volume * 0.4, hard ? 2400 : 700, 200, 0.06);
  }
  /** `pitch` 1 is a dog's, less is bigger. */
  growl(volume: number, pitch: number) {
    for (const [r, g, d] of [[1, 0.5, 0], [1.34, 0.3, 0.02], [0.52, 0.4, 0]]) this.tone(volume * g, 'sawtooth', 128 * pitch * r, 62 * pitch * r, 0.55 / pitch ** 0.4, 620 * pitch + 180, d);
    this.whoosh(volume * 0.3, 500 * pitch, 180, 0.4);
  }
  /** A heron, if a heron were as big as a door. */
  croak(volume: number) {
    for (let i = 0; i < 5; i++) this.tone(volume * 0.4, 'sawtooth', 340 - i * 14, 190, 0.075, 1100, i * 0.085);
    this.whoosh(volume * 0.3, 2400, 700, 0.42);
  }
  /** A lot of glass, moving that had been still. */
  waking(volume: number) {
    for (const [f, d] of [[110, 0], [164.8, 0.35], [220, 0.7], [261.6, 1.05], [329.6, 1.4]]) {
      this.tone(volume * 0.16, 'sine', f, f * 1.003, 3.2, 0, d);
      this.tone(volume * 0.05, 'triangle', f * 4, f * 4.02, 1.4, 0, d + 0.05);
    }
    this.whoosh(volume * 0.4, 260, 3200, 1.7);
  }
  /** One of the Nine, on its own note. */
  stone(volume: number, note: number) {
    const f = 220 * 2 ** ([0, 2, 3, 5, 7, 8, 10, 12, 14][note % 9] / 12);
    for (const [r, g] of [[1, 0.22], [2, 0.08], [3.01, 0.05]]) this.tone(volume * g, 'sine', f * r, f * r * 1.004, 1.25);
  }
  /** The line itself, when it sounds. */
  song(volume: number) {
    this.tone(volume * 0.34, 'sine', 880, 220, 0.45);
    this.tone(volume * 0.2, 'triangle', 1318, 330, 0.35);
    this.whoosh(volume * 0.4, 5200, 900, 0.28);
  }
  /** What a fight with one of the great ones sounds like underneath. Kept low: it's there to be felt. */
  drum(step: number, phase: number) {
    const beat = step % 8;
    if (beat === 0 || beat === 3 || (phase > 0 && beat === 6)) this.tone(0.3, 'sine', beat ? 74 : 86, 38, 0.24);
    if (phase > 0 && beat % 2) this.whoosh(0.035, 5200, 3600, 0.05);
    if (beat === 0) {
      const f = [73.4, 73.4, 87.3, 65.4][Math.floor(step / 8) % 4];
      for (const r of [1, 1.5]) this.tone(0.075, 'sawtooth', f * r, f * r * 0.997, 2.1, 300 + phase * 120);
    }
    if (phase > 1 && beat === 4) this.tone(0.05, 'triangle', 587, 554, 0.7, 1800);
  }
  /** Two notes, the second one higher. Nothing brass can resist it. */
  whistle() {
    this.tone(0.14, 'sine', 1180, 1240, 0.16);
    this.tone(0.17, 'sine', 1260, 1780, 0.34, 0, 0.17);
  }
  coin() { for (let i = 0; i < 4; i++) this.tone(0.07, 'triangle', 2300 + Math.random() * 1500, 2200, 0.13, 0, i * 0.055); }
  pluck() {
    this.whoosh(0.16, 2600, 900, 0.1);
    this.tone(0.1, 'triangle', 660, 655, 0.4);
  }
  drink() { for (let i = 0; i < 3; i++) this.tone(0.2, 'sine', 210 + i * 40, 420 + i * 60, 0.11, 0, i * 0.19); }
  creak() {
    for (let i = 0; i < 6; i++) this.tone(0.07, 'sawtooth', 150 + i * 22 + Math.random() * 40, 120 + i * 30, 0.13, 900, i * 0.1);
  }
  tick() { this.tone(0.05, 'triangle', 900, 780, 0.05); }
  page() { this.whoosh(0.2, 3600, 1500, 0.16); }
  bird(volume: number) {
    const f = 2300 + Math.random() * 1500;
    const n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) this.tone(volume, 'sine', f * (1 + Math.random() * 0.2), f * (0.8 + Math.random() * 0.5), 0.09, 0, i * 0.12);
  }
  cricket(volume: number) { for (let i = 0; i < 7; i++) this.tone(volume * 0.7, 'sine', 4300, 4250, 0.035, 0, i * 0.06); }
  /** A few notes on something with strings, from nowhere in particular. */
  strum(volume: number, late: boolean) {
    const scale = [0, 2, 3, 5, 7, 9, 10, 12, 14, 15];
    let step = 3 + Math.floor(Math.random() * 4);
    let when = 0;
    const notes = 6 + Math.floor(Math.random() * 5);
    for (let i = 0; i < notes; i++) {
      step = Math.max(0, Math.min(scale.length - 1, step + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)]));
      // It finds its way home in the end.
      const f = (late ? 146.8 : 196) * 2 ** (scale[i === notes - 1 ? 0 : step] / 12);
      this.tone(volume * 0.1, 'triangle', f, f * 0.999, 1.9, 1500, when);
      this.tone(volume * 0.035, 'sine', f * 2, f * 1.999, 1.1, 0, when);
      if (i % 3 === 0) this.tone(volume * 0.07, 'triangle', (late ? 73.4 : 98) * (i % 2 ? 1.5 : 1), (late ? 73.4 : 98) * (i % 2 ? 1.5 : 1), 2.6, 800, when);
      when += [0.34, 0.34, 0.68, 0.51][Math.floor(Math.random() * 4)];
    }
  }

  private startRain() {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise!;
    source.loop = true;
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 1400;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 6200;
    this.rain = ctx.createGain();
    this.rain.gain.value = 0;
    source.connect(high).connect(low).connect(this.rain).connect(this.out!);
    source.start();
  }

  private startWind() {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise!;
    source.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.55;
    band.frequency.value = 260;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(band).connect(gain).connect(this.out!);
    source.start();
    this.wind = { gain, band };
  }

  private startHum() {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 480;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 82;
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 11;
    const depth = ctx.createGain();
    depth.gain.value = 18;
    wobble.connect(depth).connect(osc.detune);
    osc.connect(low).connect(gain).connect(this.out!);
    osc.start();
    wobble.start();
    this.hum = { gain, osc };
  }

  private tone(volume: number, type: OscillatorType, from: number, to: number, length: number, lowpass = 0, delay = 0) {
    if (!this.ctx || !this.enabled || volume < 0.004) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + length);
    if (lowpass) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lowpass;
      o.connect(f).connect(g).connect(this.out!);
    } else {
      o.connect(g).connect(this.out!);
    }
    o.start(t);
    o.stop(t + length);
  }

  private whoosh(volume: number, from: number, to: number, length: number) {
    if (!this.ctx || !this.enabled || volume < 0.004) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise!;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + length);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0005, t);
    g.gain.exponentialRampToValueAtTime(volume, t + length * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0005, t + length);
    s.connect(f).connect(g).connect(this.out!);
    s.start(t, Math.random() * 0.5);
    s.stop(t + length);
  }
}
