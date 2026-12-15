import { parseXyz } from "@fourjs/assets";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { BufferGeometry } from "../../geometry.js";
import { GeometryLoader, geometryWithRgb } from "./geometry-loader.js";

/** Reads XYZ and XYZRGB rows into point geometry with native linear RGBA colors. */
export class XYZLoader extends GeometryLoader {
  parse(data: string | ArrayBuffer): BufferGeometry {
    const text =
      typeof data === "string" ? data : new TextDecoder().decode(data);
    return geometryWithRgb(new NativeGeometry(parseXyz(text)));
  }
}
