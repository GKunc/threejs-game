import { store } from './store';

/** Every sound is synthesised, so there are no audio files to download. */
export class Sound {
  enabled = store.get('sound') !== 'off';
  private ctx?: AudioContext;
  private out?: GainNode;
  private noise?: AudioBuffer;
  private hum?: { gain: GainNode; osc: OscillatorNode };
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
    this.wind.band.frequency.setTargetAtTime(240 + speed * 700, this.ctx.currentTime, 0.3);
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
