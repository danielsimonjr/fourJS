import type { Item, Keyframe, Vec } from "./types.js";

/** Evaluate a sorted transform track in seconds without changing the edit history. */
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
  return {
    ...item,
    position: mix("position"),
    rotation: mix("rotation"),
    scale: mix("scale"),
  };
}

/** Preserve exact imported timestamps, rounding only newly authored keys to milliseconds. */
export function keyTime(item: Item, time: number): number {
  return item.keyframes?.some((frame) => frame.time === time)
    ? time
    : Math.round(time * 1000) / 1000;
}

/** Replace or insert one transform while preserving other frames in time order. */
export function keyed(item: Item, time: number): Item {
  const at = keyTime(item, time);
  const { position, rotation, scale } = item;
  const frame: Keyframe = { time: at, position, rotation, scale };
  const rest = item.keyframes?.filter((k) => k.time !== at) ?? [];
  return {
    ...item,
    keyframes: [...rest, frame].sort((a, b) => a.time - b.time),
  };
}
