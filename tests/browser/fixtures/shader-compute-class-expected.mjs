/**
 * CPU oracle for the three compute-class comparisons of §1397a.
 *
 * This file imports neither fourJS nor three: every number below is derived
 * from the class's documented semantics and the kernel's own source, so a
 * renderer that quietly stopped dispatching cannot agree with it.
 *
 * Each kernel runs one workgroup of two invocations over three unsigned words
 * (`u32`), which is what keeps these rows in an integer storage buffer instead
 * of a normalized colour target — the values 5 and 9 and the neighbours 6 and
 * 10 would otherwise clip to 0 or 1 and both sides could agree while being
 * wrong.
 */

/** The word `atomicAdd` leaves in slot 1 given the kernel's initial contents. */
export function atomicWords(operand) {
  // `atomicAdd(&words[1u], v)` returns the pre-add value and stores 2 + v;
  // slots 0 and 2 are never touched, so they keep the 1 and 3 the buffer was
  // allocated with.
  return [1, 2 + operand, 3];
}

/** The words a `storageBarrier()` orders, written by lane 0 and read by lane 1. */
export function barrierWords(value) {
  // Lane 0 stores `value` into slot 1 before the barrier; lane 1 then copies it
  // to slot 0 and writes its successor to slot 2. Without the barrier that read
  // is a race, which is why no row asserts the barrier-less case.
  return [value, value, value + 1];
}

/** The words a `var<workgroup>` slot carries across the barrier. */
export function workgroupWords(value) {
  // Lane 0 writes the workgroup slot and a plain storage slot; lane 1 reads the
  // workgroup slot after the barrier and writes it out, plus its successor. The
  // two results agree only if lane 1 really read lane 0's workgroup write.
  return [value, value, value + 1];
}

/** The two operand values every row runs at, so each row varies with its input. */
export const COMPUTE_VALUES = [5, 9];

/** One row's expected words for a class name and its input value. */
export function expectedWords(name, value) {
  if (name === "AtomicFunctionNode") return atomicWords(value);
  if (name === "BarrierNode") return barrierWords(value);
  if (name === "WorkgroupInfoNode") return workgroupWords(value);
  throw new RangeError("Unknown compute class row: " + name);
}
