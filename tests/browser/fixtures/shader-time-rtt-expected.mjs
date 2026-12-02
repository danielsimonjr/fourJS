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

/**
 * A second, deliberately uneven schedule. The steady rows above cannot tell a
 * measured clock from a `deltaTime` uniform pinned to `0.25`: both frames read
 * the same value, so a constant satisfies them. These steps differ per frame
 * (`0.5` then `0.125`, both exact in float16), so a pinned or frozen clock
 * cannot match both rows.
 */
export const SCRIPTED_VARYING_STEPS = [0.5, 0.125];

/** Measured frames the steady phase contributes before the uneven phase. */
export const STEADY_CLOCK_FRAMES = 2;

/** Seconds between the previous and current update: one step, every frame. */
export function expectedDeltaTime() {
  return SCRIPTED_CLOCK_STEP_SECONDS;
}

/** The uneven schedule's delta for one measured update ordinal. */
export function expectedVaryingDeltaTime(update) {
  return SCRIPTED_VARYING_STEPS[update - STEADY_CLOCK_FRAMES];
}

/** Padded row for the uneven schedule: the delta in `.r`. */
export function expectedVaryingDeltaRow(update) {
  return [expectedVaryingDeltaTime(update), 0.5, 0.25, 1];
}

/** Zero-based measured update k reports one-based frame id k + 1. */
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
