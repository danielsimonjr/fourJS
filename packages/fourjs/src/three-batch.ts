import { BufferGeometry, mergeGeometries } from "@fourjs/geometry";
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
/** Geometry span field that may be the r187 absent-index sentinel. */
function batchSpan(v: unknown): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < -1)
    throw new RangeError("Invalid batch span.");
  return v;
}
/** Packed cursor or index sentinel (`-1` per span, `-2` when the batch has no index buffer). */
function batchCursor(v: unknown): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < -2)
    throw new RangeError("Invalid batch cursor.");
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
  const indexStart = batchSpan(d.indexStart),
    indexCount = batchSpan(d.indexCount);
  if (source.indices && indexStart >= 0 && indexCount >= 0) {
    const offset = indexStart,
      length = indexCount;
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
    // The capacity is kept for re-export, which sizes its tables from it.
    if (
      d.maxInstanceCount !== undefined &&
      16 * integer(d.maxInstanceCount) > matrices.length
    )
      throw new RangeError(
        "Batch matrix texture is smaller than its instance capacity.",
      );
    const ranges = list(d.geometryInfo).map(record);
    // Registered geometries occupy separate spans of the packed buffers, so
    // together they cannot hold more than the buffers do.
    let vertices = source.vertexCount,
      indices = source.indices?.length ?? 0;
    for (const [id, range] of ranges.entries())
      if (range.active === true) {
        const shape = extract(source, range);
        vertices -= shape.vertexCount;
        indices -= shape.indices?.length ?? 0;
        if (vertices < 0 || indices < 0) {
          shape.dispose();
          throw new RangeError("Batch geometry ranges overlap.");
        }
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
        const spanStart =
          source.indices && batchSpan(range.indexStart) >= 0
            ? batchSpan(range.indexStart)
            : integer(range.vertexStart);
        const start = integer(range.start) - spanStart;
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

type StoredGeometryInfo = Readonly<{
  vertexStart: number;
  vertexCount: number;
  reservedVertexCount: number;
  indexStart: number;
  indexCount: number;
  reservedIndexCount: number;
  start: number;
  count: number;
  active: boolean;
}>;

/** Per-batch capacity and texture IDs an imported r187 record authored; a native batch has none. */
const batchSources = /* @__PURE__ */ new WeakMap<
  object,
  {
    maxInstanceCount: number;
    maxVertexCount: number;
    maxIndexCount: number;
    matricesTexture: string;
    indirectTexture: string;
    colorsTexture?: string;
    geometryInfo?: StoredGeometryInfo[];
    nextVertexStart?: number;
    nextIndexStart?: number;
    availableGeometryIds?: number[];
  }
>();
const MAX_TINT_CHANNELS = 4;

/** Decode the reserved ranges in an r187 packed geometry. */
export function storedGeometryInfo(
  d: RecordData,
): StoredGeometryInfo[] | undefined {
  if (!Array.isArray(d.geometryInfo)) return undefined;
  return list(d.geometryInfo).map((entry) => {
    const info = record(entry);
    return {
      vertexStart: batchSpan(info.vertexStart),
      vertexCount: batchSpan(info.vertexCount),
      reservedVertexCount: batchSpan(info.reservedVertexCount),
      indexStart: batchSpan(info.indexStart),
      indexCount: batchSpan(info.indexCount),
      reservedIndexCount: batchSpan(info.reservedIndexCount),
      start: batchSpan(info.start),
      count: batchSpan(info.count),
      active: info.active === true,
    };
  });
}

/** True when the live geometry set still matches the imported r187 layout. */
function importedLayoutCurrent(
  batch: BatchedMesh<Material>,
  authored: readonly StoredGeometryInfo[],
): boolean {
  const live = new Set(batch.geometryIds());
  if (authored.filter((info) => info.active).length !== live.size) return false;
  for (const [id, info] of authored.entries()) {
    if (info.active !== live.has(id)) return false;
    if (!info.active) continue;
    const shape = batch.getGeometryAt(id);
    if (
      !shape ||
      shape.vertexCount !== info.vertexCount ||
      (shape.indices?.length ?? (info.indexCount < 0 ? info.indexCount : 0)) !==
        info.indexCount
    )
      return false;
  }
  return true;
}

/** Records the r187 capacity and data-texture UUIDs an imported batch keeps for re-export. */
export function rememberThreeBatch(batch: object, d: RecordData) {
  const texture = (key: string) => record(d[key]).uuid;
  const geometryInfo = storedGeometryInfo(d);
  batchSources.set(batch, {
    maxInstanceCount: integer(d.maxInstanceCount),
    maxVertexCount: integer(d.maxVertexCount),
    maxIndexCount: integer(d.maxIndexCount),
    matricesTexture: String(texture("matricesTexture")),
    indirectTexture: String(texture("indirectTexture")),
    ...(d.colorsTexture === undefined
      ? {}
      : { colorsTexture: String(texture("colorsTexture")) }),
    ...(geometryInfo ? { geometryInfo } : {}),
    ...(d.nextVertexStart === undefined
      ? {}
      : { nextVertexStart: integer(d.nextVertexStart) }),
    ...(d.nextIndexStart === undefined
      ? {}
      : { nextIndexStart: batchCursor(d.nextIndexStart) }),
    ...(Array.isArray(d.availableGeometryIds)
      ? { availableGeometryIds: list(d.availableGeometryIds).map(integer) }
      : {}),
  });
  if (d.colorsTexture !== undefined && batch instanceof BatchedMesh)
    batch.markInstanceColorsAllocated();
}

/** r187 pads the matrix texture to whole quads, at least four texels per side. */
function matrixTextureSide(maxInstanceCount: number) {
  const side = Math.ceil(Math.sqrt(maxInstanceCount * 4));
  return Math.max(Math.ceil(side / 4) * 4, 4);
}

/** r187 sizes the indirect index table to the square root of the instance capacity. */
function indirectTextureSide(maxInstanceCount: number) {
  return Math.max(Math.ceil(Math.sqrt(maxInstanceCount)), 1);
}

type Fields = Record<string, unknown>;

interface BatchExport {
  geometry: BufferGeometry;
  material: Material;
  fields: Fields;
  textures: Fields[];
  images: Fields[];
}

/** Embedded r187 data image: components, dimensions and the array the texture resolves through. */
function dataImage(
  uuid: string,
  format: number,
  type: number,
  colorSpace: string,
  side: number,
  values: number[],
  arrayType: "Float32Array" | "Uint32Array",
): { texture: Fields; image: Fields } {
  return {
    texture: {
      uuid,
      name: "",
      image: uuid + "-image",
      mapping: 300,
      channel: 0,
      repeat: [1, 1],
      offset: [0, 0],
      center: [0, 0],
      rotation: 0,
      wrap: [1001, 1001],
      format,
      internalFormat: null,
      type,
      normalized: false,
      colorSpace,
      minFilter: 1003,
      magFilter: 1003,
      anisotropy: 1,
      flipY: false,
      generateMipmaps: false,
      mipmapsAutoUpdate: true,
      premultiplyAlpha: false,
      unpackAlignment: 1,
    },
    image: {
      uuid: uuid + "-image",
      url: { data: values, width: side, height: side, type: arrayType },
    },
  };
}

/**
 * Writes a fourJS batch as an r187 `BatchedMesh` record and its packed geometry.
 *
 * Fields r187 cannot hold are refused instead of approximated: one draw range
 * per geometry (every instance of a geometry must agree), one index mode for the
 * whole batch, and one material. `sortObjects` is a boolean in r187, so a
 * directional `sortMode` exports as `automatic`. Per-instance morph weights live
 * in `morphTexture`, which r187 never serializes.
 */
export function threeBatchExport(batch: BatchedMesh<Material>): BatchExport {
  const ids = batch.geometryIds(),
    instances = [...batch.instanceIds()].sort((a, b) => a - b),
    shapes = ids.map((id) => {
      const shape = batch.getGeometryAt(id);
      if (!shape) throw new RangeError("Batch geometry vanished: " + id);
      return shape;
    }),
    indexed = shapes.length ? shapes[0].indices !== undefined : true;
  if (shapes.some((shape) => (shape.indices !== undefined) !== indexed))
    throw new TypeError(
      "A Three batch holds one packed index buffer; every geometry must be indexed or none.",
    );
  const source = batchSources.get(batch),
    geometryCount = ids.length ? ids[ids.length - 1] + 1 : 0,
    instanceCount = instances.length ? instances[instances.length - 1] + 1 : 0,
    maxInstanceCount = Math.max(
      source?.maxInstanceCount ?? 0,
      instanceCount,
      1,
    );
  const ranges: {
    vertexStart: number;
    vertexCount: number;
    indexStart: number;
    indexCount: number;
    start: number;
    count: number;
  }[] = [];
  let vertexStart = 0,
    indexStart = 0;
  const ownersByGeometry = new Map<number, number[]>();
  for (const instance of instances) {
    const id = batch.getGeometryIdAt(instance),
      owners = ownersByGeometry.get(id);
    if (owners) owners.push(instance);
    else ownersByGeometry.set(id, [instance]);
  }
  for (const [n, id] of ids.entries()) {
    const shape = shapes[n],
      owners = ownersByGeometry.get(id) ?? [],
      first = owners.length
        ? batch.getDrawRangeAt(owners[0])
        : { start: 0, count: shape.drawCount };
    for (const instance of owners.slice(1)) {
      const other = batch.getDrawRangeAt(instance);
      if (other.start !== first.start || other.count !== first.count)
        throw new RangeError(
          "A Three batch stores one draw range per geometry; instances of geometry " +
            id +
            " disagree.",
        );
    }
    const indexLength = indexed ? (shape.indices?.length ?? 0) : -1;
    ranges[id] = {
      vertexStart,
      vertexCount: shape.vertexCount,
      indexStart: indexed ? indexStart : -1,
      indexCount: indexLength,
      start: (indexed ? indexStart : vertexStart) + first.start,
      count: first.count,
    };
    vertexStart += shape.vertexCount;
    if (indexed) indexStart += shape.indices?.length ?? 0;
  }
  const authored =
    source?.geometryInfo && importedLayoutCurrent(batch, source.geometryInfo)
      ? source.geometryInfo
      : undefined;
  const geometryInfo = authored
      ? authored.map((info) => ({ ...info }))
      : Array.from({ length: geometryCount }, (_, id) =>
          ranges[id]
            ? {
                ...ranges[id],
                reservedVertexCount: ranges[id].vertexCount,
                reservedIndexCount: indexed ? ranges[id].indexCount : -1,
                active: true,
              }
            : {
                vertexStart: -1,
                vertexCount: -1,
                reservedVertexCount: -1,
                indexStart: -1,
                indexCount: -1,
                reservedIndexCount: -1,
                start: -1,
                count: -1,
                active: false,
              },
        ),
    live = new Set(instances),
    instanceInfo = Array.from({ length: instanceCount }, (_, id) =>
      live.has(id)
        ? {
            visible: batch.getVisibleAt(id),
            active: true,
            geometryIndex: batch.getGeometryIdAt(id),
          }
        : { visible: false, active: false, geometryIndex: -1 },
    ),
    activeGeometries = new Set(ids),
    tables = batchTextureTables(batch, maxInstanceCount, live);
  return {
    geometry: mergeGeometries(
      shapes.length
        ? shapes
        : [new BufferGeometry({ positions: new Float32Array(0) })],
    ),
    material: batch.material,
    textures: tables.textures,
    images: tables.images,
    fields: {
      type: "BatchedMesh",
      perObjectFrustumCulled: batch.perObjectFrustumCulled,
      sortObjects: batch.sortMode !== "none",
      geometryInfo,
      instanceInfo,
      availableInstanceIds: instanceInfo.flatMap((info, id) =>
        info.active ? [] : [id],
      ),
      availableGeometryIds:
        authored && source?.availableGeometryIds
          ? source.availableGeometryIds
          : geometryInfo.flatMap((info, id) => (info.active ? [] : [id])),
      nextIndexStart:
        authored && source?.nextIndexStart !== undefined
          ? source.nextIndexStart
          : indexed
            ? indexStart
            : -2,
      nextVertexStart:
        authored && source?.nextVertexStart !== undefined
          ? source.nextVertexStart
          : vertexStart,
      geometryCount: geometryInfo.length,
      maxInstanceCount,
      maxVertexCount: Math.max(source?.maxVertexCount ?? 0, vertexStart),
      maxIndexCount: Math.max(source?.maxIndexCount ?? 0, indexStart),
      geometryInitialized: activeGeometries.size > 0,
      ...tables.fields,
    },
  };
}

/** Encode the mutable batch tables independently of the reserved source buffer layout. */
export function batchTextureTables(
  batch: BatchedMesh<Material>,
  maxInstanceCount: number,
  live: ReadonlySet<number>,
) {
  const source = batchSources.get(batch),
    matrixSide = matrixTextureSide(maxInstanceCount),
    // r187 packs colours one RGBA texel per instance, not one quad per matrix.
    colorSide = indirectTextureSide(maxInstanceCount),
    indirectSide = colorSide,
    matrices = new Float32Array(matrixSide * matrixSide * 4),
    matrix = new Matrix4();
  for (let id = 0; id < (matrixSide * matrixSide) / 4; id++) {
    matrix.identity();
    if (live.has(id)) batch.getMatrixAt(id, matrix);
    matrices.set(matrix.elements, id * 16);
  }
  const colors = new Float32Array(
    colorSide * colorSide * MAX_TINT_CHANNELS,
  ).fill(1);
  const tinted =
    source?.colorsTexture !== undefined || batch.instanceColorsAllocated;
  for (const id of live) {
    const color = batch.getColorAt(id);
    colors.set(color, id * MAX_TINT_CHANNELS);
  }
  const prefix = batch.id + "-batch",
    matrixTexture = dataImage(
      source?.matricesTexture ?? prefix + "-matrices",
      1023,
      1015,
      "",
      matrixSide,
      Array.from(matrices),
      "Float32Array",
    ),
    indirectTexture = dataImage(
      source?.indirectTexture ?? prefix + "-indirect",
      1029,
      1014,
      "",
      indirectSide,
      Array.from(new Uint32Array(indirectSide * indirectSide)),
      "Uint32Array",
    ),
    colorsTexture = tinted
      ? dataImage(
          source?.colorsTexture ?? prefix + "-colors",
          1023,
          1015,
          "srgb-linear",
          colorSide,
          Array.from(colors),
          "Float32Array",
        )
      : undefined;
  return {
    textures: [
      matrixTexture.texture,
      indirectTexture.texture,
      ...(colorsTexture ? [colorsTexture.texture] : []),
    ],
    images: [
      matrixTexture.image,
      indirectTexture.image,
      ...(colorsTexture ? [colorsTexture.image] : []),
    ],
    fields: {
      matricesTexture: matrixTexture.texture,
      indirectTexture: indirectTexture.texture,
      ...(colorsTexture ? { colorsTexture: colorsTexture.texture } : {}),
    },
  };
}
