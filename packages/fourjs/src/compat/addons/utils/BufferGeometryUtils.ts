import {
  creasedNormalsGeometry,
  mergeGeometries as join,
  mergeGroups as group,
  mergeVertices as weld,
  withMikkTangents,
  type BufferGeometry as NativeGeometry,
  type MikkTSpaceGenerator,
} from "@fourjs/geometry";
import { computeMorphedAttributes as sample } from "@fourjs/render";
import {
  TrianglesDrawMode,
  TriangleFanDrawMode,
  TriangleStripDrawMode,
} from "../../constants.js";
import {
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  InstancedBufferGeometry,
  type GeometryAttribute,
} from "../../geometry.js";
import { requireReadableFields } from "../../gl-buffer-attribute.js";
import type { Mesh, MeshSurface } from "../../mesh.js";
import {
  compatible,
  mergeAttributes,
  readable,
  remapAttribute,
} from "./attribute-utils.js";

export {
  deepCloneAttribute,
  deinterleaveAttribute,
  deinterleaveGeometry,
  estimateBytesUsed,
  interleaveAttributes,
  mergeAttributes,
  remapAttribute,
} from "./attribute-utils.js";

function input(geometry: BufferGeometry) {
  requireReadableFields(geometry);
  const source = geometry.native;
  if (source.disposed || !geometry.hasAttribute("position"))
    throw new TypeError("Expected live geometry with a position attribute.");
  return source;
}

// Replacing an edited field rebuilds the compatibility streams. Native-only
// morph targets belong to this same output order, so reattach them on rebuild.
function synchronize(result: BufferGeometry, previous: NativeGeometry) {
  const { positions1, normals1, tangents1, extraMorphTargets, morphColors } =
    previous;
  const current = result.native;
  if (current !== previous) {
    current.morphColors = morphColors;
    if (!positions1 && !normals1 && !tangents1 && !extraMorphTargets) return;
    current.positions1 = positions1;
    current.normals1 = normals1;
    current.tangents1 = tangents1;
    current.extraMorphTargets = extraMorphTargets;
  }
}

// The native kernels work on renderable streams. Preserve authored layouts
// promoted for rendering (e.g. normalized RGB to float RGBA) and divisors.
function output(
  data: NativeGeometry,
  source: BufferGeometry,
  recover: (name: string, field: GeometryAttribute) => GeometryAttribute,
  generated?: string,
) {
  const result =
    source instanceof InstancedBufferGeometry
      ? new InstancedBufferGeometry(data)
      : new BufferGeometry(data);
  result.name = source.name;
  result.userData = source.userData;
  try {
    for (const [name, a] of Object.entries(source.attributes)) {
      if (name === generated) continue;
      const field = readable(a);
      const target = readable(result.getAttribute(name));
      target.name = field.name;
      target.gpuType = field.gpuType;
      if (!compatible(field, target) || field.webglUsage !== target.webglUsage)
        result.setAttribute(name, recover(name, field));
    }
    synchronize(result, data);
    return result;
  } catch (error) {
    result.dispose();
    throw error;
  }
}

/** Concatenate compatible geometry in local coordinates. Optionally assign one group per input. */
export function mergeGeometries(
  geometries: readonly BufferGeometry[],
  useGroups = false,
): BufferGeometry | null {
  const first = geometries[0];
  if (!first) return null;
  const names = Object.keys(first.attributes);
  const sources = geometries.map(input);
  let bytes = 0;
  for (const g of geometries) {
    if (
      !!first.index !== !!g.index ||
      Object.keys(g.attributes).length !== names.length ||
      g.drawRange.instanceCount !== first.drawRange.instanceCount ||
      names.some(
        (name) =>
          !g.hasAttribute(name) ||
          !compatible(
            readable(first.getAttribute(name)),
            readable(g.getAttribute(name)),
          ),
      )
    )
      return null;
  }
  const colors = sources[0].morphColors;
  for (const source of sources) {
    if (
      colors?.relative !== source.morphColors?.relative ||
      colors?.names.join() !== source.morphColors?.names.join()
    )
      return null;
    bytes += source.byteLength;
  }
  if (bytes > 256 * 1024 * 1024)
    throw new RangeError("Merged geometry exceeds 256 MiB.");
  let merged: NativeGeometry;
  try {
    merged = join(sources, useGroups);
  } catch (error) {
    // Native joining also verifies the morph layout and shared instance values.
    if (error instanceof RangeError) return null;
    throw error;
  }
  merged.morphColors = colors;
  if (first.drawRange.instanceCount !== undefined)
    merged.drawRange.instanceCount = first.drawRange.instanceCount;
  return output(merged, first, (name, field) =>
    field.rate === "instance"
      ? field.clone()
      : mergeAttributes(geometries.map((g) => g.getAttribute(name)))!,
  );
}

/** Reorder the visible primitives in place and combine groups sharing a material. */
export function mergeGroups<G extends BufferGeometry>(geometry: G): G {
  const source = input(geometry);
  if (source.groups.length) {
    group(source);
    geometry.setIndex(new BufferAttribute(source.indices!, 1));
    synchronize(geometry, source);
  }
  return geometry;
}

/** Weld matching vertex streams in draw order while keeping UV, normal, skin and morph seams. */
export function mergeVertices(
  geometry: BufferGeometry,
  tolerance = 1e-4,
): BufferGeometry {
  const source = input(geometry);
  const merged = weld(source, tolerance, true);
  let order: Uint32Array | undefined;
  return output(merged, geometry, (_, field) => {
    if (field.rate === "instance") return field.clone();
    if (!order) {
      // Each new output vertex takes the first tuple in draw order.
      order = new Uint32Array(merged.vertexCount);
      let next = 0;
      for (let i = 0; i < merged.drawCount; i++)
        if (merged.indices![i] === next)
          order[next++] = source.indices?.[i] ?? i;
    }
    return remapAttribute(field, order);
  });
}

/** Convert triangle strips or fans to independent indexed triangles with consistent winding. */
export function toTrianglesDrawMode(
  geometry: BufferGeometry,
  drawMode: number,
): BufferGeometry {
  if (drawMode === TrianglesDrawMode) return geometry;
  if (drawMode !== TriangleStripDrawMode && drawMode !== TriangleFanDrawMode)
    throw new RangeError("Expected triangle, strip or fan draw mode.");
  const source = input(geometry);
  const count = Math.max(0, source.drawCount - 2) * 3;
  if (count > 2 ** 26)
    throw new RangeError("Expanded triangle index exceeds the geometry limit.");
  const Index = source.vertexCount >= 65535 ? Uint32Array : Uint16Array;
  const indices = new Index(count);
  const at = (i: number) => source.indices?.[i] ?? i;
  for (let i = 0, j = 0; j < count; i++) {
    const fan = drawMode === TriangleFanDrawMode;
    const reverse = !fan && i % 2 === 1;
    indices[j++] = at(fan ? 0 : reverse ? i + 2 : i);
    indices[j++] = at(i + 1);
    indices[j++] = at(reverse ? i : i + 2);
  }
  const data = source.clone();
  data.mode = "points";
  data.indices = indices;
  data.mode = "triangles";
  data.clearGroups();
  return output(data, geometry, (_, field) => field.clone());
}

function corners(
  geometry: BufferGeometry,
  source: NativeGeometry,
  data: NativeGeometry,
  generated: string,
) {
  return output(
    data,
    geometry,
    (_, field) =>
      source.indices && field.rate === "vertex"
        ? remapAttribute(field, source.indices)
        : field.clone(),
    generated,
  );
}

function replace<G extends BufferGeometry>(
  geometry: G,
  result: BufferGeometry,
  field: "normal" | "tangent",
) {
  try {
    // Parametric subclasses also copy their path or shape descriptors.
    // The expanded result only contains buffers, so copy the base fields.
    if (geometry.index) BufferGeometry.prototype.copy.call(geometry, result);
    else {
      const original = geometry.native;
      geometry.setAttribute(field, result.attributes[field]);
      synchronize(geometry, original);
    }
    // A generator's parameters alone cannot recreate the edited streams.
    if (!(geometry instanceof InstancedBufferGeometry))
      geometry.type = "BufferGeometry";
    return geometry;
  } finally {
    result.dispose();
  }
}

/** Generate per-corner tangent frames with a supplied initialized MikkTSpace generator. */
export function computeMikkTSpaceTangents<G extends BufferGeometry>(
  geometry: G,
  generator: MikkTSpaceGenerator & { readonly isReady?: boolean },
  negateSign = true,
): G {
  if (
    !generator ||
    generator.isReady === false ||
    typeof generator.generateTangents !== "function"
  )
    throw new TypeError("Expected an initialized MikkTSpace generator.");
  const source = input(geometry);
  const data = withMikkTangents(
    source,
    {
      generateTangents(positions, normals, uvs) {
        const tangents = generator.generateTangents(positions, normals, uvs);
        if (!(tangents instanceof Float32Array))
          throw new TypeError("Expected Float32Array tangents.");
        return tangents;
      },
    },
    negateSign,
  );
  return replace(
    geometry,
    corners(geometry, source, data, "tangent"),
    "tangent",
  );
}

/** Smooth incident face normals below the crease angle, expanding indexed corners when needed. */
export function toCreasedNormals(
  geometry: BufferGeometry,
  creaseAngle = Math.PI / 3,
): BufferGeometry {
  const source = input(geometry);
  const data = creasedNormalsGeometry(source, creaseAngle, 1e-2);
  const result = corners(geometry, source, data, "normal");
  return geometry.index ? result : replace(geometry, result, "normal");
}

/** Snapshot drawn local positions and normals after native morphing and skinning. */
export function computeMorphedAttributes(
  mesh: Mesh<BufferGeometry, MeshSurface>,
) {
  const geometry = mesh.geometry;
  input(geometry);
  const source = mesh.poseGeometry();
  mesh.syncResources();
  const render = mesh.native;
  const drawn = render.bindGeometry;
  // A wireframe mesh renders an edge cache. Sample the original triangle
  // layout and restore the cache even if skinning rejects the pose.
  if (drawn !== source) render.geometry = source;
  try {
    const pose = sample(render, "drawn");
    return {
      positionAttribute: geometry.attributes.position,
      normalAttribute: geometry.attributes.normal as
        GeometryAttribute | undefined,
      morphedPositionAttribute: new Float32BufferAttribute(
        pose.morphedPositionAttribute,
        3,
      ),
      morphedNormalAttribute:
        pose.morphedNormalAttribute &&
        new Float32BufferAttribute(pose.morphedNormalAttribute, 3),
    };
  } finally {
    if (drawn !== source) render.geometry = drawn;
  }
}
