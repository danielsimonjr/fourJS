import { createStlLoader } from "@fourjs/assets";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { BufferGeometry } from "../../geometry.js";
import { GeometryLoader, geometryWithRgb } from "./geometry-loader.js";

type StlGeometry = BufferGeometry & { hasColors?: boolean; alpha?: number };
/** Reads binary Magics colors and ASCII solid groups into a non-indexed triangle mesh. */
export class STLLoader extends GeometryLoader<StlGeometry> {
  parse(data: ArrayBuffer | string): StlGeometry {
    const mesh = createStlLoader().parse(data);
    const result: StlGeometry = geometryWithRgb(new NativeGeometry(mesh));
    if (mesh.colors) {
      result.hasColors = true;
      result.alpha = mesh.colors[3];
    }
    if (mesh.solids.length) {
      result.userData.groupNames = mesh.solids.map((s) => s.name);
      mesh.solids.forEach((s, i) =>
        result.addGroup(s.firstVertex, s.vertexCount, i),
      );
    }
    return result;
  }
}
