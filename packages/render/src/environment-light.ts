import { Quaternion } from "@fourjs/math";
import type { CubeBackgroundOptions } from "./cube-background.js";
import type { Node } from "@fourjs/scene";
import type { StandardRenderItem } from "./render-list.js";
import type { Texture } from "./texture.js";

/** Cube-map radiance and its linear strength for one render root or standard material. */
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
type Surface = StandardRenderItem["material"];
let overrides: WeakMap<Surface, EnvironmentLight> | undefined;
let readOverride:
  | ((material: Surface) => EnvironmentLight | undefined)
  | undefined;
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
  validateIntensity(intensity);
  if (texture === null) {
    environments.delete(root);
    if (intensity === 1) untexturedIntensities?.delete(root);
    else (untexturedIntensities ??= new WeakMap()).set(root, intensity);
    return;
  }
  const light = environment(texture, intensity, rotation);
  untexturedIntensities?.delete(root);
  environments.set(root, light);
}

function validateIntensity(intensity: number): void {
  if (!Number.isFinite(intensity) || intensity < 0)
    throw new RangeError(
      "Environment intensity must be finite and nonnegative.",
    );
}

function environment(
  texture: Texture,
  intensity: number,
  rotation?: CubeBackgroundOptions["rotation"],
): EnvironmentLight {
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
  return {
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
  };
}

/** Retrieves the live lighting source. The render root never owns its texture. */
export function getEnvironmentLight(root: Node): EnvironmentLight | undefined {
  return live(environments.get(root));
}

function live(
  light: EnvironmentLight | undefined,
): EnvironmentLight | undefined {
  return light && !light.texture.disposed && light.texture.dimension === "cube"
    ? light
    : undefined;
}

/**
 * Override a standard surface's incident radiance with a borrowed cube. Clearing
 * the override (or disposing its texture) restores each render root's lighting.
 */
export function setMaterialEnvironment(
  material: Surface,
  texture: Texture | null,
  intensity = 1,
  rotation?: CubeBackgroundOptions["rotation"],
): void {
  validateIntensity(intensity);
  if (texture === null) {
    overrides?.delete(material);
    return;
  }
  const prior = getMaterialEnvironment(material);
  if (
    prior &&
    prior.texture === texture &&
    prior.intensity === intensity &&
    prior.rotation?.x === rotation?.x &&
    prior.rotation?.y === rotation?.y &&
    prior.rotation?.z === rotation?.z &&
    prior.rotation?.order === (rotation && (rotation.order ?? "XYZ"))
  )
    return;
  const light = environment(texture, intensity, rotation);
  if (!overrides) {
    const store = new WeakMap<Surface, EnvironmentLight>();
    overrides = store;
    readOverride = (surface) => live(store.get(surface));
  }
  overrides.set(material, light);
}

/** Get only the live material override. Missing values inherit the scene's lighting. */
export function getMaterialEnvironment(
  material: Surface,
): EnvironmentLight | undefined {
  return readOverride?.(material);
}
