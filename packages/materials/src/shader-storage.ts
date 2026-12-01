import {
  isShaderStorageElementType,
  MAX_SHADER_STORAGE_COUNT,
  SHADER_VALUE_COMPONENTS,
  type ShaderStorageElementType,
  type ShaderValueType,
} from "./shader-graph.js";

/** Typed component storage for a shader value's numeric family. */
type ShaderComponentArray<T extends ShaderValueType> = T extends
  "int" | `ivec${number}`
  ? Int32Array<ArrayBuffer>
  : T extends "uint" | `uvec${number}`
    ? Uint32Array<ArrayBuffer>
    : Float32Array<ArrayBuffer>;

/** Allocate component words for a shader value, preserving its declared numeric representation. */
export function createShaderComponentArray<T extends ShaderValueType>(
  type: T,
  length: number,
): ShaderComponentArray<T>;
export function createShaderComponentArray(
  type: ShaderValueType,
  length: number,
): ShaderComponentArray<ShaderValueType> {
  if (!Object.hasOwn(SHADER_VALUE_COMPONENTS, type))
    throw new RangeError("Unknown shader value type.");
  if (type.startsWith("i")) return new Int32Array(length);
  if (type.startsWith("u")) return new Uint32Array(length);
  return new Float32Array(length);
}

/**
 * CPU-side data for a read-only storage buffer a node-material graph reads
 * (§82; RFC 0001 addendum, 2026-11-04). The material owns the binding by
 * name (`NodeMaterial.setStorage`); a backend that supports storage buffers
 * uploads `data` whenever {@link version} changes. Updating elements in place allocates nothing (§7b).
 */
export class ShaderStorageBuffer<
  T extends ShaderStorageElementType = ShaderStorageElementType,
> {
  readonly type: T;
  readonly count: number;
  /** `count × components` components; write in place, then {@link markUpdated}. */
  readonly data: ShaderComponentArray<T>;
  /** Bumped by {@link markUpdated}; backends re-upload when it moves. */
  version = 1;
  #disposed = false;

  constructor(type: T, count: number) {
    if (!isShaderStorageElementType(type)) {
      throw new RangeError(
        `ShaderStorageBuffer: element type must be a numeric scalar or vector; got ${JSON.stringify(type)} (§82).`,
      );
    }
    if (
      !Number.isInteger(count) ||
      count < 1 ||
      count > MAX_SHADER_STORAGE_COUNT
    ) {
      throw new RangeError(
        `ShaderStorageBuffer: count must be an integer in [1, ${String(MAX_SHADER_STORAGE_COUNT)}]; got ${String(count)} (§82).`,
      );
    }
    this.type = type;
    this.count = count;
    this.data = createShaderComponentArray(
      type,
      count * SHADER_VALUE_COMPONENTS[type],
    );
  }

  get disposed(): boolean {
    return this.#disposed;
  }

  /** Signals that {@link data} changed. */
  markUpdated(): void {
    this.version += 1;
  }

  /** Marks the buffer unusable; backends release its GPU copy. Idempotent. */
  dispose(): void {
    this.#disposed = true;
  }
}
