import { exportObj, type ObjMesh } from "@fourjs/geometry";
import type { Object3D } from "../../object3d.js";
import { withDraws } from "./mesh-export.js";

/** Write OBJ object and material names, world-space positions and normals,
 * primary UVs and vertex colors. Material libraries are external to OBJ. */
export class OBJExporter {
  parse(object: Object3D): string {
    return withDraws(object, true, (draws) => {
      const meshes: ObjMesh[] = [];
      for (const { object: mesh, geometry } of draws) {
        const { material } = mesh;
        meshes.push({
          objectName: mesh.name,
          geometry,
          transform: mesh.matrixWorld,
          material: Array.isArray(material)
            ? material.map((slot: { name?: string } | undefined) =>
                slot ? (slot.name ?? "") : undefined,
              )
            : material.name,
        });
      }
      // The native writer emits an explicit material reset for anonymous
      // surfaces. The add-on format omits that record.
      return exportObj(meshes).replace(/^usemtl \n/gm, "");
    });
  }
}
