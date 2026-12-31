import {
  BufferGeometry as Geometry,
  MAX_MORPH_TARGETS,
} from "@fourjs/geometry";
import { BufferAttribute, type PackedAttribute } from "./attributes.js";

/** Packed XYZ position and normal targets share the base vertex order. */
export interface MorphAttributes {
  position?: PackedAttribute[];
  normal?: PackedAttribute[];
}

/** Bound CPU storage even for clips such as MDD with a target for every frame. */
export const maximumMorphChannels = 2048;

type Layout = {
  fields: PackedAttribute[];
  versions: number[];
  version: number;
  relative: boolean;
  positions: Float32Array[];
  normals: Float32Array[];
};
const layouts = new WeakMap<Geometry, Layout>();

/** Publish absolute targets in the native four-slot layout, or retain a bounded larger palette for CPU evaluation. */
export function prepareMorphs(
  source: Geometry,
  attrs: MorphAttributes,
  relative: boolean,
) {
  const old = layouts.get(source);
  const position = attrs.position,
    normal = attrs.normal;
  const n = position?.length ?? 0;
  if (!old && !n && !normal?.length) return;
  if (
    n > maximumMorphChannels ||
    (normal?.length && normal.length !== n) ||
    (normal?.length && !source.normals) ||
    n * source.positions.byteLength * (normal?.length ? 2 : 1) >
      64 * 1024 * 1024
  )
    throw new RangeError(
      "Expected aligned position and optional normal morph targets within 2048 channels and 64 MiB.",
    );
  const matches = (field: PackedAttribute, index: number) =>
    old?.fields[index] === field && old.versions[index] === field.version;
  if (
    old &&
    old.version === source.version &&
    old.relative === relative &&
    n === old.positions.length &&
    (normal?.length ?? 0) === old.normals.length &&
    position?.every(matches) &&
    (!normal || normal.every((field, i) => matches(field, i + n)))
  )
    return;

  const fields: PackedAttribute[] = [],
    versions: number[] = [];
  function read(
    input: PackedAttribute[] | undefined,
    base: Float32Array | undefined,
  ) {
    const result: Float32Array[] = [];
    for (const field of input ?? []) {
      if (
        !field ||
        field.rate !== "vertex" ||
        field.itemSize !== 3 ||
        field.count !== source.vertexCount ||
        typeof field.toFloat32 !== "function"
      )
        throw new RangeError("Expected one XYZ tuple per morph vertex.");
      const raw = field.toFloat32();
      const data = relative ? raw.map((value, i) => value + base![i]) : raw;
      if (!data.every(Number.isFinite))
        throw new RangeError("Expected finite morph targets.");
      fields.push(field);
      versions.push(field.version);
      result.push(data);
    }
    return result;
  }
  const positions = read(position, source.positions),
    normals = read(normal, source.normals);
  if (n <= MAX_MORPH_TARGETS) {
    const previous = source.extraMorphTargets;
    source.positions1 = positions[0];
    source.normals1 = normals[0];
    source.extraMorphTargets =
      n > 1
        ? positions.slice(1).map((p, i) => ({
            positions: p,
            normals: normals[i + 1],
            tangents: previous?.[i]?.tangents,
          }))
        : undefined;
  } else {
    source.positions1 = undefined;
    source.normals1 = undefined;
    source.extraMorphTargets = undefined;
  }
  if (!n) layouts.delete(source);
  else
    layouts.set(source, {
      fields,
      versions,
      positions,
      normals,
      relative,
      version: source.version,
    });
}

/** Reject oversized indexed expansion before allocating the destination or its native streams. */
export function checkMorphExpansion(attrs: MorphAttributes, vertices: number) {
  const total = (attrs.position?.length ?? 0) + (attrs.normal?.length ?? 0);
  if (vertices * 12 * total > 64 * 1024 * 1024)
    throw new RangeError("Expanded morph targets exceed 64 MiB.");
}

/** Copy morph data with the same remapping as the base geometry. */
export function copyMorphs(
  attrs: MorphAttributes,
  order?: Uint16Array | Uint32Array,
): MorphAttributes {
  const result: MorphAttributes = {};
  for (const key of ["position", "normal"] as const) {
    const poses = attrs[key];
    if (!poses) continue;
    result[key] = poses.map((field) => field.clone(order));
  }
  return result;
}

/** Expose decoded glTF absolute poses without duplicating stream storage. */
export function gltfMorphs(
  source: Geometry,
  names: readonly string[] | undefined,
): MorphAttributes {
  const extras = source.extraMorphTargets ?? [];
  const pack = (data: Float32Array, index: number) =>
    Object.assign(new BufferAttribute(data, 3), {
      name: names?.[index] ?? String(index),
    });
  const position = [
    source.positions1 ?? source.positions,
    ...extras.map((p) => p.positions),
  ].map(pack);
  const normal =
    source.normals && (source.normals1 || extras.some((p) => p.normals))
      ? [
          source.normals1 ?? source.normals,
          ...extras.map((p) => p.normals ?? source.normals!),
        ].map(pack)
      : undefined;
  return { position, normal };
}

function blend(
  out: Float32Array,
  base: Float32Array,
  poses: Float32Array[],
  weights: Float32Array,
) {
  out.set(base);
  for (let i = 0; i < poses.length; i++) {
    const weight = weights[i];
    if (!weight) continue;
    const pose = poses[i];
    for (let k = 0; k < out.length; k++) out[k] += weight * (pose[k] - base[k]);
  }
  if (!out.every(Number.isFinite))
    throw new RangeError("Nonfinite morph result.");
}

/** Per-mesh fallback for position caches with more frames than the GPU target count. */
export class MorphPose {
  #layout?: Layout;
  #output?: Geometry;
  #weights?: Float32Array;
  update(source: Geometry, weights: Float32Array) {
    const layout = layouts.get(source);
    if (!layout || weights.length !== layout.positions.length)
      throw new RangeError(
        "Call updateMorphTargets after changing the palette.",
      );
    if (layout !== this.#layout) {
      this.dispose();
      this.#output = source.clone();
      this.#layout = layout;
    }
    const out = this.#output!;
    if (!this.#weights || weights.some((w, i) => w !== this.#weights![i])) {
      this.#weights = undefined;
      blend(out.positions, source.positions, layout.positions, weights);
      if (layout.normals.length)
        blend(out.normals!, source.normals!, layout.normals, weights);
      out.markDirty();
      this.#weights = weights.slice();
    }
    out.setDrawRange(source.drawRange.start, source.drawRange.count);
    return out;
  }
  dispose() {
    this.#output?.dispose();
    this.#output = undefined;
    this.#layout = undefined;
    this.#weights = undefined;
  }
}
