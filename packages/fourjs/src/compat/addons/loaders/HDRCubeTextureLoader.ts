import {
  binaryLoader,
  createRgbeLoader,
  DEFAULT_MAXIMUM_DECODED_BYTES,
} from "@fourjs/assets";
import {
  CubeTexture,
  LinearFilter,
  LinearSRGBColorSpace,
} from "../../texture.js";
import { Loader } from "../../file-loader.js";
import { reportLoadFailure } from "../../console.js";
import { HalfFloatType } from "../../constants.js";
import { radianceStorage } from "./numeric-texture.js";

type Progress = Parameters<Loader["load"]>[2];

/** Publish a complete radiance cube after validating all six square faces. */
export class HDRCubeTextureLoader extends Loader<CubeTexture> {
  type = HalfFloatType;
  setDataType(type: number) {
    radianceStorage(type);
    this.type = type;
    return this;
  }
  override load(
    urls: string | readonly string[],
    onLoad?: (texture: CubeTexture) => void,
    onProgress?: Progress,
    onError: (error: unknown) => void = reportLoadFailure,
  ) {
    if (
      !Array.isArray(urls) ||
      urls.length !== 6 ||
      !Array.from(urls).every((url) => typeof url === "string" && url.length)
    )
      throw new RangeError("Expected six radiance URLs.");
    const decoder = createRgbeLoader({
      sampleType: radianceStorage(this.type),
      maximumDecodedBytes: Math.floor(DEFAULT_MAXIMUM_DECODED_BYTES / 6),
    });
    const cube = new CubeTexture();
    cube.type = this.type;
    cube.colorSpace = LinearSRGBColorSpace;
    cube.generateMipmaps = false;
    cube.minFilter = LinearFilter;
    const images: ReturnType<typeof decoder.parse>[] = [];
    let pending = 6,
      failed = false,
      edge = 0;
    const fail = (error: unknown) => {
      if (failed) return;
      failed = true;
      images.length = 0;
      onError(error);
    };
    const ready = () => {
      if (failed || --pending) return;
      if (cube.disposed) throw new Error("Cannot populate a disposed cube.");
      cube.images = images;
      cube.needsUpdate = true;
      onLoad?.(cube);
    };
    const paths: readonly string[] = urls;
    for (const [i, url] of paths.entries()) {
      void this.request(
        url,
        ready,
        onProgress,
        fail,
        async (path, assets, options) => {
          const buffer = await assets.load(path, binaryLoader, options);
          if (!failed) {
            const image = decoder.parse(buffer);
            edge ||= image.width;
            if (image.width !== edge || image.height !== edge)
              throw new RangeError("Expected matching square radiance faces.");
            images[i] = image;
          }
          return cube;
        },
      );
    }
    return cube;
  }
  override loadAsync(
    urls: string | readonly string[],
    onProgress?: Progress,
  ): Promise<CubeTexture> {
    return new Promise((resolve, reject) =>
      this.load(urls, resolve, onProgress, reject),
    );
  }
}
