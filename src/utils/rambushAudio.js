// Rambush — Synthesized Web Audio SFX Engine (Zero external dependencies)

class RambushAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 0.7;
    try {
      const saved = JSON.parse(localStorage.getItem("argon_cb_rambush_audio_v1") || "null");
      if (saved && typeof saved === "object") {
        if (typeof saved.muted === "boolean") this.muted = saved.muted;
        if (typeof saved.volume === "number") this.volume = Math.max(0, Math.min(1, saved.volume));
      }
    } catch {
      // ignore
    }
  }

  _persist() {
    try {
      localStorage.setItem(
        "argon_cb_rambush_audio_v1",
        JSON.stringify({ muted: this.muted, volume: this.volume })
      );
    } catch {
      // ignore
    }
  }

  setMuted(next) {
    this.muted = Boolean(next);
    this._persist();
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, Number(v) || 0));
    this._persist();
  }

  _ensureCtx() {
    if (this.muted || this.volume <= 0.001) return null;
    if (typeof window === "undefined") return null;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx || this.ctx.state === "closed") {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  suspend() {
    try {
      if (this.ctx && this.ctx.state === "running") {
        this.ctx.suspend().catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  _tone(freqStart, freqEnd, duration, type = "sine", gainPeak = 0.25, delay = 0) {
    try {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
      if (freqEnd && freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
      }
      const peak = Math.max(0.001, gainPeak * this.volume);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    } catch {
      // ignore audio failures
    }
  }

  _noise(duration, filterFreq = 800, gainPeak = 0.18, delay = 0, band = "lowpass") {
    try {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const t0 = ctx.currentTime + delay;
      const sampleCount = Math.max(128, Math.floor(ctx.sampleRate * duration));
      const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        ch[i] = Math.random() * 2 - 1;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const flt = ctx.createBiquadFilter();
      flt.type = band;
      flt.frequency.setValueAtTime(filterFreq, t0);
      const g = ctx.createGain();
      const peak = Math.max(0.001, gainPeak * this.volume);
      g.gain.setValueAtTime(peak, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      src.connect(flt);
      flt.connect(g);
      g.connect(ctx.destination);
      src.start(t0);
      src.stop(t0 + duration + 0.02);
    } catch {
      // ignore audio failures
    }
  }

  // Heavy stone-slab entrance slam
  playStoneSlam() {
    this._tone(105, 34, 0.36, "triangle", 0.55, 0);
    this._tone(68, 28, 0.42, "sine", 0.5, 0);
    this._noise(0.28, 420, 0.32, 0.01, "lowpass");
  }

  // Subtle side drawer slide thud
  playWingLock() {
    this._tone(160, 72, 0.16, "triangle", 0.24, 0);
    this._noise(0.1, 600, 0.12, 0, "lowpass");
  }

  // Crisp stone-tile clack during initial entrance wave
  playTileClack(step = 0, total = 25) {
    const frac = Math.min(1, step / Math.max(1, total));
    const base = 290 + frac * 220;
    this._tone(base, base * 0.72, 0.055, "triangle", 0.11, 0);
    this._noise(0.025, 1600, 0.06, 0, "bandpass");
  }

  playMarkX() {
    this._tone(520, 260, 0.045, "triangle", 0.14, 0);
    this._noise(0.022, 1800, 0.05, 0, "bandpass");
  }

  playUnmark() {
    this._tone(340, 240, 0.04, "sine", 0.09, 0);
  }

  playPlaceGuard(streak = 1) {
    const semi = Math.min(10, Math.max(0, streak - 1));
    const mult = Math.pow(2, semi / 12);
    this._tone(392 * mult, 523.25 * mult, 0.14, "triangle", 0.22, 0);
    this._tone(587.33 * mult, 783.99 * mult, 0.18, "sine", 0.16, 0.03);
  }

  playRegionClear() {
    this._tone(523.25, 523.25, 0.16, "triangle", 0.18, 0);
    this._tone(659.25, 659.25, 0.18, "triangle", 0.18, 0.06);
    this._tone(783.99, 783.99, 0.26, "sine", 0.2, 0.12);
  }

  playMistake() {
    this._tone(185, 92, 0.24, "sawtooth", 0.18, 0);
    this._tone(140, 76, 0.28, "triangle", 0.22, 0.04);
  }

  playShieldBlock() {
    this._tone(640, 920, 0.12, "triangle", 0.22, 0);
    this._tone(960, 720, 0.22, "sine", 0.18, 0.04);
  }

  playCompassPing() {
    this._tone(784, 1046.5, 0.24, "sine", 0.2, 0);
    this._tone(1174.66, 1567.98, 0.28, "sine", 0.12, 0.05);
  }

  playBroomSweep() {
    this._noise(0.28, 1200, 0.18, 0, "bandpass");
    this._tone(340, 620, 0.18, "sine", 0.14, 0.02);
  }

  playBossHit() {
    this._tone(190, 58, 0.22, "square", 0.22, 0);
    this._tone(480, 760, 0.16, "triangle", 0.18, 0.03);
    this._noise(0.14, 950, 0.22, 0, "lowpass");
  }

  playVictoryFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      this._tone(f, f * 1.01, idx === 3 ? 0.45 : 0.18, "triangle", 0.24, idx * 0.09);
      this._tone(f * 0.5, f * 0.5, idx === 3 ? 0.45 : 0.18, "sine", 0.16, idx * 0.09);
    });
  }

  // Bathroom-tile peel fall clatter
  playTileFall(step = 0, total = 25) {
    const frac = Math.min(1, step / Math.max(1, total));
    const base = 360 - frac * 140;
    this._tone(base, base * 0.58, 0.09, "triangle", 0.12, 0);
    this._noise(0.055, 720, 0.09, 0, "bandpass");
  }

  // Re-brick stone cover clack
  playTileRebrick(step = 0, total = 25) {
    const frac = Math.min(1, step / Math.max(1, total));
    const base = 220 + frac * 170;
    this._tone(base, base * 0.85, 0.065, "triangle", 0.13, 0);
    this._noise(0.03, 1350, 0.07, 0, "bandpass");
  }

  playCoinSwap() {
    this._tone(420, 620, 0.06, "sine", 0.11, 0);
  }

  playCoinInvalid() {
    this._tone(240, 175, 0.08, "triangle", 0.14, 0);
    this._tone(175, 220, 0.07, "triangle", 0.1, 0.08);
  }

  // Bright metallic coin pling scaling up with combo, plus soft poof
  playCoinPling(combo = 1, matchLen = 3) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];
    const root = scale[Math.min(scale.length - 1, Math.max(0, combo - 1))];
    this._tone(root, root * 1.015, 0.19, "sine", 0.18, 0);
    this._tone(root * 2, root * 2.01, 0.14, "triangle", 0.11, 0.015);
    if (matchLen >= 4) {
      this._tone(root * 1.5, root * 1.5, 0.24, "sine", 0.13, 0.045);
    }
    this._noise(0.11, 1400, 0.09, 0.17, "bandpass");
  }

  playClashMilestone(isOvercharge = false) {
    if (isOvercharge) {
      this._tone(659.25, 659.25, 0.18, "triangle", 0.2, 0);
      this._tone(880, 880, 0.2, "triangle", 0.2, 0.06);
      this._tone(1318.51, 1318.51, 0.34, "sine", 0.24, 0.12);
    } else {
      this._tone(587.33, 587.33, 0.16, "triangle", 0.19, 0);
      this._tone(880, 1174.66, 0.28, "sine", 0.21, 0.07);
    }
  }

  playClashEnd(won = true) {
    if (won) {
      this._tone(523.25, 659.25, 0.16, "triangle", 0.24, 0);
      this._tone(783.99, 1046.5, 0.34, "triangle", 0.26, 0.08);
      this._noise(0.16, 1800, 0.12, 0.05, "bandpass");
    } else {
      this._tone(260, 196, 0.14, "sawtooth", 0.14, 0);
      this._tone(210, 140, 0.2, "triangle", 0.16, 0.12);
    }
  }

  // Cinematic Stasis tape-stop pitch drop + icy crystal shimmer
  playStasisFreeze() {
    this._tone(1320, 990, 0.14, "sine", 0.14, 0);
    this._tone(580, 48, 0.48, "sawtooth", 0.18, 0.04);
    this._tone(290, 38, 0.52, "triangle", 0.22, 0.06);
    this._noise(0.24, 900, 0.1, 0.03, "lowpass");
  }

  // Snappy frost-shatter resume whoosh
  playStasisResume() {
    this._tone(190, 740, 0.14, "triangle", 0.18, 0);
    this._tone(880, 1320, 0.12, "sine", 0.12, 0.03);
    this._noise(0.11, 2200, 0.1, 0, "bandpass");
  }
}

export const rambushAudio = new RambushAudio();
