import {
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
} from "@fourjs/geometry";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import * as T from "three/webgpu";
import {
  StorageBufferAttribute as RefStorageBufferAttribute,
  StorageInstancedBufferAttribute as RefStorageInstancedBufferAttribute,
  Fn,
  add,
  bitXor,
  float,
  instanceIndex,
  int,
  ivec2,
  ivec3,
  ivec4,
  storage,
  uint,
  uvec2,
  uvec3,
  uvec4,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  MATRIX_ROWS,
  NARROW_TYPES,
  XOR_CONSTANT,
  matrixArrayType,
  matrixEditedWords,
  matrixExpectedWords,
  matrixInitialWords,
  matrixShader,
  matrixTslType,
  matrixAllocationWords,
  storageUnpad,
} from "./storage-attribute-matrix.mjs";

/**
 * The TSL assignment for one row, stated lane for lane at every itemSize, in
 * the row's own element type: an integer storage element must be packed with
 * `ivec`/`uvec`, not the float `vec`, or the assignment converts and the
 * readback stops being the words the oracle predicts.
 */
function tslAssign(cells, at, row) {
  const v = cells.element(at);
  const bump = float(at).add(1).mul(0.125);
  if (row.kind === "float") {
    if (row.itemSize === 1) return cells.element(at).assign(v.mul(2).add(bump));
    const lanes = [v.x, v.y, v.z, v.w]
      .slice(0, row.itemSize)
      .map((lane) => lane.mul(2).add(bump));
    const pack = { 2: vec2, 3: vec3, 4: vec4 }[row.itemSize];
    return cells.element(at).assign(pack(...lanes));
  }
  const k = row.kind === "uint" ? uint(XOR_CONSTANT) : int(XOR_CONSTANT);
  const idx = row.kind === "uint" ? uint(at) : int(at);
  const transform = (lane) => add(bitXor(lane, k), idx);
  if (row.itemSize === 1) return cells.element(at).assign(transform(v));
  const lanes = [v.x, v.y, v.z, v.w].slice(0, row.itemSize).map(transform);
  const pack =
    row.kind === "uint"
      ? { 2: uvec2, 3: uvec3, 4: uvec4 }[row.itemSize]
      : { 2: ivec2, 3: ivec3, 4: ivec4 }[row.itemSize];
  return cells.element(at).assign(pack(...lanes));
}

/** The typed-array class a row's count form must allocate with. */
function rowTypeClass(row) {
  return { float: Float32Array, int: Int32Array, uint: Uint32Array }[row.kind];
}

function referenceAttributeFor(row, words) {
  const Attribute = row.instanced
    ? RefStorageInstancedBufferAttribute
    : RefStorageBufferAttribute;
  if (row.form === "typed") return new Attribute(words, row.itemSize);
  const attribute = new Attribute(row.count, row.itemSize, rowTypeClass(row));
  attribute.array.set(words);
  return attribute;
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

async function runRow(native, reference, row) {
  const Type = matrixArrayType(row);
  const workgroup = row.workgroup ?? 1;

  const nativeWords = matrixInitialWords(row);
  const nativeAttribute = nativeAttributeFor(row, nativeWords);
  const buffer = native.createComputeBuffer({ attribute: nativeAttribute });

  const refAttribute = referenceAttributeFor(row, nativeWords);
  refAttribute.needsUpdate = true;
  const cells = storage(refAttribute, matrixTslType(row), row.count);
  const kernel = Fn(() => {
    tslAssign(cells, instanceIndex, row);
  })().compute(row.count, [workgroup]);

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
  try {
    await reference.computeAsync(kernel);
    const stride = refAttribute.itemSize;
    record.referenceStride = stride;
    record.reference = storageUnpad(
      row,
      [...new Type(await reference.getArrayBufferAsync(refAttribute))],
      stride,
    );
  } catch (error) {
    record.referenceError = String(error && error.message);
  }
  buffer.dispose();
  return record;
}

async function runEditRow(native, reference, row) {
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
async function runNarrowRow(native, reference, narrow) {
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

  const refAttribute = new RefStorageBufferAttribute(
    count,
    1,
    narrow.typeClass,
  );
  refAttribute.array.set(narrowWords);
  refAttribute.needsUpdate = true;
  const cells = storage(refAttribute, "int", count);
  const kernel = Fn(() => {
    const at = instanceIndex;
    cells
      .element(at)
      .assign(add(bitXor(cells.element(at), int(XOR_CONSTANT)), int(at)));
  })().compute(count, [1]);
  try {
    await reference.computeAsync(kernel);
    record.referenceArrayType = refAttribute.array.constructor.name;
    record.reference = [
      ...new Int32Array(await reference.getArrayBufferAsync(refAttribute)),
    ];
  } catch (error) {
    record.referenceError = String(error && error.message);
  }
  return record;
}

window.storageAttributeMatrixProbe = async () => {
  const native = new WebgpuRenderer();
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    for (const row of MATRIX_ROWS) {
      rows.push(await runRow(native, reference, row));
      rows.push(await runEditRow(native, reference, row));
    }
    for (const narrow of NARROW_TYPES)
      rows.push(await runNarrowRow(native, reference, narrow));
    return rows;
  } finally {
    native.dispose();
    await reference.dispose();
  }
};
document.body.dataset.storageAttributeMatrix = "ready";
