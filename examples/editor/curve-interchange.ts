import {
  AnimationTrack,
  BezierKeyframeTrack,
  type AnimationTrackLike,
} from "fourJS/animation";
import { Vector3 } from "fourJS/math";
import { cubicSlope, curveChannels } from "./transform-curves.js";
import type { Keyframe, TransformChannel, Vec } from "./types.js";

const vector = ({ x, y, z }: Vector3): Vec => [x, y, z];

// Only handles at exact time thirds represent cubics in clock time. General
// time handles require inverting a second cubic and stay on the sampling path.
function polynomial(track: AnimationTrackLike) {
  if (
    track.adapter.kind !== "vector3" ||
    track.times.length < 2 ||
    track.times.length > 2000
  )
    return false;
  if (track instanceof AnimationTrack) return track.interpolation === "hermite";
  if (!(track instanceof BezierKeyframeTrack) || !track.inHandles.length)
    return false;
  for (let i = 1; i < track.times.length; i++) {
    const start = track.times[i - 1],
      end = track.times[i],
      third = (end - start) / 3;
    // Object JSON is decoded to float32. Allow its final rounding step, but
    // keep time handles that materially shift the parameter on the adaptive path.
    const epsilon = Math.min(
      third * 0.0001,
      2e-7 * Math.max(Math.abs(start), Math.abs(end)),
    );
    const middle = Math.fround(start + (end - start) / 2);
    for (let j = 0; j < 3; j++) {
      const offset = i * 6 + j * 2;
      const left = track.outHandles[offset - 6],
        right = track.inHandles[offset];
      if (
        Math.abs(left - (start + third)) <= epsilon &&
        Math.abs(right - (end - third)) <= epsilon
      )
        continue;
      // On the single float32 tick used to bake a hold, the handle times
      // round to the endpoints. Recognize just that linear transition.
      if (
        (middle !== start && middle !== end) ||
        left !== start ||
        right !== end
      )
        return false;
      const a = vector(track.values[i - 1] as Vector3)[j],
        b = vector(track.values[i] as Vector3)[j];
      const tolerance = 2e-7 * Math.max(Math.abs(a), Math.abs(b));
      if (
        Math.abs(track.outHandles[offset - 5] - (2 * a + b) / 3) > tolerance ||
        Math.abs(track.inHandles[offset + 1] - (a + 2 * b) / 3) > tolerance
      )
        return false;
    }
  }
  return true;
}

/** Preserve whole-vector curves, leaving component overrides to the adaptive importer. */
export function vectorCurves(
  channels?: ReadonlyMap<string, AnimationTrackLike>,
) {
  const exact = new Map<TransformChannel, AnimationTrackLike>();
  for (const key of curveChannels) {
    const track = channels?.get(key);
    if (
      track &&
      polynomial(track) &&
      !["x", "y", "z"].some((axis) => channels?.has(key + "." + axis))
    )
      exact.set(key, track);
  }
  return exact;
}

function segmentSlopes(track: AnimationTrackLike, i: number, a: Vec, b: Vec) {
  const start = track.times[i],
    end = track.times[i + 1],
    dt = end - start;
  if (track instanceof BezierKeyframeTrack) {
    const out = a.map(
      (v, j) => (3 * (track.outHandles[6 * i + 2 * j + 1] - v)) / dt,
    ) as Vec;
    const incoming = b.map(
      (v, j) => (3 * (v - track.inHandles[6 * (i + 1) + 2 * j + 1])) / dt,
    ) as Vec;
    return { out, incoming };
  }
  const native = track as AnimationTrack<Vector3>;
  return {
    out: vector(native.outTangents[i]),
    incoming: vector(native.inTangents[i + 1]),
  };
}

/** Split source cubics at timestamps contributed by other channels, without adding sample keys. */
export function attachCurves(
  tracks: ReturnType<typeof vectorCurves>,
  frames: Keyframe[],
  times: number[],
) {
  const first = frames.length - times.length;
  for (const [key, track] of tracks) {
    let index = 0;
    for (let i = 0; i < track.times.length - 1; i++) {
      const start = track.times[i],
        end = track.times[i + 1];
      while (times[index] < start) index++;
      const from = index;
      while (times[index] < end) index++;
      const a = frames[first + from][key],
        b = frames[first + index][key];
      const { out, incoming } = segmentSlopes(track, i, a, b);
      for (let j = from; j <= index; j++) {
        const frame = frames[first + j];
        const pair = ((frame.tangents ??= {})[key] ??= {});
        if (j === from) pair.out = out;
        else if (j === index) pair.in = incoming;
        else {
          const slope = cubicSlope(
            a,
            b,
            out,
            incoming,
            end - start,
            (times[j] - start) / (end - start),
          );
          pair.in = slope;
          pair.out = slope;
        }
      }
    }
  }
}

/** Promote adjacent linear spans to cubic by using their secant at both ends. */
export function exportCurves(
  frames: Keyframe[],
  key: TransformChannel,
  uniformSpan?: number,
) {
  if (!frames.some((f, i) => i + 1 < frames.length && f.tangents?.[key]?.out))
    return;
  const inTangents = [new Vector3()],
    outTangents: Vector3[] = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1],
      b = frames[i];
    const left = a.tangents?.[key]?.out,
      right = b.tangents?.[key]?.in;
    if (left && right) {
      const factor = uniformSpan ? (b.time - a.time) / uniformSpan : 1;
      outTangents.push(new Vector3(...left).multiplyScalar(factor));
      inTangents.push(new Vector3(...right).multiplyScalar(factor));
    } else {
      const rate = new Vector3(...b[key])
        .sub(new Vector3(...a[key]))
        .multiplyScalar(1 / (uniformSpan ?? b.time - a.time));
      if (!vector(rate).every((n) => Number.isFinite(Math.fround(n))))
        throw Error("Curve keys are too close together for export.");
      outTangents.push(rate);
      inTangents.push(rate);
    }
  }
  outTangents.push(new Vector3());
  return { interpolation: "hermite" as const, inTangents, outTangents };
}
