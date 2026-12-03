/**
 * Independent expected values for the r187 `Fn` and `time` comparisons. No
 * fourJS and no three import: every value is computed from the probe's inputs
 * and its scripted clock schedule alone.
 *
 * ## `Fn`
 *
 * Each row's first lane is the value the function body returns for one input
 * `x`; the lanes after it carry the input and two fixed paddings, so a row is
 * never a constant across the fixture's columns and never equals the clear
 * colour on one engine by accident. The arithmetic is written out per row, the
 * way the body spells it, rather than derived from the fourJS helper.
 *
 * ## `time`
 *
 * `performance.now` is stubbed so one clock update performs three reads spaced
 * by that frame's step, which is the sequence r187 `NodeFrame.update` and the
 * fourJS `ShaderFrameClock` both perform. `time` is the running sum of those
 * steps, so the value after each frame is exact in float16 only while every
 * step is a dyadic rational — `0.25`, `0.5` and `0.125` are, and `1/60` is not
 * used anywhere.
 */

/** Input values the `Fn` rows sweep. None equals a clear-colour lane. */
export const FN_INPUTS = [0.2, 0.45, 0.8];

/** Value of the live uniform a body's omitted parameter defaults to. */
export const FN_DEFAULT = 0.55;

/** Fixed padding lanes every row carries after its own values. */
export const FN_PADDING = [0.5, 0.25, 1];

/** The `Fn` rows the fixture draws, in order. */
export const FN_KINDS = [
  "Fn",
  "Fn array parameters",
  "Fn layout object",
  "Fn layout string",
  "Fn default omitted",
  "Fn default supplied",
  "Fn named arguments",
];

/**
 * First-lane value of one `Fn` row at input `x`, written as the body reads.
 * @param {string} kind one of {@link FN_KINDS}
 * @param {number} x the call's input
 */
export function expectedFnValue(kind, x) {
  switch (kind) {
    case "Fn":
      return x + 0.25;
    case "Fn array parameters":
      return x * 2 - 0.25;
    case "Fn layout object":
      return x * 3 + 0.125;
    case "Fn layout string":
      return x - 0.375;
    case "Fn default omitted":
      return FN_DEFAULT + 0.25;
    case "Fn default supplied":
      return x + 0.25;
    case "Fn named arguments":
      return x * 0.5 + 0.125;
    default:
      throw new RangeError(`unknown Fn row ${JSON.stringify(kind)}`);
  }
}

/**
 * One `Fn` row's four lanes at input `x`. Lane 1 repeats the input, so the row
 * moves whenever the input moves even when the body ignores it.
 */
export function expectedFnRow(kind, x) {
  return [expectedFnValue(kind, x), x, FN_PADDING[0], FN_PADDING[1]];
}

/** Seconds each measured frame advances the scripted clock. */
export const TIME_STEPS = [0.25, 0.25, 0.5, 0.125];

/** Seconds accumulated after each measured frame — one entry per frame. */
export function expectedTimeValues() {
  const values = [];
  let total = 0;
  for (const step of TIME_STEPS) {
    total += step;
    values.push(total);
  }
  return values;
}

/** `time` row for one measured frame: the accumulated seconds in lane 0. */
export function expectedTimeRow(frame) {
  const values = expectedTimeValues();
  if (!Number.isInteger(frame) || frame < 0 || frame >= values.length)
    throw new RangeError(`no measured time frame ${String(frame)}`);
  return [values[frame], FN_PADDING[0], FN_PADDING[1], 1];
}

/**
 * The row a frame must repeat when neither clock advances: the last measured
 * value, not a wall-clock reading.
 */
export function expectedFrozenTimeRow() {
  const values = expectedTimeValues();
  return [values[values.length - 1], FN_PADDING[0], FN_PADDING[1], 1];
}
