import { Matrix4, type EulerOrder } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import type { Texture } from "./texture.js";

/** Appearance of a cube used as a visible background for one render root. */
export interface CubeBackgroundOptions {
  /** Linear RGB multiplier. Defaults to one. */
  readonly intensity?: number;
  /** Roughness of the sampled background, from zero (sharp) to one. */
  readonly blurriness?: number;
  /** Orientation of the background in world space, expressed in radians. */
  readonly rotation?: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly order?: EulerOrder;
  };
}

/** The renderer's resolved background settings. The source texture belongs to the caller. */
export interface CubeBackground {
  /** Authored orientation, preserved in its original Euler order. */
  readonly rotation?: CubeBackgroundOptions["rotation"];
  readonly texture: Texture;
  readonly intensity: number;
  readonly blurriness: number;
  /** Transforms camera directions into cube-local coordinates. */
  cameraMatrix(world: Matrix4): Matrix4;
}

// Allocate on first use so production builds without cube backgrounds can omit the draw path.
let backgrounds: WeakMap<Node, CubeBackground> | undefined;

/**
 * Paints a cube texture behind the contents of a scene or subtree when that
 * node is passed as the render root. Each viewport samples its own camera
 * directions, independent of camera position. Faces use the native texture
 * order +X, −X, +Y, −Y, +Z, −Z. The caller owns the texture. Pass null to
 * restore the viewport's clear color.
 */
export function setCubeBackground(
  root: Node,
  texture: Texture | null,
  options: CubeBackgroundOptions = {},
): void {
  if (texture === null) {
    backgrounds?.delete(root);
    return;
  }
  if (texture.dimension !== "cube")
    throw new RangeError("A cube background requires a cube texture.");
  const { intensity = 1, blurriness = 0, rotation } = options;
  if (
    !Number.isFinite(intensity) ||
    intensity < 0 ||
    !Number.isFinite(blurriness) ||
    blurriness < 0 ||
    blurriness > 1
  )
    throw new RangeError(
      "Cube background intensity must be finite and nonnegative and blurriness must be in [0, 1].",
    );
  let cameraMatrix = (world: Matrix4) => world;
  if (rotation) {
    const { x, y, z, order = "XYZ" } = rotation;
    if (
      ![x, y, z].every(Number.isFinite) ||
      !["XYZ", "YXZ", "ZXY", "ZYX", "YZX", "XZY"].includes(order)
    )
      throw new RangeError(
        "Cube background rotation requires finite angles and a valid Euler order.",
      );
    const inverse = new Matrix4()
      .makeRotationFromEuler({ x, y, z, order })
      .transpose();
    const result = new Matrix4();
    cameraMatrix = (world) => result.multiplyMatrices(inverse, world);
  }
  (backgrounds ??= new WeakMap()).set(root, {
    texture,
    intensity,
    blurriness,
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
    cameraMatrix,
  });
}

/** Returns the background settings while the assigned cube is live. */
export function getCubeBackgroundSettings(
  root: Node,
): CubeBackground | undefined {
  const state = backgrounds?.get(root);
  return state?.texture.dimension === "cube" && !state.texture.disposed
    ? state
    : undefined;
}

/** Returns the renderable background, ignoring disposed or repurposed textures. */
export function getCubeBackground(root: Node): Texture | undefined {
  return getCubeBackgroundSettings(root)?.texture;
}
