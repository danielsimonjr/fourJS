import { requireReadableFields } from "../../gl-buffer-attribute.js";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { drawGeometry } from "../../mesh-geometry.js";
import {
  Line,
  LineLoop,
  LineSegments,
  Points,
  lineIndices,
  primitiveRange,
} from "../../primitives.js";
import type { BufferGeometry } from "../../geometry.js";
import { BatchedMesh } from "../../batched-mesh.js";
import { InstancedMesh } from "../../instanced-mesh.js";
import { Mesh, type MeshSurface } from "../../mesh.js";
import type { Object3D } from "../../object3d.js";

type ExportMesh = Mesh<BufferGeometry, MeshSurface & { name?: string }>;

/** Visit authored meshes, including hidden objects. A live renderer may have
 * substituted wireframe edges, or may still reference an earlier geometry. */
export function visitMeshes(
  root: Object3D,
  visit: (mesh: ExportMesh) => void,
): void {
  root.updateWorldMatrix(true, true, true);
  root.traverse((object) => {
    if ("isLineSegments2" in object)
      throw new TypeError(
        "Export centerlines as LineSegments before exporting a wide line.",
      );
    if (object instanceof BatchedMesh)
      throw new TypeError("Expand BatchedMesh before exporting this format.");
    if (object instanceof InstancedMesh)
      throw new TypeError("Expand InstancedMesh before exporting this format.");
    if (object instanceof Mesh) {
      requireReadableFields((object as ExportMesh).geometry);
      visit(object);
    }
  });
}

type Draw = { object: ExportMesh | Line | Points; geometry: NativeGeometry };

function authoredGeometry(object: Draw["object"]) {
  const geometry = object.geometry;
  requireReadableFields(geometry);
  return object instanceof Mesh ? drawGeometry(geometry) : geometry.native;
}

/** Borrow authored mesh streams. Points and lines can share triangle buffers,
 * so use temporary topology views and keep renderer caches untouched. */
export function withDraws<T>(
  root: Object3D,
  lines: boolean,
  encode: (draws: Draw[]) => T,
): T {
  const draws: Draw[] = [];
  const views: NativeGeometry[] = [];
  root.updateWorldMatrix(true, true, true);
  try {
    root.traverse((object) => {
      if ("isLineSegments2" in object)
        throw new TypeError(
          "Export centerlines as LineSegments before exporting a wide line.",
        );
      if (object instanceof BatchedMesh)
        throw new TypeError("Expand BatchedMesh before exporting this format.");
      if (object instanceof InstancedMesh)
        throw new TypeError(
          "Expand InstancedMesh before exporting this format.",
        );
      if (object instanceof Mesh) {
        draws.push({ object, geometry: authoredGeometry(object) });
      } else if (
        object instanceof Points ||
        (lines && object instanceof Line)
      ) {
        const source = authoredGeometry(object);
        const { start, count } = primitiveRange(source);
        const points = object instanceof Points;
        const indices = points
          ? source.indices
          : lineIndices(
              source,
              object instanceof LineSegments
                ? "line-segments"
                : object instanceof LineLoop
                  ? "line-loop"
                  : "line-strip",
            ).indices;
        const geometry = new NativeGeometry({
          mode: points ? "points" : "lines",
          positions: source.positions,
          uvs: source.uvs,
          colors: source.colors,
          normals: points ? source.normals : undefined,
          indices,
        });
        views.push(geometry);
        if (points) geometry.setDrawRange(start, count);
        draws.push({ object, geometry });
      }
    });
    return encode(draws);
  } finally {
    for (const view of views) view.dispose();
  }
}
