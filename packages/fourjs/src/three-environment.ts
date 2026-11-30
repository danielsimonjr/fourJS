import { DEFAULT_MAXIMUM_BYTES, equirectangularToCube } from "@fourjs/assets";
import { srgbToLinear, type EulerOrder } from "@fourjs/math";
import {
  Texture,
  createRadianceCube,
  decodeFloat16,
  float16Words,
  setCubeBackground,
  setSceneTextureBackground,
  setEnvironmentLight,
} from "@fourjs/render";
import type { Node } from "@fourjs/scene";
import type { ThreeTextureResources } from "./three-texture.js";

type SceneData = Readonly<Record<string, unknown>>;
function rotation(value: unknown) {
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.length < 3 ||
    value.length > 4 ||
    !value.slice(0, 3).every((n) => typeof n === "number" && Number.isFinite(n))
  )
    throw new RangeError("Invalid Three scene environment Euler rotation.");
  const [x, y, z, order = "XYZ"] = value;
  if (!["XYZ", "YXZ", "ZXY", "ZYX", "YZX", "XZY"].includes(order))
    throw new RangeError("Invalid Three scene rotation order.");
  return {
    x: x as number,
    y: y as number,
    z: z as number,
    order: order as EulerOrder,
  };
}
function coefficient(value: unknown, fallback: number) {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw new RangeError("Invalid Three scene environment intensity or blur.");
  return value;
}
function panoramaCube(source: Texture): Texture {
  const pixels = source.data;
  if (!pixels || !["rgba8unorm", "rgba16float"].includes(source.format))
    throw new RangeError(
      "Three panorama requires CPU-readable RGBA color data.",
    );
  const data =
    source.format === "rgba16float"
      ? Float32Array.from(float16Words(pixels), decodeFloat16)
      : Float32Array.from(pixels, (n, i) =>
          source.colorSpace === "srgb" && i % 4 !== 3
            ? srgbToLinear(n / 255)
            : n / 255,
        );
  return createRadianceCube(
    equirectangularToCube(
      { width: source.width, height: source.height, data },
      {
        faceSize: Math.min(
          source.height,
          Math.floor(Math.sqrt(DEFAULT_MAXIMUM_BYTES / 96)),
        ),
        filter: source.filter,
      },
    ),
    {
      filter: source.filter,
      mipmaps: source.mipmaps,
      minFilter: source.minFilter,
    },
  );
}

/** Resolves the scene's visible backdrop and independent image-based lighting into native render state. */
export function bindThreeEnvironment(
  node: Node,
  scene: SceneData,
  resources: ThreeTextureResources,
  panoramas: Map<Texture, Texture>,
): void {
  for (const field of ["background", "environment"] as const) {
    const id = scene[field];
    if (
      id === undefined ||
      id === null ||
      (field === "background" && typeof id === "number")
    )
      continue;
    if (typeof id !== "string")
      throw new RangeError("Expected a Three scene texture UUID.");
    const source = resources.resolveTexture(id);
    if (!(source instanceof Texture) || source.disposed)
      throw new RangeError("Unresolved native Three scene texture: " + id);
    const binding = resources.bindings.get(id);
    const intensity = coefficient(scene[field + "Intensity"], 1);
    if (
      field === "background" &&
      source.dimension === "2d" &&
      (binding?.mapping ?? 300) === 300
    ) {
      setSceneTextureBackground(node, source, {
        intensity,
        matrix: binding?.matrix,
      });
      continue;
    }
    const orientation = rotation(scene[field + "Rotation"]);
    let cube = source;
    if (source.dimension !== "cube") {
      if (binding?.mapping !== 303 && binding?.mapping !== 304)
        throw new RangeError(
          "Scene environment requires cube or equirectangular mapping.",
        );
      const cached = panoramas.get(source);
      if (cached) cube = cached;
      else {
        cube = panoramaCube(source);
        panoramas.set(source, cube);
      }
    }
    if (field === "background")
      setCubeBackground(node, cube, {
        intensity,
        rotation: orientation,
        blurriness: coefficient(scene.backgroundBlurriness, 0),
      });
    else setEnvironmentLight(node, cube, intensity, orientation);
  }
}
