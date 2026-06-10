/**
 * audio.js — Web Audio manager. Single AudioContext (unlocked on first
 * gesture), master/music/sfx buses, procedurally synthesized placeholder
 * SFX (no audio files ship with the project), ±5% pitch variance on
 * repeats, and a seamless procedural music loop with a boss-intensity layer.
 */
import { CONFIG } from '../config.js';

export class AudioMan {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.musicOn = false;
    this._musicTimer = null;
    this._intensity = 0;          // 0..1, boss layer fade
    this._intensityGain = null;
    this._step = 0;
  }

  /** Create / resume the context. Call from a user-gesture handler. */
  unlock() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = CONFIG.MASTER_VOL;
      this.master.connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = CONFIG.MUSIC_VOL;
      this.musicBus.connect(this.master);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = CONFIG.SFX_VOL;
      this.sfxBus.connect(this.master);
      this._intensityGain = this.ctx.createGain();
      this._intensityGain.gain.value = 0;
      this._intensityGain.connect(this.musicBus);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  /** Fade the boss-intensity music layer in (1) or out (0). */
  setIntensity(v) {
    this._intensity = v;
    if (this._intensityGain && this.ctx) {
      this._intensityGain.gain.linearRampToValueAtTime(
        v * 0.5, this.ctx.currentTime + 1.2
      );
    }
  }

  // ── SFX synthesis helpers ────────────────────────────────────────────────

  _vary(f) {
    const v = CONFIG.PITCH_VARIANCE;
    return f * (1 + (Math.random() * 2 - 1) * v);
  }

  _env(gainNode, t0, attack, decay, peak = 1) {
    const g = gainNode.gain;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(Math.max(peak, 0.0001), t0 + attack);
    g.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }

  _osc(type, freq, t0, dur, peak, freqEnd = null, dest = null) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (freqEnd !== null) o.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 1), t0 + dur);
    this._env(g, t0, 0.005, dur, peak);
    o.connect(g).connect(dest || this.sfxBus);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  _noise(t0, dur, peak, filterFreq = 2000, type = 'lowpass', dest = null) {
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = filterFreq;
    const g = this.ctx.createGain();
    this._env(g, t0, 0.003, dur, peak);
    src.connect(f).connect(g).connect(dest || this.sfxBus);
    src.start(t0);
  }

  /** Play a named SFX. All sounds are synthesized — replace freely. */
  play(name) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    switch (name) {
      case 'hit1': this._noise(t, 0.08, 0.5, this._vary(900)); this._osc('square', this._vary(160), t, 0.07, 0.25, 60); break;
      case 'hit2': this._noise(t, 0.09, 0.55, this._vary(1100)); this._osc('square', this._vary(190), t, 0.08, 0.28, 70); break;
      case 'hit3': this._noise(t, 0.14, 0.7, this._vary(1400)); this._osc('square', this._vary(120), t, 0.13, 0.4, 40); break;
      case 'whiff': this._noise(t, 0.07, 0.12, this._vary(2400), 'bandpass'); break;
      case 'jump': this._osc('triangle', this._vary(280), t, 0.12, 0.25, 520); break;
      case 'doublejump': this._osc('triangle', this._vary(360), t, 0.14, 0.3, 760); this._noise(t, 0.06, 0.1, 3000, 'highpass'); break;
      case 'dash': this._noise(t, 0.16, 0.3, this._vary(1800), 'bandpass'); break;
      case 'land': this._noise(t, 0.07, 0.25, 500); break;
      case 'hurt': this._osc('sawtooth', this._vary(220), t, 0.18, 0.4, 90); this._noise(t, 0.1, 0.3, 800); break;
      case 'enemydeath': this._osc('sawtooth', this._vary(160), t, 0.3, 0.4, 40); this._noise(t, 0.25, 0.35, 600); break;
      case 'orb': this._osc('sine', this._vary(880), t, 0.1, 0.22, 1320); this._osc('sine', this._vary(1320), t + 0.05, 0.12, 0.16, 1760); break;
      case 'bigorb': this._osc('sine', 660, t, 0.12, 0.3, 990); this._osc('sine', 990, t + 0.08, 0.15, 0.25, 1480); this._osc('sine', 1320, t + 0.16, 0.2, 0.2, 1980); break;
      case 'gateopen': this._osc('triangle', 196, t, 0.4, 0.3, 392); this._osc('triangle', 294, t + 0.15, 0.45, 0.3, 588); break;
      case 'swap': this._noise(t, 0.25, 0.4, 2600, 'highpass'); this._osc('sine', 440, t, 0.3, 0.3, 1760); break;
      case 'uitick': this._osc('square', 1200, t, 0.03, 0.08); break;
      case 'uiconfirm': this._osc('square', 880, t, 0.06, 0.12, 1320); break;
      case 'spiritgun': this._osc('sawtooth', this._vary(180), t, 0.35, 0.5, 900); this._noise(t, 0.3, 0.4, 3000, 'highpass'); break;
      case 'shotgun': for (let i = 0; i < 3; i++) this._noise(t + i * 0.02, 0.12, 0.35, this._vary(1200)); break;
      case 'spiritwave': this._osc('sawtooth', 90, t, 0.8, 0.6, 700); this._noise(t, 0.7, 0.5, 1200); break;
      case 'windscar': this._noise(t, 0.4, 0.55, this._vary(900), 'bandpass'); this._osc('sawtooth', this._vary(140), t, 0.4, 0.4, 50); break;
      case 'ironreaver': this._noise(t, 0.2, 0.45, this._vary(2200), 'bandpass'); break;
      case 'backlash': this._osc('sine', 220, t, 0.5, 0.4, 880); this._noise(t + 0.1, 0.5, 0.5, 1000); break;
      case 'parry': this._osc('square', this._vary(1760), t, 0.15, 0.3, 880); break;
      case 'charge': this._osc('sawtooth', 80, t, 0.5, 0.25, 320); break;
      case 'shockwave': this._noise(t, 0.3, 0.6, 300); this._osc('sine', 60, t, 0.3, 0.5, 30); break;
      case 'alert': this._osc('square', 700, t, 0.07, 0.18, 1050); break;
      case 'bossdeath': this._osc('sawtooth', 110, t, 0.9, 0.6, 30); this._noise(t, 0.8, 0.6, 500); break;
      case 'clear': [523, 659, 784, 1047].forEach((f, i) => this._osc('triangle', f, t + i * 0.12, 0.5, 0.3)); break;
      case 'title': this._osc('triangle', 392, t, 0.4, 0.25, 784); break;
      default: break;
    }
  }

  // ── Procedural music loop ────────────────────────────────────────────────
  // Dark synthwave vamp: bass eighth-notes + airy pad + sparse lead.
  // Scheduled bar-by-bar so the loop is seamless; the boss layer adds a
  // driving arpeggio routed through _intensityGain.

  startMusic() {
    if (!this.ready || this.musicOn) return;
    this.musicOn = true;
    this._step = 0;
    const scheduleBar = () => {
      if (!this.musicOn) return;
      const t0 = this.ctx.currentTime + 0.05;
      this._scheduleBar(t0);
      const barDur = (60 / 92) * 4; // 92 bpm, 4 beats
      this._musicTimer = setTimeout(scheduleBar, barDur * 1000 - 60);
    };
    scheduleBar();
  }

  stopMusic() {
    this.musicOn = false;
    if (this._musicTimer) clearTimeout(this._musicTimer);
  }

  _scheduleBar(t0) {
    const bpm = 92;
    const beat = 60 / bpm;
    const bar = this._step % 4;
    // i–VI–III–VII in C minor
    const roots = [130.81, 103.83, 155.56, 116.54];
    const root = roots[bar];

    // bass eighths
    for (let i = 0; i < 8; i++) {
      const t = t0 + i * beat * 0.5;
      const f = i % 4 === 3 ? root * 1.5 : root;
      this._osc('sawtooth', f / 2, t, 0.22, 0.16, null, this.musicBus);
    }
    // pad triad, one per bar
    for (const ratio of [1, 1.1892, 1.4983]) {
      this._osc('triangle', root * ratio, t0, beat * 3.6, 0.05, null, this.musicBus);
    }
    // sparse lead every other bar
    if (bar % 2 === 1) {
      const seq = [2, 1.4983, 1.1892, 1];
      seq.forEach((r, i) => {
        this._osc('sine', root * r * 2, t0 + beat * (i * 0.5 + 1.5), 0.3, 0.06, null, this.musicBus);
      });
    }
    // boss intensity layer: 16th-note arp
    for (let i = 0; i < 16; i++) {
      const t = t0 + i * beat * 0.25;
      const ratios = [1, 1.1892, 1.4983, 2];
      this._osc('square', root * ratios[i % 4] * 2, t, 0.1, 0.12, null, this._intensityGain);
    }
    this._step++;
  }
}
