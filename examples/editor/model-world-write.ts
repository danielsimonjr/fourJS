import { encodeFloat16, type Texture } from "fourJS/render";
import { newId } from "./project.js";
import type { ViewSettings } from "./types.js";

type Fields = Record<string, unknown>;
interface SceneDocument {
  object: Fields;
  images?: readonly Fields[];
  textures?: readonly Fields[];
}

function rotation(y: number, x = 0, z = 0) {
  return [(x * Math.PI) / 180, (y * Math.PI) / 180, (z * Math.PI) / 180, "XYZ"];
}
function packed(hex: string) {
  return Number.parseInt(hex.slice(1), 16);
}

/** Promote the exported content group to a Scene without attaching editor-only lights and helpers. */
export function writeWorld<T extends SceneDocument>(
  doc: T,
  settings: ViewSettings & { sceneName?: string },
  resolve?: (uri: string) => Texture | null,
) {
  const images = [...(doc.images ?? [])],
    textures = [...(doc.textures ?? [])];
  const object: Fields = {
    ...doc.object,
    type: "Scene",
    ...(settings.sceneName && { name: settings.sceneName }),
    backgroundIntensity: settings.backgroundIntensity,
    backgroundBlurriness: settings.backgroundBlur,
    environmentIntensity: settings.environmentIntensity,
  };
  const sources = new Map<string, string>();
  let components = 0;
  function texture(
    uri: string,
    panorama: boolean,
    space: ViewSettings["backgroundColorSpace"],
  ) {
    const hdr = /^data:image\/(?:vnd\.radiance|x-exr);base64,/i.test(uri);
    if (!hdr && uri.length > 4 * 1024 * 1024)
      throw new Error(
        "An Object JSON image exceeds the 4 MiB encoded texture limit.",
      );
    if (!hdr && !/^data:image\/(?:png|jpeg|webp);base64,/i.test(uri))
      throw new Error("Choose a local background or environment image.");
    let image = sources.get(uri);
    if (!image) {
      image = newId();
      let url: unknown = uri;
      if (hdr) {
        const source = resolve?.(uri);
        if (!source?.data || source.format !== "rgba32float")
          throw new Error("The HDR panorama has not finished decoding.");
        const { data, width, height } = source;
        components += width * height * 4;
        if (width > 4096 || height > 4096 || components > 8 * 1024 * 1024)
          throw new Error(
            "Reduce the HDR panorama resolution before exporting Object JSON.",
          );
        const channels = new Float32Array(
          data.buffer,
          data.byteOffset,
          data.byteLength / 4,
        );
        url = {
          width,
          height,
          type: "Uint16Array",
          data: Array.from(channels, (c) =>
            encodeFloat16(Math.min(65504, Math.max(0, c))),
          ),
        };
      }
      images.push({ uuid: image, url });
      sources.set(uri, image);
    }
    const mapping = panorama ? 303 : 300;
    const uuid = newId();
    textures.push({
      uuid,
      image,
      mapping,
      flipY: !hdr,
      colorSpace:
        space === "none" ? "" : space === "linear" ? "srgb-linear" : "srgb",
      format: 1023,
      type: hdr ? 1016 : 1009,
      minFilter: 1006,
      magFilter: 1006,
      generateMipmaps: false,
    });
    return uuid;
  }
  const backdrop =
    settings.backgroundMode === "color" ? undefined : settings.backgroundImage;
  object.background = backdrop
    ? texture(
        backdrop,
        settings.backgroundMode === "equirectangular",
        settings.backgroundColorSpace,
      )
    : packed(settings.background);
  if (backdrop && settings.backgroundMode === "equirectangular")
    object.backgroundRotation = rotation(
      settings.backgroundRotation,
      settings.backgroundRotationX ?? 0,
      settings.backgroundRotationZ ?? 0,
    );
  const linked = settings.environment === "background";
  const environment = linked
    ? backdrop
    : settings.environment === "equirectangular"
      ? settings.environmentImage
      : undefined;
  if (environment) {
    const space = linked
      ? settings.backgroundColorSpace
      : (settings.environmentColorSpace ??
        (/^data:image\/(?:vnd\.radiance|x-exr);/i.test(environment)
          ? "linear"
          : "srgb"));
    // Separate maps remain independently editable even when their source
    // pixels match. A linked screen backdrop still needs a second mapping.
    object.environment =
      linked && settings.backgroundMode === "equirectangular"
        ? object.background
        : texture(environment, true, space);
    object.environmentRotation = rotation(
      settings.environmentRotation + (linked ? settings.backgroundRotation : 0),
      (settings.environmentRotationX ?? 0) +
        (linked ? (settings.backgroundRotationX ?? 0) : 0),
      (settings.environmentRotationZ ?? 0) +
        (linked ? (settings.backgroundRotationZ ?? 0) : 0),
    );
  }
  if (settings.fog !== "none") {
    const color = packed(settings.fogColor);
    object.fog =
      settings.fog === "linear"
        ? {
            type: "Fog",
            name: "",
            color,
            near: settings.fogNear,
            far: settings.fogFar,
          }
        : { type: "FogExp2", name: "", color, density: settings.fogDensity };
  }
  return { ...doc, object, images, textures };
}
