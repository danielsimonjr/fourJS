import { AnimationClip } from "./clip.js";
import { AnimationTrack, type AnimationTrackOptions } from "./track.js";

/** Finds the first authored clip with an exact name in a clip array or loaded clip collection. */
export function findClipByName(
  source:
    | readonly AnimationClip[]
    | { readonly clips: readonly AnimationClip[] }
    | {
        readonly animations?: readonly AnimationClip[];
        readonly geometry?: { readonly animations?: readonly AnimationClip[] };
      },
  name: string,
): AnimationClip | undefined {
  if (Array.isArray(source))
    return (source as readonly AnimationClip[]).find(
      (clip) => clip.name === name,
    );
  const collection = source as {
    clips?: readonly AnimationClip[];
    animations?: readonly AnimationClip[];
    geometry?: { animations?: readonly AnimationClip[] };
  };
  return (
    collection.clips ??
    collection.geometry?.animations ??
    collection.animations
  )?.find((clip) => clip.name === name);
}

/** Copies authored tracks and marker records independently, preserving application-owned marker payloads. */
export function cloneClip(
  clip: AnimationClip,
  name = clip.name,
): AnimationClip {
  return new AnimationClip({
    blendMode: clip.blendMode,
    userData: structuredClone(clip.userData),
    name,
    duration: clip.duration,
    tracks: clip.tracks.map((t) => {
      if (!t.clone)
        throw new TypeError(
          "Custom animation tracks must implement clone to be cloned.",
        );
      return t.clone();
    }),
    events: clip.events.map((e) => ({ ...e })),
  });
}

/** Recalculates the clip duration from its last key or marker without resampling the tracks. */
export function fitClipDuration(clip: AnimationClip): AnimationClip {
  return new AnimationClip({
    blendMode: clip.blendMode,
    userData: clip.userData,
    name: clip.name,
    tracks: clip.tracks,
    events: clip.events,
  });
}

/** Retains authored keys and markers within clip-local duration, without shifting times or synthesizing boundary samples. */
export function trimClipToDuration(
  clip: AnimationClip,
  duration = clip.duration,
): AnimationClip {
  if (!Number.isFinite(duration) || duration < 0)
    throw new RangeError("Clip duration must be finite and nonnegative.");
  return new AnimationClip({
    blendMode: clip.blendMode,
    userData: clip.userData,
    name: clip.name,
    duration,
    tracks: clip.tracks.map((t) => {
      if (!t.trim)
        throw new TypeError(
          "Custom animation tracks must implement trim to be trimmed.",
        );
      return t.trim(0, duration);
    }),
    events: clip.events.filter((e) => e.time <= duration),
  });
}

/** Returns a stable chronological permutation for finite key times, preserving insertion order at ties. */
export function keyframeOrder(times: ArrayLike<number>): number[] {
  const order = Array.from({ length: times.length }, (_, i) => {
    if (!Number.isFinite(times[i]))
      throw new RangeError("Keyframe times must be finite.");
    return i;
  });
  return order.sort((a, b) => times[a] - times[b]);
}

/** Reorders packed key values in a copy. Arrays and typed arrays retain their storage type. */
export function reorderKeyframeValues<
  B extends {
    readonly length: number;
    [index: number]: unknown;
    slice(): B;
  },
>(values: B, stride: number, order: ArrayLike<number>): B {
  if (
    !Number.isSafeInteger(stride) ||
    stride < 1 ||
    values.length !== order.length * stride
  )
    throw new RangeError(
      "Keyframe stride and order must match the value buffer.",
    );
  // Buffer.slice() aliases its input. The typed array intrinsic copies and
  // constructs the result using the source view's species.
  const result = ArrayBuffer.isView(values)
      ? (Uint8Array.prototype.slice.call(values) as unknown as B)
      : values.slice(),
    seen = new Uint8Array(order.length);
  for (let dst = 0; dst < order.length; dst++) {
    const src = order[dst];
    if (
      !Number.isSafeInteger(src) ||
      src < 0 ||
      src >= order.length ||
      seen[src]
    )
      throw new RangeError("Keyframe order must be a permutation.");
    seen[src] = 1;
    for (let component = 0; component < stride; component++)
      result[dst * stride + component] = values[src * stride + component];
  }
  return result;
}

/** Builds an ordered native channel from sparse per-frame records, skipping frames without the requested value. */
export function trackFromFrames<K extends { readonly time: number }, T>(
  options: Pick<AnimationTrackOptions<T>, "path" | "adapter"> & {
    interpolation?: "step" | "linear" | "cubic";
  },
  frames: readonly K[],
  select: (frame: K) => T | undefined,
): AnimationTrack<T> {
  const times: number[] = [],
    values: T[] = [];
  for (const frame of frames) {
    const value = select(frame);
    if (value !== undefined) {
      times.push(frame.time);
      values.push(value);
    }
  }
  const order = keyframeOrder(times);
  return new AnimationTrack({
    ...options,
    times: reorderKeyframeValues(times, 1, order),
    values: reorderKeyframeValues(values, 1, order),
  });
}

/** Extracts authored keys and markers from a half-open frame range and shifts the earliest retained time to zero. */
export function clipFromFrameRange(
  clip: AnimationClip,
  startFrame: number,
  endFrame: number,
  fps = 30,
  name = clip.name,
): AnimationClip {
  if (
    !Number.isFinite(startFrame) ||
    !Number.isFinite(endFrame) ||
    startFrame < 0 ||
    endFrame < startFrame ||
    !Number.isFinite(fps) ||
    fps <= 0
  )
    throw new RangeError(
      "A frame subclip requires finite ordered bounds and positive frames per second.",
    );
  const inside = (time: number) =>
    time * fps >= startFrame && time * fps < endFrame;
  const events = clip.events.filter((e) => inside(e.time));
  let origin = events[0]?.time ?? Infinity;
  const selected = [];
  for (const t of clip.tracks) {
    const times = t.times.filter(inside);
    if (!times.length) continue;
    if (!t.trim)
      throw new TypeError(
        "Frame subclips require tracks with authored trim and retime operations.",
      );
    const trimmed = t.trim(times[0], times[times.length - 1]);
    if (!trimmed.retime)
      throw new TypeError(
        "Frame subclips require retime on the trimmed track.",
      );
    selected.push(trimmed);
    origin = Math.min(origin, times[0]);
  }
  return new AnimationClip({
    blendMode: clip.blendMode,
    userData: clip.userData,
    name,
    tracks: selected.map((t) => t.retime!(1, -origin)),
    events: events.map((e) => ({ ...e, time: e.time - origin })),
  });
}
