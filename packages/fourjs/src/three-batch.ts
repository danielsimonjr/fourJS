import { BufferGeometry } from "@fourjs/geometry";
import { Matrix4, type ColorRGBA } from "@fourjs/math";
import type { Material } from "@fourjs/materials";
import { BatchedMesh, type BatchedMeshOptions } from "@fourjs/render";

type RecordData = Readonly<Record<string, unknown>>;
function record(v: unknown): RecordData {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new TypeError("Invalid batch record.");
  return v as RecordData;
}
function list(v: unknown): unknown[] {
  if (!Array.isArray(v)) throw new TypeError("Missing batch table.");
  return v;
}
function integer(v: unknown): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0)
    throw new RangeError("Invalid batch integer.");
  return v;
}
function pixels(
  reference: unknown,
  images: ReadonlyMap<string, RecordData>,
): number[] {
  const image = images.get(String(record(reference).image)),
    url = record(image?.url);
  const values = list(url.data);
  if (
    url.type !== "Float32Array" ||
    values.length !== 4 * integer(url.width) * integer(url.height) ||
    !values.every((n) => typeof n === "number" && Number.isFinite(n))
  )
    throw new TypeError("Invalid batch floating-point texture.");
  return values as number[];
}
function extract(source: BufferGeometry, d: RecordData) {
  const first = integer(d.vertexStart),
    count = integer(d.vertexCount);
  if (first + count > source.vertexCount)
    throw new RangeError("Batch vertex range exceeds packed geometry.");
  let indices;
  if (source.indices) {
    const offset = integer(d.indexStart),
      length = integer(d.indexCount);
    if (offset + length > source.indices.length)
      throw new RangeError("Batch index range exceeds packed geometry.");
    indices = source.indices.slice(offset, offset + length);
    for (let i = 0; i < indices.length; i++) {
      const local = indices[i] - first;
      if (local < 0 || local >= count)
        throw new RangeError("Batch index outside registered geometry.");
      indices[i] = local;
    }
  }
  const stream = (a: Float32Array | undefined, width: number) =>
    a?.subarray(first * width, (first + count) * width);
  return new BufferGeometry({
    positions: source.positions.subarray(first * 3, (first + count) * 3),
    indices,
    normals: stream(source.normals, 3),
    uvs: stream(source.uvs, 2),
    uvs1: stream(source.uvs1, 2),
    colors: stream(source.colors, 4),
    tangents: stream(source.tangents, 4),
  });
}
/** Rebuilds rigid instances from a Three batch's reserved geometry ranges and full-precision data textures. */
export function importThreeBatch<M extends Material>(
  d: RecordData,
  source: BufferGeometry,
  material: M,
  images: ReadonlyMap<string, RecordData>,
  options: BatchedMeshOptions,
) {
  const matrices = pixels(d.matricesTexture, images),
    colors =
      d.colorsTexture === undefined
        ? undefined
        : pixels(d.colorsTexture, images);
  const batch = new BatchedMesh(material, {
    ...options,
    perObjectFrustumCulled: d.perObjectFrustumCulled !== false,
    sortMode: d.sortObjects === false ? "none" : "automatic",
  });
  try {
    const ranges = list(d.geometryInfo).map(record);
    for (const [id, range] of ranges.entries())
      if (range.active === true) {
        const shape = extract(source, range);
        try {
          batch.addGeometry(shape, id);
        } finally {
          shape.dispose();
        }
      }
    const matrix = new Matrix4();
    for (const [id, info] of list(d.instanceInfo).map(record).entries())
      if (info.active === true) {
        const geometryId = integer(info.geometryIndex),
          range = ranges[geometryId];
        batch.addInstance(geometryId, id);
        if (
          16 * (id + 1) > matrices.length ||
          (colors && 4 * (id + 1) > colors.length)
        )
          throw new RangeError("Batch data texture omits an instance.");
        matrix.fromArray(matrices, 16 * id);
        batch.setMatrixAt(id, matrix);
        batch.setVisibleAt(id, info.visible === true);
        const start =
          integer(range.start) -
          integer(source.indices ? range.indexStart : range.vertexStart);
        batch.setDrawRangeAt(id, start, integer(range.count));
        if (colors) {
          const k = 4 * id;
          const tint: ColorRGBA = [
            colors[k],
            colors[k + 1],
            colors[k + 2],
            colors[k + 3],
          ];
          batch.setColorAt(id, tint);
        }
      }
    return batch;
  } catch (error) {
    batch.dispose();
    throw error;
  }
}
