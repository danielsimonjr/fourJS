import type {
  DeferTexturePixels,
  ExportTexturePixels,
} from "./export-texture-pixels.js";
import { textureBlockLayouts } from "@fourjs/core";
import { resizeRgba8 } from "./resize-rgba8.js";
import { decomposeTextureAxes } from "./texture-transform-export.js";
import { isNormalizedByteFormat, expandNormalizedTexels } from "@fourjs/render";
import type { GlbSurface } from "@fourjs/geometry";
import type {
  MaterialTexture,
  StandardMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import { linearToSrgb, srgbToLinear } from "@fourjs/math";

type Slots = NonNullable<GlbSurface["textures"]>;
type TextureBinding = NonNullable<Slots["normalTexture"]>;
const filters = {
  nearest: 9728,
  linear: 9729,
  "nearest-mipmap-nearest": 9984,
  "linear-mipmap-nearest": 9985,
  "nearest-mipmap-linear": 9986,
  "linear-mipmap-linear": 9987,
};
const wraps = {
  "clamp-to-edge": 33071,
  repeat: 10497,
  "mirrored-repeat": 33648,
};
const slots = [
  ["map", "baseColorTexture"],
  ["metalRoughnessMap", "metallicRoughnessTexture"],
  ["emissiveMap", "emissiveTexture"],
  ["normalMap", "normalTexture"],
  ["occlusionMap", "occlusionTexture"],
  ["specularIntensityMap", "specularTexture"],
  ["specularColorMap", "specularColorTexture"],
  ["clearcoatMap", "clearcoatTexture"],
  ["clearcoatRoughnessMap", "clearcoatRoughnessTexture"],
  ["clearcoatNormalMap", "clearcoatNormalTexture"],
  ["transmissionMap", "transmissionTexture"],
  ["sheenColorMap", "sheenColorTexture"],
  ["sheenRoughnessMap", "sheenRoughnessTexture"],
  ["thicknessMap", "thicknessTexture"],
  ["iridescenceMap", "iridescenceTexture"],
  ["iridescenceThicknessMap", "iridescenceThicknessTexture"],
  ["anisotropyMap", "anisotropyTexture"],
  ["diffuseTransmissionMap", "diffuseTransmissionTexture"],
  ["diffuseTransmissionColorMap", "diffuseTransmissionColorTexture"],
  ["diffuseRoughnessMap", "diffuseRoughnessTexture"],
] as const;

/** glTF applies one scale to both channels; an opposite Y sign is carried by the image. */
function flipNormalGreen(x: number, y: number, flipY: boolean): boolean {
  if (Math.abs(x) !== Math.abs(y))
    throw new RangeError(
      "glTF normal texture scale requires equal X and Y magnitudes.",
    );
  return flipY === (x !== y);
}

/** Converts F(T(F(uv))) into glTF offset, scale and rotation, where F flips V. */
function transform(rows: Float32Array | null, base: number) {
  if (
    !rows ||
    !rows.subarray(base, base + 8).some((v, i) => i !== 3 && v !== 0)
  )
    return undefined;
  const a = 1 + rows[base],
    b = -rows[base + 1],
    c = -rows[base + 4],
    d = 1 + rows[base + 5];
  const { rotation, sx, sy } = decomposeTextureAxes(a, b, c, d);
  return {
    offset: [rows[base + 2] - b, 1 - rows[base + 6] - d],
    rotation,
    scale: [sx, sy],
  };
}

/** Caches the image encodings needed by this export. glTF colour slots use sRGB. */
export function materialTextureWriter(
  write?: (
    texture: MaterialTexture,
  ) => Readonly<Record<string, unknown>> | undefined,
  defer?: (
    texture: MaterialTexture,
    apply: Parameters<NonNullable<GlbSurface["deferExtensions"]>>[0],
  ) => void,
  maxTextureSize = Infinity,
  deferPixels?: DeferTexturePixels,
) {
  if (
    maxTextureSize !== Infinity &&
    (!Number.isSafeInteger(maxTextureSize) || maxTextureSize < 1)
  )
    throw new RangeError(
      "glTF maxTextureSize must be a positive integer or Infinity.",
    );
  const colorImages = new Map<MaterialTexture, ExportTexturePixels>();
  const directionImages = new Map<MaterialTexture, ExportTexturePixels>();
  const roughnessImages = new Map<MaterialTexture, ExportTexturePixels>();
  const metalnessImages = new Map<MaterialTexture, ExportTexturePixels>();
  const dataImages = new Map<MaterialTexture, ExportTexturePixels>();
  return (material: StandardMaterial | UnlitMaterial): Slots => {
    const standard = material.kind === "standard" ? material : undefined;
    const rows = standard?.textureTransformRows ?? null;
    const result: Slots = {};
    for (const [i, [native, key]] of slots.entries()) {
      const texture =
        native === "map"
          ? material.map
          : standard?.unlit
            ? null
            : standard?.[native];
      if (!texture) continue;
      const factor = native === "metalRoughnessMap" ? standard : undefined;
      const rough = factor?.roughnessMap,
        metal = factor?.metalnessMap;
      let uvSlot = i;
      if (
        metal &&
        (!rough || rough.width * rough.height === 1 || factor?.roughness === 0)
      )
        uvSlot = 20;
      if (
        rough &&
        metal &&
        rough.width * rough.height > 1 &&
        metal.width * metal.height > 1 &&
        factor &&
        factor.roughness !== 0 &&
        factor.metalness !== 0 &&
        rows &&
        rows.subarray(8, 15).some((v, k) => v !== (rows[160 + k] ?? 0))
      )
        throw new RangeError(
          "glTF requires one UV set and transform for its metallic-roughness texture.",
        );
      const { data, width, height, format } = texture;
      const convert =
        format && Object.hasOwn(textureBlockLayouts, format)
          ? deferPixels
          : undefined;
      if (
        (!convert && (!data || !isNormalizedByteFormat(format))) ||
        texture.disposed ||
        (texture.dimension ?? "2d") !== "2d" ||
        (texture.anisotropy ?? 1) > 1
      )
        throw new RangeError(
          "glTF image export requires live CPU-backed 2D R8, RG8 or RGBA8 textures and isotropic filtering.",
        );
      const color =
        native === "map" ||
        native === "emissiveMap" ||
        native === "sheenColorMap" ||
        native === "diffuseTransmissionColorMap" ||
        native === "specularColorMap";
      const flipDirection =
        (native === "anisotropyMap" && !standard?.anisotropyMapFlipY) ||
        (native === "normalMap" &&
          standard &&
          !standard.heightMapped &&
          flipNormalGreen(
            standard.normalScale,
            standard.normalScaleY,
            standard.normalMapFlipY,
          )) ||
        (native === "clearcoatNormalMap" &&
          standard &&
          flipNormalGreen(
            standard.clearcoatNormalScale,
            standard.clearcoatNormalScaleY,
            standard.clearcoatNormalMapFlipY,
          ));
      const cache =
        rough && !metal
          ? roughnessImages
          : metal && !rough
            ? metalnessImages
            : color
              ? colorImages
              : flipDirection
                ? directionImages
                : dataImages;
      const mag = texture.filter ?? "linear";
      const wrap = texture.wrap ?? "clamp-to-edge";
      if (
        native === "occlusionMap" &&
        standard &&
        (standard.occlusionStrength < 0 || standard.occlusionStrength > 1)
      )
        throw new RangeError("glTF occlusion strength must be in [0, 1].");
      const binding: Omit<TextureBinding, "image"> = {
        deferExtensions: defer && ((apply) => defer(texture, apply)),
        writeExtensions: write && (() => write(texture)),
        texCoord: rows?.[uvSlot * 8 + 3] === 1 ? 1 : undefined,
        sampler: {
          magFilter: filters[mag],
          minFilter: filters[texture.minFilter ?? mag],
          wrapS: wraps[texture.wrapS ?? wrap],
          wrapT: wraps[texture.wrapT ?? wrap],
        },
        transform: transform(rows, uvSlot * 8),
        scale:
          native === "normalMap"
            ? standard?.normalScale
            : native === "clearcoatNormalMap"
              ? standard?.clearcoatNormalScale
              : undefined,
        strength:
          native === "occlusionMap" ? standard?.occlusionStrength : undefined,
      };
      const assign = (
        { width, height, data }: ExportTexturePixels,
        format?: string,
      ) => {
        let image = cache.get(texture);
        if (!image) {
          let pixels = expandNormalizedTexels(data, format);
          if ((texture.colorSpace === "srgb") !== color) {
            const convert = color ? linearToSrgb : srgbToLinear;
            pixels = pixels.map((byte, j) =>
              j % 4 === 3 ? byte : Math.round(255 * convert(byte / 255)),
            );
          }
          if ((rough && !metal) || (metal && !rough)) {
            const missing = rough ? 2 : 1;
            pixels = pixels.map((v, k) => (k % 4 === missing ? 255 : v));
          }
          if (flipDirection)
            pixels = pixels.map((value, i) =>
              i % 4 === 1 ? 255 - value : value,
            );
          const w = Math.min(width, maxTextureSize);
          const h = Math.min(height, maxTextureSize);
          image = {
            width: w,
            height: h,
            data:
              w === width && h === height
                ? pixels
                : resizeRgba8(pixels, width, height, w, h),
          };
          cache.set(texture, image);
        }
        result[
          native === "normalMap" && standard?.heightMapped ? "bumpTexture" : key
        ] = { ...binding, image };
      };
      if (convert) convert(texture, assign);
      else assign({ width, height, data: data! }, format);
    }
    return result;
  };
}
