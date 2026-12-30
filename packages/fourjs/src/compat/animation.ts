import {
  AnimationActionMixer,
  animationBinding,
  createBinding,
  type AnimationBindingTarget,
  type PropertyBinding,
  type ColorRGBA,
  type ValueAdapter,
  type AnimationAction as NativeAction,
  parseThreeAnimationClip,
  flattenThreeKeyframes,
  parseThreeTrackPath,
  keyframeOrder,
  reorderKeyframeValues,
  type PackedSample,
} from "@fourjs/animation";
import {
  BezierInterpolant,
  type BezierSettings,
  CubicInterpolant,
  DiscreteInterpolant,
  LinearInterpolant,
  QuaternionLinearInterpolant,
  type Interpolant,
} from "./interpolant.js";
import { InterpolateBezier, InterpolateSmooth } from "./constants.js";
import { doc, finite, id, records } from "../three-object-data.js";
import { EventDispatcher } from "./events.js";
import { MathUtils, Quaternion } from "./math.js";
import { Color } from "./basic.js";
import type { Object3D } from "./object3d.js";
export * from "./interpolant.js";

export const LoopOnce = 2200,
  LoopRepeat = 2201,
  LoopPingPong = 2202;
export const InterpolateDiscrete = 2300,
  InterpolateLinear = 2301;
export const NormalAnimationBlendMode = 2500,
  AdditiveAnimationBlendMode = 2501;

type Keys = ArrayLike<number>;
type Output = PackedSample | null;
function validWidth(size: number, quaternion: boolean) {
  return (
    Number.isSafeInteger(size) && size > 0 && (!quaternion || size % 4 === 0)
  );
}
function legacyKeys(input: unknown) {
  const keys = records(input);
  // Once flattened, ragged legacy keys can look like a rectangular buffer.
  let width: number | undefined;
  for (const key of keys) {
    const value = doc(key).value;
    if (value === undefined) continue;
    const size = Array.isArray(value) ? value.length : 1;
    width ??= size;
    if (size !== width) throw new RangeError("Inconsistent legacy key width.");
  }
  return flattenThreeKeyframes(keys, "value");
}
function validHandles(settings: BezierSettings, count: number) {
  return [settings.inTangents, settings.outTangents].every(
    (data) =>
      data?.length === count * 2 &&
      data.every((n) => Number.isFinite(n) && Number.isFinite(Math.fround(n))),
  );
}
function copyHandles(settings: BezierSettings, count: number) {
  if (!validHandles(settings, count))
    throw new RangeError(
      "Expected finite Bézier time/value pairs for every key component.",
    );
  return {
    inTangents: Array.from(settings.inTangents),
    outTangents: Array.from(settings.outTangents),
  };
}

type Values = Float32Array | boolean[] | string[];
/** Packed keys. Actions snapshot the current arrays when first cached. */
export abstract class KeyframeTrack<A extends Values = Values> {
  abstract readonly ValueTypeName:
    "number" | "vector" | "quaternion" | "color" | "bool" | "string";
  times: Float32Array;
  values: A;
  #interpolation: number = InterpolateLinear;
  settings: BezierSettings | null = null;
  constructor(
    public name: string,
    times: Keys,
    values: A,
    interpolation = InterpolateLinear,
    settings?: BezierSettings | null,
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
    this.values = values;
    this.setInterpolation(interpolation, settings);
  }
  abstract createInterpolant():
    Interpolant | HeldSample<boolean> | HeldSample<string>;
  static toJSON(track: KeyframeTrack) {
    const interpolation = track.getInterpolation();
    return {
      name: track.name,
      times: Array.from(track.times),
      values: [...track.values],
      ...(interpolation ===
      (track instanceof SteppedTrack ? InterpolateDiscrete : InterpolateLinear)
        ? {}
        : { interpolation }),
      ...(track.settings
        ? { settings: copyHandles(track.settings, track.values.length) }
        : {}),
      type: track.ValueTypeName,
    };
  }
  getValueSize() {
    return this.values.length / this.times.length;
  }
  getInterpolation() {
    return this.#interpolation;
  }
  setInterpolation(mode: number, settings?: BezierSettings | null) {
    if (
      mode !== InterpolateDiscrete &&
      (this instanceof SteppedTrack ||
        (mode !== InterpolateLinear &&
          ((mode !== InterpolateSmooth && mode !== InterpolateBezier) ||
            this instanceof QuaternionKeyframeTrack)))
    )
      throw new RangeError(
        "Unsupported interpolation for this transform track.",
      );
    if (settings && mode !== InterpolateBezier)
      throw new RangeError("Time/value handles require Bézier interpolation.");
    this.settings = settings ? copyHandles(settings, this.values.length) : null;
    this.#interpolation = mode;
    return this;
  }
  #retime(factor: number, offset: number) {
    for (let i = 0; i < this.times.length; i++)
      this.times[i] = factor * this.times[i] + offset;
    if (this.settings)
      for (const handles of [
        this.settings.inTangents,
        this.settings.outTangents,
      ])
        for (let i = 0; i < handles.length; i += 2)
          handles[i] = factor * handles[i] + offset;
    return this;
  }
  shift(offset: number) {
    return this.#retime(1, offset);
  }
  scale(factor: number) {
    return this.#retime(factor, 0);
  }
  /** Retain authored keys inside an inclusive time interval, keeping at least one sample. */
  trim(start: number, end: number) {
    let first = 0,
      last = this.times.length;
    while (first < last && this.times[first] < start) first++;
    while (last > 0 && this.times[last - 1] > end) last--;
    if (first >= last) {
      last = Math.max(1, last);
      first = last - 1;
    }
    const size = this.getValueSize();
    this.times = this.times.slice(first, last);
    this.values = this.values.slice(first * size, last * size) as A;
    if (this.settings)
      for (const key of ["inTangents", "outTangents"] as const)
        this.settings[key] = this.settings[key].slice(
          2 * first * size,
          2 * last * size,
        );
    return this;
  }
  protected abstract validSamples(): boolean;
  /** Report whether the current buffers meet the packed sampler's input contract. */
  validate() {
    const size = this.getValueSize();
    return (
      validWidth(size, this instanceof QuaternionKeyframeTrack) &&
      this.times.every(
        (t, i) => Number.isFinite(t) && (!i || t > this.times[i - 1]),
      ) &&
      this.validSamples() &&
      (!this.settings || validHandles(this.settings, this.values.length))
    );
  }
  /** Drop constant interior samples unless neighbors determine a cubic tangent. */
  optimize() {
    if (
      this.#interpolation === InterpolateSmooth ||
      this.settings ||
      this.times.length < 3
    )
      return this;
    const size = this.getValueSize();
    const keep = [0];
    for (let key = 1; key < this.times.length - 1; key++) {
      for (let i = key * size; i < (key + 1) * size; i++) {
        if (
          this.values[i] !== this.values[i - size] ||
          this.values[i] !== this.values[i + size]
        ) {
          keep.push(key);
          break;
        }
      }
    }
    keep.push(this.times.length - 1);
    const values = this.values.slice(0, keep.length * size) as A;
    keep.forEach((i, j) => {
      for (let k = 0; k < size; k++)
        values[j * size + k] = this.values[i * size + k];
    });
    this.times = Float32Array.from(keep, (i) => this.times[i]);
    this.values = values;
    return this;
  }
  clone(): this {
    const Track = this.constructor as new (
      name: string,
      times: Keys,
      values: A,
      interpolation: number,
      settings: BezierSettings | null,
    ) => this;
    return new Track(
      this.name,
      this.times,
      this.values,
      this.#interpolation,
      this.settings,
    );
  }
}
abstract class NumericTrack extends KeyframeTrack<Float32Array> {
  constructor(
    name: string,
    times: Keys,
    values: Keys,
    interpolation = InterpolateLinear,
    settings?: BezierSettings | null,
  ) {
    super(name, times, new Float32Array(values), interpolation, settings);
  }
  protected override validSamples() {
    return this.values.every(Number.isFinite);
  }
  /** Bind the current buffers to an independent sampler of the selected type. */
  override createInterpolant(result?: Output): Interpolant {
    if (this.getInterpolation() === InterpolateDiscrete)
      return this.InterpolantFactoryMethodDiscrete(result);
    if (this.getInterpolation() === InterpolateSmooth)
      return this.InterpolantFactoryMethodSmooth(result);
    if (this.getInterpolation() === InterpolateBezier)
      return this.InterpolantFactoryMethodBezier(result);
    return this.InterpolantFactoryMethodLinear(result);
  }
  InterpolantFactoryMethodDiscrete(result?: Output) {
    return new DiscreteInterpolant(
      this.times,
      this.values,
      this.getValueSize(),
      result,
    );
  }
  InterpolantFactoryMethodLinear(result?: Output) {
    const Sampler =
      this instanceof QuaternionKeyframeTrack
        ? QuaternionLinearInterpolant
        : LinearInterpolant;
    return new Sampler(this.times, this.values, this.getValueSize(), result);
  }
  InterpolantFactoryMethodSmooth(result?: Output) {
    if (this instanceof QuaternionKeyframeTrack)
      throw new RangeError(
        "Quaternion tracks support discrete or linear interpolation.",
      );
    return new CubicInterpolant(
      this.times,
      this.values,
      this.getValueSize(),
      result,
    );
  }
  InterpolantFactoryMethodBezier(result?: Output) {
    if (this instanceof QuaternionKeyframeTrack)
      throw new RangeError(
        "Quaternion tracks support discrete or linear interpolation.",
      );
    const interpolant = new BezierInterpolant(
      this.times,
      this.values,
      this.getValueSize(),
      result,
    );
    if (this.settings && !validHandles(this.settings, this.values.length))
      throw new RangeError("Invalid Bézier handles.");
    interpolant.settings = this.settings;
    return interpolant;
  }
}

/** RGB keys in the same working space as the animated color. */
export class ColorKeyframeTrack extends NumericTrack {
  readonly ValueTypeName = "color";
}

/** Right-continuous discrete sampling. Preserve the original value type. */
class HeldSample<T extends boolean | string> {
  readonly valueSize = 1;
  constructor(
    readonly parameterPositions: Float32Array,
    readonly sampleValues: T[],
    public resultBuffer: T[],
  ) {}
  evaluate(time: number) {
    let lo = 0,
      hi = this.parameterPositions.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (this.parameterPositions[mid] <= time) lo = mid + 1;
      else hi = mid;
    }
    this.resultBuffer[0] = this.sampleValues[Math.max(0, lo - 1)];
    return this.resultBuffer;
  }
}

abstract class SteppedTrack<
  A extends boolean[] | string[],
> extends KeyframeTrack<A> {
  constructor(
    name: string,
    times: Keys,
    values: A,
    interpolation = InterpolateDiscrete,
    settings?: BezierSettings | null,
  ) {
    super(name, times, [...values] as A, interpolation, settings);
    if (this.getValueSize() !== 1 || !this.validSamples())
      throw new TypeError("Expected one typed discrete value per key.");
  }
}
/** Step keys for visibility flags. */
export class BooleanKeyframeTrack extends SteppedTrack<boolean[]> {
  readonly ValueTypeName = "bool";
  protected override validSamples() {
    return this.values.every((v) => typeof v === "boolean");
  }
  override createInterpolant(result?: boolean[] | null) {
    return new HeldSample(this.times, this.values, result ?? []);
  }
}
/** Step keys for object names. */
export class StringKeyframeTrack extends SteppedTrack<string[]> {
  readonly ValueTypeName = "string";
  protected override validSamples() {
    return this.values.every((v) => typeof v === "string");
  }
  override createInterpolant(result?: string[] | null) {
    return new HeldSample(this.times, this.values, result ?? []);
  }
}

/** Packed vector samples. Transform bindings use three components per key. */
export class VectorKeyframeTrack extends NumericTrack {
  readonly ValueTypeName = "vector";
}
/** Packed number samples. Transform component bindings use one per key. */
export class NumberKeyframeTrack extends NumericTrack {
  readonly ValueTypeName = "number";
}
/** One or more rotation samples per key, each in x, y, z, w order. */
export class QuaternionKeyframeTrack extends NumericTrack {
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
  /** Restore packed r187 samples or legacy timed values. Bind targets at clipAction(). */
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
      const keys =
        record.times === undefined ? legacyKeys(record.keys) : record;
      const times = records(keys.times).map(finite);
      if (type === "string" || type === "bool" || type === "boolean") {
        if (
          record.settings !== undefined ||
          (record.interpolation !== undefined &&
            record.interpolation !== InterpolateDiscrete)
        )
          throw new RangeError("Discrete keys require stepped interpolation.");
        const values = records(keys.values);
        const name = id(record.name);
        const track =
          type === "string"
            ? new StringKeyframeTrack(name, times, values as string[])
            : new BooleanKeyframeTrack(name, times, values as boolean[]);
        track.scale(1 / fps);
        if (!track.validate()) throw new RangeError("Invalid discrete keys.");
        return track;
      }
      const Track =
        type === "color"
          ? ColorKeyframeTrack
          : type === "vector" || type === "vector3"
            ? VectorKeyframeTrack
            : type === "number" || type === "float"
              ? NumberKeyframeTrack
              : type === "quaternion"
                ? QuaternionKeyframeTrack
                : null;
      if (!Track) throw new TypeError("Unsupported animation track: " + type);
      const values = records(keys.values).map(finite);
      const width = values.length / times.length;
      if (
        !validWidth(width, Track === QuaternionKeyframeTrack) ||
        ((type === "vector3" || type === "color") && width !== 3) ||
        (type === "float" && width !== 1)
      )
        throw new RangeError("Invalid packed animation key width.");
      let settings: BezierSettings | undefined;
      if (record.settings !== undefined) {
        const data = doc(record.settings);
        const incoming = records(data.inTangents);
        const outgoing = records(data.outTangents);
        if (
          incoming.length !== values.length * 2 ||
          outgoing.length !== incoming.length
        )
          throw new RangeError("Invalid Bézier handle count.");
        settings = {
          inTangents: incoming.map(finite),
          outTangents: outgoing.map(finite),
        };
      }
      const track = new Track(
        id(record.name),
        times,
        values,
        record.interpolation === undefined
          ? InterpolateLinear
          : finite(record.interpolation),
        settings,
      ).scale(1 / fps);
      if (!track.validate())
        throw new RangeError(
          "Expected finite values and strictly increasing key times.",
        );
      return track;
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
  trim() {
    for (const track of this.tracks) track.trim(0, this.duration);
    return this;
  }
  validate() {
    return this.tracks.every((track) => track.validate());
  }
  optimize() {
    for (const track of this.tracks) track.optimize();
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

function convertArray<T>(
  array: ArrayLike<T>,
  type: ArrayConstructor,
  forceClone?: boolean,
): T[];
function convertArray<T>(
  array: Keys,
  type: new (source: Keys) => T,
  forceClone?: boolean,
): T;
function convertArray(
  array: ArrayLike<unknown>,
  type: ArrayConstructor | (new (source: Keys) => unknown),
  forceClone = false,
): unknown {
  if (!forceClone && array.constructor === type) return array;
  return type === Array ? Array.from(array) : new type(array as Keys);
}

/** Packed key edits and conversions for compatibility animation clips. */
export class AnimationUtils {
  static convertArray = convertArray;
  static isTypedArray(value: unknown) {
    return ArrayBuffer.isView(value) && !(value instanceof DataView);
  }
  static hasTangents(input: unknown) {
    if (!input || typeof input !== "object") return false;
    const settings = "settings" in input ? input.settings : input;
    return (
      !!settings &&
      typeof settings === "object" &&
      "inTangents" in settings &&
      settings.inTangents != null &&
      "outTangents" in settings &&
      settings.outTangents != null
    );
  }
  static getKeyframeOrder = keyframeOrder;
  static sortedArray = reorderKeyframeValues;
  static flattenJSON(
    keys: readonly unknown[],
    times: number[],
    values: unknown[],
    property: string,
  ) {
    const packed = flattenThreeKeyframes(keys, property);
    for (const t of packed.times) times.push(t);
    for (const v of packed.values) values.push(v);
  }
  /** Copy keys in a half-open frame range and align the earliest retained sample to zero. */
  static subclip(
    source: AnimationClip,
    name: string,
    startFrame: number,
    endFrame: number,
    fps = 30,
  ) {
    if (
      !Number.isFinite(startFrame) ||
      !Number.isFinite(endFrame) ||
      startFrame < 0 ||
      endFrame < startFrame ||
      !Number.isFinite(fps) ||
      fps <= 0
    )
      throw new RangeError(
        "Expected an ordered frame range and positive frame rate.",
      );
    const result = source.clone();
    result.name = name;
    let origin = Infinity;
    result.tracks = result.tracks.filter((track) => {
      const first = track.times.findIndex((time) => time * fps >= startFrame);
      if (first < 0 || track.times[first] * fps >= endFrame) return false;
      let end = first;
      while (
        end + 1 < track.times.length &&
        track.times[end + 1] * fps < endFrame
      )
        end++;
      origin = Math.min(origin, track.times[first]);
      track.trim(track.times[first], track.times[end]);
      return true;
    });
    for (const track of result.tracks) track.shift(-origin);
    return result.resetDuration();
  }
  /** Mutate matching target tracks into offsets from a sampled reference pose. */
  static makeClipAdditive(
    target: AnimationClip,
    referenceFrame = 0,
    reference = target,
    fps = 30,
  ) {
    if (!Number.isFinite(referenceFrame) || !Number.isFinite(fps) || fps <= 0)
      throw new RangeError("Expected a finite frame and positive frame rate.");
    const byName = new Map(
      reference.tracks.map((track) => [track.name, track]),
    );
    const samples = new Map<NumericTrack, PackedSample>();
    for (const track of target.tracks) {
      const match = byName.get(track.name);
      if (
        !(track instanceof NumericTrack) ||
        !(match instanceof NumericTrack) ||
        match.ValueTypeName !== track.ValueTypeName
      )
        continue;
      const size = track.getValueSize();
      if (size !== match.getValueSize())
        throw new RangeError("Mismatched reference track width.");
      samples.set(
        track,
        match.createInterpolant().evaluate(referenceFrame / fps),
      );
    }
    for (const [track, sample] of samples) {
      const size = track.getValueSize();
      const { values } = track;
      if (track instanceof QuaternionKeyframeTrack) {
        const inverse = new Float64Array(size);
        for (let i = 0; i < size; i += 4)
          new Quaternion()
            .fromArray(sample, i)
            .normalize()
            .conjugate()
            .toArray(inverse, i);
        for (let i = 0; i < values.length; i += 4)
          Quaternion.multiplyQuaternionsFlat(
            values,
            i,
            inverse,
            i % size,
            values,
            i,
          );
      } else {
        for (let i = 0; i < values.length; i++) values[i] -= sample[i % size];
        if (track.settings)
          for (const handles of [
            track.settings.inTangents,
            track.settings.outTangents,
          ])
            for (let i = 0; i < values.length; i++)
              handles[2 * i + 1] -= sample[i % size];
      }
    }
    target.blendMode = AdditiveAnimationBlendMode;
    return target;
  }
}

/**
 * Longest track name resolved against a hierarchy. The track grammar's pattern
 * backtracks quadratically over bracketed selectors, so a name read from a
 * file is bounded before it is matched. Authored names are a node name or
 * UUID and a property.
 */
const MAXIMUM_TRACK_NAME_LENGTH = 1024;

// Reuse the native mixer for discrete and numeric values alike. A compatibility
// color needs a live write through setRGB so the linked material or light updates.
class AnimationTargets implements AnimationBindingTarget {
  readonly nodes = Object.create(null) as Record<string, Object3D>;
  [animationBinding](
    path: string,
    adapter?: ValueAdapter<unknown>,
  ): PropertyBinding {
    const binding = createBinding(this.nodes, path, adapter);
    if (adapter?.kind !== "color") return binding;
    const color = binding.get();
    if (!(color instanceof Color))
      throw new TypeError("Expected a live color.");
    return {
      ...binding,
      get: (): ColorRGBA => [color.r, color.g, color.b, 1],
      set: (value: ColorRGBA) => {
        color.setRGB(value[0], value[1], value[2]);
      },
    };
  }
}

// Resolve only the supported grammar, never arbitrary object properties.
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
  const { nodeName, objectName, objectIndex, propertyName, propertyIndex } =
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
  const color =
    !component &&
    track.ValueTypeName === "color" &&
    track.getValueSize() === 3 &&
    ((!objectName &&
      (propertyName === "color" || propertyName === "groundColor")) ||
      (objectName === "material" &&
        (propertyName === "color" || propertyName === "emissive")));
  const step =
    !component &&
    !objectName &&
    track.getValueSize() === 1 &&
    ((track.ValueTypeName === "bool" && propertyName === "visible") ||
      (track.ValueTypeName === "string" && propertyName === "name"));
  if (objectIndex !== undefined || (!color && !step && (objectName || !valid)))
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
  if (color) {
    const owner =
      objectName === "material"
        ? "material" in node
          ? node.material
          : undefined
        : node;
    if (
      !owner ||
      typeof owner !== "object" ||
      !((owner as Record<string, unknown>)[propertyName] instanceof Color)
    )
      throw new TypeError("Unknown animation color: " + track.name);
  }
  const key = "node" + node.id;
  targets[key] = node;
  return (
    key +
    (objectName ? ".material." : ".") +
    propertyName +
    (component ? "." + propertyIndex : "")
  );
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
 * Mixer for transform, color, visibility and name channels.
 * Unsupported bindings fail at clipAction().
 * Keys are snapshots. Uncache and rebind after changing the clip. Native
 * lifecycle events are dispatched after the blended pose is written.
 */
export class AnimationMixer extends EventDispatcher {
  readonly native: AnimationActionMixer;
  readonly #actions = new Set<AnimationAction>();
  readonly #handles = new WeakMap<NativeAction, AnimationAction>();
  readonly #targets = new WeakMap<Object3D, AnimationTargets>();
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
    const targets = this.#targets.get(root) ?? new AnimationTargets();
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
    Object.assign(targets.nodes, bindings);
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
