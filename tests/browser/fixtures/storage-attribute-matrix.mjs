/**
 * Challenger matrix for #1398b's storage attributes — the cases the credited
 * four-row fixture does not reach: every `itemSize` the constructor documents
 * (1–4, so `vec3`'s padded stride is exercised), every 32-bit `typeClass`,
 * the narrower integer classes `BufferAttribute` also accepts, both
 * constructor forms, both classes, a count that crosses a 64-invocation
 * workgroup boundary, and the `needsUpdate`/`version` re-upload path.
 *
 * r187 is the reference on every row. Two of its recorded behaviours are not
 * guesses, they are in the r187 source this pin ships:
 *
 * - `WebGPUAttributeUtils.createAttribute` *pads* a storage attribute with
 *   `itemSize === 3` to four components ("WGSL does not support packed vec3
 *   data in storage buffers, pad to vec4") and reports `itemSize === 4` with a
 *   padded array afterwards, so its readback for a vec3 row is
 *   `count × 4` words with the fourth lane zero. `storageUnpad` below removes
 *   that padding so the comparison is against the same `count × itemSize`
 *   oracle fourJS is held to.
 * - The same function *widens* `Int8Array`/`Int16Array` to `Int32Array` and
 *   `Uint8Array`/`Uint16Array` to `Uint32Array` on upload ("WGSL has no 8 or
 *   16 bit integer types"), so a narrow `typeClass` still binds four-byte
 *   words on the GPU.
 */

export const MATRIX_ROWS = [
  {
    name: "float x1 typed",
    kind: "float",
    itemSize: 1,
    count: 5,
    form: "typed",
  },
  {
    name: "float x2 count",
    kind: "float",
    itemSize: 2,
    count: 3,
    form: "count",
  },
  {
    name: "float x3 count",
    kind: "float",
    itemSize: 3,
    count: 3,
    form: "count",
  },
  {
    name: "float x3 typed",
    kind: "float",
    itemSize: 3,
    count: 2,
    form: "typed",
  },
  {
    name: "float x3 instanced",
    kind: "float",
    itemSize: 3,
    count: 2,
    form: "count",
    instanced: true,
  },
  {
    name: "float x4 typed",
    kind: "float",
    itemSize: 4,
    count: 2,
    form: "typed",
  },
  { name: "int x1 typed", kind: "int", itemSize: 1, count: 4, form: "typed" },
  { name: "int x2 count", kind: "int", itemSize: 2, count: 3, form: "count" },
  { name: "int x3 typed", kind: "int", itemSize: 3, count: 2, form: "typed" },
  { name: "uint x1 count", kind: "uint", itemSize: 1, count: 4, form: "count" },
  {
    name: "float x2 instanced",
    kind: "float",
    itemSize: 2,
    count: 2,
    form: "count",
    instanced: true,
  },
  {
    name: "int x1 instanced",
    kind: "int",
    itemSize: 1,
    count: 3,
    form: "typed",
    instanced: true,
  },
  {
    name: "float x1 count 100",
    kind: "float",
    itemSize: 1,
    count: 100,
    form: "count",
    workgroup: 64,
  },
];

/** The narrow integer classes `BufferAttribute` accepts and r187 widens on upload. */
export const NARROW_TYPES = [
  { name: "Int8Array", typeClass: Int8Array, widensTo: "Int32Array" },
  { name: "Uint8Array", typeClass: Uint8Array, widensTo: "Uint32Array" },
  { name: "Int16Array", typeClass: Int16Array, widensTo: "Int32Array" },
  { name: "Uint16Array", typeClass: Uint16Array, widensTo: "Uint32Array" },
];

const ARRAY_TYPE = { float: Float32Array, int: Int32Array, uint: Uint32Array };
const WGSL_TYPE = {
  float: { 1: "f32", 2: "vec2<f32>", 3: "vec3<f32>", 4: "vec4<f32>" },
  int: { 1: "i32", 2: "vec2<i32>", 3: "vec3<i32>", 4: "vec4<i32>" },
  uint: { 1: "u32", 2: "vec2<u32>", 3: "vec3<u32>", 4: "vec4<u32>" },
};
const TSL_TYPE = {
  float: { 1: "float", 2: "vec2", 3: "vec3", 4: "vec4" },
  int: { 1: "int", 2: "ivec2", 3: "ivec3", 4: "ivec4" },
  uint: { 1: "uint", 2: "uvec2", 3: "uvec3", 4: "uvec4" },
};

/** The xor constant the float rows' sibling fixture already uses. */
export const XOR_CONSTANT = 0x6699cc33;

/** A row's typed array constructor. */
export function matrixArrayType(row) {
  return ARRAY_TYPE[row.kind];
}

/** A row's TSL element type string. */
export function matrixTslType(row) {
  return TSL_TYPE[row.kind][row.itemSize];
}

/** Fresh initial words; every word distinct and in range for the row's kind. */
export function matrixInitialWords(row) {
  const words = new ARRAY_TYPE[row.kind](row.count * row.itemSize);
  for (let i = 0; i < words.length; i++)
    words[i] = row.kind === "float" ? ((i * 13) % 7) / 16 : (i + 1) * 1000003;
  return words;
}

/** Fresh edited words: a different pattern so a skipped re-upload cannot pass. */
export function matrixEditedWords(row) {
  const words = new ARRAY_TYPE[row.kind](row.count * row.itemSize);
  for (let i = 0; i < words.length; i++)
    words[i] =
      row.kind === "float" ? 0.5 - (i + 1) * 0.25 : (-(i + 1) * 2000003) | 0;
  return words;
}

/** The kernel's transform of one word, evaluated on the CPU. */
export function matrixKernelWord(row, value, i) {
  if (row.kind === "float") return value * 2 + (i + 1) / 8;
  if (row.kind === "uint") return ((value ^ XOR_CONSTANT) >>> 0) + i;
  return ((value ^ XOR_CONSTANT) + i) | 0;
}

/** The whole expected readback after one kernel pass over `words`. */
export function matrixExpectedWords(row, words) {
  const out = new ARRAY_TYPE[row.kind](words.length);
  for (let i = 0; i < row.count; i++)
    for (let c = 0; c < row.itemSize; c++)
      out[i * row.itemSize + c] = matrixKernelWord(
        row,
        words[i * row.itemSize + c],
        i,
      );
  return out;
}

/**
 * Removes r187's vec3 upload padding from a readback: a row with
 * `itemSize === 3` comes back `count × 4` words because the GPU buffer's
 * element stride is four components, so keep the first three lanes of each
 * four-word element. Every other itemSize is returned unchanged.
 */
export function storageUnpad(row, readback, stride) {
  if (stride === row.itemSize) return [...readback];
  const out = [];
  for (let i = 0; i < row.count; i++)
    for (let c = 0; c < row.itemSize; c++) out.push(readback[i * stride + c]);
  return out;
}

/** The WGSL kernel for a row — same transform the oracle evaluates. */
export function matrixShader(row) {
  const type = WGSL_TYPE[row.kind][row.itemSize];
  const lane = ["x", "y", "z", "w"].slice(0, row.itemSize);
  if (row.kind === "float") {
    const value =
      row.itemSize === 1
        ? "words[i] * 2.0 + bump"
        : `${type}(${lane.map((l) => `v.${l} * 2.0 + bump`).join(", ")})`;
    const head = row.itemSize === 1 ? "" : "  let v = words[i];\n";
    return `@group(0) @binding(0) var<storage, read_write> words : array<${type}>;

@compute @workgroup_size(${row.workgroup ?? 1})
fn computeMain(@builtin(global_invocation_id) id : vec3<u32>) {
  let i = id.x;
  if (i >= ${row.count}u) { return; }
  let bump = f32(i) * 0.125 + 0.125;
${head}  words[i] = ${value};
}`;
  }
  const constant = row.kind === "uint" ? "0x6699cc33u" : "i32(0x6699cc33u)";
  const index = row.kind === "uint" ? "u32(i)" : "i32(i)";
  const value =
    row.itemSize === 1
      ? `(words[i] ^ ${constant}) + ${index}`
      : `${type}(${lane.map((l) => `(v.${l} ^ k) + ${index}`).join(", ")})`;
  const head =
    row.itemSize === 1 ? "" : `  let v = words[i];\n  let k = ${constant};\n`;
  return `@group(0) @binding(0) var<storage, read_write> words : array<${type}>;

@compute @workgroup_size(${row.workgroup ?? 1})
fn computeMain(@builtin(global_invocation_id) id : vec3<u32>) {
  let i = id.x;
  if (i >= ${row.count}u) { return; }
${head}  words[i] = ${value};
}`;
}

/**
 * Words a row's allocation must hold. A non-vec3 row is `count × itemSize`;
 * a vec3 row is `count × 4` words, because WGSL's storage stride for
 * `vec3<T>` is 16 bytes and r187 pads to it on upload. This is the number the
 * allocation is compared against, recorded so a packed (12-byte) allocation
 * is visible as a short allocation rather than as scrambled lanes.
 */
export function matrixAllocationWords(row) {
  return row.count * (row.itemSize === 3 ? 4 : row.itemSize);
}

/**
 * Pads a row's packed words into the WGSL storage layout, zero-filling the
 * fourth lane of each vec3 element. r187 does this itself on upload; the
 * fixture's `data` form must state it explicitly.
 */
export function matrixPaddedWords(row) {
  const words = matrixInitialWords(row);
  if (row.itemSize !== 3) return words;
  const out = new ARRAY_TYPE[row.kind](row.count * 4);
  for (let i = 0; i < row.count; i++)
    for (let c = 0; c < 3; c++) out[i * 4 + c] = words[i * 3 + c];
  return out;
}
