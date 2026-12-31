import {
  COPY_EFFECT,
  ColorLutEffect,
  type ColorLutSource,
} from "@fourjs/render";
import type { Data3DTexture, DataTexture } from "../../texture.js";
import {
  Pass,
  destination,
  drawEffect,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

/** Supported 3D or 2D strip LUT textures for `LUTPass`. */
export type LUTPassTexture = Data3DTexture | DataTexture | null;

/** Constructor options for `LUTPass`. */
export interface LUTPassOptions {
  readonly lut?: LUTPassTexture;
  readonly intensity?: number;
}

function extractLutSource(
  texture: NonNullable<LUTPassTexture>,
): ColorLutSource {
  const image = texture.image as {
    data?: Uint8Array | Uint8ClampedArray | Float32Array;
    width?: number;
    height?: number;
    depth?: number;
  };
  const data = image?.data;
  const width = image?.width ?? 0;
  const height = image?.height ?? 0;
  const depth = image?.depth ?? 1;
  if (!data || width < 2 || height < 2) {
    throw new RangeError(
      "LUTPass requires a live Data3DTexture or 2D strip DataTexture with at least 2 samples per axis.",
    );
  }
  const is3D = depth > 1;
  const size = is3D
    ? width
    : width === height * height
      ? height
      : height === width * width
        ? width
        : 0;
  if (size < 2 || (is3D && (height !== size || depth !== size))) {
    throw new RangeError(
      "LUTPass requires a cubic 3D texture or square-slice 2D strip texture.",
    );
  }
  const expectedRgba = 4 * size ** 3;
  if (data.length < expectedRgba) {
    throw new RangeError(
      "LUTPass texture data does not match the cubic lattice.",
    );
  }
  if (data instanceof Float32Array) {
    const rgb = new Float32Array(3 * size ** 3);
    if (is3D || height === size * size) {
      for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
        rgb[i] = data[j];
        rgb[i + 1] = data[j + 1];
        rgb[i + 2] = data[j + 2];
      }
    } else {
      // Horizontal 2D strip: width = size * size, height = size.
      for (let z = 0; z < size; z++) {
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const src = (y * width + z * size + x) * 4;
            const dst = ((z * size + y) * size + x) * 3;
            rgb[dst] = data[src];
            rgb[dst + 1] = data[src + 1];
            rgb[dst + 2] = data[src + 2];
          }
        }
      }
    }
    return { size, rgb, domainMin: [0, 0, 0], domainMax: [1, 1, 1] };
  }
  let packed: Uint8Array;
  if (is3D || height === size * size) {
    packed =
      data instanceof Uint8Array
        ? data.subarray(0, expectedRgba)
        : new Uint8Array(data.buffer, data.byteOffset, expectedRgba);
  } else {
    packed = new Uint8Array(expectedRgba);
    for (let z = 0; z < size; z++) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const src = (y * width + z * size + x) * 4;
          const dst = ((z * size + y) * size + x) * 4;
          packed[dst] = data[src];
          packed[dst + 1] = data[src + 1];
          packed[dst + 2] = data[src + 2];
          packed[dst + 3] = data[src + 3];
        }
      }
    }
  }
  return {
    dimension: "3d",
    width: size,
    height: size,
    depth: size,
    data: packed,
  };
}

/** 3D color look-up table grading pass backed by native `@fourjs/render` `ColorLutEffect`. */
export class LUTPass extends Pass {
  #lut: LUTPassTexture = null;
  #intensity = 1;
  #effect?: ColorLutEffect;

  constructor(options: LUTPassOptions = {}) {
    super();
    if (options.intensity !== undefined) this.intensity = options.intensity;
    if (options.lut !== undefined) this.lut = options.lut;
  }

  /** Blend factor in `[0, 1]`. Zero leaves the input unchanged. */
  get intensity(): number {
    return this.#intensity;
  }
  set intensity(value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError("LUTPass intensity must be in [0, 1].");
    }
    this.#intensity = value;
    if (this.#effect) this.#effect.intensity = value;
  }

  /** Active 3D or 2D-strip LUT texture, or `null` to bypass grading. */
  get lut(): LUTPassTexture {
    return this.#lut;
  }
  set lut(value: LUTPassTexture) {
    this.#effect?.dispose();
    this.#effect = undefined;
    this.#lut = value;
    if (value) {
      this.#effect = new ColorLutEffect(
        extractLutSource(value),
        this.#intensity,
      );
    }
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    const target = destination(this, writeBuffer);
    if (!this.#effect || this.#intensity === 0) {
      drawEffect(renderer, readBuffer, target, COPY_EFFECT);
      return;
    }
    this.#effect.intensity = this.#intensity;
    drawEffect(renderer, readBuffer, target, this.#effect);
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#effect?.dispose();
    this.#effect = undefined;
    this.#lut = null;
    super.dispose();
  }
}
