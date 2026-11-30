import { BufferGeometry, copyGeometryStreams } from "./buffer-geometry.js";
import { createIndices } from "./primitive-support.js";

/**
 * Welds vertices with matching base, skin and morph attributes into an indexed mesh.
 * Positive tolerance quantizes floating components to the nearest grid cell.
 * Zero uses exact component equality. Joint indices always use exact equality.
 * Output vertices retain the values of the first occurrence in draw order.
 */
export function mergeVertices(
  source: BufferGeometry,
  tolerance = 1e-4,
): BufferGeometry {
  return weldGeometryStreams(source, tolerance, true);
}

/** Internal welding kernel; callers rebuilding base normals can disregard that stream when matching vertices. */
export function weldGeometryStreams(
  source: BufferGeometry,
  tolerance: number,
  includeBaseNormals: boolean,
): BufferGeometry {
  if (source.disposed)
    throw new TypeError("Cannot merge vertices in a disposed geometry.");
  if (!Number.isFinite(tolerance) || tolerance < 0)
    throw new RangeError("Vertex tolerance must be finite and nonnegative.");
  const streams: [Float32Array | Uint16Array, number][] = [
    [source.positions, 3],
  ];
  function add(stream: Float32Array | Uint16Array | undefined, width: number) {
    if (stream) streams.push([stream, width]);
  }
  if (includeBaseNormals) add(source.normals, 3);
  add(source.tangents, 4);
  add(source.uvs, 2);
  add(source.uvs1, 2);
  add(source.colors, 4);
  add(source.joints, 4);
  add(source.weights, 4);
  add(source.positions1, 3);
  add(source.normals1, 3);
  add(source.tangents1, 3);
  for (const target of source.extraMorphTargets ?? []) {
    add(target.positions, 3);
    add(target.normals, 3);
    add(target.tangents, 3);
  }
  const keys = new Map<string, number>(),
    unique: number[] = [];
  const remap = new Int32Array(source.vertexCount).fill(-1);
  const drawOrder = new Uint32Array(source.drawCount);
  for (let i = 0; i < drawOrder.length; i++) {
    const vertex = source.indices?.[i] ?? i;
    let index = remap[vertex];
    if (index < 0) {
      let key = "";
      for (const [stream, width] of streams)
        for (let c = 0; c < width; c++) {
          const value = stream[vertex * width + c];
          const bucket =
            tolerance && !(stream instanceof Uint16Array)
              ? Math.round(value / tolerance)
              : NaN;
          key += Number.isSafeInteger(bucket)
            ? ":" + String(bucket)
            : "=" + String(value);
        }
      index = keys.get(key) ?? unique.length;
      if (index === unique.length) {
        unique.push(vertex);
        keys.set(key, index);
      }
      remap[vertex] = index;
    }
    drawOrder[i] = index;
  }
  const indices = createIndices(drawOrder.length, unique.length);
  indices.set(drawOrder);
  return copyGeometryStreams(source, Uint32Array.from(unique), indices);
}
