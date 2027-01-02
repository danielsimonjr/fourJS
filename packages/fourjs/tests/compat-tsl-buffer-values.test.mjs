import { expect, it } from "vitest";
import {
  BufferAttribute,
  Color,
  FloatType,
  IntType,
  Matrix3,
  Matrix4,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
} from "../src/compat/three.js";
import { MeshBasicNodeMaterial } from "../src/compat/node-material.js";
import { vec4 } from "../src/compat/tsl-core.js";
import {
  attributeArray,
  buffer,
  dynamicBufferAttribute,
  instancedArray,
  instancedBufferAttribute,
  referenceBuffer,
  storage,
} from "../src/compat/tsl-storage.js";
import {
  Color4,
  getConstNodeType,
  getTextureIndex,
  getTextureType,
  getTypeFromLength,
} from "../src/compat/tsl-utils.js";

it.each([
  [Int32Array, [-2, 3], "int", "ivec2"],
  [Uint32Array, [2, 3], "uint", "uvec2"],
  [Float32Array, [-0.5, 0.25], "float", "vec2"],
])(
  "preserves scalar and vector storage types and data",
  (ArrayType, values, scalar, vector) => {
    const flat = storage(new ArrayType(values));
    const paired = storage(new BufferAttribute(new ArrayType(values), 2));
    try {
      expect([flat.bufferType, flat.count]).toEqual([scalar, 2]);
      expect([paired.bufferType, paired.count]).toEqual([vector, 1]);
      expect(flat.buffer.data).toEqual(new ArrayType(values));
      expect(paired.buffer.data).toEqual(new ArrayType(values));
    } finally {
      flat.dispose();
      paired.dispose();
    }
  },
);

it("allocates integer vertex storage and unsigned instance storage", () => {
  const vertex = attributeArray(2, "ivec2");
  const instance = instancedArray(2, "uvec3");
  try {
    expect(vertex.buffer.data).toEqual(new Int32Array(4));
    expect(instance.buffer.data).toEqual(new Uint32Array(6));
    expect([vertex.value.itemSize, instance.value.itemSize]).toEqual([2, 3]);
    expect([vertex.count, instance.count]).toEqual([2, 2]);
  } finally {
    vertex.dispose();
    instance.dispose();
  }
});

it("builds separate per-vertex pairs and per-instance scalars from array inputs", () => {
  const material = new MeshBasicNodeMaterial();
  try {
    material.fragmentNode = vec4(
      dynamicBufferAttribute([0.25, 0.5, 0.75, 1], "vec2"),
      instancedBufferAttribute(Float32Array.of(0.75, 0.125)),
      1,
    );
    const native = material.native;
    expect(
      native.reflection.customAttributes.map(({ type, rate }) => [type, rate]),
    ).toEqual([
      ["vec2", "vertex"],
      ["float", "instance"],
    ]);
  } finally {
    material.dispose();
  }
});

it("copies complete buffers and supplies zero values for missing scalar references", () => {
  const material = new MeshBasicNodeMaterial();
  const input = [0.25, 0.5];
  const whole = buffer(input, "float");
  input[1] = 0.75;
  const defaults = referenceBuffer("weights", "float", 2, { weights: [] });
  try {
    expect(whole.getArrayCount()).toBe(2);
    expect(defaults.getArrayCount()).toBe(2);
    material.fragmentNode = vec4(whole.element(1), defaults.element(0), 0, 1);
    const native = material.native;
    const values = native.reflection.uniforms
      .filter(({ name }) => name.startsWith("fourValue"))
      .map(({ name }) => native.getUniform(name)[0]);
    expect(values).toEqual([0.25, 0.5, 0, 0]);
  } finally {
    material.dispose();
  }
});

it("preserves alpha in color copies and resets it when copying RGB", () => {
  const rgba = new Color4(0.25, 0.5, 0.75, 0.5);
  const copied = new Color4(rgba);
  expect([copied.r, copied.g, copied.b, copied.a]).toEqual([
    0.25, 0.5, 0.75, 0.5,
  ]);
  copied.set(0.75, 0.25, 0.5);
  expect([copied.r, copied.g, copied.b, copied.a]).toEqual([
    0.75, 0.25, 0.5, 0.5,
  ]);
  copied.set(rgba);
  expect(copied.a).toBe(0.5);
  copied.copy(new Color(0));
  expect([copied.r, copied.g, copied.b, copied.a]).toEqual([0, 0, 0, 1]);
  expect(() => copied.setAlpha(Infinity)).toThrow(RangeError);
});

it("maps value shapes and signed texture types without coercing channel indices", () => {
  expect(
    [1, 2, 3, 4].map((length) => getTypeFromLength(length, "int")),
  ).toEqual(["int", "ivec2", "ivec3", "ivec4"]);
  expect(getTypeFromLength(3, "uint")).toBe("uvec3");
  expect(getTypeFromLength(3, "bool")).toBe("bvec3");
  expect([9, 16].map((length) => getTypeFromLength(length))).toEqual([
    "mat3",
    "mat4",
  ]);
  expect(() => getTypeFromLength(5)).toThrow(RangeError);
  expect(
    [
      0,
      true,
      new Color4(),
      new Color(),
      new Vector2(),
      new Vector3(),
      new Vector4(),
      new Matrix3(),
      new Matrix4(),
      null,
    ].map(getConstNodeType),
  ).toEqual([
    "float",
    "bool",
    "vec4",
    "color",
    "vec2",
    "vec3",
    "vec4",
    "mat3",
    "mat4",
    null,
  ]);
  expect([FloatType, IntType, UnsignedIntType].map(getTextureType)).toEqual([
    "float",
    "int",
    "uint",
  ]);
  expect(getTextureIndex()).toBe(0);
  expect(getTextureIndex(2)).toBe(2);
  expect(() => getTextureIndex(-1)).toThrow(RangeError);
  expect(() => getTextureIndex(0.5)).toThrow(RangeError);
});
