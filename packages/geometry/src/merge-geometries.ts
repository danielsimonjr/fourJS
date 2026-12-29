import { BufferAttribute, type AttributeArray } from "./buffer-attribute.js";
import { Float16BufferAttribute } from "./float16-buffer-attribute.js";
import { BufferGeometry } from "./buffer-geometry.js";
import { createIndices } from "./primitive-support.js";

function requireMatchingAttribute(
  first: BufferAttribute,
  stream: BufferAttribute,
): void {
  if (
    stream.array.constructor !== first.array.constructor ||
    stream.itemSize !== first.itemSize ||
    stream.normalized !== first.normalized ||
    stream.isFloat16BufferAttribute !== first.isFloat16BufferAttribute ||
    stream.semantic !== first.semantic ||
    stream.rate !== first.rate
  )
    throw new RangeError("Incompatible merged attribute declarations.");
}

/** Concatenates compatible vertex or instance attributes into independent, tightly packed storage. */
export function mergeAttributes(
  streams: readonly BufferAttribute[],
): BufferAttribute {
  const first = streams[0];
  if (!first)
    throw new RangeError("Attribute merging requires at least one stream.");
  let length = 0;
  for (let i = 0; i < streams.length; i++) {
    const stream = streams[i];
    requireMatchingAttribute(first, stream);
    length += stream.array.length;
  }
  const Type = first.array.constructor as new (
    length: number,
  ) => AttributeArray;
  const array = new Type(length);
  let offset = 0;
  for (let i = 0; i < streams.length; i++) {
    const src = streams[i].array;
    array.set(src, offset);
    offset += src.length;
  }
  const attribute = first.isFloat16BufferAttribute
    ? new Float16BufferAttribute(
        array as Uint16Array,
        first.itemSize,
        first.normalized,
        first.rate,
      )
    : new BufferAttribute(array, first.itemSize, first.normalized, first.rate);
  attribute.semantic = first.semantic;
  return attribute;
}

function countNamedAttributes(source: BufferGeometry): number {
  const attrs = source.attributes;
  if (!attrs) return 0;
  let count = 0;
  for (const _ of attrs.entries()) count++;
  return count;
}

function mergeNamedAttributes(sources: readonly BufferGeometry[]) {
  const firstAttrs = sources[0].attributes;
  const entries = firstAttrs ? [...firstAttrs.entries()] : [];
  const expectedCount = entries.length;
  for (let i = 0; i < sources.length; i++) {
    if (countNamedAttributes(sources[i]) !== expectedCount)
      throw new RangeError(
        "Merged geometries must supply matching named attributes.",
      );
  }
  if (expectedCount === 0) return [];
  return entries.map(([name, first]) => {
    const streams = new Array<BufferAttribute>(sources.length);
    for (let i = 0; i < sources.length; i++) {
      const stream = sources[i].getAttribute(name);
      if (!stream)
        throw new RangeError(`Incompatible merged attribute: ${name}.`);
      streams[i] = stream;
    }
    if (first.rate !== "instance")
      return [name, mergeAttributes(streams)] as const;
    const firstArr = first.array;
    const firstLen = firstArr.length;
    for (let i = 0; i < streams.length; i++) {
      const stream = streams[i];
      requireMatchingAttribute(first, stream);
      const arr = stream.array;
      if (arr.length !== firstLen) {
        throw new RangeError(
          `Merged meshes must share the same per-instance values for ${name}.`,
        );
      }
      for (let j = 0; j < firstLen; j++) {
        if (!Object.is(arr[j], firstArr[j])) {
          throw new RangeError(
            `Merged meshes must share the same per-instance values for ${name}.`,
          );
        }
      }
    }
    return [name, first.clone()] as const;
  });
}

/** Combines compatible meshes in draw order. Positions stay in their authored local coordinate systems. Pass true for one material slot per input or "preserve" to retain source material intervals. */
export function mergeGeometries(
  sources: readonly BufferGeometry[],
  useGroups: boolean | "preserve" = false,
): BufferGeometry {
  const count = sources.length;
  const first = sources[0];
  if (!first)
    throw new RangeError("Mesh merging requires at least one geometry.");
  const targetCount = first.extraMorphTargets?.length ?? 0;
  let totalVertices = 0;
  let totalDrawCount = 0;
  let hasIndices = false;
  for (let i = 0; i < count; i++) {
    const source = sources[i];
    if (
      source.disposed ||
      source.mode !== first.mode ||
      (source.extraMorphTargets?.length ?? 0) !== targetCount
    )
      throw new RangeError(
        "Mesh merging requires live geometry with matching topology and morph layout.",
      );
    totalVertices += source.vertexCount;
    totalDrawCount += source.drawCount;
    if (source.indices !== undefined) hasIndices = true;
  }

  function join<T extends Float32Array | Uint16Array>(
    read: (source: BufferGeometry) => T | undefined,
    ArrayType: new (length: number) => T,
  ): T | undefined {
    const firstStream = read(first);
    if (firstStream === undefined) {
      for (let i = 1; i < count; i++) {
        if (read(sources[i]) !== undefined) {
          throw new RangeError(
            "Merged geometries must supply matching vertex attributes.",
          );
        }
      }
      return undefined;
    }
    let totalLength = firstStream.length;
    for (let i = 1; i < count; i++) {
      const s = read(sources[i]);
      if (s === undefined) {
        throw new RangeError(
          "Merged geometries must supply matching vertex attributes.",
        );
      }
      totalLength += s.length;
    }
    const array = new ArrayType(totalLength);
    array.set(firstStream, 0);
    let offset = firstStream.length;
    for (let i = 1; i < count; i++) {
      const s = read(sources[i])!;
      array.set(s, offset);
      offset += s.length;
    }
    return array;
  }
  const floats = (read: (source: BufferGeometry) => Float32Array | undefined) =>
    join(read, Float32Array);

  let indices;
  if (hasIndices) {
    indices = createIndices(totalDrawCount, totalVertices);
    let draw = 0;
    let base = 0;
    for (let s = 0; s < count; s++) {
      const source = sources[s];
      const srcIndices = source.indices;
      if (srcIndices !== undefined) {
        const len = srcIndices.length;
        for (let i = 0; i < len; i++) indices[draw + i] = base + srcIndices[i];
        draw += len;
      } else {
        const len = source.vertexCount;
        for (let i = 0; i < len; i++) indices[draw + i] = base + i;
        draw += len;
      }
      base += source.vertexCount;
    }
  }
  const named = mergeNamedAttributes(sources);
  const merged = new BufferGeometry({
    mode: first.mode,
    positions: floats((s) => s.positions)!,
    normals: floats((s) => s.normals),
    tangents: floats((s) => s.tangents),
    uvs: floats((s) => s.uvs),
    uvs1: floats((s) => s.uvs1),
    colors: floats((s) => s.colors),
    joints: join((s) => s.joints, Uint16Array),
    weights: floats((s) => s.weights),
    positions1: floats((s) => s.positions1),
    normals1: floats((s) => s.normals1),
    tangents1: floats((s) => s.tangents1),
    extraMorphTargets: targetCount
      ? Array.from({ length: targetCount }, (_, i) => ({
          positions: floats((s) => s.extraMorphTargets?.[i].positions)!,
          normals: floats((s) => s.extraMorphTargets?.[i].normals),
          tangents: floats((s) => s.extraMorphTargets?.[i].tangents),
        }))
      : undefined,
    indices,
  });
  for (let i = 0; i < named.length; i++) {
    const [name, attribute] = named[i];
    merged.setAttribute(name, attribute);
  }
  if (useGroups) {
    let start = 0;
    for (let materialIndex = 0; materialIndex < count; materialIndex++) {
      const source = sources[materialIndex];
      const dc = source.drawCount;
      if (useGroups === "preserve") {
        for (const group of source.groups) {
          const localStart = Math.min(group.start, dc);
          merged.addGroup(
            start + localStart,
            Math.min(group.count, dc - localStart),
            group.materialIndex,
          );
        }
      } else merged.addGroup(start, dc, materialIndex);
      start += dc;
    }
  }
  return merged;
}
