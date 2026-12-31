import { DataTextureLoader } from "../../image-loaders.js";
import { FloatType, HalfFloatType } from "../../constants.js";
import {
  LinearFilter,
  LinearSRGBColorSpace,
  RGBAFormat,
} from "../../texture.js";

/** Resolve the numeric pixel storage before requesting a decoder. */
export function radianceStorage(type: number) {
  if (type === FloatType) return "float";
  if (type === HalfFloatType) return "half";
  throw new RangeError("Choose HalfFloatType or FloatType for radiance.");
}

/** Shared precision and sampling defaults for bottom-first linear images. */
export abstract class RadianceLoader extends DataTextureLoader {
  type = HalfFloatType;
  setDataType(type: number) {
    radianceStorage(type);
    this.type = type;
    return this;
  }
  protected settings(type: number, format = RGBAFormat) {
    return {
      type,
      format,
      magFilter: LinearFilter,
      minFilter: LinearFilter,
      colorSpace: LinearSRGBColorSpace,
      flipY: false,
      generateMipmaps: false,
    };
  }
}
