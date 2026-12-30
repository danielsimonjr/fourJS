import {
  exportAsciiStl,
  exportBinaryStl,
  type StlMesh,
} from "@fourjs/geometry";
import { drawGeometry } from "../../mesh-geometry.js";
import { exportDrawGroups } from "../../../export-draw-groups.js";
import { posedPositions } from "../../../posed-positions.js";
import type { Object3D } from "../../object3d.js";
import { visitMeshes } from "./mesh-export.js";

/** Choose between ASCII and binary STL serialization. */
export interface STLExporterOptions {
  binary?: boolean;
}
/** Return a DataView containing little-endian triangle records. */
export interface STLExporterOptionsBinary extends STLExporterOptions {
  binary: true;
}
/** Return an ASCII STL solid. */
export interface STLExporterOptionsString extends STLExporterOptions {
  binary?: false;
}

/** Write world-space triangles as ASCII or a little-endian binary STL view. */
export class STLExporter {
  parse(
    object: Object3D,
    options: STLExporterOptionsBinary,
  ): DataView<ArrayBuffer>;
  parse(object: Object3D, options?: STLExporterOptionsString): string;
  parse(
    object: Object3D,
    options: STLExporterOptions,
  ): string | DataView<ArrayBuffer>;
  parse(
    object: Object3D,
    options: STLExporterOptions = {},
  ): string | DataView<ArrayBuffer> {
    const meshes: StlMesh[] = [];
    visitMeshes(object, (mesh) => {
      const geometry = drawGeometry(mesh.geometry);
      if (geometry.mode !== "triangles") return;
      meshes.push({
        geometry,
        transform: mesh.matrixWorld,
        groups: exportDrawGroups(geometry, mesh.material),
        // Deform the authored triangles even if the renderer bound wireframe edges.
        positions: posedPositions(mesh.native, geometry),
      });
    });
    return options.binary
      ? new DataView(exportBinaryStl(meshes))
      : exportAsciiStl(meshes, "exported");
  }
}
