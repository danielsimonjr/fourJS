import { Vector3 } from "@fourjs/math";
import { AnimationClip } from "./clip.js";
import { AnimationTrack } from "./track.js";
import { vector3Adapter } from "./values.js";

function sampledClip(
  duration: number,
  path: string,
  sample: () => Vector3,
): AnimationClip {
  if (!(Number.isFinite(duration) && duration > 0))
    throw new RangeError(
      "Procedural clip duration must be positive and finite.",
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
