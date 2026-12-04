import type { Matrix4 } from "@fourjs/math";
import {
  getCubeBackgroundSettings,
  getEnvironmentIntensity,
  getEnvironmentLight,
  getSceneBackgroundColor,
  getSceneBackgroundDefaults,
  getSceneTextureBackground,
  type Texture,
  type TextureSource,
} from "@fourjs/render";
import { writeThreeColor } from "./three-color.js";
import {
  threeImageSourceUuid,
  threeImageURL,
  writeThreeTextureRecord,
  type ThreeTextureUv,
} from "./three-texture.js";

type Fields = Record<string, unknown>;

import type { Scene } from "@fourjs/scene";

/** Recovers a screen background's authored offset, repeat and rotation from its affine UV matrix. */
function textureTransform(matrix: Matrix4): ThreeTextureUv {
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
  const imageIds = new Map<TextureSource, string>();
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
    let image = imageIds.get(source.source);
    if (!image) {
      image = threeImageSourceUuid(source.source);
      images.set(image, { uuid: image, url: threeImageURL(source) });
      imageIds.set(source.source, image);
    }
    if (!transform) cubeIds.set(source, uuid);
    const {
      uuid: _identity,
      name,
      ...fields
    } = writeThreeTextureRecord(source, {
      uv: transform ? textureTransform(transform) : undefined,
    });
    // `Object3D.toJSON`'s extractFromCache deletes every cached texture's
    // `metadata` key, and its key order puts `image` right after `name`.
    textures.set(uuid, { uuid, name, image, ...fields });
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
