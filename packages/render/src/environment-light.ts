import { Quaternion } from "@fourjs/math";
import type { CubeBackgroundOptions } from "./cube-background.js";
import type { Node } from "@fourjs/scene";
import type { Texture } from "./texture.js";

/** Cube-map radiance and its linear strength for one render root. */
export interface EnvironmentLight {
  /** Authored world rotation, including the Euler order. */
  readonly rotation?: CubeBackgroundOptions["rotation"];
  /** Borrowed six-face radiance texture. */
  readonly texture: Texture;
  /** Linear radiance multiplier. */
  readonly intensity: number;
  /** Inverse world-space orientation as an xyzw unit quaternion. */
  readonly orientation?: Float32Array;
}

const environments = new WeakMap<Node, EnvironmentLight>();
let untexturedIntensities: WeakMap<Node, number> | undefined;

/** Read the root's environment strength, including a configured untextured scene. */
export function getEnvironmentIntensity(root: Node): number {
  return (
    environments.get(root)?.intensity ?? untexturedIntensities?.get(root) ?? 1
  );
}

/** Sets the indirect lighting for standard materials under this render root. */
export function setEnvironmentLight(
  root: Node,
  texture: Texture | null,
  intensity = 1,
  rotation?: CubeBackgroundOptions["rotation"],
): void {
  if (!Number.isFinite(intensity) || intensity < 0)
    throw new RangeError(
      "Environment intensity must be finite and nonnegative.",
    );
  if (texture === null) {
    environments.delete(root);
    if (intensity === 1) untexturedIntensities?.delete(root);
    else (untexturedIntensities ??= new WeakMap()).set(root, intensity);
    return;
  }
  if (texture.dimension !== "cube")
    throw new RangeError("Environment lighting requires a cube texture.");
  let orientation: Float32Array | undefined;
  if (rotation) {
    const { x, y, z, order = "XYZ" } = rotation;
    if (
      ![x, y, z].every(Number.isFinite) ||
      !["XYZ", "YXZ", "ZXY", "ZYX", "YZX", "XZY"].includes(order)
    )
      throw new RangeError("Invalid environment rotation.");
    orientation = Float32Array.from(
      new Quaternion().setFromEuler({ x, y, z, order }).invert().toArray(),
    );
  }
  untexturedIntensities?.delete(root);
  environments.set(root, {
    texture,
    intensity,
    orientation,
    ...(rotation
      ? {
          rotation: Object.freeze({
            x: rotation.x,
            y: rotation.y,
            z: rotation.z,
            order: rotation.order ?? "XYZ",
          }),
        }
      : {}),
  });
}

/** Retrieves the live lighting source. The render root never owns its texture. */
export function getEnvironmentLight(root: Node): EnvironmentLight | undefined {
  const light = environments.get(root);
  return light && !light.texture.disposed && light.texture.dimension === "cube"
    ? light
    : undefined;
}
