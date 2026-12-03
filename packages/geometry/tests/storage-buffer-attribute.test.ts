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
