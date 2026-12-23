import {
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
} from "@fourjs/geometry";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  ROWS,
  storageArrayType,
  storageEditedWords,
  storageExpectedWords,
  storageInitialWords,
} from "./storage-attribute-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/storage-attribute-page.json" with { type: "json" };

const recorded = recordedPage(recording);
let r187;

/**
 * r187's storage attribute round trip, compared word for word.
 *
 * Each row constructs the credited class from `@fourjs/geometry`, publishes
 * initial words, dispatches a kernel that rewrites every element as a function
 * of its own element index, and reads the GPU buffer back into CPU words. The
 * words of the `three/tsl` class are recorded from r187. A second phase publishes edited words on
 * the CPU and dispatches the same kernel again, so the upload direction is
 * proved too. The expected words come from the renderer-independent oracle in
 * `storage-attribute-expected.mjs`; the float rows stay on dyadic rationals
 * and the int rows never leave the i32 range, so exact equality is the honest
 * threshold.
 *
 * The WGSL kernel and the recorded TSL kernel state the same transform:
 * `2v + (i+1)/8` per float component with `i` the element index, and
 * `(v xor 0x6699cc33) + i` for ints. The element-index dependence is the
 * catching row: a backend that misorders lanes or misstates the item size
 * fails against the oracle, not merely against the recording.
 */

const FLOAT_SHADER = `@group(0) @binding(0) var<storage, read_write> words : array<vec2<f32>>;

@compute @workgroup_size(1)
fn computeMain(@builtin(global_invocation_id) id : vec3<u32>) {
  let i = id.x;
  let v = words[i];
  let bump = f32(i) * 0.125 + 0.125;
  words[i] = vec2<f32>(v.x * 2.0 + bump, v.y * 2.0 + bump);
}`;

const INT_SHADER = `@group(0) @binding(0) var<storage, read_write> words : array<i32>;

@compute @workgroup_size(1)
fn computeMain(@builtin(global_invocation_id) id : vec3<u32>) {
  let i = id.x;
  words[i] = (words[i] ^ i32(0x6699cc33u)) + i32(i);
}`;

function shaderFor(row) {
  return row.kind === "int" ? INT_SHADER : FLOAT_SHADER;
}

/** Constructs the fourJS attribute in the row's class and constructor form. */
function nativeAttributeFor(row, words) {
  if (row.form === "typed")
    return row.instanced
      ? new StorageInstancedBufferAttribute(words, row.itemSize)
      : new StorageBufferAttribute(words, row.itemSize);
  const attribute = row.instanced
    ? new StorageInstancedBufferAttribute(row.count, row.itemSize)
    : new StorageBufferAttribute(row.count, row.itemSize);
  attribute.array.set(words);
  return attribute;
}

async function runRow(native, row) {
  const ArrayType = storageArrayType(row);
  const { count, itemSize } = row;

  const nativeWords0 = storageInitialWords(row);
  const nativeAttribute = nativeAttributeFor(row, nativeWords0);
  const buffer = native.createComputeBuffer({ attribute: nativeAttribute });

  const rows = [];
  async function phase(name, input, reupload) {
    // The expected words are snapshot first: the typed-array constructor form
    // adopts `input` as the attribute's own array, so the readback below
    // mutates it in place and an oracle computed afterwards would read the
    // GPU's words instead of the values that went in.
    const expected = [...storageExpectedWords(row, input)];
    if (reupload) native.writeComputeBuffer(buffer, nativeAttribute.array);
    native.compute({
      shader: shaderFor(row),
      bindings: [buffer],
      workgroups: [count, 1, 1],
    });
    const nativeReadback = new ArrayType(
      await native.readComputeBuffer(buffer),
    );
    nativeAttribute.array.set(nativeReadback);
    nativeAttribute.markDirty();

    const refBytes = r187("refBytes");
    const refReadback = new ArrayType(refBytes);

    rows.push({
      kind: row.kind,
      instanced: row.instanced,
      form: row.form,
      phase: name,
      count,
      itemSize,
      actual: [...nativeReadback],
      reference: [...refReadback],
      expected,
    });
  }

  try {
    await phase("kernel write", nativeWords0, false);
    nativeAttribute.array.set(storageEditedWords(row));
    await phase("CPU re-upload", storageEditedWords(row), true);
    return rows;
  } finally {
    buffer.dispose();
  }
}

window.storageAttributeProbe = async () => {
  r187 = recorded.inOrder("page");
  const native = new WebgpuRenderer();
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    for (const row of ROWS) rows.push(...(await runRow(native, row)));
    return rows;
  } finally {
    native.dispose();
  }
};
document.body.dataset.storageAttribute = "ready";
