import type {
  ThreeMfGeometry,
  ThreeMfProperties,
} from "./three-mf-mesh-types.js";
import { ModelBudget, modelError } from "./model-package.js";

/** Mesh hook for a namespace declared by the 3MF model part that owns the mesh. */
export interface ThreeMfExtension {
  /** Namespace URI. Document-specific prefixes are supplied at invocation. */
  readonly namespace: string;
  /** Mutate existing typed streams or return a replacement geometry for the next hook. */
  apply(context: ThreeMfExtensionContext): ThreeMfGeometry | void;
}
/** Source XML and decoded mesh in metres for one extension invocation. */
export interface ThreeMfExtensionContext {
  readonly modelXml: string;
  readonly part: string;
  readonly prefix: string;
  readonly objectId: number;
  readonly geometry: ThreeMfGeometry;
}

function invalid(message: string): never {
  return modelError("3mf", message);
}

/** Apply namespace handlers in registration order and validate their final result before publishing the build. */
export function extendThreeMfMesh(
  geometry: ThreeMfGeometry,
  hooks: readonly { extension: ThreeMfExtension; prefix: string }[],
  modelXml: string,
  part: string,
  objectId: number,
  properties: ReadonlyMap<number, ThreeMfProperties>,
  budget: ModelBudget,
) {
  const original = { ...geometry };
  for (const { extension, prefix } of hooks)
    geometry =
      extension.apply({ modelXml, part, prefix, objectId, geometry }) ??
      geometry;

  if (
    geometry.mode !== "triangles" ||
    !(geometry.positions instanceof Float32Array) ||
    !(geometry.indices instanceof Uint32Array) ||
    geometry.positions.length % 3 ||
    geometry.indices.length % 3
  )
    invalid("Invalid 3MF extension triangle streams.");
  const count = geometry.positions.length / 3;
  for (const [key, size] of [
    ["positions", 3],
    ["colors", 4],
    ["uvs", 2],
  ] as const) {
    const stream = geometry[key];
    if (stream === undefined) continue;
    if (
      !(stream instanceof Float32Array) ||
      stream.length !== count * size ||
      !stream.every(Number.isFinite)
    )
      invalid("Invalid 3MF extension vertex stream.");
    if (stream !== original[key]) budget.take(stream.byteLength);
  }
  if (geometry.indices !== original.indices)
    budget.take(geometry.indices.byteLength);
  if (!geometry.indices.every((i) => i < count))
    invalid("Invalid 3MF extension triangle index.");
  let end = 0;
  for (const range of geometry.ranges) {
    if (
      range.firstIndex !== end ||
      !Number.isSafeInteger(range.indexCount) ||
      range.indexCount < 0 ||
      range.indexCount % 3 !== 0
    )
      invalid("Invalid 3MF extension draw range.");
    const property =
      range.propertyId === undefined
        ? undefined
        : properties.get(range.propertyId);
    if (range.propertyId !== undefined && !property)
      invalid("Unknown 3MF extension property group.");
    if (
      range.materialIndex !== undefined &&
      (property?.kind !== "base" ||
        !Number.isInteger(range.materialIndex) ||
        range.materialIndex < 0 ||
        range.materialIndex >= property.colors.length)
    )
      invalid("Invalid 3MF extension material index.");
    end += range.indexCount;
  }
  if (end !== geometry.indices.length)
    invalid("Incomplete 3MF extension draw ranges.");
  if (geometry.ranges !== original.ranges)
    budget.take(geometry.ranges.length * 64);
  if (
    geometry.colors &&
    geometry.colors !== original.colors &&
    geometry.vertexColors === undefined
  )
    return { ...geometry, vertexColors: true };
  return geometry;
}
