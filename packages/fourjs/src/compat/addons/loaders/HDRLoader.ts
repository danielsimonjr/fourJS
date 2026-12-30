import { createRgbeLoader } from "@fourjs/assets";
import { RadianceLoader, radianceStorage } from "./numeric-texture.js";

/** Decode Radiance RGBE with its recorded gamma and exposure metadata. */
export class HDRLoader extends RadianceLoader {
  override parse(buffer: ArrayBuffer) {
    const image = createRgbeLoader({
      sampleType: radianceStorage(this.type),
    }).parse(buffer);
    return { ...image, ...this.settings(this.type) };
  }
}
