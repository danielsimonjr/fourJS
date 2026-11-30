import { Quaternion } from "@fourjs/math";
import { AnimationClip } from "./clip.js";
import { BezierKeyframeTrack } from "./bezier-track.js";
import { AnimationTrack, layoutFor, type AnimationTrackLike } from "./track.js";

/** Converts authored motion to deltas from a reference pose for an additive layer.
 * The reference defaults to the source at time zero. Continuous channels match
 * by property path and adapter kind. Discrete channels do not contribute deltas.
 */
export function makeAdditiveClip(
  source: AnimationClip,
  referenceTime = 0,
  reference = source,
): AnimationClip {
  if (!Number.isFinite(referenceTime))
    throw new RangeError("An additive reference time must be finite.");
  const referenceTracks = new Map(
    reference.tracks.map((track) => [track.path, track]),
  );
  const tracks: AnimationTrackLike[] = [];
  for (const track of source.tracks) {
    const { adapter } = track;
    if (adapter.kind === "boolean" || adapter.kind === "discrete") continue;
    const ref = referenceTracks.get(track.path);
    if (!ref || ref.adapter.kind !== adapter.kind)
      throw new RangeError(
        "Missing matching additive reference track: " + track.path,
      );
    const pose = ref.sample(referenceTime, adapter.clone(ref.values[0]));
    const inverse =
      adapter.kind === "quaternion"
        ? (pose as Quaternion).clone().normalize().conjugate()
        : undefined;
    /** Computes a delta into caller-owned scratch without allocating during playback. */
    function delta(value: unknown, out: unknown) {
      if (inverse)
        return (out as Quaternion).multiplyQuaternions(
          inverse,
          value as Quaternion,
        );
      return adapter.add(value, pose, -1, out);
    }
    const values = track.values.map((value) =>
      delta(value, adapter.clone(value)),
    );
    const keys = { path: track.path, times: track.times, adapter, values };
    if (track instanceof AnimationTrack) {
      const derivative = (v: unknown) =>
        inverse ? delta(v, adapter.clone(v)) : adapter.clone(v);
      tracks.push(
        new AnimationTrack({
          ...keys,
          interpolation: track.interpolation,
          ...(track.interpolation === "hermite"
            ? {
                inTangents: track.inTangents.map(derivative),
                outTangents: track.outTangents.map(derivative),
              }
            : {}),
        }),
      );
      continue;
    }
    const layout = layoutFor(adapter.kind);
    if (track instanceof BezierKeyframeTrack && layout) {
      const components = new Float64Array(layout.size);
      layout.read(pose, components, 0);
      const shift = (handles: Float64Array) =>
        handles.map((v, i) =>
          i % 2 ? v - components[(i >>> 1) % layout.size] : v,
        );
      tracks.push(
        new BezierKeyframeTrack({
          ...keys,
          inHandles: shift(track.inHandles),
          outHandles: shift(track.outHandles),
        }),
      );
      continue;
    }
    tracks.push({
      path: track.path,
      adapter,
      interpolation: track.interpolation,
      times: track.times,
      startTime: track.startTime,
      endTime: track.endTime,
      keyframeCount: track.keyframeCount,
      values,
      sample(time, out) {
        return delta(track.sample(time, out), out);
      },
    });
  }
  return new AnimationClip({
    blendMode: "additive",
    userData: source.userData,
    name: source.name,
    duration: source.duration,
    events: source.events,
    tracks,
  });
}
