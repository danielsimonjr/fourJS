import {
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
} from "@fourjs/geometry";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  MATRIX_ROWS,
  NARROW_TYPES,
  XOR_CONSTANT,
  matrixArrayType,
  matrixEditedWords,
  matrixExpectedWords,
  matrixInitialWords,
  matrixShader,
  matrixAllocationWords,
} from "./storage-attribute-matrix.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/storage-attribute-matrix-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** The typed-array class a row's count form must allocate with. */
function rowTypeClass(row) {
  return { float: Float32Array, int: Int32Array, uint: Uint32Array }[row.kind];
}

function nativeAttributeFor(row, words) {
  const Attribute = row.instanced
    ? StorageInstancedBufferAttribute
    : StorageBufferAttribute;
  if (row.form === "typed") return new Attribute(words, row.itemSize);
  const attribute = new Attribute(row.count, row.itemSize, rowTypeClass(row));
  attribute.array.set(words);
  return attribute;
}

async function runRow(native, row) {
  const Type = matrixArrayType(row);
  const workgroup = row.workgroup ?? 1;

  const nativeWords = matrixInitialWords(row);
  const nativeAttribute = nativeAttributeFor(row, nativeWords);
  const buffer = native.createComputeBuffer({ attribute: nativeAttribute });

  const r187 = recorded(row.name);
  const record = {
    name: row.name,
    kind: row.kind,
    itemSize: row.itemSize,
    count: row.count,
    form: row.form,
    instanced: Boolean(row.instanced),
    byteLength: buffer.byteLength,
    // A vec3 storage element has a 16-byte WGSL stride, so r187's buffer for
    // this row is count × 16 bytes; a packed allocation is short by one word
    // per element and the shader's index arithmetic runs off the end.
    requiredBytes: matrixAllocationWords(row) * 4,
    phase: "kernel write",
    expected: [...matrixExpectedWords(row, nativeWords)],
    referenceStride: r187.stride,
    reference: r187.words,
  };
  try {
    native.compute({
      shader: matrixShader(row),
      bindings: [buffer],
      workgroups: [Math.ceil(row.count / workgroup), 1, 1],
    });
    record.actual = [...new Type(await native.readComputeBuffer(buffer))];
  } catch (error) {
    record.error = String(error && error.message);
  }
  buffer.dispose();
  return record;
}

async function runEditRow(native, row) {
  const Type = matrixArrayType(row);
  const workgroup = row.workgroup ?? 1;
  const words = matrixInitialWords(row);
  const nativeAttribute = nativeAttributeFor(row, words.slice());
  const buffer = native.createComputeBuffer({ attribute: nativeAttribute });

  const edited = matrixEditedWords(row);
  const expected = [...matrixExpectedWords(row, edited)];

  const record = {
    name: row.name,
    kind: row.kind,
    itemSize: row.itemSize,
    count: row.count,
    form: row.form,
    instanced: Boolean(row.instanced),
    phase: "CPU re-upload",
    expected,
  };
  try {
    // The version path a backend uses to notice an in-place edit.
    nativeAttribute.array.set(edited);
    nativeAttribute.markDirty();
    record.version = nativeAttribute.version;
    native.writeComputeBuffer(buffer, nativeAttribute.array);
    native.compute({
      shader: matrixShader(row),
      bindings: [buffer],
      workgroups: [Math.ceil(row.count / workgroup), 1, 1],
    });
    record.actual = [...new Type(await native.readComputeBuffer(buffer))];
  } catch (error) {
    record.error = String(error && error.message);
  }
  buffer.dispose();
  return record;
}

/**
 * A narrow `typeClass` (`Int8Array` … `Uint16Array`) on both sides. r187
 * widens the packed array to 32-bit words on upload because WGSL has no 8- or
 * 16-bit storage types; the readback is therefore four-byte words and the
 * oracle is evaluated on the widened values.
 */
async function runNarrowRow(native, narrow) {
  const count = 4;
  const narrowWords = new narrow.typeClass(count);
  for (let i = 0; i < count; i++) narrowWords[i] = i + 1;
  const widened = new Int32Array(narrowWords);
  const expected = [...widened].map((v, i) => ((v ^ XOR_CONSTANT) + i) | 0);
  const shader = `@group(0) @binding(0) var<storage, read_write> words : array<i32>;

@compute @workgroup_size(1)
fn computeMain(@builtin(global_invocation_id) id : vec3<u32>) {
  let i = id.x;
  words[i] = (words[i] ^ i32(0x6699cc33u)) + i32(i);
}`;

  const nativeAttribute = new StorageBufferAttribute(
    count,
    1,
    narrow.typeClass,
  );
  nativeAttribute.array.set(narrowWords);
  const record = {
    name: "narrow " + narrow.name,
    kind: "narrow",
    typeClass: narrow.name,
    widensTo: narrow.widensTo,
    count,
    itemSize: 1,
    phase: "kernel write",
    expected,
    nativeArrayType: nativeAttribute.array.constructor.name,
    nativeByteLength: nativeAttribute.array.byteLength,
    ...recorded("narrow " + narrow.name),
  };
  try {
    const buffer = native.createComputeBuffer({ attribute: nativeAttribute });
    record.byteLength = buffer.byteLength;
    native.compute({ shader, bindings: [buffer], workgroups: [count, 1, 1] });
    record.actual = [...new Int32Array(await native.readComputeBuffer(buffer))];
    buffer.dispose();
  } catch (error) {
    record.error = String(error && error.message);
  }
  return record;
}

window.storageAttributeMatrixProbe = async () => {
  const native = new WebgpuRenderer();
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    for (const row of MATRIX_ROWS) {
      rows.push(await runRow(native, row));
      rows.push(await runEditRow(native, row));
    }
    for (const narrow of NARROW_TYPES)
      rows.push(await runNarrowRow(native, narrow));
    return rows;
  } finally {
    native.dispose();
  }
};
document.body.dataset.storageAttributeMatrix = "ready";
