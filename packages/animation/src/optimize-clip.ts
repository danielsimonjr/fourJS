import type { Quaternion } from "@fourjs/math";
import { AnimationClip } from "./clip.js";
import { AnimationTrack, type AnimationTrackLike } from "./track.js";
import {
  booleanAdapter,
  colorAdapter,
  discreteAdapter,
  numberAdapter,
  quaternionAdapter,
  vector2Adapter,
  vector3Adapter,
  vector4Adapter,
  type ColorRGBA,
  type ValueAdapter,
} from "./values.js";

const builtins = new Set<ValueAdapter<unknown>>([
  booleanAdapter,
  colorAdapter,
  discreteAdapter,
  numberAdapter,
  quaternionAdapter,
  vector2Adapter,
  vector3Adapter,
  vector4Adapter,
]);

function equalValue(
  adapter: ValueAdapter<unknown>,
  a: unknown,
  b: unknown,
): boolean {
  if (Object.is(a, b)) return true;
  if (adapter === colorAdapter)
    return (a as ColorRGBA).every((v, i) => Object.is(v, (b as ColorRGBA)[i]));
  if (
    adapter === vector2Adapter ||
    adapter === vector3Adapter ||
    adapter === vector4Adapter ||
    adapter === quaternionAdapter
  ) {
    return (a as { equals(other: unknown): boolean }).equals(b);
  }
  return false;
}

function optimizeTrack(track: AnimationTrackLike): AnimationTrackLike {
  if (
    !(track instanceof AnimationTrack) ||
    track.constructor !== AnimationTrack ||
    !builtins.has(track.adapter) ||
    track.times.length < 3 ||
    (track.interpolation !== "step" && track.interpolation !== "linear")
  )
    return track;
  const { adapter, values, times, path, interpolation }: AnimationTrackLike =
    track;
  const stepped =
    interpolation === "step" ||
    adapter === booleanAdapter ||
    adapter === discreteAdapter;
  const kept = [0];
  for (let i = 1; i < times.length - 1; i++) {
    const redundant =
      (stepped ||
        adapter !== quaternionAdapter ||
        (values[i] as Quaternion).lengthSq() === 1) &&
      equalValue(adapter, values[i - 1], values[i]) &&
      (stepped || equalValue(adapter, values[i], values[i + 1]));
    if (!redundant) kept.push(i);
  }
  kept.push(times.length - 1);
  if (kept.length === times.length) return track;
  return new AnimationTrack({
    path,
    adapter,
    interpolation,
    times: kept.map((i) => times[i]),
    values: kept.map((i) => values[i]),
  });
}

/** Builds a playback-equivalent clip with redundant held or constant keys removed.
 * Retains endpoints, event times and all cubic, Hermite and custom samplers.
 */
export function optimizeClip(clip: AnimationClip): AnimationClip {
  return new AnimationClip({
    name: clip.name,
    duration: clip.duration,
    events: clip.events,
    tracks: clip.tracks.map(optimizeTrack),
  });
}
