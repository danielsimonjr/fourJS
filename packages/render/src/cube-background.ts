import type { Node } from "@fourjs/scene";
import type { Texture } from "./texture.js";

const backgrounds = new WeakMap<Node, Texture>();

/**
 * Paints a cube texture behind the contents of a scene or subtree when that
 * node is passed as the render root. Each viewport samples its own camera
 * directions, independent of camera position. Faces use the native texture
 * order +X, −X, +Y, −Y, +Z, −Z. The caller owns the texture. Pass null to
 * restore the viewport's clear color.
 */
export function setCubeBackground(root: Node, texture: Texture | null): void {
  if (texture === null) {
    backgrounds.delete(root);
    return;
  }
  if (texture.dimension !== "cube")
    throw new RangeError("A cube background requires a cube texture.");
  backgrounds.set(root, texture);
}

/** Returns the renderable background, ignoring disposed or repurposed textures. */
export function getCubeBackground(root: Node): Texture | undefined {
  const texture = backgrounds.get(root);
  return texture?.dimension === "cube" && !texture.disposed
    ? texture
    : undefined;
}
