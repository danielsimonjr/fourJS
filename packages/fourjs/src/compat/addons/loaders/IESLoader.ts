import {
  createIesLoader,
  textLoader,
  type AssetManager,
  type AssetLoadOptions,
} from "@fourjs/assets";
import { encodeFloat16 } from "@fourjs/render";
import { HalfFloatType, FloatType } from "../../constants.js";
import {
  DataTexture,
  RedFormat,
  LinearFilter,
  UnsignedByteType,
  RepeatWrapping,
} from "../../texture.js";
import { ModelLoader } from "./geometry-loader.js";

/** Convert a peak-normalized LM-63 light distribution to a polar-by-azimuth intensity map. */
export class IESLoader extends ModelLoader<DataTexture> {
  type = HalfFloatType;
  setDataType(type: number) {
    if (![HalfFloatType, FloatType, UnsignedByteType].includes(type))
      throw new RangeError("Invalid IES sample type.");
    this.type = type;
    return this;
  }
  parse(text: string) {
    return this.#decode(text, this.type);
  }
  #decode(text: string, type: number) {
    const { width, height, data } = createIesLoader().parse(text);
    const samples =
      type === HalfFloatType
        ? Uint16Array.from(data, encodeFloat16)
        : type === FloatType
          ? data
          : Uint8Array.from(data, (v) => Math.round(v * 255));
    const texture = new DataTexture(samples, width, height, RedFormat, type);
    texture.magFilter = texture.minFilter = LinearFilter;
    texture.wrapT = RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
  }
  protected discard(texture: DataTexture) {
    texture.dispose();
  }
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    const { type } = this;
    return this.#decode(await assets.load(url, textLoader, options), type);
  }
}
