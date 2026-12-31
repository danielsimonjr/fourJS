import type { ClipRange, EditorSettings } from "./types.js";

/** Use absolute project times, including for keys interpolated across clip boundaries. */
export function playbackRange(settings: EditorSettings) {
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
  clips[index < 0 ? clips.length : index] = { ...draft, name };
  return { clips, activeClip: name };
}
