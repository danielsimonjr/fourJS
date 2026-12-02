/**
 * Independent expected values for the r187 `deltaTime`, `frameId` and `RTTNode`
 * comparisons. No fourJS or three import: every value is computed from the
 * scripted probe schedule alone.
 *
 * Clock script: `performance.now` is stubbed to advance 250 ms on every read
 * while the measured renders run. One rendered frame is one clock update, and
 * one update performs exactly three monotonic reads (`lastTime`, the delta
 * read, then the new `lastTime`), the same sequence r187 `NodeFrame.update`
 * performs. With initialization only — no `compile` — and two `render` calls,
 * the CPU frame ids are 1 then 2 and the CPU deltas are 0.25 and 0.25 seconds;
 * both are exact in float16. `1/60` is never used.
 */

/** Seconds the scripted clock advances per `performance.now` read. */
export const SCRIPTED_CLOCK_STEP_SECONDS = 0.25;

/** Seconds between the previous and current update: one step, every frame. */
export function expectedDeltaTime() {
  return SCRIPTED_CLOCK_STEP_SECONDS;
}

/** One-based update ordinal: update k reports frame id k. */
export function expectedFrameId(update) {
  return update + 1;
}

/** Padded clock row channels: the clock value in `.r`, fixed `.g`/`.b`/`.a`. */
export function expectedClockRow(kind, update) {
  const value =
    kind === "frameId" ? expectedFrameId(update) : expectedDeltaTime();
  return [value, 0.5, 0.25, 1];
}

/** The constant RTT source color, `vec4(0.25, 0.5, 0.75, 1)`. */
export function expectedRTTConstant() {
  return [0.25, 0.5, 0.75, 1];
}

/**
 * The texel a size-row output sample reads. The internal target renders
 * `vec4(uv().x, uv().y, 0.25, 1)`, so the texel at column `i`, row `j` holds
 * `((i + 0.5) / width, (j + 0.5) / height, 0.25, 1)`. Sampling `(u, v)` picks
 * the texel `floor(u * width), floor(v * height)`, clamped — exact for both
 * nearest and linear filtering at a texel center or a clamped edge.
 */
export function expectedRTTSizeSample(width, height, u = 0.75, v = 0.25) {
  const i = Math.min(width - 1, Math.max(0, Math.floor(u * width)));
  const j = Math.min(height - 1, Math.max(0, Math.floor(v * height)));
  return [(i + 0.5) / width, (j + 0.5) / height, 0.25, 1];
}

/** The autoUpdate row keeps its first color after the source value changes. */
export function expectedRTTAutoUpdateKept() {
  return [0.25, 0.5, 0.75, 1];
}

/** A twin auto-update target shows the changed source color `u = 0.9`. */
export function expectedRTTAutoUpdateLive() {
  return [0.9, 0.5, 0.75, 1];
}
