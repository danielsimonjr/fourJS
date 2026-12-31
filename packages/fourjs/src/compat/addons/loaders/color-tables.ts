import {
  textLoader,
  type AssetManager,
  type AssetLoadOptions,
  type CubeLut,
} from "@fourjs/assets";
import { DEFAULT_RASTER_MAXIMUM_BYTES } from "@fourjs/render";
import { FloatType } from "../../constants.js";
import { Vector3 } from "../../math.js";
import {
  Data3DTexture,
  LinearFilter,
  UnsignedByteType,
} from "../../texture.js";
import { ModelLoader } from "./geometry-loader.js";

/** A linear-filtered color table stored in red-fastest order. */
export function volume(size: number, data: Uint8Array | Float32Array) {
  const texture = new Data3DTexture(data, size, size, size);
  texture.type = data instanceof Float32Array ? FloatType : UnsignedByteType;
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return { size, texture3D: texture };
}

type Table = ReturnType<typeof volume> & {
  title: string | null;
  domainMin: Vector3;
  domainMax: Vector3;
};

/** Shared text loader for color grading tables with a checked cubic allocation. */
export abstract class ColorTableLoader extends ModelLoader<Table> {
  type = UnsignedByteType;
  setType(type: number) {
    if (type !== UnsignedByteType && type !== FloatType)
      throw new RangeError(
        "Expected UnsignedByteType or FloatType for a color table.",
      );
    this.type = type;
    return this;
  }
  protected abstract read(text: string, limit: number): CubeLut;
  parse(text: string) {
    return this.#decode(text, this.type);
  }
  #decode(text: string, type: number) {
    if (text.length > DEFAULT_RASTER_MAXIMUM_BYTES)
      throw new RangeError("LUT input exceeds the text limit.");
    const floating = type === FloatType;
    const { size, title, domainMin, domainMax, rgb } = this.read(
      text,
      Math.floor((DEFAULT_RASTER_MAXIMUM_BYTES * 3) / 4),
    );
    const data = floating
      ? new Float32Array(size ** 3 * 4)
      : new Uint8Array(size ** 3 * 4);
    for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
      for (let c = 0; c < 3; c++) {
        const value = rgb[i + c];
        if (!Number.isFinite(value))
          throw new RangeError("Expected finite LUT values.");
        data[j + c] = floating
          ? value
          : Math.round(Math.max(0, Math.min(1, value)) * 255);
      }
      data[j + 3] = floating ? 1 : 255;
    }
    return {
      ...volume(size, data),
      title: title ?? null,
      domainMin: new Vector3(...domainMin),
      domainMax: new Vector3(...domainMax),
    };
  }
  protected discard(table: Table) {
    table.texture3D.dispose();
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
