import { createPlyLoader, DEFAULT_MAXIMUM_BYTES } from "@fourjs/assets";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { BufferGeometry, Float32BufferAttribute } from "../../geometry.js";
import { GeometryLoader, geometryWithVertexColors } from "./geometry-loader.js";

/** Reads PLY point clouds or triangle meshes, including mapped scalar and vector properties. */
export class PLYLoader extends GeometryLoader {
  propertyNameMapping: Record<string, string> = {};
  customPropertyMapping: Record<string, readonly string[]> = {};
  setPropertyNameMapping(mapping: Record<string, string>) {
    this.propertyNameMapping = mapping;
    return this;
  }
  setCustomPropertyNameMapping(mapping: Record<string, readonly string[]>) {
    this.customPropertyMapping = mapping;
    return this;
  }
  parse(data: ArrayBuffer | string): BufferGeometry {
    if (typeof data === "string" && data.length > DEFAULT_MAXIMUM_BYTES)
      throw new RangeError("PLY exceeds input limit.");
    const bytes =
      typeof data === "string"
        ? new TextEncoder().encode(data)
        : new Uint8Array(data);
    const mesh = createPlyLoader({
      propertyNames: this.propertyNameMapping,
      vertexProperties: this.customPropertyMapping,
    }).parse(bytes);
    const result = geometryWithVertexColors(new NativeGeometry(mesh));
    try {
      for (const [name, values] of Object.entries(mesh.properties ?? {})) {
        const size = mesh.propertySizes?.[name];
        if (
          (size !== 1 && size !== 2 && size !== 3 && size !== 4) ||
          ["position", "normal", "color", "uv"].includes(name)
        )
          throw new RangeError(
            "Expected a custom PLY property with one to four components.",
          );
        const attribute = new Float32BufferAttribute(values, size);
        result.setAttribute(name, attribute);
      }
      result.computeBoundingSphere();
      return result;
    } catch (error) {
      result.dispose();
      throw error;
    }
  }
}
