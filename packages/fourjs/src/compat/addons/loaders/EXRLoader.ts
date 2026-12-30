import { createExrLoader } from "@fourjs/assets";
import { RedFormat, RGFormat, RGBAFormat } from "../../texture.js";
import { RadianceLoader, radianceStorage } from "./numeric-texture.js";

/** Decode a selected OpenEXR image part with bounded asynchronous decompression. */
export class EXRLoader extends RadianceLoader {
  outputFormat = RGBAFormat;
  part = 0;
  setOutputFormat(format: number) {
    if (![RedFormat, RGFormat, RGBAFormat].includes(format))
      throw new RangeError("Expected RedFormat, RGFormat or RGBAFormat.");
    this.outputFormat = format;
    return this;
  }
  setPart(part: number) {
    if (!Number.isSafeInteger(part) || part < 0)
      throw new RangeError("Expected a nonnegative part index.");
    this.part = part;
    return this;
  }
  protected override parserForRequest() {
    const { type, part, outputFormat } = this;
    return (buffer: ArrayBuffer) =>
      this.#decode(buffer, type, part, outputFormat);
  }
  override parse(buffer: ArrayBuffer) {
    return this.#decode(buffer, this.type, this.part, this.outputFormat);
  }
  async #decode(
    buffer: ArrayBuffer,
    type: number,
    part: number,
    outputFormat: number,
  ) {
    const image = await createExrLoader({
      part,
      sampleType: radianceStorage(type),
      outputFormat:
        outputFormat === RedFormat
          ? "r"
          : outputFormat === RGFormat
            ? "rg"
            : "rgba",
    }).parse(buffer);
    const format =
      image.channels === 1
        ? RedFormat
        : image.channels === 2
          ? RGFormat
          : RGBAFormat;
    return { ...image, ...this.settings(type, format) };
  }
}
