import {
  shaderConvertNode,
  shaderVolumeNormal,
  type NodeMaterial,
  type ShaderGraphBuilder,
  type ShaderExpression,
} from "@fourjs/materials";
import {
  isRenderTargetTexture,
  type RenderTargetTexture,
} from "@fourjs/render";
import {
  type CubeTexture,
  Data3DTexture,
  DataArrayTexture,
  Texture,
} from "./texture.js";
import { materialValue } from "./tsl-uniforms.js";
import {
  node,
  snapshot,
  uv as channelUv,
  type TslNode,
  type TslInput,
} from "./tsl-core.js";

import type { CubeDepthTexture } from "./depth-texture.js";
import type { CompressedCubeTexture } from "./compressed-texture.js";
type Image = Texture | RenderTargetTexture;
type Dimension = "2d" | "3d" | "array" | "cube";
type Recipe = ReturnType<typeof snapshot>;
type Sample = {
  image: Image;
  dimension: Dimension;
  coordinate?: Recipe;
  level?: Recipe;
  layer?: Recipe;
  load?: boolean;
};

/** A typed texture read with immutable changes of coordinates, mip or array layer. */
export type TslTextureNode = TslNode & {
  readonly isTextureNode: true;
  readonly value: Image;
  sample(uv: TslNode): TslTextureNode;
  load(coord: TslNode): TslTextureNode;
  depth(layer: TslInput): TslTextureNode;
  level(mip: TslInput): TslTextureNode;
  size(mip?: TslInput): TslNode;
  normal(coordinate: TslNode): TslNode;
};

const bindings = /* @__PURE__ */ new WeakMap<
  ShaderGraphBuilder,
  Map<Image, string>
>();
const images = /* @__PURE__ */ new WeakMap<TslTextureNode, Sample>();

// A channel selects a vertex attribute at compile time. Its transform remains
// a live matrix uniform, shared by all automatic reads of this image.
type AutoUv = { channel: number; uv: ShaderExpression };
const automatic = /* @__PURE__ */ new WeakMap<
  ShaderGraphBuilder,
  Map<Texture, AutoUv>
>();
const channels = /* @__PURE__ */ new WeakMap<
  NodeMaterial,
  Map<Texture, number>
>();
function automaticUv(b: ShaderGraphBuilder, image: Image) {
  if (!(image instanceof Texture)) return b.uv();
  let coords = automatic.get(b);
  const cached = coords?.get(image);
  if (cached) return cached.uv;
  const channel = image.channel;
  const base = channelUv(channel).build(b);
  const matrix = materialValue(b, () => {
    if (image.matrixAutoUpdate) image.updateMatrix();
    return image.matrix;
  });
  const uv = matrix.multiply(b.vec3(base, 1)).swizzle("xy");
  if (!coords) automatic.set(b, (coords = new Map<Texture, AutoUv>()));
  coords.set(image, { channel, uv });
  return uv;
}

/** Check only implicit texture UV attributes before reusing an existing graph. */
export function tslTextureChannelsChanged(material: NodeMaterial) {
  const sources = channels.get(material);
  if (sources)
    for (const [image, channel] of sources)
      if (image.channel !== channel) return true;
  return false;
}

function dimension(image: Image): Dimension {
  if (image instanceof Data3DTexture) return "3d";
  if (
    image instanceof DataArrayTexture ||
    (image instanceof Texture && "isCompressedArrayTexture" in image)
  )
    return "array";
  if (
    image instanceof Texture &&
    ("isCubeTexture" in image || "isCompressedCubeTexture" in image)
  )
    return "cube";
  if (image instanceof Texture || isRenderTargetTexture(image)) return "2d";
  throw new TypeError("Expected a texture or a render target color texture.");
}
function slot(builder: ShaderGraphBuilder, image: Image) {
  if (image.disposed) throw new Error("Cannot sample a disposed texture.");
  let entries = bindings.get(builder);
  if (!entries) bindings.set(builder, (entries = new Map<Image, string>()));
  let id = entries.get(image);
  if (!id) {
    id = "fourTexture" + entries.size;
    entries.set(image, id);
  }
  return id;
}
/** Bind each reachable source once. Texture ownership stays with the caller. */
export function bindTslTextures(
  builder: ShaderGraphBuilder,
  material: NodeMaterial,
) {
  const entries = bindings.get(builder);
  if (!entries) return;
  const reachable = new Set(
    material.reflection.textures.map((entry) => entry.name),
  );
  const coords = automatic.get(builder);
  for (const [image, name] of entries)
    if (reachable.has(name)) {
      material.setTexture(
        name,
        image instanceof Texture ? image.native : image,
      );
      if (image instanceof Texture) {
        const read = coords?.get(image);
        if (read) {
          let active = channels.get(material);
          if (!active)
            channels.set(material, (active = new Map<Texture, number>()));
          active.set(image, read.channel);
        }
      }
    }
}

function scalar(b: ShaderGraphBuilder, value: Recipe) {
  return shaderConvertNode(b, value(b), "float");
}
function evaluate(b: ShaderGraphBuilder, s: Sample) {
  const name = slot(b, s.image);
  const coord = s.coordinate?.(b);
  let uv: ShaderExpression | undefined;
  if (coord) {
    const type = b.typeOf(coord);
    if (type === "vec3" || type === "ivec3" || type === "uvec3") {
      if (s.dimension === "2d")
        throw new TypeError("Expected vec2 for a 2D texture.");
      uv = shaderConvertNode(b, coord, "vec3");
    } else if (
      (type === "vec2" || type === "ivec2" || type === "uvec2") &&
      (s.dimension === "array" || s.dimension === "2d")
    )
      uv = shaderConvertNode(b, coord, "vec2");
    else
      throw new TypeError(
        "Texture coordinates must match the sampler dimension.",
      );
  }
  if (s.dimension === "array") {
    const xy = uv ?? b.uv();
    uv =
      b.typeOf(xy) === "vec3" && !s.layer
        ? xy
        : b.vec3(xy.swizzle("xy"), s.layer ? scalar(b, s.layer) : 0);
  }
  const level = s.level ? scalar(b, s.level) : undefined;
  if (s.load) {
    if (!uv || s.dimension === "cube")
      throw new RangeError(
        "Texel loads require explicit 2D, array or volume coordinates.",
      );
    return b.loadTexel(name, uv, level ?? 0, s.dimension);
  }
  if (!uv && s.dimension === "2d") uv = automaticUv(b, s.image);
  const sample = b.sampler(name, uv, s.dimension);
  return level ? sample.level(level) : sample;
}

function sample(s: Sample): TslTextureNode {
  const result = node((b) => evaluate(b, s), false, undefined, {
    isTextureNode: true,
    value: s.image,
    sample: (coordinate: TslNode) =>
      sample({ ...s, coordinate: snapshot(coordinate), load: false }),
    load: (coordinate: TslNode) =>
      sample({ ...s, coordinate: snapshot(coordinate), load: true }),
    depth: (layer: TslInput) => {
      if (s.dimension !== "array")
        throw new TypeError("depth requires an array texture.");
      return sample({ ...s, layer: snapshot(layer) });
    },
    level: (level: TslInput) => sample({ ...s, level: snapshot(level) }),
    size: (level?: TslInput) => textureSize(s.image, level),
    normal: (coordinate: TslNode) => {
      if (s.dimension !== "3d")
        throw new TypeError("normal requires a 3D texture.");
      const value = snapshot(coordinate);
      return node((b) => shaderVolumeNormal(b, slot(b, s.image), value(b)));
    },
  }) as TslTextureNode;
  images.set(result, s);
  return result;
}

/** Sample a color texture at explicit coordinates or its native default. */
export function texture(
  image: Image,
  coordinate?: TslNode | null,
  level?: TslInput | null,
): TslTextureNode {
  return sample({
    image,
    dimension: dimension(image),
    coordinate: coordinate == null ? undefined : snapshot(coordinate),
    level: level == null ? undefined : snapshot(level),
  });
}
/** Sample a particular mip at normalized texture coordinates. */
export function textureLevel(
  image: Image,
  coordinate: TslNode,
  level: TslInput,
) {
  return texture(image, coordinate, level);
}
/** Read an integer-addressed texel from the selected mip. */
export function textureLoad(
  image: Image,
  coordinate: TslNode,
  level: TslInput = 0,
) {
  return texture(image, null, level).load(coordinate);
}
/** Sample a volume in normalized XYZ coordinates. */
export function texture3D(
  image: Data3DTexture,
  coordinate?: TslNode | null,
  level?: TslInput | null,
) {
  if (!(image instanceof Data3DTexture))
    throw new TypeError("Expected a 3D texture.");
  return texture(image, coordinate, level);
}
/** Sample a volume at a particular mip and normalized XYZ coordinate. */
export function texture3DLevel(
  image: Data3DTexture,
  coordinate: TslNode,
  level: TslInput,
) {
  return texture3D(image, coordinate, level);
}
/** Read a single voxel at a mip's XYZ texel coordinates. */
export function texture3DLoad(
  image: Data3DTexture,
  coordinate: TslNode,
  level: TslInput = 0,
) {
  return texture3D(image, null, level).load(coordinate);
}
/** Sample a native cube using a direction vector. */
export function cubeTexture(
  image: CubeTexture | CubeDepthTexture | CompressedCubeTexture,
  direction?: TslNode | null,
  level?: TslInput | null,
) {
  if (dimension(image) !== "cube")
    throw new TypeError("Expected a cube texture.");
  return texture(image, direction, level);
}
/** Read a mip level's width and height directly from the sampled texture. */
export function textureSize(
  input: Image | TslTextureNode,
  level: TslInput = 0,
) {
  const image = images.get(input as TslTextureNode)?.image ?? (input as Image);
  const type = dimension(image),
    mip = snapshot(level);
  return node((b) => b.textureSize(slot(b, image), scalar(b, mip), type));
}
/** Base-two logarithm of a texture's largest face dimension. */
export function maxMipLevel(input: Image | TslTextureNode) {
  const image = images.get(input as TslTextureNode)?.image ?? (input as Image);
  const type = dimension(image);
  return node((b) => b.maxMipLevel(slot(b, image), type));
}

/** Resolve a sampled 2D color texture, preserving its captured UV and mip expressions. */
export function filteredSource(input: Image | TslTextureNode) {
  const sample = images.get(input as TslTextureNode);
  const image = sample?.image ?? (input as Image);
  if (dimension(image) !== "2d" || sample?.load)
    throw new TypeError("Expected a filtered 2D texture input.");
  return {
    name: (builder: ShaderGraphBuilder) => slot(builder, image),
    uv: (builder: ShaderGraphBuilder) =>
      sample?.coordinate?.(builder) ?? automaticUv(builder, image),
    level: sample?.level,
  };
}

/** Resolve any supported compatibility texture or TSL texture node to its bound sampler name. */
export function textureBindingSlot(input: Image | TslTextureNode) {
  const sample = images.get(input as TslTextureNode);
  const image = sample?.image ?? (input as Image);
  const kind = dimension(image);
  return {
    image,
    dimension: kind,
    name: (builder: ShaderGraphBuilder) => slot(builder, image),
  };
}
