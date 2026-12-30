import type { BufferGeometry } from "../../geometry.js";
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
    if (object instanceof Mesh) visit(object);
  });
}
