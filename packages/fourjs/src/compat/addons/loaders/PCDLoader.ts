import {
  createPcdLoader,
  DEFAULT_MAXIMUM_BYTES,
  type PcdAsset,
  type AssetManager,
  type AssetLoadOptions,
} from "@fourjs/assets";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { BufferAttribute } from "../../geometry.js";
import { PointsMaterial } from "../../primitive-materials.js";
import { Points } from "../../primitives.js";
import { ModelLoader, geometryWithVertexColors } from "./geometry-loader.js";

function points(data: PcdAsset) {
  const native = new NativeGeometry(data);
  const geometry = geometryWithVertexColors(native);
  const alpha = geometry.getAttribute("color")?.itemSize === 4;
  let material: PointsMaterial | undefined;
  try {
    if (data.intensity)
      geometry.setAttribute(
        "intensity",
        new BufferAttribute(data.intensity, 1),
      );
    if (data.labels)
      geometry.setAttribute("label", new BufferAttribute(data.labels, 1));
    geometry.userData = { width: data.width, height: data.height };
    geometry.computeBoundingSphere();
    material = new PointsMaterial({
      size: 0.005,
      vertexColors: !!data.colors,
      transparent: alpha,
    });
    return new Points(geometry, material);
  } catch (error) {
    geometry.dispose();
    material?.dispose();
    throw error;
  }
}

/** Decode organized or unorganized PCD points, including LZF field-major
 * binary streams. The caller owns the points, their geometry and material.
 */
export class PCDLoader extends ModelLoader<Points> {
  /** Byte order of binary field values. The compressed sizes are always little-endian. */
  littleEndian = true;

  parse(data: ArrayBuffer | Uint8Array<ArrayBuffer> | string): Points {
    if (typeof data === "string") {
      if (data.length > DEFAULT_MAXIMUM_BYTES)
        throw new RangeError("PCD exceeds input limit.");
      data = new TextEncoder().encode(data);
    }
    return points(
      createPcdLoader({ littleEndian: this.littleEndian }).parse(data),
    );
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    return points(
      await assets.load(
        url,
        createPcdLoader({ littleEndian: this.littleEndian }),
        options,
      ),
    );
  }

  protected discard(model: Points) {
    model.dispose();
    model.geometry.dispose();
    model.material.dispose();
  }
}
