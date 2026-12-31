import {
  binaryLoader,
  createDdsBlockLoader,
  createKtx1BlockLoader,
  type BlockTextureAsset,
} from "@fourjs/assets";
import { textureBlockLayouts } from "@fourjs/core";
import { DEFAULT_RASTER_MAXIMUM_BYTES } from "@fourjs/render";
import {
  CompressedTexture,
  CompressedCubeTexture,
} from "./compressed-texture.js";
import {
  RGB_PVRTC_4BPPV1_Format,
  RGBA_PVRTC_2BPPV1_Format,
} from "./constants.js";
import { reportLoadFailure } from "./console.js";
import { Loader } from "./file-loader.js";
import { TextureUtils } from "./texture-utils.js";
import {
  LinearFilter,
  SRGBColorSpace,
  UnsignedByteType,
  type BlockFace,
  type BlockMip,
} from "./texture.js";

type Progress = Parameters<Loader["load"]>[2];
/** Face-major byte levels returned by a file-specific decoder. */
export interface DecodedBlocks {
  width: number;
  height: number;
  format: number;
  mipmaps: BlockMip[];
  mipmapCount: number;
  isCubemap?: boolean;
  colorSpace?: string;
  uvTransform?: {
    repeat: readonly [number, number];
    offset: readonly [number, number];
  };
}

/** Reorder native level-major views without copying the compressed bytes. */
export function decodedBlocks(
  asset: BlockTextureAsset & Pick<DecodedBlocks, "uvTransform">,
): DecodedBlocks {
  const { dimension, levels, width, height, colorSpace, format, uvTransform } =
    asset;
  const count = dimension === "cube" ? 6 : 1;
  const mipmaps: BlockMip[] = [];
  for (let face = 0; face < count; face++) {
    levels.forEach((data, i) => {
      const stride = data.byteLength / count;
      mipmaps.push({
        width: Math.max(1, Math.floor(width / 2 ** i)),
        height: Math.max(1, Math.floor(height / 2 ** i)),
        data: data.subarray(face * stride, (face + 1) * stride),
      });
    });
  }
  return {
    width,
    height,
    mipmaps,
    format: textureBlockLayouts[format]![3],
    mipmapCount: levels.length,
    isCubemap: count === 6,
    colorSpace: colorSpace === "srgb" ? SRGBColorSpace : "",
    ...(uvTransform && { uvTransform }),
  };
}

function assemble(decoded: DecodedBlocks[]) {
  const {
    width,
    height,
    format,
    mipmapCount,
    uvTransform,
    colorSpace,
    isCubemap,
  } = decoded[0];
  const cube = decoded.length === 6 || isCubemap;
  const faces: BlockFace[] = [];
  for (const item of decoded) {
    if (
      item.width !== width ||
      item.height !== height ||
      item.format !== format ||
      item.mipmapCount !== mipmapCount ||
      item.colorSpace !== colorSpace ||
      (decoded.length > 1 && item.isCubemap) ||
      item.mipmaps.length !== (item.isCubemap ? 6 : 1) * mipmapCount ||
      !Number.isSafeInteger(mipmapCount) ||
      mipmapCount < 1 ||
      mipmapCount > 32
    )
      throw new RangeError(
        "Inconsistent compressed texture faces or mip counts.",
      );
    if (cube) {
      for (let i = 0; i < item.mipmaps.length; i += mipmapCount)
        faces.push({
          width,
          height,
          mipmaps: item.mipmaps.slice(i, i + mipmapCount),
        });
    }
  }
  const candidate = cube
    ? new CompressedCubeTexture(faces, format)
    : new CompressedTexture(decoded[0].mipmaps, width, height, format);
  if (mipmapCount === 1) candidate.minFilter = LinearFilter;
  if (colorSpace !== undefined) candidate.colorSpace = colorSpace;
  if (uvTransform && !cube) {
    candidate.repeat.set(...uvTransform.repeat);
    candidate.offset.set(...uvTransform.offset);
  }
  if (format >= RGB_PVRTC_4BPPV1_Format && format <= RGBA_PVRTC_2BPPV1_Format) {
    const chains = cube ? faces.map((f) => f.mipmaps) : [decoded[0].mipmaps];
    for (const chain of chains) {
      for (let i = 0; i < mipmapCount; i++) {
        const w = Math.max(1, Math.floor(width / 2 ** i));
        const h = Math.max(1, Math.floor(height / 2 ** i));
        const expected = TextureUtils.getByteLength(
          w,
          h,
          format,
          UnsignedByteType,
        );
        const entry = chain[i];
        if (
          entry?.width !== w ||
          entry.height !== h ||
          !(entry.data instanceof Uint8Array) ||
          entry.data.byteLength !== expected
        )
          throw new RangeError(`Malformed PVRTC mip level ${i}.`);
      }
    }
  } else {
    candidate.validate();
  }
  return candidate;
}

/** Load one DDS or KTX 1 container, or six 2D face URLs in cube order. */
export class CompressedTextureLoader extends Loader<CompressedTexture> {
  /** Subclasses can decode additional block containers using the same transport. */
  parse(buffer: ArrayBuffer, loadMipmaps = true): DecodedBlocks {
    const options = {
      mipmaps: loadMipmaps,
      maximumBytes: DEFAULT_RASTER_MAXIMUM_BYTES,
    };
    const parser =
      new Uint8Array(buffer)[0] === 0xab
        ? createKtx1BlockLoader(options)
        : createDdsBlockLoader(options);
    return decodedBlocks(parser.parse(buffer));
  }
  override load(
    url: string | readonly string[],
    onLoad?: (texture: CompressedTexture) => void,
    onProgress?: Progress,
    onError: (error: unknown) => void = reportLoadFailure,
  ): CompressedTexture {
    const single = typeof url === "string";
    const urls = single ? [url] : Array.from(url);
    if (
      (!single && urls.length !== 6) ||
      urls.some((path) => typeof path !== "string" || !path)
    )
      throw new TypeError("Supply a container URL or six face URLs.");
    const target = single
      ? new CompressedTexture()
      : new CompressedCubeTexture();
    const decoded: DecodedBlocks[] = [];
    let failed = false,
      remaining = urls.length,
      total = 0;
    const fail = (error: unknown) => {
      if (failed) return;
      failed = true;
      decoded.length = 0;
      onError(error);
    };
    for (const [index, path] of urls.entries()) {
      void this.request(
        path,
        () => {
          if (failed || --remaining) return;
          const complete = assemble(decoded);
          target.image = complete.image;
          target.mipmaps = complete.mipmaps;
          target.format = complete.format;
          target.mapping = complete.mapping;
          target.colorSpace = complete.colorSpace;
          if (complete.minFilter === LinearFilter)
            target.minFilter = LinearFilter;
          if (decoded[0].uvTransform && !complete.isCubeTexture) {
            target.repeat.copy(complete.repeat);
            target.offset.copy(complete.offset);
          }
          target.needsUpdate = true;
          onLoad?.(target);
        },
        onProgress,
        fail,
        async (resolved, assets, options) => {
          const buffer = await assets.load(resolved, binaryLoader, options);
          if (!failed) {
            total += buffer.byteLength;
            if (total > DEFAULT_RASTER_MAXIMUM_BYTES)
              throw new RangeError("Compressed files exceed 64 MiB.");
            decoded[index] = this.parse(buffer, true);
          }
          return target;
        },
      );
    }
    return target;
  }
  override loadAsync(url: string | readonly string[], onProgress?: Progress) {
    return new Promise<CompressedTexture>((resolve, reject) => {
      this.load(url, resolve, onProgress, reject);
    });
  }
}
