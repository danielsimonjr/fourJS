import { DEFAULT_MAXIMUM_BYTES, equirectangularToCube } from "@fourjs/assets";
import { srgbToLinear } from "@fourjs/math";
import { readThreeColor } from "./three-color.js";
import { parseThreeEuler } from "./three-euler.js";
import {
  Texture,
  createRadianceCube,
  decodeFloat16,
  float16Words,
  setCubeBackground,
  setSceneBackgroundColor,
  setSceneBackgroundDefaults,
  setSceneTextureBackground,
  setEnvironmentLight,
  textureTexelBytes,
} from "@fourjs/render";
import type { Node } from "@fourjs/scene";
import type { ThreeTextureResources } from "./three-texture.js";

type SceneData = Readonly<Record<string, unknown>>;
function coefficient(value: unknown, fallback: number) {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw new RangeError("Invalid Three scene environment intensity or blur.");
  return value;
}
function linearPanorama(source: Texture): Float32Array {
  const pixels = source.data;
  if (
    !pixels ||
    source.dimension !== "2d" ||
    pixels.byteLength > DEFAULT_MAXIMUM_BYTES ||
    pixels.byteLength !==
      source.width * source.height * textureTexelBytes(source.format)
  )
    throw new RangeError(
      "Three panorama requires readable 2D pixels within the 64 MiB image budget.",
    );
  if (source.format === "rgba8unorm")
    return Float32Array.from(pixels, (n, i) =>
      source.colorSpace === "srgb" && i % 4 !== 3
        ? srgbToLinear(n / 255)
        : n / 255,
    );
  if (source.format === "rgba16float")
    return Float32Array.from(float16Words(pixels), decodeFloat16);
  if (source.format !== "rgba32float")
    throw new RangeError("Three panorama requires RGBA color data.");
  // Keep highlights in binary32 through interpolation. Native textures may
  // refer to unaligned slices of a larger encoded buffer.
  const bytes = pixels.byteOffset % 4 === 0 ? pixels : Uint8Array.from(pixels);
  const samples = new Float32Array(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength / 4,
  );
  for (let i = 0; i < samples.length; i++)
    if (!Number.isFinite(samples[i]))
      throw new RangeError("Panorama samples must be finite.");
  return samples;
}

/** Project readable scene pixels onto six linear faces, within the native image budget. */
export function panoramaFaces(
  source: Texture,
  maxSize = source.height,
  exact = false,
) {
  const data = linearPanorama(source);
  return equirectangularToCube(
    { width: source.width, height: source.height, data },
    {
      faceSize: exact
        ? maxSize
        : Math.min(
            source.height,
            maxSize,
            Math.floor(Math.sqrt(DEFAULT_MAXIMUM_BYTES / 96)),
          ),
      filter: source.filter,
    },
  );
}

function panoramaCube(source: Texture): Texture {
  return createRadianceCube(panoramaFaces(source), {
    filter: source.filter,
    mipmaps: source.mipmaps,
    minFilter: source.minFilter,
  });
}

/** Resolves the scene's visible backdrop and independent image-based lighting into native render state. */
export function bindThreeEnvironment(
  node: Node,
  scene: SceneData,
  resources: ThreeTextureResources,
  panoramas: Map<Texture, Texture>,
): void {
  if (
    scene.backgroundIntensity !== undefined ||
    scene.backgroundBlurriness !== undefined
  )
    setSceneBackgroundDefaults(node, {
      intensity: coefficient(scene.backgroundIntensity, 1),
      blurriness: coefficient(scene.backgroundBlurriness, 0),
    });
  if (scene.environment == null && scene.environmentIntensity !== undefined)
    setEnvironmentLight(node, null, coefficient(scene.environmentIntensity, 1));
  for (const field of ["background", "environment"] as const) {
    const id = scene[field];
    if (id == null) continue;
    if (field === "background" && typeof id === "number") {
      setSceneBackgroundColor(node, readThreeColor(id, "background"));
      continue;
    }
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
    const angles = scene[field + "Rotation"];
    const orientation =
      angles === undefined ? undefined : parseThreeEuler(angles);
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
