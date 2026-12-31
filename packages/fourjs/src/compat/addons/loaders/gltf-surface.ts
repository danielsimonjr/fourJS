import type { GltfMaterialRecord } from "@fourjs/assets";
import {
  registerExtendedTextureFormats,
  textureBlockLayouts,
  type TextureBlockFormat,
} from "@fourjs/core";
import {
  STANDARD_TEXTURE_SLOTS,
  type StandardMaterial,
} from "@fourjs/materials";
import { Texture as NativeTexture } from "@fourjs/render";
import { filters, wraps } from "../../../three-texture-sampling.js";
import {
  Color,
  DoubleSide,
  FrontSide,
  MeshBasicMaterial,
} from "../../basic.js";
import { CompressedTexture } from "../../compressed-texture.js";
import {
  LineBasicMaterial,
  PointsMaterial,
} from "../../primitive-materials.js";
import { MeshPhysicalMaterial, MeshStandardMaterial } from "../../standard.js";
import {
  DataTexture,
  NearestFilter,
  RepeatWrapping,
  SRGBColorSpace,
  type BlockMip,
} from "../../texture.js";

/** Loaded 2D texture resource owned by a compatibility glTF document. */
export type GltfCompatTexture = DataTexture | CompressedTexture;

/** Map object extras without interpreting user-selected property names as methods. */
export function gltfExtras(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? { ...value }
    : {};
}

function pixels(source: NativeTexture): GltfCompatTexture {
  const {
    width,
    height,
    data,
    levels,
    format,
    wrap,
    wrapT,
    filter,
    minFilter,
    mipmaps,
    colorSpace,
  } = source.source;
  const horizontal = wrap ?? "repeat";
  const magnify = filter ?? "linear";
  let texture: GltfCompatTexture;
  if (levels && levels.length > 0 && format && format !== "rgba8unorm") {
    registerExtendedTextureFormats();
    const layout = textureBlockLayouts[format as TextureBlockFormat];
    if (!layout)
      throw new RangeError(`Unsupported compressed glTF format: ${format}`);
    const blockMips: BlockMip[] = levels.map((bytes, i) => ({
      width: Math.max(1, width >> i),
      height: Math.max(1, height >> i),
      data: bytes,
    }));
    texture = new CompressedTexture(blockMips, width, height, layout[3]);
    texture.generateMipmaps = false;
  } else {
    texture = new DataTexture(data, width, height);
    texture.generateMipmaps = !!mipmaps;
  }
  texture.wrapS = RepeatWrapping + wraps.indexOf(horizontal);
  texture.wrapT = RepeatWrapping + wraps.indexOf(wrapT ?? horizontal);
  texture.magFilter = NearestFilter + filters.indexOf(magnify);
  texture.minFilter = NearestFilter + filters.indexOf(minFilter ?? magnify);
  if (colorSpace === "srgb") texture.colorSpace = SRGBColorSpace;
  return texture;
}

const rgb = ([r, g, b]: readonly number[]) => new Color(r, g, b);

/** Keep the loaded image bytes and material state alive after the native asset manager releases its cache. */
export function gltfSurface(
  source: StandardMaterial,
  record: GltfMaterialRecord | undefined,
  textures: Set<GltfCompatTexture>,
  mode: "triangles" | "lines" | "points",
  vertexColors: boolean,
) {
  const images = new Map<string, GltfCompatTexture>();
  for (const [i, slot] of STANDARD_TEXTURE_SLOTS.entries()) {
    const bound = source[slot];
    if (!(bound instanceof NativeTexture)) continue;
    const texture = pixels(bound);
    images.set(slot, texture);
    textures.add(texture);
    const rows = source.textureTransformRows;
    if (rows) {
      const k = i * 8;
      texture.channel = rows[k + 3];
      texture.matrixAutoUpdate = false;
      texture.matrix.set(
        1 + rows[k],
        rows[k + 1],
        rows[k + 2],
        rows[k + 4],
        1 + rows[k + 5],
        rows[k + 6],
        0,
        0,
        1,
      );
    }
  }
  const common = {
    name: record?.name,
    userData: gltfExtras(record?.extras),
    color: rgb(source.baseColor),
    opacity: source.baseColor[3],
    side: source.side === "double" ? DoubleSide : FrontSide,
    transparent: source.transparent,
    depthWrite: !source.transparent,
    vertexColors,
    map: images.get("map"),
  } as const;
  if (mode === "points") {
    // glTF specifies points, but no screen footprint or attenuation.
    return new PointsMaterial({
      ...common,
      size: 1,
      sizeAttenuation: false,
      alphaTest: source.alphaCutoff ?? 0,
    });
  }
  if (mode === "lines") return new LineBasicMaterial(common);
  if (
    source.unlit &&
    source.alphaCutoff === null &&
    !source.textureTransformRows
  )
    return new MeshBasicMaterial(common);
  const options = {
    ...common,
    emissive: rgb(source.emissive),
    roughness: source.roughness,
    metalness: source.metalness,
    flatShading: source.flatShading,
    alphaTest: source.alphaCutoff ?? 0,
  };
  const physical =
    record &&
    (record.clearcoat !== undefined ||
      record.transmission !== undefined ||
      record.ior !== undefined ||
      record.specularIntensity !== undefined ||
      record.specularColor ||
      record.iridescence !== undefined ||
      record.anisotropy !== undefined ||
      record.sheenColor ||
      record.diffuseTransmission !== undefined ||
      record.diffuseRoughness !== undefined ||
      record.thickness !== undefined);
  const surface = physical
    ? new MeshPhysicalMaterial({
        ...options,
        clearcoat: source.clearcoat,
        clearcoatRoughness: source.clearcoatRoughness,
        transmission: source.transmission,
        ior: source.ior,
        thickness: source.thickness,
        attenuationDistance: source.attenuationDistance,
        attenuationColor: rgb(source.attenuationColor),
        specularIntensity: source.specularIntensity,
        specularColor: rgb(source.specularColor),
        anisotropy: source.anisotropy,
        anisotropyRotation: source.anisotropyRotation,
        iridescence: source.iridescence,
        iridescenceIOR: source.iridescenceIOR,
        diffuseRoughness: source.diffuseRoughness,
        dispersion: source.dispersion,
        sheenColor: rgb(source.sheenColor),
        sheen: record.sheenColor ? 1 : 0,
        sheenRoughness: source.sheenRoughness,
      })
    : new MeshStandardMaterial(options);
  const target = surface.native;
  target.unlit = source.unlit;
  target.normalScale = source.normalScale;
  target.normalMapFlipY = source.normalMapFlipY;
  target.normalScaleY = source.normalScaleY;
  target.heightMapped = source.heightMapped;
  target.iridescenceThicknessRange = source.iridescenceThicknessRange;
  target.clearcoatNormalScale = source.clearcoatNormalScale;
  target.clearcoatNormalMapFlipY = source.clearcoatNormalMapFlipY;
  target.diffuseTransmission = source.diffuseTransmission;
  target.setDiffuseTransmissionColor(...source.diffuseTransmissionColor);
  target.occlusionStrength = source.occlusionStrength;
  for (const slot of STANDARD_TEXTURE_SLOTS) {
    const map = images.get(slot);
    if (!map) continue;
    if (slot !== "map") target[slot] = map.native;
    if (source.textureTransformRows)
      target.setTextureTransform(slot, {
        matrix: map.matrix,
        texCoord: map.channel === 1 ? 1 : 0,
      });
  }
  return surface;
}
