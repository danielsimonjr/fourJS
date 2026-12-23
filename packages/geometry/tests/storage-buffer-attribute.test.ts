import { expect, it } from "vitest";
import {
  BufferAttribute,
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
} from "../src/index.js";

/**
 * Counts, array lengths and flags below are the values of the classes that
 * three 0.187.0 exports from `three/webgpu` and `three/tsl`.
 */

it("mirrors r187's count × itemSize allocation with the Float32Array default", () => {
  const native = new StorageBufferAttribute(3, 2);
  expect(native.count).toBe(3);
  expect(native.itemSize).toBe(2);
  expect(native.array).toBeInstanceOf(Float32Array);
  expect(native.array).toHaveLength(6);
  expect([...native.array]).toEqual([0, 0, 0, 0, 0, 0]);
  expect(native.isStorageBufferAttribute).toBe(true);
  // The other class's flag is absent, checked with `in` because TypeScript
  // narrows the declared property set of each class.
  expect("isStorageInstancedBufferAttribute" in native).toBe(false);
  expect(native.rate).toBe("vertex");
});

it("mirrors r187's explicit typed-array class on the count form", () => {
  const native = new StorageBufferAttribute(2, 3, Int32Array);
  expect(native.array).toBeInstanceOf(Int32Array);
  expect(native.array).toHaveLength(6);
  expect([...native.array]).toEqual([0, 0, 0, 0, 0, 0]);
  expect(native.count).toBe(2);
  const unsigned = new StorageBufferAttribute(4, 1, Uint32Array);
  expect(unsigned.array).toBeInstanceOf(Uint32Array);
  expect(unsigned.array).toHaveLength(4);
});

it("adopts a caller's typed array as the buffer, with itemSize still applied", () => {
  const words = Float32Array.of(0.5, -0.25, 3, 1 / 8, 12, -6);
  const native = new StorageBufferAttribute(words, 2);
  // Like r187, the class stores the very array it was handed, with no defensive
  // copy, so in-place edits stay visible to the GPU upload path.
  expect(native.array).toBe(words);
  expect(native.count).toBe(3);
  expect(native.itemSize).toBe(2);
  expect(native.isStorageBufferAttribute).toBe(true);
});

it("mirrors r187's instanced storage default of one element per instance", () => {
  const native = new StorageInstancedBufferAttribute(4, 2, Uint32Array);
  expect(native.count).toBe(4);
  expect(native.itemSize).toBe(2);
  expect(native.array).toBeInstanceOf(Uint32Array);
  expect(native.array).toHaveLength(8);
  expect([...native.array]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  expect(native.isStorageInstancedBufferAttribute).toBe(true);
  expect("isStorageBufferAttribute" in native).toBe(false);
  // r187 derives the per-instance rate from InstancedBufferAttribute's
  // meshPerAttribute, default 1; fourJS states the same rate directly.
  expect(native.rate).toBe("instance");
  expect(native).toBeInstanceOf(BufferAttribute);
});

it("adopts an instanced caller array as the buffer without copying it", () => {
  const words = Int32Array.of(-1, 7, 0x41424344, 2 ** 30);
  const native = new StorageInstancedBufferAttribute(words, 1);
  expect(native.array).toBe(words);
  expect(native.count).toBe(4);
  expect(native.itemSize).toBe(1);
  expect(native.rate).toBe("instance");
});

it("rejects an incomplete trailing element where r187 reports a fractional count", () => {
  const words = Float32Array.of(1, 2, 3, 4, 5);
  // r187 stores the five words and reports the raw division 5 / 2 = 2.5 —
  // BufferAttribute does not floor, so its element count is fractional.
  // fourJS's shared BufferAttribute validation refuses a partial element
  // instead — a stated guard divergence, not a matched behavior.
  expect(() => new StorageBufferAttribute(words, 2)).toThrow(RangeError);
  expect(() => new StorageInstancedBufferAttribute(words, 2)).toThrow(
    RangeError,
  );
});

it("rejects a negative element count like r187's typed-array allocation", () => {
  expect(() => new StorageBufferAttribute(-2, 3)).toThrow(RangeError);
  expect(() => new StorageInstancedBufferAttribute(-2, 3)).toThrow(RangeError);
});

it("keeps the packed words editable in place and publishable to a backend", () => {
  const native = new StorageBufferAttribute(2, 2);
  native.array.set([0.5, -0.5, 0.25, 2]);
  native.needsUpdate = true;
  expect(native.version).toBe(1);
  native.markDirty();
  expect(native.version).toBe(2);
  expect(native.getComponent(1, 0)).toBe(0.25);
  expect(native.getX(0)).toBe(0.5);
  expect(native.getY(1)).toBe(2);
});

it("keeps a vec3 element packed in the array while the GPU needs four words per element", () => {
  // r187 keeps the attribute's own array packed (itemSize 3, count × 3 words)
  // and pads only the GPU copy on upload, reporting itemSize 4 afterwards.
  // fourJS's attribute is equally packed; the padded layout belongs to the
  // backend, so the check here records the packed size the allocation must
  // grow from rather than asserting the padding itself.
  const native = new StorageBufferAttribute(2, 3);
  expect(native.itemSize).toBe(3);
  expect(native.array).toHaveLength(6);
  // The WGSL storage stride for a vec3 element is four words, so a backend
  // that sizes the binding from `array.byteLength` alone allocates 24 bytes
  // where the shader's `array<vec3<f32>>` indexes 32.
  expect(native.count * 4 * 4).toBe(32);
  expect(native.array.byteLength).toBe(24);
});

it("keeps the storage class through a clone, as r187's this.constructor does", () => {
  // r187's BufferAttribute.clone is `new this.constructor(this.array, this.itemSize)`,
  // so a storage attribute clones to the same class and keeps both storage
  // flags. fourJS types `clone()` as BufferAttribute, which is exactly the
  // loss being checked: the cast below is the declared return type, and the
  // assertions are what the value must actually be.
  const native = new StorageBufferAttribute(2, 3);
  native.array.set([1, 2, 3, 4, 5, 6]);
  const clone = native.clone();
  expect(clone.constructor).toBe(StorageBufferAttribute);
  expect(clone.isStorageBufferAttribute).toBe(true);
  expect(clone.count).toBe(2);
  expect(clone.itemSize).toBe(3);
  expect([...clone.array]).toEqual([1, 2, 3, 4, 5, 6]);

  // The instanced class clones to its own class too, keeping the instance rate.
  const instanced = new StorageInstancedBufferAttribute(2, 2);
  instanced.array.set([1, 2, 3, 4]);
  const instancedClone = instanced.clone();
  expect(instancedClone.constructor).toBe(StorageInstancedBufferAttribute);
  expect(instancedClone.isStorageInstancedBufferAttribute).toBe(true);
  expect(instancedClone.rate).toBe("instance");
  expect([...instancedClone.array]).toEqual([1, 2, 3, 4]);
});
