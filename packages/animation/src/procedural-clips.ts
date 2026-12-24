import { Quaternion, Vector3, type ColorRGBA } from "@fourjs/math";
import { AnimationClip } from "./clip.js";
import { AnimationTrack } from "./track.js";
import {
  booleanAdapter,
  colorAdapter,
  numberAdapter,
  quaternionAdapter,
  vector3Adapter,
} from "./values.js";

function validateDuration(duration: number): void {
  if (!(Number.isFinite(duration) && duration > 0))
    throw new RangeError(
      "Procedural clip duration must be positive and finite.",
    );
}

/** Most keys a sampled procedural clip may hold: 10 keys per second for about 27 hours. */
const MAXIMUM_SAMPLED_KEYS = 1_000_000;

function sampledClip(
  duration: number,
  path: string,
  sample: () => Vector3,
): AnimationClip {
  validateDuration(duration);
  if (duration * 10 > MAXIMUM_SAMPLED_KEYS)
    throw new RangeError(
      `Procedural clip duration must be at most ${String(MAXIMUM_SAMPLED_KEYS / 10)} seconds.`,
    );
  const times: number[] = [];
  const values: Vector3[] = [];
  for (let i = 0; i < duration * 10; i++) {
    times.push(i / 10);
    values.push(sample());
  }
  return new AnimationClip({
    name: path,
    duration,
    tracks: [
      new AnimationTrack({ path, times, values, adapter: vector3Adapter }),
    ],
  });
}

/** Generates 10 shake keys per second from a caller-supplied uniform random source. */
export function createShakeClip(
  duration: number,
  scale: Readonly<Pick<Vector3, "x" | "y" | "z">>,
  random: () => number,
): AnimationClip {
  return sampledClip(
    duration,
    "transform.position",
    () =>
      new Vector3(
        (2 * random() - 1) * scale.x,
        (2 * random() - 1) * scale.y,
        (2 * random() - 1) * scale.z,
      ),
  );
}

/** Generates uniform scale pulses at 10 Hz and holds the last key until the clip ends. */
export function createPulsationClip(
  duration: number,
  amplitude: number,
  random: () => number,
): AnimationClip {
  return sampledClip(duration, "transform.scale", () => {
    const scale = random() * amplitude;
    return new Vector3(scale, scale, scale);
  });
}

/** Local transform axis.
 * @inline
 */
type Axis = "x" | "y" | "z";

/** Rotates a node one complete turn around a local axis over the clip duration. */
export function createRotationClip(
  duration: number,
  axis: Axis = "x",
): AnimationClip {
  validateDuration(duration);
  const direction = new Vector3();
  direction[axis] = 1;
  const fractions = [0, 0.25, 0.5, 0.75, 1];
  const track = new AnimationTrack({
    path: "transform.rotation",
    adapter: quaternionAdapter,
    times: fractions.map((f) => duration * f),
    values: fractions.map((f) =>
      new Quaternion().setFromAxisAngle(direction, f * 2 * Math.PI),
    ),
  });
  return new AnimationClip({ name: "rotation", duration, tracks: [track] });
}

/** Scales one local transform axis from zero to one. */
export function createScaleAxisClip(
  duration: number,
  axis: Axis = "x",
): AnimationClip {
  validateDuration(duration);
  const track = new AnimationTrack({
    path: "transform.scale." + axis,
    adapter: numberAdapter,
    times: [0, duration],
    values: [0, 1],
  });
  return new AnimationClip({ name: "scale", duration, tracks: [track] });
}

/** Makes a node invisible halfway through and restores visibility at the end. */
export function createVisibilityClip(duration: number): AnimationClip {
  validateDuration(duration);
  const track = new AnimationTrack({
    path: "visible",
    adapter: booleanAdapter,
    interpolation: "step",
    times: [0, duration / 2, duration],
    values: [true, false, true],
  });
  return new AnimationClip({ name: "visibility", duration, tracks: [track] });
}

/** Interpolates evenly spaced RGBA colors. The default binding targets a standard material on a mesh. */
export function createMaterialColorClip(
  duration: number,
  colors: readonly ColorRGBA[],
  path = "material.baseColor",
): AnimationClip {
  validateDuration(duration);
  const track = new AnimationTrack({
    path,
    adapter: colorAdapter,
    times: colors.map(
      (_, i) => (duration * i) / Math.max(1, colors.length - 1),
    ),
    values: colors,
  });
  return new AnimationClip({
    name: "material color",
    duration,
    tracks: [track],
  });
}
