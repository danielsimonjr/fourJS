import type { Material } from "@fourjs/materials";
import type { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { importThreeBatch, storedGeometryInfo } from "../three-batch.js";
import { doc, finite, id, records, type Doc } from "../three-object-data.js";
import {
  capacity,
  indexLimit,
  slotLimit,
  vertexLimit,
} from "./batch-layout.js";

/** Identify embedded batch tables separately from ordinary image maps.
 * They hold floats and integer indices and must never enter the raster loader. */
export function batchTables(root: unknown) {
  const textures = new Map<string, string>(),
    images = new Map<string, Doc>();
  const empty = new Set<unknown>(),
    standalone = new Set<string>(),
    shared = new Set<string>();
  const pending = [root];
  const seen = new Set<unknown>();
  while (pending.length) {
    const item = doc(pending.pop());
    if (seen.has(item))
      throw new TypeError("Repeated object in batch document.");
    seen.add(item);
    if (item.type === "BatchedMesh") {
      const shape = id(item.geometry);
      standalone.add(shape);
      if (item.geometryInitialized === false) empty.add(shape);
      for (const field of [
        "matricesTexture",
        "indirectTexture",
        "colorsTexture",
      ]) {
        if (item[field] === undefined) continue;
        const table = doc(item[field]),
          key = id(table.image);
        textures.set(id(table.uuid), key);
        images.set(key, {});
      }
    } else if (typeof item.geometry === "string") shared.add(item.geometry);
    for (const child of records(item.children)) pending.push(child);
  }
  for (const key of shared) standalone.delete(key);
  return { textures, images, standalone, empty };
}

/** Shared per-document bounds for both packed sources and expanded poses. */
export function batchBudget() {
  return {
    vertices: vertexLimit * 2,
    indices: indexLimit * 2,
    slots: slotLimit,
  };
}
/** Serialized batch and borrowed resources validated against the shared scene budget. */
export interface BatchInput {
  object: Doc;
  source: NativeGeometry;
  images: ReadonlyMap<string, Doc>;
  budget: ReturnType<typeof batchBudget>;
}

// Only the small padded data textures emitted for this capacity are valid.
// Bound the work even if many objects refer to one oversized shared table.
function checkTables(
  d: Doc,
  images: ReadonlyMap<string, Doc>,
  instances: number,
) {
  for (const field of ["matricesTexture", "indirectTexture", "colorsTexture"]) {
    if (field === "colorsTexture" && d[field] === undefined) continue;
    const image = images.get(id(doc(d[field]).image)),
      url = doc(image?.url);
    const width = capacity(finite(url.width), slotLimit),
      height = capacity(finite(url.height), slotLimit),
      count = width * height,
      indirect = field === "indirectTexture";
    const values = records(url.data);
    if (
      count < Math.max(1, instances) * (field === "matricesTexture" ? 4 : 1) ||
      count > 16 * Math.max(1, instances) ||
      values.length !== count * (indirect ? 1 : 4) ||
      url.type !== (indirect ? "Uint32Array" : "Float32Array") ||
      (indirect
        ? values.some(
            (value) =>
              typeof value !== "number" ||
              !Number.isInteger(value) ||
              value < 0 ||
              value > 0xffffffff,
          )
        : values.some(
            (value) =>
              typeof value !== "number" || !Number.isFinite(Math.fround(value)),
          ))
    )
      throw new RangeError("Invalid batch data texture.");
  }
}

/** Validate the reserved layout before allocating any instance snapshots. */
export function readBatch(
  { object: d, source, images, budget }: BatchInput,
  material: Material,
) {
  const instances = capacity(finite(d.maxInstanceCount), slotLimit),
    vertices = capacity(finite(d.maxVertexCount), vertexLimit),
    indices = capacity(finite(d.maxIndexCount), indexLimit);
  const nextVertex = capacity(finite(d.nextVertexStart), vertices);
  const nextIndex =
    d.nextIndexStart === -2 && !source.indices
      ? 0
      : capacity(finite(d.nextIndexStart), indices);
  const items = records(d.instanceInfo);
  if (
    items.length > instances ||
    records(d.geometryInfo).length > slotLimit ||
    source.joints ||
    source.attributes?.byteLength ||
    source.drawRange.instanceCount !== undefined
  )
    throw new RangeError("Invalid packed batch source or slot count.");
  const slots = storedGeometryInfo(d);
  if (!slots) throw new TypeError("Missing batch geometry slots.");
  const live = slots
    .filter((s) => s.active)
    .sort((a, b) => a.vertexStart - b.vertexStart);
  let vertexEnd = 0,
    indexEnd = 0;
  for (const s of live) {
    if (
      s.vertexStart < vertexEnd ||
      s.vertexCount < 1 ||
      s.reservedVertexCount < s.vertexCount ||
      (source.indices
        ? s.indexStart < indexEnd ||
          s.indexCount < 1 ||
          s.reservedIndexCount < s.indexCount
        : s.indexStart !== -1 ||
          s.indexCount !== -1 ||
          s.reservedIndexCount !== -1) ||
      s.start !== (source.indices ? s.indexStart : s.vertexStart) ||
      s.count !== (source.indices ? s.indexCount : s.vertexCount) ||
      s.count % 3 !== 0
    )
      throw new RangeError("Invalid or overlapping reserved batch span.");
    vertexEnd = s.vertexStart + s.reservedVertexCount;
    if (source.indices) indexEnd = s.indexStart + s.reservedIndexCount;
  }
  if (vertexEnd > nextVertex || indexEnd > nextIndex)
    throw new RangeError("Batch span exceeds packed capacity.");
  budget.vertices -= vertices;
  budget.indices -= indices;
  budget.slots -= slots.length;
  let v = 0,
    i = 0;
  for (const item of items) {
    const info = doc(item);
    if (info.active !== true) continue;
    const slot = slots[finite(info.geometryIndex)];
    if (!slot?.active) throw new RangeError("Unknown batch geometry handle.");
    v += slot.vertexCount;
    i += Math.max(0, slot.indexCount);
  }
  budget.vertices -= v;
  budget.indices -= i;
  if (
    v > vertexLimit ||
    i > indexLimit ||
    budget.vertices < 0 ||
    budget.indices < 0 ||
    budget.slots < 0
  )
    throw new RangeError("Batch exceeds the document expansion budget.");
  checkTables(d, images, instances);
  const batch = importThreeBatch(d, source, material, images, {
    reuseDeletedIds: true,
  });
  if (d.colorsTexture !== undefined) batch.markInstanceColorsAllocated();
  return {
    batch,
    instances,
    vertices,
    indices,
    nextVertex,
    nextIndex,
    slots,
    instanceSlots: items.length,
  };
}
