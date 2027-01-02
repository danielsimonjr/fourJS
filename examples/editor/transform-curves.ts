import type {
  Item,
  Keyframe,
  KeyTangents,
  TransformChannel,
  Vec,
} from "./types.js";

/** Channels with independent, per-second Hermite tangents. */
export const curveChannels = ["position", "scale"] as const;

/** Evaluate a cubic in normalized segment time, scaling derivatives by its duration. */
export function cubicVector(
  a: Vec,
  b: Vec,
  left: Vec,
  right: Vec,
  duration: number,
  u: number,
): Vec {
  return a.map(
    (value, i) =>
      value +
      (b[i] - value) * u * u * (3 - 2 * u) +
      duration * u * (1 - u) * ((1 - u) * left[i] - u * right[i]),
  ) as Vec;
}

/** Calculate the exact per-second derivative at a clip cut or inserted key. */
export function cubicSlope(
  a: Vec,
  b: Vec,
  left: Vec,
  right: Vec,
  duration: number,
  u: number,
): Vec {
  return a.map(
    (value, i) =>
      ((b[i] - value) * 6 * u * (1 - u)) / duration +
      (1 - u) * (1 - 3 * u) * left[i] +
      u * (3 * u - 2) * right[i],
  ) as Vec;
}

/** A cut through an existing curve shares the derivative on both sides. */
export function cutTangents(
  a: Keyframe,
  b: Keyframe | undefined,
  time: number,
): KeyTangents | undefined {
  if (time === a.time) return a.tangents;
  if (!b || !a.tangents || time <= a.time || time >= b.time) return;
  const duration = b.time - a.time;
  const result: KeyTangents = {};
  for (const key of curveChannels) {
    const left = a.tangents[key]?.out,
      right = b.tangents?.[key]?.in;
    if (!left || !right) continue;
    const slope = cubicSlope(
      a[key],
      b[key],
      left,
      right,
      duration,
      (time - a.time) / duration,
    );
    result[key] = { in: slope, out: slope };
  }
  return Object.keys(result).length ? result : undefined;
}

// Check both stationary points, including an overshoot too narrow for sampled validation.
function checkSpan(
  a: Vec,
  b: Vec,
  left: Vec,
  right: Vec,
  dt: number,
  key: TransformChannel,
) {
  const [min, max] = key === "position" ? [-10000, 10000] : [0.001, 1000];
  for (let i = 0; i < 3; i++) {
    const delta = b[i] - a[i];
    const c = dt * left[i],
      end = dt * right[i];
    const p = 3 * (c + end - 2 * delta);
    const q = 2 * (3 * delta - 2 * c - end);
    const discriminant = q * q - 4 * p * c;
    if (discriminant < 0) continue;
    // Use the product of roots to avoid cancellation for unequal roots.
    const r = -0.5 * (q + (q < 0 ? -1 : 1) * Math.sqrt(discriminant));
    for (const u of p === 0 ? [-c / q] : [r / p, c / r]) {
      if (!(u > 0 && u < 1)) continue;
      const value = cubicVector(a, b, left, right, dt, u)[i];
      if (!(value >= min && value <= max))
        throw Error(
          "The curve exceeds the allowed " + key + " range. Reduce its slopes.",
        );
    }
  }
}

/** Reject unmatched tangents, conflicting holds, non-finite speeds and interior overshoot. */
export function checkCurves(frames: Keyframe[]) {
  for (const [i, a] of frames.entries()) {
    if (!a.tangents) continue;
    for (const key of curveChannels) {
      const sides = a.tangents[key];
      if (!sides) continue;
      for (const v of [sides.in, sides.out])
        if (v?.some((value) => !Number.isFinite(Math.fround(value))))
          throw Error("Enter finite curve slopes.");
      if (sides.in && !frames[i - 1]?.tangents?.[key]?.out)
        throw Error("An incoming slope needs a preceding cubic key.");
      if (sides.out) {
        const b = frames[i + 1];
        const right = b?.tangents?.[key]?.in;
        if (!right || a.interpolation?.[key])
          throw Error("A cubic span needs two slopes and cannot hold axes.");
        checkSpan(a[key], b[key], sides.out, right, b.time - a.time, key);
      }
    }
  }
}

/** One reversible inspector action on an interval or an individual slope. */
export type CurveEdit = { key: TransformChannel } & (
  | { mode: "linear" | "step" | "cubic" }
  | { side: "in" | "out"; axis: number; value: number }
);

// Only clone the keys touched by an edit. History retains the previous arrays.
function slope(
  frame: Keyframe,
  key: TransformChannel,
  side: "in" | "out",
  value?: Vec,
) {
  const tangents = { ...frame.tangents },
    pair = { ...tangents[key] };
  if (value) pair[side] = value;
  else delete pair[side];
  if (pair.in || pair.out) tangents[key] = pair;
  else delete tangents[key];
  const result = { ...frame };
  if (Object.keys(tangents).length) result.tangents = tangents;
  else delete result.tangents;
  return result;
}

/** Change the outgoing interval or edit a slope at an exact authored timestamp. */
export function editCurve(item: Item, time: number, edit: CurveEdit): Item {
  const frames = item.keyframes?.slice() ?? [];
  const i = frames.findIndex((k) => k.time === time);
  const frame = frames[i];
  if (!frame) throw Error("Choose a key on the timeline.");
  const key = edit.key;
  if ("mode" in edit) {
    const next = frames[i + 1];
    if (!next) throw Error("Choose a key with a following interval.");
    const flat: Vec | undefined = edit.mode === "cubic" ? [0, 0, 0] : undefined;
    frames[i] = slope(frame, key, "out", flat);
    frames[i + 1] = slope(next, key, "in", flat);
    const modes = { ...frame.interpolation };
    if (edit.mode === "step") modes[key] = "step";
    else delete modes[key];
    if (Object.keys(modes).length) frames[i].interpolation = modes;
    else delete frames[i].interpolation;
  } else {
    const v = frame.tangents?.[key]?.[edit.side];
    if (!v || ![0, 1, 2].includes(edit.axis))
      throw Error("Select a cubic interval to edit its slopes.");
    const changed: Vec = [...v];
    changed[edit.axis] = edit.value;
    frames[i] = slope(frame, key, edit.side, changed);
  }
  checkCurves(frames);
  return { ...item, keyframes: frames };
}

/** Reconnect two cubic spans on deletion. Drop a lone handle alongside a linear or held span. */
export function removeKey(item: Item, time: number): Item {
  const frames = item.keyframes?.slice() ?? [];
  const i = frames.findIndex((k) => k.time === time);
  if (i < 0) return item;
  frames.splice(i, 1);
  for (const key of curveChannels) {
    const left = frames[i - 1]?.tangents?.[key]?.out;
    const right = frames[i]?.tangents?.[key]?.in;
    if (left && !right) frames[i - 1] = slope(frames[i - 1], key, "out");
    if (right && !left) frames[i] = slope(frames[i], key, "in");
  }
  checkCurves(frames);
  return { ...item, keyframes: frames };
}
