/** The subset of an AudioBuffer needed to track its playhead, measured in seconds. */
interface TimedBuffer {
  readonly duration: number;
}
/** One Web Audio buffer source. Each call to play creates a fresh one-shot source. */
interface BufferVoice<B, D> {
  buffer: B | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  readonly playbackRate: { value: number };
  connect(destination: D): unknown;
  disconnect(): void;
  start(when?: number, offset?: number, duration?: number): void;
  stop(when?: number): void;
  addEventListener(type: "ended", listener: () => void): void;
  removeEventListener(type: "ended", listener: () => void): void;
}

/** A live or offline audio context providing a clock and one-shot buffer sources. */
export interface BufferPlaybackContext<B, D> {
  readonly currentTime: number;
  createBufferSource(): BufferVoice<B, D>;
}

/**
 * Plays an audio buffer into a caller-owned node, such as a GainNode, analyser or
 * positional panner. The optional authored clip offset and duration, playback positions,
 * and loop bounds are in buffer seconds.
 */
export class AudioBufferPlayer<B extends TimedBuffer, D> {
  /** Called after the active voice finishes naturally or reaches its scheduled stop. */
  onEnded?: () => void;
  private voice?: BufferVoice<B, D>;
  private ended?: () => void;
  private offset: number;
  private readonly clipOffset: number;
  private readonly clipDuration: number | undefined;
  private anchor = 0;
  private stopAt = Infinity;
  private remaining: number;
  private rate = 1;
  private cents = 0;
  private loop = false;
  private start = 0;
  private end: number;

  constructor(
    private readonly context: BufferPlaybackContext<B, NoInfer<D>>,
    private buffer: B,
    private readonly destination: D,
    clip: { readonly offset?: number; readonly duration?: number } = {},
  ) {
    if (!Number.isFinite(buffer.duration) || buffer.duration <= 0)
      throw new RangeError("An audio buffer needs a positive finite duration.");
    const offset = clip.offset ?? 0;
    if (!Number.isFinite(offset) || offset < 0 || offset > buffer.duration)
      throw new RangeError("Invalid audio clip offset.");
    if (
      clip.duration !== undefined &&
      (!Number.isFinite(clip.duration) || clip.duration < 0)
    )
      throw new RangeError("Invalid audio clip duration.");
    this.offset = this.clipOffset = offset;
    this.clipDuration = clip.duration;
    this.remaining = clip.duration ?? Infinity;
    this.end = buffer.duration;
  }

  /** Replaces the decoded buffer and resets transport to the authored clip. Pass true to start the replacement immediately. */
  setBuffer(buffer: B, autoplay = false): this {
    if (!Number.isFinite(buffer.duration) || buffer.duration <= 0)
      throw new RangeError("An audio buffer needs a positive finite duration.");
    const end = this.end === this.buffer.duration ? buffer.duration : this.end;
    if (
      this.clipOffset > buffer.duration ||
      this.start >= end ||
      end > buffer.duration
    )
      throw new RangeError(
        "The replacement buffer cannot contain the authored clip offset and loop interval.",
      );
    this.stop();
    this.buffer = buffer;
    this.end = end;
    if (autoplay) this.play();
    return this;
  }

  /** Creates an idle player sharing the decoded buffer. Copies the authored clip, pitch and loop settings. Each clone owns its voice and playhead. */
  clone(destination: D = this.destination): AudioBufferPlayer<B, D> {
    const copy = new AudioBufferPlayer<B, D>(
      this.context,
      this.buffer,
      destination,
      { offset: this.clipOffset, duration: this.clipDuration },
    );
    copy.rate = this.rate;
    copy.cents = this.cents;
    copy.loop = this.loop;
    copy.start = this.start;
    copy.end = this.end;
    return copy;
  }

  private resetClip(): void {
    this.offset = this.clipOffset;
    this.remaining = this.clipDuration ?? Infinity;
  }

  /** True from play until pause, stop, or natural completion. */
  get playing(): boolean {
    return this.voice !== undefined;
  }
  /** Current position, with elapsed context time converted at the active playback rate. */
  get position(): number {
    return this.bufferPosition(this.offset + this.advance);
  }

  private get advance(): number {
    if (!this.voice) return 0;
    return Math.min(
      this.remaining,
      Math.max(
        0,
        Math.min(this.stopAt, this.context.currentTime) - this.anchor,
      ) * this.effectiveRate,
    );
  }

  private savePosition(): void {
    const elapsed = this.advance;
    this.offset = this.bufferPosition(this.offset + elapsed);
    this.remaining -= elapsed;
  }

  private bufferPosition(p: number): number {
    if (this.loop && p >= this.end)
      return this.start + ((p - this.end) % (this.end - this.start));
    return Math.min(this.buffer.duration, p);
  }

  /** Source seconds advanced per context second. Changes apply at the current playhead. */
  get playbackRate(): number {
    return this.rate;
  }
  set playbackRate(rate: number) {
    if (!Number.isFinite(rate) || rate <= 0)
      throw new RangeError("Playback rate must be finite and positive.");
    this.setPitch(rate, this.cents);
  }

  /** Pitch shift in cents, combined with playbackRate for both rendering and the tracked playhead. */
  get detune(): number {
    return this.cents;
  }
  set detune(cents: number) {
    this.setPitch(this.rate, cents);
  }

  private get effectiveRate(): number {
    return Math.fround(this.rate * 2 ** (this.cents / 1200));
  }

  private setPitch(rate: number, cents: number): void {
    const effective = Math.fround(rate * 2 ** (cents / 1200));
    if (!Number.isFinite(effective) || effective <= 0)
      throw new RangeError(
        "Detuned playback rate must be finite and positive.",
      );
    this.savePosition();
    this.anchor = Math.max(this.anchor, this.context.currentTime);
    if (this.voice) this.voice.playbackRate.value = effective;
    this.rate = rate;
    this.cents = cents;
  }

  /** Enables or disables looping over [start,end); playback before start is preserved as an introduction. */
  setLoop(enabled: boolean, start = 0, end = this.buffer.duration): void {
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start >= end ||
      end > this.buffer.duration
    )
      throw new RangeError("Invalid audio loop interval.");
    const p = this.position,
      active = this.playing;
    const delay = Math.max(0, this.anchor - this.context.currentTime);
    const stopAt = this.stopAt;
    if (active) this.pause();
    this.loop = enabled;
    this.start = start;
    this.end = end;
    this.offset = p;
    if (active) {
      this.play(undefined, delay);
      if (Number.isFinite(stopAt))
        this.stop(Math.max(0, stopAt - this.context.currentTime));
    }
  }

  /** Plays from the paused position or an explicit offset, after an optional delay in context seconds. An optional duration bounds the source in buffer seconds. Resuming preserves the remaining duration; an explicit offset starts a new interval. */
  play(offset?: number, delay = 0, duration?: number): void {
    if (this.voice) return;
    const remaining =
      duration ??
      (offset === undefined ? this.remaining : (this.clipDuration ?? Infinity));
    if (duration !== undefined && (!Number.isFinite(duration) || duration < 0))
      throw new RangeError("Invalid audio playback duration.");
    offset ??= this.position;
    if (!Number.isFinite(offset) || offset < 0 || offset > this.buffer.duration)
      throw new RangeError("Invalid audio playback offset.");
    if (!Number.isFinite(delay) || delay < 0)
      throw new RangeError("Invalid audio playback delay.");
    const when = this.context.currentTime + delay;
    const startOffset = this.bufferPosition(offset);
    const voice = this.context.createBufferSource();
    voice.buffer = this.buffer;
    voice.loop = this.loop;
    voice.loopStart = this.start;
    voice.loopEnd = this.end;
    voice.playbackRate.value = this.effectiveRate;
    const ended = () => {
      if (this.voice === voice) {
        this.release(false);
        this.resetClip();
        this.onEnded?.();
      }
    };
    voice.addEventListener("ended", ended);
    try {
      voice.connect(this.destination);
      if (Number.isFinite(remaining))
        voice.start(delay ? when : 0, startOffset, remaining);
      else voice.start(delay ? when : 0, startOffset);
    } catch (error) {
      voice.removeEventListener("ended", ended);
      voice.disconnect();
      throw error;
    }
    this.remaining = remaining;
    this.offset = startOffset;
    this.voice = voice;
    this.ended = ended;
    this.anchor = when;
  }

  /** Stops the active one-shot source and preserves its position for play(). */
  pause(): void {
    this.savePosition();
    this.release(true);
  }
  /** Stops now or after a delay in context seconds. A later call replaces the scheduled stop. */
  stop(delay = 0): void {
    if (!Number.isFinite(delay) || delay < 0)
      throw new RangeError("Invalid audio stop delay.");
    if (delay > 0 && this.voice) {
      const when = this.context.currentTime + delay;
      this.voice.stop(when);
      this.stopAt = when;
      return;
    }
    this.release(true);
    this.resetClip();
  }
  private release(stop: boolean): void {
    const voice = this.voice;
    if (!voice) return;
    this.voice = undefined;
    this.stopAt = Infinity;
    voice.removeEventListener("ended", this.ended!);
    this.ended = undefined;
    if (stop) voice.stop();
    voice.disconnect();
  }
}

/** Web Audio AnalyserNode methods used to read byte-valued spectra. */
export interface AudioSpectrumNode {
  fftSize: number;
  readonly frequencyBinCount: number;
  getByteFrequencyData(array: Uint8Array<ArrayBuffer>): void;
}

/** Reads frequency magnitudes from an analyser connected to the desired signal path. */
export class AudioFrequencyAnalyser {
  private bins: Uint8Array<ArrayBuffer>;
  constructor(
    private readonly analyser: AudioSpectrumNode,
    fftSize = 2048,
  ) {
    if (
      !Number.isInteger(fftSize) ||
      fftSize < 32 ||
      fftSize > 32768 ||
      (fftSize & (fftSize - 1)) !== 0
    )
      throw new RangeError(
        "Audio FFT size must be a power of two between 32 and 32768.",
      );
    analyser.fftSize = fftSize;
    this.bins = new Uint8Array(analyser.frequencyBinCount);
  }
  /** Updates and returns a reusable array with the spectrum's bin magnitudes in [0,255]. */
  getFrequencyData(): Uint8Array<ArrayBuffer> {
    if (this.bins.length !== this.analyser.frequencyBinCount)
      this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(this.bins);
    return this.bins;
  }
  /** Arithmetic mean of the current frequency magnitudes. */
  getAverageFrequency(): number {
    const bins = this.getFrequencyData();
    let sum = 0;
    for (const bin of bins) sum += bin;
    return sum / bins.length;
  }
}
