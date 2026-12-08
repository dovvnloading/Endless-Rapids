import { buildNightChorus, nightAmbienceGain } from './night-audio.js';

/** A lightweight, entirely procedural soundscape. No network or audio files. */
export class RiverAudio {
  constructor() {
    this.context = null;
    this.volume = 0.65;
    this.muted = false;
    this.sources = new Set();
    this.nodes = [];
    this.available = true;
    this._started = false;
    this._lastPaddle = 0;
    this._runningTime = 0;
    this._lastThunder = -20;
    this._lightningHigh = false;
    this.lighting = 'day';
  }

  async start() {
    try {
      const AudioContext = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      if (!AudioContext) {
        this.available = false;
        return false;
      }
      if (!this.context) this.context = new AudioContext({ latencyHint: 'interactive' });
      if (this.context.state === 'suspended') await this.context.resume();
      if (this._started) return true;
      this._started = true;
      this._buildSoundscape();
      this._applyVolume(0.8);
      return true;
    } catch {
      this.available = false;
      return false;
    }
  }

  _remember(node) {
    this.nodes.push(node);
    return node;
  }

  _gain(value = 1) {
    const gain = this._remember(this.context.createGain());
    gain.gain.value = value;
    return gain;
  }

  _filter(type, frequency, q = 0.7) {
    const filter = this._remember(this.context.createBiquadFilter());
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    return filter;
  }

  _noiseBuffer(seconds = 5, brown = false) {
    const context = this.context;
    const buffer = context.createBuffer(2, context.sampleRate * seconds, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      let previous = 0;
      for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1;
        previous = (previous + white * 0.022) / 1.022;
        data[i] = brown ? previous * 3.6 : white;
      }
      // Crossfade the seam so looping noise never produces a click.
      const fade = Math.min(4096, Math.floor(data.length / 8));
      for (let i = 0; i < fade; i++) {
        const blend = i / fade;
        data[data.length - fade + i] = data[data.length - fade + i] * (1 - blend) + data[i] * blend;
      }
    }
    return buffer;
  }

  _loop(buffer, destination) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(destination);
    source.start();
    this.sources.add(source);
    return source;
  }

  _buildSoundscape() {
    const context = this.context;
    this.master = this._gain(0);
    const compressor = this._remember(context.createDynamicsCompressor());
    compressor.threshold.value = -16;
    compressor.knee.value = 15;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.02;
    compressor.release.value = 0.35;
    this.master.connect(compressor);
    compressor.connect(context.destination);

    this.ambience = this._gain(1);
    this.ambience.connect(this.master);
    this.effects = this._gain(0.75);
    this.effects.connect(this.master);
    this.white = this._noiseBuffer(5.3);
    this.brown = this._noiseBuffer(6.7, true);

    this.riverGain = this._gain(0.28);
    this.riverFilter = this._filter('lowpass', 760);
    const riverHighpass = this._filter('highpass', 90);
    this.riverFilter.connect(riverHighpass);
    riverHighpass.connect(this.riverGain);
    this.riverGain.connect(this.ambience);
    this._loop(this.brown, this.riverFilter);

    this.sprayGain = this._gain(0.018);
    const sprayFilter = this._filter('bandpass', 2300, 0.55);
    sprayFilter.connect(this.sprayGain);
    this.sprayGain.connect(this.ambience);
    this._loop(this.white, sprayFilter);

    this.windGain = this._gain(0.034);
    this.windFilter = this._filter('lowpass', 340, 0.4);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.ambience);
    this._loop(this.white, this.windFilter);

    this.rainGain = this._gain(0);
    const rainFilter = this._filter('highpass', 1500, 0.4);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.ambience);
    this._loop(this.white, rainFilter);

    this.rapidGain = this._gain(0);
    this.rapidFilter = this._filter('bandpass', 520, 0.6);
    this.rapidFilter.connect(this.rapidGain);
    this.rapidGain.connect(this.ambience);
    this._loop(this.brown, this.rapidFilter);

    this.nightGain = this._gain(0);
    this.nightGain.connect(this.ambience);
    // Build lazily when the first night is selected; day-only sessions do
    // not allocate a second stereo ambience buffer.
    if(this.lighting==='night')this._ensureNightChorus();

    this.padGain = this._gain(0.065);
    const padFilter = this._filter('lowpass', 450, 0.4);
    padFilter.connect(this.padGain);
    this.padGain.connect(this.ambience);
    // Open D/A/E harmonics: quiet, expansive and deliberately without a beat.
    [73.416, 110, 164.814].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      oscillator.detune.value = index === 1 ? -4 : 3;
      const voiceGain = this._gain(index === 0 ? 0.4 : 0.22);
      oscillator.connect(voiceGain);
      voiceGain.connect(padFilter);
      oscillator.start();
      this.sources.add(oscillator);
    });
  }

  _ensureNightChorus() {
    if(this.nightSource||!this.nightGain||!this.context)return;
    const channels=buildNightChorus(this.context.sampleRate);
    const buffer=this.context.createBuffer(2,channels[0].length,this.context.sampleRate);
    for(let i=0;i<2;i++)buffer.copyToChannel(channels[i],i);
    this.nightSource=this._loop(buffer,this.nightGain);
  }
  setLighting(value) {
    this.lighting=value==='night'?'night':'day';
    if(this.lighting==='night')this._ensureNightChorus();
    else if(this.nightGain&&this.context)this.nightGain.gain.setTargetAtTime(0,this.context.currentTime,.35);
  }
  setMuted(value) {
    this.muted = Boolean(value);
    this._applyVolume();
  }

  setVolume(value) {
    if (!Number.isFinite(Number(value))) return;
    this.volume = Math.max(0, Math.min(1, Number(value)));
    this._applyVolume();
  }

  _applyVolume(duration = 0.12) {
    if (!this.master || !this.context) return;
    const now = this.context.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, now, Math.max(0.015, duration / 3));
  }

  update({ speed = 0, boosting = false, steer = 0, mode = 'menu', paused = false, weather = null, rapid = null, bracing = false } = {}, dt = 0) {
    if (!this._started || !this.context || this.context.state !== 'running') return;
    const context = this.context;
    const now = context.currentTime;
    const running = !paused && mode !== 'menu' && mode !== 'title';
    const velocity = Math.max(0, Math.min(1, speed / 30));
    const intensity = Math.max(0, Math.min(1, rapid?.intensity || 0));
    const rain = Math.max(0, Math.min(1, weather?.rain || 0));
    const wind = Math.max(0, Math.min(1, Math.abs(weather?.wind || 0) / 2));
    this.ambience.gain.setTargetAtTime(paused ? 0.34 : 1, now, 0.35);
    this.riverGain.gain.setTargetAtTime(running ? 0.22 + velocity * 0.28 : 0.16, now, 0.4);
    this.riverFilter.frequency.setTargetAtTime(500 + velocity * 1000 + intensity * 800 + (boosting ? 300 : 0), now, 0.25);
    this.sprayGain.gain.setTargetAtTime(running ? 0.012 + velocity * 0.043 + intensity * 0.045 : 0.012, now, 0.3);
    this.rapidGain.gain.setTargetAtTime(running ? intensity * 0.25 : 0, now, 0.5);
    this.rapidFilter.frequency.setTargetAtTime(400 + intensity * 650, now, 0.4);
    this.rainGain.gain.setTargetAtTime(rain * 0.055, now, 1.2);
    this.windGain.gain.setTargetAtTime(0.025 + wind * 0.055, now, 1);
    this.windFilter.frequency.setTargetAtTime(300 + wind * 480, now, 0.8);
    this.padGain.gain.setTargetAtTime(paused || !running ? 0.075 : 0.045, now, 1);
    this.nightGain.gain.setTargetAtTime(nightAmbienceGain({lighting:this.lighting,paused,weather,rapid,speed}),now,.7);
    if (running) {
      this._runningTime += Math.max(0, Math.min(0.25, dt));
      const interval = bracing ? 1.8 : boosting ? 0.55 : 1.18 - Math.abs(steer) * 0.27;
      if (this._runningTime - this._lastPaddle > interval) {
        this._lastPaddle = this._runningTime;
        this._splash(0.055, 0.24, 900 + velocity * 600);
      }
      const lightning = (weather?.lightning || 0) > 0.25;
      if (lightning && !this._lightningHigh && this._runningTime - this._lastThunder > 6) {
        this._lastThunder = this._runningTime;
        this._thunder();
      }
      this._lightningHigh = lightning;
    }
  }

  _thunder() {
    if (!this.context || !this.brown || this.muted) return;
    const now = this.context.currentTime;
    const source = this.context.createBufferSource();
    source.buffer = this.brown;
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.exponentialRampToValueAtTime(75, now + 3.4);
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.44, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 1.4);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.8);
    source.connect(filter); filter.connect(gain); gain.connect(this.effects);
    source.start(now); source.stop(now + 3.9);
    this.sources.add(source);
    source.onended = () => {
      source.disconnect(); filter.disconnect(); gain.disconnect();
      this.sources.delete(source);
    };
  }

  _tone(frequency, start, length, volume = 0.1, type = 'sine', endFrequency, pan = 0) {
    if (!this.context || !this.effects) return;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, start + length);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.035, length * 0.15));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    oscillator.connect(gain);
    const panner = pan && this.context.createStereoPanner ? this.context.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panner);
      panner.connect(this.effects);
    } else gain.connect(this.effects);
    oscillator.start(start);
    oscillator.stop(start + length + 0.02);
    this.sources.add(oscillator);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
      panner?.disconnect();
      this.sources.delete(oscillator);
    };
  }

  _splash(volume = 0.1, duration = 0.35, frequency = 1200) {
    if (!this.context || !this.effects || !this.white) return;
    const context = this.context;
    const now = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = this.white;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(frequency, now);
    filter.frequency.exponentialRampToValueAtTime(frequency * 0.5, now + duration);
    filter.Q.value = 0.6;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.effects);
    source.start(now, Math.random() * 3);
    source.stop(now + duration + 0.02);
    this.sources.add(source);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
      this.sources.delete(source);
    };
  }

  play(type, detail = {}) {
    if (!this._started || !this.context || this.context.state !== 'running' || this.muted) return;
    const now = this.context.currentTime;
    if (type === 'sighting') {
      // A quiet bank-local cue leaves the whitewater and navigation sounds clear.
      const pan = detail.side === 1 ? -.55 : .55;
      if (detail.kind === 'bigfoot' || detail.kind === 'tracks') {
        this._tone(138, now, .16, .04, 'triangle', 72, pan);
        this._tone(108, now + .34, .2, .027, 'triangle', 61, pan);
      } else if (detail.kind === 'heron' || detail.kind === 'otters') {
        this._tone(960, now, .17, .024, 'sine', 1420, pan);
        this._tone(1280, now + .23, .24, .018, 'sine', 740, pan);
      } else {
        this._tone(659.25, now, .48, .024, 'sine', undefined, pan);
        this._tone(880, now + .13, .65, .018, 'sine', undefined, pan);
      }
    } else if (type === 'gate') {
      this._tone(587.33, now, 0.62, 0.075);
      this._tone(880, now + 0.075, 0.8, 0.05);
      this._splash(0.045, 0.3, 1700);
    } else if (type === 'hit') {
      this._tone(115, now, 0.21, 0.22, 'triangle', 48);
      this._splash(0.28, 0.55, 1400);
    } else if (type === 'near-miss') {
      this._tone(440, now, 0.25, 0.035, 'sine', 660);
      this._splash(0.07, 0.25, 1900);
    } else if (type === 'pickup') {
      [440, 587.33, 880].forEach((note, index) => this._tone(note, now + index * 0.07, 0.65, 0.055));
    } else if (type === 'boost') {
      this._splash(0.12, 0.85, 650);
      this._tone(73.416, now, 0.65, 0.08, 'sine', 110);
    } else if (type === 'biome') {
      [146.83, 220, 293.66, 440].forEach((note, index) => this._tone(note, now + index * 0.18, 2.5, 0.055));
    } else if (type === 'rapid-warning') {
      this._tone(220, now, 0.32, 0.045, 'triangle');
      this._tone(293.66, now + 0.22, 0.5, 0.035);
    } else if (type === 'rapid-start') {
      this._splash(0.13, 1.1, 580);
    } else if (type === 'rapid-clear') {
      const notes = detail.clean ? [440, 659.25, 880] : [440, 587.33];
      notes.forEach((note, index) => this._tone(note, now + index * 0.10, 0.8, 0.055));
    } else if (type === 'perfect-brace') {
      this._splash(0.10, 0.3, 1900);
      this._tone(740, now, 0.23, 0.05, 'sine', 1108);
    } else if (type === 'gameover') {
      [293.66, 220, 146.83].forEach((note, index) => this._tone(note, now + index * 0.22, 1.7, 0.075));
    } else if (type === 'start' || type === 'launch') {
      this._tone(146.83, now, 1.2, 0.07);
      this._tone(220, now + 0.16, 1.3, 0.06);
      this._tone(440, now + 0.34, 1.5, 0.04);
    } else if (type === 'click') {
      this._tone(700, now, 0.045, 0.025);
    }
  }

  dispose() {
    for (const source of this.sources) {
      try { source.stop(); } catch { /* One-shots may have completed already. */ }
      try { source.disconnect(); } catch { /* A detached node is already clean. */ }
    }
    for (const node of this.nodes) {
      try { node.disconnect(); } catch { /* An unsupported node needs no cleanup. */ }
    }
    this.sources.clear();
    this.nodes = [];
    if (this.context && this.context.state !== 'closed') this.context.close().catch(() => {});
    this.context = null;
    this.nightSource=null;this.nightGain=null;
    this._started = false;
  }
}
