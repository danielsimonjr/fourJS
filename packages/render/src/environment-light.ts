import type { Node } from "@fourjs/scene";
import type { Texture } from "./texture.js";

/** Cube-map radiance and its linear strength for one render root. */
export interface EnvironmentLight {
  /** Borrowed six-face radiance texture. */
  readonly texture: Texture;
  /** Linear radiance multiplier. */
  readonly intensity: number;
}

const environments = new WeakMap<Node, EnvironmentLight>();

/** Sets the indirect lighting for standard materials under this render root. */
export function setEnvironmentLight(
  root: Node,
  texture: Texture | null,
  intensity = 1,
): void {
  if (texture === null) {
    environments.delete(root);
    return;
  }
  if (texture.dimension !== "cube")
    throw new RangeError("Environment lighting requires a cube texture.");
  if (!Number.isFinite(intensity) || intensity < 0)
    throw new RangeError(
      "Environment intensity must be finite and nonnegative.",
    );
  environments.set(root, { texture, intensity });
}

/** Retrieves the live lighting source. The render root never owns its texture. */
export function getEnvironmentLight(root: Node): EnvironmentLight | undefined {
  const light = environments.get(root);
  return light && !light.texture.disposed && light.texture.dimension === "cube"
    ? light
    : undefined;
}
