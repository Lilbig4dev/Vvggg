import { SAMPLE_RATE, getCtcssFreq } from '../types/radio';

function createSoftClipCurve(amount = 1.6): Float32Array<ArrayBuffer> {
  const samples = 512;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const k = amount;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

function downsampleToInt16(input: Float32Array, inputRate: number, targetRate: number): Int16Array {
  if (inputRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputRate / targetRate;
  const outLength = Math.floor(input.length / ratio);
  const out = new Int16Array(outLength);

  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < outLength) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

export class RadioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voiceBus: GainNode | null = null;
  private radioHighpass: BiquadFilterNode | null = null;
  private radioLowpass: BiquadFilterNode | null = null;
  private radioMid: BiquadFilterNode | null = null;
  private deEmphasis: BiquadFilterNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private agc: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private silentSink: GainNode | null = null;

  private nextPlayTime = 0;
  private isCapturing = false;
  private captureHandler: ((pcm: Int16Array, rms: number) => void) | null = null;
  private isMonitoring = false;
  private monitorHandler: ((pcm: Int16Array, rms: number) => void) | null = null;

  private volume = 0.85;
  private radioFilter = true;
  private rogerBeep = true;
  private agcEnabled = true;
  private bandwidthKhz: 12.5 | 25 = 12.5;
  private squelchLevel = 0; // 0 (open) .. 9 (tight)
  private muted = false;
  private ctcssCode = 0;
  private ctcssOsc: OscillatorNode | null = null;
  private ctcssGain: GainNode | null = null;

  private replaySource: AudioBufferSourceNode | null = null;
  private activeRxSources = new Set<AudioBufferSourceNode>();
  private waveformData = new Uint8Array(128);
  private spectrumData = new Uint8Array(128);

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.72;

      this.voiceBus = this.ctx.createGain();
      this.voiceBus.gain.value = 1;

      this.radioHighpass = this.ctx.createBiquadFilter();
      this.radioHighpass.type = 'highpass';
      this.radioHighpass.frequency.value = 300;
      this.radioHighpass.Q.value = 0.75;

      this.radioLowpass = this.ctx.createBiquadFilter();
      this.radioLowpass.type = 'lowpass';
      this.radioLowpass.frequency.value = this.bandwidthKhz === 12.5 ? 3000 : 4400;
      this.radioLowpass.Q.value = 0.9;

      this.radioMid = this.ctx.createBiquadFilter();
      this.radioMid.type = 'peaking';
      this.radioMid.frequency.value = 1450;
      this.radioMid.Q.value = 1.2;
      this.radioMid.gain.value = 4.2;

      // NFM de-emphasis curve (-4.5 dB shelf above 1.9 kHz)
      this.deEmphasis = this.ctx.createBiquadFilter();
      this.deEmphasis.type = 'highshelf';
      this.deEmphasis.frequency.value = 1900;
      this.deEmphasis.gain.value = -4.5;

      // Soft FM deviation limiter
      this.shaper = this.ctx.createWaveShaper();
      this.shaper.curve = createSoftClipCurve(1.4);
      this.shaper.oversample = '2x';

      // Fast radio Automatic Gain Control (AGC)
      this.agc = this.ctx.createDynamicsCompressor();
      this.agc.threshold.value = -24;
      this.agc.knee.value = 12;
      this.agc.ratio.value = 6;
      this.agc.attack.value = 0.008;
      this.agc.release.value = 0.14;

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.rebuildVoiceChain();
      this.createNoiseBuffer();
    }
    return this.ctx;
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * 0.4);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private rebuildVoiceChain(): void {
    if (
      !this.voiceBus ||
      !this.radioHighpass ||
      !this.radioLowpass ||
      !this.radioMid ||
      !this.deEmphasis ||
      !this.shaper ||
      !this.agc ||
      !this.masterGain
    ) {
      return;
    }
    try {
      this.voiceBus.disconnect();
      this.radioHighpass.disconnect();
      this.radioMid.disconnect();
      this.deEmphasis.disconnect();
      this.radioLowpass.disconnect();
      this.shaper.disconnect();
      this.agc.disconnect();
    } catch {
      // ignore initial disconnect
    }

    let node: AudioNode = this.voiceBus;
    if (this.radioFilter) {
      node.connect(this.radioHighpass);
      this.radioHighpass.connect(this.radioMid);
      this.radioMid.connect(this.deEmphasis);
      this.deEmphasis.connect(this.radioLowpass);
      this.radioLowpass.connect(this.shaper);
      node = this.shaper;
    }
    if (this.agcEnabled) {
      node.connect(this.agc);
      node = this.agc;
    }
    node.connect(this.masterGain);
  }

  public async unlock(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    return ctx.state === 'running';
  }

  public isUnlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public setRadioFilter(enabled: boolean): void {
    this.radioFilter = enabled;
    this.rebuildVoiceChain();
  }

  public setRogerBeep(enabled: boolean): void {
    this.rogerBeep = enabled;
  }

  public setAgcEnabled(enabled: boolean): void {
    this.agcEnabled = enabled;
    this.rebuildVoiceChain();
  }

  public setBandwidthKhz(bw: 12.5 | 25): void {
    this.bandwidthKhz = bw;
    if (this.radioLowpass && this.ctx) {
      this.radioLowpass.frequency.setTargetAtTime(
        bw === 12.5 ? 3000 : 4400,
        this.ctx.currentTime,
        0.02
      );
    }
  }

  public setSquelchLevel(level: number): void {
    this.squelchLevel = Math.max(0, Math.min(9, Math.round(level)));
  }

  public readSpectrumData(): Uint8Array {
    if (!this.analyser) {
      this.spectrumData.fill(0);
      return this.spectrumData;
    }
    this.analyser.getByteFrequencyData(this.spectrumData);
    return this.spectrumData;
  }

  public setCtcssCode(code: number): void {
    this.ctcssCode = Math.max(0, Math.min(38, Math.round(code)));
    if (this.ctcssOsc && this.ctx) {
      const hz = getCtcssFreq(this.ctcssCode);
      if (hz > 0) {
        this.ctcssOsc.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.02);
      } else {
        this.stopCtcssTone();
      }
    }
  }

  public startCtcssTone(): void {
    const hz = getCtcssFreq(this.ctcssCode);
    if (hz <= 0 || this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;
    this.stopCtcssTone();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.11, ctx.currentTime + 0.03);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(ctx.currentTime);
    this.ctcssOsc = osc;
    this.ctcssGain = gain;
  }

  public stopCtcssTone(): void {
    if (this.ctcssOsc && this.ctcssGain && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.ctcssGain.gain.setTargetAtTime(0.0001, now, 0.015);
        this.ctcssOsc.stop(now + 0.08);
      } catch {
        // ignore stop race
      }
    }
    this.ctcssOsc = null;
    this.ctcssGain = null;
  }

  public playVoxWakeTone(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1000;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.01);
    gain.gain.setValueAtTime(0.18, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public async ensureMicrophone(): Promise<{ ok: boolean; error?: string }> {
    const ctx = this.ensureContext();
    if (!ctx) {
      return { ok: false, error: 'Audio is not supported in this browser.' };
    }
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // continue
      }
    }

    if (this.micStream && this.micStream.active) {
      return { ok: true };
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return { ok: false, error: 'Microphone access requires HTTPS or a supported browser.' };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });
      this.micStream = stream;

      if (this.micSource) {
        try {
          this.micSource.disconnect();
        } catch {
          // ignore
        }
      }
      if (this.processor) {
        try {
          this.processor.disconnect();
        } catch {
          // ignore
        }
      }

      this.micSource = ctx.createMediaStreamSource(stream);
      this.processor = ctx.createScriptProcessor(2048, 1, 1);
      this.silentSink = ctx.createGain();
      this.silentSink.gain.value = 0;

      this.processor.onaudioprocess = (event) => {
        if ((!this.isCapturing || !this.captureHandler) && (!this.isMonitoring || !this.monitorHandler)) {
          return;
        }
        const inputData = event.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < inputData.length; i++) {
          sumSq += inputData[i] * inputData[i];
        }
        const rms = Math.min(1, Math.sqrt(sumSq / inputData.length) * 3.2);
        const pcm = downsampleToInt16(inputData, ctx.sampleRate, SAMPLE_RATE);
        if (this.isCapturing && this.captureHandler) {
          this.captureHandler(pcm, rms);
        }
        if (this.isMonitoring && this.monitorHandler) {
          this.monitorHandler(pcm, rms);
        }
      };

      this.micSource.connect(this.processor);
      this.processor.connect(this.silentSink);
      this.silentSink.connect(ctx.destination);
      return { ok: true };
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return { ok: false, error: 'Microphone permission denied. Allow access in your browser.' };
      }
      if (name === 'NotFoundError') {
        return { ok: false, error: 'No microphone found on this device.' };
      }
      return { ok: false, error: 'Unable to open microphone.' };
    }
  }

  public startCapture(onChunk: (pcm: Int16Array, rms: number) => void): void {
    this.captureHandler = onChunk;
    this.isCapturing = true;
  }

  public stopCapture(): void {
    this.isCapturing = false;
    this.captureHandler = null;
  }

  public startMonitor(onChunk: (pcm: Int16Array, rms: number) => void): void {
    this.monitorHandler = onChunk;
    this.isMonitoring = true;
  }

  public stopMonitor(): void {
    this.isMonitoring = false;
    this.monitorHandler = null;
  }

  public resetRxStream(): void {
    this.nextPlayTime = 0;
  }

  public stopAllRxAudio(): void {
    this.nextPlayTime = 0;
    for (const src of this.activeRxSources) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    this.activeRxSources.clear();
  }

  public enqueuePcmChunk(pcmBytes: Uint8Array): number {
    const ctx = this.ensureContext();
    if (!ctx || !this.voiceBus || ctx.state !== 'running') return 0;

    const sampleCount = Math.floor(pcmBytes.byteLength / 2);
    if (sampleCount === 0) return 0;

    const floatData = new Float32Array(sampleCount);
    const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength);
    let sumSq = 0;
    for (let i = 0; i < sampleCount; i++) {
      const s = view.getInt16(i * 2, true) / 32768;
      floatData[i] = s;
      sumSq += s * s;
    }
    const rms = Math.min(1, Math.sqrt(sumSq / sampleCount) * 3.4);

    // Digital carrier squelch gate (SQL 0 = always open, SQL 1-9 = progressively tighter noise floor gate)
    const gateThreshold = this.squelchLevel * 0.014;
    if (this.squelchLevel > 0 && rms < gateThreshold) {
      return rms;
    }

    const audioBuffer = ctx.createBuffer(1, sampleCount, SAMPLE_RATE);
    audioBuffer.copyToChannel(floatData, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.voiceBus);

    const now = ctx.currentTime;
    // Maintain a small 75ms jitter buffer for glitch-free streaming
    if (this.nextPlayTime < now || this.nextPlayTime > now + 0.65) {
      this.nextPlayTime = now + 0.075;
    }

    source.start(this.nextPlayTime);
    this.nextPlayTime += audioBuffer.duration;
    this.activeRxSources.add(source);
    source.onended = () => {
      this.activeRxSources.delete(source);
    };

    return rms;
  }

  public async playClipUrl(url: string, onEnded?: () => void): Promise<boolean> {
    this.stopReplay();
    const ok = await this.unlock();
    if (!ok || !this.ctx || !this.voiceBus) return false;
    try {
      const res = await fetch(url);
      if (!res.ok) return false;
      const arr = await res.arrayBuffer();
      const decoded = await this.ctx.decodeAudioData(arr);
      this.playSquelchBurst(0.06, 0.14);
      const src = this.ctx.createBufferSource();
      src.buffer = decoded;
      src.connect(this.voiceBus);
      src.onended = () => {
        if (this.replaySource === src) {
          this.replaySource = null;
        }
        if (this.rogerBeep) {
          this.playRogerBeep();
        }
        onEnded?.();
      };
      this.replaySource = src;
      src.start(this.ctx.currentTime + 0.05);
      return true;
    } catch {
      onEnded?.();
      return false;
    }
  }

  public playLocalPcm(chunks: Int16Array[], onEnded?: () => void): void {
    this.stopReplay();
    const ctx = this.ensureContext();
    if (!ctx || !this.voiceBus || chunks.length === 0) {
      onEnded?.();
      return;
    }
    let total = 0;
    for (const c of chunks) total += c.length;
    if (total === 0) {
      onEnded?.();
      return;
    }
    const merged = new Float32Array(total);
    let offset = 0;
    for (const c of chunks) {
      for (let i = 0; i < c.length; i++) {
        merged[offset++] = c[i] / 32768;
      }
    }
    const buf = ctx.createBuffer(1, total, SAMPLE_RATE);
    buf.copyToChannel(merged, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.voiceBus);
    src.onended = () => {
      if (this.replaySource === src) this.replaySource = null;
      if (this.rogerBeep) this.playRogerBeep();
      onEnded?.();
    };
    this.replaySource = src;
    src.start(ctx.currentTime + 0.04);
  }

  public stopReplay(): void {
    if (this.replaySource) {
      try {
        this.replaySource.stop();
      } catch {
        // ignore
      }
      this.replaySource = null;
    }
  }

  public readOutputWaveform(): Uint8Array {
    if (!this.analyser) {
      this.waveformData.fill(128);
      return this.waveformData;
    }
    this.analyser.getByteTimeDomainData(this.waveformData);
    return this.waveformData;
  }

  public playTxStartBeep(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(1480, now + 0.045);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playRogerBeep(): void {
    if (!this.rogerBeep) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    const tones = [
      { freq: 1320, start: 0, dur: 0.06 },
      { freq: 990, start: 0.065, dur: 0.085 },
    ];
    for (const t of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(t.freq, now + t.start);
      gain.gain.setValueAtTime(0.0001, now + t.start);
      gain.gain.linearRampToValueAtTime(0.1, now + t.start + 0.007);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + t.start + t.dur);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + t.start);
      osc.stop(now + t.start + t.dur + 0.01);
    }
  }

  public playBusyTone(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const offset = i * 0.11;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(0.14, now + offset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.08);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.09);
    }
  }

  public playSquelchBurst(durationSec = 0.085, level = 0.11): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1850;
    filter.Q.value = 1.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + durationSec + 0.02);
  }

  public playChannelClick(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.018);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.025);
  }

  public dispose(): void {
    this.stopCapture();
    this.stopMonitor();
    this.stopCtcssTone();
    this.stopReplay();
    this.stopAllRxAudio();
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
