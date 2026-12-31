import { exportPly, type PlyMesh } from "@fourjs/geometry";
import { exportDrawGroups } from "../../../export-draw-groups.js";
import type { Object3D } from "../../object3d.js";
import { withDraws } from "./mesh-export.js";

/** Choose the PLY encoding, byte order and optional vertex attributes. */
export interface PLYExporterOptions {
  binary?: boolean;
  littleEndian?: boolean;
  /** Omit normal, uv or color fields. Excluding index produces a point cloud. */
  excludeAttributes?: readonly string[];
}
/** Return an ArrayBuffer containing the header and packed PLY records. */
export interface PLYExporterOptionsBinary extends PLYExporterOptions {
  binary: true;
}
/** Return the header and PLY records as ASCII text. */
export interface PLYExporterOptionsString extends PLYExporterOptions {
  binary?: false;
}

type Done<T> = ((data: T) => void) | null | undefined;

/** Write RGB PLY in ASCII or either binary byte order. The result is returned
 * immediately and the optional completion callback receives it on the next frame. */
export class PLYExporter {
  parse(
    object: Object3D,
    onDone: Done<ArrayBuffer>,
    options: PLYExporterOptionsBinary,
  ): ArrayBuffer;
  parse(
    object: Object3D,
    onDone?: Done<string>,
    options?: PLYExporterOptionsString,
  ): string;
  parse(
    object: Object3D,
    onDone: Done<ArrayBuffer | string>,
    options: PLYExporterOptions,
  ): ArrayBuffer | string;
  parse(
    object: Object3D,
    onDone?: Done<ArrayBuffer> | Done<string>,
    options: PLYExporterOptions = {},
  ): ArrayBuffer | string {
    const data = withDraws(object, false, (draws) => {
      const meshes: PlyMesh[] = [];
      for (const { object: mesh, geometry } of draws) {
        if (geometry.mode !== "lines")
          meshes.push({
            geometry,
            transform: mesh.matrixWorld,
            groups: exportDrawGroups(geometry, mesh.material),
          });
      }
      const exclude = options.excludeAttributes;
      const fields = ["normal", "uv", "color", "index"] as const;
      return exportPly(
        meshes,
        options.binary
          ? options.littleEndian
            ? "binary_little_endian"
            : "binary_big_endian"
          : "ascii",
        {
          excludeAttributes: [
            "alpha",
            ...fields.filter((name) => exclude?.includes(name)),
          ],
        },
      );
    });
    if (typeof onDone === "function") {
      const complete = () =>
        (onDone as (data: string | ArrayBuffer) => void)(data);
      const host = globalThis as {
        requestAnimationFrame?: (callback: () => void) => number;
      };
      if (host.requestAnimationFrame) host.requestAnimationFrame(complete);
      else queueMicrotask(complete);
    }
    return data;
  }
}
