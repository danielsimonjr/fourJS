import {
  createTextureDecoder,
  type TextureLoaderOptions,
  type TextureAsset,
  type UsdAsset,
  type UsdPrim,
  type UsdValue,
} from "@fourjs/assets";
import { linearToSrgb, srgbToLinear } from "@fourjs/math";
import type {
  StandardMaterial,
  StandardTextureSlot,
  TextureUvTransform,
} from "@fourjs/materials";
import { Texture } from "@fourjs/render";
import { instantiateUsd, type UsdInstance } from "./usd.js";
import { usdNumbers } from "./usd-geometry.js";

/** Image decoding and optional standalone asset resolution for a USD scene. */
export interface UsdImageOptions extends TextureLoaderOptions {
  /** Resolves a standalone layer's relative image reference. */
  readExternalImage?: (path: string, layer: string) => Promise<Uint8Array>;
}

const input = (p: UsdPrim | undefined, k: string) =>
  p?.properties.get("inputs:" + k)?.value;
function source(asset: UsdAsset, path: UsdValue | undefined) {
  if (typeof path !== "string") return;
  const split = path.lastIndexOf(".outputs:");
  if (split < 0) return;
  const prim = asset.prims.get(path.slice(0, split));
  if (!prim) throw new Error("Missing USD shader " + path);
  return { prim, channel: path.slice(split + 9) };
}
function imageSource(asset: UsdAsset, link: UsdValue | undefined) {
  const seen = new Set<string>();
  while (typeof link === "string") {
    if (seen.has(link)) throw new Error("Cyclic USD image graph.");
    seen.add(link);
    const next = source(asset, link);
    if (!next) return;
    const { prim, channel } = next,
      id = prim.properties.get("info:id")?.value;
    if (prim.typeName === "NodeGraph")
      link = prim.properties.get("outputs:" + channel + ".connect")?.value;
    else if (typeof id === "string" && id.startsWith("ND_convert_"))
      link = input(prim, "in.connect");
    else if (id === "MayaND_fileTexture_color4")
      link = input(prim, "inColor.connect");
    else if (id === "arnold:bump2d") link = input(prim, "bump_map.connect");
    else if (id === "arnold:color_correct") link = input(prim, "input.connect");
    else return next;
  }
}
function coordinates(asset: UsdAsset, texture: UsdPrim): TextureUvTransform {
  let reader = source(asset, input(texture, "st.connect"))?.prim;
  let offset, repeat, rotation;
  if (reader?.properties.get("info:id")?.value === "UsdTransform2d") {
    offset = usdNumbers(input(reader, "translation") ?? [0, 0], 2) as [
      number,
      number,
    ];
    repeat = usdNumbers(input(reader, "scale") ?? [1, 1], 2) as [
      number,
      number,
    ];
    const degrees = input(reader, "rotation") ?? 0;
    if (typeof degrees !== "number")
      throw new Error("Invalid USD texture rotation.");
    rotation = (degrees * Math.PI) / 180;
    reader = source(asset, input(reader, "in.connect"))?.prim;
  }
  const name = input(reader, "varname");
  if (name !== undefined && name !== "st" && name !== "UVMap" && name !== "st1")
    throw new Error(
      "Unsupported USD texture coordinate " + JSON.stringify(name),
    );
  return { texCoord: name === "st1" ? 1 : 0, offset, repeat, rotation };
}
function wrap(
  value: UsdValue | undefined,
): "clamp-to-edge" | "repeat" | "mirrored-repeat" {
  if (value === "repeat" || value === "mirror")
    return value === "repeat" ? "repeat" : "mirrored-repeat";
  return "clamp-to-edge";
}
function part(layer: string, file: string) {
  const bits = layer.split("/").slice(0, -1);
  if (file.startsWith("/") || /[\\:\0]/.test(file))
    throw new Error("Invalid USD package image path.");
  for (const s of file.split("/")) {
    if (s === "..") {
      if (!bits.length) throw new Error("USD image escapes its package.");
      bits.pop();
    } else if (s && s !== ".") bits.push(s);
  }
  return bits.join("/");
}
type Mapping = readonly [
  inputName: string,
  outputChannel: number,
  components: number,
];
const plans: readonly [StandardTextureSlot, readonly Mapping[]][] = [
  [
    "map",
    [
      ["diffuseColor", 0, 3],
      ["opacity", 3, 1],
    ],
  ],
  [
    "metalRoughnessMap",
    [
      ["roughness", 1, 1],
      ["metallic", 2, 1],
    ],
  ],
  ["emissiveMap", [["emissiveColor", 0, 3]]],
  ["normalMap", [["normal", 0, 3]]],
  ["occlusionMap", [["occlusion", 0, 1]]],
  ["clearcoatMap", [["clearcoat", 0, 1]]],
  ["clearcoatRoughnessMap", [["clearcoatRoughness", 1, 1]]],
];

/** Instantiates a USD scene and decodes connected UV textures, preserving source channels and UV transforms. */
export async function instantiateTexturedUsd(
  asset: UsdAsset,
  options: UsdImageOptions,
): Promise<UsdInstance> {
  const decode = createTextureDecoder(options),
    images = new Map<string, TextureAsset>(),
    textures = new Map<string, Texture>();
  let retained = 0;
  function reserve(bytes: number) {
    retained += bytes;
    if (retained > (options.maximumDecodedBytes ?? 64 * 1024 * 1024))
      throw new Error("USD textures exceed maximumDecodedBytes.");
  }
  async function image(file: string, layer: string) {
    const key = JSON.stringify([layer, file]);
    const cached = images.get(key);
    if (cached) return cached;
    const bytes = asset.files.length
      ? await asset.readFile(part(layer, file))
      : await options.readExternalImage?.(file, layer);
    if (!bytes)
      throw new Error("USD image requires an external image resolver: " + file);
    const decoded = await decode(Uint8Array.from(bytes).buffer, file);
    images.set(key, decoded);
    reserve(decoded.data.length);
    return decoded;
  }
  const instance = instantiateUsd(asset);
  async function apply(
    material: StandardMaterial,
    shader: UsdPrim,
    slot: StandardTextureSlot,
    plan: readonly Mapping[],
  ) {
    const channels = [];
    for (const [name, destination, count] of plan) {
      const link = imageSource(asset, input(shader, name + ".connect"));
      if (!link) continue;
      const imageId = link.prim.properties.get("info:id")?.value;
      const imageNode =
        imageId === "arnold:image" ||
        (typeof imageId === "string" && imageId.startsWith("ND_image_"));
      const fileOpinion = link.prim.properties.get(
        imageId === "arnold:image" ? "inputs:filename" : "inputs:file",
      );
      const file = fileOpinion?.value;
      const layer =
        fileOpinion &&
        "assetLayer" in fileOpinion &&
        typeof fileOpinion.assetLayer === "string"
          ? fileOpinion.assetLayer
          : asset.rootLayer;
      if (
        typeof file !== "string" ||
        (!imageNode && imageId !== "UsdUVTexture")
      )
        throw new Error("Expected a USD UV texture.");
      const sourceChannel =
        (link.channel === "rgb" && count === 3) ||
        (imageNode && link.channel === "out")
          ? 0
          : count === 1 && link.channel.length === 1
            ? "rgba".indexOf(link.channel)
            : -1;
      if (sourceChannel < 0 || sourceChannel + count > 4)
        throw new Error("Invalid USD texture output channel.");
      channels.push({
        name,
        destination,
        count,
        sourceChannel,
        imageNode,
        file,
        prim: link.prim,
        decoded: await image(file, layer),
        transform: coordinates(asset, link.prim),
        s: wrap(input(link.prim, "wrapS")),
        t: wrap(input(link.prim, "wrapT")),
        scale: usdNumbers(input(link.prim, "scale") ?? [1, 1, 1, 1], 4),
        bias: usdNumbers(input(link.prim, "bias") ?? [0, 0, 0, 0], 4),
      });
    }
    if (!channels.length) return;
    const first = channels[0],
      { width, height } = first.decoded,
      color = slot === "map" || slot === "emissiveMap";
    const key = JSON.stringify([
      slot,
      channels.map((c) => [c.prim.path, c.destination, c.sourceChannel]),
    ]);
    let texture = textures.get(key);
    if (!texture) {
      reserve(width * height * 4);
      const data = new Uint8Array(width * height * 4).fill(255);
      for (const c of channels) {
        if (
          JSON.stringify(c.transform) !== JSON.stringify(first.transform) ||
          c.s !== first.s ||
          c.t !== first.t ||
          width !== c.decoded.width ||
          height !== c.decoded.height
        )
          throw new Error(
            "USD inputs sharing a native texture slot must have compatible dimensions and UV sampling.",
          );
        const space = input(c.prim, "sourceColorSpace"),
          srgb =
            space === "sRGB" ||
            ((space === undefined || space === "auto") && color);
        for (let i = 0; i < data.length; i += 4)
          for (let j = 0; j < c.count; j++) {
            const k = c.sourceChannel + j;
            let value = c.decoded.data[i + k] / 255;
            if (srgb && k < 3) value = srgbToLinear(value);
            value = value * c.scale[k] + c.bias[k];
            if (slot === "normalMap" && !c.imageNode) value = 0.5 * (value + 1);
            if (color && c.destination + j < 3) value = linearToSrgb(value);
            data[i + c.destination + j] = Math.round(
              255 * Math.min(1, Math.max(0, value)),
            );
          }
      }
      texture = new Texture({
        width,
        height,
        data,
        colorSpace: color ? "srgb" : "linear",
        wrapS: first.s,
        wrapT: first.t,
      });
      textures.set(key, texture);
    }
    material[slot] = texture;
    material.setTextureTransform(slot, first.transform);
    for (const c of channels) {
      if (c.name === "diffuseColor")
        material.setBaseColor(1, 1, 1, material.baseColor[3]);
      if (c.name === "opacity") {
        material.setBaseColor(
          material.baseColor[0],
          material.baseColor[1],
          material.baseColor[2],
          1,
        );
        material.transparent = material.alphaCutoff === null;
      }
      if (
        c.name === "emissiveColor" &&
        input(shader, "emission_color.connect") === undefined
      )
        material.setEmissive(1, 1, 1);
      if (c.name === "metallic") material.metalness = 1;
      if (c.name === "roughness") material.roughness = 1;
      if (c.name === "clearcoat") material.clearcoat = 1;
      if (c.name === "clearcoatRoughness") material.clearcoatRoughness = 1;
    }
  }
  function dispose() {
    instance.dispose();
    for (const t of textures.values()) t.dispose();
  }
  try {
    for (const [material, shader] of instance.shaders)
      for (const [slot, plan] of plans)
        await apply(material, shader, slot, plan);
  } catch (error) {
    dispose();
    throw error;
  } finally {
    for (const decoded of images.values()) decoded.dispose();
  }
  return { ...instance, dispose };
}
