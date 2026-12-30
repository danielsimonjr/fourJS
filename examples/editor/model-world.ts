import { exportRgbe, type DecodedTexels } from "fourJS/assets";
import { linearToSrgb } from "fourJS/math";
import {
  decodeFloat16,
  float16Words,
  getCubeBackgroundSettings,
  getEnvironmentIntensity,
  getEnvironmentLight,
  getSceneBackgroundColor,
  getSceneBackgroundDefaults,
  getSceneFog,
  Texture,
} from "fourJS/render";
import type { ThreeObjectAsset } from "fourJS";
import { textureImage } from "./model-json.js";
import { initialSettings, type EditorSettings } from "./types.js";

function color(rgb: readonly number[]) {
  return (
    "#" +
    rgb
      .slice(0, 3)
      .map((c) =>
        Math.round(255 * linearToSrgb(c))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

function yaw(angle?: { x: number; y: number; z: number }) {
  if (!angle) return 0;
  if (angle.x !== 0 || angle.z !== 0)
    throw new Error(
      "Scene panoramas support rotation about the Y axis only. Use Import model to keep your existing world.",
    );
  return ((angle.y % (2 * Math.PI)) * 180) / Math.PI;
}
function wrap(degrees: number) {
  if (degrees > 180) return degrees - 360;
  if (degrees < -180) return degrees + 360;
  return degrees;
}

// Native panoramas retain their original bottom-up texels on the texture
// binding. Save that source, never the filtered cube used by the renderer.
function radiance(texture: Texture) {
  const { width, height, data } = texture;
  if (!data || texture.format !== "rgba16float" || width * height > 4_194_304)
    throw new Error(
      "Use a linear half-float panorama with at most 4,194,304 pixels.",
    );
  const bytes = exportRgbe({
    width,
    height,
    data: Float32Array.from(float16Words(data), decodeFloat16),
  });
  if (bytes.length > 8 * 1024 * 1024)
    throw new Error("An HDR panorama exceeds the editor's 8 MiB image budget.");
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return "data:image/vnd.radiance;base64," + btoa(binary);
}

/** Read only the validated root Scene. Nested scene settings never replace a project's world. */
export function readWorld(
  asset: ThreeObjectAsset,
  root: Record<string, unknown>,
  images: ReadonlyMap<string, DecodedTexels>,
  original: (image: DecodedTexels) => string | undefined,
): EditorSettings {
  const scene = asset.root;
  const background = getSceneBackgroundColor(scene);
  const defaults = getSceneBackgroundDefaults(scene);
  const cube = getCubeBackgroundSettings(scene);
  const environment = getEnvironmentLight(scene);
  const settings: EditorSettings = {
    ...initialSettings,
    backgroundMode: "color",
    background: background ? color(background) : initialSettings.background,
    backgroundIntensity: defaults?.intensity ?? 1,
    backgroundBlur: defaults?.blurriness ?? 0,
    backgroundRotation: wrap(yaw(cube?.rotation)),
    environment: "none",
    environmentIntensity: getEnvironmentIntensity(scene),
    environmentRotation: wrap(yaw(environment?.rotation)),
  };
  const fog = getSceneFog(scene);
  if (fog) {
    settings.fog = fog.kind;
    settings.fogColor = color(fog.color);
    if (fog.kind === "linear") {
      settings.fogNear = fog.near;
      settings.fogFar = fog.far;
    } else settings.fogDensity = fog.density;
  }
  const { textures, bindings, images: sources } = asset.textureResources;
  function image(id: string) {
    const texture = textures.get(id),
      binding = bindings.get(id);
    if (!(texture instanceof Texture) || texture.dimension !== "2d" || !binding)
      throw new Error(
        "Use a screen image or equirectangular panorama. Cube faces require conversion before opening a project.",
      );
    if (
      binding.mapping === 300 &&
      !binding.matrix.elements.every((v, i) => v === (i % 4 === 0 ? 1 : 0))
    )
      throw new Error("Screen backgrounds require an identity UV transform.");
    const url = binding.image ? sources.get(binding.image)?.url : undefined;
    const source = typeof url === "string" ? images.get(url) : undefined;
    const space: EditorSettings["backgroundColorSpace"] =
      binding.definition.colorSpace === ""
        ? "none"
        : texture.colorSpace === "srgb"
          ? "srgb"
          : "linear";
    const encoded =
      source && binding.definition.flipY !== false
        ? original(source)
        : undefined;
    const uri =
      encoded ??
      (texture.format === "rgba8unorm"
        ? textureImage(texture)
        : radiance(texture));
    if (!uri) throw new Error("Unable to encode the scene image.");
    if (texture.format === "rgba8unorm" && uri.length > 4 * 1024 * 1024)
      throw new Error("A scene image exceeds the 4 MiB encoded texture limit.");
    return { uri, space };
  }
  if (typeof root.background === "string") {
    const { uri, space } = image(root.background);
    settings.backgroundImage = uri;
    settings.backgroundMode = cube ? "equirectangular" : "texture";
    settings.backgroundColorSpace = space;
  }
  if (typeof root.environment === "string") {
    const screen =
      typeof root.background === "string" &&
      settings.backgroundMode === "texture"
        ? bindings.get(root.background)
        : undefined;
    const light = bindings.get(root.environment);
    const sharedScreen =
      screen?.image !== undefined &&
      screen.image === light?.image &&
      screen.definition.colorSpace === light.definition.colorSpace &&
      screen.definition.flipY === light.definition.flipY;
    if (root.environment === root.background || sharedScreen) {
      settings.environment = "background";
      // The linked-light control is an offset from the backdrop's yaw.
      settings.environmentRotation = wrap(
        settings.environmentRotation - settings.backgroundRotation,
      );
    } else {
      const { uri, space } = image(root.environment);
      settings.environment = "equirectangular";
      settings.environmentImage = uri;
      settings.environmentColorSpace = space;
    }
  }
  return settings;
}
