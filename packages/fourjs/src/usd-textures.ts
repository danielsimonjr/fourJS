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
import type { Node } from "@fourjs/scene";
import { usdNumbers, usdUvPrimvars } from "./usd-geometry.js";
import { requireRelativeReference } from "./resource-reference.js";

/** Image decoding and optional standalone asset resolution for a USD scene. */
export interface UsdImageOptions extends TextureLoaderOptions {
  /** Resolves a standalone layer's relative image reference. */
  readExternalImage?: (path: string, layer: string) => Promise<Uint8Array>;
  /** Pass image paths that carry a scheme, host, root or drive to `readExternalImage`. Refused by default. */
  allowAbsoluteUris?: boolean;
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
function coordinates(
  asset: UsdAsset,
  texture: UsdPrim,
  primvars: readonly string[],
): TextureUvTransform {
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
  const texCoord =
    name === undefined
      ? 0
      : typeof name === "string"
        ? primvars.indexOf(name)
        : -1;
  if (texCoord !== 0 && texCoord !== 1)
    throw new Error(
      "Unsupported USD texture coordinate " + JSON.stringify(name),
    );
  return { texCoord, offset, repeat, rotation };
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
// Read source channels at the destination texel center. Filtering sRGB inputs
// in linear light matches sampled material textures on both native backends.
function channelReader(
  source: TextureAsset,
  width: number,
  height: number,
  s: ReturnType<typeof wrap>,
  t: ReturnType<typeof wrap>,
  srgb: boolean,
) {
  const read = (index: number, k: number) => {
    const v = source.data[index * 4 + k] / 255;
    return srgb && k < 3 ? srgbToLinear(v) : v;
  };
  if (source.width === width && source.height === height) return read;
  function address(n: number, count: number, mode: ReturnType<typeof wrap>) {
    if (mode === "clamp-to-edge") return Math.min(count - 1, Math.max(0, n));
    const period = mode === "repeat" ? count : 2 * count;
    const i = ((n % period) + period) % period;
    return i >= count ? period - 1 - i : i;
  }
  const fetch = (x: number, y: number, k: number) =>
    read(
      address(y, source.height, t) * source.width + address(x, source.width, s),
      k,
    );
  return (i: number, k: number) => {
    const x = (((i % width) + 0.5) * source.width) / width - 0.5,
      y = ((Math.floor(i / width) + 0.5) * source.height) / height - 0.5;
    if (source.filter === "nearest")
      return fetch(Math.round(x), Math.round(y), k);
    const ix = Math.floor(x),
      iy = Math.floor(y),
      fx = x - ix,
      fy = y - iy;
    const low = fetch(ix, iy, k) * (1 - fx) + fetch(ix + 1, iy, k) * fx;
    const high =
      fetch(ix, iy + 1, k) * (1 - fx) + fetch(ix + 1, iy + 1, k) * fx;
    return low * (1 - fy) + high * fy;
  };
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
    let bytes: Uint8Array | undefined;
    if (asset.files.length) bytes = await asset.readFile(part(layer, file));
    else if (options.readExternalImage) {
      requireRelativeReference(layer, file, options.allowAbsoluteUris, "image");
      bytes = await options.readExternalImage(file, layer);
    }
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
    slot: StandardTextureSlot | "roughnessMap",
    plan: readonly Mapping[],
    primvars: readonly string[],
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
        transform: coordinates(asset, link.prim, primvars),
        s: wrap(input(link.prim, "wrapS")),
        t: wrap(input(link.prim, "wrapT")),
        scale: usdNumbers(input(link.prim, "scale") ?? [1, 1, 1, 1], 4),
        bias: usdNumbers(input(link.prim, "bias") ?? [0, 0, 0, 0], 4),
      });
    }
    if (!channels.length) return;
    if (
      slot === "metalRoughnessMap" &&
      channels.length === 2 &&
      JSON.stringify(channels[0].transform) !==
        JSON.stringify(channels[1].transform)
    ) {
      for (const mapping of plan)
        await apply(
          material,
          shader,
          mapping[0] === "roughness" ? "roughnessMap" : "metalnessMap",
          [mapping],
          primvars,
        );
      return;
    }
    const first = channels[0],
      width = Math.max(...channels.map((c) => c.decoded.width)),
      height = Math.max(...channels.map((c) => c.decoded.height)),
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
          c.t !== first.t
        )
          throw new Error(
            "USD inputs sharing a native texture slot must have compatible UV sampling.",
          );
        const space = input(c.prim, "sourceColorSpace"),
          srgb =
            space === "sRGB" ||
            ((space === undefined || space === "auto") && color);
        const read = channelReader(c.decoded, width, height, c.s, c.t, srgb);
        for (let i = 0; i < data.length; i += 4)
          for (let j = 0; j < c.count; j++) {
            const k = c.sourceChannel + j;
            let value = read(i / 4, k);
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
        filter: first.decoded.filter,
        minFilter: first.decoded.minFilter,
        mipmaps: first.decoded.mipmaps,
      });
      textures.set(key, texture);
    }
    material[slot] = texture;
    material.setTextureTransform(
      slot === "roughnessMap" ? "metalRoughnessMap" : slot,
      first.transform,
    );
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
    const prims = new Map<Node, UsdPrim>();
    for (const [path, node] of instance.nodes)
      prims.set(node, asset.prims.get(path)!);
    for (const mesh of instance.meshes) {
      const shader = instance.shaders.get(mesh.material);
      if (!shader) continue;
      const primvars = usdUvPrimvars(prims.get(mesh.parent!)!);
      for (const [slot, plan] of plans)
        await apply(mesh.material, shader, slot, plan, primvars);
    }
  } catch (error) {
    dispose();
    throw error;
  } finally {
    for (const decoded of images.values()) decoded.dispose();
  }
  return { ...instance, dispose };
}
