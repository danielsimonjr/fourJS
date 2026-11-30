import { integerSampleType } from "@fourjs/materials";
import { Matrix4, type Matrix3 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import type { Texture } from "./texture.js";

interface TextureBackground {
  readonly texture: Texture;
  readonly transform: Matrix4;
  readonly intensity: number;
}

let backgrounds: WeakMap<Node, TextureBackground> | undefined;

/** Assigns a screen-aligned texture to each viewport. The texture remains caller-owned. */
export function setSceneTextureBackground(
  root: Node,
  texture: Texture | null,
  options: {
    readonly matrix?: Matrix3;
    readonly intensity?: number;
  } = {},
): void {
  if (!texture) {
    backgrounds?.delete(root);
    return;
  }
  const intensity = options.intensity ?? 1;
  if (
    texture.dimension !== "2d" ||
    integerSampleType(texture.format) ||
    !Number.isFinite(intensity) ||
    intensity < 0
  )
    throw new RangeError(
      "A screen background requires a 2D texture and finite nonnegative intensity.",
    );
  const transform = new Matrix4();
  const m = options.matrix?.elements;
  if (m) {
    if (!m.every(Number.isFinite) || m[2] !== 0 || m[5] !== 0 || m[8] !== 1)
      throw new RangeError("Expected a finite affine UV matrix.");
    transform.set(
      m[0],
      m[3],
      0,
      m[6],
      m[1],
      m[4],
      0,
      m[7],
      0,
      0,
      1,
      0,
      0,
      0,
      0,
      1,
    );
  }
  (backgrounds ??= new WeakMap()).set(root, { texture, transform, intensity });
}

/** Retrieves the screen background while its texture remains usable. */
export function getSceneTextureBackground(
  root: Node,
): TextureBackground | undefined {
  const setting = backgrounds?.get(root);
  return setting &&
    !setting.texture.disposed &&
    setting.texture.dimension === "2d" &&
    !integerSampleType(setting.texture.format)
    ? setting
    : undefined;
}
