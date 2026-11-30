import { AnimationClip } from "./clip.js";
import { AnimationTrack } from "./track.js";
import { numberAdapter } from "./values.js";

/** Timing and the property containing the indexed array of morph weights on the mixer target. */
export interface MorphSequenceOptions {
  readonly fps: number;
  /** Interpolate back to the first pose over one additional frame. Defaults to true. */
  readonly loop?: boolean;
  /** Defaults to "weights" for a native MorphWeights component. */
  readonly weightPath?: string;
}

/** Creates sparse linear weight tracks from a sequence of target indices. Repeated indices hold or revisit a pose. */
export function createMorphSequenceClip(
  name: string,
  targets: readonly number[],
  options: MorphSequenceOptions,
): AnimationClip {
  const { fps, loop = true, weightPath = "weights" } = options;
  if (
    !targets.length ||
    !(fps > 0 && Number.isFinite(fps)) ||
    !weightPath.length
  )
    throw new RangeError(
      "Expected morph targets, a positive frame rate and a weight path.",
    );
  const end = targets.length - Number(!loop),
    duration = end / fps;
  if (!Number.isFinite(duration))
    throw new RangeError(
      "Morph sequence duration exceeds the finite time range.",
    );
  const frames = new Map<number, Set<number>>();
  for (let frame = 0; frame <= end; frame++) {
    const target = targets[frame % targets.length];
    if (!Number.isSafeInteger(target) || target < 0)
      throw new RangeError(
        "Morph target indices must be nonnegative safe integers.",
      );
    let keys = frames.get(target);
    if (!keys) {
      keys = new Set([0, end]);
      frames.set(target, keys);
    }
    keys.add(frame);
    if (frame > 0) keys.add(frame - 1);
    if (frame < end) keys.add(frame + 1);
  }
  const tracks = Array.from(frames, ([target, keys]) => {
    const ordered = [...keys].sort((a, b) => a - b);
    return new AnimationTrack({
      path: weightPath + "." + String(target),
      times: ordered.map((t) => t / fps),
      values: ordered.map((t) =>
        Number(targets[t % targets.length] === target),
      ),
      adapter: numberAdapter,
    });
  });
  return new AnimationClip({ name, duration, tracks });
}

/** Groups names ending in decimal frame numbers by prefix and orders each sequence numerically.
 * Each track addresses the target's original array index, even when names are interleaved.
 */
export function createNamedMorphClips(
  names: readonly string[],
  options: MorphSequenceOptions,
): AnimationClip[] {
  const groups = new Map<string, { digits: string; index: number }[]>();
  names.forEach((name, index) => {
    let split = name.length;
    while (split > 0) {
      const code = name.charCodeAt(split - 1);
      if (code < 48 || code > 57) break;
      split--;
    }
    if (split === 0 || split === name.length) return;
    const prefix = name.slice(0, split);
    let group = groups.get(prefix);
    if (!group) {
      group = [];
      groups.set(prefix, group);
    }
    group.push({ digits: name.slice(split).replace(/^0+(?=\d)/, ""), index });
  });
  return Array.from(groups, ([prefix, group]) => {
    group.sort(
      (a, b) =>
        a.digits.length - b.digits.length ||
        (a.digits < b.digits ? -1 : a.digits > b.digits ? 1 : 0),
    );
    return createMorphSequenceClip(
      prefix,
      group.map((frame) => frame.index),
      options,
    );
  });
}
