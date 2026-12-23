import {
  AnimationActionMixer,
  type AnimationAction as NativeAction,
  parseThreeAnimationClip,
  flattenThreeKeyframes,
  parseThreeTrackPath,
} from "@fourjs/animation";
import { doc, finite, id, records } from "../three-object-data.js";
import { EventDispatcher } from "./events.js";
import { MathUtils } from "./math.js";
import type { Object3D } from "./object3d.js";

export const LoopOnce = 2200,
  LoopRepeat = 2201,
  LoopPingPong = 2202;
export const InterpolateDiscrete = 2300,
  InterpolateLinear = 2301;
export const NormalAnimationBlendMode = 2500,
  AdditiveAnimationBlendMode = 2501;

type Keys = ArrayLike<number>;
/** Packed transform keys. Actions snapshot the current arrays when first cached. */
export abstract class KeyframeTrack {
  abstract readonly ValueTypeName: "number" | "vector" | "quaternion";
  times: Float32Array;
  values: Float32Array;
  #interpolation: number = InterpolateLinear;
  constructor(
    public name: string,
    times: Keys,
    values: Keys,
    interpolation = InterpolateLinear,
  ) {
    if (
      !name ||
      !times.length ||
      !values.length ||
      values.length % times.length !== 0
    )
      throw new TypeError(
        "Expected a named track with equally sized nonempty keys.",
      );
    this.times = new Float32Array(times);
    this.values = new Float32Array(values);
    this.setInterpolation(interpolation);
  }
  static toJSON(track: KeyframeTrack) {
    const interpolation = track.getInterpolation();
    return {
      name: track.name,
      times: Array.from(track.times),
      values: Array.from(track.values),
      ...(interpolation === InterpolateLinear ? {} : { interpolation }),
      type: track.ValueTypeName,
    };
  }
  getValueSize() {
    return this.values.length / this.times.length;
  }
  getInterpolation() {
    return this.#interpolation;
  }
  setInterpolation(mode: number) {
    if (mode !== InterpolateLinear && mode !== InterpolateDiscrete)
      throw new RangeError(
        "Transform tracks support discrete or linear interpolation.",
      );
    this.#interpolation = mode;
    return this;
  }
  shift(offset: number) {
    for (let i = 0; i < this.times.length; i++) this.times[i] += offset;
    return this;
  }
  scale(factor: number) {
    for (let i = 0; i < this.times.length; i++) this.times[i] *= factor;
    return this;
  }
  clone(): this {
    const Track = this.constructor as new (
      name: string,
      times: Keys,
      values: Keys,
      interpolation: number,
    ) => this;
    return new Track(this.name, this.times, this.values, this.#interpolation);
  }
}
/** Three-component vector samples for position or scale. */
export class VectorKeyframeTrack extends KeyframeTrack {
  readonly ValueTypeName = "vector";
}
/** Scalar time series for individual transform components. */
export class NumberKeyframeTrack extends KeyframeTrack {
  readonly ValueTypeName = "number";
}
/** Rotation samples in x, y, z, w order. */
export class QuaternionKeyframeTrack extends KeyframeTrack {
  readonly ValueTypeName = "quaternion";
}

/** Named collection of tracks with playback duration in seconds. */
export class AnimationClip {
  uuid = MathUtils.generateUUID();
  userData: Record<string, unknown> = {};
  constructor(
    public name = "",
    public duration = -1,
    public tracks: KeyframeTrack[] = [],
    public blendMode = NormalAnimationBlendMode,
  ) {
    if (duration < 0) this.resetDuration();
  }
  /** Restore packed r187 transform keys or legacy timed values. Bind targets at clipAction(). */
  static parse(input: unknown) {
    const data = doc(input);
    const fps = data.fps === undefined ? 1 : finite(data.fps);
    if (fps <= 0)
      throw new RangeError("Expected a positive animation frame rate.");
    const blend = data.blendMode ?? NormalAnimationBlendMode;
    if (
      blend !== NormalAnimationBlendMode &&
      blend !== AdditiveAnimationBlendMode
    )
      throw new TypeError("Unsupported animation blend mode.");
    const tracks = records(data.tracks).map((raw) => {
      const record = doc(raw);
      const type = id(record.type).toLowerCase();
      const Track =
        type === "vector" || type === "vector3"
          ? VectorKeyframeTrack
          : type === "number" || type === "float"
            ? NumberKeyframeTrack
            : type === "quaternion"
              ? QuaternionKeyframeTrack
              : null;
      if (!Track) throw new TypeError("Unsupported animation track: " + type);
      const keys =
        record.times === undefined
          ? flattenThreeKeyframes(records(record.keys), "value")
          : record;
      const times = records(keys.times).map(finite),
        values = records(keys.values).map(finite);
      const width =
        Track === NumberKeyframeTrack
          ? 1
          : Track === QuaternionKeyframeTrack
            ? 4
            : 3;
      if (values.length !== times.length * width)
        throw new RangeError("Invalid transform key width.");
      return new Track(
        id(record.name),
        times,
        values,
        record.interpolation === undefined
          ? InterpolateLinear
          : finite(record.interpolation),
      ).scale(1 / fps);
    });
    const clip = new AnimationClip(
      typeof data.name === "string" ? data.name : "",
      data.duration === undefined ? -1 : finite(data.duration),
      tracks,
      blend,
    );
    if (data.uuid !== undefined) clip.uuid = id(data.uuid);
    if (data.userData !== undefined)
      clip.userData = { ...doc(JSON.parse(id(data.userData))) };
    return clip;
  }
  static toJSON(clip: AnimationClip) {
    return {
      name: clip.name,
      duration: clip.duration,
      tracks: clip.tracks.map((track) => KeyframeTrack.toJSON(track)),
      uuid: clip.uuid,
      blendMode: clip.blendMode,
      userData: JSON.stringify(clip.userData),
    };
  }
  toJSON() {
    return AnimationClip.toJSON(this);
  }
  resetDuration() {
    this.duration = 0;
    for (const track of this.tracks)
      this.duration = Math.max(
        this.duration,
        track.times[track.times.length - 1],
      );
    return this;
  }
  clone() {
    const result = new AnimationClip(
      this.name,
      this.duration,
      this.tracks.map((track) => track.clone()),
      this.blendMode,
    );
    result.userData = structuredClone(this.userData);
    return result;
  }
  static findByName(
    source: Object3D | readonly unknown[],
    name: string,
  ): AnimationClip | null {
    const clips = "animations" in source ? source.animations : source;
    return (
      clips.find(
        (clip): clip is AnimationClip =>
          clip instanceof AnimationClip && clip.name === name,
      ) ?? null
    );
  }
}

/**
 * Longest track name resolved against a hierarchy. The track grammar's pattern
 * backtracks quadratically over bracketed selectors, so a name read from a
 * file is bounded before it is matched. Authored names are a node name or
 * UUID and a property.
 */
const MAXIMUM_TRACK_NAME_LENGTH = 1024;

// Resolve only the supported transform grammar, never arbitrary object properties.
// A stable numeric key keeps a binding on its original child after sibling reordering.
function pathFor(
  track: KeyframeTrack,
  root: Object3D,
  targets: Record<string, Object3D>,
) {
  if (track.name.length > MAXIMUM_TRACK_NAME_LENGTH)
    throw new RangeError(
      "Animation track name is longer than " +
        MAXIMUM_TRACK_NAME_LENGTH +
        " characters.",
    );
  const { nodeName, objectName, propertyName, propertyIndex } =
    parseThreeTrackPath(track.name);
  const vector = propertyName === "position" || propertyName === "scale";
  const component = propertyIndex !== undefined;
  const valid = component
    ? (vector || propertyName === "rotation") &&
      /^[xyz]$/.test(propertyIndex) &&
      track.ValueTypeName === "number" &&
      track.getValueSize() === 1
    : (vector &&
        track.ValueTypeName === "vector" &&
        track.getValueSize() === 3) ||
      (propertyName === "quaternion" &&
        track.ValueTypeName === "quaternion" &&
        track.getValueSize() === 4);
  if (objectName || !valid)
    throw new TypeError("Unsupported transform track: " + track.name);
  const node =
    !nodeName ||
    nodeName === "." ||
    nodeName === root.uuid ||
    nodeName === root.name
      ? root
      : (root.getObjectByName(nodeName) ??
        root.getObjectByProperty("uuid", nodeName));
  if (!node) throw new TypeError("Unknown animation target: " + nodeName);
  const key = "node" + node.id;
  targets[key] = node;
  return key + "." + propertyName + (component ? "." + propertyIndex : "");
}

/** Playback, time scaling, and blend controls for one clip binding. */
export class AnimationAction {
  #loop = LoopRepeat;
  #repetitions = Infinity;
  /** Created by AnimationMixer.clipAction. */
  constructor(
    private readonly mixer: AnimationMixer,
    private readonly clip: AnimationClip,
    private readonly root: Object3D,
    readonly native: NativeAction,
    readonly blendMode: number,
  ) {}
  getMixer() {
    return this.mixer;
  }
  getClip() {
    return this.clip;
  }
  getRoot() {
    return this.root;
  }
  get time() {
    return this.native.time;
  }
  set time(value: number) {
    this.native.time = value;
  }
  get timeScale() {
    return this.native.timeScale;
  }
  set timeScale(value: number) {
    this.native.timeScale = value;
  }
  get weight() {
    return this.native.weight;
  }
  set weight(value: number) {
    this.native.weight = value;
  }
  get enabled() {
    return this.native.enabled;
  }
  set enabled(value: boolean) {
    this.native.enabled = value;
  }
  get paused() {
    return this.native.paused;
  }
  set paused(value: boolean) {
    this.native.paused = value;
  }
  get clampWhenFinished() {
    return this.native.clampWhenFinished;
  }
  set clampWhenFinished(value: boolean) {
    this.native.clampWhenFinished = value;
  }
  get loop() {
    return this.#loop;
  }
  set loop(mode: number) {
    this.setLoop(mode, this.#repetitions);
  }
  get repetitions() {
    return this.#repetitions;
  }
  set repetitions(value: number) {
    this.setLoop(this.#loop, value);
  }
  setLoop(mode: number, repetitions = Infinity) {
    if (mode !== LoopOnce && mode !== LoopRepeat && mode !== LoopPingPong)
      throw new RangeError("Unknown loop mode.");
    this.native.setLoop(
      mode === LoopOnce ? "once" : mode === LoopRepeat ? "repeat" : "pingpong",
      mode === LoopOnce || repetitions === 0 ? 1 : repetitions,
      "r187",
    );
    this.#loop = mode;
    this.#repetitions = repetitions;
    return this;
  }
  play() {
    this.native.play();
    return this;
  }
  stop() {
    this.native.stop();
    return this;
  }
  reset() {
    this.native.reset();
    return this;
  }
  isRunning() {
    return this.native.running;
  }
  isScheduled() {
    return this.native.scheduled;
  }
  startAt(time: number) {
    this.native.startAt(time);
    return this;
  }
  setEffectiveWeight(weight: number) {
    this.native.setWeight(weight);
    return this;
  }
  getEffectiveWeight() {
    return this.native.effectiveWeight;
  }
  setEffectiveTimeScale(scale: number) {
    this.native.setTimeScale(scale);
    return this;
  }
  getEffectiveTimeScale() {
    return this.native.effectiveTimeScale;
  }
  setDuration(duration: number) {
    this.native.setDuration(duration);
    return this;
  }
  syncWith(other: AnimationAction) {
    this.native.syncWith(other.native);
    return this;
  }
  fadeIn(duration: number) {
    this.native.fadeIn(duration);
    return this;
  }
  fadeOut(duration: number) {
    this.native.fadeOut(duration);
    return this;
  }
  stopFading() {
    this.native.stopFading();
    return this;
  }
  crossFadeFrom(other: AnimationAction, duration: number, warp = false) {
    this.native.crossFadeFrom(other.native, duration, warp);
    return this;
  }
  crossFadeTo(other: AnimationAction, duration: number, warp = false) {
    // Three schedules the envelopes but leaves destination activation to play().
    return other.crossFadeFrom(this, duration, warp);
  }
  warp(from: number, to: number, duration: number) {
    this.native.warp(from, to, duration);
    return this;
  }
  halt(duration: number) {
    this.native.halt(duration);
    return this;
  }
  stopWarping() {
    this.native.stopWarping();
    return this;
  }
}

/**
 * Transform mixer for position, scale, quaternion and indexed xyz Euler,
 * position or scale channels. Unsupported bindings fail at clipAction().
 * Keys are snapshots. Uncache and rebind after changing the clip. Native
 * lifecycle events are dispatched after the blended pose is written.
 */
export class AnimationMixer extends EventDispatcher {
  readonly native: AnimationActionMixer;
  readonly #actions = new Set<AnimationAction>();
  readonly #handles = new WeakMap<NativeAction, AnimationAction>();
  readonly #targets = new WeakMap<Object3D, Record<string, Object3D>>();
  constructor(private readonly root: Object3D) {
    super();
    this.native = new AnimationActionMixer(root, (event) => {
      const action = this.#handles.get(event.action);
      if (action) this.dispatchEvent({ ...event, action });
    });
  }
  getRoot() {
    return this.root;
  }
  get time() {
    return this.native.time;
  }
  get timeScale() {
    return this.native.timeScale;
  }
  set timeScale(value: number) {
    this.native.timeScale = value;
  }
  update(delta: number) {
    this.native.advance(delta);
    return this;
  }
  setTime(time: number) {
    this.native.setTime(time);
    return this;
  }
  stopAllAction() {
    this.native.stopAll();
    return this;
  }
  existingAction(selection: AnimationClip | string, root = this.root) {
    const clip =
      typeof selection === "string"
        ? AnimationClip.findByName(root, selection)
        : selection;
    for (const action of this.#actions)
      if (
        action.getRoot() === root &&
        (action.getClip() === clip || action.getClip().uuid === selection)
      )
        return action;
    return null;
  }
  clipAction(
    selection: AnimationClip,
    root?: Object3D,
    blendMode?: number,
  ): AnimationAction;
  clipAction(
    selection: string,
    root?: Object3D,
    blendMode?: number,
  ): AnimationAction | null;
  clipAction(
    selection: AnimationClip | string,
    root = this.root,
    blendMode?: number,
  ): AnimationAction | null {
    const existing = this.existingAction(selection, root);
    const clip =
      existing?.getClip() ??
      (typeof selection === "string"
        ? AnimationClip.findByName(root, selection)
        : selection);
    if (!clip) return null;
    const mode = blendMode ?? clip.blendMode;
    for (const action of this.#actions)
      if (
        action.getRoot() === root &&
        action.getClip() === clip &&
        action.blendMode === mode
      )
        return action;
    const targets =
      this.#targets.get(root) ??
      (Object.create(null) as Record<string, Object3D>);
    const bindings = Object.create(null) as Record<string, Object3D>;
    const paths = new Map(
      clip.tracks.map((track) => [track.name, pathFor(track, root, bindings)]),
    );
    const tracks = clip.tracks.map((track) => KeyframeTrack.toJSON(track));
    const parsed = parseThreeAnimationClip(
      {
        name: clip.name || clip.uuid,
        uuid: clip.uuid,
        duration: clip.duration,
        tracks,
        blendMode: mode,
      },
      { mapPath: (name) => paths.get(name)! },
    );
    Object.assign(targets, bindings);
    this.#targets.set(root, targets);
    const native = this.native.action(parsed, parsed.blendMode, targets);
    const action = new AnimationAction(this, clip, root, native, mode);
    this.#actions.add(action);
    this.#handles.set(native, action);
    return action;
  }
  #remove(action: AnimationAction) {
    this.native.uncache(action.native.clip);
    this.#actions.delete(action);
    const root = action.getRoot();
    for (const cached of this.#actions) if (cached.getRoot() === root) return;
    this.#targets.delete(root);
  }
  uncacheClip(clip: AnimationClip) {
    for (const action of this.#actions)
      if (action.getClip() === clip) this.#remove(action);
  }
  uncacheRoot(root: Object3D) {
    for (const action of this.#actions)
      if (action.getRoot() === root) this.#remove(action);
    this.#targets.delete(root);
  }
  uncacheAction(selection: AnimationClip | string, root = this.root) {
    const action = this.existingAction(selection, root);
    if (action) this.#remove(action);
  }
}
