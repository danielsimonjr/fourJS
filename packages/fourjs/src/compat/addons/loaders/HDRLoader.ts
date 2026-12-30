import { createRgbeLoader } from "@fourjs/assets";
import { RadianceLoader, radianceStorage } from "./numeric-texture.js";

/** Decode Radiance RGBE with its recorded gamma and exposure metadata. */
export class HDRLoader extends RadianceLoader {
  protected override parserForRequest() {
    const { type } = this;
    return (buffer: ArrayBuffer) => this.#decode(buffer, type);
  }
  override parse(buffer: ArrayBuffer) {
    return this.#decode(buffer, this.type);
  }
  #decode(buffer: ArrayBuffer, type: number) {
    const image = createRgbeLoader({
      sampleType: radianceStorage(type),
    }).parse(buffer);
    return { ...image, ...this.settings(type) };
  }
}
