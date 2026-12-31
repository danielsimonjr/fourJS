import {
  createVtkLoader,
  DEFAULT_MAXIMUM_BYTES,
  type VtkAsset,
  type AssetManager,
  type AssetLoadOptions,
} from "@fourjs/assets";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import type { BufferGeometry } from "../../geometry.js";
import { GeometryLoader, geometryWithVertexColors } from "./geometry-loader.js";

type Source = ArrayBuffer | Uint8Array<ArrayBuffer> | string;
function bytes(data: Source) {
  if (typeof data !== "string") return data;
  if (data.length > DEFAULT_MAXIMUM_BYTES)
    throw new RangeError("VTK exceeds input limit.");
  return new TextEncoder().encode(data);
}
function surface(asset: VtkAsset) {
  if (asset.primitives && asset.primitives.length > 1)
    throw new RangeError(
      "Mixed VTK topologies require createVtkLoader() and separate draws.",
    );
  return geometryWithVertexColors(new NativeGeometry(asset));
}

/** Decode legacy VTK, XML PolyData and single-topology unstructured grids. */
export class VTKLoader extends GeometryLoader {
  parse(data: Source): BufferGeometry {
    return surface(createVtkLoader().parseSync(bytes(data)));
  }
  /** Stream decompression for large XML data sets. */
  async parseAsync(data: Source): Promise<BufferGeometry> {
    return surface(await createVtkLoader().parse(bytes(data)));
  }
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    return surface(await assets.load(url, createVtkLoader(), options));
  }
}
