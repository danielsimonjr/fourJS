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

/**
 * The `AtomicFunctionNode` op matrix the challenger rows run: one row per op
 * beyond `atomicAdd`, each with its own initial word so a row cannot agree by
 * being constant. `atomicStore` returns nothing, so its row pairs the store
 * with an `atomicLoad` readback instead of a pre-op capture.
 */
export const ATOMIC_OPS = [
  { op: "atomicSub", method: "ATOMIC_SUB", initial: 3, operand: 5 },
  { op: "atomicMax", method: "ATOMIC_MAX", initial: 3, operand: 7 },
  { op: "atomicMin", method: "ATOMIC_MIN", initial: 9, operand: 7 },
  { op: "atomicAnd", method: "ATOMIC_AND", initial: 13, operand: 6 },
  { op: "atomicOr", method: "ATOMIC_OR", initial: 8, operand: 7 },
  { op: "atomicXor", method: "ATOMIC_XOR", initial: 10, operand: 6 },
  { op: "atomicStore", method: "ATOMIC_STORE", initial: 2, operand: 5 },
];

/** The word one op leaves in slot 1 — `u32` arithmetic wraps mod 2**32. */
export function atomicOpResult(op, initial, operand) {
  switch (op) {
    case "atomicSub":
      return (initial - operand) >>> 0;
    case "atomicMax":
      return Math.max(initial, operand);
    case "atomicMin":
      return Math.min(initial, operand);
    case "atomicAnd":
      return initial & operand;
    case "atomicOr":
      return initial | operand;
    case "atomicXor":
      return initial ^ operand;
    case "atomicStore":
      return operand;
    default:
      throw new RangeError("Unknown atomic op: " + op);
  }
}

/**
 * One op row's words: the op targets slot 1 of `[0, initial, 0]`, and slot 0
 * of the *output* buffer captures the call's return — the pre-op value, or,
 * for `atomicStore`, the `atomicLoad` that reads the stored word back.
 */
export function atomicOpExpected(op, initial, operand) {
  return {
    words: [0, atomicOpResult(op, initial, operand), 0],
    out: [op === "atomicStore" ? operand : initial],
  };
}

/** The words `atomicAdd(&words[index], value)` leaves on `[1, 2, 3]`. */
export function atomicEdgeWords(index, value) {
  const words = [1, 2, 3];
  words[index] = (words[index] + value) >>> 0;
  return words;
}

/** The words a signed `atomicAdd(&words[1u], value)` leaves on `[1, -7, 3]`. */
export function atomicSignedWords(value) {
  return [1, -7 + value, 3];
}

/** The words `atomicAdd(&words[1u], 4294967295u)` leaves on `[1, 2, 3]` — wrap to 1. */
export function atomicOverflowWords(value) {
  return [1, (2 + value) >>> 0, 3];
}

/**
 * The 64-lane barrier row: lane `i` writes slot `i`, the `workgroupBarrier()`
 * orders the workgroup, then lane `i` reads slot `63 - i` — a lane that runs
 * *after* it in dispatch order — and accumulates into storage slot `i`. The
 * row dispatches `repeats` times, so the read is `repeats` copies of the
 * neighbour's write.
 */
export function barrierLanesExpected(value, lanes, repeats) {
  const words = new Array(lanes);
  for (let lane = 0; lane < lanes; lane += 1)
    words[lane] = repeats * (value + (lanes - 1 - lane));
  return words;
}

/** One row's expected words for a class name and its input value. */
export function expectedWords(name, value) {
  if (name === "AtomicFunctionNode") return atomicWords(value);
  if (name === "BarrierNode") return barrierWords(value);
  if (name === "WorkgroupInfoNode") return workgroupWords(value);
  throw new RangeError("Unknown compute class row: " + name);
}
