/**
 * CPU oracle for the r187 storage-attribute round trip — no renderer import.
 *
 * Every word is chosen so the GPU kernel's arithmetic is exact: the float
 * rows stay on dyadic rationals (k/16, k/8, doubling), so an f32 storage
 * round trip has exactly one right answer and the comparison can require
 * bit-equality rather than a threshold. The int rows stay inside the i32
 * range, so the xor-and-add kernel never wraps and the CPU's 32-bit
 * arithmetic is the same function the WGSL kernel evaluates.
 */

/** The four comparisons: both classes, both numeric kinds, both constructor forms. */
export const ROWS = [
  { kind: "float", instanced: false, form: "count", count: 3, itemSize: 2 },
  { kind: "int", instanced: false, form: "typed", count: 4, itemSize: 1 },
  { kind: "float", instanced: true, form: "count", count: 2, itemSize: 2 },
  { kind: "int", instanced: true, form: "typed", count: 3, itemSize: 1 },
];

/** The typed array a row's attribute allocates. */
export function storageArrayType(row) {
  return row.kind === "int" ? Int32Array : Float32Array;
}

/** The r187 element type string the TSL storage node declares. */
export function storageElementType(row) {
  return row.kind === "int" ? "int" : "vec2";
}

/** Fresh initial contents: small distinct words, signed for the int rows. */
export function storageInitialWords(row) {
  const words = new (storageArrayType(row))(row.count * row.itemSize);
  for (let i = 0; i < words.length; i++)
    words[i] = row.kind === "int" ? (i + 1) * 1000003 : ((i * 13) % 7) / 16;
  return words;
}

/** Fresh edited contents: a different signed, non-constant pattern. */
export function storageEditedWords(row) {
  const words = new (storageArrayType(row))(row.count * row.itemSize);
  for (let i = 0; i < words.length; i++)
    words[i] =
      row.kind === "int" ? (-(i + 1) * 2000003) | 0 : 0.5 - (i + 1) * 0.25;
  return words;
}

/**
 * The kernel's per-element transform, evaluated on the CPU: element `i`'s
 * word becomes `2v + (i+1)/8` for floats and `(v xor 0x6699cc33) + i` for
 * ints, with `i` the element index so a lane-ordering mistake cannot pass.
 */
export function storageKernelWord(row, value, i) {
  if (row.kind === "int") return ((value ^ 0x6699cc33) + i) | 0;
  return value * 2 + (i + 1) / 8;
}

/** The whole expected readback after one kernel pass over `words`. */
export function storageExpectedWords(row, words) {
  const out = new (storageArrayType(row))(words.length);
  for (let i = 0; i < row.count; i++)
    for (let c = 0; c < row.itemSize; c++)
      out[i * row.itemSize + c] = storageKernelWord(
        row,
        words[i * row.itemSize + c],
        i,
      );
  return out;
}
