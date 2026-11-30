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
  for (const stream of streams) {
    requireMatchingAttribute(first, stream);
    length += stream.array.length;
  }
  const Type = first.array.constructor as new (
    length: number,
  ) => AttributeArray;
  const array = new Type(length);
  let offset = 0;
  for (const stream of streams) {
    array.set(stream.array, offset);
    offset += stream.array.length;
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

function mergeNamedAttributes(sources: readonly BufferGeometry[]) {
  const entries = [...(sources[0].attributes?.entries() ?? [])];
  for (const source of sources)
    if ([...(source.attributes?.entries() ?? [])].length !== entries.length)
      throw new RangeError(
        "Merged geometries must supply matching named attributes.",
      );
  return entries.map(([name, first]) => {
    const streams = sources.map((source) => {
      const stream = source.getAttribute(name);
      if (!stream)
        throw new RangeError(`Incompatible merged attribute: ${name}.`);
      return stream;
    });
    if (first.rate !== "instance")
      return [name, mergeAttributes(streams)] as const;
    for (const stream of streams) {
      requireMatchingAttribute(first, stream);
      if (
        stream.array.length !== first.array.length ||
        !stream.array.every((value, i) => Object.is(value, first.array[i]))
      )
        throw new RangeError(
          `Merged meshes must share the same per-instance values for ${name}.`,
        );
    }
    return [name, first.clone()] as const;
  });
}

/** Combines compatible meshes in draw order. Positions stay in their authored local coordinate systems. Pass true for one material slot per input or "preserve" to retain source material intervals. */
export function mergeGeometries(
  sources: readonly BufferGeometry[],
  useGroups: boolean | "preserve" = false,
): BufferGeometry {
  const first = sources[0];
  if (!first)
    throw new RangeError("Mesh merging requires at least one geometry.");
  const targetCount = first.extraMorphTargets?.length ?? 0;
  for (const source of sources) {
    if (
      source.disposed ||
      source.mode !== first.mode ||
      (source.extraMorphTargets?.length ?? 0) !== targetCount
    )
      throw new RangeError(
        "Mesh merging requires live geometry with matching topology and morph layout.",
      );
  }
  function join<T extends Float32Array | Uint16Array>(
    read: (source: BufferGeometry) => T | undefined,
    ArrayType: new (length: number) => T,
  ): T | undefined {
    const streams = sources.map(read);
    if (streams.every((s) => s === undefined)) return undefined;
    if (streams.some((s) => s === undefined))
      throw new RangeError(
        "Merged geometries must supply matching vertex attributes.",
      );
    const array = new ArrayType(
      streams.reduce((n, s) => n + (s?.length ?? 0), 0),
    );
    let offset = 0;
    for (const stream of streams)
      if (stream) {
        array.set(stream, offset);
        offset += stream.length;
      }
    return array;
  }
  const floats = (read: (source: BufferGeometry) => Float32Array | undefined) =>
    join(read, Float32Array);
  let indices;
  if (sources.some((s) => s.indices)) {
    const vertices = sources.reduce((n, s) => n + s.vertexCount, 0);
    indices = createIndices(
      sources.reduce((n, s) => n + s.drawCount, 0),
      vertices,
    );
    let draw = 0,
      base = 0;
    for (const source of sources) {
      for (let i = 0; i < source.drawCount; i++)
        indices[draw++] = base + (source.indices?.[i] ?? i);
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
  for (const [name, attribute] of named) merged.setAttribute(name, attribute);
  if (useGroups) {
    let start = 0;
    for (const [materialIndex, source] of sources.entries()) {
      if (useGroups === "preserve") {
        for (const group of source.groups) {
          const localStart = Math.min(group.start, source.drawCount);
          merged.addGroup(
            start + localStart,
            Math.min(group.count, source.drawCount - localStart),
            group.materialIndex,
          );
        }
      } else merged.addGroup(start, source.drawCount, materialIndex);
      start += source.drawCount;
    }
  }
  return merged;
}
