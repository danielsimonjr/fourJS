import { Euler, Quaternion } from "fourJS/math";
import type { Item, Keyframe, KeyModes, Vec } from "./types.js";

/** Locate the left key of a half-open interval, switching at the exact timestamp. */
function segment(frames: readonly Keyframe[], time: number): number {
  let low = 0,
    high = frames.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (frames[middle].time <= time) low = middle + 1;
    else high = middle;
  }
  return Math.max(0, low - 1);
}

/** Copy the interpolation on the source interval when cutting or inserting keys. */
export function outgoing(item: Item, time: number) {
  const frames = item.keyframes;
  const mode = frames?.length && frames[segment(frames, time)].interpolation;
  return mode ? { interpolation: { ...mode } } : {};
}

const rad = Math.PI / 180;

/** Last distinct float32 timestamp before a jump, when one fits in the interval. */
export function previousKeyTime(
  start: number,
  end: number,
): number | undefined {
  const f32 = new Float32Array([end]);
  if (!(f32[0] > 0)) return;
  const bits = new Uint32Array(f32.buffer);
  bits[0]--;
  if (f32[0] > start && f32[0] > Math.fround(start)) return f32[0];
}
/** Convert a keyed XYZ rotation in degrees to the native unit quaternion. */
export function rotationQuaternion([x, y, z]: Vec) {
  return new Quaternion().setFromEuler({
    x: x * rad,
    y: y * rad,
    z: z * rad,
    order: "XYZ",
  });
}

/** Keep authored multi-turn Euler tracks separate from imported shortest-arc rotation. */
function spherical(a: Vec, b: Vec, u: number): Vec {
  if (u === 0 || u === 1) return [...(u === 0 ? a : b)];
  const q = rotationQuaternion(a).slerp(rotationQuaternion(b), u);
  const { x, y, z } = new Euler().setFromQuaternion(q, "XYZ");
  return [x, y, z].map((angle, i) => {
    const reference = a[i] + (b[i] - a[i]) * u;
    const value = angle / rad;
    return value + 360 * Math.round((reference - value) / 360);
  }) as Vec;
}

/** Whether one transform axis or morph slot holds its outgoing value. */
export function held(mode: KeyModes[keyof KeyModes], component: number) {
  return mode === "step" || (Array.isArray(mode) && mode.includes(component));
}

/** Evaluate transforms and blend weights without copying mesh buffers or changing history. */
export function pose(item: Item, time: number): Item {
  const frames = item.keyframes;
  if (!frames?.length) return item;
  const index = segment(frames, time);
  const a = frames[index],
    b = frames[index + 1] ?? a;
  const u =
    b.time === a.time
      ? 0
      : Math.min(1, Math.max(0, (time - a.time) / (b.time - a.time)));
  const mix = (prop: "position" | "rotation" | "scale"): Vec => {
    const mode = a.interpolation?.[prop];
    if (prop === "rotation" && a.interpolation?.rotation === "spherical")
      return spherical(a.rotation, b.rotation, u);
    return a[prop].map((n, i) =>
      held(mode, i) ? n : n + (b[prop][i] - n) * u,
    ) as Vec;
  };
  const result: Item = {
    ...item,
    position: mix("position"),
    rotation: mix("rotation"),
    scale: mix("scale"),
  };
  // A transform-only key in an older project retains the authored blend.
  if ((a.weights || b.weights) && item.mesh?.morphs) {
    result.sampledWeights = item.mesh.morphs.map(({ weight }, i) => {
      const start = a.weights?.[i] ?? weight;
      if (held(a.interpolation?.weights, i)) return start;
      const end = b.weights?.[i] ?? weight;
      return u === 1 ? end : start + (end - start) * u;
    });
  } else delete result.sampledWeights;
  return result;
}

/** Commit a preview edit as the current pose while keeping target streams shared. */
export function authoredPose(item: Item): Item {
  const weights = item.sampledWeights;
  if (!weights) return item;
  const next = { ...item };
  delete next.sampledWeights;
  if (item.mesh?.morphs?.some((m, i) => m.weight !== weights[i])) {
    next.mesh = {
      ...item.mesh,
      morphs: item.mesh.morphs.map((m, i) => ({ ...m, weight: weights[i] })),
    };
  }
  return next;
}

/** Preserve exact imported timestamps, rounding only newly authored keys to milliseconds. */
export function keyTime(item: Item, time: number): number {
  return item.keyframes?.some((frame) => frame.time === time)
    ? time
    : Math.round(time * 1000) / 1000;
}

/** Capture a complete pose and leave the bind weights untouched when keying a preview. */
export function keyed(item: Item, time: number, exact = false): Item {
  const at = exact ? time : keyTime(item, time);
  const { position, rotation, scale } = item;
  const frame: Keyframe = {
    time: at,
    position,
    rotation,
    scale,
    ...outgoing(item, at),
  };
  if (item.mesh?.morphs)
    frame.weights =
      item.sampledWeights?.slice() ?? item.mesh.morphs.map((m) => m.weight);
  const rest = item.keyframes?.filter((k) => k.time !== at) ?? [];
  const next = {
    ...item,
    keyframes: [...rest, frame].sort((a, b) => a.time - b.time),
  };
  delete next.sampledWeights;
  return next;
}
