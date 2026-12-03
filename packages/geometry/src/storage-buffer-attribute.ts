import {
  BufferAttribute,
  type AttributeArray,
  type AttributeSize,
} from "./buffer-attribute.js";

/**
 * A typed-array constructor a storage attribute may allocate with. The
 * supported element types are `BufferAttribute`'s (§7b numeric storage):
 * float32, the signed and unsigned 8/16/32-bit integers.
 */
export type StorageTypeClass = new (length: number) => AttributeArray;

/**
 * A read-write compute input (§82) mirroring r187's `StorageBufferAttribute`:
 * `count × itemSize` elements of `typeClass` (default `Float32Array`), or —
 * when the first argument is already a typed array — that array itself as the
 * buffer, with `itemSize` still following it. The element count of a caller
 * array must be a whole multiple of `itemSize` here, where r187 keeps a
 * trailing partial element and reports the fractional division (5 words at
 * `itemSize` 2 report count 2.5); every other guard is fourJS's shared
 * `BufferAttribute` validation. Storage attributes are renderer-independent
 * data: a WebGPU backend binds the packed array as `var<storage>` words, and
 * WebGL 2 has no compute tier to bind it to.
 */
export class StorageBufferAttribute extends BufferAttribute {
  /** Type-test flag mirroring r187's `isStorageBufferAttribute`. */
  readonly isStorageBufferAttribute = true;

  constructor(
    count: number | AttributeArray,
    itemSize: AttributeSize,
    typeClass: StorageTypeClass = Float32Array,
  ) {
    super(
      ArrayBuffer.isView(count) ? count : new typeClass(count * itemSize),
      itemSize,
      false,
      "vertex",
    );
  }

  /** Preserves the storage class through {@link BufferAttribute.clone}. */
  protected override withArray(array: AttributeArray): this {
    const copy = new StorageBufferAttribute(array, this.itemSize);
    copy.semantic = this.semantic;
    return copy as this;
  }
}

/**
 * The per-instance form of {@link StorageBufferAttribute}, mirroring r187's
 * `StorageInstancedBufferAttribute`: one packed element per instance
 * (r187's `meshPerAttribute = 1` default is fourJS's `"instance"` rate), so a
 * compute kernel can address one element by `instanceIndex` and a draw can
 * stream the same words as an instance input.
 */
export class StorageInstancedBufferAttribute extends BufferAttribute {
  /** Type-test flag mirroring r187's `isStorageInstancedBufferAttribute`. */
  readonly isStorageInstancedBufferAttribute = true;

  constructor(
    count: number | AttributeArray,
    itemSize: AttributeSize,
    typeClass: StorageTypeClass = Float32Array,
  ) {
    super(
      ArrayBuffer.isView(count) ? count : new typeClass(count * itemSize),
      itemSize,
      false,
      "instance",
    );
  }

  /** Preserves the instanced storage class through {@link BufferAttribute.clone}. */
  protected override withArray(array: AttributeArray): this {
    const copy = new StorageInstancedBufferAttribute(array, this.itemSize);
    copy.semantic = this.semantic;
    return copy as this;
  }
}
