/** The independent CPU oracle `shader-compute-class-check.ts` compares against. */

/** The two operand values the three class rows each run at. */
export const COMPUTE_VALUES: readonly number[];
/** The atomic-op matrix the challenger rows run, one row per op. */
export const ATOMIC_OPS: readonly {
  readonly op: string;
  readonly method: string;
  readonly initial: number;
  readonly operand: number;
}[];

/** The words `atomicAdd(&words[1u], operand)` leaves on `[1, 2, 3]`. */
export function atomicWords(operand: number): number[];
/** The words a `storageBarrier()` orders, written by lane 0 and read by lane 1. */
export function barrierWords(value: number): number[];
/** The words a `var<workgroup>` slot carries across the barrier. */
export function workgroupWords(value: number): number[];
/** The word one op leaves in slot 1 — `u32` arithmetic wraps mod 2**32. */
export function atomicOpResult(
  op: string,
  initial: number,
  operand: number,
): number;
/** One op row's words and captured return value. */
export function atomicOpExpected(
  op: string,
  initial: number,
  operand: number,
): { words: number[]; out: number[] };
/** The words `atomicAdd(&words[index], value)` leaves on `[1, 2, 3]`. */
export function atomicEdgeWords(index: number, value: number): number[];
/** The words a signed `atomicAdd(&words[1u], value)` leaves on `[1, -7, 3]`. */
export function atomicSignedWords(value: number): number[];
/** The words `atomicAdd(&words[1u], 4294967295u)` leaves on `[1, 2, 3]` — wrap to 1. */
export function atomicOverflowWords(value: number): number[];
/** The 64-lane barrier row's expected words after `repeats` dispatches. */
export function barrierLanesExpected(
  value: number,
  lanes: number,
  repeats: number,
): number[];
/** One row's expected words for a class name and its input value. */
export function expectedWords(name: string, value: number): number[];
