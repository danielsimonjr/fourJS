import {
  DEFAULT_MAXIMUM_BYTES,
  type DecodedTexels,
  type LwoImageMap,
  type LwoSurface,
} from "@fourjs/assets";
import {
  StandardMaterial,
  type StandardMaterialOptions,
  type StandardTextureSlot,
  type TextureUvTransform,
} from "@fourjs/materials";
import { Texture, type TextureWrap } from "@fourjs/render";

/** Decoded top-row-first RGBA8 images keyed by their authored LightWave paths. */
export interface LwoMaterialOptions {
  readonly images?: ReadonlyMap<string, DecodedTexels>;
  /** Aggregate allocation limit for the instance's native texture pixels. */
  readonly maximumTextureBytes?: number;
}
function wrap(code: number | undefined): TextureWrap {
  return code === 1
    ? "repeat"
    : code === 2
      ? "mirrored-repeat"
      : "clamp-to-edge";
}
/** Builds textures owned by the instance, converting row order and packing scalar channels in linear space. */
export function lwoMaterialFactory(
  options: LwoMaterialOptions,
  owned: Texture[],
) {
  let remaining = options.maximumTextureBytes ?? DEFAULT_MAXIMUM_BYTES;
  const images = options.images,
    cache = new Map<string, Texture>();
  function image(map: LwoImageMap | undefined) {
    const data = map && images?.get(map.path);
    if (
      data &&
      (!Number.isSafeInteger(data.width) ||
        data.width < 1 ||
        !Number.isSafeInteger(data.height) ||
        data.height < 1 ||
        data.data.byteLength !== data.width * data.height * 4)
    )
      throw new RangeError("Invalid decoded LightWave image dimensions.");
    return data;
  }
  return (
    source: LwoSurface | undefined,
    color: readonly [number, number, number],
  ) => {
    if (!source) return new StandardMaterial({ baseColor: [...color, 1] });
    const transforms: Partial<Record<StandardTextureSlot, TextureUvTransform>> =
      {};
    function bind(
      slot: StandardTextureSlot,
      primary: LwoImageMap | undefined,
      metallic?: LwoImageMap,
    ) {
      const a = image(primary),
        b = image(metallic),
        binding = a ? primary : metallic;
      if (!binding || (!a && !b)) return undefined;
      const set = source!.uvMaps.indexOf(binding.uvMap ?? "");
      if (set > 1)
        throw new RangeError(
          "A LightWave material requires more than two UV sets.",
        );
      if (
        a &&
        b &&
        primary &&
        metallic &&
        (primary.uvMap !== metallic.uvMap ||
          wrap(primary.wrapS) !== wrap(metallic.wrapS) ||
          wrap(primary.wrapT) !== wrap(metallic.wrapT))
      )
        throw new RangeError(
          "Packed LightWave roughness and metallic images must share UVs and wrapping.",
        );
      transforms[slot] = { texCoord: set === 1 ? 1 : 0 };
      const srgb =
        slot === "map" || slot === "emissiveMap" || slot === "specularColorMap";
      const packed = slot === "metalRoughnessMap";
      const key = JSON.stringify([
        primary?.path,
        metallic?.path,
        srgb,
        packed,
        wrap(binding.wrapS),
        wrap(binding.wrapT),
      ]);
      const old = cache.get(key);
      if (old) return old;
      const width = Math.max(a?.width ?? 0, b?.width ?? 0),
        height = Math.max(a?.height ?? 0, b?.height ?? 0),
        length = width * height * 4;
      if (!Number.isSafeInteger(length) || length > remaining)
        throw new RangeError(
          "LightWave texture allocation exceeds maximumTextureBytes.",
        );
      remaining -= length;
      const data = new Uint8Array(length);
      if (!packed) {
        const src = a!,
          stride = width * 4;
        for (let y = 0; y < height; y++) {
          const i = (height - y - 1) * stride;
          data.set(src.data.subarray(i, i + stride), y * stride);
        }
      } else {
        const offset = (im: DecodedTexels, x: number, y: number) =>
          4 *
          ((im.height - 1 - Math.floor(((y + 0.5) * im.height) / height)) *
            im.width +
            Math.floor(((x + 0.5) * im.width) / width));
        data.fill(255);
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const i = 4 * (y * width + x);
            if (a) data[i + 1] = a.data[offset(a, x, y) + 1];
            if (b) data[i + 2] = b.data[offset(b, x, y) + 2];
          }
      }
      const texture = new Texture({
        width,
        height,
        data,
        wrapS: wrap(binding.wrapS),
        wrapT: wrap(binding.wrapT),
        colorSpace: srgb ? "srgb" : "linear",
        role: srgb ? "color" : "data",
      });
      cache.set(key, texture);
      owned.push(texture);
      return texture;
    }
    const maps = source.maps,
      map = bind("map", maps.get("Color")),
      normal = maps.get("Normal"),
      bump = maps.get("Bump"),
      rough = maps.get("Roughness"),
      metal = maps.get("Metallic");
    const normalMap = bind("normalMap", normal ?? bump);
    const rgb = map ? ([1, 1, 1] as const) : color;
    const props: StandardMaterialOptions = {
      baseColor: [...rgb, source.opacity],
      side: source.side,
      transparent: source.opacity < 1,
      metalness: image(metal) ? 1 : source.metalness,
      roughness: image(rough) ? 1 : source.roughness,
      emissive: source.emissive,
      clearcoat: source.clearcoat,
      clearcoatRoughness: source.clearcoatRoughness,
      map,
      normalMap,
      heightMapped: !!normalMap && !normal,
      normalScale: normal ? 1 : source.bumpScale,
      metalRoughnessMap: bind("metalRoughnessMap", rough, metal),
      emissiveMap: bind(
        "emissiveMap",
        maps.get("Luminous") ?? maps.get("Luminous Color"),
      ),
      specularColorMap: bind("specularColorMap", maps.get("Specular")),
      textureTransforms: transforms,
    };
    return new StandardMaterial(props);
  };
}
