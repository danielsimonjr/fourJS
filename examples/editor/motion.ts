import type { Item, Keyframe, Vec } from "./types.js";

/** Evaluate transforms and blend weights without copying mesh buffers or changing history. */
export function pose(item: Item, time: number): Item {
  const frames = item.keyframes;
  if (!frames?.length) return item;
  let low = 0,
    high = frames.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (frames[middle].time < time) low = middle + 1;
    else high = middle;
  }
  const b = frames[low],
    a = frames[Math.max(0, low - 1)];
  const u =
    b.time === a.time
      ? 0
      : Math.min(1, Math.max(0, (time - a.time) / (b.time - a.time)));
  const mix = (prop: "position" | "rotation" | "scale"): Vec =>
    a[prop].map((n, i) => n + (b[prop][i] - n) * u) as Vec;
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
  const frame: Keyframe = { time: at, position, rotation, scale };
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
