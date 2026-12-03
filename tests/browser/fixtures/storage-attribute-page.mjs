import {
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
} from "@fourjs/geometry";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import * as T from "three/webgpu";
import {
  StorageBufferAttribute as ReferenceStorageBufferAttribute,
  StorageInstancedBufferAttribute as ReferenceStorageInstancedBufferAttribute,
  Fn,
  add,
  bitXor,
  float,
  instanceIndex,
  int,
  storage,
  vec2,
} from "three/tsl";
import {
  ROWS,
  storageArrayType,
  storageEditedWords,
  storageElementType,
  storageExpectedWords,
  storageInitialWords,
} from "./storage-attribute-expected.mjs";

/**
 * r187's storage attribute round trip, compared word for word.
 *
 * For each row both sides construct the credited class from `three/tsl` (r187)
 * or `@fourjs/geometry` (fourJS), publish initial words, dispatch a kernel
 * that rewrites every element as a function of its own element index, and read
 * the GPU buffer back into CPU words. A second phase publishes edited words on
 * the CPU and dispatches the same kernel again, so the upload direction is
 * proved too. The expected words come from the renderer-independent oracle in
 * `storage-attribute-expected.mjs`; the float rows stay on dyadic rationals
 * and the int rows never leave the i32 range, so exact equality is the honest
 * threshold.
 *
 * The WGSL kernel and the TSL kernel state the same transform:
 * `2v + (i+1)/8` per float component with `i` the element index, and
 * `(v xor 0x6699cc33) + i` for ints. The element-index dependence is the
 * catching row: a backend that misorders lanes or misstates the item size
 * fails against the oracle, not merely against the other renderer.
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

/** Constructs the r187 attribute in the same class and form. */
function referenceAttributeFor(row, words) {
  if (row.form === "typed")
    return row.instanced
      ? new ReferenceStorageInstancedBufferAttribute(words, row.itemSize)
      : new ReferenceStorageBufferAttribute(words, row.itemSize);
  const attribute = row.instanced
    ? new ReferenceStorageInstancedBufferAttribute(row.count, row.itemSize)
    : new ReferenceStorageBufferAttribute(row.count, row.itemSize);
  attribute.array.set(words);
  return attribute;
}

async function runRow(native, reference, row) {
  const ArrayType = storageArrayType(row);
  const { count, itemSize } = row;

  const nativeWords0 = storageInitialWords(row);
  const nativeAttribute = nativeAttributeFor(row, nativeWords0);
  const buffer = native.createComputeBuffer({ attribute: nativeAttribute });

  const refWords0 = storageInitialWords(row);
  const refAttribute = referenceAttributeFor(row, refWords0);
  refAttribute.needsUpdate = true;
  const cells = storage(refAttribute, storageElementType(row), count);
  const kernel = Fn(() => {
    const at = instanceIndex;
    const v = cells.element(at);
    if (row.kind === "float") {
      // float(instanceIndex) first: an integer lane times 0.125 stays in the
      // integer type and truncates to zero, which is exactly the mistake the
      // oracle's (i+1)/8 term exists to catch.
      const bump = float(at).add(1).mul(0.125);
      cells
        .element(at)
        .assign(vec2(v.x.mul(2).add(bump), v.y.mul(2).add(bump)));
    } else {
      cells.element(at).assign(add(bitXor(v, int(0x6699cc33)), int(at)));
    }
  })().compute(count);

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

    await reference.computeAsync(kernel);
    const refBytes = await reference.getArrayBufferAsync(refAttribute);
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
    refAttribute.array.set(storageEditedWords(row));
    refAttribute.needsUpdate = true;
    await phase("CPU re-upload", storageEditedWords(row), true);
    return rows;
  } finally {
    buffer.dispose();
  }
}

window.storageAttributeProbe = async () => {
  const native = new WebgpuRenderer();
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    for (const row of ROWS)
      rows.push(...(await runRow(native, reference, row)));
    return rows;
  } finally {
    native.dispose();
    await reference.dispose();
  }
};
document.body.dataset.storageAttribute = "ready";
