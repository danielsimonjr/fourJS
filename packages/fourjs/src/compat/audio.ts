import type { AssetLoadOptions, AssetManager } from "@fourjs/assets";
import { AudioBus, type AudioRouteNode } from "../audio-bus.js";
import { createAudioBufferLoader } from "../audio-loader.js";
import {
  AudioBufferPlayer,
  AudioFrequencyAnalyser,
  type AudioSpectrumNode,
  type BufferPlaybackContext,
} from "../buffer-audio.js";
import {
  SpatialAudioPlugin,
  type SpatialListener,
  type SpatialEmitter,
} from "../scene-audio.js";
import { Loader } from "./file-loader.js";
import { Vector3 } from "./math.js";
import { Object3D } from "./object3d.js";

// Browser clients see their Web Audio types. Without DOM declarations a host
// can supply the same structural subset used by the native audio graph.
type Browser<K extends string, F> =
  typeof globalThis extends Record<K, { prototype: infer T }> ? T : F;
type Block = Browser<"AudioBuffer", { readonly duration: number }>;
type Signal = Browser<"AudioNode", AudioRouteNode>;
type Gain = Browser<
  "GainNode",
  AudioRouteNode & {
    readonly context: Device;
    readonly gain: {
      value: number;
      setTargetAtTime(value: number, when: number, constant: number): unknown;
    };
  }
>;
type Distance = "inverse" | "linear" | "exponential";
type Panner = Browser<
  "PannerNode",
  AudioRouteNode &
    SpatialEmitter & {
      panningModel: "HRTF" | "equalpower";
      distanceModel: Distance;
      refDistance: number;
      maxDistance: number;
      rolloffFactor: number;
      coneInnerAngle: number;
      coneOuterAngle: number;
      coneOuterGain: number;
    }
>;
type Spectrum = Browser<"AnalyserNode", AudioRouteNode & AudioSpectrumNode>;
type Element = Browser<"HTMLMediaElement", object>;
type Stream = Browser<"MediaStream", object>;
type Voice = ReturnType<
  BufferPlaybackContext<Block, Gain>["createBufferSource"]
> &
  AudioRouteNode;
interface Device {
  readonly currentTime: number;
  readonly destination: AudioRouteNode & { readonly context: Device };
  readonly listener: SpatialListener;
  createGain(): Gain;
  createBufferSource(): Voice;
  createPanner(): Panner;
  createAnalyser(): Spectrum;
  createMediaElementSource?(element: Element): Signal;
  createMediaStreamSource?(stream: Stream): Signal;
  decodeAudioData(
    data: ArrayBuffer,
    onLoad: (buffer: Block) => void,
    onError: (error: unknown) => void,
  ): Promise<Block> | void;
}
type Context = Browser<"AudioContext" | "OfflineAudioContext", Device>;
let current: Context | undefined;

/** Lazily opens one browser audio context. Replacing it leaves existing listeners and voices independent. */
export class AudioContext {
  static getContext(): Context {
    if (!current) {
      const host = globalThis as {
        AudioContext?: new () => Context;
        webkitAudioContext?: new () => Context;
      };
      const Create = host.AudioContext ?? host.webkitAudioContext;
      if (!Create)
        throw new Error(
          "Web Audio is unavailable. Supply an AudioContext before loading sound.",
        );
      current = new Create();
    }
    return current;
  }
  static setContext(context: Context | null) {
    current = context ?? undefined;
  }
}

function nonnegative(value: number, key: string) {
  if (!Number.isFinite(value) || value < 0)
    throw new RangeError(key + " must be finite and nonnegative.");
  return value;
}

function volume(node: Gain, value: number) {
  node.gain.setTargetAtTime(
    nonnegative(value, "Volume"),
    node.context.currentTime,
    0.01,
  );
}

/** A scene listener with independent master gain and an optional output filter. */
export class AudioListener extends Object3D {
  override type = "AudioListener";
  readonly isAudioListener = true;
  readonly context: Context;
  readonly gain: Gain;
  timeDelta = 0;
  readonly #bus: AudioBus<Gain>;
  readonly #spatial: SpatialAudioPlugin;
  #filter: Signal | null = null;
  #time: number;
  constructor(context: Context = AudioContext.getContext()) {
    super();
    this.context = context;
    this.#bus = new AudioBus<Gain>(context.destination);
    this.gain = this.#bus.input;
    this.#spatial = new SpatialAudioPlugin(this.native, context.listener);
    this.#time = context.currentTime;
  }
  getInput(): Gain {
    return this.gain;
  }
  get filter(): Signal | null {
    return this.#filter;
  }
  getFilter(): Signal | null {
    return this.filter;
  }
  setFilter(filter: Signal | null) {
    this.#bus.setFilters(filter ? [filter] : []);
    this.#filter = filter;
    return this;
  }
  removeFilter() {
    return this.setFilter(null);
  }
  getMasterVolume() {
    return this.gain.gain.value;
  }
  setMasterVolume(value: number) {
    volume(this.gain, value);
    return this;
  }
  override updateWorldMatrix(
    parents: boolean,
    children: boolean,
    force = false,
  ) {
    const now = this.context.currentTime;
    this.timeDelta = Math.max(0, now - this.#time);
    this.#time = now;
    // Positional children read timeDelta during the recursive transform update.
    super.updateWorldMatrix(parents, children, force);
    this.#spatial.update(now + this.timeDelta);
  }
  override clone(recursive = true): this {
    const Constructor = this.constructor as new (context: Context) => this;
    const copy = new Constructor(this.context).copy(this, recursive);
    copy.gain.gain.value = this.getMasterVolume();
    return copy;
  }
  /** Release listener routing without closing the application-owned context. */
  dispose() {
    this.#bus.dispose();
    this.#filter = null;
  }
}

type SourceKind =
  "empty" | "buffer" | "audioNode" | "mediaNode" | "mediaStreamNode";

/** Scene audio supporting scheduled decoded clips and independently controlled media sources. */
export class Audio extends Object3D {
  override type = "Audio";
  readonly isAudio = true;
  readonly context: Context;
  readonly gain: Gain;
  autoplay = false;
  buffer: Block | null = null;
  detune = 0;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  offset = 0;
  duration?: number;
  playbackRate = 1;
  source: Signal | null = null;
  sourceType: SourceKind = "empty";
  hasPlaybackControl = true;
  protected spatialOutput?: Panner;
  readonly #bus: AudioBus<Gain>;
  #player?: AudioBufferPlayer<Block, Gain>;
  #clip?: { offset: number; duration?: number; buffer: Block };
  #filters: Signal[] = [];
  #connected = false;
  #release?: () => void;
  #disposed = false;
  constructor(readonly listener: AudioListener) {
    super();
    this.context = listener.context;
    this.#bus = new AudioBus<Gain>(listener.getInput());
    this.gain = this.#bus.output;
  }
  get isPlaying() {
    return !!this.#player?.playing;
  }
  getOutput(): Signal {
    return this.spatialOutput ?? this.gain;
  }
  #check() {
    if (this.#disposed) throw new Error("Audio has been disposed.");
  }
  #clear() {
    this.#player?.stop();
    this.#player = undefined;
    this.#clip = undefined;
    this.#release?.();
    this.#release = undefined;
    this.source = null;
    this.#connected = false;
  }
  #external(source: Signal, kind: SourceKind) {
    this.#check();
    if (this.source === source) return this.connect();
    const release = this.#bus.connectSource(source);
    this.#clear();
    this.#release = release;
    this.source = source;
    this.sourceType = kind;
    this.hasPlaybackControl = false;
    this.buffer = null;
    this.#connected = true;
    return this;
  }
  setNodeSource(source: Signal) {
    return this.#external(source, "audioNode");
  }
  setMediaElementSource(element: Element) {
    this.#check();
    if (
      !("createMediaElementSource" in this.context) ||
      !this.context.createMediaElementSource
    )
      throw new Error("Media elements need a live audio context.");
    return this.#external(
      this.context.createMediaElementSource(element),
      "mediaNode",
    );
  }
  setMediaStreamSource(stream: Stream) {
    this.#check();
    if (
      !("createMediaStreamSource" in this.context) ||
      !this.context.createMediaStreamSource
    )
      throw new Error("Media streams need a live audio context.");
    return this.#external(
      this.context.createMediaStreamSource(stream),
      "mediaStreamNode",
    );
  }
  setBuffer(buffer: Block) {
    this.#check();
    if (!Number.isFinite(buffer.duration) || buffer.duration <= 0)
      throw new RangeError("Expected a positive audio buffer duration.");
    this.#clear();
    this.sourceType = "buffer";
    this.hasPlaybackControl = true;
    this.buffer = buffer;
    if (this.autoplay) this.play();
    return this;
  }
  play(delay = 0) {
    this.#check();
    if (!this.hasPlaybackControl || this.isPlaying) return this;
    const { context, buffer, offset, duration } = this;
    if (!buffer) throw new Error("Set an audio buffer before playing.");
    if (
      !this.#player ||
      this.#clip?.buffer !== buffer ||
      this.#clip.offset !== offset ||
      this.#clip.duration !== duration
    ) {
      const player = new AudioBufferPlayer<Block, Gain>(
        {
          get currentTime() {
            return context.currentTime;
          },
          createBufferSource: () => {
            const voice = context.createBufferSource();
            this.source = voice;
            return voice;
          },
        },
        buffer,
        this.#bus.input,
        { offset, duration },
      );
      player.setLoop(
        this.loop,
        this.loopStart,
        this.loopEnd || buffer.duration,
      );
      player.playbackRate = this.playbackRate;
      player.detune = this.detune;
      player.onEnded = () => {
        this.#connected = false;
        this.onEnded();
      };
      this.#player = player;
      this.#clip = { buffer, offset, duration };
    }
    this.#player.play(undefined, delay);
    this.#connected = true;
    return this;
  }
  pause() {
    if (this.isPlaying) {
      this.#player!.pause();
      this.#connected = false;
    }
    return this;
  }
  stop(delay = 0) {
    this.#player?.stop(nonnegative(delay, "Stop delay"));
    if (this.hasPlaybackControl && !delay) this.#connected = false;
    return this;
  }
  /** Natural or scheduled completion. Override to notify the application. */
  onEnded() {
    this.#player = undefined;
  }
  connect() {
    this.#check();
    if (!this.#connected && this.source) {
      if (!this.hasPlaybackControl)
        this.#release = this.#bus.connectSource(this.source);
      else if (this.isPlaying) this.source.connect(this.#bus.input);
      else return this;
      this.#connected = true;
    }
    return this;
  }
  disconnect() {
    if (this.#connected) {
      if (this.#release) this.#release();
      else this.source!.disconnect(this.#bus.input);
      this.#connected = false;
    }
    return this;
  }
  get filters() {
    return this.#filters.slice();
  }
  getFilters() {
    return this.filters;
  }
  getFilter(): Signal | null {
    return this.#filters[0] ?? null;
  }
  setFilter(filter: Signal | null) {
    return this.setFilters(filter ? [filter] : []);
  }
  setFilters(filters: readonly Signal[] = []) {
    if (this.source && filters.includes(this.source))
      throw new RangeError("A source cannot filter itself.");
    this.#bus.setFilters(
      this.spatialOutput ? [...filters, this.spatialOutput] : filters,
    );
    this.#filters = filters.slice();
    return this;
  }
  getDetune() {
    return this.detune;
  }
  getPlaybackRate() {
    return this.playbackRate;
  }
  #pitch(rate: number, cents: number) {
    const effective = Math.fround(rate * 2 ** (cents / 1200));
    if (!Number.isFinite(effective) || effective <= 0)
      throw new RangeError(
        "Expected a positive finite playback rate after detuning.",
      );
  }
  setDetune(value: number) {
    this.#pitch(this.playbackRate, value);
    if (this.#player) this.#player.detune = value;
    this.detune = value;
    return this;
  }
  setPlaybackRate(rate: number) {
    this.#pitch(rate, this.detune);
    if (this.#player) {
      const param = (this.source as Voice | null)?.playbackRate;
      if (!this.isPlaying || (param?.setValueAtTime && param.setTargetAtTime))
        this.#player.rampPlaybackRate(rate);
      else this.#player.playbackRate = rate;
    }
    this.playbackRate = rate;
    return this;
  }
  getLoop() {
    return this.loop;
  }
  #loop(enabled: boolean, start: number, end: number) {
    nonnegative(start, "Loop start");
    nonnegative(end, "Loop end");
    const limit = end || this.buffer?.duration;
    if (
      limit !== undefined &&
      (start >= limit || (this.buffer && limit > this.buffer.duration))
    )
      throw new RangeError("Invalid loop interval.");
    this.#player?.setLoop(enabled, start, limit);
    if (this.isPlaying && !this.#connected)
      this.source!.disconnect(this.#bus.input);
    this.loop = enabled;
    this.loopStart = start;
    this.loopEnd = end;
    return this;
  }
  setLoop(enabled: boolean) {
    return this.#loop(enabled, this.loopStart, this.loopEnd);
  }
  setLoopStart(value: number) {
    return this.#loop(this.loop, value, this.loopEnd);
  }
  setLoopEnd(value: number) {
    return this.#loop(this.loop, this.loopStart, value);
  }
  getVolume() {
    return this.gain.gain.value;
  }
  setVolume(value: number) {
    volume(this.gain, value);
    return this;
  }
  override copy(source: Audio, recursive = true): this {
    super.copy(source, recursive);
    this.#clear();
    this.buffer = source.buffer;
    this.sourceType = this.buffer ? "buffer" : "empty";
    this.hasPlaybackControl = true;
    this.autoplay = source.autoplay;
    this.offset = source.offset;
    this.duration = source.duration;
    this.detune = source.detune;
    this.loop = source.loop;
    this.loopStart = source.loopStart;
    this.loopEnd = source.loopEnd;
    this.playbackRate = source.playbackRate;
    this.gain.gain.value = source.getVolume();
    return this;
  }
  override clone(recursive = true): this {
    const Constructor = this.constructor as new (
      listener: AudioListener,
    ) => this;
    return new Constructor(this.listener).copy(this, recursive);
  }
  /** Stop owned voices and disconnect only connections made by this sound. */
  dispose() {
    if (this.#disposed) return;
    this.#clear();
    this.buffer = null;
    this.#filters = [];
    this.#bus.dispose();
    this.#disposed = true;
  }
}

/** Spatial source with a positive-Z cone in the object's world transform. */
export class PositionalAudio extends Audio {
  override type = "PositionalAudio";
  readonly isPositionalAudio = true;
  readonly panner: Panner;
  readonly #position = new Vector3();
  readonly #direction = new Vector3();
  constructor(listener: AudioListener) {
    super(listener);
    this.panner = this.spatialOutput = this.context.createPanner();
    this.panner.panningModel = "HRTF";
    this.setFilters();
  }
  override getOutput(): Panner {
    return this.panner;
  }
  getRefDistance() {
    return this.panner.refDistance;
  }
  setRefDistance(value: number) {
    this.panner.refDistance = nonnegative(value, "Reference distance");
    return this;
  }
  getRolloffFactor() {
    return this.panner.rolloffFactor;
  }
  setRolloffFactor(value: number) {
    this.panner.rolloffFactor = nonnegative(value, "Rolloff");
    return this;
  }
  getDistanceModel() {
    return this.panner.distanceModel;
  }
  setDistanceModel(model: Distance) {
    if (!["linear", "inverse", "exponential"].includes(model))
      throw new RangeError("Unsupported distance model.");
    this.panner.distanceModel = model;
    return this;
  }
  getMaxDistance() {
    return this.panner.maxDistance;
  }
  setMaxDistance(value: number) {
    if (!nonnegative(value, "Maximum distance"))
      throw new RangeError("Expected a positive maximum distance.");
    this.panner.maxDistance = value;
    return this;
  }
  setDirectionalCone(inner: number, outer: number, outerGain: number) {
    if (
      nonnegative(inner, "Inner angle") > 360 ||
      nonnegative(outer, "Outer angle") > 360 ||
      nonnegative(outerGain, "Outer gain") > 1
    )
      throw new RangeError(
        "Expected cone angles up to 360 degrees and an outer gain up to one.",
      );
    this.panner.coneInnerAngle = inner;
    this.panner.coneOuterAngle = outer;
    this.panner.coneOuterGain = outerGain;
    return this;
  }
  override updateWorldMatrix(
    parents: boolean,
    children: boolean,
    force = false,
  ) {
    super.updateWorldMatrix(parents, children, force);
    const at = this.context.currentTime + this.listener.timeDelta;
    const position = this.getWorldPosition(this.#position);
    const direction = this.getWorldDirection(this.#direction);
    const p = this.panner;
    function apply(param: SpatialEmitter["positionX"], value: number) {
      if (!Number.isFinite(value)) return;
      // A ramp that ends at time 0 stalls offline rendering.
      if (at > 0 && param.linearRampToValueAtTime)
        param.linearRampToValueAtTime(value, at);
      else param.value = value;
    }
    apply(p.positionX, position.x);
    apply(p.positionY, position.y);
    apply(p.positionZ, position.z);
    apply(p.orientationX, direction.x);
    apply(p.orientationY, direction.y);
    apply(p.orientationZ, direction.z);
  }
  override copy(source: PositionalAudio, recursive = true): this {
    super.copy(source, recursive);
    const p = source.panner;
    this.panner.panningModel = p.panningModel;
    return this.setRefDistance(p.refDistance)
      .setMaxDistance(p.maxDistance)
      .setRolloffFactor(p.rolloffFactor)
      .setDistanceModel(p.distanceModel)
      .setDirectionalCone(p.coneInnerAngle, p.coneOuterAngle, p.coneOuterGain);
  }
}

/** A parallel FFT tap on the selected sound's output, with a reusable byte spectrum. */
export class AudioAnalyser {
  readonly analyser: Spectrum;
  data: Uint8Array<ArrayBuffer>;
  readonly #spectrum: AudioFrequencyAnalyser;
  readonly #source: Signal;
  #disposed = false;
  constructor(audio: Audio, fftSize = 2048) {
    this.analyser = audio.context.createAnalyser();
    this.#spectrum = new AudioFrequencyAnalyser(this.analyser, fftSize);
    this.#source = audio.getOutput();
    this.#source.connect(this.analyser);
    this.data = this.#spectrum.getFrequencyData();
  }
  getFrequencyData() {
    return (this.data = this.#spectrum.getFrequencyData());
  }
  getAverageFrequency() {
    const data = this.getFrequencyData();
    let sum = 0;
    for (const value of data) sum += value;
    return sum / data.length;
  }
  /** Disconnect this analyser without altering the sound's playback route. */
  dispose() {
    if (!this.#disposed) this.#source.disconnect(this.analyser);
    this.#disposed = true;
  }
}

/** Decode a copy of the bounded download using the context active at load time. */
export class AudioLoader extends Loader<Block> {
  // Preserve the consumer's AudioBuffer type when declarations are built
  // in a host that only has the structural audio fallback.
  protected override fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<Block> {
    const context = AudioContext.getContext();
    const loader = createAudioBufferLoader<Block>({
      decodeAudioData(bytes) {
        return new Promise<Block>((resolve, reject) => {
          const result = context.decodeAudioData(bytes, resolve, reject);
          if (result) void result.then(resolve, reject);
        });
      },
    });
    return assets.load(url, loader, options);
  }
}
