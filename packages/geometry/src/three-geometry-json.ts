import {
  setWebglGeometryUsage,
  checkedUsage,
  type WebglGeometryUsage,
} from "./buffer-usage.js";
import { setMorphColorTargets } from "./morph-colors.js";
import {
  BufferAttribute,
  type AttributeArray,
  type AttributeSize,
} from "./buffer-attribute.js";
import {
  BufferGeometry,
  MAX_MORPH_TARGETS,
  type BufferGeometryOptions,
  type GeometryDrawMode,
  type MorphTargetStreams,
} from "./buffer-geometry.js";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Expected a geometry JSON object.");
  return value as Record<string, unknown>;
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value))
    throw new TypeError("Expected a geometry JSON array.");
  return value;
}
function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new RangeError("Expected a finite geometry value.");
  return value;
}
function natural(value: unknown): number {
  const n = number(value);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError("Expected a nonnegative integer geometry count.");
  return n;
}
const storage = {
  Float32Array,
  Int8Array,
  Uint8Array,
  // Three has already clamped these serialized bytes. Keep strict range checks on import.
  Uint8ClampedArray: Uint8Array,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
};
function arrayType(value: unknown) {
  if (typeof value !== "string" || !Object.hasOwn(storage, value))
    throw new TypeError("Unsupported geometry attribute storage.");
  return storage[value as keyof typeof storage];
}
function lookup(table: unknown, key: unknown) {
  const map = record(table);
  if (typeof key !== "string" || !Object.hasOwn(map, key))
    throw new TypeError("Missing interleaved geometry buffer.");
  return record(map[key]);
}

/** Native geometry plus scene-independent metadata authored by Three's BufferGeometry.toJSON(). */
export interface ThreeGeometryAsset {
  readonly geometry: BufferGeometry;
  readonly name: string;
  readonly uuid?: string;
  readonly userData: Readonly<Record<string, unknown>>;
  readonly instanceCount?: number;
  readonly boundingSphere?: {
    readonly center: readonly number[];
    readonly radius: number;
  };
}

/** Reads explicit vertex data in Three.js BufferGeometry JSON. A standalone geometry has no primitive topology; triangles are the default. */
export function parseThreeBufferGeometry(
  json: unknown,
  options: { mode?: GeometryDrawMode; maximumDecodedBytes?: number } = {},
): ThreeGeometryAsset {
  const source = record(json),
    data = record(source.data),
    attributes = record(data.attributes);
  let remaining = natural(options.maximumDecodedBytes ?? 64 * 1024 * 1024);
  function reserve(bytes: number) {
    if (!Number.isSafeInteger(bytes) || bytes > remaining)
      throw new RangeError("Three geometry exceeds maximumDecodedBytes.");
    remaining -= bytes;
  }
  function packed(type: unknown, values: unknown): AttributeArray {
    const Type = arrayType(type),
      items = list(values);
    reserve(Type.BYTES_PER_ELEMENT * items.length);
    const result = new Type(items.length);
    for (let i = 0; i < items.length; i++) {
      const value = number(items[i]);
      result[i] = value;
      if (
        !Number.isFinite(result[i]) ||
        (Type !== Float32Array && result[i] !== value)
      )
        throw new RangeError("Value outside geometry attribute storage.");
    }
    return result;
  }
  const buffers = new Map<string, ArrayBuffer>();
  function attribute(input: unknown): BufferAttribute {
    const a = record(input),
      width = natural(a.itemSize);
    if (width < 1 || width > 4)
      throw new RangeError("Unsupported geometry attribute width.");
    let values: AttributeArray;
    let layout = a;
    if (a.isInterleavedBufferAttribute === true) {
      const b = lookup(data.interleavedBuffers, a.data),
        Type = arrayType(b.type),
        key = b.buffer;
      layout = b;
      if (typeof key !== "string")
        throw new TypeError("Expected an array buffer identifier.");
      let raw = buffers.get(key);
      if (!raw) {
        const entries = record(data.arrayBuffers);
        if (!Object.hasOwn(entries, key))
          throw new TypeError("Missing geometry array buffer.");
        raw = packed("Uint32Array", entries[key]).buffer as ArrayBuffer;
        buffers.set(key, raw);
      }
      const interleaved = new Type(raw),
        stride = natural(b.stride),
        offset = natural(a.offset);
      if (stride < offset + width || interleaved.length % stride)
        throw new RangeError("Invalid interleaved geometry layout.");
      const count = interleaved.length / stride;
      reserve(count * width * Type.BYTES_PER_ELEMENT);
      values = new Type(count * width);
      for (let i = 0; i < count; i++)
        values.set(
          interleaved.subarray(
            i * stride + offset,
            i * stride + offset + width,
          ),
          i * width,
        );
    } else values = packed(a.type, a.array);
    const instanced =
      layout.isInstancedInterleavedBuffer === true ||
      a.isInstancedBufferAttribute === true;
    if (instanced) {
      const repeat = natural(layout.meshPerAttribute ?? 1);
      if (repeat < 1)
        throw new RangeError("Invalid instance attribute divisor.");
      if (repeat > 1) {
        const Type = arrayType(layout.type);
        reserve(values.byteLength * repeat);
        const expanded = new Type(values.length * repeat);
        for (let i = 0; i < values.length; i += width)
          for (let j = 0; j < repeat; j++)
            expanded.set(values.subarray(i, i + width), i * repeat + j * width);
        values = expanded;
      }
    }
    return new BufferAttribute(
      values,
      width as AttributeSize,
      a.normalized === true,
      instanced ? "instance" : "vertex",
      checkedUsage(layout.usage),
    );
  }
  function floats(a: BufferAttribute, width: number): Float32Array {
    if (a.rate !== "vertex" || a.itemSize !== width)
      throw new RangeError("Invalid built-in geometry attribute layout.");
    if (!(a.array instanceof Float32Array)) reserve(a.count * width * 4);
    return a.toFloat32();
  }
  const position = attribute(attributes.position);
  const hints: WebglGeometryUsage = { positions: position.webglUsage };
  const positions = floats(position, 3),
    native: BufferGeometryOptions = { positions, mode: options.mode };
  const custom = new Map<string, BufferAttribute>();
  for (const [key, value] of Object.entries(attributes)) {
    if (key === "position") continue;
    const a = attribute(value);
    switch (key) {
      case "normal":
        hints.normals = a.webglUsage;
        native.normals = floats(a, 3);
        break;
      case "uv":
        hints.uvs = a.webglUsage ?? hints.uvs;
        native.uvs = floats(a, 2);
        break;
      case "uv1":
        hints.uvs ??= a.webglUsage;
        native.uvs1 = floats(a, 2);
        break;
      case "tangent":
        hints.tangents = a.webglUsage;
        native.tangents = floats(a, 4);
        break;
      case "skinWeight":
        hints.weights = a.webglUsage;
        native.weights = floats(a, 4);
        break;
      case "skinIndex": {
        hints.joints = a.webglUsage;
        const source = floats(a, 4);
        reserve(source.length * 2);
        native.joints = Uint16Array.from(source, (value) => {
          if (natural(value) > 65535)
            throw new RangeError("Joint index exceeds native range.");
          return value;
        });
        break;
      }
      case "color": {
        hints.colors = a.webglUsage;
        if (a.itemSize === 3) {
          const rgb = floats(a, 3);
          reserve(a.count * 16);
          native.colors = new Float32Array(a.count * 4);
          for (let i = 0; i < a.count; i++) {
            native.colors.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
            native.colors[i * 4 + 3] = 1;
          }
        } else native.colors = floats(a, 4);
        break;
      }
      default:
        custom.set(key, a);
    }
  }
  if (data.index !== undefined) {
    const i = record(data.index),
      indices = packed(i.type, i.array);
    if (indices instanceof Uint8Array) {
      reserve(indices.length * 2);
      native.indices = Uint16Array.from(indices);
    } else if (indices instanceof Uint32Array || indices instanceof Uint16Array)
      native.indices = indices;
    else throw new TypeError("Unsupported geometry index storage.");
  }
  const morph = record(data.morphAttributes ?? {});
  let colorTargets: BufferAttribute[] | undefined;
  const poses: {
    positions?: Float32Array;
    normals?: Float32Array;
    tangents?: Float32Array;
  }[] = [];
  for (const [key, entries] of Object.entries(morph)) {
    if (key === "color") {
      const targets = list(entries);
      if (targets.length > MAX_MORPH_TARGETS)
        throw new RangeError("Unsupported geometry morph targets.");
      colorTargets = targets.map(attribute);
      continue;
    }
    if (key !== "position" && key !== "normal" && key !== "tangent")
      throw new TypeError("Unsupported native morph semantic: " + key);
    const stream =
      key === "position"
        ? "positions"
        : key === "normal"
          ? "normals"
          : "tangents";
    const base = native[stream],
      targets = list(entries);
    if (!base || targets.length > MAX_MORPH_TARGETS)
      throw new RangeError("Unsupported geometry morph targets.");
    targets.forEach((value, index) => {
      const result = floats(attribute(value), 3);
      if (result.length !== positions.length)
        throw new RangeError("Invalid morph point count.");
      if (data.morphTargetsRelative === true)
        for (let i = 0; i < result.length; i++)
          result[i] +=
            base[key === "tangent" ? Math.floor(i / 3) * 4 + (i % 3) : i];
      (poses[index] ??= {})[stream] = result;
    });
  }
  const first = poses[0];
  if (first) {
    native.positions1 = first.positions ?? positions;
    native.normals1 = first.normals;
    native.tangents1 = first.tangents;
    native.extraMorphTargets = poses.slice(1).map((p): MorphTargetStreams => ({
      ...p,
      positions: p.positions ?? positions,
    }));
  }
  let boundingSphere: ThreeGeometryAsset["boundingSphere"];
  if (data.boundingSphere !== undefined) {
    const s = record(data.boundingSphere),
      center = list(s.center).map(number),
      radius = number(s.radius);
    if (center.length !== 3 || radius < -1)
      throw new RangeError("Invalid geometry bounding sphere.");
    boundingSphere = { center, radius };
  }
  const userData = record(source.userData ?? {}),
    isInstanced = source.isInstancedBufferGeometry === true;
  const count = source.instanceCount;
  const instanceCount = isInstanced
    ? count == null || count === Infinity
      ? Infinity
      : natural(count)
    : undefined;
  const geometry = new BufferGeometry(native);
  if (Object.values(hints).some((value) => value !== undefined))
    setWebglGeometryUsage(geometry, hints);
  if (instanceCount !== undefined)
    geometry.drawRange.instanceCount = instanceCount;
  try {
    let nextAlias = 0;
    for (const [semantic, a] of custom) {
      let name = semantic;
      if (!BufferAttribute.acceptsName(name)) {
        do {
          name = "custom" + String(nextAlias++);
        } while (custom.has(name));
        a.semantic = semantic;
      }
      geometry.setAttribute(name, a);
    }
    if (colorTargets)
      setMorphColorTargets(
        geometry,
        colorTargets,
        data.morphTargetsRelative === true,
      );
    for (const g of list(data.groups ?? data.drawcalls ?? data.offsets ?? [])) {
      const group = record(g);
      geometry.addGroup(
        natural(group.start),
        natural(group.count),
        natural(group.materialIndex ?? 0),
      );
    }
    return {
      geometry,
      name: typeof source.name === "string" ? source.name : "",
      uuid: typeof source.uuid === "string" ? source.uuid : undefined,
      userData,
      instanceCount,
      boundingSphere,
    };
  } catch (error) {
    geometry.dispose();
    throw error;
  }
}
