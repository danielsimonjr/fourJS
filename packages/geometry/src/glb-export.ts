import type { BufferGeometry } from "./buffer-geometry.js";

type Stream = Float32Array | Uint16Array | Uint32Array;

interface Accessor {
  bufferView: number;
  componentType: number;
  count: number;
  type: "SCALAR" | "VEC2" | "VEC3" | "VEC4";
  min?: number[];
  max?: number[];
}

/** Exports one native, unskinned triangle or line geometry as a standalone glTF 2.0 binary scene.
 * UVs are converted to glTF's top-origin convention. Absolute morph targets are stored
 * as deltas. The optional name is written to the mesh and its scene node.
 */
export function exportGeometryGlb(
  geometry: BufferGeometry,
  name?: string,
): ArrayBuffer {
  if (geometry.drawCount === 0)
    throw new RangeError("A glTF mesh needs at least one primitive.");
  if (geometry.joints || geometry.weights)
    throw new RangeError("Skinned geometry requires a scene skeleton.");
  const streams: Stream[] = [];
  const accessors: Accessor[] = [];
  const bufferViews: {
    buffer: number;
    byteOffset: number;
    byteLength: number;
    target: number;
  }[] = [];
  let binarySize = 0;

  /** Appends an aligned attribute or index stream and returns its accessor index. */
  function append(data: Stream, size: 1 | 2 | 3 | 4, bounds = false): number {
    const index = streams.length;
    const componentType =
      data instanceof Float32Array
        ? 5126
        : data instanceof Uint16Array
          ? 5123
          : 5125;
    const accessor: Accessor = {
      bufferView: index,
      componentType,
      count: data.length / size,
      type: (["SCALAR", "VEC2", "VEC3", "VEC4"] as const)[size - 1],
    };
    if (bounds) {
      const min = Array<number>(size).fill(Infinity),
        max = Array<number>(size).fill(-Infinity);
      for (let i = 0; i < data.length; i++) {
        const axis = i % size;
        min[axis] = Math.min(min[axis], data[i]);
        max[axis] = Math.max(max[axis], data[i]);
      }
      accessor.min = min;
      accessor.max = max;
    }
    bufferViews.push({
      buffer: 0,
      byteOffset: binarySize,
      byteLength: data.byteLength,
      target: size === 1 ? 34963 : 34962,
    });
    binarySize += Math.ceil(data.byteLength / 4) * 4;
    streams.push(data);
    accessors.push(accessor);
    return index;
  }

  const attributes: Record<string, number> = {
    POSITION: append(geometry.positions, 3, true),
  };
  if (geometry.normals) {
    for (let i = 0; i < geometry.normals.length; i += 3) {
      if (
        Math.abs(
          Math.hypot(
            geometry.normals[i],
            geometry.normals[i + 1],
            geometry.normals[i + 2],
          ) - 1,
        ) > 0.0005
      )
        throw new RangeError("glTF base normals must have unit length.");
    }
    attributes.NORMAL = append(geometry.normals, 3);
  }
  if (geometry.uvs)
    attributes.TEXCOORD_0 = append(
      geometry.uvs.map((value, i) => (i % 2 === 1 ? 1 - value : value)),
      2,
    );
  if (geometry.colors) {
    if (geometry.colors.some((value) => value < 0 || value > 1))
      throw new RangeError("glTF vertex colors must be in [0, 1].");
    attributes.COLOR_0 = append(geometry.colors, 4);
  }
  let indexStream = geometry.indices;
  if (indexStream?.some((value) => value >= geometry.vertexCount))
    throw new RangeError("glTF indices must refer to mesh vertices.");
  // glTF reserves each integer type's maximum as a primitive restart index.
  if (indexStream instanceof Uint16Array && indexStream.includes(65535))
    indexStream = Uint32Array.from(indexStream);
  const indices = indexStream ? append(indexStream, 1) : undefined;
  const targets: Record<string, number>[] = [];

  /** Encodes an absolute morph target relative to the corresponding rest attributes. */
  function appendTarget(
    positions?: Float32Array,
    normals?: Float32Array,
  ): void {
    const target: Record<string, number> = {};
    if (positions)
      target.POSITION = append(
        positions.map((v, i) => v - geometry.positions[i]),
        3,
        true,
      );
    if (normals) {
      const base = geometry.normals;
      if (!base)
        throw new RangeError("A glTF normal target requires base normals.");
      target.NORMAL = append(
        normals.map((v, i) => v - base[i]),
        3,
      );
    }
    targets.push(target);
  }
  if (geometry.positions1 || geometry.normals1)
    appendTarget(geometry.positions1, geometry.normals1);
  if (geometry.extraMorphTargets) {
    if (!targets.length && geometry.extraMorphTargets.length)
      throw new RangeError("An extra morph target requires a first target.");
    for (const target of geometry.extraMorphTargets)
      appendTarget(target.positions, target.normals);
  }
  const primitive = {
    attributes,
    indices,
    mode: { triangles: 4, lines: 1, points: 0 }[geometry.mode],
    targets: targets.length ? targets : undefined,
  };
  const document = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name }],
    meshes: [{ name, primitives: [primitive] }],
    accessors,
    bufferViews,
    buffers: [{ byteLength: binarySize }],
  };
  const json = new TextEncoder().encode(JSON.stringify(document));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const binaryHeader = 20 + jsonLength;
  const total = binaryHeader + 8 + binarySize;
  if (total > 0xffffffff)
    throw new RangeError("GLB exceeds the unsigned 32-bit file length.");
  const buffer = new ArrayBuffer(total);
  const view = new DataView(buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  const jsonChunk = new Uint8Array(buffer, 20, jsonLength);
  jsonChunk.set(json);
  jsonChunk.fill(0x20, json.byteLength);
  view.setUint32(binaryHeader, binarySize, true);
  view.setUint32(binaryHeader + 4, 0x004e4942, true);
  for (let i = 0; i < streams.length; i++) {
    const stream = streams[i];
    let offset = binaryHeader + 8 + bufferViews[i].byteOffset;
    for (const value of stream) {
      if (stream instanceof Float32Array) {
        if (!Number.isFinite(value))
          throw new RangeError(
            "glTF attribute values must fit finite float32.",
          );
        view.setFloat32(offset, value, true);
      } else if (stream instanceof Uint16Array)
        view.setUint16(offset, value, true);
      else view.setUint32(offset, value, true);
      offset += stream.BYTES_PER_ELEMENT;
    }
  }
  return buffer;
}
