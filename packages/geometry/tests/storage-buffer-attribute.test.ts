import { expect, it } from "vitest";
import {
  StorageBufferAttribute as R187StorageBufferAttribute,
  StorageInstancedBufferAttribute as R187StorageInstancedBufferAttribute,
} from "three/webgpu";
import {
  BufferAttribute,
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
} from "../src/index.js";

/**
 * r187's classes come from `three/webgpu` here because `@types/three@0.187.0`
 * does not re-export the `renderers/common` classes as callable values on
 * `three/tsl`, so the type-only entry cannot be constructed under
 * `typecheck:tests`. At runtime both entry points hand back the same class
 * objects, and the browser fixture imports both names by name from
 * `three/tsl`, which is where the parity credit is proved.
 */

it("mirrors r187's count × itemSize allocation with the Float32Array default", () => {
  const reference = new R187StorageBufferAttribute(3, 2);
  const native = new StorageBufferAttribute(3, 2);
  expect(native.count).toBe(3);
  expect(native.itemSize).toBe(2);
  expect(native.array).toBeInstanceOf(Float32Array);
  expect(native.array).toHaveLength(6);
  expect([...native.array]).toEqual([...reference.array]);
  expect(native.isStorageBufferAttribute).toBe(true);
  // The other class's flag is absent, checked with `in` because TypeScript
  // narrows the declared property set of each class.
  expect("isStorageInstancedBufferAttribute" in native).toBe(false);
  expect("isStorageInstancedBufferAttribute" in reference).toBe(false);
  expect(native.rate).toBe("vertex");
});

it("mirrors r187's explicit typed-array class on the count form", () => {
  // @types/three@0.187.0 omits r187's real third constructor parameter, so
  // the count form with an explicit class is constructed through
  // Reflect.construct; the browser fixture constructs it directly through
  // the named three/tsl import, which is where the credit is proved.
  const reference = Reflect.construct(R187StorageBufferAttribute, [
    2,
    3,
    Int32Array,
  ]);
  const native = new StorageBufferAttribute(2, 3, Int32Array);
  expect(native.array).toBeInstanceOf(Int32Array);
  expect(native.array).toHaveLength(6);
  expect([...native.array]).toEqual([...reference.array]);
  expect(native.count).toBe(2);
  const unsigned = new StorageBufferAttribute(4, 1, Uint32Array);
  expect(unsigned.array).toBeInstanceOf(Uint32Array);
  expect(unsigned.array).toHaveLength(4);
});

it("adopts a caller's typed array as the buffer, with itemSize still applied", () => {
  const words = Float32Array.of(0.5, -0.25, 3, 1 / 8, 12, -6);
  const reference = new R187StorageBufferAttribute(words, 2);
  const native = new StorageBufferAttribute(words, 2);
  // Both classes store the very array they were handed — no defensive copy —
  // so in-place edits stay visible to the GPU upload path.
  expect(native.array).toBe(words);
  expect(reference.array).toBe(words);
  expect(native.count).toBe(3);
  expect(native.itemSize).toBe(2);
  expect(native.isStorageBufferAttribute).toBe(true);
});

it("mirrors r187's instanced storage default of one element per instance", () => {
  const reference = Reflect.construct(R187StorageInstancedBufferAttribute, [
    4,
    2,
    Uint32Array,
  ]);
  const native = new StorageInstancedBufferAttribute(4, 2, Uint32Array);
  expect(native.count).toBe(4);
  expect(native.itemSize).toBe(2);
  expect(native.array).toBeInstanceOf(Uint32Array);
  expect(native.array).toHaveLength(8);
  expect([...native.array]).toEqual([...reference.array]);
  expect(native.isStorageInstancedBufferAttribute).toBe(true);
  expect("isStorageBufferAttribute" in native).toBe(false);
  expect(native.rate).toBe("instance");
  expect(native).toBeInstanceOf(BufferAttribute);
  // r187 derives the per-instance rate from InstancedBufferAttribute's
  // meshPerAttribute, default 1; fourJS states the same rate directly.
  expect(reference.meshPerAttribute).toBe(1);
  expect(reference.isInstancedBufferAttribute).toBe(true);
});

it("adopts an instanced caller array as the buffer without copying it", () => {
  const words = Int32Array.of(-1, 7, 0x41424344, 2 ** 30);
  const reference = new R187StorageInstancedBufferAttribute(words, 1);
  const native = new StorageInstancedBufferAttribute(words, 1);
  expect(native.array).toBe(words);
  expect(reference.array).toBe(words);
  expect(native.count).toBe(4);
  expect(native.itemSize).toBe(1);
  expect(native.rate).toBe("instance");
});

it("rejects an incomplete trailing element where r187 floors the count", () => {
  const words = Float32Array.of(1, 2, 3, 4, 5);
  // r187 stores the five words and reports the raw division 5 / 2 = 2.5 —
  // BufferAttribute does not floor, so its element count is fractional.
  expect(new R187StorageBufferAttribute(words, 2).count).toBe(2.5);
  // fourJS's shared BufferAttribute validation refuses a partial element
  // instead — a stated guard divergence, not a matched behavior.
  expect(() => new StorageBufferAttribute(words, 2)).toThrow(RangeError);
  expect(() => new StorageInstancedBufferAttribute(words, 2)).toThrow(
    RangeError,
  );
});

it("rejects a negative element count like r187's typed-array allocation", () => {
  expect(() => new R187StorageBufferAttribute(-2, 3)).toThrow(RangeError);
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
  const reference = new R187StorageBufferAttribute(2, 3);
  expect(reference.itemSize).toBe(3);
  expect(reference.array).toHaveLength(6);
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
  const reference = new R187StorageBufferAttribute(2, 3);
  reference.array.set([1, 2, 3, 4, 5, 6]);
  const referenceClone = reference.clone() as R187StorageBufferAttribute;
  expect(referenceClone.constructor).toBe(R187StorageBufferAttribute);
  expect(referenceClone.isStorageBufferAttribute).toBe(true);
  expect(referenceClone.count).toBe(2);
  expect(referenceClone.itemSize).toBe(3);
  expect([...referenceClone.array]).toEqual([1, 2, 3, 4, 5, 6]);

  const native = new StorageBufferAttribute(2, 3);
  native.array.set([1, 2, 3, 4, 5, 6]);
  const clone = native.clone() as StorageBufferAttribute;
  expect(clone.constructor).toBe(StorageBufferAttribute);
  expect(clone.isStorageBufferAttribute).toBe(true);
  expect(clone.count).toBe(2);
  expect(clone.itemSize).toBe(3);
  expect([...clone.array]).toEqual([1, 2, 3, 4, 5, 6]);

  // The instanced class clones to its own class too, keeping the instance rate.
  const referenceInstanced = new R187StorageInstancedBufferAttribute(2, 2);
  referenceInstanced.array.set([1, 2, 3, 4]);
  referenceInstanced.meshPerAttribute = 2;
  const referenceInstancedClone =
    referenceInstanced.clone() as R187StorageInstancedBufferAttribute;
  expect(referenceInstancedClone.constructor).toBe(
    R187StorageInstancedBufferAttribute,
  );
  expect(referenceInstancedClone.meshPerAttribute).toBe(2);

  const instanced = new StorageInstancedBufferAttribute(2, 2);
  instanced.array.set([1, 2, 3, 4]);
  const instancedClone = instanced.clone() as StorageInstancedBufferAttribute;
  expect(instancedClone.constructor).toBe(StorageInstancedBufferAttribute);
  expect(instancedClone.isStorageInstancedBufferAttribute).toBe(true);
  expect(instancedClone.rate).toBe("instance");
  expect([...instancedClone.array]).toEqual([1, 2, 3, 4]);
});
