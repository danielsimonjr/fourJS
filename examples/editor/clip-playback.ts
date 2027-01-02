import { relinkLayers, sliceLayers } from "./clip-layers.js";
import type { ClipRange, EditorSettings } from "./types.js";

/** Use absolute project times, including for keys interpolated across clip boundaries. */
export function playbackRange(settings: EditorSettings): ClipRange {
  return (
    settings.clips?.find((clip) => clip.name === settings.activeClip) ?? {
      name: "",
      start: 0,
      end: settings.duration,
    }
  );
}

/** A stopped or newly selected range begins at the end for reverse playback. */
export function firstTime(settings: EditorSettings) {
  const { start, end } = playbackRange(settings);
  return settings.timeScale < 0 ? end : start;
}

/** Evaluate from a fixed origin rather than accumulating per-frame errors.
 * The script clock counts distance traveled and stays monotonic through wraps.
 */
export function playbackFrame(
  settings: EditorSettings,
  seconds: number,
  from = firstTime(settings),
) {
  const { start, end } = playbackRange(settings);
  const span = end - start;
  const reverse = settings.timeScale < 0;
  const time = Math.max(start, Math.min(from, end));
  const speed = Math.abs(settings.timeScale);
  if (speed === 0) return { time, elapsed: 0, done: false };
  const position = reverse ? end - time : time - start;
  const distance =
    (position === span ? 0 : position) + Math.max(0, seconds) * speed;
  // Subtracting a fractional start can move an exact cycle a few ulps away
  // from its boundary. Avoid emitting the wrong endpoint on that video frame.
  const epsilon = Math.min(
    span * 1e-8,
    4 * Number.EPSILON * Math.max(end, distance),
  );
  if (!settings.loop && span - distance <= epsilon)
    return { time: reverse ? start : end, elapsed: span, done: true };
  const remainder = distance % span;
  const offset = span - remainder <= epsilon ? 0 : remainder;
  return {
    time: reverse ? end - offset : start + offset,
    elapsed: distance,
    done: false,
  };
}

/** The initial video length covers one pass through the selected range. */
export function videoDuration(settings: EditorSettings) {
  const { start, end } = playbackRange(settings);
  const seconds = (end - start) / (Math.abs(settings.timeScale) || 1);
  if (!settings.activeClip && settings.timeScale === 1)
    return Math.min(600, Math.max(0.1, Math.round(seconds * 10) / 10));
  return Math.min(600, Math.max(0.001, Number(seconds.toPrecision(12))));
}

/** Validate a draft and retain order when renaming an existing clip. */
export function saveClip(
  settings: EditorSettings,
  draft: ClipRange,
  replace: boolean,
) {
  const clips = [...(settings.clips ?? [])];
  const index = replace
    ? clips.findIndex((clip) => clip.name === settings.activeClip)
    : -1;
  const name = draft.name.trim();
  if (!name || name.length > 128) throw Error("Enter a clip name.");
  if (!(
    draft.start >= 0 &&
    draft.start < draft.end &&
    draft.end <= settings.duration
  ))
    throw Error("The end must be after the start.");
  if (clips.some((clip, i) => i !== index && clip.name === name))
    throw Error("Clip names must be unique.");
  if (index < 0 && clips.length >= 64)
    throw Error("A project can have up to 64 clips.");
  const previous = clips[index];
  clips[index < 0 ? clips.length : index] = {
    ...previous,
    start: draft.start,
    end: draft.end,
    name,
  };
  return {
    clips:
      previous && previous.name !== name
        ? relinkLayers(clips, previous.name, name)
        : clips,
    activeClip: name,
  };
}

/** Generate a distinct, bounded name without rewriting any existing names. */
function clipName(clips: readonly ClipRange[], base: string, first: number) {
  for (let i = first; ; i++) {
    const suffix = " " + String(i);
    const prefix = Array.from(base.slice(0, 128 - suffix.length));
    if (/[\uD800-\uDBFF]/.test(prefix.at(-1)?.slice(-1) ?? "")) prefix.pop();
    const name = prefix.join("").trimEnd() + suffix;
    if (!clips.some((clip) => clip.name === name)) return name;
  }
}

/** Create an interval by dragging either way on the project ruler. */
export function drawClip(settings: EditorSettings, a: number, b: number) {
  return saveClip(
    settings,
    {
      name: clipName(settings.clips ?? [], "Clip", 1),
      start: Math.min(a, b),
      end: Math.max(a, b),
    },
    false,
  );
}

/** Split a named range in place. The second half in playback order starts at the cut. */
export function splitClip(settings: EditorSettings, time: number) {
  const current = playbackRange(settings);
  if (!current.name || !(time > current.start && time < current.end))
    throw Error("Place the playhead inside a clip.");
  const clips = settings.clips!;
  // A layer follows its source by name, so each half would replay only a part.
  const used = clips.some((clip) =>
    clip.layers?.some((layer) => layer.source === current.name),
  );
  if (used)
    throw Error(
      `Another clip uses "${current.name}" as a layer. Remove that layer first.`,
    );
  if (clips.length >= 64) throw Error("A project can have up to 64 clips.");
  const phase = (time - current.start) / (current.end - current.start);
  const left = { ...current, end: time, ...sliceLayers(current, 0, phase) };
  const generated = /^Clip [1-9]\d*$/.test(current.name);
  const right = {
    name: clipName(clips, generated ? "Clip" : current.name, 2),
    start: time,
    end: current.end,
    ...sliceLayers(current, phase, 1),
  };
  return {
    clips: clips.flatMap((clip) => (clip === current ? [left, right] : [clip])),
    activeClip: settings.timeScale < 0 ? left.name : right.name,
  };
}

/** Change clip and file export order without shifting keys or timeline times. */
export function reorderClip(settings: EditorSettings, direction: -1 | 1) {
  const clips = [...(settings.clips ?? [])];
  const index = clips.findIndex((clip) => clip.name === settings.activeClip);
  const target = index + direction;
  if (index < 0 || !clips[target]) throw Error("Select a clip to move.");
  [clips[index], clips[target]] = [clips[target], clips[index]];
  return { clips };
}

/** Map a pointer to a project timestamp. Retain exact imported keys and clip
 * boundaries inside the snap radius. Free placement uses milliseconds.
 */
export function markerTime(
  settings: EditorSettings,
  time: number,
  tolerance: number,
  keys: readonly { time: number }[] = [],
) {
  if (!Number.isFinite(time)) throw Error("Invalid marker time.");
  const clamped = Math.max(0, Math.min(time, settings.duration));
  if (clamped === 0 || clamped === settings.duration) return clamped;
  let distance = Infinity;
  let best = Math.min(settings.duration, Math.round(clamped * 1000) / 1000);
  function test(candidate: number) {
    const delta = Math.abs(candidate - clamped);
    if (
      candidate >= 0 &&
      candidate <= settings.duration &&
      delta <= tolerance &&
      delta < distance
    ) {
      distance = delta;
      best = candidate;
    }
  }
  test(0);
  test(settings.duration);
  for (const key of keys) test(key.time);
  for (const clip of settings.clips ?? []) {
    test(clip.start);
    test(clip.end);
  }
  return best;
}
