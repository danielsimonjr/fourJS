import { filters, wraps } from "./three-texture-sampling.js";
import type { Matrix4 } from "@fourjs/math";
import {
  float16Words,
  getCubeBackgroundSettings,
  getEnvironmentIntensity,
  getEnvironmentLight,
  getSceneBackgroundColor,
  getSceneBackgroundDefaults,
  getSceneTextureBackground,
  type Texture,
} from "@fourjs/render";
import type { Scene } from "@fourjs/scene";
import { writeThreeColor } from "./three-color.js";
import { packThreeCubeFaces } from "./three-cube-faces.js";

type Fields = Record<string, unknown>;

const formats = new Map([
  ["r8unorm", 1028],
  ["rg8unorm", 1030],
  ["rgba8unorm", 1023],
  ["rgba16float", 1023],
]);
/** Converts a screen background's affine UV transform to ObjectLoader's offset, repeat and rotation. */
function textureTransform(matrix: Matrix4) {
  const m = matrix.elements;
  const sx = Math.hypot(m[0], m[4]);
  const rotation = sx ? Math.atan2(m[4], m[0]) : Math.atan2(-m[1], m[5]);
  const c = Math.cos(rotation),
    s = Math.sin(rotation);
  const sy = -m[1] * s + m[5] * c;
  if (Math.abs(m[1] * c + m[5] * s) > 1e-6 * Math.hypot(m[1], m[5]))
    throw new RangeError(
      "Three background textures cannot encode a sheared UV transform.",
    );
  return { offset: [m[12], m[13]], repeat: [sx, sy], rotation };
}

/** Builds an embedded Three data image from the texture's current pixels. */
function imageURL(source: Texture) {
  const { width, height, data } = source;
  if (
    !data ||
    !formats.has(source.format) ||
    source.levels ||
    source.cubeMips?.length
  )
    throw new RangeError(
      "Supply an external Three texture for this scene image format or storage.",
    );
  const image = (bytes: Uint8Array) => {
    const pixels =
      source.format === "rgba16float" ? float16Words(bytes) : bytes;
    return {
      width,
      height,
      data: Array.from(pixels),
      type: pixels.constructor.name,
    };
  };
  if (source.dimension !== "cube") return image(data);
  const stride = data.length / 6;
  // The face swap and pixel reflection are their own inverse.
  const faces = Array.from({ length: 6 }, (_, i) => ({
    width,
    height,
    data: data.subarray(i * stride, (i + 1) * stride),
  }));
  const packed = packThreeCubeFaces(faces);
  return faces.map((_, i) =>
    image(packed.subarray(i * stride, (i + 1) * stride)),
  );
}

/** Retains caller-supplied records when their IDs overlap with generated texture or image IDs. */
function unusedId(table: Map<unknown, Fields>, base: string): string {
  let id = base;
  for (let i = 1; table.has(id); i++) id = base + "-" + i;
  return id;
}

/** Encodes scene backdrops and lighting, sharing live resources across the exported hierarchy. */
export function createThreeEnvironmentWriter(
  textures: Map<unknown, Fields>,
  images: Map<unknown, Fields>,
  external?: (source: Texture) => string | undefined,
) {
  const imageIds = new Map<Texture, string>();
  const cubeIds = new Map<Texture, string>();
  function textureId(
    scene: Scene,
    source: Texture,
    transform?: Matrix4,
  ): string {
    const supplied = external?.(source);
    if (supplied !== undefined) {
      const record = textures.get(supplied);
      if (!record || !images.has(record.image))
        throw new RangeError(
          "Supply the Three texture and image definitions for " + supplied,
        );
      if (!transform) return supplied;
      const uuid = unusedId(
        textures,
        supplied + "-" + scene.id + "-background",
      );
      textures.set(uuid, {
        ...record,
        uuid,
        center: [0, 0],
        ...textureTransform(transform),
      });
      return uuid;
    }
    const existing = cubeIds.get(source);
    if (!transform && existing) return existing;
    const uuid = unusedId(
      textures,
      transform ? source.id + "-" + scene.id + "-background" : source.id,
    );
    let image = imageIds.get(source);
    if (!image) {
      image = unusedId(images, source.id + "-image");
      images.set(image, { uuid: image, url: imageURL(source) });
      imageIds.set(source, image);
    }
    if (!transform) cubeIds.set(source, uuid);
    textures.set(uuid, {
      uuid,
      image,
      mapping: source.dimension === "cube" ? 301 : 300,
      format: formats.get(source.format),
      type: source.format === "rgba16float" ? 1016 : 1009,
      colorSpace: source.colorSpace === "srgb" ? "srgb" : "srgb-linear",
      wrap: [
        1000 + wraps.indexOf(source.wrapS),
        1000 + wraps.indexOf(source.wrapT),
      ],
      minFilter: 1003 + filters.indexOf(source.minFilter),
      magFilter: source.filter === "linear" ? 1006 : 1003,
      anisotropy: source.anisotropy,
      generateMipmaps: source.mipmaps,
      flipY: false,
      unpackAlignment: 1,
      ...(transform && textureTransform(transform)),
    });
    return uuid;
  }
  return (scene: Scene, out: Fields) => {
    const screen = getSceneTextureBackground(scene);
    const cube = screen ? undefined : getCubeBackgroundSettings(scene);
    const defaults = getSceneBackgroundDefaults(scene);
    const color = getSceneBackgroundColor(scene);
    if (screen)
      out.background = textureId(scene, screen.texture, screen.transform);
    else if (cube) out.background = textureId(scene, cube.texture);
    else if (color) out.background = writeThreeColor(color);
    const environment = getEnvironmentLight(scene);
    if (environment) out.environment = textureId(scene, environment.texture);
    for (const [key, rotation] of [
      ["backgroundRotation", cube?.rotation],
      ["environmentRotation", environment?.rotation],
    ] as const)
      if (rotation)
        out[key] = [rotation.x, rotation.y, rotation.z, rotation.order];
    out.backgroundIntensity =
      screen?.intensity ?? cube?.intensity ?? defaults?.intensity ?? 1;
    out.backgroundBlurriness = cube?.blurriness ?? defaults?.blurriness ?? 0;
    out.environmentIntensity = getEnvironmentIntensity(scene);
  };
}
